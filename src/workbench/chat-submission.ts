import type { ResumeEntry } from "@ag-ui/core";
import type { ChatExecutorSelection } from "../domain/chat-executor-selection";
import type { PaperHead } from "../domain/current-paper-client";
import type { PreparedChatDelivery } from "../domain/session-storage";
import type { DiscoveryContext } from "../domain/types";
import type { OneEarthAgUiInterruptRecord, OneEarthOperationReply, OneEarthQuestionCheckResumePayload } from "../domain/native-ag-ui";
import type { WorkspaceResearchState, WorkspaceResearchReference } from "../domain/workspace-research-state";
import { clarificationAnswerText } from "../domain/clarification";

export type TurnReply = { optionId?: string; text?: string } | OneEarthQuestionCheckResumePayload;

export async function submitPreparedTurn<T>(prepare: () => Promise<PreparedChatDelivery>, signal: AbortSignal,
  recheck: () => void, submit: () => Promise<T>, onDurable?: () => void) {
  recheck();
  signal.throwIfAborted();
  const prepared = await prepare();
  try {
    recheck();
    signal.throwIfAborted();
    const commit = prepared.begin();
    if (commit) await commit;
    try {
      if (commit) { signal.throwIfAborted(); recheck(); }
      onDurable?.();
    } catch (error) {
      await prepared.abandonBeforePost?.().catch(() => {});
      throw error;
    }
    return await submit();
  } finally {
    // Before begin, the prepared row is invisible to restore. A discard failure
    // cannot turn it into an in-flight operation or mask the transport result.
    await prepared.discard().catch(() => {});
  }
}

export function confirmationMessage(claim: OneEarthAgUiInterruptRecord | undefined, reply: TurnReply) {
  if (!claim || claim.status !== "pending") return;
  if (claim.kind === "question-check") {
    if (!("choice" in reply)) return;
    const original = claim.questionCheck?.originalQuestion;
    if (typeof original !== "string" || !original.trim() || original.length > 4000 || original.includes("\0")) return;
    if (reply.choice === "edited" && (!reply.dataQuestion.trim() || reply.dataQuestion.length > 4000 || reply.dataQuestion.includes("\0"))) return;
    return original;
  }
  if ("choice" in reply) return;
  return clarificationAnswerText(claim.prompt, { parentTaskId: claim.id, ...reply }, { allowConfirmationNote: !!claim.runtimeAction });
}

export function newTurnSubmission(context: DiscoveryContext, state: WorkspaceResearchState, executorSelection: ChatExecutorSelection,
  previousTaskId: string | undefined, answerReferenceSources: { runId: string; accessKey: string }[], paperHead?: PaperHead, parentReference?: {runId:string;accessKey:string}) {
  if(parentReference && parentReference.runId !== previousTaskId) throw Error("上轮资料与当前对话不符。");
  const range = state.range?.scope;
  const bound = range && state.actionId ? { revision: state.revision, actionId: state.actionId } satisfies WorkspaceResearchReference : undefined;
  const scoped = range ? { ...context, filters: structuredClone(range.coverageScope.summary.filters), selection: structuredClone(range.selection),
    gridSystem: range.selection.grid.system, caseId: range.coverageScope.summary.caseId, layer: range.coverageScope.summary.layer,
    camera: { center: range.selection.point, zoom: 1, reason: "提问所选网格" },
  } : context;
  return { context: scoped, executorSelection, ...(bound ? { workspaceResearch: bound } : {}),
    ...(paperHead ? { paperHead } : {}),
    ...(parentReference ? {discoveryRunReference:parentReference} : {}),
    ...(previousTaskId ? { previousTaskId } : {}), ...(answerReferenceSources.length ? { answerReferenceSources } : {}) };
}

export function confirmationSubmission(resume: ResumeEntry, accessKey?: string, operationReply?: OneEarthOperationReply) {
  return { previousTaskId: resume.interruptId, ...(accessKey ? { clarificationReference: { runId: resume.interruptId, accessKey } } : {}),
    ...(operationReply ? { operationReply } : {}) };
}
