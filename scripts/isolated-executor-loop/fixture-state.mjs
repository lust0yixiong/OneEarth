import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export const directQuestion = "比例尺表示什么？";
export const researchQuestion = "用已有资料判断这处冰川是否有观测记录";
export const directAnswer = "比例尺表示图上距离与实际距离的比例。";
export const pendingAnswer = "资料检索已登记，等待 OneEarth 回执。";
export const models = { codex: "gpt-5.4", claude: "claude-sonnet-4-6" };
export const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
export function nextQuery(receipt, ordinal) {
  assert.ok(receipt.result?.batchId);
  return researchQuestion + "，继续核对批次 " + receipt.result.batchId + "（第" + ordinal + "项）";
}
export function checkpointOrdinal(checkpoint) { return checkpoint?.ordinal ?? 1; }
export function parkFile(checkpoint) { return checkpoint?.ordinal ? "park-" + checkpoint.callId + ".json" : "park.json"; }
export function resumeKey(receipt) {
  const id = receipt.resumeId ?? receipt.callId;
  assert.match(id, /^[A-Za-z0-9_.:-]{1,200}$/u);
  return id;
}
const nativeId = /^[A-Za-z0-9_:-]{1,128}$/u;

export function read(directory, file) {
  try {
    return JSON.parse(readFileSync(join(directory, file), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

export function save(directory, file, value) {
  const temporary = join(directory, file + "." + randomUUID() + ".tmp");
  writeFileSync(temporary, JSON.stringify(value) + "\n", { flag: "wx", mode: 0o600 });
  renameSync(temporary, join(directory, file));
}

export function log(directory, file, entry) {
  appendFileSync(join(directory, file), JSON.stringify({ at: Date.now(), ...entry }) + "\n", { mode: 0o600 });
}

export function readLog(directory, file) {
  try {
    return readFileSync(join(directory, file), "utf8").split("\n").filter(Boolean).map(JSON.parse);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return [];
  }
}

export async function waitFor(readValue, description, { duration = 12_000, signal } = {}) {
  const deadline = Date.now() + duration;
  do {
    signal?.throwIfAborted();
    const value = readValue();
    if (value) return value;
    await delay(20, undefined, { signal });
  } while (Date.now() < deadline);
  throw Error("Timed out waiting for " + description);
}

export function validateContext({ runId, conversationId, turnId, query }) {
  for (const id of [runId, conversationId, turnId]) assert.match(id, uuid);
  assert.ok(query === directQuestion || query === researchQuestion, "Use an exact synthetic OneEarth question");
}

export function validateCheckpoint(checkpoint, kind, context) {
  assert.deepEqual(Object.keys(checkpoint).sort(), [
    "callId", "conversationId", "kind", "priorTurnId", "receiptId", "rootTurnId", "runId", "threadId", "turnId", "version",
    ...(checkpoint.ordinal === undefined ? [] : ["ordinal"]),
  ].sort());
  if (checkpoint.ordinal !== undefined) assert.ok(Number.isSafeInteger(checkpoint.ordinal) && checkpoint.ordinal >= 1 && checkpoint.ordinal <= 8);
  assert.equal(checkpoint.version, 1);
  assert.equal(checkpoint.kind, kind);
  for (const field of ["runId", "conversationId", "turnId"]) assert.equal(checkpoint[field], context[field]);
  for (const field of ["callId", "threadId", "priorTurnId", "rootTurnId"]) assert.match(checkpoint[field], nativeId);
  assert.match(checkpoint.receiptId, uuid);
  if (kind === "claude") assert.match(checkpoint.threadId, uuid);
}

export function pendingReceipt(checkpoint, operationId) {
  assert.match(operationId, uuid);
  const { runId, callId, receiptId } = checkpoint;
  return { status: "pending", receiptId, runId, callId, operationId };
}

export function checkReceipt(receipt, checkpoint) {
  for (const field of ["runId", "callId", "receiptId"]) assert.equal(receipt[field], checkpoint[field]);
  assert.match(receipt.operationId, uuid);
  assert.ok(receipt.status === "complete" || receipt.status === "failed");
  if (receipt.result !== undefined) {
    assert.equal(receipt.status, "complete");
    const { batchId, complete, itemIds, catalogueCount } = receipt.result;
    assert.match(batchId, uuid);
    assert.equal(typeof complete, "boolean");
    assert.ok(Array.isArray(itemIds) && itemIds.length === catalogueCount && catalogueCount <= 24);
  }
}
