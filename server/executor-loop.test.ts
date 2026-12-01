import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {emptyFilters} from "../src/domain/spatial";
import type {WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {resumeExecutorLoop} from "./executor-loop";
import {ExecutorLoopAdmissionRejected,executorLoopCheckpointKind,executorLoopReceiptFingerprint,type ExecutorLoopAdapters,type ExecutorLoopHandoff} from "./executor-loop-contract";
import type {RuntimeOperation} from "./runtime-operations";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";

test("a recovered continuation uses a saved answer and never retries an unknown native turn",async()=>{
  const id=randomUUID(),operationId=randomUUID(),conversationId=randomUUID(),turnId=randomUUID();
  const body:RuntimeTurnInput={conversationId,turnId,query:"固定资料",history:[],
    config:{executor:"codex",model:"fixture",provider:"native"},
    context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",
      camera:{center:[0,0],zoom:1,reason:"fixture"}},
  };
  const handoff:ExecutorLoopHandoff={kind:"workspace-discovery",operationId,executorLoop:{
    version:1,completion:"await-result",callId:"original-call",adapter:{kind:"codex",revision:"fixture.v1"},continuation:{id:"original"},
  }};
  const result:WorkspaceDiscoveryResult={batchId:operationId,query:body.query,complete:true,items:[
    {id:"haina:1",kind:"dataset",title:"原资料",source:"固定目录",url:"https://example.test/material"},
  ]};
  const op:RuntimeOperation={type:"workspace-operation",status:"complete",kind:"discover-materials",operationId,
    runId:id,activeRunId:id,conversationId,turnId,activeTurnId:turnId,input:{executorCallId:"original-call"},result:{result},
  };
  const checkpoint={kind:executorLoopCheckpointKind,operationId,resumeStarted:true};
  let nativeCalls=0;
  const adapters:ExecutorLoopAdapters={codex:{kind:"codex",revision:"fixture.v1",supports:()=>true,
    start:async()=>{throw Error("unexpected start");},
    resume:async()=>{nativeCalls++;throw Error("unexpected second native turn");},
  }};
  const signal=new AbortController().signal;
  const ops={read:async()=>op};
  const interrupted=await resumeExecutorLoop({id,body,checkpoint},signal,{},ops,adapters,handoff);
  assert.ok("code" in interrupted);
  assert.equal(interrupted.code,"EXECUTOR_RESUME_UNCONFIRMED");
  const completed=await resumeExecutorLoop({id,body,checkpoint:{...checkpoint,answer:"已取得原资料。"}},signal,{},ops,adapters,handoff);
  assert.ok("result" in completed);
  const recorded=completed.result as {message:string;workspaceDiscovery:WorkspaceDiscoveryResult};
  assert.equal(recorded.message,"已取得原资料。");
  assert.deepEqual(recorded.workspaceDiscovery.items,result.items);
  const wrong=await resumeExecutorLoop({id,body,checkpoint},signal,{},{
    read:async()=>({...op,input:{executorCallId:"wrong-call"}}),
  },adapters,handoff);
  assert.ok("code" in wrong);
  assert.equal(wrong.code,"EXECUTOR_RESUME_BINDING_INVALID");
  assert.equal(nativeCalls,0);
});

import {TaskParked,type TaskStore} from "./task-store";
import type {RuntimeOperationsStore} from "./runtime-operations";
import type {WorkspaceDiscovery} from "./workspace-discovery-operations";

