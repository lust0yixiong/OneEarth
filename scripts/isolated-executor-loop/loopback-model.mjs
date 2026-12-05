import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import {
  directAnswer, directQuestion, log, models, pendingAnswer, pendingReceipt, read, researchQuestion, save, nextQuery,
} from "./fixture-state.mjs";

export const fixtureToken = "oneearth-executor-loop-fixture-only";
export const loopback = "127.0.0.1";

export async function verifyNetworkFence() {
  const probe = createServer();
  try {
    await new Promise((resolve, reject) => {
      probe.once("error", reject);
      probe.listen(0, loopback, resolve);
    });
  } catch (error) {
    assert.equal(error.code, "EPERM");
    return;
  }
  await new Promise(resolve => probe.close(resolve));
  throw Error("The native fixture requires its narrow sandbox-exec profile.");
}

export async function serveModel({ kind, port, phase, directory, input, checkpoint, nativeCallId }) {
  let calls = 0;
  const server = createServer(async (request, response) => {
    try {
      assert.equal(request.socket.remoteAddress, loopback);
      const isClaude = kind === "claude";
      const path = new URL(request.url, "http://" + loopback).pathname;
      if (isClaude && request.method === "HEAD" && path === "/api/hello") {
        log(directory, "provider.ndjson", { direction: "local-health", path });
        response.writeHead(200).end();
        return;
      }
      assert.equal(request.method, "POST");
      assert.equal(path, isClaude ? "/v1/messages" : "/v1/responses");
      assert.equal(isClaude ? request.headers["x-api-key"] : request.headers.authorization,
        isClaude ? fixtureToken : "Bearer " + fixtureToken);
      const chunks = [];
      let length = 0;
      for await (const chunk of request) {
        length += chunk.length;
        assert.ok(length < 2_000_000);
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      assert.equal(body.model, models[kind]);
      assert.equal(body.stream, true);
      const ordinal = ++calls;
      log(directory, "provider.ndjson", { direction: "native-to-model", path, ordinal, body });
      if(input.stallFinalResponse) {
        save(directory,"model-response-held.json",{driverPid:process.pid,ordinal,receivedAt:Date.now(),responseSent:false});
        return;
      }
      const act = isClaude ? chooseClaude : chooseCodex;
      const choice = act({ body, phase, ordinal, directory, input, checkpoint, nativeCallId });
      log(directory, "provider.ndjson", { direction: "model-to-native", ordinal, choice });
      (isClaude ? writeClaude : writeCodex)(response, body.model, choice, nativeCallId);
    } catch (error) {
      log(directory, "provider.ndjson", { direction: "fixture-error", message: error.message });
      if (!response.headersSent) response.writeHead(422, { "content-type": "application/json" });
      response.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "Fixture rejected a model request." } }));
    }
  });
  server.listen(port, loopback);
  await once(server, "listening");
  return {
    finish() {
      assert.equal(calls, phase === "direct" ? 1 : phase === "start" ? 2 : (kind === "claude" ? (input.allowFind ? 3 : 2) : (input.allowFind ? 2 : 1)));
    },
    async close() {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    },
  };
}

function functionTool(tools, name, namespace) {
  for (const tool of tools) {
    if (tool.type === "namespace") {
      const match = functionTool(tool.tools ?? [], name, tool.name);
      if (match) return match;
    }
    if (tool.type === "function" && (tool.name === name || tool.name?.endsWith("__" + name))) {
      return { name: tool.name, ...(namespace ? { namespace } : {}) };
    }
  }
}

