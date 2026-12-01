import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { createServer } from "node:net";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type {
  ExecutorLoopAdapter, ExecutorLoopAdapters, ExecutorLoopAnswer, ExecutorLoopContext, ExecutorLoopPending, ExecutorLoopTool, ExecutorLoopReceipt,
} from "../../server/executor-loop-contract";
import { modelSafeValue } from "../../server/model-context-safety";
import { withExecutorLoopInvocation } from "../../server/executor-loop-invocation";
import { readWorkspaceDiscoveryResult } from "../../src/domain/workspace-discovery";
import { checkReceipt, directQuestion, models, researchQuestion, uuid, validateCheckpoint, validateContext, checkpointOrdinal, nextQuery, parkFile, resumeKey, read } from "./fixture-state.mjs";

export { directQuestion, researchQuestion } from "./fixture-state.mjs";

type Kind = ExecutorLoopAdapter["kind"];
type DriverOutput = ExecutorLoopAnswer | { kind: "handed-off" };
const nativeDriver = fileURLToPath(new URL("./native-driver.mjs", import.meta.url));
const revisions = { codex: "codex-0.163-loopback-v1", claude: "claude-2.1.232-loopback-v1" };

async function fixturePort(): Promise<number> {
  const server = createServer();
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    return address.port;
  } finally {
    if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

async function invoke(
  kind: Kind, root: string, command: object, signal: AbortSignal,
  authorize?: (request: ExecutorLoopTool) => Promise<ExecutorLoopPending>,
  inheritedLoopbackPort?: number,
  attachProcess?: (pid:number)=>Promise<void>,
): Promise<DriverOutput> {
  signal = AbortSignal.any([signal, AbortSignal.timeout(55_000)]);
  signal.throwIfAborted();
  const port = inheritedLoopbackPort ?? await fixturePort();
  signal.throwIfAborted();
  const address = `"localhost:${port}"`;
  const profile = `(version 1) (allow default) (deny network*) (allow network-bind (local ip ${address})) ` +
    `(allow network-inbound (local ip ${address})) (allow network-outbound (remote ip ${address}))`;
  const driverArgs = [nativeDriver, kind, root, String(port)];
  const driverOptions = {
    detached: true, cwd: root, stdio: ["pipe", "pipe", "pipe"] as ["pipe", "pipe", "pipe"],
    env: { PATH: "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin", LANG: "en_US.UTF-8" },
  };
  // The fixed-port integration harness inherits its parent's network sandbox.
  // macOS rejects applying the same class of profile twice.
  const child = inheritedLoopbackPort === undefined
    ? spawn("/usr/bin/sandbox-exec", ["-p", profile, process.execPath, ...driverArgs], driverOptions)
    : spawn(process.execPath, driverArgs, driverOptions);
  const lines = createInterface({ input: child.stdout });
  let diagnostics = "";
  let writeError: Error | undefined;
  const exited = new Promise<number | null>(resolve => {
    child.once("close", resolve);
    child.once("error", error => { writeError = error; resolve(null); });
  });
  child.stderr.on("data", chunk => { diagnostics = (diagnostics + chunk).slice(-2000); });
  child.stdin.on("error", error => { writeError = error; });
  const kill = () => {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      try { process.kill(-child.pid, "SIGKILL"); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
      }
    }
  };
  let rejectWait: (reason: unknown) => void;
  const cancelled = new Promise<never>((_resolve, reject) => { rejectWait = reject; });
  // This promise is raced only while authorizing a tool; keep a handler when waiting on native output instead.
  void cancelled.catch(() => {});
  const abandon = () => { rejectWait(signal.reason); kill(); };
  signal.addEventListener("abort", abandon, { once: true });
  try {
    if(child.pid) await attachProcess?.(child.pid);
    signal.throwIfAborted();
    child.stdin.write(JSON.stringify(command) + "\n");
    if (!authorize) child.stdin.end();
    let result: DriverOutput | undefined;
    let failure: string | undefined;
    let proposalSeen = false;
    let denied: { error: unknown } | undefined;
    for await (const line of lines) {
      const envelope = JSON.parse(line);
      if (envelope.proposal) {
        assert.ok(authorize && !proposalSeen, "Unexpected native discovery proposal");
        proposalSeen = true;
        try {
          const accepted = await Promise.race([authorize(envelope.proposal), cancelled]);
          signal.throwIfAborted();
          child.stdin.end(JSON.stringify({ accepted }) + "\n");
        } catch (error) {
          denied = { error };
          child.stdin.end('{"accepted":null}\n');
        }
      } else if (envelope.error) {
        failure = envelope.error;
      } else {
        assert.ok(!result && envelope.result);
        result = envelope.result;
      }
    }
    const code = await exited;
    signal.throwIfAborted();
    if (denied) throw denied.error;
    if (failure) throw Error(`${kind} fixture: ${failure}`);
    if (writeError && !result) throw writeError;
    if (code !== 0 || !result) throw Error(`${kind} fixture driver failed (${code}): ${diagnostics}`);
    assert.ok(result.kind === "handed-off" || (result.kind === "answer" && typeof result.message === "string"));
    return result.kind === "answer" ? {kind:"answer",message:result.message} : {kind:"handed-off"};
  } finally {
    signal.removeEventListener("abort", abandon);
    lines.close();
    child.stdin.end();
    kill();
    await exited;
  }
}

