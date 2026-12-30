import assert from "node:assert/strict";
import {randomUUID,createHash} from "node:crypto";
import {createRequire} from "node:module";
import test,{type TestContext} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import type {DurableDelegation} from "./runtime-step";
import type {TaskStore} from "./task-store";

const scenarios=[
  {pause:"selected",before:[],resume:["lookup","read"]},
  {pause:"pending",before:["lookup"],resume:["read"]},
  {pause:"finished",before:["lookup","read"],resume:[]},
  {pause:"stopping",before:["lookup","read","stop"],resume:["read"]},
  {pause:"confirmed",before:["lookup","read","stop"],resume:[]},
] as const;

// The task store captures its database factory on first import. Keep that
// factory stable while each serial case gets its own isolated database.
const req=createRequire(import.meta.url),target=req.resolve("./product-database.ts");
const api=req(target),cached=req.cache[target]!;
let activePool:unknown;
test.before(()=>{
  cached.exports={...api,productDatabase(name:string){assert.equal(name,"RUNTIME");assert(activePool);return activePool;}};
});
test.after(()=>{cached.exports=api;});

async function runtimeFixture(t:TestContext){
  const origin="http://127.0.0.1:11795";
  const env={
    ONEEARTH_RUNTIME_DATABASE_URL:undefined,
    ONEEARTH_ACCOUNTS_ENABLED:"1",
    ONEEARTH_DISCOVERY_URL:origin,
    ONEEARTH_DISCOVERY_RECOVERY_TOKEN:randomUUID(),
    ONEEARTH_DISCOVERY_ROUTES:JSON.stringify({routes:[{
      providerId:"fixture",ledgerId:"original",revision:"test",origin,serviceVersion:"1.0.0",
      protocolVersion:"1.0",protocolBinding:"HTTP+JSON",skills:{"oneearth.discovery":"v1"},
      expiresAt:Date.now()+300_000,permissions:["submit","read","lookup","cancel"],
      recoveryTokenEnv:"ONEEARTH_DISCOVERY_RECOVERY_TOKEN",
    }]}),
  };
  for(const [key,value] of Object.entries(env)){
    const old=process.env[key];
    const set=(v?:string)=>{if(v===undefined)delete process.env[key];else process.env[key]=v;};
    set(value);
    t.after(()=>set(old));
  }

  const engine=new PGlite();
  const query=async(sql:string,args:unknown[]=[])=>{
    const res=!args.length&&/;\s*\S/u.test(sql)?(await engine.exec(sql)).at(-1)!:await engine.query(sql,args);
    return {...res,rowCount:res.affectedRows||res.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}}),end:async()=>{}};
  activePool=pool;
  t.after(async()=>{activePool=undefined;await engine.close();});
  const {postgresTaskStore}=req("./postgres-task-store.ts");
  const {accountStore}=req("./account-store.ts");
  const {delegationScope,verifyOwner}=req("./discovery-delegation-owner.ts") as typeof import("./discovery-delegation-owner");
  const {reconcileRuntimeStops,isRuntimeStep}=req("./runtime-step.ts") as typeof import("./runtime-step");
  return {origin,pool,query,postgresTaskStore,accountStore,delegationScope,verifyOwner,reconcileRuntimeStops,isRuntimeStep};
}

