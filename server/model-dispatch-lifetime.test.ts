import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test,{type TestContext} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import type https from "node:https";
import {runFlashApi} from "./flash-api";
import {ModelRequestNotSent} from "./model-request-delivery";
import {accountSchema} from "./account-store";
import {reserveRuntimeModelRequest,runtimeModelBudgetSchema,
  type DirectActionPhase,type ModelRequestReservation} from "./runtime-model-budget";

// Only the model ledger and dispatch boundary. No browser session or provider.
// PGlite serializes SQL here: two callers contend for one reservation, not two DB connections.
const input=Buffer.from('{"input":"synthetic dispatch"}');
async function fixture(t:TestContext,scoped:boolean){
  const prior=process.env.ONEEARTH_ACCOUNTS_ENABLED;
  process.env.ONEEARTH_ACCOUNTS_ENABLED=scoped?"1":"0";
  t.after(()=>{if(prior===undefined)delete process.env.ONEEARTH_ACCOUNTS_ENABLED;else process.env.ONEEARTH_ACCOUNTS_ENABLED=prior;});
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec((scoped?accountSchema:"")+runtimeModelBudgetSchema+`
    CREATE TABLE runtime_model_slots(slot integer PRIMARY KEY,owner uuid,role text,task_id uuid,
      lease_until bigint NOT NULL DEFAULT 0,owner_host text,owner_pid integer,child_pid integer);
    CREATE TABLE runtime_action_sessions(session_id uuid PRIMARY KEY,binding jsonb NOT NULL,context jsonb NOT NULL,
      active_run_id uuid NOT NULL,active_turn_id uuid NOT NULL);
    CREATE TABLE runtime_action_calls(session_id uuid NOT NULL REFERENCES runtime_action_sessions(session_id),
      phase integer NOT NULL,input jsonb NOT NULL,state text NOT NULL DEFAULT 'started',decision jsonb,error jsonb,
      ready boolean NOT NULL DEFAULT false,admission_recovery_deadline bigint,metadata jsonb,PRIMARY KEY(session_id,phase));`);
  // Use PGlite's real BEGIN/COMMIT/ROLLBACK results on one pinned connection.
  let borrowed=false;
  const query=async(sql:string,params:unknown[]=[])=>{
    const result=await db.query(sql,params);
    return {...result,rowCount:result.affectedRows||result.rows.length};
  };
  const pool={query,async connect(){
    assert.equal(borrowed,false);
    borrowed=true;
    return {query,release(){borrowed=false;}};
  }} as unknown as Parameters<typeof reserveRuntimeModelRequest>[0];
  let slot=0;
  async function subject(){
    const account=randomUUID(),workspace=randomUUID();
    await db.query("INSERT INTO account_accounts(id) VALUES($1)",[account]);
    await db.query("INSERT INTO account_workspaces(id,account_id) VALUES($1,$2)",[workspace,account]);
    return {account,workspace};
  }
  async function setup(){
    const run=randomUUID(),root=scoped?randomUUID():run;
    const lease={slot:++slot,owner:randomUUID()};
    await db.query(`INSERT INTO runtime_model_slots(slot,owner,role,task_id,lease_until)
      VALUES($1,$2,'background',$3,9999999999999)`,[lease.slot,lease.owner,run]);
    const owner=scoped?await subject():undefined;
    if(owner){
      await db.query("INSERT INTO account_resource_owners VALUES('task',$1,$3,$4),('task',$2,$3,$4)",
        [run,root,owner.account,owner.workspace]);
      await db.query("INSERT INTO runtime_model_budget_owners VALUES($1,$2)",[run,root]);
    }
    const reserve=(phase?:DirectActionPhase)=>reserveRuntimeModelRequest(pool,run,input,"responses-api",lease,phase);
    return {run,root,lease,owner,reserve};
  }
  async function disable(account:string){
    // Reproduce the durable disable fact, without enabling any production API.
    await db.transaction(async tx=>{
      await tx.query("UPDATE account_accounts SET enabled=false WHERE id=$1",[account]);
      await tx.query("INSERT INTO account_audit(at,actor,action,account_id) VALUES($1,'fixture','account-disabled',$2)",
        [Date.now(),account]);
    });
  }
  const ledger=async(root:string)=>(await db.query(`
    SELECT b.requests,b.input_bytes,r.ordinal,r.execution_task_id,r.http_delivery,
      r.provider_input_tokens::int AS used_in,r.provider_output_tokens::int AS used_out
    FROM runtime_model_budgets b JOIN runtime_model_request_receipts r ON r.task_id=b.task_id
    WHERE b.task_id=$1 ORDER BY r.ordinal`,[root])).rows;
  return {db,setup,subject,disable,ledger,pool,query};
}

