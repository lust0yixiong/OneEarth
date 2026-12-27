import type { ResearchRecord } from "../domain/runtime-client";
import type { ComposerState } from "./composer";

export type FollowUp = { conversation: string; runId: string; turnId: string; version?: string; text: string };
export type DraftFeedback = { kind: "filled" | "preserved"; proposal: FollowUp; draftRevision: string };
export type DraftEditor = { draft: ComposerState; feedback?: DraftFeedback };

export function followUpFromRecord(record: ResearchRecord | undefined): FollowUp | undefined {
  const text = record?.result.answerNotes?.followUp;
  if (!record || typeof text !== "string" || !text.trim() || text.length > 4000) return;
  return { conversation: record.conversationId, runId: record.id, turnId: record.turnId,
    version: record.researchDelivery?.version, text };
}

export function sameFollowUp(left: FollowUp | undefined, right: FollowUp | undefined) {
  return !!left && !!right && left.conversation === right.conversation && left.runId === right.runId &&
    left.turnId === right.turnId && left.version === right.version && left.text === right.text;
}

export function applyFollowUp(editor: DraftEditor, requested: FollowUp, current: FollowUp | undefined, revision: string): DraftEditor {
  const { draft, feedback } = editor;
  if (!sameFollowUp(requested, current) || draft.conversation !== requested.conversation) return editor;
  if (feedback?.draftRevision === draft.revision && sameFollowUp(feedback.proposal, requested)) return editor;
  const preserve = !!draft.text.trim();
  return { draft: preserve ? draft : { ...draft, text: requested.text, revision },
    feedback: { kind: preserve ? "preserved" : "filled", proposal: requested,
      draftRevision: preserve ? draft.revision : revision } };
}

export function activeDraftFeedback(editor: DraftEditor, current: FollowUp | undefined) {
  const feedback = editor.feedback;
  return feedback?.draftRevision === editor.draft.revision && sameFollowUp(feedback.proposal, current) ? feedback : undefined;
}
