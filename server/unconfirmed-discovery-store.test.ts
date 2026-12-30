import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createRequire} from "node:module";
import test from "node:test";
import {PGlite} from "@electric-sql/pglite";
import type {DurableDelegation,RuntimeStepState} from "./runtime-step";

// One in-memory SQL session. Advance only the worker wake and lease deadlines.
// The task store itself produces both lifecycle facts and AG-UI events.
test("a direct delegation keeps its pending admission across claim and interrupted lookup",async t=>{
  const previous=process.env.ONEEARTH_ACCOUNTS_ENABLED;
  delete process.env.ONEEARTH_ACCOUNTS_ENABLED;
  t.after(()=>{if(previous!==undefined)process.env.ONEEARTH_ACCOUNTS_ENABLED=previous;});
  const engine=new PGlite();
  const query=async(sql:string,args:unknown[]=[])=>{
    const result=!args.length&&/;\s*\S/u.test(sql)?(await engine.exec(sql)).at(-1)!:await engine.query(sql,args);
    return {...result,rowCount:result.affectedRows||result.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}}),end:async()=>{}};
  const req=createRequire(import.meta.url),target=req.resolve("./product-database.ts");
  const api=req(target),cached=req.cache[target]!;
  cached.exports={...api,productDatabase(name:string){assert.equal(name,"RUNTIME");return pool;}};
  t.after(async()=>{cached.exports=api;await engine.close();});
  const {postgresTaskStore}=req("./postgres-task-store.ts") as typeof import("./postgres-task-store");
  const {RuntimeStep,isRuntimeStep}=req("./runtime-step.ts") as typeof import("./runtime-step");
  const {TaskParked}=req("./task-store.ts") as typeof import("./task-store");
  const {runtimeTaskLease}=req("./runtime-task-lease.ts") as typeof import("./runtime-task-lease");
  const store=await postgresTaskStore("runtime");
  try{
    for(const operation of ["discover","read"] as const){
      const id=randomUUID(),threadId=randomUUID(),turnId=randomUUID();
      const entry:DurableDelegation={operation,protocol:"a2a",messageId:operation==="discover"?id:randomUUID(),
        inputHash:"synthetic",events:[],submitted:true,submissionAttempts:1,issue:"unconfirmed",
        request:{kind:operation==="discover"?"oneearth.discovery.request.v1":"oneearth.source.read.v1",input:{}}};
      const state:RuntimeStepState={kind:"runtime-turn-step.v1",fingerprint:"synthetic",startedAt:Date.now(),
        models:[],delegations:[entry],windows:[],ids:{}};
      const admitted=await store.chat.admit(id,{conversationId:threadId,turnId,query:"synthetic"},1,{threadId,turnId,fingerprint:id});
      assert.ok(admitted?.started);
      assert.ok(await store.chat.promote(id,undefined,state));
      const claim=async()=>{
        const job=await store.claim();
        assert.ok(job?.lease&&job.id===id&&isRuntimeStep(job.checkpoint));
        const step=new RuntimeStep(store,id,job.checkpoint,new AbortController().signal,()=>{},threadId);
        return {step,lease:job.lease,source:step.state.delegations[0]};
      };
      const park=async({step,lease,source}:Awaited<ReturnType<typeof claim>>)=>{
        await runtimeTaskLease.run(lease,()=>assert.rejects(step.options(source,{}).park!(),TaskParked));
        await query("UPDATE runtime_steps SET wake_at=0 WHERE id=$1",[id]);
      };
      const phase=async()=>(await store.runtimeStatus!(id)).runtimePhase;
      const steps=async()=>(await store.chat.agUiEvents(id)).map(row=>row.event).filter(event=>event.type==="STEP_STARTED");
      const prefix=operation==="discover"?"discovery":"source-read";
      const pending=async()=>{
        assert.deepEqual(await phase(),{phase:"waiting-discovery",operation,acceptance:"unconfirmed"});
        assert.equal((await steps()).at(-1)?.stepName,prefix+"-unconfirmed");
        assert.equal((await store.get(id))?.status,"running");
        assert.equal(await store.terminal(id),undefined);
      };
      await park(await claim());
      await pending();
      const checking=await claim();
      await pending();
      // durableTask drops the previous issue before asking the original receiver.
      delete checking.source.issue;
      await runtimeTaskLease.run(checking.lease,()=>checking.step.save());
      await pending();
      await query("UPDATE runtime_tasks SET lease_until=0 WHERE id=$1",[id]);
      await store.recoverInterrupted();
      await pending();
      const recovered=await claim();
      assert.equal(recovered.source.issue,undefined);
      assert.equal(recovered.source.messageId,entry.messageId);
      await pending();
      recovered.source.receipt={taskId:randomUUID(),state:"TASK_STATE_WORKING"};
      await runtimeTaskLease.run(recovered.lease,()=>recovered.step.save());
      await park(recovered);
      assert.deepEqual(await phase(),{phase:"waiting-discovery",operation});
      assert.equal((await steps()).at(-1)?.stepName,prefix+"-wait");
      const normal=await claim();
      assert.deepEqual(await phase(),{phase:"resuming"});
      assert.equal((await steps()).at(-1)?.stepName,"research-resuming");
      await runtimeTaskLease.run(normal.lease,()=>store.finish(id,"cancelled",{error:"synthetic cancellation"}));
    }
  }finally{await store.close();}
});
