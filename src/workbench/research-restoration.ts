import type { ChatRun } from "../domain/native-chat-client";
import type { ResearchRecord } from "../domain/runtime-client";
import type { ChatOperationRunHandle } from "../domain/session-storage";
import type { Turn } from "./use-research";

export function sameTurn(a: ChatRun, b: ChatRun) {
  return a.threadId === b.threadId && a.runId === b.runId && a.turnId === b.turnId;
}

export function ownsArchive(run: ChatRun, record: ResearchRecord) {
  return run.threadId === record.conversationId && run.runId === record.id && run.turnId === record.turnId;
}

type Index = { handles: ChatOperationRunHandle[]; missingLatest: boolean; pendingOnly?: true };

// Only the browser's verified handles define this conversation's local history.
// Reading a link can authorize one record without granting its entire thread.
export function restorationPlan(conversation: string, index: Index, linked?: ResearchRecord) {
  if (linked && linked.conversationId !== conversation) throw Error("所选记录不属于当前研究。");
  const handles = [...index.handles].sort((a,b) => a.created - b.created);
  const seen = new Set<string>();
  const slots = handles.map(({conversationId, runId, turnId, query, resumeParent}):Turn => {
    if (conversationId !== conversation || seen.has(runId)) throw Error("研究记录的会话或轮次无法核对。");
    seen.add(runId);
    const parent = resumeParent && { ...resumeParent, threadId: conversation };
    return { runId, turnId, threadId: conversation, question: parent ? "原确认的接续" : query,
      status: "正在读取原任务…", reading: true, ...(parent ? { confirmationRead: { parent } } : {}) };
  });
  if (linked && !slots.some(slot => ownsArchive(slot, linked)))
    return { slots: [], error: "仅可查看这条原始记录。请从历史研究恢复原会话，或新建研究。" };
  if(index.pendingOnly && index.missingLatest)
    return {slots, pendingOnly:true as const, error:"本研究有待核记录暂时无法读取。请先核对原任务，暂不提交新问题。"};
  return { slots, error: index.missingLatest ? "末轮记录缺少可核验的读取凭据。请恢复原记录或新建研究。" : "" };
}

// Retain the position of an interrupted turn even when another tab already
// resolved the same confirmation under a different, authenticated child ID.
export function placeArchive(turns: Turn[], value: Turn, attempt?: ChatRun) {
  const existing = turns.find(item => item.runId === value.runId);
  if (existing && !sameTurn(existing, value)) return turns;
  // A slow read of the original question may still contain a pending claim
  // after its child was authenticated. Do not reopen a resolved confirmation.
  const merged = existing ? { ...existing, ...value } : value;
  if (existing?.interrupt?.resumedBy && value.interrupt?.status === "pending")
    merged.interrupt = existing.interrupt;
  if (!attempt || sameTurn(value, attempt)) return existing
    ? turns.map(item => item === existing ? merged : item) : [...turns, value];
  if (attempt.threadId !== value.threadId) return turns;
  if (existing) return turns.filter(item => !sameTurn(item, attempt))
    .map(item => item === existing ? merged : item);
  return turns.map(item => sameTurn(item, attempt) ? value : item);
}

export function awaitingVerifiedParent(turns: Turn[]) {
  if (turns.some(turn => turn.reading)) return true;
  for (let i = turns.length - 1; i >= 0; i--) {
    if (turns[i].unverified) return true;
    if (turns[i].answer) return false;
  }
  return false;
}

// A deliberately deferred lookup is still displayed, but it cannot
// displace the last verified confirmation or select its own parent.
export function pendingConfirmationTurn(turns:Turn[]) {
  const head=[...turns].reverse().find(turn=>!turn.deferred);
  return head?.interrupt?.status==="pending" ? head : undefined;
}

export function checkContinuation(conversation: string, turns: Turn[], parent: Turn | undefined, reply: boolean) {
  if (turns.some(turn => turn.threadId !== conversation) || awaitingVerifiedParent(turns))
    throw Error("请先核对当前研究的上一轮记录。");
  const latest = [...turns].reverse().find(turn => turn.answer || turn.interrupt?.status === "pending");
  if ((parent || latest) && (!parent || !latest || !sameTurn(latest, parent)))
    throw Error("上轮问题与当前研究不符，请重新打开历史研究。");
  if (reply !== (latest?.interrupt?.status === "pending"))
    throw Error("请先核对当前研究的确认项。");
}

// Another tab may have advanced this conversation since the UI was restored.
// Re-read only the current conversation immediately before saving a submission.
export function checkSavedHead(conversation: string, turns: Turn[], index: Index, verifiedCard?:ChatRun) {
  const head = index.handles.filter(handle=>!handle.pending || !turns.some(turn=>turn.deferred &&
    turn.runId===handle.runId && turn.turnId===handle.turnId && turn.threadId===conversation)).sort((a,b) => a.created - b.created).at(-1);
  const latest = [...turns].reverse().find(turn=>!turn.deferred);
  // Only an authenticated reply to this exact current card can continue
  // beside an unreadable pending envelope. Never relax an incomplete index.
  const resuming = verifiedCard && latest?.interrupt?.status==="pending" &&
    latest.threadId===conversation && sameTurn(verifiedCard,latest) && head && !head.pending &&
    head.conversationId===conversation && head.runId===latest.runId && head.turnId===latest.turnId;
  if (index.pendingOnly && resuming) return;
  if (!index.missingLatest) {
    if (!head && !latest) return;
    if (head?.conversationId === conversation && latest?.threadId === conversation) {
      if (head.runId === latest.runId && head.turnId === latest.turnId) return;
      if (head.resumeParent && turns.some(turn => turn.runId === head.resumeParent?.runId &&
          turn.turnId === head.resumeParent.turnId && turn.interrupt?.resumedBy === latest.runId)) return;
    }
  }
  throw Error("当前研究的最新记录已变化或无法核对，请刷新后再发送。");
}