// Stop at a specific asynchronous boundary. Use real account, checkpoint and
// receipt SQL on a single in-memory connection, with all remote actions stubbed.
for(const {pause,before,resume} of scenarios){
  test("a cancelled delegation survives account disable at "+pause,async t=>{
    const {origin,pool,query,postgresTaskStore,accountStore,delegationScope,verifyOwner,
      reconcileRuntimeStops,isRuntimeStep}=await runtimeFixture(t);
    let store:TaskStore=await postgresTaskStore("runtime");
    const accounts=await accountStore(pool);
    const id=randomUUID(),account=randomUUID(),workspace=randomUUID(),conversationId=randomUUID();
    const messageId=randomUUID(),remote=randomUUID();
    const entry:DurableDelegation={operation:"discover",messageId,inputHash:"fixture",protocol:"a2a",
      reserved:true,request:{kind:"oneearth.discovery.request.v1",input:{query:"fixture"}},events:[]};
    verifyOwner(entry,delegationScope({runId:id,conversationId},messageId));
    entry.submitted=true;
    entry.submissionAttempts=1;
    await query("INSERT INTO account_accounts(id) VALUES($1)",[account]);
    await query("INSERT INTO account_workspaces(id,account_id) VALUES($1,$2)",[workspace,account]);
    await query("INSERT INTO runtime_tasks(id,body,fingerprint,status,created,updated) VALUES($1,$2,'fixture','queued',0,0)",[id,JSON.stringify({conversationId})]);
    await query("INSERT INTO account_resource_owners(kind,id,account_id,workspace_id) VALUES('task',$1,$2,$3)",[id,account,workspace]);
    await query("INSERT INTO runtime_steps(id,checkpoint) VALUES($1,$2)",[id,{kind:"runtime-turn-step.v1",delegations:[entry]}]);
    assert(await store.finish(id,"cancelled",{cancelled:true}));
    const terminal=await store.terminal(id);
    let disabled=false,reopened=false;
    const disable=async()=>{
      assert(!disabled&&!reopened);
      await accounts.disableAccount(account,"fixture");
      disabled=true;
    };
    const actions:string[]=[];
    t.mock.method(globalThis,"fetch",async(input:URL,options?:RequestInit)=>{
      const url=new URL(input),method=options?.method??"GET";
      if(url.origin===origin&&method==="GET"&&url.pathname.endsWith("/"+messageId)){
        actions.push("lookup");
        return Response.json({taskId:remote,idempotentReplay:true});
      }
      if(url.origin===origin&&method==="GET"&&url.pathname==="/tasks/"+remote){
        actions.push("read");
        if(pause==="finished")await disable();
        return Response.json({id:remote,status:{state:reopened||pause==="finished"?"TASK_STATE_COMPLETED":"TASK_STATE_WORKING"}});
      }
      if(url.origin===origin&&method==="POST"&&url.pathname==="/tasks/"+remote+":cancel"){
        actions.push("stop");
        if(pause==="stopping"||pause==="confirmed")await disable();
        return Response.json({id:remote,status:{state:pause==="confirmed"?"TASK_STATE_CANCELED":"TASK_STATE_WORKING"}});
      }
      actions.push("unexpected");
      throw Error("unexpected request");
    });

    const now=Date.now();
    await reconcileRuntimeStops({...store,
      async cancelledSteps(filter){
        const tasks=await store.cancelledSteps!(filter);
        if(pause==="selected"&&tasks.length)await disable();
        return tasks;
      },
      async recordRemoteStop(taskId,receipt){
        const written=await store.recordRemoteStop!(taskId,receipt);
        if(pause==="pending"&&written&&receipt.state==="pending")await disable();
        return written;
      },
    },()=>now);
    assert(disabled);
    assert.deepEqual(actions,before);
    const saved=(await store.runtimeStatus!(id))?.remoteStop;
    assert.equal(saved?.state,pause==="selected"?undefined:pause==="confirmed"||pause==="finished"?"confirmed":"pending");
    const step=await store.step!(id);
    assert(isRuntimeStep(step));
    assert.equal(step.delegations[0].messageId,messageId);
    await store.close();
    store=await postgresTaskStore("runtime");
    reopened=true;
    await reconcileRuntimeStops(store,()=>now+60_000);
    assert.deepEqual(actions,before);
    await query("UPDATE account_accounts SET enabled=true WHERE id=$1",[account]);
    await reconcileRuntimeStops(store,()=>now+120_000);
    await reconcileRuntimeStops(store,()=>now+180_000);
    assert.deepEqual(actions,[...before,...resume]);
    const result=(await store.runtimeStatus!(id))?.remoteStops;
    assert.deepEqual(result,[{discoveryTaskId:remote,state:"confirmed",
      remoteState:pause==="confirmed"?"TASK_STATE_CANCELED":"TASK_STATE_COMPLETED"}]);
    assert.deepEqual(await store.terminal(id),terminal);
    await store.close();
  });
}