/** Local acceptance-test adapters for the installed CLIs and fixed loopback models. */
export function createNativeExecutorAdapters(stateDirectory: string, inheritedLoopbackPort?: number, options: {operationCount?: number; readyDelayMs?: number; stallFinalResponse?: boolean} = {}): ExecutorLoopAdapters {
  const operationCount = options.operationCount ?? 1;
  assert.ok(Number.isSafeInteger(operationCount) && operationCount >= 1 && operationCount <= 8);
  const multi = operationCount > 1;
  const root = realpathSync(stateDirectory);
  assert.ok(root.startsWith("/private/tmp/") && root !== "/private/tmp/", "Use a fresh private temporary fixture directory.");
  assert.ok(inheritedLoopbackPort===undefined||inheritedLoopbackPort===11806, "Use only the integration fixture port.");

  function adapter(kind: Kind): ExecutorLoopAdapter {
    const supports: ExecutorLoopAdapter["supports"] = config => config.executor === kind && config.model === models[kind] &&
      (config.provider === "native" || config.provider === undefined) && config.endpoint === undefined;
    const binding = ({ runId, conversationId, turnId, query, config }: ExecutorLoopContext) => {
      assert.ok(supports(config), "The native fixture only supports its pinned local model.");
      const proposed = { runId, conversationId, turnId, query };
      validateContext(proposed);
      return proposed;
    };

    const guardedInvoke = (context:ExecutorLoopContext,command:object,signal:AbortSignal,authorize?: (request:ExecutorLoopTool)=>Promise<ExecutorLoopPending>) =>
      withExecutorLoopInvocation(context,{command,discoveryTool:context.discoveryTool,capabilities:{nativeMcp:true,operationCount,network:"fixed-loopback-only",webSearch:false,shell:false}},signal,
        (guarded,attachProcess)=>invoke(kind,root,command,guarded,authorize,inheritedLoopbackPort,attachProcess));
    return {
      kind, revision: revisions[kind], supports,
      async start(context, authorize, signal) {
        const command = { cmd: "start", ...binding(context), discoveryTool: context.discoveryTool, operationCount, readyDelayMs: options.readyDelayMs ?? 0, stallFinalResponse: options.stallFinalResponse === true };
        if (context.query === directQuestion) {
          const answer = await guardedInvoke(context, command, signal);
          assert.equal(answer.kind, "answer");
          return answer;
        }
        let admitted = false;
        const result = await guardedInvoke(context, command, signal, async request => {
          validateCheckpoint(request.continuation, kind, context);
          assert.equal(request.name, context.discoveryTool.name);
          assert.equal(request.callId, request.continuation.callId);
          assert.equal(request.query, context.query);
          const decision = await authorize(request);
          assert.equal(decision.callId, request.callId);
          assert.match(decision.operationId, uuid);
          admitted = true;
          return decision;
        });
        assert.ok(admitted && result.kind === "handed-off");
        return result;
      },
      async resume(context, input, signal, authorize) {
        assert.equal(context.query, researchQuestion);
        validateCheckpoint(input.continuation, kind, context);
        const result = input.result && readWorkspaceDiscoveryResult(input.result);
        if (input.result) assert.ok(result && (checkpointOrdinal(input.continuation) > 1 || result.query === context.query), "The first receipt must retain the accepted discovery query.");
        const itemIds = result?.items.map(item => item.id);
        if (itemIds) assert.deepEqual(modelSafeValue(itemIds), itemIds, "Unsafe locators do not enter the native receipt.");
        const receipt = {
          runId: context.runId, callId: input.callId, operationId: input.operationId, receiptId: input.continuation.receiptId,
          status: input.status, ...(input.resumeId ? {resumeId: input.resumeId} : {}),
          ...(result ? { result: { batchId: result.batchId, complete: result.complete, catalogueCount: result.items.length, itemIds } } : {}),
        };
        checkReceipt(receipt, input.continuation);
        const prior = read(join(root,context.runId),multi ? "resume-result-" + resumeKey(receipt) + ".json" : "resume-result.json");
        if (prior) {
          assert.deepEqual(prior.receipt,receipt,"A different receipt cannot replay a completed native continuation");
          return prior.answer as DriverOutput;
        }
        const output = await guardedInvoke(context, {
          cmd: "resume", ...binding(context), checkpoint: input.continuation, receipt,
          discoveryTool: context.discoveryTool, operationCount, readyDelayMs: options.readyDelayMs ?? 0, stallFinalResponse: options.stallFinalResponse === true,
        }, signal, authorize ? async request => {
          validateCheckpoint(request.continuation, kind, context);
          assert.equal(checkpointOrdinal(request.continuation), checkpointOrdinal(input.continuation) + 1);
          assert.equal(request.query, nextQuery(receipt, checkpointOrdinal(request.continuation)));
          return authorize(request);
        } : undefined);
        return output;
      },
      async ready(context, continuation) {
        validateCheckpoint(continuation, kind, context);
        const parked = read(join(root, context.runId), parkFile(continuation));
        if (!parked) return false;
        assert.deepEqual(parked.checkpoint, continuation);
        return true;
      },
      async recover(context, input) {
        validateCheckpoint(input.continuation, kind, context);
        const result = input.result && readWorkspaceDiscoveryResult(input.result);
        const receipt = {
          runId: context.runId, callId: input.callId, operationId: input.operationId, receiptId: input.continuation.receiptId,
          status: input.status, ...(input.resumeId ? {resumeId: input.resumeId} : {}),
          ...(result ? { result: { batchId: result.batchId, complete: result.complete, catalogueCount: result.items.length, itemIds: result.items.map(item => item.id) } } : {}),
        };
        const prior = read(join(root, context.runId), multi ? "resume-result-" + resumeKey(receipt) + ".json" : "resume-result.json");
        if (!prior) return;
        assert.deepEqual(prior.receipt, receipt, "A different receipt cannot recover the original continuation");
        return prior.answer as DriverOutput;
      },
    };
  }
  return { codex: adapter("codex"), claude: adapter("claude") };
}
