import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {setTimeout as pause} from "node:timers/promises";
import test from "node:test";
import {waitForReleasedChatOwner} from "./fixtures/released-chat-owner";
import {Pool} from "pg";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import type {DiscoveryResponse} from "../src/domain/types";
import {normalizeResearchCoverage} from "../src/domain/workspace-research-state";
import {modelExecutionContext} from "./model-execution-context";
import {postgresTaskStore} from "./postgres-task-store";
import type {RuntimeActionAdapter} from "./runtime-action-adapter-contract";
import {lockVerifiedActionInTransaction} from "./runtime-action-admission";
import {runtimeActionLoop} from "./runtime-action-loop";
import {createRuntimeActionRegistry} from "./runtime-action-registry";
import {runtimeTaskLease} from "./runtime-task-lease";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {TaskParked} from "./task-store";
import {runWorkspaceResearchOperation,workspaceRangeActionDomain,type WorkspaceRangeTarget} from "./workspace-research-operation";
import {workspaceResearchStateStore} from "./workspace-research-state";
import type {spatialCoverageClient} from "./spatial-coverage-client";

const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;

test("frozen coverage recovery handles outage, expiry, cancellation and unknown model results on the original run",{skip:!fixture,timeout:15000},async t=>{
  assert.ok(fixture);
  assertPgTestDsn(fixture);
  const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
  process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
  const api=await postgresTaskStore("runtime"),worker=await postgresTaskStore("runtime");
  const db=new Pool({connectionString:fixture}),research=await workspaceResearchStateStore(new Pool({connectionString:fixture}));
  t.after(async()=>{
    api.chat.release();
    await Promise.all([api.close(),worker.close(),db.end(),research.close()]);
    if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;
    else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;
  });

  const point:[number,number]=[105,25],grid=gridSpec("h3",2),selection={id:cellAt(point,grid),point,grid};
  const summary=normalizeResearchCoverage({selection,filters:emptyFilters(),caseId:null,layer:"all",metric:"products",candidateCount:null,candidateIdentity:null});
  const coverageScope={id:randomUUID(),revision:"e".repeat(64),summary};
  const target:WorkspaceRangeTarget={capability:"adopt_research_range",range:{scope:{kind:"grid",place:"隔离测试范围",selection,coverageScope}},
    expectedRevision:0,targetActionId:null,explicitlyAuthorized:true};
  const phaseCalls=new Map<string,number[]>();
  const coverageAttempts:string[]=[];
  let unavailableOnce=false;
  let coverageState:"unavailable"|"expired"|"ready"="expired";
  let interruptedOnce=false;

  const adapter:RuntimeActionAdapter={
    capabilities:{identity:{id:"range-expiry-fixture",revision:"test.v1"},executor:"codex",transport:"flash-structured",
      actions:["find_materials","adopt_research_range"],inputs:["query"],tools:"structured-decision",
      continuation:"full-current-receipts",recovery:"application-checkpoint-only",stop:"abort-http",usage:"provider-response",
      maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},
    accepts:()=>true, available:()=>({available:true}),
    async decide(input){
      const id=input.binding.originRunId;
      phaseCalls.set(id,[...(phaseCalls.get(id)??[]),input.phase]);
      if(input.context.body?.query==="供应商结果未知")throw Error("controlled transport disconnect");
      const discover=input.phase===0&&input.context.body?.query==="先查资料，再采用范围";
      if(input.phase===1)assert.equal(input.receipts.length,1);
      if(input.phase===1&&input.context.body?.query==="采用当前选格"){
        assert.equal(input.receipts[0].status,"complete");
        return {decision:{kind:"answer",message:"已采用原范围。"}};
      }
      const action=discover?{capability:"find_materials" as const,query:"固定的原公开资料"}:
        {capability:"adopt_research_range" as const,targetRef:"range:fixture"};
      return {decision:{kind:"operations",operations:[{action,completion:"await-result",cancelScope:"run"}]}};
    },
  };
  const coverage:ReturnType<typeof spatialCoverageClient>=async ({cell,scope})=>{
    assert.deepEqual(scope,coverageScope);
    const state=unavailableOnce?"unavailable":coverageState;
    unavailableOnce=false;
    coverageAttempts.push(state);
    const identity={cellId:cell!.id,gridKey:cell!.grid.key,revision:coverageScope.revision};
    return state==="ready"?{...identity,scopeId:coverageScope.id,status:"ready",watermark:coverageWatermarkFixture(coverageScope.revision),summary,count:0,members:[],sourceIds:[]}:{...identity,status:"unknown",reason:state};
  };
  const rangeDomain=workspaceRangeActionDomain(api.operations,coverage);
  const domain={...rangeDomain,preflight:async(...args:Parameters<NonNullable<typeof rangeDomain.preflight>>)=>{
    if(interruptedOnce){interruptedOnce=false;throw Error("controlled interruption after saving the original decision");}
    await rangeDomain.preflight?.(...args);
  }};
  const loop=await runtimeActionLoop(api,[domain],async()=>({rangeTargets:{"range:fixture":target}}),undefined,undefined,createRuntimeActionRegistry([adapter]));
  await api.chat.acquire();

  async function start(query:string){
    const id=randomUUID(),body:RuntimeTurnInput={query,conversationId:randomUUID(),turnId:randomUUID(),history:[],
      config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},
      context:{filters:emptyFilters(),selection:null,caseId:null,citation:null,gridSystem:"h3",layer:"all",
        camera:{center:[0,0],zoom:1,reason:"fixture"}}};
    const prepared=await loop.prepare(id,body,randomBytes(32).toString("hex"),research);
    assert.ok("kind" in prepared&&prepared.kind==="foreground");
    await api.chat.admit(id,body,20,{threadId:body.conversationId,turnId:body.turnId,fingerprint:id},undefined,undefined,prepared.executorAuthority);
    return {id,conversationId:body.conversationId,run:()=>modelExecutionContext.run({role:"foreground",taskId:id,tasks:api},
      ()=>prepared.run(id,new AbortController().signal,()=>{}))};
  }
  async function claim(id:string){
    for(let retry=0;retry<60;retry++){
      const task=await worker.claim();
      if(task){
        assert.equal(task.id,id);
        assert.ok(task.lease);
        return {...task,lease:task.lease};
      }
      await pause(30);
    }
    throw Error("Expected a claim for the original task");
  }
  async function endings(id:string){
    return (await api.chat.agUiEvents(id)).map(row=>row.event.type).filter(type=>type==="RUN_FINISHED"||type==="RUN_ERROR");
  }

  const origin=await start("先查资料，再采用范围");
  assert.equal((await origin.run()).kind,"handed-off");
  const [original]=await api.operations.listForRun(origin.id);
  const discovery=await claim(original.operationId),stepId=original.currentStepId;
  assert.ok(stepId);
  await runtimeTaskLease.run(discovery.lease,()=>worker.operations.transaction(async tx=>{
    const ticket=await worker.operations.prepareDispatchInTransaction(tx,original.operationId,stepId);
    assert.ok(ticket);
    const receipt=await worker.operations.receiptInTransaction(tx,{operationId:original.operationId,stepId,
      kind:"service",requestId:ticket.requestId,receiptId:ticket.requestId,payload:{batchId:original.operationId}},{requireLease:true});
    assert.equal(receipt.status,"accepted");
    assert.equal(await worker.operations.finishInTransaction(tx,original.operationId,"complete",
      {result:{batchId:original.operationId,query:original.input.query,complete:true,
        items:[{kind:"dataset",id:"fixture-source",title:"原公开资料",source:"固定目录"}]}}),true);
  }));

  async function advance(id:string){
    const task=await claim(id);
    try{
      return await runtimeTaskLease.run(task.lease,()=>modelExecutionContext.run({role:"background",taskId:task.id,tasks:worker},async()=>{
        const outcome=await loop.run(task.id,task.body,Number(task.checkpoint?.phase),new AbortController().signal);
        if(!(outcome instanceof TaskParked))assert.equal(await worker.finish(task.id,outcome.error?"failed":"complete",outcome),true);
        return outcome;
      }));
    }finally{await worker.releaseLease?.(task.lease);}
  }

  unavailableOnce=true;
  assert.ok(await advance(origin.id) instanceof TaskParked);
  assert.deepEqual(await endings(origin.id),[]);
  const outcome=await advance(origin.id);
  assert.ok(!(outcome instanceof TaskParked));
  assert.equal(outcome.code,"WORKSPACE_COVERAGE_STALE");
  assert.equal((outcome.result as DiscoveryResponse).workspaceDiscoveries?.[0].items[0].id,"fixture-source");
  assert.equal((await api.operations.listForRun(origin.id)).length,1);
  assert.deepEqual(await endings(origin.id),["RUN_ERROR"]);
  assert.deepEqual(phaseCalls.get(origin.id),[0,1]);
  assert.equal(await api.finish(origin.id,"cancelled",{error:"late stop",code:"cancelled"}),false);

  const interrupted=await start("直接采用范围");
  // Simulate a lost dispatcher before it can publish the first preflight failure.
  interruptedOnce=true;
  await assert.rejects(interrupted.run(),/controlled interruption/u);
  const {rows:[saved]}=await db.query("SELECT decision,error FROM runtime_action_calls WHERE session_id=$1 AND phase=0",[interrupted.id]);
  assert.equal(saved.decision.kind,"operations");
  assert.equal(saved.error,null);
  assert.equal((await api.chat.get(interrupted.id))?.status,"running");
  assert.deepEqual(await endings(interrupted.id),[]);

  api.chat.release();
  await waitForReleasedChatOwner(db);
  await api.chat.acquire((id,body)=>loop.recoverPlanning(id,body));
  const terminal=await api.terminal(interrupted.id);
  assert.equal(terminal?.code,"WORKSPACE_COVERAGE_STALE");
  assert.deepEqual(await endings(interrupted.id),["RUN_ERROR"]);
  assert.deepEqual(await api.operations.listForRun(interrupted.id),[]);
  assert.equal(await worker.claim(),undefined);
  assert.deepEqual(phaseCalls.get(interrupted.id),[0]);
  assert.deepEqual(coverageAttempts,["unavailable","expired","expired"]);

  api.chat.release();
  await waitForReleasedChatOwner(db);
  await api.chat.acquire((id,body)=>loop.recoverPlanning(id,body));
  assert.deepEqual(await api.terminal(interrupted.id),terminal);
  assert.deepEqual(await endings(interrupted.id),["RUN_ERROR"]);

  const recovered=await start("采用当前选格");
  interruptedOnce=true;
  await assert.rejects(recovered.run(),/controlled interruption/u);
  assert.equal(await worker.claim(),undefined);
  coverageState="unavailable";
  api.chat.release();
  await waitForReleasedChatOwner(db);
  await api.chat.acquire((id,body)=>loop.recoverPlanning(id,body));
  const readCall=async(id:string)=>(await db.query("SELECT decision,error,ready,admission_recovery_deadline FROM runtime_action_calls WHERE session_id=$1 AND phase=0",[id])).rows[0];
  const pending=await readCall(recovered.id);
  assert.ok(Number(pending.admission_recovery_deadline)>Date.now());
  assert.equal((await db.query("SELECT status FROM runtime_chat_messages WHERE id=$1",[recovered.id])).rows[0].status,"handed_off");
  assert.ok(await advance(recovered.id) instanceof TaskParked);
  assert.deepEqual(await readCall(recovered.id),pending);
  assert.deepEqual(await endings(recovered.id),[]);
  assert.deepEqual(phaseCalls.get(recovered.id),[0]);
  assert.deepEqual(coverageAttempts.slice(-2),["unavailable","unavailable"]);

  coverageState="ready";
  assert.ok(await advance(recovered.id) instanceof TaskParked);
  const [range]=await worker.operations.listForRun(recovered.id);
  assert.equal(range.kind,"workspace-research-range");
  const rangeTask=await claim(range.operationId);
  await runtimeTaskLease.run(rangeTask.lease,()=>runWorkspaceResearchOperation(worker.operations,range,new AbortController().signal,lockVerifiedActionInTransaction,coverage));
  await worker.releaseLease?.(rangeTask.lease);
  const savedRange=await worker.operations.read(range.operationId);
  assert.equal(savedRange?.status,"complete",JSON.stringify(savedRange?.result));
  const finished=await advance(recovered.id);
  assert.ok(!(finished instanceof TaskParked));
  assert.equal((finished.result as DiscoveryResponse).message,"已采用原范围。");
  assert.equal((await research.read(recovered.conversationId)).revision,1);
  assert.deepEqual((await worker.operations.listForRun(recovered.id)).map(op=>op.operationId),[range.operationId]);
  assert.deepEqual(await endings(recovered.id),["RUN_FINISHED"]);
  assert.deepEqual(phaseCalls.get(recovered.id),[0,1]);

  coverageState="unavailable";
  const cancelled=await start("采用当前选格");
  assert.equal((await cancelled.run()).kind,"handed-off");
  assert.equal(await api.finish(cancelled.id,"cancelled",{error:"用户取消",code:"cancelled"}),true);
  assert.equal(await worker.claim(),undefined);
  assert.equal(phaseCalls.get(cancelled.id)?.length,1);
  assert.deepEqual(await api.operations.listForRun(cancelled.id),[]);
  assert.equal((await endings(cancelled.id)).length,1);

  const timedOut=await start("采用当前选格");
  assert.equal((await timedOut.run()).kind,"handed-off");
  // Move the saved deadline into the past instead of waiting two minutes.
  await db.query("UPDATE runtime_action_calls SET admission_recovery_deadline=$2 WHERE session_id=$1 AND phase=0",[timedOut.id,Date.now()-1]);
  const attemptsAtDeadline=coverageAttempts.length;
  const timedOutOutcome=await advance(timedOut.id);
  assert.ok(!(timedOutOutcome instanceof TaskParked));
  assert.equal(timedOutOutcome.code,"EXECUTOR_ADMISSION_RECOVERY_UNCONFIRMED");
  assert.equal((await readCall(timedOut.id)).error.code,timedOutOutcome.code);
  assert.equal(coverageAttempts.length,attemptsAtDeadline);
  assert.deepEqual(phaseCalls.get(timedOut.id),[0]);
  assert.deepEqual(await api.operations.listForRun(timedOut.id),[]);
  assert.deepEqual(await endings(timedOut.id),["RUN_ERROR"]);

  const unknown=await start("供应商结果未知");
  assert.equal((await unknown.run()).kind,"handed-off");
  const initial=await api.step!(unknown.id);
  assert.equal(initial?.phase,0);
  assert.equal(typeof initial?.executorWaitStarted,"number");
  const legacy=await start("供应商结果未知");
  // The old API could exit after the durable call but before any worker handoff.
  const interruptedHandoff=t.mock.method(api.chat,"promote",async()=>false);
  try{await legacy.run();}finally{interruptedHandoff.mock.restore();}
  const orphan=await start("已受理但没有阶段账本");
  api.chat.release();
  await waitForReleasedChatOwner(db);
  await api.chat.acquire((id,body)=>loop.recoverPlanning(id,body));
  assert.equal((await api.step!(unknown.id))?.executorWaitStarted,initial?.executorWaitStarted);
  assert.equal(typeof (await api.step!(legacy.id))?.executorWaitStarted,"number");
  assert.equal((await api.terminal(orphan.id))?.code,"PRODUCT_EXECUTOR_OUTCOME_UNKNOWN");
  assert.equal(phaseCalls.get(orphan.id),undefined);
  assert.equal(await readCall(orphan.id),undefined);
  assert.deepEqual(await endings(orphan.id),["RUN_ERROR"]);
  for(const run of [unknown,legacy]){
    assert.deepEqual(await readCall(run.id),{decision:null,error:null,ready:false,admission_recovery_deadline:null});
    // Expire both original phase-zero checkpoints without waiting two real minutes.
    await db.query("UPDATE runtime_steps SET checkpoint=jsonb_set(checkpoint,'{executorWaitStarted}',$2::jsonb),wake_at=0 WHERE id=$1",
      [run.id,JSON.stringify(Date.now()-120001)]);
    const outcome=await advance(run.id);
    assert.ok(!(outcome instanceof TaskParked));
    assert.equal(outcome.code,"PRODUCT_EXECUTOR_OUTCOME_UNKNOWN");
    assert.deepEqual(outcome.modelDelivery,{state:"unconfirmed"});
    assert.deepEqual(phaseCalls.get(run.id),[0]);
    assert.deepEqual(await endings(run.id),["RUN_ERROR"]);
    assert.equal((await db.query("SELECT 1 FROM runtime_events WHERE id=$1 AND payload ? 'executorRecovery'",[run.id])).rowCount,1);
  }
});
