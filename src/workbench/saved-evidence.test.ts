import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { readOpenedReference, savedEvidence, savedReferenceKey, savedSourceDisplay } from "./saved-evidence";
import type { ResearchRecord } from "../domain/runtime-client";

const run = "a99dd868-74fa-4be7-9429-12735b77aa03";
const turn = "77287cc1-f50d-48cf-9dad-da6df6b40f76";
const conversationId = "2b078c06-59ef-4d49-a535-fbad99597c65";
const operationId = "ec8dd923-9e9e-4049-9861-82eb0a9aca2f";
const stepId = "c3bce13e-29b2-48dc-8c0f-ae37fadbe358";
const reference = { kind: "web", title: "Archived source", url: "https://example.invalid/record", sourceChannel: "web" } as const;

function versionFor(id: string, turnId: string, message: string) {
  return createHash("sha256").update(JSON.stringify([id, turnId, message])).digest("hex");
}

function archive(version = "publisher-v1"): ResearchRecord {
  const message = "original read";
  const savedSource = { title: reference.title, url: reference.url, version, snippet: "", pageExcerpt: "Original reading", stage: "page-excerpt" as const };
  const identity = { operationId, stepId, capability: "research_web" as const, status: "complete" as const };
  return {
    id: run, turnId: turn, conversationId, question: "Fixture", created: 1, updated: 1,
    researchDelivery: { schema: 1, version: versionFor(run, turn, message), receipts: [identity] },
    result: { message, answerNotes: { references: [reference], sources: [], limitation: "", followUp: "", reviewed: 1, elapsedMs: 1, executor: "test" },
      answerReferenceFacts: [{ sourceRunId: run, sourceTurnId: turn, number: 1, citationNumber: 1, reference, savedSource,
        workspaceWebReceipt: { operationId, stepId } }],
      runtimeActionReceipts: [{ ...identity, result: { mode: "read", complete: true, searches: [
        { engine: "原站读取", query: reference.url, status: "done", kind: "source-read", hits: [savedSource] },
      ] } }],
    },
  };
}

test("the archived action, exact reference, and saved read version must all remain readable", () => {
  const record = archive();
  const key = savedReferenceKey(record, 1);
  assert.ok(key);
  const opened = readOpenedReference(record, 1, key);
  assert.ok(opened);
  assert.equal(opened.source.kind, "web");
  assert.equal(savedSourceDisplay(opened)?.summary, "Original reading");

  const newer = archive("publisher-v2");
  assert.notEqual(savedReferenceKey(newer, 1), key);
  assert.equal(readOpenedReference(newer, 1, key), undefined);
  assert.equal(savedReferenceKey({ ...record, turnId: run }, 1), undefined);
  assert.equal(readOpenedReference(undefined, 1, key), undefined);
  const originalFact = record.result.answerReferenceFacts![0];
  for (const changed of [
    { ...originalFact, workspaceWebReceipt: { operationId, stepId: turn } },
    { ...originalFact, reference: { ...reference, title: "other identity" } },
    { ...originalFact, savedSource: { ...originalFact.savedSource!, version: "unrelated-v3" } },
  ]) {
    assert.equal(readOpenedReference({ ...record, result: { ...record.result, answerReferenceFacts: [changed] } }, 1, key), undefined);
  }
  const delivery = record.researchDelivery!;
  const unrelated = { ...record, researchDelivery: { ...delivery, receipts: [...delivery.receipts, {
    operationId: turn, stepId: run, capability: "set_map_control" as const, status: "cancelled" as const,
  }] } };
  assert.equal(savedReferenceKey(unrelated, 1), key);
});

test("an inherited read requires the exact currently authorized original round", () => {
  const original = archive();
  const id = "4354aac0-ba52-4287-aead-0781fc069c30", turnId = "f799f149-57fa-4667-b8f2-8d67135eda72";
  const fact = original.result.answerReferenceFacts![0];
  const record: ResearchRecord = { ...original, id, turnId, researchDelivery: undefined,
    result: { ...original.result, runtimeActionReceipts: [], answerReferenceFacts: [
      { ...fact, sourceRunId: id, sourceTurnId: turnId, origin: { sourceRunId: run, sourceTurnId: turn, number: 1 } },
    ] } };
  assert.equal(savedEvidence(record, 1), undefined);
  const origins = new Map([[run, original]]);
  const key = savedReferenceKey(record, 1, origins);
  assert.ok(key);
  assert.equal(readOpenedReference(record, 1, key, origins)?.source.kind, "web");
  assert.equal(readOpenedReference(record, 1, key, new Map()), undefined);
  assert.equal(readOpenedReference(record, 1, key, new Map([[run, archive("later-version")]])), undefined);
  assert.equal(readOpenedReference(record, 1, key, new Map([[run, { ...original, conversationId: turn }]])), undefined);
});
