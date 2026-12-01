import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import { log, pendingReceipt, read, researchQuestion, save, waitFor, nextQuery } from "./fixture-state.mjs";

const [directory, kind, mode] = process.argv.slice(2);
const input = read(directory, "input.json");
const isReadback = kind === "claude" && mode === "resume";
const canFind = mode !== "resume" || input.allowFind;
const tool = isReadback ? {
  name: "read_material_receipt",
  description: "Read the already saved OneEarth result for the original call.",
  inputSchema: {
    type: "object",
    properties: { callId: { type: "string", enum: [input.receipt.callId] }, receiptId: { type: "string", enum: [input.receipt.receiptId] } },
    required: ["callId", "receiptId"],
    additionalProperties: false,
  },
} : input.discoveryTool;
if (tool) tool.annotations = { readOnlyHint: true };

const called = new Set();
const tools = [...(isReadback ? [tool] : []), ...(canFind && input.discoveryTool ? [input.discoveryTool] : [])];
for (const item of tools) item.annotations = { readOnlyHint: true };
const active = new Map();
const reply = (id, output) => {
  const message = { jsonrpc: "2.0", id, ...output };
  log(directory, "mcp.ndjson", { direction: "tool-to-native", message });
  process.stdout.write(JSON.stringify(message) + "\n");
};

async function invoke(request) {
  assert.ok(canFind || isReadback, "No native tools are open in this phase");
  assert.ok(tools.some(item => item.name === request.params.name));
  assert.equal(called.has(request.params.name), false, "The fixture permits one call of each advertised tool per phase");
  called.add(request.params.name);
  const args = request.params.arguments;
  if (request.params.name === "read_material_receipt") {
    const { callId, receiptId } = input.receipt;
    assert.deepEqual(args, { callId, receiptId });
    save(directory, "read-call.json", request);
    if (!input.allowFind) save(directory, "call.json", request);
    return input.receipt;
  }
  assert.ok(mode === "start" || input.allowFind, "Only explicitly enabled continuation tools can start discovery");
  assert.deepEqual(args, { query: mode === "resume" ? nextQuery(input.receipt, input.ordinal) : researchQuestion });
  const callId = kind === "codex" ? request.params._meta?.callId : request.params._meta?.["claudecode/toolUseId"];
  assert.equal(typeof callId, "string");
  save(directory, "call.json", request);
  const controller = new AbortController();
  active.set(request.id, controller);
  try {
    const decision = await waitFor(() => read(directory, "admission.json"), "the durable admission", {
      duration: 25_000, signal: controller.signal,
    });
    assert.ok(decision.allowed, "OneEarth denied the native call");
    assert.equal(decision.checkpoint.callId, callId);
    assert.equal(decision.checkpoint.runId, input.runId);
    return pendingReceipt(decision.checkpoint, decision.operationId);
  } finally {
    active.delete(request.id);
  }
}

async function onRequest(request) {
  const { id, method, params } = request;
  if (method === "notifications/cancelled") {
    active.get(params?.requestId)?.abort();
    return;
  }
  if (id === undefined) return;
  let result;
  switch (method) {
    case "initialize":
      result = { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "oneearth-fixture", version: "1" } };
      break;
    case "ping":
      result = {};
      break;
    case "tools/list":
      result = { tools };
      break;
    case "tools/call": {
      const value = await invoke(request);
      result = { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value };
      break;
    }
    default:
      reply(id, { error: { code: -32601, message: "Unknown fixture method" } });
      return;
  }
  reply(id, { result });
}

const lines = createInterface({ input: process.stdin });
lines.on("line", line => {
  const request = JSON.parse(line);
  log(directory, "mcp.ndjson", { direction: "native-to-tool", message: request });
  onRequest(request).catch(error => {
    if (error.name !== "AbortError") reply(request.id, { error: { code: -32000, message: error.message } });
  });
});
lines.on("close", () => {
  for (const controller of active.values()) controller.abort();
});
