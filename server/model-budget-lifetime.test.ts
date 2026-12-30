import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test, {type TestContext} from "node:test";
import {accountSchema} from "./account-store";
import {PGlite} from "@electric-sql/pglite";
import {reserveRuntimeModelRequest,runtimeModelBudgetSchema} from "./runtime-model-budget";

// One in-memory connection. No provider, session, worker process or real database.
// This checks admission and settlement semantics, not concurrent lock ordering.
async function fixture(t:TestContext,accounts:boolean){
  const old=process.env.ONEEARTH_ACCOUNTS_ENABLED;
  process.env.ONEEARTH_ACCOUNTS_ENABLED=accounts?"1":"0";
  t.after(()=>{
    if(old===undefined)delete process.env.ONEEARTH_ACCOUNTS_ENABLED;
    else process.env.ONEEARTH_ACCOUNTS_ENABLED=old;
  });
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(runtimeModelBudgetSchema+`
    CREATE TABLE runtime_model_slots(slot integer PRIMARY KEY,owner uuid,task_id uuid,lease_until bigint);
    CREATE TABLE runtime_action_sessions(session_id uuid PRIMARY KEY,active_run_id uuid,binding jsonb);
    CREATE TABLE runtime_action_calls(session_id uuid,phase integer,state text,decision jsonb,error jsonb,
      PRIMARY KEY(session_id,phase));`);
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
  const run=randomUUID(),root=randomUUID(),account=randomUUID(),workspace=randomUUID();
  const lease={slot:1,owner:randomUUID()};
  const data=Buffer.from('{"input":"synthetic budget fixture"}');
  await db.query("INSERT INTO runtime_model_slots VALUES (1,$1,$2,9999999999999)",[lease.owner,run]);
  if(accounts){
    await db.exec(accountSchema);
    await db.query("INSERT INTO account_accounts(id,enabled) VALUES ($1,true)",[account]);
    await db.query("INSERT INTO account_workspaces VALUES ($1,$2)",[workspace,account]);
    await db.query("INSERT INTO account_resource_owners VALUES ('task',$1,$3,$4),('task',$2,$3,$4)",
      [run,root,account,workspace]);
  }
  const reserve=(action?:{sessionId:string;phase:number;budgetOwnerId:string})=>
    reserveRuntimeModelRequest(pool,run,data,"responses-api",lease,action);
  const state=async()=>({
    owners:(await db.query("SELECT * FROM runtime_model_budget_owners ORDER BY execution_task_id")).rows,
    budgets:(await db.query("SELECT * FROM runtime_model_budgets ORDER BY task_id")).rows,
    receipts:(await db.query<Record<string,unknown>>(`SELECT id,task_id,execution_task_id,ordinal,input_bytes,transport,action_session_id,
      action_phase,http_delivery,provider_input_tokens::int AS input,provider_output_tokens::int AS output
      FROM runtime_model_request_receipts ORDER BY task_id,ordinal`)).rows,
  });
  async function unchanged(attempt:()=>Promise<unknown>,duplicatePhase=false){
    const before=await state();
    // Reject infrastructure errors such as an absent relation or malformed SQL.
    await assert.rejects(attempt,duplicatePhase?/预算|未发送|阶段|unique|duplicate/i:/预算|未发送|已失效|未获|不可用|权限|停用|归属/u);
    assert.deepEqual(await state(),before);
  }
  const enable=async(enabled:boolean)=>{
    await db.query("UPDATE account_accounts SET enabled=$1 WHERE id=$2",[enabled,account]);
  };
  return {db,run,root,account,workspace,lease,data,reserve,state,unchanged,enable};
}

