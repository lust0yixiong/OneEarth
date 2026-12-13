import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import assert from "node:assert/strict";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import type {PoolClient} from "pg";
import {Pool} from "pg";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import type {WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {projectWorkspaceDiscoveryRun,workspaceDiscoveryReply} from "./ag-ui-persistence";
import {executorLoopCheckpointKind} from "./executor-loop-contract";
import {modelExecutionContext} from "./model-execution-context";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeTaskLease} from "./runtime-task-lease";
import {TaskConflict} from "./task-store";
import {workspaceDiscoveryOperations,WorkspaceDiscoveryConflict} from "./workspace-discovery-operations";
import {workspaceResearchStateStore,WorkspaceResearchConflict} from "./workspace-research-state";

const fixture=process.env.ONEEARTH_EXECUTOR_LOOP_ADMISSION_TEST_DATABASE_URL;
test("executor tools share workspace admission and queue the original run from its committed discovery result",
  {skip:!fixture,timeout:25_000},async t=>{
    assert.ok(fixture);
    assertPgTestDsn(fixture);
    const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
    process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
    const tasks=await postgresTaskStore("runtime");
    const project=async(db:PoolClient,id:string,status:"complete"|"failed"|"cancelled",result?:WorkspaceDiscoveryResult)=>
      (await tasks.chat.queueExecutorLoopResumeInTransaction(db,id,status,result))??projectWorkspaceDiscoveryRun(db,id,status,result);
    const discovery=workspaceDiscoveryOperations(tasks.operations,project,tasks.runtimeStatus,tasks.chat);
    const grid=gridSpec("h3",2),point:[number,number]=[99,38],selection={id:cellAt(point,grid),point,grid};
    const coverageScope={id:randomUUID(),revision:"a".repeat(64),summary:{selection,filters:emptyFilters(),caseId:null,
      layer:"all" as const,metric:"products" as const,candidateCount:null,candidateIdentity:null}};
    const state=await workspaceResearchStateStore(new Pool({connectionString:fixture}),async()=>({
      status:"ready",scopeId:coverageScope.id,revision:coverageScope.revision,watermark:coverageWatermarkFixture(coverageScope.revision),summary:coverageScope.summary,
      cellId:selection.id,gridKey:grid.key,count:1,members:[],sourceIds:[],
    }));
    t.after(async()=>{
      try {await state.close();await tasks.close();}
      finally {if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;
        else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;}
    });

    async function original(conversationId=randomUUID(),expectedRevision=0){
      const runId=randomUUID(),turnId=randomUUID(),accessKey=randomBytes(32).toString("hex");
      const body={conversationId,turnId,query:"找公开冰川资料。",config:{executor:"codex",model:"gpt-6-luna"}};
      const admitted=await tasks.chat.admit(runId,body,4,{threadId:conversationId,turnId,fingerprint:"fixed-"+runId});
      assert.ok(admitted?.started);
      const input={runId,conversationId,turnId,expectedRevision,accessKey,callId:"provider-tool-v1",
        adapter:{kind:"codex" as const,revision:"fixture-v1"},query:"  glacier   radar ",continuation:{session:"controlled"} as Record<string,unknown>};
      return {input,admit:(change:Partial<typeof input>={})=>modelExecutionContext.run({role:"foreground",taskId:runId,tasks},
        ()=>discovery.admitExecutorTool({...input,...change}))};
    }
    async function claim(operationId:string){
      const task=await tasks.claim();
      assert.ok(task?.lease);
      assert.equal(task.id,operationId);
      return task.lease;
    }
    async function rowCount(db:PoolClient,runId:string){
      return Number((await db.query("SELECT count(*) AS n FROM runtime_tasks WHERE id=$1",[runId])).rows[0].n);
    }
    const recordCount=(runId:string)=>tasks.operations.transaction(db=>rowCount(db,runId));
    const resultFor=(operationId:string):WorkspaceDiscoveryResult=>({
      batchId:operationId,query:"glacier radar",complete:true,items:[{
        kind:"dataset",id:"haina:123",title:"Glacier radar sample",source:"Controlled catalogue",url:"https://example.org/glacier-radar",
      }],
    });
    const dispatch=(db:PoolClient,operationId:string,stepId:string)=>tasks.operations.prepareDispatchInTransaction(db,operationId,stepId);
    const receive=(db:PoolClient,operationId:string,stepId:string,requestId:string,batchId:string)=>
      tasks.operations.receiptInTransaction(db,{operationId,stepId,requestId,receiptId:requestId,kind:"service",payload:{batchId}},
        {requireLease:true});
    const terminalEvents=async(runId:string)=>(await tasks.chat.agUiEvents(runId)).map(({event})=>event)
      .filter(event=>event.type==="RUN_FINISHED"||event.type==="RUN_ERROR");

    await t.test("authorization, frozen research range, idempotent call and atomic same-run resume",async()=>{
      const conversationId=randomUUID();
      const adopted=await state.apply(conversationId,{kind:"adopt-research-range",actionId:randomUUID(),expectedRevision:0,
        range:{scope:{kind:"grid",selection,place:"祁连山",coverageScope}}},{source:"workspace"});
      assert.equal(adopted.status,200);
      if(adopted.status!==200)throw Error("Expected saved research range.");
      const {input,admit}=await original(conversationId,1);
      const {runId,turnId,accessKey}=input;
      await assert.rejects(discovery.admitExecutorTool(input),TaskConflict);
      await assert.rejects(admit({turnId:randomUUID()}),TaskConflict);
      await assert.rejects(modelExecutionContext.run({role:"background",taskId:runId,tasks},
        ()=>discovery.admitExecutorTool(input)),TaskConflict);
      await assert.rejects(admit({query:accessKey}),TaskConflict);
      await assert.rejects(admit({continuation:{private:accessKey}}),TaskConflict);
      await assert.rejects(admit({expectedRevision:0}),WorkspaceResearchConflict);
      await assert.rejects(admit({query:"private service http://127.0.0.1:9999"}),WorkspaceDiscoveryConflict);
      assert.equal(await tasks.operations.readForRun(runId),undefined);
      assert.equal(await recordCount(runId),0);

      const [accepted,repeated]=await Promise.all([admit(),admit({query:"glacier radar"})]);
      assert.deepEqual(repeated,accepted);
      const {operationId}=accepted;
      assert.notEqual(operationId,runId);
      assert.equal(accepted.callId,input.callId);
      const op=await tasks.operations.read(operationId);
      assert.ok(op?.currentStepId);
      assert.deepEqual([op.runId,op.turnId,op.activeRunId,op.activeTurnId,op.input.query,op.input.researchRevision,op.input.scope],
        [runId,turnId,runId,turnId,"glacier radar",1,adopted.state.range?.scope]);
      assert.equal(op.input.accessHash,createHash("sha256").update(accessKey).digest("hex"));
      assert.ok(!JSON.stringify([op,await tasks.chat.handoff(runId),await tasks.get(runId)]).includes(accessKey));
      const [step]=await tasks.operations.steps(operationId);
      assert.equal(step.request.callId,input.callId);
      assert.equal(op.checkpoint?.stepId,step.stepId);
      assert.equal(step.state,"waiting");
      assert.equal((await tasks.get(runId))?.status,"queued");
      assert.equal(await recordCount(runId),0);
      assert.deepEqual(await terminalEvents(runId),[]);
      await assert.rejects(admit({query:"another query"}),TaskConflict);
      await assert.rejects(admit({callId:"another-tool"}),TaskConflict);
      await assert.rejects(admit({continuation:{session:"different"}}),TaskConflict);
      await assert.rejects(admit({accessKey:randomBytes(32).toString("hex")}),
        (error:unknown)=>error instanceof WorkspaceDiscoveryConflict&&error.status===404);

      assert.equal((await state.apply(conversationId,{kind:"clear-research-range",actionId:randomUUID(),expectedRevision:1},
        {source:"workspace"})).status,200);
      assert.deepEqual(await admit(),accepted);
      assert.deepEqual((await tasks.operations.read(operationId))?.input.scope,adopted.state.range?.scope);

      const lease=await claim(operationId);
      const batch=resultFor(operationId);
      await assert.rejects(tasks.operations.transaction(db=>project(db,runId,"complete",batch)),/续接/u);
      assert.equal(await tasks.claim(),undefined);
      await runtimeTaskLease.run(lease,async()=>{
        const ticket=await tasks.operations.transaction(db=>dispatch(db,operationId,step.stepId));
        assert.ok(ticket);
        await assert.rejects(tasks.operations.transaction(async db=>{
          assert.equal((await receive(db,operationId,step.stepId,ticket.requestId,batch.batchId)).status,"accepted");
          await tasks.operations.completeInTransaction(db,operationId,{result:batch},tx=>project(tx,runId,"complete",
            {...batch,items:[]}));
        }),/结果或回执/u);
        assert.equal((await tasks.operations.readStep(operationId,step.stepId))?.state,"waiting");
        assert.equal((await tasks.operations.read(operationId))?.result,undefined);
        assert.equal(await recordCount(runId),0);
        await tasks.operations.transaction(async db=>{
          assert.equal((await receive(db,operationId,step.stepId,ticket.requestId,batch.batchId)).status,"accepted");
          assert.equal(await tasks.operations.completeInTransaction(db,operationId,{result:batch},async(tx,saved)=>{
            assert.equal(saved.activeRunId,runId);
            assert.equal(await project(tx,runId,"complete",batch),true);
            assert.equal(await project(tx,runId,"complete",batch),true);
            assert.equal(await rowCount(tx,runId),1);
            assert.equal(await recordCount(runId),0);
            assert.equal(await tasks.claim(),undefined);
            assert.deepEqual(await terminalEvents(runId),[]);
          }),true);
        });
      });
      assert.equal(await recordCount(runId),1);
      assert.deepEqual((await tasks.operations.read(operationId))?.result,{result:batch});
      assert.deepEqual(await terminalEvents(runId),[]);
      const continuation=await tasks.claim();
      assert.ok(continuation?.lease);
      assert.equal(continuation.id,runId);
      assert.deepEqual(continuation.checkpoint,{kind:executorLoopCheckpointKind,operationId});
      assert.equal(await discovery.cancelForRun(runId,randomBytes(32).toString("hex")),"missing");
      assert.equal(await discovery.cancelForRun(runId,accessKey),undefined);
      const reply=workspaceDiscoveryReply(operationId,batch);
      assert.equal(await runtimeTaskLease.run(continuation.lease,()=>tasks.finish(runId,"complete",{result:reply})),true);
      const events=await terminalEvents(runId);
      assert.equal(events.length,1);
      assert.equal(events[0].type,"RUN_FINISHED");
      assert.equal(events[0].runId,runId);
      assert.deepEqual((await tasks.terminal(runId))?.result,reply);
      assert.deepEqual(await admit(),accepted);
      assert.equal(await tasks.claim(),undefined);
    });

    await t.test("active cancel reaches the original operation and queued cancel uses the original run",async()=>{
      const active=await original(),{operationId}=await active.admit();
      assert.equal(await discovery.cancelForRun(active.input.runId,randomBytes(32).toString("hex")),"missing");
      assert.equal(await discovery.cancelForRun(active.input.runId,active.input.accessKey),true);
      assert.equal(await discovery.cancelForRun(active.input.runId,active.input.accessKey),false);
      assert.equal((await tasks.operations.read(operationId))?.status,"cancelled");
      assert.equal(await recordCount(active.input.runId),0);
      assert.equal((await terminalEvents(active.input.runId)).length,1);

      const queued=await original(),accepted=await queued.admit();
      const activeOp=await tasks.operations.read(accepted.operationId);
      assert.ok(activeOp?.currentStepId);
      const lease=await claim(accepted.operationId),stepId=activeOp.currentStepId,batch=resultFor(accepted.operationId);
      await runtimeTaskLease.run(lease,()=>tasks.operations.transaction(async db=>{
        const ticket=await dispatch(db,activeOp.operationId,stepId);
        assert.ok(ticket);
        assert.equal((await receive(db,activeOp.operationId,stepId,ticket.requestId,batch.batchId)).status,"accepted");
        assert.equal(await tasks.operations.completeInTransaction(db,activeOp.operationId,{result:batch},
          (tx,saved)=>project(tx,saved.activeRunId!,"complete",batch)),true);
      }));
      // Cancellation still routes correctly when the adapter capability is disabled.
      const disabled=workspaceDiscoveryOperations(tasks.operations,project,tasks.runtimeStatus);
      assert.equal(await disabled.cancelForRun(queued.input.runId,undefined),"missing");
      assert.equal(await disabled.cancelForRun(queued.input.runId,queued.input.accessKey),undefined);
      assert.equal(await tasks.finish(queued.input.runId,"cancelled",{error:"cancelled",code:"cancelled"}),true);
      assert.equal(await tasks.finish(queued.input.runId,"cancelled",{error:"cancelled",code:"cancelled"}),false);
      assert.equal((await tasks.operations.read(activeOp.operationId))?.status,"complete");
      assert.deepEqual((await tasks.operations.read(activeOp.operationId))?.result,{result:batch});
      assert.equal((await terminalEvents(queued.input.runId)).length,1);
      assert.equal(await tasks.claim(),undefined);
    });

    await t.test("a persisted failure may resume, while the explicit and reference paths keep their original finish",async()=>{
      const failed=await original(),{operationId}=await failed.admit();
      const pending=await tasks.operations.read(operationId);
      assert.ok(pending?.currentStepId);
      const lease=await claim(operationId);
      const limitation={...resultFor(operationId),complete:false,items:[],limitation:"原研究范围无法核实，需要明确采用后再试。"};
      await runtimeTaskLease.run(lease,()=>tasks.operations.transaction(async db=>{
        assert.equal(await tasks.operations.finishInTransaction(db,operationId,"failed",{result:limitation},
          (tx,saved)=>project(tx,saved.activeRunId!,"failed",limitation)),true);
      }));
      const [failedStep]=await tasks.operations.steps(operationId);
      assert.equal(failedStep.state,"failed");
      assert.equal(failedStep.receipt,undefined);
      assert.deepEqual(await terminalEvents(failed.input.runId),[]);
      const resumeLease=await claim(failed.input.runId);
      assert.deepEqual(await tasks.step?.(failed.input.runId),{kind:executorLoopCheckpointKind,operationId});
      assert.equal(await runtimeTaskLease.run(resumeLease,()=>tasks.finish(failed.input.runId,"failed",
        {error:"发现操作未完成。",code:"controlled_failure"})),true);

      const runId=randomUUID(),turnId=randomUUID(),conversationId=randomUUID(),accessKey=randomBytes(32).toString("hex");
      const body={conversationId,turnId,query:"发现资料：glacier radar",config:{executor:"codex",model:"gpt-6-luna"}};
      const action={kind:"discover-materials" as const,actionId:randomUUID(),expectedRevision:0,query:"glacier radar"};
      const admitted=await tasks.chat.admit(runId,body,4,{threadId:conversationId,turnId,fingerprint:"fixed-"+runId},undefined,{
        kind:"operation",admit:db=>discovery.admitInTransaction(db,conversationId,action,accessKey,{runId,turnId}),
      });
      assert.ok(admitted?.started);
      const explicit=await tasks.operations.readForRun(runId);
      assert.ok(explicit?.currentStepId);
      assert.equal(explicit.input.executorCallId,undefined);
      const stepId=explicit.currentStepId,batch=resultFor(explicit.operationId);
      const explicitLease=await claim(explicit.operationId);
      await runtimeTaskLease.run(explicitLease,()=>tasks.operations.transaction(async db=>{
        const ticket=await dispatch(db,explicit.operationId,stepId);
        assert.ok(ticket);
        assert.equal((await receive(db,explicit.operationId,stepId,ticket.requestId,batch.batchId)).status,"accepted");
        assert.equal(await tasks.operations.completeInTransaction(db,explicit.operationId,{result:batch},async(tx,saved)=>{
          assert.equal(await tasks.chat.queueExecutorLoopResumeInTransaction(tx,saved.activeRunId!,"complete",batch),undefined);
          assert.equal(await project(tx,saved.activeRunId!,"complete",batch),true);
        }),true);
      }));
      assert.equal(await recordCount(runId),0);
      assert.equal((await terminalEvents(runId)).length,1);
      assert.equal(await discovery.cancelForRun(runId,accessKey),false);

      const referenceId=randomUUID(),referenceTurnId=randomUUID(),reply=workspaceDiscoveryReply(explicit.operationId,batch,true);
      const referenced=await tasks.chat.admit(referenceId,{...body,turnId:referenceTurnId},4,
        {threadId:conversationId,turnId:referenceTurnId,fingerprint:"fixed-"+referenceId},undefined,{kind:"reference",result:reply});
      assert.ok(referenced?.started);
      assert.equal(await tasks.operations.readForRun(referenceId),undefined);
      assert.equal(await discovery.cancelForRun(referenceId,accessKey),undefined);
      assert.equal(await tasks.finish(referenceId,"cancelled",{error:"cancelled"}),false);
      assert.equal((await tasks.operations.read(explicit.operationId))?.status,"complete");
      assert.deepEqual((await tasks.terminal(referenceId))?.result,reply);

      const independent=await discovery.admit(conversationId,{...action,actionId:randomUUID()},accessKey);
      assert.equal(await discovery.cancelForRun(independent.operationId,accessKey),undefined);
      assert.equal((await tasks.operations.read(independent.operationId))?.activeRunId,undefined);
      assert.equal(await discovery.cancel(conversationId,independent.operationId,accessKey),true);
      assert.equal(await tasks.claim(),undefined);
    });
  });