function gate(reservation:ModelRequestReservation){
  assert.equal(typeof reservation.authorizeDispatch,"function","account requests require a final dispatch check");
  return ()=>reservation.authorizeDispatch!();
}
function denied(error:unknown){
  // A database/schema or JS programming error cannot count as policy enforcement.
  return error instanceof Error && error.name!=="AssertionError" && !(error instanceof TypeError) && !(error instanceof ReferenceError) &&
    !("code" in error && typeof error.code==="string" && /^[0-9A-Z]{5}$/.test(error.code));
}

test("a model reservation cannot survive disable or a later re-enable of the same account",async t=>{
  const {db,setup,disable,ledger}=await fixture(t,true);
  const {owner,reserve,root}=await setup();
  const during=gate(await reserve()),after=gate(await reserve());
  const before=await ledger(root);
  assert.equal(before.length,2);
  await disable(owner!.account);
  await assert.rejects(during,denied);
  // Database-only simulation: this reservation was never tried while disabled.
  await db.query("UPDATE account_accounts SET enabled=true WHERE id=$1",[owner!.account]);
  await assert.rejects(after,denied);
  assert.deepEqual(await ledger(root),before);
  const fresh=gate(await reserve());
  await fresh();
  assert.equal((await ledger(root)).length,3);
});

test("dispatch revalidates original ownership, live capacity and the undecided action phase",async t=>{
  const {db,setup,subject}=await fixture(t,true);
  const other=await subject();
  for(const change of ["started","run","root","both","budget","expired","replaced","phase"] as const){
    const {run,root,lease,reserve}=await setup();
    const phase={sessionId:randomUUID(),phase:1,budgetOwnerId:root};
    const withPhase=change==="phase"||change==="started";
    if(withPhase){
      await db.query("INSERT INTO runtime_action_sessions VALUES($1,$2,'{}',$3,$4)",
        [phase.sessionId,{budgetOwnerId:root},run,randomUUID()]);
      await db.query("INSERT INTO runtime_action_calls(session_id,phase,input) VALUES($1,1,'{}')",[phase.sessionId]);
    }
    const authorize=gate(await reserve(withPhase?phase:undefined));
    if(change==="started"){await authorize();continue;}
    if(change==="run"||change==="root"||change==="both"){
      for(const id of change==="both"?[run,root]:[change==="run"?run:root]){
        await db.query("UPDATE account_resource_owners SET account_id=$1,workspace_id=$2 WHERE kind='task' AND id=$3",
          [other.account,other.workspace,id]);
      }
    }else if(change==="budget"){
      await db.query("UPDATE runtime_model_budget_owners SET owner_id=execution_task_id WHERE execution_task_id=$1",[run]);
    }else if(change==="expired"){
      await db.query("UPDATE runtime_model_slots SET lease_until=0 WHERE slot=$1",[lease.slot]);
    }else if(change==="replaced"){
      await db.query("UPDATE runtime_model_slots SET owner=$1 WHERE slot=$2",[randomUUID(),lease.slot]);
    }else{
      await db.query("UPDATE runtime_action_calls SET state='complete',decision='{}' WHERE session_id=$1 AND phase=1",[phase.sessionId]);
    }
    await assert.rejects(authorize,denied,change);
  }
});