function chooseCodex({ body, phase, ordinal, directory, input, checkpoint }) {
  const messages = (body.input ?? []).filter(item => item.type === "message" && item.role === "user");
  const originalText = messages.flatMap(message => message.content ?? []).map(part => part.text ?? "");
  assert.ok(originalText.some(text => text.includes(input.query)), "Codex retained the original user input");
  if (phase === "direct" || (phase === "start" && ordinal === 1)) {
    const tool = functionTool(body.tools ?? [], input.discoveryTool.name);
    assert.ok(tool, "Codex advertised the runtime's MCP discovery action");
    return phase === "direct" ? { text: directAnswer } : { tool, args: { query: researchQuestion } };
  }

  const outputs = (body.input ?? []).filter(item => item.type === "function_call_output");
  const admission = phase === "start" ? read(directory, "admission.json") : undefined;
  const original = checkpoint ?? admission.checkpoint;
  const originalOperationId = input.receipt?.operationId ?? admission.operationId;
  const previous = outputs.find(item => item.call_id === original.callId);
  assert.ok(previous?.output, "Codex retained the original native tool output");
  const pendingText = previous.output.split("\nOutput:\n").at(-1);
  assert.deepEqual(JSON.parse(pendingText), pendingReceipt(original, originalOperationId));
  if (phase === "start") return { text: pendingAnswer };

  assert.equal(!!functionTool(body.tools ?? [], "find_materials"), !!input.allowFind, "Discovery availability follows the original continuation capability");
  const attached = outputs.findLast(item => item.name === "oneearth_receipt");
  const receipt = JSON.parse(attached?.output).oneearthTerminalReceipt;
  assert.deepEqual(receipt, input.receipt, "Codex received the authoritative terminal receipt");
  if (input.allowFind) {
    respondToReceipt(directory, receipt);
    if (ordinal === 1) return { tool: functionTool(body.tools ?? [], "find_materials"), args: { query: nextQuery(receipt, input.ordinal) } };
    const admission = read(directory, "admission.json");
    const pending = outputs.find(item => item.call_id === admission.checkpoint.callId);
    assert.deepEqual(JSON.parse(pending.output.split("\nOutput:\n").at(-1)), pendingReceipt(admission.checkpoint, admission.operationId));
    return { text: pendingAnswer };
  }
  return respondToReceipt(directory, receipt);
}

function blocks(message) {
  return typeof message?.content === "string" ? [{ type: "text", text: message.content }] : message?.content ?? [];
}

function findClaudeResult(messages, toolId) {
  const assistantIndex = messages.findIndex(message => message.role === "assistant" &&
    blocks(message).some(item => item.type === "tool_use" && item.id === toolId));
  assert.ok(assistantIndex >= 0, "Claude retained the original tool use");
  const next = messages[assistantIndex + 1];
  assert.equal(next?.role, "user");
  const result = blocks(next).find(block => block.type === "tool_result" && block.tool_use_id === toolId);
  assert.ok(result && !result.is_error, "Anthropic tool_result retained the native tool_use_id");
  const content = typeof result.content === "string" ? result.content : result.content?.find(item => item.type === "text")?.text;
  return JSON.parse(content);
}

function chooseClaude({ body, phase, ordinal, directory, input, checkpoint, nativeCallId }) {
  const userHas = value => body.messages.some(message => message.role === "user" &&
    blocks(message).some(block => block.type === "text" && block.text === value));
  const expectedTool = "mcp__oneearth__" + (phase === "resume" ? "read_material_receipt" : input.discoveryTool.name);
  assert.deepEqual((body.tools ?? []).map(tool => tool.name).sort(), [expectedTool, ...(phase === "resume" && input.allowFind ? ["mcp__oneearth__find_materials"] : [])].sort());
  if (phase === "direct") {
    assert.ok(userHas(directQuestion));
    return { text: directAnswer };
  }
  assert.ok(userHas(researchQuestion), "Cold Claude retained the original user question");
  if (phase === "start") {
    if (ordinal === 1) return { tool: { name: expectedTool }, args: { query: researchQuestion } };
    const admission = read(directory, "admission.json");
    assert.deepEqual(findClaudeResult(body.messages, nativeCallId), pendingReceipt(admission.checkpoint, admission.operationId));
    return { text: pendingAnswer };
  }
  const { receiptId, callId, operationId } = input.receipt;
  assert.deepEqual(findClaudeResult(body.messages, callId), pendingReceipt(checkpoint, operationId));
  assert.ok(userHas(input.internalContinuation), "Claude opened the original call via its private continuation");
  if (ordinal === 1) return { tool: { name: expectedTool }, args: { callId, receiptId }, ...(input.allowFind ? { callId: nativeCallId + "r" } : {}) };
  const receipt = findClaudeResult(body.messages, input.allowFind ? nativeCallId + "r" : nativeCallId);
  assert.deepEqual(receipt, input.receipt, "Claude received the authoritative terminal receipt");
  if (input.allowFind) {
    respondToReceipt(directory, receipt);
    if (ordinal === 2) return { tool: { name: "mcp__oneearth__find_materials" }, args: { query: nextQuery(receipt, input.ordinal) } };
    const admission = read(directory, "admission.json");
    assert.deepEqual(findClaudeResult(body.messages, nativeCallId), pendingReceipt(admission.checkpoint, admission.operationId));
    return { text: pendingAnswer };
  }
  return respondToReceipt(directory, receipt);
}

