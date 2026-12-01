import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { fixtureToken, loopback } from "./loopback-model.mjs";
import { log, models, read, waitFor } from "./fixture-state.mjs";

const codexPath = "/opt/homebrew/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex";
const claudePath = "/opt/homebrew/bin/claude";
const mcpPath = fileURLToPath(new URL("./receipt-mcp.mjs", import.meta.url));
const path = "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin";

function startProcess(executable, args, cwd, env, directory) {
  const child = spawn(executable, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
  const journal = "native.ndjson";
  const rows = [];
  const exit = new Promise(resolve => {
    child.once("error", error => resolve({ error: error.message }));
    child.once("close", (code, signal) => {
      log(directory, journal, { direction: "exit", pid: child.pid, code, signal });
      resolve({ code, signal });
    });
  });
  function record(direction, message) {
    const row = { direction, message, pid: child.pid };
    log(directory, journal, row);
    rows.push(row);
  }
  child.stdin.on("error", error => record("stdin-error", error.message));
  createInterface({ input: child.stderr }).on("line", line => record("stderr", line));
  return { child, exit, rows, record };
}

export async function runCodex({ runDirectory, directory, phase, port, input, checkpoint, propose }) {
  const profile = join(runDirectory, "profile");
  const workspace = join(runDirectory, "workspace");
  const home = join(runDirectory, "home");
  const tmp = join(runDirectory, "tmp");
  for (const path of [profile, workspace, home, tmp]) mkdirSync(path, { recursive: true, mode: 0o700 });
  const model = models.codex;
  writeFileSync(join(profile, "config.toml"), `model = "${model}"
model_provider = "oneearth_fixture"
approval_policy = "never"
sandbox_mode = "read-only"
web_search = "disabled"
cli_auth_credentials_store = "file"
[analytics]
enabled = false
[features]
shell_tool = false
unified_exec = false
plugins = false
multi_agent = false
apps = false
[model_providers.oneearth_fixture]
name = "OneEarth isolated Responses fixture"
base_url = "http://${loopback}:${port}/v1"
wire_api = "responses"
env_key = "ONEEARTH_LOOP_FIXTURE_TOKEN"
requires_openai_auth = false
request_max_retries = 0
stream_max_retries = 0
supports_websockets = false
[mcp_servers.oneearth_fixture]
command = ${JSON.stringify(process.execPath)}
args = ${JSON.stringify([mcpPath, directory, "codex", phase])}
startup_timeout_sec = 10
tool_timeout_sec = 35
required = true
`, { mode: 0o600 });

  const { child, exit, rows, record } = startProcess(codexPath, ["app-server", "--listen", "stdio://", "--strict-config"], workspace, {
    PATH: path, LANG: "en_US.UTF-8", TMPDIR: tmp, HOME: home,
    CODEX_HOME: profile, ONEEARTH_LOOP_FIXTURE_TOKEN: fixtureToken,
  }, directory);
  let nextId = 0;
  let exited;
  exit.then(reason => { exited = reason; });
  const send = packet => {
    record("driver-to-native", packet);
    child.stdin.write(JSON.stringify(packet) + "\n");
  };
  createInterface({ input: child.stdout }).on("line", line => {
    const packet = JSON.parse(line);
    record("native-to-driver", packet);
    if (packet.id !== undefined && packet.method) {
      send({ id: packet.id, error: { code: -32601, message: "Only the isolated MCP tools are available" } });
    }
  });
  const packet = filter => rows.find(row => row.direction === "native-to-driver" && filter(row.message))?.message;
  const waitPacket = (filter, name) => waitFor(() => {
    const found = packet(filter);
    if (found) return found;
    if (exited) throw Error("Codex App Server stopped before " + name);
  }, name);
  async function rpc(method, params) {
    const id = ++nextId;
    send({ id, method, params });
    const reply = await waitPacket(value => value.id === id && ("error" in value || "result" in value), method);
    if (reply.error) throw Error(method + ": " + reply.error.message);
    return reply.result;
  }
  const nativeEvent = async (method, filter) =>
    (await waitPacket(value => value.method === method && filter(value.params), method)).params;

  try {
    await rpc("initialize", {
      clientInfo: { name: "oneearth_executor_loop", title: "OneEarth isolated executor", version: "1" },
      capabilities: { experimentalApi: true, requestAttestation: false, explicitGatewayOauth: true },
    });
    send({ method: "initialized" });
    const bindings = { model, modelProvider: "oneearth_fixture", cwd: workspace, approvalPolicy: "never", sandbox: "read-only" };
    let thread, turn;
    if (phase === "resume") {
      ({ thread } = await rpc("thread/resume", { threadId: checkpoint.threadId, ...bindings }));
      assert.equal(thread.id, checkpoint.threadId);
      assert.notEqual(thread.status.type, "active");
      assert.ok(thread.turns.some(turn => turn.id === checkpoint.priorTurnId && turn.status === "completed"));
      ({ turn } = await rpc("turn/start", {
        threadId: thread.id,
        parentTurnId: checkpoint.priorTurnId,
        rootTurnId: checkpoint.rootTurnId,
        input: [],
        toolOutput: {
          name: "oneearth_receipt", namespace: null, retain: true,
          output: JSON.stringify({ oneearthTerminalReceipt: input.receipt }),
        },
      }));
    } else {
      ({ thread } = await rpc("thread/start", {
        ...bindings, ephemeral: false, historyMode: "legacy", experimentalRawEvents: true,
        baseInstructions: "You are inside the isolated OneEarth fixture. Use only its current MCP tools.",
      }));
      ({ turn } = await rpc("turn/start", {
        threadId: thread.id,
        input: [{ type: "text", text: input.query, text_elements: [] }],
        clientUserMessageId: input.turnId,
      }));
    }
    if (input.allowFind) {
      const call = await nativeEvent("item/started", params =>
        params.turnId === turn.id && params.item?.type === "mcpToolCall" && params.item.tool === input.discoveryTool.name);
      const transport = await waitFor(() => read(directory, "call.json"), "Codex's actual MCP request");
      assert.deepEqual(call.item.arguments, transport.params.arguments);
      assert.equal(call.item.id, transport.params._meta.callId);
      assert.equal(thread.id, transport.params._meta.threadId);
      assert.equal(turn.id, transport.params._meta["x-codex-turn-metadata"].turn_id);
      await propose({
        callId: call.item.id, threadId: thread.id, priorTurnId: turn.id, rootTurnId: turn.rootTurnId ?? turn.id,
      }, transport.params.arguments.query);
    }
    const terminal = await nativeEvent("turn/completed", params => params.turn.id === turn.id);
    assert.equal(terminal.turn.status, "completed");
    assert.equal(terminal.threadId, thread.id);
    if (phase === "resume") {
      assert.equal(terminal.turn.rootTurnId, checkpoint.rootTurnId);
      assert.notEqual(turn.id, checkpoint.priorTurnId);
      assert.equal(packet(value => value.method === "item/started" && value.params.turnId === turn.id &&
        value.params.item.type === "userMessage"), undefined);
    }
    const completed = packet(value => value.method === "item/completed" && value.params.turnId === turn.id &&
      value.params.item.type === "agentMessage");
    assert.ok(completed?.params.item.text);
    return { text: completed.params.item.text, nativePid: child.pid, nativeThreadId: thread.id, nativeTurnId: turn.id };
  } finally {
    child.stdin.end();
    child.kill("SIGKILL");
    await exit;
  }
}

export async function runClaude({ runDirectory, directory, phase, port, input, checkpoint, propose, nativeCallId }) {
  const home = join(runDirectory, "home");
  const config = join(runDirectory, "config");
  const workspace = join(runDirectory, "workspace");
  const tmp = join(runDirectory, "tmp");
  for (const directory of [home, config, workspace, tmp]) mkdirSync(directory, { recursive: true, mode: 0o700 });
  const sessionId = checkpoint?.threadId ?? randomUUID();
  const nativeTurnId = phase === "resume" ? randomUUID() : input.turnId;
  const mcpConfig = JSON.stringify({ mcpServers: { oneearth: {
    command: process.execPath, args: [mcpPath, directory, "claude", phase],
  } } });
  const flags = [
    "--bare", "--print", "--verbose", "--input-format", "stream-json", "--output-format", "stream-json",
    "--replay-user-messages", "--model", models.claude, "--system-prompt", "You are in the isolated OneEarth fixture.",
    "--setting-sources", "", "--settings", "{}", "--strict-mcp-config", "--mcp-config", mcpConfig,
    "--tools", "", "--permission-mode", "dontAsk", "--allowedTools",
    "mcp__oneearth__" + (phase === "resume" ? "read_material_receipt" : input.discoveryTool.name),
    ...(phase === "resume" && input.allowFind ? ["mcp__oneearth__find_materials"] : []),
    phase === "resume" ? "--resume" : "--session-id", sessionId,
  ];
  const { child, exit, rows, record } = startProcess(claudePath, flags, workspace, {
    PATH: path, LANG: "en_US.UTF-8", TMPDIR: tmp, HOME: home,
    CLAUDE_CONFIG_DIR: config, XDG_CONFIG_HOME: config, XDG_CACHE_HOME: config,
    ANTHROPIC_BASE_URL: "http://" + loopback + ":" + port, ANTHROPIC_API_KEY: fixtureToken,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1", DISABLE_AUTOUPDATER: "1",
  }, directory);
  const messages = () => rows.filter(row => row.direction === "native-to-driver").map(row => row.message);
  createInterface({ input: child.stdout }).on("line", line => record("native-to-driver", JSON.parse(line)));
  const message = {
    type: "user", message: { role: "user", content: [{ type: "text", text: input.internalContinuation ?? input.query }] },
    session_id: sessionId, parent_tool_use_id: null, uuid: nativeTurnId,
  };
  record("driver-to-native", message);
  child.stdin.end(JSON.stringify(message) + "\n");
  try {
    if (phase === "start" || phase === "resume") {
      const { transport, call } = await waitFor(() => {
        const transport = read(directory, "call.json");
        const call = messages().filter(row => row.type === "assistant").flatMap(row => row.message.content)
          .find(item => item.type === "tool_use" && item.id === nativeCallId);
        if (transport && call) return { transport, call };
      }, "Claude's actual MCP request");
      assert.equal(call.name, "mcp__oneearth__" + transport.params.name);
      assert.deepEqual(call.input, transport.params.arguments);
      assert.equal(call.id, transport.params._meta["claudecode/toolUseId"]);
      if (input.allowFind) {
        assert.equal(transport.params.name, input.discoveryTool.name);
        await propose({
          callId: call.id, threadId: sessionId, priorTurnId: nativeTurnId, rootTurnId: checkpoint?.rootTurnId ?? nativeTurnId,
        }, call.input.query);
      } else {
        assert.equal(transport.params.name, "read_material_receipt");
        const { callId, receiptId } = input.receipt;
        assert.deepEqual(call.input, { callId, receiptId });
      }
    }
    let result;
    await waitFor(() => (result = messages().find(row => row.type === "result")), "Claude terminal result", { duration: 25_000 });
    assert.deepEqual(await exit, { code: 0, signal: null });
    assert.equal(result.is_error, false);
    assert.equal(result.subtype, "success");
    assert.equal(result.session_id, sessionId);
    assert.equal(messages().filter(item => item.type === "user" && item.isReplay && item.uuid === nativeTurnId).length, 1);
    return { text: result.result, nativePid: child.pid, nativeThreadId: sessionId, nativeTurnId };
  } finally {
    child.kill("SIGKILL");
    await exit;
  }
}
