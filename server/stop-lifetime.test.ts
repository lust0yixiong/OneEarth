import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test,{type TestContext} from "node:test";
import type {RemoteStop} from "../src/domain/runtime-status";
import {delegationScope,verifyOwner} from "./discovery-delegation-owner";
import {reconcileRuntimeStops,workspaceDiscoveryStepKind,type WorkspaceDiscoveryStepState} from "./runtime-step";

function fixture(t:TestContext,count=1) {
  const origin="http://127.0.0.1:11795";
  const env={ONEEARTH_RUNTIME_DATABASE_URL:undefined,ONEEARTH_DISCOVERY_URL:origin,
    ONEEARTH_DISCOVERY_ROUTES:JSON.stringify({routes:[{providerId:"a",ledgerId:"l",revision:"v1",origin,
      serviceVersion:"1.0.0",protocolVersion:"1.0",protocolBinding:"HTTP+JSON",skills:{"oneearth.discovery":"v1"},
      expiresAt:Date.now()+60000,permissions:["read","submit","lookup"],recoveryTokenEnv:"ONEEARTH_DISCOVERY_RECOVERY_TOKEN"}]})};
  for(const [key,value] of Object.entries(env)){
    const old=process.env[key];
    const set=(v?:string)=>{if(v===undefined)delete process.env[key];else process.env[key]=v;};
    set(value);t.after(()=>set(old));
  }
  // Only previously verified terminal receipts. No network, cancellation or submission.
  const fetch=t.mock.method(globalThis,"fetch",async()=>{throw Error("unexpected call");});
  t.after(()=>assert.equal(fetch.mock.callCount(),0));
  const rows=Array.from({length:count},()=>{
    const id=randomUUID(),stepId=randomUUID(),conversationId=randomUUID(),remote=randomUUID();
    const checkpoint:WorkspaceDiscoveryStepState={kind:workspaceDiscoveryStepKind,stepId,delegation:{
      operation:"discover",messageId:randomUUID(),inputHash:"synthetic",events:[],
      request:{kind:"oneearth.discovery.request.v1",input:{query:"synthetic"}},
    }};
    verifyOwner(checkpoint.delegation,delegationScope({operationId:id,conversationId},stepId));
    checkpoint.delegation.submitted=true;
    checkpoint.delegation.receipt={taskId:remote,state:"TASK_STATE_COMPLETED"};
    return {id,body:{conversationId},checkpoint,remote,stops:[{discoveryTaskId:remote,state:"pending"}] as RemoteStop[]};
  });
  const row=(id:string)=>rows.find(x=>x.id===id)!;
  const refused=new Set<string>(),denyConfirmation=new Set<string>(),attempts:string[]=[],writes:string[]=[];
  const store={
    get:async(id:string)=>({id,status:"cancelled" as const,body:JSON.stringify({type:"workspace-operation",operationId:id}),fingerprint:"synthetic",created:1,updated:1}),
    cancelledSteps:async()=>rows,
    step:async(id:string)=>structuredClone(row(id).checkpoint),
    runtimeStatus:async(id:string)=>({remoteStops:structuredClone(row(id).stops)}),
    recordRemoteStop:async(id:string,fact:RemoteStop)=>{
      writes.push(id);
      if(denyConfirmation.has(id)&&fact.state==="confirmed")return false;
      const stops=row(id).stops;
      stops.splice(stops.findIndex(stop=>stop.discoveryTaskId===fact.discoveryTaskId),1,fact);
      return true;
    },
    cancelStep:async(id:string,change:WorkspaceDiscoveryStepState["cancellation"])=>{
      attempts.push(id);
      if(refused.has(id))return false;
      const saved=row(id).checkpoint;
      saved.cancellation=structuredClone({...saved.cancellation,...change});
      return true;
    },
  } satisfies Parameters<typeof reconcileRuntimeStops>[0];
  return {rows,refused,denyConfirmation,attempts,writes,store,sweep:(now=1000)=>reconcileRuntimeStops(store,()=>now)};
}

test("a rejected stop confirmation leaves the original obligation open until its durable receipt exists",async t=>{
  const {rows:[a],denyConfirmation,writes,sweep}=fixture(t);
  denyConfirmation.add(a.id);
  await sweep();
  assert.equal(a.checkpoint.cancellation?.reconciled,false);
  assert.equal(a.stops[0].state,"pending");
  const next=a.checkpoint.cancellation!.nextCheckAt!;
  assert.ok(next>1000);
  await sweep(next-1);
  assert.deepEqual(writes,[a.id]);
  // A concurrent writer has now committed the receipt. Do not write it twice.
  a.stops[0]={discoveryTaskId:a.remote,state:"confirmed",remoteState:"TASK_STATE_COMPLETED"};
  await sweep(next);
  assert.equal(a.checkpoint.cancellation?.reconciled,true);
  assert.deepEqual(writes,[a.id]);
});

test("a refused cancellation checkpoint retires only that turn without a retry or a false stop",async t=>{
  const {rows:[a,b],refused,writes,attempts,sweep}=fixture(t,2);
  refused.add(a.id);
  await sweep();
  assert.deepEqual(attempts.filter(id=>id===a.id),[a.id]);
  assert.deepEqual(writes,[b.id]);
  assert.equal(a.checkpoint.cancellation,undefined);
  assert.equal(a.stops[0].state,"pending");
  assert.equal(b.checkpoint.cancellation?.reconciled,true);
  assert.equal(b.stops[0].remoteState,"TASK_STATE_COMPLETED");
});

test("a deferred stop outside this batch prevents premature completion of the cancellation checkpoint",async t=>{
  const {rows:[a],writes,sweep}=fixture(t);
  a.stops.push({discoveryTaskId:randomUUID(),state:"unconfirmed"});
  await sweep();
  assert.equal(a.stops[0].state,"confirmed");
  assert.equal(a.stops[1].state,"unconfirmed");
  assert.equal(a.checkpoint.cancellation?.reconciled,false);
  assert.deepEqual(writes,[a.id]);
});

test("a checkpoint-only store can still persist a verified terminal receipt",async t=>{
  const {rows:[a],store}=fixture(t);
  const {recordRemoteStop,runtimeStatus,...local}=store;
  await reconcileRuntimeStops(local,()=>1000);
  assert.equal(a.checkpoint.cancellation?.reconciled,true);
  assert.equal(a.checkpoint.cancellation?.checks?.[0].receipt?.state,"TASK_STATE_COMPLETED");
});

test("a due stop is removed from this sweep before either accepting or declining a confirmation",async t=>{
  const {rows:[a,b],store,denyConfirmation,writes}=fixture(t,2);
  denyConfirmation.add(b.id);
  const due=[a,b].map(task=>({id:task.id,discoveryTaskId:task.remote}));
  await reconcileRuntimeStops({...store,dueRemoteStops:async(_before,id)=>due.filter(item=>!id||item.id===id)},()=>1000);
  assert.deepEqual(writes,[a.id,b.id]);
  assert.equal(a.stops[0].state,"confirmed");
  assert.equal(a.checkpoint.cancellation?.reconciled,true);
  assert.equal(b.stops[0].state,"pending");
  assert.equal(b.checkpoint.cancellation?.reconciled,false);
});
