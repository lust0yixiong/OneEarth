import type { ResearchProgress } from "../domain/native-agui-research-progress";
import { verifiedChatParentReference } from "../domain/chat-operation-parent";
import type { BrowserTurnFrame } from "../domain/turn-context";
import { useEffect, useRef, useState } from "react";
import type { ResumeEntry } from "@ag-ui/core";
import type { PaperHead } from "../domain/current-paper-client";
import { accountSignal } from "../domain/account-runtime";
import type { RuntimeExecutorProfile } from "../domain/runtime-executor-capabilities";
import { runtimeExecutorCatalog } from "../domain/runtime-executor-client";
import { cancelChatRequest, loadResearchRecord, loadWorkspaceResearchState, type ResearchRecord } from "../domain/runtime-client";
import { randomId } from "../domain/id";
import type { WorkspaceResearchAction, WorkspaceResearchState } from "../domain/workspace-research-state";
import { duringRangeSubmission, readWorkspaceResearchOperation, submitWorkspaceResearchOperation, WorkspaceResearchOperationError } from "../domain/workspace-research-client";
import { newWorkspaceOperationAccessKey } from "../domain/workspace-discovery-client";
import { prepareChatDelivery, readChatArchiveAccessKey, saveNativeResumeDelivery, savedChatOperationRuns, savedWorkspaceActionHandles, saveWorkspaceActionHandle,
  type ChatOperationRunHandle, type WorkspaceActionHandle } from "../domain/session-storage";
import { loadNativeWorkspaceMessages, readClaimedNativeTurn, recoverNativeChat, submitNativeChat, type ChatRun } from "../domain/native-chat-client";
import { readOneEarthAgUiInterruptRecord, type OneEarthAgUiInterruptRecord } from "../domain/native-ag-ui";
import { ChatResponseError } from "../domain/chat-response";
import { scopedQuestionContext, type ScopeItem } from "../domain/question-scope";
import type { DiscoveryResponse } from "../domain/types";
import type { ResearchDelivery } from "../domain/research-delivery";
import { wait, type CellMaterials, type CoverageHead } from "./coverage";
import { confirmationMessage, confirmationSubmission, newTurnSubmission, submitPreparedTurn, type TurnReply } from "./chat-submission";
import { readConfirmationArchive, resolveConfirmedChild, submitAfterLocalSave } from "./confirmation-recovery";
import { confirmationAccess } from "./confirmation-access";

type Dataset = Extract<ScopeItem, { kind: "dataset" }>;
type Reference = Extract<ScopeItem, { kind: "reference" }>;
type ConfirmationRead = { parent: ChatRun; kind?: OneEarthAgUiInterruptRecord["kind"]; locationId?: string; rejectedLocation?: boolean };
export type Turn = ChatRun & { progress?:ResearchProgress; question: string; answer?: DiscoveryResponse; record?: ResearchRecord; delivery?: ResearchDelivery;
  interrupt?: OneEarthAgUiInterruptRecord; confirmationRead?: ConfirmationRead; draft?: string; status?: string; problem?: string; reading?: boolean };
export type { TurnReply } from "./chat-submission";
const message = (error: unknown) => error instanceof Error ? error.message : "运行时暂不可用。";

const blankProgress = {
  onAccepted: () => {}, onDraft: () => {}, onSummary: () => {}, onResearchProgress: () => {}, onStep: () => {}, onLifecycle: () => {},
};