function cycleFixture(){
  const id=randomUUID(),conversationId=randomUUID(),turnId=randomUUID();
  const body:RuntimeTurnInput={conversationId,turnId,query:"冰川资料",history:[],
    config:{executor:"codex",model:"fixture",provider:"native"},
    context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",
      camera:{center:[0,0],zoom:1,reason:"fixture"}}};
  const checkpoint={kind:executorLoopCheckpointKind,cycleId:0};
  const calls:{resume:number;recover:number;ready:string[];park:unknown[];saved:unknown[]}={resume:0,recover:0,ready:[],park:[],saved:[]};
  const operations:RuntimeOperation[]=[],recoveryRecords:unknown[]=[];
  const cycles=new Map<number,{ready:boolean;outcome:Record<string,unknown>|null;ready_deadline?:string}>([[0,{ready:true,outcome:null}]]);
  const add=(cycleId=0,completion:"await-result"|"independent"="await-result",status:RuntimeOperation["status"]="complete")=>{
    const operationId=randomUUID(),callId="call-"+operations.length;
    const result:WorkspaceDiscoveryResult={batchId:operationId,query:body.query,complete:true,items:[
      {id:"haina:"+operations.length,kind:"dataset",title:"资料"+operations.length,source:"固定目录",url:"https://example.test/"+operations.length} ]};
    const op:RuntimeOperation={type:"workspace-operation",operationId,runId:id,activeRunId:id,conversationId,turnId,activeTurnId:turnId,
      kind:"discover-materials",status,input:{query:body.query,researchRevision:0,executorCycle:cycleId,executorCallOrder:operations.length,
        executorCallId:callId,executorCompletion:completion,executorLoop:{version:1,completion:"await-result",callId,
          adapter:{kind:"codex",revision:"fixture.v1"},continuation:{id:callId}}},...(status==="complete"?{result:{result}}:{})};
    operations.push(op);return op;
  };
  const store={recordExecutorCycleRecovery:async(_id:string,_cycleId:number,recovery:unknown)=>{recoveryRecords.push(recovery);return true;},read:async(operationId:string)=>operations.find(op=>op.operationId===operationId),listForRun:async()=>operations,
    executorCycle:async(_id:string,cycleId:number)=>{const cycle=cycles.get(cycleId);return cycle?{...cycle,operations:operations.filter(op=>op.input.executorCycle===cycleId)}:undefined;},
  } as unknown as RuntimeOperationsStore;
  const tasks={saveStep:async(_id:string,checkpoint:unknown)=>{calls.saved.push(checkpoint);return true;},
    park:async(_id:string,checkpoint:unknown)=>{calls.park.push(checkpoint);return true;}} as Pick<TaskStore,"saveStep"|"park">;
  const discovery={sealExecutorCycle:async(_id:string,cycleId:number,outcome?:Record<string,unknown>)=>{
    const cycle=cycles.get(cycleId);if(!cycle)return false;cycle.ready=true;cycle.outcome=outcome??null;return true;
  }} as unknown as WorkspaceDiscovery;
  const adapter:NonNullable<ExecutorLoopAdapters["codex"]>={kind:"codex",revision:"fixture.v1",supports:()=>true,
    start:async()=>{throw Error("unexpected restart");},
    ready:async(_context,continuation)=>{calls.ready.push(String(continuation.id));return true;},
    recover:async()=>{calls.recover++;return {kind:"answer",message:"读回原答复。"};},
    resume:async()=>{calls.resume++;return {kind:"answer",message:"整合原批次资料。"};}};
  const run=(change:Record<string,unknown>={})=>resumeExecutorLoop({id,body,checkpoint:{...checkpoint,...change}},new AbortController().signal,tasks,store,{codex:adapter},undefined,discovery);
  return {id,body,checkpoint,calls,operations,cycles,add,run,adapter,recoveryRecords,store};
}

test("an adapter answer cannot bypass pending awaited receipts or let independent completion release the run",async()=>{
  const f=cycleFixture();f.add(0,"independent");const dependent=f.add(0,"await-result","running");
  f.cycles.get(0)!.outcome={kind:"answer",message:"过早的答案。"};
  assert.ok(await f.run() instanceof TaskParked);
  assert.equal(f.calls.resume,0);
  dependent.status="complete";dependent.result={result:{batchId:dependent.operationId,query:f.body.query,complete:true,items:[]}};
  f.adapter.resume=async(_context,receipt)=>{f.calls.resume++;assert.equal(receipt.operationId,dependent.operationId);
    assert.equal(receipt.result?.batchId,dependent.operationId);return {kind:"answer",message:"已读取依赖回执的新决策。"};};
  const done=await f.run();assert.ok("result" in done);assert.equal((done.result as {message:string}).message,"已读取依赖回执的新决策。");
  assert.equal(f.calls.resume,1);
});

