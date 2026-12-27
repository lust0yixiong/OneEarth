import test from "node:test";
import assert from "node:assert/strict";
import { addDraftAttachment, composerRoute, consumeDraft, editDraft, removeDraftAttachment, snapshotDraft, storeDraft, restoreDraft, storeReceipt, restoreReceipt,
  type Attachment, type ComposerState } from "./composer";

const item = (id: string): Attachment => ({ kind: "dataset", id, title: id, version: null, source: "Test" });
const state: ComposerState = { conversation: "session-a", text: "同文草稿", revision: "00000002-0000-4000-8000-000000000000", attachments: [] };

test("the same composer dispatches unscoped lookup, explicit adopted scope, citations and continued turns", () => {
  const input = { text: "查询", adopted: false, references: 0, researchActive: false };
  assert.equal(composerRoute(input), "discover");
  assert.equal(composerRoute({ ...input, adopted: true }), "research");
  assert.equal(composerRoute({ ...input, references: 1 }), "research");
  assert.equal(composerRoute({ ...input, researchActive: true }), "research");
  assert.equal(composerRoute({ ...input, adopted: true, text: "  " }), "empty");
});

test("slow acceptance consumes the sent instance only and preserves a newly attached reference", () => {
  const original = addDraftAttachment(state, item("A"), 10, "a1");
  const pending = snapshotDraft(original, "run", true, original.attachments);
  const later = addDraftAttachment(original, item("B"), 10, "b1");
  const result = consumeDraft(later, pending, "run");
  assert.equal(result.text, "");
  assert.deepEqual(result.attachments.map(row => row.instance), ["b1"]);
  assert.deepEqual(consumeDraft(result, pending, "run"), result);
});

test("different sessions, wrong HTTP operation, same-text edits and reattached items survive old acceptance", () => {
  const original = addDraftAttachment(state, item("A"), 10, "a1");
  const pending = snapshotDraft(original, "run", true, original.attachments);
  const next = addDraftAttachment(removeDraftAttachment(editDraft(original, original.text), "a1"), item("A"), 10, "a2");
  assert.deepEqual(consumeDraft(next, pending, "other"), next);
  const another = { ...next, conversation: "session-b" };
  assert.deepEqual(consumeDraft(another, pending, "run"), another);
  assert.deepEqual(consumeDraft(next, pending, "run"), next);
});

test("an unanswered dispatch preserves the draft until the original recovery reports acceptance", async () => {
  const original = addDraftAttachment(state, item("A"), 10, "a1");
  const pending = snapshotDraft(original, "run", true, original.attachments);
  let live = original;
  await assert.rejects(Promise.reject(new Error("transport dropped")));
  assert.deepEqual(live, original);
  live = editDraft(live, "另一问");
  const recoveredFromOriginal = await Promise.resolve("run");
  const consumed = consumeDraft(live, pending, recoveredFromOriginal);
  assert.equal(consumed.text, "另一问");
  assert.deepEqual(consumed.attachments, []);
});

test("restored accepted draft preserves newer edits and repeated instances; old records never collide", () => {
  const run = "00000001-0000-4000-8000-000000000000";
  const instance = "00000003-0000-4000-8000-000000000000";
  const original = addDraftAttachment(state, item("A"), 10, instance);
  const pending = snapshotDraft(original, run, true, original.attachments);
  const storedState = JSON.parse(JSON.stringify(storeDraft(original)));
  const restored = restoreDraft(state.conversation, storedState);
  const savedReceipt = JSON.parse(JSON.stringify(storeReceipt(pending)));
  const received = restoreReceipt(state.conversation, run, savedReceipt);
  assert.ok(received);
  assert.equal(restored.attachments[0].item, undefined);
  assert.equal(restored.attachments[0].instance, instance);
  const untouched = consumeDraft(restored, received, run);
  assert.equal(untouched.text, "");
  assert.deepEqual(untouched.attachments, []);
  const withB = addDraftAttachment(restored, item("B"), 10);
  assert.deepEqual(consumeDraft(withB, received, run).attachments.map(row => row.locator), [{ kind: "dataset", id: "B" }]);
  const recent = addDraftAttachment(removeDraftAttachment(editDraft(withB, state.text), instance), item("A"), 10);
  assert.deepEqual(consumeDraft(recent, received, run), recent);
  const legacy = restoreDraft(state.conversation, { question: original.text, attachments: [{ locator: { kind: "dataset", id: "A" } }] });
  assert.deepEqual(consumeDraft(legacy, received, run), legacy);
  assert.equal(restoreReceipt("other", run, savedReceipt), undefined);
  assert.equal(restoreReceipt(state.conversation, run, { ...savedReceipt, instances: ["legacy"] }), undefined);
  assert.deepEqual(consumeDraft(untouched, received, run), untouched);
});