export function useResearch(conversationId: string, openedRecord: ResearchRecord | undefined, acceptRecovered: (runId: string) => void) {
  const [state, setState] = useState<WorkspaceResearchState>();
  const [rangeError, setRangeError] = useState("");
  const [rangeBusy, setRangeBusy] = useState(false);
  const [profiles, setProfiles] = useState<RuntimeExecutorProfile[]>([]);
  const [executorError, setExecutorError] = useState("");
  const [executorRetry, retryExecutor] = useState(0);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [chatError, setChatError] = useState("");
  const [sending, setSending] = useState(false);
  const rangeGate = useRef(false);
  const chatGate = useRef(false);
  const life = useRef(new AbortController());
  const lookups = useRef(new Set<string>());
  const workSignal = () => AbortSignal.any([life.current.signal, accountSignal]);

  function applyState(value: WorkspaceResearchState) {
    setState(previous => previous && previous.revision > value.revision ? previous : value);
  }
  function update(run: ChatRun, patch: Partial<Turn>) {
    setTurns(previous => previous.map(turn => turn.runId === run.runId ? { ...turn, ...patch } : turn));
  }
  function insert(run: Turn) {
    setTurns(previous => previous.some(turn => turn.runId === run.runId) ? previous : [...previous, run]);
  }
  function archive(record: ResearchRecord) {
    const run = { runId: record.id, threadId: record.conversationId, turnId: record.turnId };
    if (run.threadId !== conversationId) return;
    const content = { question: record.question, record, answer: record.result, delivery: record.researchDelivery,
      status: "已归档", reading: false, problem: "", interrupt: readOneEarthAgUiInterruptRecord(record.interrupt, record.id) };
    insert({ ...run, ...content }); update(run, content);
  }

  async function restoreRange(handle: WorkspaceActionHandle, signal: AbortSignal, start?: Awaited<ReturnType<typeof readWorkspaceResearchOperation>>) {
    let current = start;
    for (let attempt = 0; attempt < 20; attempt++) {
      signal.throwIfAborted();
      current ??= await readWorkspaceResearchOperation(handle.conversationId, handle.actionId, handle.accessKey, signal);
      if (current) {
        await saveWorkspaceActionHandle({ ...handle, status: current.status, operationId: current.operationId, stepId: current.stepId });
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
    if (rangeGate.current || chatGate.current || !state) return;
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

  async function lookup(run: ChatRun, signal = workSignal(), onAccepted?: () => void) {
    if (lookups.current.has(run.runId)) return;
    lookups.current.add(run.runId);
    update(run, { reading: true, problem: "", status: "正在读取原任务…", record: undefined, answer: undefined,
      interrupt: undefined, draft: undefined, delivery: undefined });
    try {
      const completed = await recoverNativeChat(run, signal, {
        onAccepted: () => { onAccepted?.(); update(run, { status: "已受理 · 正在读取原任务…" }); },
        onResearchProgress: progress => update(run,{progress}),
        onLifecycle: ({ runtimePhase }) => { if (runtimePhase?.phase === "queued") update(run, { status: "排队中" }); },
      });
      if (!signal.aborted && completed.record) archive(completed.record);
    } catch (error) {
      if (!signal.aborted) update(run, { problem: message(error), status: "", reading: false });
    } finally { lookups.current.delete(run.runId); }
  }

  async function recoverConfirmation(parent: ChatRun, attempt: ChatRun, kind: OneEarthAgUiInterruptRecord["kind"],
    locationId: string | undefined, signal: AbortSignal, accept?: () => void) {
    if (lookups.current.has(attempt.runId)) return;
    lookups.current.add(attempt.runId);
    try { await readConfirmation(parent, attempt, kind, locationId, signal, accept); }
    finally { lookups.current.delete(attempt.runId); }
  }

  async function readConfirmation(parent: ChatRun, attempt: ChatRun, kind: OneEarthAgUiInterruptRecord["kind"],
    locationId: string | undefined, signal: AbortSignal, accept?: () => void) {
    update(attempt, { status: "正在核对原确认的接续运行…", record: undefined, answer: undefined,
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
          archive(record);
          update(parent, { interrupt: checked.claim });
          if (checked.own) accept?.();
          else setTurns(previous => previous.filter(turn => turn.runId !== attempt.runId));
        } catch {
          if (!signal.aborted) update(attempt, { reading: false, problem: "原确认的续接归档尚不可核实。已保留原确认与草稿。", status: "" });
        }
        return;
      }
      if (index < 5) await wait(260, signal);
    }
    update(attempt, { reading: false, problem: "原确认的接续运行尚无法核实。已保留原确认与草稿。", status: "" });
  }

  useEffect(() => {
    const controller = new AbortController(); life.current = controller;
    const signal = AbortSignal.any([controller.signal, accountSignal]);
    void reloadRange(signal);
    if (openedRecord) archive(openedRecord);
    void savedWorkspaceActionHandles(conversationId).then(async handles => {
      for (const handle of handles) if ((handle.status === "accepted" || handle.status === "submitted") &&
          ["adopt_research_range", "clear_research_range"].includes(handle.capability)) {
        await restoreRange(handle, signal).catch(error => { if (!signal.aborted) setRangeError(message(error)); });
      }
    }).catch(() => {});
    void savedChatOperationRuns(conversationId).then((handles: ChatOperationRunHandle[]) => {
      if (signal.aborted) return;
      for (const { runId, turnId, query, resumeParent } of [...handles].reverse()) {
        if (runId === openedRecord?.id) continue;
        const run = { runId, threadId: conversationId, turnId };
        const confirmationRead = resumeParent ? { parent: { ...resumeParent, threadId: conversationId } } : undefined;
        insert({ ...run, question: resumeParent ? "原确认的接续" : query, status: "正在读取原任务…", reading: true, confirmationRead });
        if (confirmationRead) {
          void recoverConfirmation(confirmationRead.parent, run, undefined, undefined, signal, () => acceptRecovered(runId)).catch(() => {
            if (!signal.aborted) update(run, { reading: false, problem: "原确认的接续运行尚无法核实。", status: "" });
          });
        } else void lookup(run, signal, () => acceptRecovered(runId));
      }
    }).catch(error => { if (!signal.aborted) setChatError(message(error)); });
    return () => controller.abort();
  }, [conversationId, openedRecord, acceptRecovered]);

  useEffect(() => {
    const abort = new AbortController();
    setExecutorError("");
    void runtimeExecutorCatalog(AbortSignal.any([abort.signal, AbortSignal.timeout(8500)]))
      .then(value => { if (!abort.signal.aborted) {
        const available=value.profiles.filter(profile => profile.availability.state === "available");
        setProfiles(available);
        if(!available.length) setExecutorError("研究模型暂不可用，可以先查找资料。");
      } })
      .catch(error => { if (!abort.signal.aborted) setExecutorError(message(error)); });
    return () => abort.abort();
  }, [executorRetry]);

  async function send(input: { question: string; frame?: BrowserTurnFrame; validateAttachments: (signal: AbortSignal) => Promise<{ items: (Dataset | Reference)[]; paperHead?: PaperHead; recheck: () => void; onPaperRefusal: (error: ChatResponseError) => void }>;
    onSubmitting: () => void; onNotSubmitted: (message: string) => void; executor?: RuntimeExecutorProfile; readHead: (signal: AbortSignal) => Promise<CoverageHead>;
    runId: string; onAccepted: (runId: string) => void; parent?: Turn; reply?: TurnReply }) {
    const { executor, parent, reply } = input;
    if (chatGate.current || (rangeGate.current && !(parent && reply)) || !input.question.trim()) return;
    chatGate.current = true; setSending(true); setChatError("");
    const signal = workSignal();
    const run = { runId: input.runId, threadId: conversationId, turnId: randomId() };
    const accessKey = newWorkspaceOperationAccessKey();
    const transport = new AbortController();
    const cancel = () => transport.abort(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    let onPaperRefusal: ((error: ChatResponseError) => void) | undefined;
    let began = false, accepted = false;
    let confirmationKind: OneEarthAgUiInterruptRecord["kind"];
    let confirmationRead: ConfirmationRead | undefined;
    let rereadConfirmation: (() => Promise<OneEarthAgUiInterruptRecord>) | undefined;
    const accept = () => { if (!accepted && !signal.aborted) { accepted = true; input.onAccepted(run.runId); } };
    try {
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
      const showSubmitting = () => {
        input.onSubmitting();
        insert({ ...run, question, status: "正在提交…", reading: true, confirmationRead });
      };
      const post = () => submitNativeChat(run, question, submission, transport, { ...blankProgress,
        onAccepted: () => { if (!confirmationRead) accept(); update(run, { status: "正在研究…" }); },
        onDraft: draft => update(run, { draft }),
        onResearchProgress: progress => update(run,{progress}),
        onStep: step => update(run, { status: step.stage || "正在研究…" }),
      }, accessKey, resume, toolMessages);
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
        } }, accessKey), signal, recheckDraft, () => {
          began = true;
          const pending = post();
          showSubmitting();
          return pending;
        });
      } else throw Error("无法保存本次请求。");
      if (result && "response" in result) {
        if (!confirmationRead) accept();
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
        else await lookup(run, signal, accept);
      }
    } catch (error) {
      if (signal.aborted || (!began && error instanceof Error && error.name === "AbortError")) return;
      if (began && !accepted && error instanceof ChatResponseError) onPaperRefusal?.(error);
      if (began && !(error instanceof ChatResponseError) && parent && reply) await recoverConfirmation(parent, run, confirmationKind, undefined, signal, accept);
      else if (began && !(error instanceof ChatResponseError)) await lookup(run, signal, accept);
      else if (began) update(run, { problem: message(error), status: "", reading: false,
        ...(confirmationRead && error instanceof ChatResponseError && error.code === "RESUME_LOCATION_INVALID"
          ? { confirmationRead: { ...confirmationRead, rejectedLocation: true } } : {}) });
      else { setChatError(message(error)); input.onNotSubmitted(message(error)); }
    } finally {
      signal.removeEventListener("abort", cancel); chatGate.current = false; setSending(false);
    }
  }

  async function reread(turn: Turn) {
    if (turn.threadId !== conversationId) return;
    const context = turn.confirmationRead;
    if (!context) return lookup(turn);
    if (context.rejectedLocation) return;
    await recoverConfirmation(context.parent, turn, context.kind, context.locationId, workSignal());
  }

  async function stop(turn: Turn) {
    try { await cancelChatRequest(turn.runId, workSignal()); await reread(turn); }
    catch (error) { setChatError(message(error)); }
  }

  return { state, rangeError, rangeBusy, changeRange, reloadRange, profiles, executorError,
    retryExecutor: () => retryExecutor(value => value + 1), turns, chatError, sending, send, stop, lookup: reread };
}
