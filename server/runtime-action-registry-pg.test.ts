import {RuntimeActionExecutionStopped} from "./runtime-action-adapter-contract";
import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {Pool} from "pg";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeActionLoop} from "./runtime-action-loop";
import {createRuntimeActionRegistry} from "./runtime-action-registry";
import type {RuntimeActionAdapter,RuntimeActionAdapterInput,RuntimeActionAdapterResult} from "./runtime-action-adapter-contract";
import {workspaceResearchStateStore} from "./workspace-research-state";
import {modelExecutionContext} from "./model-execution-context";
import {runtimeTaskLease} from "./runtime-task-lease";
import {emptyFilters} from "../src/domain/spatial";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {runtimeActionDigest} from "./runtime-action-admission";
import {executorAuthorizedSources} from "./executor-run-authority";
const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
test("registry phases keep full current receipts, read exact old facts locally, and recover completed checkpoints without redispatch",{skip:!fixture,timeout:30000},async t=>{
 assert.ok(fixture);assert.equal(new URL(fixture).hostname,"127.0.0.1");assert.match(new URL(fixture).pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const old=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 const tasks=await postgresTaskStore("runtime"),other=await postgresTaskStore("runtime"),db=new Pool({connectionString:fixture}),research=await workspaceResearchStateStore(new Pool({connectionString:fixture}));
 t.after(async()=>{await Promise.all([tasks.close(),other.close(),db.end(),research.close()]);if(old===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=old;});
 let dispatches=0,recoveries=0;const cache=new Map<string,{fingerprint:string;result:RuntimeActionAdapterResult}>(),observed:RuntimeActionAdapterInput[]=[],stops=new Map<string,{fingerprint:string;stop:RuntimeActionExecutionStopped}>();
 const adapter:RuntimeActionAdapter={capabilities:{identity:{id:"core-test",revision:"core-test.v1"},executor:"codex",transport:"codex-app-server",actions:["find_materials"],inputs:["query","human-answer","authorized-history"],tools:"native-mcp",continuation:"full-current-receipts",recovery:"application-checkpoint-only",stop:"local-process-group",usage:"cli-observed",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},accepts:()=>true,available:()=>({available:true}),
 async decide(input){dispatches++;observed.push(input);let result:RuntimeActionAdapterResult;
  if(input.context.body?.query==="stop-checkpoint"){
   stops.set(input.binding.sessionId,{fingerprint:runtimeActionDigest(input),stop:new RuntimeActionExecutionStopped("MODEL_BUDGET_EXCEEDED",{phaseOutcome:"unknown",forwardedRequests:1,blockedRequests:1,proposalsRecorded:0})});throw Error("simulated API loss after trusted native execution stop checkpoint");
  }
  if(input.context.body?.query==="checkpoint"){
   result={decision:{kind:"operations",operations:[{action:{capability:"find_materials",query:"checkpoint recovered original"},completion:"await-result",cancelScope:"run"}]}};
   cache.set(input.binding.sessionId,{fingerprint:runtimeActionDigest(input),result});throw Error("simulated API loss after native completed checkpoint before call result save");
  }
  if(input.context.body?.query==="budget-stop"&&input.phase===1)throw new RuntimeActionExecutionStopped("MODEL_BUDGET_EXCEEDED",{phaseOutcome:"unknown",forwardedRequests:1,blockedRequests:1,proposalsRecorded:1});
  const query=input.context.body?.query;
  if(query==="read-inherited"){
   assert.equal(input.phase,0);
   assert.equal(input.context.body?.serverExecutorInput?.materials[0]?.items[0]?.title,"fact-original 0");
   assert.match(input.context.body?.serverExecutorInput?.history?.at(-1)?.text??"",/earlier exact fact/u);
   return {decision:{kind:"answer",message:"inherited saved catalogue"}};
  }
  if(query==="read-producer"||query==="read-cross-session"||query==="read-future"){
   if(input.phase<2)return {decision:{kind:"operations",operations:[{action:{capability:"find_materials",query:input.phase===0?"original 0":"unavailable follow-up"},
    completion:"await-result",cancelScope:"run"}]}};
   assert.equal(input.receipts[0]?.status,"failed");
   if(input.phase===2){
    const earlier=observed.find(call=>call.binding.sessionId===input.binding.sessionId&&call.phase===1)?.receipts[0];
    assert.ok(earlier);
    const operationId=query==="read-cross-session"?observed[1].receipts[0].operationId:earlier.operationId;
    return {decision:{kind:"read_receipts",references:[{phase:query==="read-future"?input.phase+1:0,operationIds:[operationId]}]}};
   }
   assert.equal(input.phase,3);
   assert.equal(query,"read-producer");
   const earlier=observed.find(call=>call.binding.sessionId===input.binding.sessionId&&call.phase===1)?.receipts[0];
   assert.deepEqual(input.requestedReceipts,[earlier]);
   assert.match(JSON.stringify(earlier?.result),/Earlier recorded catalogue version/u);
   return {decision:{kind:"answer",message:"earlier exact fact read; follow-up source unavailable"}};
  }
  if(input.phase<2)result={decision:{kind:"operations",operations:[{action:{capability:"find_materials",query:"original "+input.phase},completion:"await-result",cancelScope:"run"}]}};
  else if(input.phase===2){assert.equal(input.receipts.length,1);assert.equal((input.receipts[0].result as any).items[0].title,"fact-original 1");const prior=input.prior.find(p=>p.phase===1)!;const r=(prior.input as any).receipts[0];result={decision:{kind:"read_receipts",references:[{phase:1,operationIds:[r.operationId]}]}};}
  else {assert.equal(input.phase,3);assert.equal(input.receipts.length,1);assert.equal((input.receipts[0].result as any).items[0].title,"fact-original 1");assert.equal(input.requestedReceipts?.length,1);assert.equal((input.requestedReceipts![0].result as any).items[0].title,"fact-original 0");result={decision:{kind:"answer",message:"original older and current facts read\n\nfixture:2 的实测采样间隔为 3 秒〔2〕。"}};}
  return result;
 },async recover(input){recoveries++;const stopped=stops.get(input.binding.sessionId);if(stopped){assert.equal(runtimeActionDigest(input),stopped.fingerprint);throw stopped.stop;}const known=cache.get(input.binding.sessionId);if(!known)return;assert.equal(runtimeActionDigest(input),known.fingerprint);return known.result;}};
 const registry=createRuntimeActionRegistry([adapter]),loop=await runtimeActionLoop(tasks,[],async()=>({}),undefined,undefined,registry);
 await tasks.chat.acquire();
 const key="a".repeat(64);
 async function start(query:string,parent?:{id:string;body:RuntimeTurnInput}){const id=randomUUID(),body:RuntimeTurnInput={query,conversationId:parent?.body.conversationId??randomUUID(),turnId:randomUUID(),...(parent?{previousTaskId:parent.id}:{}),history:[],config:{executor:"codex",provider:"native",model:"fixture",adapterId:"core-test"},context:{filters:emptyFilters(),selection:null,caseId:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"window-only"}}};
  const prep=await loop.prepare(id,body,key,research,parent?{discoveryRunReference:{runId:parent.id,accessKey:key}}:undefined);assert.ok("kind" in prep&&prep.kind==="foreground");if(!("kind" in prep)||prep.kind!=="foreground")throw Error("prep");await tasks.chat.admit(id,body,20,{threadId:body.conversationId,turnId:body.turnId,fingerprint:id},undefined,undefined,prep.executorAuthority);
  const out=await modelExecutionContext.run({role:"foreground",taskId:id,tasks},()=>prep.run(id,new AbortController().signal,()=>{}));
  if(out.kind==="reply")await tasks.chat.finish(id,out.payload.error?"failed":"complete",out.payload);
  return {id,body,out};}
 const run=await start("read");assert.equal(run.out.kind,"handed-off");async function drain(){let result:any;
 for(let i=0;i<60&&!result;i++){
  const worker=i%2?other:tasks,task=await worker.claim();if(!task){await new Promise(r=>setTimeout(r,50));continue;}
  await runtimeTaskLease.run(task.lease,async()=>{
   if(task.body.type==="workspace-operation"){
    const op=await worker.operations!.read(task.id),dispatch=await worker.operations!.prepareDispatch(task.id,op!.currentStepId!);assert.ok(dispatch);
    if(op!.input.query==="unavailable follow-up"){
     await worker.operations!.transaction(async tx=>{
      await worker.operations!.receiptInTransaction(tx,{operationId:op!.operationId,stepId:op!.currentStepId!,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{}},{requireLease:true});
      await worker.operations!.finishInTransaction(tx,op!.operationId,"failed",{error:"fixture source unavailable"});
     });return;
    }
    const itemId=op!.input.query==="original 0"?"1":"2";
    const catalogue={level:"catalogue-metadata",description:itemId==="1"?"Earlier recorded catalogue version.":"The product output is available at 3 second intervals."};
    await worker.operations!.transaction(async tx=>{await worker.operations!.receiptInTransaction(tx,{operationId:op!.operationId,stepId:op!.currentStepId!,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{}},{requireLease:true});await worker.operations!.finishInTransaction(tx,op!.operationId,"complete",{result:{batchId:op!.operationId,query:op!.input.query,complete:true,items:[{kind:"dataset",id:"fixture:"+itemId,title:"fact-"+op!.input.query,source:"verified fixture",url:"https://example.org/catalogue/"+itemId,catalogue}]}});});
   }else {const out=await modelExecutionContext.run({role:"background",taskId:task.id,tasks:worker},()=>loop.run(task.id,task.body,Number(task.checkpoint!.phase),new AbortController().signal));if(out.constructor.name!=="TaskParked"){result=out;await worker.finish(task.id,(out as any).error?"failed":"complete",out as any);}}
  });
 }
 return result;}
 async function restartApi() {
  tasks.chat.release();
  // Connection destruction is asynchronous. Model a replacement API that
  // starts after PostgreSQL has actually closed the preceding owner's session.
  await db.query("SELECT pg_advisory_xact_lock(7142531)");
  await tasks.chat.acquire((id,body)=>loop.recoverPlanning(id,body));
 }
 const result=await drain();
 assert.match(result?.result.message,/original older and current facts read/u);
 assert.match(result?.result.message,/产品产出或合成，原句「The product output is available at 3 second intervals\.」/u);
 assert.doesNotMatch(result?.result.message,/实测采样间隔/u);
 assert.equal(dispatches,4);assert.equal((await tasks.operations.listForRun(run.id)).length,2);
 assert.deepEqual((await db.query("SELECT phase,ready FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[run.id])).rows.map(r=>r.phase),[0,1,2,3]);
 assert.equal(observed[3].requestedReceipts![0].operationId,(observed[1].receipts[0]).operationId);
 const beforeProducer=dispatches,producer=await start("read-producer"),restored=await drain();
 assert.equal(dispatches,beforeProducer+4);
 assert.match(restored.result.message,/earlier exact fact read/u);
 assert.equal(restored.result.workspaceDiscoveries.length,1);
 assert.equal((await tasks.operations.listForRun(producer.id)).length,2);
 const phases=(await db.query("SELECT phase,ready,input->'requestedReceipts' AS requested FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[producer.id])).rows;
 assert.deepEqual(phases.map(row=>row.phase),[0,1,2,3]);
 assert.equal(phases[2].ready,true);
 assert.equal(phases[3].requested.length,1);
 const inherited=await start("read-inherited",producer);
 assert.equal(inherited.out.kind,"reply");
 assert.equal((await tasks.operations.listForRun(inherited.id)).length,0);
 for(const query of ["read-cross-session","read-future"]){
  const before:number=dispatches;
  const wrong=await start(query),refused=await drain();
  assert.equal(dispatches,before+3);
  assert.equal(refused.code,"EXECUTOR_RECEIPT_REFERENCE_REJECTED");
  assert.equal(refused.result.workspaceDiscoveries.length,1);
  assert.equal((await tasks.operations.listForRun(wrong.id)).length,2);
  assert.ok(!observed.some(call=>call.binding.sessionId===wrong.id&&call.requestedReceipts));
  const afterRefusal=await executorAuthorizedSources(tasks.operations,tasks,wrong.body.conversationId,wrong.id,{discoveryRunReference:{runId:wrong.id,accessKey:key}});
  assert.equal(afterRefusal.materials.length,1);
  assert.equal(afterRefusal.materials[0].items[0].title,"fact-original 0");
  await assert.rejects(executorAuthorizedSources(tasks.operations,tasks,randomUUID(),wrong.id,{discoveryRunReference:{runId:wrong.id,accessKey:key}}),/读取权限/u);
 }
 const stopped=await start("budget-stop"),stoppedResult=await drain();
 assert.equal(stoppedResult.code,"MODEL_BUDGET_EXCEEDED");assert.equal((await tasks.get(stopped.id))?.status,"failed");assert.equal(stoppedResult.executionStop.phaseOutcome,"unknown");assert.equal(stoppedResult.result.workspaceDiscoveries.length,1);assert.equal((await tasks.operations.listForRun(stopped.id)).length,1);
 const stoppedCall=(await db.query("SELECT state,error,decision,metadata FROM runtime_action_calls WHERE session_id=$1 AND phase=1",[stopped.id])).rows[0];assert.equal(stoppedCall.state,"stopped");assert.equal(stoppedCall.decision,null);assert.equal(stoppedCall.metadata.executionStop.forwardedRequests,1);
 // Simulate a native checkpoint committed by a previous API before its worker handoff.
 const lostHandoff=t.mock.method(tasks.chat,"promote",async()=>false);
 const gap=await start("checkpoint"),before=dispatches;assert.equal((await tasks.operations.listForRun(gap.id)).length,0);
 lostHandoff.mock.restore();await restartApi();
 assert.equal(dispatches,before);assert.ok(recoveries>0);assert.equal((await tasks.operations.listForRun(gap.id)).length,1);assert.equal((await db.query("SELECT ready FROM runtime_action_calls WHERE session_id=$1",[gap.id])).rows[0].ready,true);
 await tasks.finish(gap.id,"cancelled",{error:"fixture done",code:"cancelled"});
 const lostStopHandoff=t.mock.method(tasks.chat,"promote",async()=>false);
 const stoppedGap=await start("stop-checkpoint"),beforeStopRecovery=dispatches;lostStopHandoff.mock.restore();await restartApi();
 assert.equal(dispatches,beforeStopRecovery);assert.equal((await tasks.get(stoppedGap.id))?.status,"failed");assert.equal((await db.query("SELECT error->>'code' code FROM runtime_action_calls WHERE session_id=$1",[stoppedGap.id])).rows[0].code,"MODEL_BUDGET_EXCEEDED");assert.equal((await tasks.operations.listForRun(stoppedGap.id)).length,0);
});