test("parallel operation receipts wait for each original native readiness descriptor before one continuation",async()=>{
  const f=cycleFixture();f.add();f.add();f.add();f.cycles.get(0)!.ready=false;
  f.adapter.ready=async(_context,continuation)=>{f.calls.ready.push(String(continuation.id));return continuation.id!=="call-1";};
  assert.ok(await f.run() instanceof TaskParked);assert.equal(f.calls.resume,0);assert.equal(f.calls.ready.length,3);
  f.adapter.ready=async()=>true;
  f.adapter.resume=async(_context,receipt)=>{f.calls.resume++;assert.equal(receipt.resumeId,f.id+":0");assert.equal(receipt.receipts?.length,3);
    assert.deepEqual(receipt.receipts?.map(item=>item.operationId),f.operations.map(op=>op.operationId));return {kind:"answer",message:"三批资料已整合。"};};
  const done=await f.run();assert.ok("result" in done);
  assert.equal((done.result as {workspaceDiscoveries:unknown[]}).workspaceDiscoveries.length,3);assert.equal(f.calls.resume,1);
});

test("a saved resume start recovers only the original result and preserves already admitted next-cycle work",async()=>{
  const f=cycleFixture();f.add();const next=f.add(1,"await-result","running");f.cycles.set(1,{ready:false,outcome:null});
  f.adapter.recover=async(_context,receipt)=>{f.calls.recover++;assert.equal(receipt.resumeId,f.id+":0");return {kind:"handed-off"};};
  assert.ok(await f.run({resumeStarted:true}) instanceof TaskParked);
  assert.equal(f.calls.resume,0);assert.equal(f.calls.recover,1);
  assert.deepEqual(f.calls.park.at(-1),{kind:executorLoopCheckpointKind,cycleId:1,operationId:next.operationId});
  assert.equal(f.cycles.get(1)?.ready,true);
});

test("unknown resumed output is retained without a second invocation and cancellation of a required operation terminates waiting",async()=>{
  const f=cycleFixture(),op=f.add();f.adapter.recover=async()=>{f.calls.recover++;return undefined;};
  const unknown=await f.run({resumeStarted:true});assert.ok("code" in unknown);assert.equal(unknown.code,"EXECUTOR_RESUME_UNCONFIRMED");
  assert.equal(f.calls.resume,0);assert.equal(f.calls.recover,1);
  op.status="cancelled";const cancelled=await f.run();assert.ok("code" in cancelled);assert.equal(cancelled.code,"EXECUTOR_DEPENDENCY_CANCELLED");
  assert.equal(f.calls.resume,0);
});

test("independent accepted work does not delay an available answer",async()=>{
  const f=cycleFixture();f.add(0,"independent","running");f.cycles.get(0)!.outcome={kind:"answer",message:"独立任务已受理。"};
  const done=await f.run();assert.ok("result" in done);assert.equal((done.result as {message:string}).message,"独立任务已受理。");assert.equal(f.calls.resume,0);
});


test("an interrupted native start has a frozen readiness deadline and cannot wait forever",async()=>{
  const f=cycleFixture();f.add();f.cycles.set(0,{ready:false,outcome:null,ready_deadline:"0"});
  f.adapter.ready=async()=>false;
  const unknown=await f.run();assert.ok("code" in unknown);assert.equal(unknown.code,"EXECUTOR_SESSION_UNCONFIRMED");
  assert.equal(f.calls.resume,0);assert.equal(f.calls.recover,0);
});


