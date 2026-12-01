import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import {Pool} from "pg";
import {emptyFilters} from "../src/domain/spatial";
import type {WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {prepareExecutorLoop,resumeExecutorLoop,workspaceDiscoveryExecutorProjection} from "./executor-loop";
import {executorDiscoveryTool,executorLoopReceiptFingerprint,type ExecutorLoopAdapter,type ExecutorLoopTool} from "./executor-loop-contract";
import {modelExecutionContext} from "./model-execution-context";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeTaskLease} from "./runtime-task-lease";
import {workspaceDiscoveryStepKind} from "./runtime-step";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {TaskParked,TaskConflict} from "./task-store";
import {workspaceDiscoveryOperations} from "./workspace-discovery-operations";
import {workspaceResearchStateStore} from "./workspace-research-state";

const fixture=process.env.ONEEARTH_EXECUTOR_MULTI_TEST_DATABASE_URL;
test("one run preserves mixed serial/parallel receipts, original authority and scoped cancellation across workers",{skip:!fixture,timeout:30_000},async t=>{
  assert.ok(fixture);assert.equal(new URL(fixture).host,"127.0.0.1:56578");assert.match(new URL(fixture).pathname,/^\/oneearth_executor_multi_test_[a-f0-9]+$/u);
  const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
  const api=await postgresTaskStore("runtime"),worker=await postgresTaskStore("runtime"),audit=new Pool({connectionString:fixture});
  const state=await workspaceResearchStateStore(new Pool({connectionString:fixture}),async()=>null as never);
  const projection=workspaceDiscoveryExecutorProjection(api.chat);
  const discovery=workspaceDiscoveryOperations(api.operations,undefined,api.runtimeStatus,api.chat);
  t.after(async()=>{await Promise.all([api.close(),worker.close(),audit.end(),state.close()]);
    if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;});
  const done=(runId:string)=>(api.chat.agUiEvents(runId)).then(events=>events.map(item=>item.event).filter(event=>event.type==="RUN_FINISHED"||event.type==="RUN_ERROR"));
  let executorCalls=0;
  async function begin(adapter:ExecutorLoopAdapter){
    const runId=randomUUID(),conversationId=randomUUID(),turnId=randomUUID(),key=randomBytes(32).toString("hex");
    const body:RuntimeTurnInput={conversationId,turnId,query:"冰川公开资料",history:[],config:{executor:"codex",model:"fixture",provider:"native"},
      context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"fixture"}}};
    await api.chat.admit(runId,body,4,{threadId:conversationId,turnId,fingerprint:"fixture-"+runId});
    const prep=await prepareExecutorLoop(runId,body,key,adapter,api,discovery,state);assert.ok("kind" in prep&&prep.kind==="foreground");
    if(!("kind" in prep)||prep.kind!=="foreground")throw Error("missing foreground");
    await modelExecutionContext.run({role:"foreground",taskId:runId,tasks:api},()=>prep.run(runId,new AbortController().signal,()=>{}));
    return {runId,conversationId,turnId,key,body,adapter};
  }
  const call=(ordinal:number,independent=false):ExecutorLoopTool=>({name:executorDiscoveryTool.name,callId:"tool-"+ordinal,query:"公开冰川资料 "+ordinal,
    continuation:{session:"fixed",ordinal},...(independent?{completion:"independent",cancelScope:"independent"}: {})});
  async function claimOperation(operationId:string){
    for(let attempts=0;attempts<20;attempts++){
      const task=await worker.claim();assert.ok(task?.lease,"expected operation or parked run");
      if(task.id===operationId)return task;
      assert.notEqual(task.body.type,"workspace-operation","complete operations in admission order unless selected explicitly");
      await runtimeTaskLease.run(task.lease,()=>worker.park!(task.id,task.checkpoint!,Date.now()+60_000));
    }
    throw Error("operation not claimable");
  }
  async function receive(operationId:string){
    // Choose this known test operation without changing its request, lease fence,
    // checkpoint or receipt identities. Both worker stores exercise real claims.
    await audit.query("UPDATE runtime_tasks SET updated=0 WHERE id=$1",[operationId]);
    const task=await claimOperation(operationId),op=await worker.operations.read(operationId);assert.ok(op?.currentStepId);
    let replay:Parameters<typeof worker.operations.receipt>[0]|undefined;
    await runtimeTaskLease.run(task.lease!,()=>worker.operations.transaction(async db=>{
      const ticket=await worker.operations.prepareDispatchInTransaction(db,operationId,op.currentStepId!);assert.ok(ticket);
      const fact={operationId,stepId:op.currentStepId!,requestId:ticket.requestId,receiptId:ticket.requestId,kind:"service" as const,payload:{batchId:operationId}};
      assert.equal((await worker.operations.receiptInTransaction(db,fact,{requireLease:true})).status,"accepted");
      const result:WorkspaceDiscoveryResult={batchId:operationId,query:String(op.input.query),complete:true,items:[
        {id:"haina:"+op.input.executorCallId,kind:"dataset",title:"资料 "+op.input.executorCallId,source:"固定目录",url:"https://example.test/"+op.input.executorCallId}]};
      assert.equal(await worker.operations.completeInTransaction(db,operationId,{result},tx=>projection(tx,op.activeRunId!,"complete",result,operationId)),true);
      replay=fact;
    }));
    assert.ok(replay);
    assert.equal((await api.operations.receipt(replay)).status,"duplicate");
    assert.equal((await api.operations.receipt({...replay,payload:{batchId:randomUUID()}})).status,"conflict");
  }
  async function resume(original:Awaited<ReturnType<typeof begin>>,save=true){
    await audit.query("UPDATE runtime_steps SET wake_at=0 WHERE id=$1",[original.runId]);
    await audit.query("UPDATE runtime_tasks SET updated=0 WHERE id=$1",[original.runId]);
    const task=await api.claim();assert.equal(task?.id,original.runId);assert.ok(task.lease);
    return runtimeTaskLease.run(task.lease,()=>modelExecutionContext.run({role:"background",taskId:task.id,tasks:api},async()=>{
      const reply=await resumeExecutorLoop({id:task.id,body:original.body,checkpoint:task.checkpoint!},new AbortController().signal,api,api.operations,
        {codex:original.adapter},await api.chat.handoff(task.id),discovery);
      if(save&&!(reply instanceof TaskParked))await api.finish(task.id,"error" in reply?"failed":"complete",reply);
      return reply;
    }));
  }
  await t.test("six operations mix independent and required results over three native cycles",async()=>{
    const adapter:ExecutorLoopAdapter={kind:"codex",revision:"fixture.v1",supports:()=>true,
      start:async(_ctx,authorize)=>{await Promise.all([authorize(call(0)),authorize(call(1,true))]);return {kind:"handed-off"};},
      resume:async(_ctx,receipt,_signal,authorize)=>{
        executorCalls++;assert.ok(authorize);assert.match(receipt.resumeId!,/:\d+$/u);
        if(executorCalls===1){assert.equal(receipt.receipts?.length,1);assert.equal(receipt.callId,"tool-0");
          await Promise.all([authorize(call(2)),authorize(call(3)),authorize(call(4,true))]);return {kind:"handed-off"};}
        if(executorCalls===2){assert.equal(receipt.receipts?.length,2);await authorize(call(5));return {kind:"handed-off"};}
        return {kind:"answer",message:"六项操作资料已整合。"};
      }};
    const original=await begin(adapter);
    const ops=async()=>Object.fromEntries((await api.operations.listForRun(original.runId)).map(op=>[String(op.input.executorCallId),op]));
    let all=await ops();await receive(all["tool-1"].operationId);
    assert.ok(await resume(original) instanceof TaskParked);assert.equal(executorCalls,0);
    await receive(all["tool-0"].operationId);assert.ok(await resume(original) instanceof TaskParked);assert.equal(executorCalls,1);
    all=await ops();await receive(all["tool-4"].operationId);await receive(all["tool-3"].operationId);
    assert.ok(await resume(original) instanceof TaskParked);assert.equal(executorCalls,1);
    await receive(all["tool-2"].operationId);assert.ok(await resume(original) instanceof TaskParked);assert.equal(executorCalls,2);
    all=await ops();await receive(all["tool-5"].operationId);const reply=await resume(original);
    assert.ok("result" in reply);assert.equal((reply.result as {workspaceDiscoveries:unknown[]}).workspaceDiscoveries.length,6);
    assert.equal((await done(original.runId)).length,1);assert.equal(await api.operations.readForRun(original.runId),undefined);
    assert.equal(await discovery.authorizeArchive((await api.chat.workspaceDiscoveryArchive(original.runId))!,original.conversationId,original.key),true);
    assert.equal(await discovery.authorizeArchive((await api.chat.workspaceDiscoveryArchive(original.runId))!,original.conversationId,randomBytes(32).toString("hex")),false);
    const owners=await audit.query("SELECT DISTINCT owner_id FROM runtime_model_budget_owners WHERE execution_task_id=ANY($1::uuid[])",[[original.runId,...Object.values(all).map(op=>op.operationId)]]);
    assert.deepEqual(owners.rows.map(row=>row.owner_id),[original.runId]);
  });
  await t.test("run cancellation closes required operations while an admitted independent operation can finish",async()=>{
    const adapter:ExecutorLoopAdapter={kind:"codex",revision:"fixture.v1",supports:()=>true,
      start:async(_ctx,authorize)=>{await authorize(call(0));await authorize(call(1,true));await authorize(call(2));return {kind:"handed-off"};},
      resume:async()=>{throw Error("cancelled run must not resume");}};
    const original=await begin(adapter),ops=await api.operations.listForRun(original.runId);
    assert.equal(await discovery.cancelForRun(original.runId,randomBytes(32).toString("hex")),"missing");
    assert.equal(await api.finish(original.runId,"cancelled",{error:"已取消",code:"cancelled"}),true);
    assert.equal(await api.finish(original.runId,"cancelled",{error:"重复取消",code:"cancelled"}),false);
    for(const op of ops)assert.equal((await api.operations.read(op.operationId))?.status,op.input.executorCancelScope==="independent"?"running":"cancelled");
    const independent=ops.find(op=>op.input.executorCancelScope==="independent")!;await receive(independent.operationId);
    assert.equal((await api.operations.read(independent.operationId))?.status,"complete");
    assert.equal((await done(original.runId)).length,1);assert.equal((await api.get(original.runId))?.status,"cancelled");
  });
  await t.test("whole-run and single-operation cancellation expose the same validated partial material and retain late original receipts",async()=>{
    const partialCounts:number[]=[];
    for(const cancelRun of [false,true]){
      const adapter:ExecutorLoopAdapter={kind:"codex",revision:"fixture.v1",supports:()=>true,
        start:async(_context,authorize)=>{await authorize(call(0));return {kind:"handed-off"};},
        resume:async()=>{throw Error("cancelled dependency must not execute a model");}};
      const original=await begin(adapter),[operation]=await api.operations.listForRun(original.runId);
      await audit.query("UPDATE runtime_tasks SET updated=0 WHERE id=$1",[operation.operationId]);
      const job=await claimOperation(operation.operationId);assert.ok(job.lease);
      const partial:WorkspaceDiscoveryResult={batchId:operation.operationId,query:String(operation.input.query),complete:false,
        limitation:"服务仍在读取。",items:[{id:"haina:already-read",kind:"dataset",title:"取消前已保存的原资料",source:"固定目录",url:"https://example.test/already-read"}]};
      const ticket=await runtimeTaskLease.run(job.lease,async()=>{
        const ticket=await worker.operations.prepareDispatch(operation.operationId,operation.currentStepId!);assert.ok(ticket);
        assert.equal(await worker.saveStep!(operation.operationId,{...job.checkpoint,kind:workspaceDiscoveryStepKind,
          phase:"discover",validatedResult:partial}),true);return ticket;
      });
      if(cancelRun){
        assert.equal(await discovery.cancelForRun(original.runId,original.key),undefined);
        assert.equal(await api.finish(original.runId,"cancelled",{error:"已取消",code:"cancelled"}),true);
        assert.equal(await api.finish(original.runId,"cancelled",{error:"重复取消",code:"cancelled"}),false);
      }else{
        assert.equal(await discovery.cancel(original.conversationId,operation.operationId,original.key),true);
        assert.equal(await discovery.cancel(original.conversationId,operation.operationId,original.key),false);
      }
      const stored=await api.operations.read(operation.operationId),visible=await discovery.read(original.conversationId,operation.operationId,original.key);
      assert.equal(stored?.status,"cancelled");assert.deepEqual(stored.checkpoint?.validatedResult,partial);
      assert.deepEqual(visible?.result?.items,partial.items);assert.equal(visible.result.complete,false);assert.match(visible.result.limitation!,/取消/u);
      partialCounts.push(visible.result.items.length);
      const late={operationId:operation.operationId,stepId:operation.currentStepId!,requestId:ticket.requestId,receiptId:ticket.requestId,
        kind:"service" as const,payload:{batchId:operation.operationId}};
      assert.equal((await api.operations.receipt(late)).status,"late");
      assert.equal((await api.operations.receipt(late)).status,"duplicate");
      assert.equal((await api.operations.readStep(operation.operationId,operation.currentStepId!))?.receipt?.late,true);
      assert.deepEqual((await discovery.read(original.conversationId,operation.operationId,original.key))?.result,visible.result);
      if(!cancelRun)assert.equal(await api.finish(original.runId,"cancelled",{error:"控制组结束",code:"cancelled"}),true);
      assert.equal((await done(original.runId)).length,1);
    }
    assert.deepEqual(partialCounts,[1,1]);
  });

  await t.test("unknown old resume history is durable before following accepted next work, idempotent and fenced",async()=>{
    let nativeCalls=0;
    const adapter:ExecutorLoopAdapter={kind:"codex",revision:"fixture.v1",supports:()=>true,ready:async()=>true,
      start:async(_context,authorize)=>{await authorize(call(0));return {kind:"handed-off"};},
      resume:async(context,receipt,_signal,authorize)=>{
        nativeCalls++;
        if(nativeCalls===1){
          assert.ok(authorize);await authorize(call(1));
          const recovery={state:"unconfirmed" as const,resumeId:receipt.resumeId!,receiptFingerprint:executorLoopReceiptFingerprint(receipt),nextCycleId:1};
          assert.equal(await api.operations.recordExecutorCycleRecovery(context.runId,0,recovery),true);
          assert.equal(await api.operations.recordExecutorCycleRecovery(context.runId,0,{...recovery}),true);
          await assert.rejects(api.operations.recordExecutorCycleRecovery(context.runId,0,{...recovery,receiptFingerprint:"f".repeat(64)}),TaskConflict);
          const lease=runtimeTaskLease.getStore()!;
          assert.equal(await runtimeTaskLease.run({...lease,fence:lease.fence+1},()=>api.operations.recordExecutorCycleRecovery(context.runId,0,recovery)),false);
          throw Error("process result unavailable after accepted next work");
        }
        assert.equal(receipt.resumeId,context.runId+":1");return {kind:"answer",message:"根据下一阶段原回执继续完成。"};
      }};
    const original=await begin(adapter),[first]=await api.operations.listForRun(original.runId);
    await receive(first.operationId);assert.ok(await resume(original) instanceof TaskParked);
    const cycle=await api.operations.executorCycle(original.runId,0);assert.ok(cycle?.resume_recovery);
    assert.equal(cycle.resume_recovery.state,"unconfirmed");assert.equal(cycle.resume_recovery.resumeId,original.runId+":0");
    assert.equal(cycle.resume_recovery.nextCycleId,1);assert.match(String(cycle.resume_recovery.receiptFingerprint),/^[a-f0-9]{64}$/u);
    assert.equal(cycle.outcome,null);
    const next=(await api.operations.listForRun(original.runId)).find(op=>op.input.executorCycle===1)!;assert.ok(next);
    await receive(next.operationId);const reply=await resume(original);assert.ok("result" in reply);
    assert.equal(nativeCalls,2);assert.equal((await done(original.runId)).length,1);
    assert.deepEqual((await api.operations.executorCycle(original.runId,0))?.resume_recovery,cycle.resume_recovery);
  });

});
