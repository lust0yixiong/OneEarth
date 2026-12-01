import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import type {RemoteStop} from "../src/domain/runtime-status";
import {reconcileRuntimeStops,type WorkspaceDiscoveryStepState,workspaceDiscoveryStepKind} from "./runtime-step";

test("an inconclusive acceptance check stays eligible and only the verified original task can settle it",async t=>{
  const env={
    ONEEARTH_RUNTIME_DATABASE_URL:undefined,
    ONEEARTH_DISCOVERY_URL:"http://127.0.0.1:11795",
    ONEEARTH_DISCOVERY_RECOVERY_TOKEN:"offline-cancellation-regression-fixture",
  };
  for(const [name,value] of Object.entries(env)){
    const prior=process.env[name];
    const set=(next:string|undefined)=>{if(next===undefined)delete process.env[name];else process.env[name]=next;};
    set(value);
    t.after(()=>set(prior));
  }
  const id=randomUUID(),messageId=randomUUID(),discoveryTaskId=randomUUID();
  const checkpoint:WorkspaceDiscoveryStepState={kind:workspaceDiscoveryStepKind,delegation:{
    operation:"discover",messageId,inputHash:"fixed",submitted:true,events:[],
    request:{kind:"oneearth.discovery.request.v1",input:{query:"fixed fixture"}},
  }};
  let evidence:"missing"|"unknown"|"accepted"="missing";
  let clock=100_000,lookupReads=0,terminalReads=0;
  const writes:RemoteStop[]=[];
  t.mock.method(globalThis,"fetch",async(input:URL,options?:RequestInit)=>{
    const url=new URL(input);
    assert.equal(url.origin,env.ONEEARTH_DISCOVERY_URL);
    assert.equal(options?.method??"GET","GET");
    if(url.pathname.endsWith("/"+messageId)){
      lookupReads++;
      if(evidence==="missing")return Response.json({code:"DELEGATION_NOT_FOUND",idempotentReplay:true},{status:404});
      if(evidence==="unknown")return Response.json({}, {status:503});
      return Response.json({taskId:discoveryTaskId,idempotentReplay:true});
    }
    assert.equal(url.pathname,"/tasks/"+discoveryTaskId);
    terminalReads++;
    return Response.json({id:discoveryTaskId,status:{state:"TASK_STATE_COMPLETED"}});
  });
  const store={
    get:async()=>({id,status:"cancelled" as const,body:"{}",fingerprint:"fixture",created:1,updated:1}),
    dueRemoteStops:async()=>[],
    cancelledSteps:async()=>[{id,body:{},checkpoint}],
    step:async()=>structuredClone(checkpoint),
    runtimeStatus:async()=>({remoteStops:writes.slice(-1)}),
    recordRemoteStop:async(taskId:string,fact:RemoteStop)=>{
      assert.equal(taskId,id);
      writes.push(fact);
      return true;
    },
    cancelStep:async(taskId:string,cancellation:WorkspaceDiscoveryStepState["cancellation"])=>{
      assert.equal(taskId,id);
      checkpoint.cancellation={...checkpoint.cancellation,...cancellation};
      return true;
    },
  } satisfies Parameters<typeof reconcileRuntimeStops>[0];
  const sweep=()=>reconcileRuntimeStops(store,()=>clock);
  await sweep();
  assert.equal(checkpoint.cancellation?.reconciled,false);
  assert.ok(checkpoint.cancellation?.nextCheckAt && checkpoint.cancellation.nextCheckAt>clock);
  assert.equal(lookupReads,1);
  await sweep();
  assert.equal(lookupReads,1);
  assert.deepEqual(writes,[]);

  clock=checkpoint.cancellation!.nextCheckAt!;
  evidence="unknown";
  await sweep();
  assert.equal(checkpoint.cancellation?.reconciled,false);
  assert.equal(lookupReads,2);
  assert.equal(terminalReads,0);

  clock=checkpoint.cancellation!.nextCheckAt!;
  evidence="accepted";
  await Promise.all([sweep(),sweep()]);
  assert.equal(checkpoint.cancellation?.reconciled,true);
  assert.equal(lookupReads,3);
  assert.equal(terminalReads,1);
  assert.deepEqual(writes,[
    {discoveryTaskId,state:"pending"},
    {discoveryTaskId,state:"confirmed",remoteState:"TASK_STATE_COMPLETED"},
  ]);
  await sweep();
  assert.equal(terminalReads,1);
});