test("a disabled account cannot start a new dispatch, but a late receipt settles its original reservation once",async t=>{
  const {db,run,account,workspace,data,reserve,state,unchanged,enable}=await fixture(t,true);
  await db.query("DELETE FROM account_resource_owners WHERE id=$1",[run]);
  await unchanged(()=>reserve());
  await db.query("INSERT INTO account_resource_owners VALUES ('task',$1,$2,$3)",[run,account,workspace]);
  await enable(false);
  await unchanged(()=>reserve());
  assert.deepEqual(await state(),{owners:[],budgets:[],receipts:[]});
  await enable(true);
  const original=await reserve();
  await enable(false);
  await unchanged(()=>reserve());
  const delivery={state:"http-response",status:200,outcome:"completed"} as const;
  assert.ok(original.recordHttpDelivery);
  await original.recordHttpDelivery(delivery,{inputTokens:11,outputTokens:4});
  const settled=await state();
  assert.deepEqual(settled.owners,[{execution_task_id:run,owner_id:run}]);
  assert.deepEqual(settled.budgets,[{task_id:run,requests:1,input_bytes:data.length}]);
  assert.equal(settled.receipts.length,1);
  assert.deepEqual(settled.receipts[0],{id:settled.receipts[0].id,task_id:run,execution_task_id:run,ordinal:1,
    input_bytes:data.length,transport:"responses-api",action_session_id:null,action_phase:null,
    http_delivery:delivery,input:11,output:4});
  await original.recordUsage({inputTokens:70,outputTokens:40});
  await original.recordHttpDelivery({state:"unconfirmed"},{inputTokens:80,outputTokens:50});
  assert.deepEqual(await state(),settled);
  await unchanged(()=>reserve());
});

test("a continuation cannot charge a foreign budget and reactivation never replays a used phase",async t=>{
  const {db,root,run,account,workspace,data,reserve,state,unchanged,enable}=await fixture(t,true);
  const sessionId=randomUUID(),otherAccount=randomUUID(),otherWorkspace=randomUUID();
  await db.query("INSERT INTO account_accounts(id,enabled) VALUES ($1,true)",[otherAccount]);
  await db.query("INSERT INTO account_workspaces VALUES ($1,$2)",[otherWorkspace,otherAccount]);
  await db.query("INSERT INTO runtime_model_budget_owners VALUES ($1,$2)",[run,root]);
  await db.query("INSERT INTO runtime_action_sessions VALUES ($1,$2,$3)",[sessionId,run,{budgetOwnerId:root}]);
  await db.query("INSERT INTO runtime_action_calls VALUES ($1,1,'started',NULL,NULL),($1,2,'started',NULL,NULL)",[sessionId]);
  const phase={sessionId,phase:1,budgetOwnerId:root},next={...phase,phase:2};
  const setRoot=async(accountId:string,workspaceId:string)=>{
    await db.query("UPDATE account_resource_owners SET account_id=$1,workspace_id=$2 WHERE kind='task' AND id=$3",
      [accountId,workspaceId,root]);
  };
  await unchanged(()=>reserve({...phase,budgetOwnerId:randomUUID()}));
  await setRoot(otherAccount,otherWorkspace);
  await unchanged(()=>reserve(phase));
  // The owner row has two independent foreign keys. Reject an inconsistent pair.
  await setRoot(account,otherWorkspace);
  await unchanged(()=>reserve(phase));
  await setRoot(account,workspace);
  const first=await reserve(phase);
  await enable(false);
  await unchanged(()=>reserve(next));
  await first.recordUsage({inputTokens:3,outputTokens:2});
  await first.recordUsage({inputTokens:91,outputTokens:10});
  await enable(true);
  await unchanged(()=>reserve(phase),true);
  await reserve(next);
  const final=await state();
  assert.deepEqual(final.owners,[{execution_task_id:run,owner_id:root}]);
  assert.deepEqual(final.budgets,[{task_id:root,requests:2,input_bytes:2*data.length}]);
  assert.deepEqual(final.receipts.map(row=>[row.task_id,row.execution_task_id,row.action_session_id,row.action_phase,
    row.ordinal,row.input,row.output]),[[root,run,sessionId,1,1,3,2],[root,run,sessionId,2,2,null,null]]);
});

test("anonymous dispatch keeps the existing lease and budget rules without account tables",async t=>{
  const {db,run,data,reserve,state,unchanged}=await fixture(t,false);
  await reserve();
  await db.exec("UPDATE runtime_model_slots SET lease_until=0");
  await unchanged(()=>reserve());
  const final=await state();
  assert.deepEqual(final.budgets,[{task_id:run,requests:1,input_bytes:data.length}]);
  assert.equal(final.receipts.length,1);
});