for (const state of ["pending","unconfirmed"] as const){
  test("a cancelled workspace operation can recover its original "+state+" stop after a stale settlement",async t=>{
    const {origin,query,postgresTaskStore,delegationScope,verifyOwner,reconcileRuntimeStops}=await runtimeFixture(t);
    const {workspaceDiscoveryStepKind}=req("./runtime-step.ts") as typeof import("./runtime-step");
    const store:TaskStore=await postgresTaskStore("runtime");
    t.after(()=>store.close());
    const [id,account,workspace,conversationId,runId,turnId,stepId,messageId,remote,contextId]=
      Array.from({length:10},()=>randomUUID());
    const marker={type:"workspace-operation",operationId:id};
    const input={query:"synthetic",history:[],references:[],currentDatasets:[],scope:{}};
    const op={...marker,kind:"discover-materials",conversationId,runId,turnId,input};
    const deadline=Date.now()+300_000;
    const entry:DurableDelegation={operation:"discover",messageId,events:[],
      request:{kind:"oneearth.discovery.request.v1",input},inputHash:createHash("sha256").update(JSON.stringify(input)).digest("hex")};
    const scope=delegationScope(op,stepId,deadline);
    const owner=verifyOwner(entry,scope);
    Object.assign(entry,{submitted:true,submissionAttempts:1,
      binding:{owner,transport:"a2a",messageId,discoveryId:remote,contextId,state:"TASK_STATE_WORKING"}});
    verifyOwner(entry,scope);
    const step={kind:workspaceDiscoveryStepKind,phase:"discover",stepId,deadline,delegation:entry,cancellation:{reconciled:true}};
    await query("INSERT INTO account_accounts(id) VALUES($1)",[account]);
    await query("INSERT INTO account_workspaces(id,account_id) VALUES($1,$2)",[workspace,account]);
    await query("INSERT INTO account_resource_owners(kind,id,account_id,workspace_id) VALUES('task',$1,$2,$3)",[id,account,workspace]);
    await query("INSERT INTO runtime_tasks(id,body,fingerprint,status,created,updated,task_type) VALUES($1,$2,'fixture','cancelled',1,2,'operation')",[id,JSON.stringify(marker)]);
    await query("INSERT INTO runtime_operations(operation_id,body,admission_checkpoint) VALUES($1,$2,'{}')",[id,op]);
    await query("INSERT INTO runtime_operation_runs(run_id,operation_id,turn_id,ordinal) VALUES($1,$2,$3,0)",[runId,id,turnId]);
    await query("INSERT INTO runtime_steps(id,checkpoint) VALUES($1,$2)",[id,step]);
    assert(await store.recordRemoteStop!(id,{state,discoveryTaskId:remote}));
    const calls:string[]=[];
    t.mock.method(globalThis,"fetch",async(input:URL,options?:RequestInit)=>{
      const url=new URL(input);
      calls.push((options?.method??"GET")+" "+url.origin+url.pathname);
      return Response.json({id:remote,contextId,status:{state:"TASK_STATE_COMPLETED"}});
    });

    const now=Date.now();
    if(state==="unconfirmed"){
      await reconcileRuntimeStops(store,()=>now);
      assert.deepEqual(calls,[]);
    }
    await query("UPDATE account_accounts SET enabled=false WHERE id=$1",[account]);
    await reconcileRuntimeStops(store,()=>now+60_000);
    assert.deepEqual(calls,[]);
    assert.equal((await store.runtimeStatus!(id))?.remoteStop?.state,state);
    await query("UPDATE account_accounts SET enabled=true WHERE id=$1",[account]);
    await reconcileRuntimeStops(store,()=>now+120_000);
    await reconcileRuntimeStops(store,()=>now+180_000);
    assert.deepEqual(calls,["GET "+origin+"/tasks/"+remote]);
    assert.deepEqual((await store.runtimeStatus!(id))?.remoteStops,[
      {state:"confirmed",discoveryTaskId:remote,remoteState:"TASK_STATE_COMPLETED"}]);
    const task=await store.get(id);
    assert.equal(task?.status,"cancelled");
    assert.deepEqual(JSON.parse(task!.body),marker);
    assert.deepEqual((await store.step!(id))?.delegation,entry);
  });
}
