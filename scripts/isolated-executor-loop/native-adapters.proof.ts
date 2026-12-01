import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import {
  executorDiscoveryTool, readExecutorLoopTool, type ExecutorLoopContext, type ExecutorLoopReceipt, type ExecutorLoopTool,
} from "../../server/executor-loop-contract";
import { createNativeExecutorAdapters, directQuestion, researchQuestion } from "./native-adapters";
import { directAnswer, models, read, readLog, save } from "./fixture-state.mjs";

const root = mkdtempSync("/private/tmp/oneearth-executor-loop-native-proof-");
const databaseFile = join(root, "admissions.sqlite");
const sql = new DatabaseSync(databaseFile);
sql.exec(
  "CREATE TABLE admissions (run_id TEXT PRIMARY KEY, operation_id TEXT UNIQUE, tool TEXT, committed_at INTEGER);",
);
const proof = [];
const signal = AbortSignal.timeout(90_000);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function context(kind: keyof typeof models, query: string): ExecutorLoopContext {
  return {
    runId: randomUUID(), conversationId: randomUUID(), turnId: randomUUID(), query,
    config: { executor: kind, model: models[kind], provider: "native" }, discoveryTool: executorDiscoveryTool,
  };
}

for (const kind of ["codex", "claude"] as const) {
  const first = createNativeExecutorAdapters(root)[kind]!;
  const plain = context(kind, directQuestion);
  assert.deepEqual(await first.start(plain, async () => { throw Error("Ordinary chat requested an operation"); }, signal),
    { kind: "answer", message: directAnswer });
  assert.equal(readLog(join(root, plain.runId, "direct"), "mcp.ndjson").filter(row => row.message.method === "tools/call").length, 0);

  for (const status of ["complete", "failed"] as const) {
    const request = context(kind, researchQuestion);
    const operationId = randomUUID();
    const requestDir = join(root, request.runId);
    const stepDir = join(requestDir, "start");
    const pendingPackets = () => readLog(stepDir, "mcp.ndjson").filter(row => row.message.result?.structuredContent?.status === "pending");
    const ready = deferred<ExecutorLoopTool>();
    const release = deferred<void>();
    const committed = deferred<number>();
    const start = first.start(request, async proposed => {
      assert.deepEqual(readExecutorLoopTool(proposed), proposed);
      ready.resolve(proposed);
      await release.promise;
      sql.exec("BEGIN IMMEDIATE");
      sql.prepare("INSERT INTO admissions VALUES (?, ?, ?, ?)").run(request.runId, operationId, JSON.stringify(proposed), Date.now());
      sql.exec("COMMIT");
      const committedAt = Date.now();
      committed.resolve(committedAt);
      return { operationId, callId: proposed.callId };
    }, signal);
    void committed.promise.catch(() => {});
    void start.catch(error => { ready.reject(error); committed.reject(error); });
    await ready.promise;
    assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM admissions WHERE run_id = ?").get(request.runId)?.n, 0);
    await delay(140);
    assert.equal(pendingPackets().length, 0, "Native MCP must remain pending during the authorization transaction");
    release.resolve();
    const committedAt = await committed.promise;

    // The new adapter reloads the original request and continuation from durable storage
    // and can already be waiting while the original native process parks.
    const freshConnection = new DatabaseSync(databaseFile, { readOnly: true });
    const saved = freshConnection.prepare("SELECT * FROM admissions WHERE run_id=?").get(request.runId)!;
    freshConnection.close();
    const persistedTool = JSON.parse(String(saved.tool)) as ExecutorLoopTool;
    const anotherAdapter = createNativeExecutorAdapters(root)[kind]!;
    const batchId = randomUUID();
    const receipt: ExecutorLoopReceipt = {
      continuation: persistedTool.continuation,
      operationId: String(saved.operation_id),
      callId: persistedTool.callId,
      status,
      ...(status === "complete" ? { result: {
        batchId, query: researchQuestion, complete: true, items: [{
          kind: "dataset", id: "dataset:isolated-observation", title: "Synthetic observation index", source: "Synthetic",
          url: "https://example.test/observation",
        }],
      } } : {}),
    };
    const resume = anotherAdapter.resume(request, receipt, signal);
    assert.deepEqual(await start, { kind: "handed-off" });
    const answer = await resume;
    assert.equal(answer.kind, "answer");
    if (status === "complete") assert.ok(answer.message.includes(batchId) && answer.message.includes("1 条候选"));
    else assert.equal(answer.message, "资料目录查询未完成。");
    const [pendingPacket] = pendingPackets();
    assert.equal(pendingPackets().length, 1);
    assert.ok(pendingPacket.at >= committedAt);
    assert.equal(pendingPacket.message.result.structuredContent.operationId, operationId);

    const parked = read(requestDir, "park.json");
    const resumed = read(join(requestDir, "resume"), "result.json");
    assert.notEqual(parked.evidence.driverPid, resumed.driverPid);
    assert.notEqual(parked.evidence.nativePid, resumed.nativePid);
    assert.equal(parked.checkpoint.threadId, resumed.nativeThreadId);
    const exactWire = readFileSync(join(requestDir, "resume", "provider.ndjson"));
    assert.deepEqual(await anotherAdapter.resume(request, receipt, signal), answer);
    assert.deepEqual(readFileSync(join(requestDir, "resume", "provider.ndjson")), exactWire, "Receipt replay never starts a second native invocation");
    await assert.rejects(anotherAdapter.resume(request, { ...receipt, operationId: randomUUID() }, signal));
    proof.push({
      kind, status, runId: request.runId, operationId, mcpPendingAfterCommitMs: pendingPacket.at - committedAt,
      originalDriver: parked.evidence.driverPid, resumedDriver: resumed.driverPid,
      originalNative: parked.evidence.nativePid, resumedNative: resumed.nativePid,
      nativeThreadId: resumed.nativeThreadId, sameNativeThread: true,
      verifiedReceipt: read(join(requestDir, "resume"), "model-read-receipt.json"),
      answer: answer.message,
    });
  }

  const denied = context(kind, researchQuestion);
  await assert.rejects(first.start(denied, async () => { throw Error("Fixture denied discovery."); }, signal),
    /Fixture denied discovery/u);
  assert.equal(read(join(root, denied.runId), "park.json"), undefined);
  assert.equal(readLog(join(root, denied.runId, "start"), "mcp.ndjson").some(row => row.message.result?.structuredContent?.status === "pending"), false);
}

sql.close();
const report = { root, proof, externalModelCalls: 0 };
save(root, "proof.json", report);
console.log(JSON.stringify(report, null, 2));