test("one caller can dispatch and its late provider result settles exactly once after disable",async t=>{
  const {db,setup,subject,disable,ledger}=await fixture(t,true);
  const {owner,run,root,reserve}=await setup();
  const reservation=await reserve(),authorize=gate(reservation);
  await disable((await subject()).account); // An unrelated revocation is no barrier.
  const results=await Promise.allSettled([authorize(),authorize()]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  const rejected=results.find(r=>r.status==="rejected");
  assert.ok(rejected && denied(rejected.reason));
  await disable(owner!.account);
  await db.query("UPDATE runtime_model_slots SET lease_until=0 WHERE task_id=$1",[run]);
  const delivery={state:"http-response",status:200,outcome:"completed"} as const;
  assert.ok(reservation.recordHttpDelivery);
  await reservation.recordHttpDelivery(delivery,{inputTokens:12,outputTokens:3});
  await reservation.recordUsage({inputTokens:72,outputTokens:21});
  await reservation.recordHttpDelivery({state:"unconfirmed"},{inputTokens:80,outputTokens:90});
  assert.deepEqual(await ledger(root),[{requests:1,input_bytes:input.length,ordinal:1,execution_task_id:run,
    http_delivery:delivery,used_in:12,used_out:3}]);
});

test("anonymous model reservations need no account tables or mandatory new callback",async t=>{
  const {setup,ledger}=await fixture(t,false);
  const {run,root,reserve}=await setup();
  const reservation=await reserve();
  await reservation.recordUsage({inputTokens:2,outputTokens:1});
  assert.deepEqual(await ledger(root),[{requests:1,input_bytes:input.length,ordinal:1,execution_task_id:run,
    http_delivery:null,used_in:2,used_out:1}]);
});


test("an account disabled between actual reservation and transport retains one unsent receipt",async t=>{
  const {setup,disable,ledger,pool}=await fixture(t,true);
  const {owner,run,root,lease}=await setup();
  let calls=0,bytes=0;
  const transport=(()=>{calls++;throw Error("unexpected provider");}) as typeof https.request;
  await assert.rejects(runFlashApi("synthetic question","fixture",new AbortController().signal,{
    transport,async reserveRequest(body,kind){
      bytes=body.length;
      const reservation=await reserveRuntimeModelRequest(pool,run,body,kind,lease);
      await disable(owner!.account);
      return reservation;
    },
  }),error=>error instanceof ModelRequestNotSent&&error.reason==="preparation");
  assert.equal(calls,0);
  assert.ok(bytes>0);
  assert.deepEqual(await ledger(root),[{requests:1,input_bytes:bytes,ordinal:1,execution_task_id:run,
    http_delivery:{state:"not-sent"},used_in:null,used_out:null}]);
});

test("lost dispatch acknowledgement never permits a retry or a second reservation",async t=>{
  const {db,setup,ledger,query}=await fixture(t,true);
  const {run,root,lease}=await setup();
  let connections=0,released=0;
  const pool={query,async connect(){
    const number=++connections;
    return {async query(sql:string,params?:unknown[]){
      const reply=await query(sql,params);
      if(sql==="COMMIT"&&number===2)throw Error("synthetic missing acknowledgement");
      return reply;
    },release(){released++;}};
  }} as unknown as Parameters<typeof reserveRuntimeModelRequest>[0];
  await assert.rejects(reserveRuntimeModelRequest({query:pool.query},run,input,"responses-api",lease),denied);
  assert.deepEqual(await ledger(root),[]);
  const reservation=await reserveRuntimeModelRequest(pool,run,input,"responses-api",lease);
  const authorize=gate(reservation);
  await assert.rejects(authorize,/synthetic missing acknowledgement/);
  await assert.rejects(authorize,denied);
  assert.equal(connections,2);
  assert.equal(released,2);
  assert.equal(db.isInTransaction(),false);
  assert.deepEqual(await ledger(root),[{requests:1,input_bytes:input.length,ordinal:1,execution_task_id:run,
    http_delivery:null,used_in:null,used_out:null}]);
});
