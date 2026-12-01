import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createInterface } from "node:readline";
import {
  checkReceipt, directAnswer, directQuestion, log, pendingAnswer, pendingReceipt, read, readLog, researchQuestion,
  save, validateCheckpoint, validateContext, waitFor, checkpointOrdinal, nextQuery, parkFile, resumeKey,
} from "./fixture-state.mjs";
import { serveModel, verifyNetworkFence } from "./loopback-model.mjs";
import { runClaude, runCodex } from "./native-cli.mjs";

const [kind, fixtureRoot, portText] = process.argv.slice(2);
const port = Number(portText);
assert.ok(kind === "codex" || kind === "claude");
assert.ok(fixtureRoot.startsWith("/private/tmp/"));
assert.ok(Number.isSafeInteger(port) && port >= 1024 && port <= 65535);
const lines = createInterface({ input: process.stdin });
const inbox = lines[Symbol.asyncIterator]();
const emit = value => process.stdout.write(JSON.stringify(value) + "\n");

async function run() {
  const command = JSON.parse((await inbox.next()).value);
  validateContext(command);
  const { runId, conversationId, turnId, query } = command;
  const runDirectory = join(fixtureRoot, runId);
  let phase, checkpoint;
  const operationCount = command.operationCount ?? 1;
  assert.ok(Number.isSafeInteger(operationCount) && operationCount >= 1 && operationCount <= 8);
  const multi = operationCount > 1;
  let continuationKey;
  if (command.cmd === "start") {
    assert.equal(command.discoveryTool.name, "find_materials");
    mkdirSync(runDirectory, { mode: 0o700 });
    phase = query === directQuestion ? "direct" : "start";
  } else {
    assert.equal(command.cmd, "resume");
    assert.equal(query, researchQuestion);
    checkpoint = command.checkpoint;
    validateCheckpoint(checkpoint, kind, command);
    checkReceipt(command.receipt, checkpoint);
    const parked = await waitFor(() => read(runDirectory, parkFile(checkpoint)), "the original native turn to park");
    assert.deepEqual(parked.checkpoint, checkpoint);
    assert.equal(parked.operationId, command.receipt.operationId);
    continuationKey = resumeKey(command.receipt);
    const prior = read(runDirectory, multi ? "resume-result-" + continuationKey + ".json" : "resume-result.json");
    if (prior) {
      assert.deepEqual(prior.receipt, command.receipt, "A different receipt cannot replay a completed native continuation");
      return { ...prior.answer, cached: true };
    }
    const claim = JSON.stringify({ checkpoint, receipt: command.receipt });
    writeFileSync(join(runDirectory, multi ? "resume-claim-" + continuationKey + ".json" : "resume-claim.json"), claim, { flag: "wx", mode: 0o600 });
    phase = "resume";
  }

  const directory = join(runDirectory, phase === "resume" && multi ? "resume-" + checkpointOrdinal(checkpoint) : phase);
  mkdirSync(directory, { mode: 0o700 });
  const nativeCallId = (kind === "codex" ? "call_isolated_" : "toolu_isolated_") + randomUUID().replaceAll("-", "");
  const input = {
    runId, conversationId, turnId, query,
    discoveryTool: command.discoveryTool,
    ...(phase === "resume" ? { receipt: command.receipt } : {}),
    multi, operationCount,
    stallFinalResponse: command.stallFinalResponse === true && phase === "resume" && checkpointOrdinal(checkpoint) >= operationCount,
    ordinal: phase === "resume" ? checkpointOrdinal(checkpoint) + 1 : 1,
    allowFind: phase === "start" || (multi && phase === "resume" && checkpointOrdinal(checkpoint) < operationCount),
    ...(phase === "resume" && kind === "claude" ? {
      internalContinuation: JSON.stringify({
        oneearthContinuation: { callId: checkpoint.callId, receiptId: checkpoint.receiptId },
      }),
    } : {}),
  };
  save(directory, "input.json", input);
  log(directory, "driver.ndjson", { phase, driverPid: process.pid });
  const model = await serveModel({ kind, port, phase, directory, input, checkpoint, nativeCallId });
  let proposed, operationId, terminal;
  async function propose(native, proposedQuery) {
    assert.equal(proposedQuery, phase === "resume" ? nextQuery(command.receipt, input.ordinal) : query);
    assert.equal(proposed, undefined);
    assert.equal(native.callId, nativeCallId);
    proposed = { version: 1, kind, runId, conversationId, turnId, ...native, receiptId: randomUUID(), ...(multi ? { ordinal: input.ordinal } : {}) };
    validateCheckpoint(proposed, kind, input);
    const existingOutput = readLog(directory, "mcp.ndjson");
    assert.ok(!existingOutput.some(row => row.message.result?.structuredContent?.status === "pending"));
    emit({ proposal: { name: input.discoveryTool.name, query: proposedQuery, callId: native.callId, continuation: proposed } });
    const approval = await inbox.next();
    const { accepted } = approval.done ? {} : JSON.parse(approval.value);
    if (!accepted) {
      save(directory, "admission.json", { allowed: false, checkpoint: proposed, at: Date.now() });
      throw Error("OneEarth declined the native tool.");
    }
    assert.equal(accepted.callId, proposed.callId);
    operationId = accepted.operationId;
    pendingReceipt(proposed, operationId);
    save(directory, "admission.json", { allowed: true, checkpoint: proposed, operationId, at: Date.now() });
  }
  try {
    const execute = kind === "codex" ? runCodex : runClaude;
    terminal = await execute({ runDirectory, directory, phase, port, input, checkpoint, propose, nativeCallId });
    model.finish();
  } finally {
    await model.close();
  }
  const evidence = { driverPid: process.pid, phase, directory, ...terminal };
  save(directory, "result.json", evidence);
  const calls = readLog(directory, "mcp.ndjson").filter(row => row.message.method === "tools/call");
  if (phase === "direct") {
    assert.equal(calls.length, 0);
    assert.equal(terminal.text, directAnswer);
    return { kind: "answer", message: terminal.text };
  }
  if (input.allowFind) {
    assert.equal(terminal.text, pendingAnswer);
    assert.equal(calls.length, phase === "resume" && kind === "claude" ? 2 : 1);
    const admission = read(directory, "admission.json");
    const pending = readLog(directory, "mcp.ndjson").find(row => row.direction === "tool-to-native" &&
      row.message.id === calls.at(-1).message.id && row.message.result?.structuredContent);
    assert.deepEqual(pending?.message.result.structuredContent, pendingReceipt(proposed, operationId));
    assert.ok(pending.at >= admission.at, "The native pending response follows durable authorization");
    // This marker follows the native terminal and exit, so a different process can reopen the saved session.
    if (command.readyDelayMs) await delay(command.readyDelayMs);
    save(runDirectory, parkFile(proposed), { checkpoint: proposed, operationId, evidence });
    const answer = { kind: "handed-off" };
    if (phase === "resume") save(runDirectory, multi ? "resume-result-" + continuationKey + ".json" : "resume-result.json", { receipt: command.receipt, answer });
    return answer;
  }
  assert.equal(calls.length, kind === "claude" ? 1 : 0);
  assert.deepEqual(read(directory, "model-read-receipt.json"), command.receipt);
  const answer = { kind: "answer", message: terminal.text };
  save(runDirectory, multi ? "resume-result-" + continuationKey + ".json" : "resume-result.json", { receipt: command.receipt, answer });
  return answer;
}

try {
  await verifyNetworkFence();
  const result = await run();
  emit({ result });
} catch (error) {
  emit({ error: error.message });
} finally {
  lines.close();
  process.stdin.destroy();
}