test("an answer recovered from the preceding cycle cannot replace the next receipt decision",async()=>{
  const f=cycleFixture();f.add();const next=f.add(1,"await-result","running");
  f.cycles.set(1,{ready:false,outcome:null});
  f.adapter.recover=async(_context,receipt)=>{f.calls.recover++;assert.equal(receipt.resumeId,f.id+":0");return {kind:"answer",message:"恢复的完整答复。"};};
  const resumed=await f.run({resumeStarted:true});assert.ok(resumed instanceof TaskParked);
  assert.equal(f.calls.resume,0);assert.equal(f.calls.recover,1);
  assert.deepEqual(f.calls.park.at(-1),{kind:executorLoopCheckpointKind,cycleId:1,operationId:next.operationId});
  assert.deepEqual(f.cycles.get(1),{ready:true,outcome:{kind:"answer",message:"恢复的完整答复。"}});
  assert.ok(await f.run({cycleId:1}) instanceof TaskParked);
  next.status="complete";next.result={result:{batchId:next.operationId,query:f.body.query,complete:true,items:[]}};
  const completed=await f.run({cycleId:1});assert.ok("result" in completed);
  assert.equal((completed.result as {message:string}).message,"整合原批次资料。");
  assert.equal((completed.result as {workspaceDiscoveries:unknown[]}).workspaceDiscoveries.length,2);
  assert.equal(f.calls.resume,1);assert.equal(f.calls.recover,1);
});


test("an unbound early checkpoint answer is not a receipt decision, while a bound post-receipt answer is reusable",async()=>{
  const f=cycleFixture();const op=f.add();
  const direct=await f.run({answer:"事先生成的正文。"});assert.ok("result" in direct);
  assert.equal((direct.result as {message:string}).message,"整合原批次资料。");assert.equal(f.calls.resume,1);
  const dispatch=f.calls.saved[0] as Record<string,unknown>;
  assert.equal(Object.hasOwn(dispatch,"answer"),false);assert.equal(Object.hasOwn(dispatch,"answerReceiptFingerprint"),false);
  const saved=f.calls.saved.at(-1) as Record<string,unknown>;assert.equal(saved.resumeId,f.id+":0");
  assert.equal(saved.receiptFingerprint,saved.answerReceiptFingerprint);
  const recovered=await f.run(saved);assert.ok("result" in recovered);assert.equal(f.calls.resume,1);assert.equal(f.calls.recover,0);
  const unbound=await f.run({resumeStarted:true,answer:"错误的未绑定正文。"});assert.ok("code" in unbound);
  assert.equal(unbound.code,"EXECUTOR_RESUME_UNCONFIRMED");assert.equal(f.calls.resume,1);
  op.result={result:{batchId:op.operationId,query:f.body.query,complete:true,items:[]}};
  const changed=await f.run(saved);assert.ok("code" in changed);assert.equal(changed.code,"EXECUTOR_RESUME_UNCONFIRMED");
  assert.equal(f.calls.resume,1);
});

test("receipt fingerprints cover all original receipts and ignore equivalent JSON key order",()=>{
  const receipt={operationId:randomUUID(),callId:"one",continuation:{z:1,a:2},status:"complete" as const,resumeId:randomUUID()+":0",
    receipts:[{operationId:randomUUID(),callId:"second",continuation:{b:2,a:1},status:"failed" as const}]};
  const reordered={receipts:receipt.receipts.map(item=>({status:item.status,continuation:{a:1,b:2},callId:item.callId,operationId:item.operationId})),
    resumeId:receipt.resumeId,status:receipt.status,continuation:{a:2,z:1},callId:receipt.callId,operationId:receipt.operationId};
  assert.equal(executorLoopReceiptFingerprint(receipt),executorLoopReceiptFingerprint(reordered));
  assert.notEqual(executorLoopReceiptFingerprint(receipt),executorLoopReceiptFingerprint({...receipt,receipts:[{...receipt.receipts[0],operationId:randomUUID()}]}));
});

