import type { ResearchProgress } from "../domain/native-agui-research-progress";
import { verifiedChatParentReference } from "../domain/chat-operation-parent";
import type { BrowserTurnFrame } from "../domain/turn-context";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ResumeEntry } from "@ag-ui/core";
import type { PaperHead } from "../domain/current-paper-client";
import type { PrepareAdvance, GuardDraft } from "./advance-binding";
import type { AdvanceRecord } from "../domain/advance-draft";
import { acceptPreparedChat, rejectPreparedChat, readPreparedAdvance, savedChatOperationRuns } from "../domain/session-storage";
import { confirmOriginalAdmission, isBeforeChatPostFailure, isDefiniteAdvanceRefusal, isRejectedChatPost } from "../domain/native-chat-client";
import { discoveryWaitLabel } from "../domain/native-agui-progress";
import { accountSignal, hasAccount } from "../domain/account-runtime";
import type { RuntimeExecutorProfile } from "../domain/runtime-executor-capabilities";
import { runtimeExecutorCatalog } from "../domain/runtime-executor-client";
import { cancelChatRequest, loadResearchRecord, loadWorkspaceResearchState, type ResearchRecord } from "../domain/runtime-client";
import { randomId } from "../domain/id";
import type { WorkspaceResearchAction, WorkspaceResearchState } from "../domain/workspace-research-state";
import { duringRangeSubmission, readWorkspaceResearchOperation, submitWorkspaceResearchOperation, WorkspaceResearchOperationError } from "../domain/workspace-research-client";
import { newWorkspaceOperationAccessKey } from "../domain/workspace-discovery-client";
import { prepareChatDelivery, readChatArchiveAccessKey, saveNativeResumeDelivery, savedChatRecovery, savedWorkspaceActionHandles, saveWorkspaceActionHandle,
  type WorkspaceActionHandle } from "../domain/session-storage";
import { loadNativeWorkspaceMessages, readClaimedNativeTurn, recoverNativeChat, submitNativeChat, type ChatRun } from "../domain/native-chat-client";
import { readOneEarthAgUiInterruptRecord, type OneEarthAgUiInterruptRecord } from "../domain/native-ag-ui";
import { ChatResponseError } from "../domain/chat-response";
import { scopedQuestionContext, type ScopeItem } from "../domain/question-scope";
import type { DiscoveryResponse } from "../domain/types";
import type { ResearchDelivery } from "../domain/research-delivery";
import { wait, type CellMaterials, type CoverageHead } from "./coverage";
import { confirmationMessage, confirmationSubmission, newTurnSubmission, submitPreparedTurn, type TurnReply } from "./chat-submission";
import { readConfirmationArchive, resolveConfirmedChild, submitAfterLocalSave } from "./confirmation-recovery";
import { awaitingVerifiedParent, pendingConfirmationTurn, checkContinuation, checkSavedHead, ownsArchive, placeArchive, restorationPlan, sameTurn } from "./research-restoration";
import { confirmationAccess } from "./confirmation-access";

type Dataset = Extract<ScopeItem, { kind: "dataset" }>;
type Reference = Extract<ScopeItem, { kind: "reference" }>;
type ConfirmationRead = { parent: ChatRun; kind?: OneEarthAgUiInterruptRecord["kind"]; locationId?: string; rejectedLocation?: boolean };
export type Turn = ChatRun & { pendingDiscovery?:boolean; historySave?: "unsaved" | "saving" | "unconfirmed"; progress?:ResearchProgress; question: string; answer?: DiscoveryResponse; record?: ResearchRecord; delivery?: ResearchDelivery;
  interrupt?: OneEarthAgUiInterruptRecord; confirmationRead?: ConfirmationRead; draft?: string; status?: string; problem?: string; reading?: boolean; unverified?: boolean; deferred?: boolean; canDefer?: boolean };
export type { TurnReply } from "./chat-submission";
const message = (error: unknown) => error instanceof Error ? error.message : "运行时暂不可用。";

const blankProgress = {
  onAccepted: () => {}, onDraft: () => {}, onSummary: () => {}, onResearchProgress: () => {}, onStep: () => {}, onLifecycle: () => {},
};

