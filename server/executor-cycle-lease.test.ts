import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {setTimeout as wait} from "node:timers/promises";
import {isDeepStrictEqual} from "node:util";
import test from "node:test";
import {advanceSession} from "./advance-session.fixture";
import {ExecutorLoopAdmissionInterrupted} from "./executor-loop-contract";
import {modelExecutionContext} from "./model-execution-context";
import {postgresChatMessages,submissionFingerprint} from "./postgres-chat-messages";
import {taskLeaseNowSql} from "./postgres-task-lease";
import {runtimeTaskLease} from "./runtime-task-lease";
import type {TaskStore} from "./task-store";
import {workspaceDiscoveryOperations} from "./workspace-discovery-operations";

// One in-memory SQL engine. The controlled pause tests expiry inside business
// admission, not an actual PostgreSQL lock wait or simultaneous lease renewal.
test("expiry during discovery admission or sealing cannot commit a stale executor cycle", {timeout:30000}, async t=>{
  const {pool,db,operations,asReader,newThread}=await advanceSession(t);
  // Cycle 0 uses the real admission and Chat handoff. Only the queue insertion
  // is local to this fixture. No worker or service processes the waiting step.
  const chat=postgresChatMessages(pool,operations.transaction,async(client,id,body,checkpoint,options)=>{
    assert(options?.handoff&&checkpoint);
    const raw=JSON.stringify(body),fingerprint=submissionFingerprint(raw),now=options.created;
    await client.query(`INSERT INTO runtime_tasks(id,body,fingerprint,status,created,updated)
      VALUES($1,$2,$3,'queued',$4,$4)`,[id,raw,fingerprint,now]);
    await client.query("INSERT INTO runtime_steps(id,checkpoint,wake_at) VALUES($1,$2,$3)",[id,checkpoint,now]);
    return {id,body:raw,fingerprint,created:now,updated:now,status:"queued"};
  });
  const tasks={chat,operations} as unknown as TaskStore;
  const tables=["runtime_chat_messages","runtime_chat_events","runtime_agui_runs","runtime_agui_events",
    "runtime_tasks","runtime_events","runtime_steps","runtime_executor_loop_cycles","runtime_operations",
    "runtime_operation_steps","runtime_operation_runs","runtime_workspace_research_actions","account_resource_owners",
    "runtime_model_budget_owners","runtime_model_budgets","runtime_model_request_receipts"];
  const snapshot=async()=>(await db.query("SELECT "+tables.map(name=>
    `(SELECT jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text) FROM ${name} r) AS ${name}`).join(","))).rows[0];

  for(const mode of ["already-expired","live","crosses-deadline","crosses-seal"] as const){
    const conversationId=await newThread(),runId=randomUUID(),turnId=randomUUID();
    const lease={id:runId,owner:randomUUID(),fence:7};
    const query="查找公开冰川资料",adapter={kind:"codex" as const,revision:"fixture.v1"};
    const input={runId,turnId,conversationId,query,adapter,expectedRevision:0};
    let entered=0,crossed=false;
    const waitForExpiry=async(client:Parameters<typeof operations.createInTransaction>[0])=>{
      const remaining=async()=>(await client.query<{ms:number}>(`SELECT (lease_until-${taskLeaseNowSql})::int AS ms
        FROM runtime_tasks WHERE id=$1 AND status='running' AND lease_owner=$2 AND lease_fence=$3`,
        [runId,lease.owner,lease.fence])).rows[0]?.ms;
      const left=await remaining();
      assert(left>0,"the original lease must be live after the write");
      await wait(left+25);
      assert((await remaining())<=0,"the same owner and fence must now be expired");
      crossed=true;
    };
    const observed:typeof operations={...operations,
      async createInTransaction(client,proposal){
        const op=await operations.createInTransaction(client,proposal);
        if(proposal.input.executorCycle===1){
          entered++;
          if(mode==="crosses-deadline")await waitForExpiry(client);
        }
        return op;
      },
      async sealExecutorCycleInTransaction(client,root,cycle,outcome){
        const sealed=await operations.sealExecutorCycleInTransaction(client,root,cycle,outcome);
        if(mode==="crosses-seal" && cycle===1){
          assert(sealed);
          await waitForExpiry(client);
        }
        return sealed;
      }
    };
    const discovery=workspaceDiscoveryOperations(observed,undefined,undefined,chat);
    const first=await asReader(0,async()=>{
      const admitted=await chat.admit(runId,{conversationId,turnId,query,config:{executor:"codex",model:"fixture"}},4,
        {threadId:conversationId,turnId,fingerprint:"synthetic-"+runId});
      assert(admitted?.started);
      return modelExecutionContext.run({role:"foreground",taskId:runId,tasks},async()=>{
        // Independent work does not require inventing a completed service receipt.
        const saved=await discovery.admitExecutorCycleTool({...input,cycleId:0,callId:"call-0",accessKey:"a".repeat(64),
          continuation:{ordinal:0},completion:"independent",cancelScope:"independent"});
        assert(await discovery.sealExecutorCycle(runId,0));
        return saved;
      });
    });
    await db.query("UPDATE runtime_steps SET checkpoint=checkpoint||'{\"resumeStarted\":true}'::jsonb WHERE id=$1",[runId]);
    await db.query(`UPDATE runtime_tasks SET status='running',lease_owner=$2,lease_fence=$3,
      lease_until=${taskLeaseNowSql}+$4::bigint WHERE id=$1 AND task_type='run'`,
      [runId,lease.owner,lease.fence,mode==="already-expired"?-1:mode==="live"?60000:2000]);
    const original=await chat.handoff(runId);
    assert.equal(original?.operationId,first.operationId);
    const before=await snapshot();
    const admit=()=>runtimeTaskLease.run(lease,()=>modelExecutionContext.run({role:"background",taskId:runId,tasks},()=>
      discovery.admitExecutorCycleTool({...input,cycleId:1,callId:"call-1",accessKey:"",
        authorizationOperationId:first.operationId,continuation:{ordinal:1}})));
    const seal=()=>runtimeTaskLease.run(lease,()=>modelExecutionContext.run({role:"background",taskId:runId,tasks},()=>
      discovery.sealExecutorCycle(runId,1,{kind:"answer",message:"合成结果"})));
    if(mode==="crosses-seal"){
      await admit();
      const staged=await snapshot();
      const status=await seal().then(value=>value?"sealed":"declined",error=>{
        if(!(error instanceof ExecutorLoopAdmissionInterrupted))throw error;
        return "interrupted";
      });
      const unchanged=isDeepStrictEqual(await snapshot(),staged);
      t.diagnostic(JSON.stringify({mode,crossed,status,unchanged}));
      assert(crossed&&status!=="sealed"&&unchanged);
      assert.equal(await seal(),false,"already expired at entry");
      assert(isDeepStrictEqual(await snapshot(),staged));
    }else if(mode==="live"){
      const next=await admit();
      assert.equal(entered,1);
      assert.notEqual(next.operationId,first.operationId);
      assert.equal((await chat.handoff(runId))?.operationId,next.operationId);
      assert.equal((await operations.listForRun(runId)).length,2);
      const committed=await snapshot();
      assert.deepEqual(await admit(),next);
      assert.equal(entered,1);
      assert(isDeepStrictEqual(await snapshot(),committed),"same call must not incur a second admission");
      assert.equal(await seal(),true);
      t.diagnostic(JSON.stringify({mode,entered,operations:2,reused:true,sealed:true}));
    }else{
      const status=await admit().then(()=>"returned",error=>{
        if(!(error instanceof ExecutorLoopAdmissionInterrupted))throw error;
        return "interrupted";
      });
      const handoffUnchanged=isDeepStrictEqual(await chat.handoff(runId),original);
      const tableStateUnchanged=isDeepStrictEqual(await snapshot(),before);
      t.diagnostic(JSON.stringify({mode,entered,crossed,status,handoffUnchanged,tableStateUnchanged,
        operations:(await operations.listForRun(runId)).length}));
      assert.equal(status,"interrupted",mode);
      assert.equal(entered,mode==="already-expired"?0:1);
      assert.equal(crossed,mode==="crosses-deadline");
      assert(handoffUnchanged);
      assert(tableStateUnchanged,mode+" left writes outside the original handoff");
    }
  }
});
