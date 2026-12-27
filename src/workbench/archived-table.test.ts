import test from "node:test";
import assert from "node:assert/strict";
import type { ResearchRecord } from "../domain/runtime-client";
import { archivedResearchTable } from "./archived-table";
import { originalTurnRecord } from "./grid-workspace";

const ref = { kind: "asset", id: "fixture-source", title: "Fixture source", source: "fixture" } as const;
const archive: ResearchRecord = {
  id: "test-run", turnId: "test-turn", conversationId: "test-conversation", question: "test", created: 1, updated: 1,
  researchDelivery: { schema: 1, version: "d".repeat(64), receipts: [] },
  result: {
    message: "Fixture", research: { caseId: "test", intent: "overview", steps: [],
      rows: [{ index: 4, name: "Name", detail: "Detail", ids: [ref.id, "unread"] }] },
    answerNotes: { references: [ref], sources: [], limitation: "", followUp: "", reviewed: 0, elapsedMs: 0, executor: "fixture" },
    answerReferenceFacts: [{ sourceRunId: "test-run", sourceTurnId: "test-turn", number: 1, citationNumber: 1, reference: ref, publishedVersion: "test-version" }],
  },
};

test("archived answer rows preserve their original version and row number, without unverified references", () => {
  const original = originalTurnRecord(archive, { runId: archive.id, turnId: archive.turnId, threadId: archive.conversationId }, archive.conversationId);
  const object = archivedResearchTable(original);
  assert.equal(object?.ref.version, archive.researchDelivery?.version);
  assert.equal(object?.content.status, "ready");
  if (object?.content.status !== "ready") throw Error("missing original rows");
  assert.deepEqual(object.content.payload.rows, [{ id: "4", number: 4, cells: { name: "Name", detail: "Detail" } }]);
  assert.equal(object.actions, undefined);
});

test("wrong turn, missing version or missing rows never creates a table from answer text", () => {
  const wrong = originalTurnRecord(archive, { runId: archive.id, turnId: "other-turn", threadId: archive.conversationId }, archive.conversationId);
  assert.equal(archivedResearchTable(wrong), undefined);
  assert.equal(archivedResearchTable({ ...archive, researchDelivery: undefined }), undefined);
  assert.equal(archivedResearchTable({ ...archive, result: { message: "| name | value |" } }), undefined);
});

test("an old citation without a shared proof cannot open an archived source", async () => {
  const { archivedEvidenceSource, archivedSourceObjects } = await import("./archived-objects");
  assert.deepEqual(archivedSourceObjects(archive, 1), []);
  assert.equal(archivedEvidenceSource(archive, "1", "source:1"), undefined);
});
