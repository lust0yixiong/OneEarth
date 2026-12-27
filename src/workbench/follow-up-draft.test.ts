import assert from "node:assert/strict";
import test from "node:test";
import type { ResearchRecord } from "../domain/runtime-client";
import { activeDraftFeedback, applyFollowUp, followUpFromRecord, type DraftEditor, type FollowUp } from "./follow-up-draft";
import { consumeDraft, snapshotDraft } from "./composer";

const initial: DraftEditor = { draft: { conversation: "thread", text: "", revision: "empty", attachments: [] } };
const proposal: FollowUp = { conversation: "thread", runId: "run", turnId: "turn", version: "receipt", text: "核对同轮资料" };

test("a real fill changes the revision, announces once, and does not submit or re-fill on a repeat", () => {
  const result = applyFollowUp(initial, proposal, proposal, "new");
  assert.equal(result.draft.text, proposal.text);
  assert.equal(result.draft.revision, "new");
  assert.equal(activeDraftFeedback(result, proposal)?.kind, "filled");
  assert.equal(applyFollowUp(result, proposal, proposal, "another"), result);
  const withdrawn = { ...result, draft: { ...result.draft, text: "", revision: "withdrawn" } };
  assert.equal(activeDraftFeedback(withdrawn, proposal), undefined);
  assert.equal(applyFollowUp(withdrawn, proposal, proposal, "refill").feedback?.kind, "filled");
});

test("same-text manual re-edit counts as a new edit and survives an old submit acknowledgement", () => {
  const filled = applyFollowUp(initial, proposal, proposal, "generated");
  const submitted = snapshotDraft(filled.draft, "op", true, []);
  const reedited = { ...filled, draft: { ...filled.draft, revision: "hand-edit" } };
  assert.equal(activeDraftFeedback(reedited, proposal), undefined);
  const preserved = applyFollowUp(reedited, proposal, proposal, "ignored");
  assert.equal(preserved.draft, reedited.draft);
  assert.equal(preserved.feedback?.kind, "preserved");
  assert.deepEqual(consumeDraft(preserved.draft, submitted, "op"), preserved.draft);
});

test("only the current verified follow-up can produce a state receipt", () => {
  const receipt = (followUp: string): ResearchRecord => ({
    id: proposal.runId, conversationId: proposal.conversation, turnId: proposal.turnId, created: 1, updated: 1,
    question: "original", result: { message: "answer", answerNotes: { sources: [], limitation: "", followUp, reviewed: 0, elapsedMs: 0, executor: "fixture" } },
  });
  assert.equal(followUpFromRecord(undefined), undefined);
  assert.equal(followUpFromRecord(receipt(" ")), undefined);
  assert.equal(followUpFromRecord(receipt("x".repeat(4001))), undefined);
  assert.equal(followUpFromRecord(receipt(proposal.text))?.text, proposal.text);
  for (const current of [undefined, { ...proposal, runId: "other" }, { ...proposal, version: "stale" }, { ...proposal, text: "changed" }])
    assert.equal(applyFollowUp(initial, proposal, current, "refused"), initial);
  assert.equal(activeDraftFeedback(applyFollowUp(initial, proposal, proposal, "new"), { ...proposal, conversation: "switched" }), undefined);
});