test("temporarily unknown old output follows an accepted ready next cycle without replaying the old invocation",async()=>{
  const f=cycleFixture();f.add();const next=f.add(1,"await-result","running");f.cycles.set(1,{ready:true,outcome:null});
  f.adapter.recover=async()=>{f.calls.recover++;return undefined;};
  assert.ok(await f.run({resumeStarted:true}) instanceof TaskParked);
  assert.equal(f.calls.resume,0);assert.equal(f.calls.recover,1);
  assert.deepEqual(f.calls.park.at(-1),{kind:executorLoopCheckpointKind,cycleId:1,operationId:next.operationId});
  assert.equal(f.recoveryRecords.length,1);
  assert.deepEqual({...f.recoveryRecords[0] as object,receiptFingerprint:"verified"},{state:"unconfirmed",resumeId:f.id+":0",receiptFingerprint:"verified",nextCycleId:1});
  assert.ok(await f.run({cycleId:1}) instanceof TaskParked);assert.equal(f.calls.resume,0);
  next.status="complete";next.result={result:{batchId:next.operationId,query:f.body.query,complete:true,items:[]}};
  f.adapter.resume=async(_context,receipt)=>{f.calls.resume++;assert.equal(receipt.resumeId,f.id+":1");assert.equal(receipt.operationId,next.operationId);return {kind:"answer",message:"依据第二项原回执决定交付。"};};
  const answer=await f.run({cycleId:1});assert.ok("result" in answer);assert.equal((answer.result as {message:string}).message,"依据第二项原回执决定交付。");
  assert.equal(f.calls.resume,1);assert.equal(f.calls.recover,1);
});

test("an accepted next cycle with unknown preceding output retains its own readiness deadline",async()=>{
  const f=cycleFixture();f.add();f.add(1);f.cycles.set(1,{ready:false,outcome:null,ready_deadline:"0"});
  f.adapter.recover=async()=>{f.calls.recover++;return undefined;};f.adapter.ready=async()=>false;
  assert.ok(await f.run({resumeStarted:true}) instanceof TaskParked);
  const expired=await f.run({cycleId:1});assert.ok("code" in expired);assert.equal(expired.code,"EXECUTOR_SESSION_UNCONFIRMED");
  assert.equal(f.calls.resume,0);assert.equal(f.calls.recover,1);
});


test("unknown recovery cannot advance its checkpoint when saving the original unknown fact fails",async()=>{
  const f=cycleFixture();f.add();f.add(1);f.cycles.set(1,{ready:true,outcome:null});
  f.adapter.recover=async()=>{f.calls.recover++;return undefined;};
  f.store.recordExecutorCycleRecovery=async()=>false;
  assert.ok(await f.run({resumeStarted:true}) instanceof TaskParked);
  assert.equal(f.calls.park.length,0);assert.equal(f.calls.resume,0);assert.equal(f.calls.recover,1);
});


test("reconciling a saved decision re-reads every newly admitted dependency before delivery",async()=>{
  const f=cycleFixture();f.add();f.cycles.set(0,{ready:false,outcome:null,ready_deadline:String(Date.now()+120_000)});
  let added:RuntimeOperation|undefined,reconciliations=0;
  f.adapter.reconcile=async(_context,cycleId,_authorize,_signal,receipt)=>{
    assert.equal(cycleId,0);assert.equal(receipt,undefined);reconciliations++;added=f.add(0,"await-result","running");return {kind:"handed-off"};
  };
  assert.ok(await f.run() instanceof TaskParked);assert.equal(reconciliations,1);assert.equal(f.calls.resume,0);
  added!.status="complete";added!.result={result:{batchId:added!.operationId,query:f.body.query,complete:true,items:[]}};
  f.adapter.resume=async(_context,receipt)=>{f.calls.resume++;assert.equal(receipt.receipts?.length,2);return {kind:"answer",message:"两项原回执均已读取。"};};
  const done=await f.run();assert.ok("result" in done);assert.equal((done.result as {message:string}).message,"两项原回执均已读取。");assert.equal(f.calls.resume,1);
});

