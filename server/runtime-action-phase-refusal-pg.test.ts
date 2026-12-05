import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import {waitForReleasedChatOwner} from "./fixtures/released-chat-owner";
import {Pool} from "pg";
import {emptyFilters} from "../src/domain/spatial";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeActionLoop} from "./runtime-action-loop";
import {createRuntimeActionRegistry} from "./runtime-action-registry";
import {assertRuntimeActionPhase} from "./runtime-action-executor";
import type {RuntimeActionAdapter} from "./runtime-action-adapter-contract";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {workspaceResearchStateStore} from "./workspace-research-state";
import {modelExecutionContext} from "./model-execution-context";
import {runtimeTaskLease} from "./runtime-task-lease";
import {TaskConflict,TaskParked,type Payload} from "./task-store";

const fixture=process.env.ONEEARTH_ACTION_REFUSAL_TEST_DATABASE_URL;
// Real PostgreSQL/store/leases; controlled in-process adapter and fixed service
// receipt. This is implementation regression, not normal API/native acceptance.
// The launcher must provision/drop an owned random DB and role in finally.
test("PG controlled adapter phase refusal is durable across original planning recovery and worker handoff",{skip:!fixture,timeout:30000},async t=>{
 assert.ok(fixture);const url=new URL(fixture);assert.equal(url.hostname,"127.0.0.1");assert.equal(url.port,"56578");assert.match(url.pathname,/^\/oneearth_action_refusal_test_[a-f0-9]+$/u);assert.match(url.username,/^oneearth_refusal_[a-f0-9]+$/u);
 const before=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 const tasks=await postgresTaskStore("runtime"),other=await postgresTaskStore("runtime"),db=new Pool({connectionString:fixture}),research=await workspaceResearchStateStore(new Pool({connectionString:fixture}));
 t.after(async()=>{await Promise.all([tasks.close(),other.close(),db.end(),research.close()]);if(before===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=before;});
 const dispatches=new Map<string,number>(),recoveries=new Map<string,number>();
 const refuse=()=>{assertRuntimeActionPhase({kind:"operations",operations:[0,1].map(()=>({action:{capability:"present_catalogue",targetRef:"catalogue:original"},completion:"await-result",cancelScope:"run"}))});throw Error("trusted refusal did not fire");};
 let cancelDuring:Promise<void>|undefined,continueCancel:(()=>void)|undefined,enteredCancel:(()=>void)|undefined;
 const adapter:RuntimeActionAdapter={capabilities:{identity:{id:"controlled-refusal",revision:"test.v1"},executor:"codex",transport:"flash-structured",actions:["find_materials","present_catalogue"],inputs:["query"],tools:"structured-decision",continuation:"full-current-receipts",recovery:"application-checkpoint-only",stop:"abort-http",usage:"provider-response",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},accepts:()=>true,available:()=>({available:true}),async decide(input){
  const query=input.context.body!.query;dispatches.set(input.binding.sessionId,(dispatches.get(input.binding.sessionId)??0)+1);
  if(query==="unknown-conflict")throw new TaskConflict("原生调用结果尚未确认；不会重发");
  if(query==="cancel-race"){enteredCancel?.();await cancelDuring;return refuse();}
  if(input.phase===0&&query!=="first-refusal")return {decision:{kind:"operations",operations:[{action:{capability:"find_materials",query:"固定原资料"},completion:"await-result",cancelScope:"run"}]}};
  if(query==="unknown-next")throw Error("original outcome remains unknown");
  if(input.phase){assert.equal(input.receipts.length,1);assert.equal(input.receipts[0].capability,"find_materials");}
  return refuse();
 },async recover(input){recoveries.set(input.binding.sessionId,(recoveries.get(input.binding.sessionId)??0)+1);return undefined;}};
 const registry=createRuntimeActionRegistry([adapter]);
 const makeLoop=()=>runtimeActionLoop(tasks,[],async()=>({}),undefined,undefined,registry);let loop=await makeLoop();await tasks.chat.acquire();
 const execute=<T>(id:string,fn:()=>Promise<T>)=>modelExecutionContext.run({role:"foreground",taskId:id,tasks},fn);
 async function start(query:string){
  const id=randomUUID(),body:RuntimeTurnInput={query,conversationId:randomUUID(),turnId:randomUUID(),history:[],config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},context:{filters:emptyFilters(),selection:null,caseId:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"controlled-PG-test"}}};
  const prepared=await loop.prepare(id,body,randomBytes(32).toString("hex"),research);assert.ok("kind"in prepared&&prepared.kind==="foreground");if(!("kind"in prepared)||prepared.kind!=="foreground")throw Error("prepare");
  await tasks.chat.admit(id,body,20,{threadId:body.conversationId,turnId:body.turnId,fingerprint:id},undefined,undefined,prepared.executorAuthority);
  return {id,body,prepared,run:()=>execute(id,()=>prepared.run(id,new AbortController().signal,()=>{}))};
 }
 const call=async(id:string,phase:number)=>(await db.query("SELECT input,state,decision,error,ready,metadata FROM runtime_action_calls WHERE session_id=$1 AND phase=$2",[id,phase])).rows[0];
 async function endingCount(id:string){return Number((await db.query("SELECT count(*) n FROM runtime_agui_events WHERE run_id=$1 AND event->>'type' IN ('RUN_FINISHED','RUN_ERROR')",[id])).rows[0].n);}
 async function finish(id:string,result:Payload){await tasks.chat.finish(id,result.error?"failed":"complete",result);}
 async function runWorkersUntil(id:string,condition:()=>Promise<boolean>){
  for(let i=0;i<50;i++){
   if(await condition())return;
   const worker=i%2?other:tasks,task=await worker.claim();if(!task){await new Promise(r=>setTimeout(r,25));continue;}assert.ok(task.lease);
   await runtimeTaskLease.run(task.lease,async()=>{
    if(task.id!==id&&task.body.runId!==id){await worker.park!(task.id,task.checkpoint??{},Date.now()+60000);return;}
    if(task.body.type==="workspace-operation"){
     const op=(await worker.operations!.read(task.id))!,dispatch=(await worker.operations!.prepareDispatch(op.operationId,op.currentStepId!))!;assert.ok(dispatch);
     const result={batchId:op.operationId,query:op.input.query,complete:true,items:[{kind:"dataset",id:"fixed",title:"固定原资料标题",source:"固定公开源"}]};
     await worker.operations!.transaction(async tx=>{await worker.operations!.receiptInTransaction(tx,{operationId:op.operationId,stepId:op.currentStepId!,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{batchId:op.operationId}},{requireLease:true});await worker.operations!.finishInTransaction(tx,op.operationId,"complete",{result});});
    }else{
     const result=await modelExecutionContext.run({role:"background",taskId:task.id,tasks:worker},()=>loop.run(task.id,task.body,Number(task.checkpoint!.phase),new AbortController().signal));
     if(!(result instanceof TaskParked))await worker.finish(task.id,result.error?"failed":"complete",result);
    }
   });
  }
  assert.ok(await condition(),"controlled worker target condition");
 }

 const first=await start("first-refusal"),firstOutcome=await first.run();assert.equal(firstOutcome.kind,"reply");assert.equal((firstOutcome as any).payload.code,"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED");assert.equal((await tasks.operations.listForRun(first.id)).length,0);
 const firstCall=await call(first.id,0);assert.equal(firstCall.state,"complete");assert.equal(firstCall.error.code,"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED");assert.equal(firstCall.decision,null);
 // Simulate API loss after error commit but before terminal publication.
 loop=await makeLoop();tasks.chat.release();
 await waitForReleasedChatOwner(db);
 await tasks.chat.acquire((id,body)=>loop.recoverPlanning(id,body));
 assert.equal((await tasks.chat.terminal(first.id))?.code,"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED");assert.equal(dispatches.get(first.id),1);assert.equal(recoveries.get(first.id),undefined);assert.deepEqual(await call(first.id,0),firstCall);assert.equal(await endingCount(first.id),1);

 const next=await start("next-refusal");assert.equal((await next.run()).kind,"handed-off");
 await runWorkersUntil(next.id,async()=>!!await tasks.terminal(next.id));const nextTerminal=(await tasks.terminal(next.id))!;
 assert.equal(nextTerminal.code,"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED");assert.equal((nextTerminal.result as any).workspaceDiscoveries.length,1);assert.equal((nextTerminal.result as any).workspaceDiscoveries[0].items[0].title,"固定原资料标题");
 const previous=(await tasks.operations.listForRun(next.id))[0];assert.equal(previous.status,"complete");assert.equal((previous.result as any).result.items[0].title,"固定原资料标题");assert.equal((await call(next.id,1)).state,"complete");assert.equal((await call(next.id,1)).decision,null);assert.equal(dispatches.get(next.id),2);assert.equal(await endingCount(next.id),1);
 loop=await makeLoop();const replay=await execute(next.id,()=>loop.run(next.id,next.body,1,new AbortController().signal)) as Payload;assert.equal(replay.code,nextTerminal.code);assert.deepEqual(replay.result,nextTerminal.result);assert.equal(dispatches.get(next.id),2);assert.equal(recoveries.get(next.id),undefined);assert.equal(await endingCount(next.id),1);

 const unknown=await start("unknown-conflict");assert.equal((await unknown.run()).kind,"handed-off");assert.equal((await call(unknown.id,0)).error,null);
 loop=await makeLoop();tasks.chat.release();
 await waitForReleasedChatOwner(db);
 await tasks.chat.acquire((id,body)=>loop.recoverPlanning(id,body));await runWorkersUntil(unknown.id,async()=>!!recoveries.get(unknown.id));assert.equal(dispatches.get(unknown.id),1);assert.equal(recoveries.get(unknown.id),1);assert.equal(await tasks.chat.terminal(unknown.id),undefined);assert.equal((await call(unknown.id,0)).state,"started");await tasks.finish(unknown.id,"cancelled",{error:"controlled cleanup",code:"cancelled"});

 const unknownNext=await start("unknown-next");await unknownNext.run();await runWorkersUntil(unknownNext.id,async()=>!!await call(unknownNext.id,1));assert.equal((await call(unknownNext.id,1)).error,null);assert.equal(await tasks.terminal(unknownNext.id),undefined);
 await db.query("UPDATE runtime_steps SET wake_at=0 WHERE id=$1",[unknownNext.id]);loop=await makeLoop();await runWorkersUntil(unknownNext.id,async()=>(recoveries.get(unknownNext.id)??0)>0);assert.equal(dispatches.get(unknownNext.id),2);assert.equal((await call(unknownNext.id,1)).state,"started");assert.equal((await tasks.operations.listForRun(unknownNext.id))[0].status,"complete");await tasks.finish(unknownNext.id,"cancelled",{error:"controlled cleanup",code:"cancelled"});

 const entered=new Promise<void>(resolve=>{enteredCancel=resolve;});cancelDuring=new Promise<void>(resolve=>{continueCancel=resolve;});const race=await start("cancel-race"),pending=race.run();await entered;
 await tasks.finish(race.id,"cancelled",{error:"original cancel wins",code:"cancelled"});const originalTerminal=await tasks.terminal(race.id);continueCancel!();assert.equal((await pending).kind,"handed-off");assert.equal((await call(race.id,0)).error,null);assert.deepEqual(await tasks.terminal(race.id),originalTerminal);assert.equal(await endingCount(race.id),1);assert.equal((await tasks.operations.listForRun(race.id)).length,0);
});