function respondToReceipt(directory, receipt) {
  save(directory, "model-read-receipt.json", receipt);
  return { text: receipt.status === "complete" && receipt.result
    ? `资料目录返回 ${receipt.result.catalogueCount} 条候选，批次 ${receipt.result.batchId}，回执索引 ${receipt.result.itemIds.join("、")}。仅凭目录无法确认冰川已被观测。`
    : "资料目录查询未完成。" };
}

export function writeCodex(response, model, choice, nativeCallId) {
  const id = randomUUID().replaceAll("-", "");
  const item = choice.tool ? {
    type: "function_call", id: "fc_" + id, call_id: nativeCallId, ...choice.tool,
    arguments: JSON.stringify(choice.args), status: "completed",
  } : {
    type: "message", id: "msg_" + id, role: "assistant", phase: "final_answer", status: "completed",
    content: [{ type: "output_text", text: choice.text, annotations: [] }],
  };
  const envelope = {
    id: "resp_" + id, object: "response", created_at: Math.floor(Date.now() / 1000),
    model, status: "in_progress", error: null, incomplete_details: null, output: [],
  };
  const usage = { input_tokens: 225, output_tokens: 25, total_tokens: 250,
    input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } };
  let sequence_number = 0;
  const common = { output_index: 0, item_id: item.id };
  const emit = (type, fields) => response.write("event: " + type + "\ndata: " + JSON.stringify({ type, sequence_number: sequence_number++, ...fields }) + "\n\n");
  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
  emit("response.created", { response: envelope });
  const initial = item.type === "message" ? { ...item, content: [] } : { ...item, arguments: "" };
  emit("response.output_item.added", { output_index: 0, item: { ...initial, status: "in_progress" } });
  if (item.type === "message") {
    const [part] = item.content;
    const position = { ...common, content_index: 0 };
    emit("response.content_part.added", { ...position, part: { ...part, text: "" } });
    emit("response.output_text.delta", { ...position, delta: part.text });
    emit("response.output_text.done", { ...position, text: part.text });
    emit("response.content_part.done", { ...position, part });
  } else {
    emit("response.function_call_arguments.delta", { ...common, delta: item.arguments });
    emit("response.function_call_arguments.done", { ...common, arguments: item.arguments });
  }
  emit("response.output_item.done", { output_index: 0, item });
  emit("response.completed", { response: { ...envelope, status: "completed", output: [item], usage } });
  response.end();
}

export function writeClaude(response, model, choice, nativeCallId) {
  const envelope = {
    id: "msg_isolated_" + randomUUID().replaceAll("-", ""), type: "message", role: "assistant", model,
    content: [], stop_reason: null, stop_sequence: null,
    usage: { input_tokens: 12, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
  };
  response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "request-id": envelope.id });
  const emit = (type, fields) => response.write("event: " + type + "\ndata: " + JSON.stringify({ type, ...fields }) + "\n\n");
  emit("message_start", { message: envelope });
  const isTool = !!choice.tool;
  const content_block = isTool ? { type: "tool_use", name: choice.tool.name, id: choice.callId ?? nativeCallId, input: {} } : { type: "text", text: "" };
  const delta = isTool ? { type: "input_json_delta", partial_json: JSON.stringify(choice.args) } : { type: "text_delta", text: choice.text };
  emit("content_block_start", { index: 0, content_block });
  emit("content_block_delta", { index: 0, delta });
  emit("content_block_stop", { index: 0 });
  emit("message_delta", { delta: { stop_reason: isTool ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 12 } });
  emit("message_stop", {});
  response.end();
}