export function useResearch(conversationId: string, openedRecord: ResearchRecord | undefined, acceptRecovered: (runId: string, binding?: AdvanceRecord) => void) {
  const [state, setState] = useState<WorkspaceResearchState>();
  const [rangeError, setRangeError] = useState("");
  const [rangeBusy, setRangeBusy] = useState(false);
  const [profiles, setProfiles] = useState<RuntimeExecutorProfile[]>([]);
  const [executorError, setExecutorError] = useState("");
  const [executorRetry, retryExecutor] = useState(0);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [chatError, setChatError] = useState("");
  const [sending, setSending] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);
  const [pendingBlocked, setPendingBlocked] = useState(false);
  const [rangeRestoring, setRangeRestoring] = useState(true);
  const pendingCard = pendingConfirmationTurn(turns);
  const savingHistory = turns.some(turn => turn.historySave === "saving");
  const historyBlocked = pendingBlocked || turns.some(turn => turn.historySave);
  // A separate unreadable envelope may coexist with an authorized card.
  // The card itself must be durable, and a repair must not race its reply.
  const restoring = !historyReady || rangeRestoring || (!sending && awaitingVerifiedParent(turns)) ||
    savingHistory || !!pendingCard?.historySave || (historyBlocked && !pendingCard);
  const rangeGate = useRef(false);
  const chatGate = useRef(false);
  const life = useRef(new AbortController());
  const lookups = useRef(new Set<string>());
  // A stop can start reading the original task while its stream is still open.
  const liveProgress = useRef<ChatRun | undefined>(undefined);
  const workSignal = () => AbortSignal.any([life.current.signal, accountSignal]);

  function applyState(value: WorkspaceResearchState) {
    if (value.conversationId !== conversationId) return;
    setState(previous => previous && previous.revision > value.revision ? previous : value);
  }
  function update(run: ChatRun, patch: Partial<Turn>) {
    if (run.threadId !== conversationId) return;
    setTurns(previous => previous.map(turn => sameTurn(turn, run) ? { ...turn, ...(patch.status!==undefined?{pendingDiscovery:false}:{}), ...patch } : turn));
  }
  function insert(run: Turn) {
    if (run.threadId !== conversationId) return;
    setTurns(previous => previous.some(turn => turn.runId === run.runId) ? previous : [...previous, run]);
  }
  function archive(record: ResearchRecord, attempt?: ChatRun) {
    const run = { runId: record.id, threadId: record.conversationId, turnId: record.turnId };
    if (run.threadId !== conversationId) return;
    const content = { question: record.question, record, answer: record.result, delivery: record.researchDelivery,
      status: "已归档", reading: false, unverified: false, problem: "", interrupt: readOneEarthAgUiInterruptRecord(record.interrupt, record.id) };
    setTurns(previous => placeArchive(previous, { ...run, ...content }, attempt));
  }

  async function restoreRange(handle: WorkspaceActionHandle, signal: AbortSignal, start?: Awaited<ReturnType<typeof readWorkspaceResearchOperation>>) {
    if (handle.conversationId !== conversationId) return;
    let current = start;
    for (let attempt = 0; attempt < 20; attempt++) {
      signal.throwIfAborted();
      current ??= await readWorkspaceResearchOperation(handle.conversationId, handle.actionId, handle.accessKey, signal);
      signal.throwIfAborted();
      if (current) {
        await saveWorkspaceActionHandle({ ...handle, status: current.status, operationId: current.operationId, stepId: current.stepId });
        signal.throwIfAborted();
        if (current.status === "applied") { applyState(current.state); return; }
        if (current.status === "rejected") {
          if (current.state) applyState(current.state);
          throw Error(current.error);
        }
      }
      current = undefined;
      await wait(550, signal);
    }
    throw Error("原采用操作未返回终态，请重读当前研究范围。");
  }

  async function reloadRange(signal = workSignal()) {
    setRangeError("");
    try {
      const current = await loadWorkspaceResearchState(conversationId, signal);
      if (!signal.aborted) applyState(current);
    }
    catch (error) { if (!signal.aborted) setRangeError(message(error)); }
  }

  async function changeRange(material?: CellMaterials) {
    if (restoring || rangeGate.current || chatGate.current || state?.conversationId !== conversationId || life.current.signal.aborted) return;
    rangeGate.current = true; setRangeBusy(true); setRangeError("");
    const signal = workSignal();
    const identity = { actionId: randomId(), expectedRevision: state.revision };
    const selection = material?.coverage.summary.selection;
    const action: WorkspaceResearchAction = material && selection
      ? { ...identity, kind: "adopt-research-range", range: { scope: { kind: "grid", selection, place: "", coverageScope: material.coverage } } }
      : { ...identity, kind: "clear-research-range" };
    const handle: WorkspaceActionHandle = { conversationId, actionId: action.actionId, accessKey: newWorkspaceOperationAccessKey(),
      capability: material ? "adopt_research_range" : "clear_research_range", request: action, created: Date.now(), status: "submitted" };
    try {
      const initial = await duringRangeSubmission(action.actionId, () => submitAfterLocalSave(() => saveWorkspaceActionHandle(handle), signal, async () => {
        try { return await submitWorkspaceResearchOperation(conversationId, action, handle.accessKey, signal); }
        catch (error) {
          if (error instanceof WorkspaceResearchOperationError && error.code !== "WORKSPACE_OPERATION_IDENTITY_REQUIRED") {
            if (error.state) applyState(error.state);
            await saveWorkspaceActionHandle({ ...handle, status: "rejected" });
            throw error;
          }
          return undefined;
        }
      }));
      await restoreRange(handle, signal, initial);
    } catch (error) { if (!signal.aborted) setRangeError(message(error)); }
    finally { rangeGate.current = false; setRangeBusy(false); }
  }

  async function promote(run: ChatRun, signal: AbortSignal, accepted?: () => void, repair = false) {
    let binding: AdvanceRecord | undefined;
    try {
      binding = await readPreparedAdvance(conversationId, run.runId);
      signal.throwIfAborted();
      if (binding && binding.turnId !== run.turnId) {
        update(run, { historySave: "unconfirmed", canDefer: false });
        return;
      }
      const newlyAccepted = await acceptPreparedChat(conversationId, run.runId, run.turnId);
      if (!newlyAccepted) {
        // Another tab may have saved it. A missing attempt alone proves nothing.
        if (repair) {
          const saved = await savedChatOperationRuns(conversationId);
          const found = saved.some(row => row.conversationId === run.threadId &&
            row.runId === run.runId && row.turnId === run.turnId);
          if (!signal.aborted) {
            update(run, { historySave: found ? undefined : "unconfirmed" });
            if (found) setChatError(previous => previous || "本轮已在其他页面保存，请核对当前草稿，避免重复发送。");
          }
        }
        return;
      }
    } catch {
      if (!signal.aborted) update(run, { historySave: "unsaved", canDefer: false });
      return;
    }
    if (signal.aborted) return;
    update(run, { historySave: undefined });
    // A verified turn can enter history without matching this editor's draft.
    if (!binding && hasAccount()) return;
    try {
      if (accepted) accepted();
      else acceptRecovered(run.runId, binding);
    } catch {
      setChatError("本轮已保存，请核对输入框中的草稿，避免重复发送。");
    }
  }

  async function retryHistorySave(run: ChatRun) {
    const turn = turns.find(item => sameTurn(item, run));
    const pending = lookups.current;
    if (!turn?.historySave || turn.historySave === "saving" || turn.reading || run.threadId !== conversationId ||
        pending.has(run.runId) || chatGate.current || rangeGate.current) return;
    const signal = workSignal();
    if (signal.aborted) return;
    chatGate.current = true;
    pending.add(run.runId);
    update(run, { historySave: "saving" });
    try {
      if (!await confirmOriginalAdmission(run, signal)) {
        if (!signal.aborted) update(run, { historySave: "unconfirmed" });
        return;
      }
      if (!signal.aborted) await promote(run, signal, undefined, true);
    } catch {
      if (!signal.aborted) update(run, { historySave: "unconfirmed" });
    } finally {
      pending.delete(run.runId);
      chatGate.current = false;
    }
  }

  async function lookup(run: ChatRun, signal = workSignal(), onAccepted?: () => Promise<void> | undefined) {
    const pending = lookups.current;
    if (signal.aborted || run.threadId !== conversationId || pending.has(run.runId)) return;
    pending.add(run.runId);
    if (liveProgress.current && sameTurn(liveProgress.current,run)) liveProgress.current=undefined;
    let saving: Promise<void> | undefined;
    update(run, { reading: true, deferred:false, canDefer:false, problem: "", status: "正在读取原任务…", record: undefined, answer: undefined,
      interrupt: undefined, draft: undefined, delivery: undefined });
    try {
      let accepted = false, previousWait: string | undefined;
      const completed = await recoverNativeChat(run, signal, {
        onAccepted: () => {
          if (signal.aborted || accepted) return;
          accepted = true;
          saving = onAccepted ? onAccepted() : promote(run, signal);
          update(run, { status: "已受理 · 正在读取原任务…" });
        },
        onResearchProgress: progress => { if (!signal.aborted) update(run,{progress}); },
        onLifecycle: ({runtimePhase})=>{
          if (signal.aborted || !runtimePhase) return;
          const status=discoveryWaitLabel(runtimePhase) ?? (runtimePhase.phase==="queued" ? "排队中" : undefined);
          if (status===previousWait) return;
          previousWait=status;
          update(run,{status:status ?? "正在读取原任务…",pendingDiscovery:runtimePhase.acceptance==="unconfirmed"});
        },
      });
      if (saving) await saving;
      signal.throwIfAborted();
      if (!completed.record || !ownsArchive(run, completed.record)) throw Error("原任务记录与当前研究不符。");
      archive(completed.record);
    } catch (error) {
      if (saving) await saving;
      // Known failures/cancellations are terminal. An unavailable archive may be
      // a newer successful answer, so never silently reparent to an older turn.
      const terminal = error instanceof ChatResponseError && (error.code === "run_failed" || error.code === "cancelled");
      const canDefer = !terminal && !signal.aborted && hasAccount() &&
        (await savedChatRecovery(conversationId).catch(()=>undefined))?.handles.some(item=>
          item.pending && item.runId===run.runId && item.turnId===run.turnId) &&
        !!(await readPreparedAdvance(conversationId,run.runId).catch(()=>undefined));
      if (!signal.aborted) update(run, { problem: message(error), status: "", reading: false, unverified: !terminal, canDefer });
    } finally { pending.delete(run.runId); }
  }

  async function recoverConfirmation(parent: ChatRun, attempt: ChatRun, kind: OneEarthAgUiInterruptRecord["kind"],
    locationId: string | undefined, signal: AbortSignal, accept?: () => void) {
    const pending = lookups.current;
    if (signal.aborted || attempt.threadId !== conversationId || parent.threadId !== conversationId || pending.has(attempt.runId)) return;
    pending.add(attempt.runId);
    try { await readConfirmation(parent, attempt, kind, locationId, signal, accept); }
    finally { pending.delete(attempt.runId); }
  }

  async function readConfirmation(parent: ChatRun, attempt: ChatRun, kind: OneEarthAgUiInterruptRecord["kind"],
    locationId: string | undefined, signal: AbortSignal, accept?: () => void) {
    update(attempt, { reading: true, problem: "", status: "正在核对原确认的接续运行…", record: undefined, answer: undefined,
      interrupt: undefined, draft: undefined, delivery: undefined });
    const access = await confirmationAccess(parent, signal).catch(() => undefined);
    for (let index = 0; index < 6; index++) {
      signal.throwIfAborted();
      if (!access) break;
      const checked = await resolveConfirmedChild(parent, attempt, locationId,
        () => access.read(kind).catch(() => undefined),
        (original, claim, tried, location) => readClaimedNativeTurn(original, claim, signal, tried, location).catch(() => undefined));
      signal.throwIfAborted();
      if (checked) {
        try {
          // Keep the authenticated child object intact. A status-only lookup
          // does not consume this draft, even if the original claim is visible.
          const record = await readConfirmationArchive(checked.child, signal, child => recoverNativeChat(child, signal, {
            onAccepted: () => {}, onLifecycle: () => {},
          }));
          signal.throwIfAborted();
          archive(record, attempt);
          update(parent, { interrupt: checked.claim });
          if (checked.own) accept?.();
        } catch {
          if (!signal.aborted) update(attempt, { reading: false, unverified: true, problem: "原确认的续接归档尚不可核实。已保留原确认与草稿。", status: "" });
        }
        return;
      }
      if (index < 5) await wait(260, signal);
    }
    update(attempt, { reading: false, unverified: true, problem: "原确认的接续运行尚无法核实。已保留原确认与草稿。", status: "" });
  }

  const [reload, setReload] = useState(0);
  useLayoutEffect(() => {
    // Abort synchronously on a keyed workspace switch, before any old callbacks
    // can change the draft or claim an operation in the next conversation.
    const controller = new AbortController(); life.current = controller;
    const signal = AbortSignal.any([controller.signal, accountSignal]);
    lookups.current = new Set();
    setTurns([]); setChatError(""); setHistoryReady(false); setPendingBlocked(false);
    setState(undefined); setRangeRestoring(true);
    const ranges = savedWorkspaceActionHandles(conversationId).then(async handles => {
      for (const handle of handles) if ((handle.status === "accepted" || handle.status === "submitted") &&
          ["adopt_research_range", "clear_research_range"].includes(handle.capability)) {
        await restoreRange(handle, signal).catch(error => { if (!signal.aborted) setRangeError(message(error)); });
      }
    }).catch(error => { if (!signal.aborted) setRangeError(message(error)); });
    void Promise.all([reloadRange(signal), ranges]).then(() => {
      if (!signal.aborted) setRangeRestoring(false);
    });

    void savedChatRecovery(conversationId).then(index => {
      signal.throwIfAborted();
      // Reserve slots before starting reads. Response order and an explicitly
      // linked older answer must not decide which turn becomes the parent.
      const plan = restorationPlan(conversationId, index, openedRecord);
      const { slots, error } = plan;
      const pendingOnly = "pendingOnly" in plan && plan.pendingOnly===true;
      setTurns(slots);
      if (openedRecord) archive(openedRecord);
      if (error) setChatError(error);
      setPendingBlocked(pendingOnly);
      if (!error || pendingOnly) setHistoryReady(true);
      for (const run of slots) {
        if (run.runId === openedRecord?.id) {
          if (ownsArchive(run, openedRecord) && !run.confirmationRead) void promote(run, signal);
          continue;
        }
        const accept = () => acceptRecovered(run.runId);
        if (run.confirmationRead) {
          void recoverConfirmation(run.confirmationRead.parent, run, undefined, undefined, signal, accept).catch(() => {
            if (!signal.aborted) update(run, { reading: false, unverified: true, problem: "原确认的接续运行尚无法核实。", status: "" });
          });
        } else void lookup(run, signal);
      }
    }).catch(() => {
      if (signal.aborted) return;
      if (openedRecord) archive(openedRecord);
      setChatError("暂时无法核对研究历史，请刷新后重试。");
    });
    return () => controller.abort();
  }, [conversationId, openedRecord, acceptRecovered, reload]);

  useEffect(() => {
    const abort = new AbortController();
    setExecutorError("");
    setProfiles([]);
    void runtimeExecutorCatalog(AbortSignal.any([abort.signal, AbortSignal.timeout(8500)]))
      .then(value => { if (!abort.signal.aborted) {
        // Keep unavailable defaults so a temporary outage cannot silently change model providers.
        setProfiles(value.profiles);
        if(!value.profiles.some(profile => profile.availability.state === "available")) setExecutorError("研究模型暂不可用，可以先查找资料。");
      } })
      .catch(error => { if (!abort.signal.aborted) setExecutorError(message(error)); });
    return () => abort.abort();
  }, [executorRetry]);

  async function send(input: { question: string; frame?: BrowserTurnFrame; validateAttachments: (signal: AbortSignal) => Promise<{ items: (Dataset | Reference)[]; paperHead?: PaperHead; recheck: () => void; onPaperRefusal: (error: ChatResponseError) => void }>;
    onSubmitting: () => void; onNotSubmitted: (message: string) => void; executor?: RuntimeExecutorProfile; readHead: (signal: AbortSignal) => Promise<CoverageHead>;
    advance?: PrepareAdvance; onAdvanceConflict?: (problem: string) => void;
    runId: string; onAccepted: (runId: string, guard?: GuardDraft) => void; parent?: Turn; reply?: TurnReply }) {
    const { executor, parent, reply } = input;
    if (chatGate.current || (rangeGate.current && !(parent && reply)) || !input.question.trim()) return;
    if (life.current.signal.aborted || accountSignal.aborted) return;
    if (restoring || (historyBlocked && !(parent && reply))) { input.onNotSubmitted("请先核对原研究记录，或新建研究。"); return; }
    chatGate.current = true; setSending(true); setChatError("");
    const signal = workSignal();
    const run = { runId: input.runId, threadId: conversationId, turnId: randomId() };
    const accessKey = newWorkspaceOperationAccessKey();
    liveProgress.current=run;
    const transport = new AbortController();
    const cancel = () => transport.abort(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    let onPaperRefusal: ((error: ChatResponseError) => void) | undefined;
    let began = false, accepted = false;
    let confirmationKind: OneEarthAgUiInterruptRecord["kind"];
    let confirmationRead: ConfirmationRead | undefined;
    let rereadConfirmation: (() => Promise<OneEarthAgUiInterruptRecord>) | undefined;
    let advance: ReturnType<PrepareAdvance> | undefined;
    let promotion: Promise<void> | undefined;
    const acceptedBy = (source: "run-started" | "original-lookup") => {
      if (accepted || signal.aborted) return;
      accepted = true;
      if (reply) { input.onAccepted(run.runId); return; }
      let guard: GuardDraft | undefined;
      try { guard = advance?.accepted(source); }
      catch { guard = () => false; }
      promotion = promote(run, signal, () => input.onAccepted(run.runId, guard));
    };
    const accept = () => acceptedBy("run-started");
    const recovered = () => { acceptedBy("original-lookup"); return promotion; };
    try {
      checkContinuation(conversationId, turns, parent, !!reply);
      if (!reply && hasAccount()) {
        if (!input.advance) throw Error("请先核对当前会话进度。");
        advance = input.advance(run);
        if (advance.record.stamp.effectiveParent !== (parent?.runId ?? null) ||
            advance.record.stamp.scopeRevision !== state?.revision) throw Error("请重新核对上轮与研究范围。");
      }
      let question = input.question.trim();
      let resume: ResumeEntry | undefined;
      let recheckDraft = () => {};
      let submission: ReturnType<typeof newTurnSubmission> | ReturnType<typeof confirmationSubmission>;
      if (parent && reply) {
        if (parent.threadId !== conversationId) throw Error("原确认卡不属于当前会话。");
        const verified = await confirmationAccess(parent, signal);
        const claim = await verified.read("choice" in reply ? "question-check" : "clarification");
        const text = confirmationMessage(claim, reply);
        signal.throwIfAborted();
        if (text === undefined) throw Error("原确认卡、原问题或答复无法核对，请读取原任务。");
        question = text; resume = { interruptId: parent.runId, status: "resolved", payload: reply };
        confirmationKind = claim.kind;
        confirmationRead = { parent, kind: confirmationKind };
        rereadConfirmation = () => verified.read(claim.kind);
        submission = confirmationSubmission(resume, verified.accessKey, claim.operation);
      } else {
        if (!executor) throw Error("当前没有可用的研究执行器。");
        const checked = await loadWorkspaceResearchState(conversationId, signal);
        applyState(checked);
        if (!state || checked.revision !== state.revision || checked.actionId !== state.actionId) throw Error("研究范围已更新。请核对后重新发送。");
        const adopted = checked.range?.scope;
        const reviewedHead = adopted ? await input.readHead(signal) : undefined;
        if (adopted && (!reviewedHead?.current || reviewedHead.revision !== adopted.coverageScope.revision))
          throw Error("当前采用范围的覆盖版本已变更。请重新读取并采用，或明确清除范围。");
        const verified = await input.validateAttachments(signal);
        const attached = verified.items;
        recheckDraft = verified.recheck;
        if (verified.paperHead) onPaperRefusal = verified.onPaperRefusal;
        if (attached.length + Number(!!adopted) > 10) throw Error("本轮最多带入 10 项，请移除部分引用。");
        const sources = new Set(attached.flatMap(item => item.kind === "reference" ? [item.messageId] : []));
        const answerReferenceSources = await Promise.all([...sources].map(async runId => {
          if (!turns.some(turn => turn.runId === runId && turn.threadId === conversationId && turn.answer))
            throw Error("原出处不属于当前研究，请在本会话重新选择。");
          const key = await readChatArchiveAccessKey(runId);
          if (!key) throw Error("原出处缺少可核验的阅读身份，请从同一会话重新打开。");
          return { runId, accessKey: key };
        }));
        // Access to the previous discovery is independently verified, never inferred from the question.
        const lastAnswer = [...turns].reverse().find(turn => turn.answer && turn.threadId === conversationId);
        const parentReference = await verifiedChatParentReference(conversationId,parent?.runId,lastAnswer?.runId,signal);
        signal.throwIfAborted();
        submission = newTurnSubmission({ ...scopedQuestionContext(attached, null), ...(input.frame ? {browserTurnFrame:input.frame} : {}) }, checked, executor.selection, parent?.runId,
          answerReferenceSources, verified.paperHead, parentReference);
      }
      const toolMessages = parent && !resume ? (await loadNativeWorkspaceMessages(conversationId, [parent.runId], signal)).messages : [];
      const latestHistory = await savedChatRecovery(conversationId);
      signal.throwIfAborted();
      checkSavedHead(conversationId, turns, latestHistory, resume ? parent : undefined);
      const showSubmitting = () => {
        input.onSubmitting();
        insert({ ...run, question, status: "正在提交…", reading: true, confirmationRead });
      };
      const ids = toolMessages.flatMap(item => item.role === "tool" ? [item.toolCallId] : []);
      const recheck = () => { signal.throwIfAborted(); recheckDraft(); advance?.check(); advance?.checkTools(ids); };
      let proof: ReturnType<ReturnType<PrepareAdvance>["dispatch"]> | undefined;
      const post = () => submitNativeChat(run, question, proof ? { ...submission, ...proof } : submission, transport, { ...blankProgress,
        onAccepted: () => {
          if (!confirmationRead) accept();
          if (!signal.aborted && liveProgress.current===run) update(run, { status: "正在研究…" });
        },
        onDraft: draft => update(run, { draft }),
        onResearchProgress: progress => { if (!signal.aborted) update(run,{progress}); },
        onStep: step => {
          if (!signal.aborted && liveProgress.current===run)
            update(run,{status:step.stage || "正在研究…",pendingDiscovery:step.runtimePhase?.acceptance==="unconfirmed"});
        },
      }, accessKey, resume, toolMessages, undefined, resume ? undefined : recheck);
      let result: Awaited<ReturnType<typeof post>>;
      if (resume && parent) {
        const parentRunId = parent.runId, parentTurnId = parent.turnId;
        result = await submitAfterLocalSave(() => saveNativeResumeDelivery(conversationId, {
          id: run.runId, userMessageId: run.turnId, parentRunId, parentTurnId,
        }, accessKey), signal, () => {
          showSubmitting(); began = true;
          return post();
        });
      } else if ("context" in submission) {
        const { context, workspaceResearch } = submission;
        result = await submitPreparedTurn(() => prepareChatDelivery(conversationId, { id: run.runId, attempt: {
          query: question, userMessageId: run.turnId, context, workspaceKey: conversationId,
          ...(workspaceResearch ? { researchRangeRevision: workspaceResearch.revision, workspaceResearch } : {}),
        } }, accessKey, advance?.record, turns.filter(item=>item.deferred)), signal, recheck, () => {
          began = true;
          const pending = post();
          showSubmitting();
          return pending;
        }, () => {
          proof = advance?.dispatch(ids);
        });
      } else throw Error("无法保存本次请求。");
      signal.throwIfAborted();
      if (result && "response" in result) {
        if (!confirmationRead) {
          accept();
          // Finishing this very turn changes the visible parent and retires
          // its draft guard. Commit acceptance before publishing that change.
          if (promotion) await promotion;
          signal.throwIfAborted();
        }
        update(run, { answer: result.response, interrupt: result.interrupt, delivery: result.researchDelivery, status: "已完成", reading: false });
        const record = result.record ?? await loadResearchRecord(run.runId, signal).catch(() => undefined);
        if (record?.id === run.runId && record.conversationId === run.threadId && record.turnId === run.turnId && !signal.aborted) {
          archive(record);
          if (confirmationRead) accept();
        } else if (confirmationRead) await recoverConfirmation(confirmationRead.parent, run, confirmationRead.kind, undefined, signal, accept);
        if (parent && rereadConfirmation) void rereadConfirmation().then(claim => {
          if (!signal.aborted && claim.resumedBy === run.runId) update(parent, { interrupt: claim });
        }).catch(() => {});
      } else {
        if (confirmationRead) {
          const locationId = result && "conflict" in result ? result.locationId : undefined;
          update(run, { confirmationRead: { ...confirmationRead, locationId } });
          await recoverConfirmation(confirmationRead.parent, run, confirmationRead.kind, locationId, signal, accept);
        }
        else await lookup(run, signal, recovered);
      }
    } catch (error) {
      if (began && !reply && !accepted && (isBeforeChatPostFailure(error) || isDefiniteAdvanceRefusal(error) || isRejectedChatPost(error))) {
        try { await rejectPreparedChat(conversationId, run.runId); }
        catch {
          if (!signal.aborted) update(run, { reading: false, unverified: true, problem: "本地状态尚未清理，请按原编号核对。" });
          return;
        }
        if (!signal.aborted) {
          setTurns(items => items.filter(item => !sameTurn(item, run)));
          if (error instanceof ChatResponseError) onPaperRefusal?.(error);
          if (advance && !isBeforeChatPostFailure(error)) input.onAdvanceConflict?.(message(error));
          input.onNotSubmitted(message(error));
        }
        return;
      }
      if (signal.aborted || (!began && error instanceof Error && error.name === "AbortError")) return;
      if (began && !accepted && error instanceof ChatResponseError) onPaperRefusal?.(error);
      if (began && !reply && !accepted) {
        if (error instanceof ChatResponseError && error.code === "RUN_ID_CONFLICT")
          update(run, { problem: message(error), status: "", reading: false, unverified: true });
        else await lookup(run, signal, recovered);
      }
      else if (began && !(error instanceof ChatResponseError) && parent && reply) await recoverConfirmation(parent, run, confirmationKind, undefined, signal, accept);
      else if (began && !reply) await lookup(run, signal, recovered);
      else if (began) update(run, { problem: message(error), status: "", reading: false,
        ...(confirmationRead && error instanceof ChatResponseError && error.code === "RESUME_LOCATION_INVALID"
          ? { confirmationRead: { ...confirmationRead, rejectedLocation: true } } : {}) });
      else { setChatError(message(error)); input.onNotSubmitted(message(error)); }
    } finally {
      if (promotion) await promotion;
      if (liveProgress.current===run) liveProgress.current=undefined;
      signal.removeEventListener("abort", cancel); chatGate.current = false; setSending(false);
    }
  }

  async function reread(turn: Turn) {
    if (turn.threadId !== conversationId || !turns.some(item => sameTurn(item, turn))) return;
    const context = turn.confirmationRead;
    if (!context) return lookup(turn);
    if (context.rejectedLocation) return;
    await recoverConfirmation(context.parent, turn, context.kind, context.locationId, workSignal());
  }

  async function stop(turn: Turn) {
    const signal = workSignal();
    if (signal.aborted || turn.threadId !== conversationId || !turns.some(item => sameTurn(item, turn) && item.reading)) return;
    try {
      await cancelChatRequest(turn.runId, signal);
      if (!signal.aborted) await reread(turn);
    } catch (error) { if (!signal.aborted) setChatError(message(error)); }
  }

  function defer(turn: Turn) {
    if (turn.historySave || !turn.canDefer || !turn.unverified || turn.reading || chatGate.current || rangeGate.current) return;
    update(turn, { deferred:true, unverified:false, canDefer:false, problem:"待核对。原编号仍可重读，请勿重复发送原问题。" });
  }
  const reloadHistory=(beforeReload:()=>void)=>{
    if (chatGate.current || rangeGate.current) return;
    beforeReload();
    setReload(n=>n+1);
  };
  return { pendingCard, defer, savingHistory, retryHistorySave, reloadHistory, state, rangeError, rangeBusy, restoring, changeRange, reloadRange, profiles, executorError,
    retryExecutor: () => retryExecutor(value => value + 1), turns, chatError, sending, send, stop, lookup: reread };
}