test("transient admission recovery keeps the original deadline and retries while a policy refusal ends explicitly",async()=>{
  const f=cycleFixture();const op=f.add(0,"await-result","running");const deadline=String(Date.now()+120_000);f.cycles.set(0,{ready:false,outcome:null,ready_deadline:deadline});
  f.adapter.reconcile=async()=>{throw Error("temporary SQL rollback");};
  assert.ok(await f.run() instanceof TaskParked);assert.equal(f.cycles.get(0)!.ready_deadline,deadline);assert.equal(f.calls.resume,0);
  assert.equal((f.calls.park.at(-1) as {admissionRecoveryError:string}).admissionRecoveryError,"EXECUTOR_ADMISSION_RECOVERY_RETRY");
  f.adapter.reconcile=async()=>{throw new ExecutorLoopAdmissionRejected("EXECUTOR_ADMISSION_REJECTED","第二项没有获准受理。");};
  const refused=await f.run();assert.ok("code" in refused);assert.equal(refused.code,"EXECUTOR_ADMISSION_REJECTED");assert.equal(op.status,"running");
});

test("a saved resume decision can reconcile its first missing admission with the complete original receipt set",async()=>{
  const f=cycleFixture();f.add();f.add();let restored=0;
  f.adapter.reconcile=async(_context,cycleId,_authorize,_signal,receipt)=>{
    restored++;assert.equal(cycleId,1);assert.equal(receipt?.resumeId,f.id+":0");assert.equal(receipt?.receipts?.length,2);
    f.add(1,"await-result","running");f.cycles.set(1,{ready:false,outcome:null});return {kind:"handed-off"};
  };
  assert.ok(await f.run({resumeStarted:true}) instanceof TaskParked);assert.equal(restored,1);assert.equal(f.calls.resume,0);assert.equal(f.calls.recover,0);
  assert.equal((f.calls.park.at(-1) as {cycleId:number}).cycleId,1);
});

test("legacy operation checkpoints preserve the complete post-receipt question on first delivery and replay",async()=>{
 const f=cycleFixture(),operation=f.add(),saved:Record<string,unknown>[]=[];
 const decision={kind:"clarify" as const,message:"需要哪一时段？",prompt:{kind:"chat" as const,question:"需要哪一时段？"},responseSchema:{type:"object",required:["text"]}};
 const checkpoint={kind:executorLoopCheckpointKind,operationId:operation.operationId};
 const handoff:ExecutorLoopHandoff={kind:"workspace-discovery",operationId:operation.operationId,executorLoop:operation.input.executorLoop as ExecutorLoopHandoff["executorLoop"]};
 f.adapter.resume=async(_context,receipt)=>{f.calls.resume++;assert.equal(receipt.operationId,operation.operationId);return decision;};
 const tasks={saveStep:async(_id:string,value:Record<string,unknown>)=>{saved.push(value);return true;}};
 const first=await resumeExecutorLoop({id:f.id,body:f.body,checkpoint},new AbortController().signal,tasks,f.store,{codex:f.adapter},handoff);
 assert.ok("result" in first);
 assert.equal((first.result as any).clarificationPrompt.question,decision.prompt.question);
 assert.deepEqual(saved.at(-1)?.decision,decision);
 const replay=await resumeExecutorLoop({id:f.id,body:f.body,checkpoint:saved.at(-1)!},new AbortController().signal,tasks,f.store,{codex:f.adapter},handoff);
 assert.ok("result" in replay);
 assert.deepEqual(replay,first);assert.equal(f.calls.resume,1);
 assert.deepEqual((replay.result as any).workspaceDiscovery.items,(operation.result?.result as WorkspaceDiscoveryResult).items);
});
