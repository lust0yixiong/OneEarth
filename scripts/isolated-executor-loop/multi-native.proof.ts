import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { createNativeExecutorAdapters, researchQuestion } from "./native-adapters";
import { executorDiscoveryTool, type ExecutorLoopContext, type ExecutorLoopReceipt, type ExecutorLoopTool } from "../../server/executor-loop-contract";
import { models, readLog, save } from "./fixture-state.mjs";

const root = mkdtempSync("/private/tmp/oneearth-native-multi-proof-");
const count = Number(process.argv[2] ?? 2);
assert.ok(count >= 2 && count <= 8);
const cases = [];
for (const kind of ["codex", "claude"] as const) {
  const context: ExecutorLoopContext = {
    runId: randomUUID(), conversationId: randomUUID(), turnId: randomUUID(), query: researchQuestion,
    config: { executor: kind, model: models[kind], provider: "native" }, discoveryTool: executorDiscoveryTool,
  };
  const calls: {call: ExecutorLoopTool; operationId:string}[] = [];
  const authorize = async (call: ExecutorLoopTool) => {
    assert.equal(calls.some(entry => entry.call.callId === call.callId), false);
    const operationId = randomUUID();
    calls.push({ call, operationId });
    return { callId:call.callId, operationId };
  };
  const adapter = createNativeExecutorAdapters(root, undefined, { operationCount:count })[kind]!;
  const signal = AbortSignal.timeout(150_000);
  assert.deepEqual(await adapter.start(context, authorize, signal), {kind:"handed-off"});
  const threads = new Set();
  for (let ordinal=1; ordinal<=count; ordinal++) {
    const entry = calls[ordinal-1];
    assert.ok(entry);
    threads.add(entry.call.continuation.threadId);
    assert.equal(await adapter.ready!(context,entry.call.continuation,signal),true);
    const receipt: ExecutorLoopReceipt = {
      continuation:entry.call.continuation, operationId:entry.operationId, callId:entry.call.callId,
      resumeId: context.runId+":"+ordinal, status:"complete",
      result: {batchId:entry.operationId,query:entry.call.query,complete:true,items:[{
        kind:"dataset",id:"dataset:isolated-"+ordinal,title:"Synthetic observation "+ordinal,source:"Synthetic",
        url:"https://example.test/observation/"+ordinal,
      }]},
    };
    assert.equal(await adapter.recover!(context,receipt,signal),undefined);
    const result = await adapter.resume(context,receipt,signal,authorize);
    const wireDirectory = join(root,context.runId,"resume-"+ordinal);
    const before = readLog(wireDirectory,"provider.ndjson");
    const recovered = await createNativeExecutorAdapters(root,undefined,{operationCount:count})[kind]!.recover!(context,receipt,signal);
    assert.deepEqual(recovered,result);
    assert.deepEqual(readLog(wireDirectory,"provider.ndjson"),before,"Recovery must not make another model request");
    if (ordinal<count) {
      assert.equal(result.kind,"handed-off");
      assert.equal(calls.length,ordinal+1);
      assert.ok(calls[ordinal].call.query.includes(entry.operationId),"Next decision must reference the receipt just read");
    } else {
      assert.equal(result.kind,"answer");
      assert.ok(result.kind==="answer" && result.message.includes(entry.operationId));
    }
  }
  assert.equal(threads.size,1,"Every operation must resume the original native session");
  cases.push({kind,runId:context.runId,operations:calls.map(x=>({operationId:x.operationId,callId:x.call.callId,query:x.call.query,threadId:x.call.continuation.threadId})),sameNativeThread:true});
}
save(root,"multi-native-proof.json",{passed:true,count,cases,externalModelCalls:0,evidenceScope:"Installed native CLIs and fixed loopback model; synthetic adapter admissions, not PostgreSQL end-to-end"});
console.log(JSON.stringify({passed:true,count,root,cases:cases.map(x=>({kind:x.kind,operations:x.operations.length}))}));
