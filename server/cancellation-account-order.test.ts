import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createRequire} from "node:module";
import test from "node:test";
import {PGlite} from "@electric-sql/pglite";
import type {TaskStore} from "./task-store";

// A single in-memory engine. Change just the account flag between SQL
// statements. This probes the final decision, not a real concurrent lock wait.
test("cancellation checks the current owner after taking the task lock",async t=>{
  const previous=process.env.ONEEARTH_ACCOUNTS_ENABLED;
  process.env.ONEEARTH_ACCOUNTS_ENABLED="1";
  t.after(()=>{if(previous===undefined)delete process.env.ONEEARTH_ACCOUNTS_ENABLED;else process.env.ONEEARTH_ACCOUNTS_ENABLED=previous;});
  const engine=new PGlite();
  const id=randomUUID(),account=randomUUID(),workspace=randomUUID();
  let pending=false,changed=false,bindings=0,busy=false,skipped=0;
  const query=async(sql:string,args:unknown[]=[])=>{
    // Simulate a busy account by skipping it only for non-blocking locking reads.
    if(busy&&/FOR\s+SHARE\b[\s\S]*SKIP\s+LOCKED/i.test(sql)){
      skipped++;
      return {rows:[],rowCount:0,command:"SELECT"};
    }
    const res=!args.length&&/;\s*\S/u.test(sql)?(await engine.exec(sql)).at(-1)!:await engine.query(sql,args);
    if(pending && /\bFROM\s+runtime_tasks\b/i.test(sql) && /FOR\s+UPDATE/.test(sql) && args[0]===id){
      assert.equal(res.rows.length,1);
      pending=false;changed=true;
      await engine.query("UPDATE account_accounts SET enabled=false WHERE id=$1",[account]);
    }
    return {...res,rowCount:res.affectedRows||res.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}}),end:async()=>{}};
  const req=createRequire(import.meta.url),target=req.resolve("./product-database.ts");
  const api=req(target),cached=req.cache[target]!;
  cached.exports={...api,productDatabase(name:string){assert.equal(name,"RUNTIME");bindings++;return pool;}};
  t.after(async()=>{cached.exports=api;await engine.close();});
  const {postgresTaskStore}=req("./postgres-task-store.ts");
  const store:TaskStore=await postgresTaskStore("runtime");
  assert.equal(bindings,1);
  await query("INSERT INTO account_accounts(id) VALUES($1)",[account]);
  await query("INSERT INTO account_workspaces(id,account_id) VALUES($1,$2)",[workspace,account]);
  await query("INSERT INTO account_resource_owners(kind,id,account_id,workspace_id) VALUES('task',$1,$2,$3)",[id,account,workspace]);
  await query("INSERT INTO runtime_tasks(id,body,fingerprint,status,created,updated) VALUES ($1,'{}','synthetic','cancelled',1,1)",[id]);
  await query("INSERT INTO runtime_steps(id,checkpoint) VALUES ($1,$2)",[id,{kind:"runtime-turn-step.v1",delegations:[]}]);
  const attempt=()=>store.cancelStep!(id,{reconciled:false,checks:[]},{cancelCheck:true});
  const snapshot=async()=>({checkpoint:await store.step!(id),events:(await query("SELECT seq,payload FROM runtime_events WHERE id=$1 ORDER BY seq",[id])).rows});
  const before=await snapshot();
  pending=true;
  const accepted=await attempt();
  assert(changed,"controlled transition must run after locking the original task");
  assert.equal(accepted,false,"an account disabled since the initial selection cannot continue cancellation");
  assert.deepEqual(await snapshot(),before);
  assert.equal(await attempt(),false);
  await query("UPDATE account_accounts SET enabled=true WHERE id=$1",[account]);
  assert.equal(await attempt(),true);
  const after=await snapshot();
  assert.equal(after.events.length,1);
  assert.deepEqual(after.checkpoint?.cancellation,{reconciled:false,checks:[]});
  busy=true;
  assert.equal(await attempt(),false);
  assert.equal(skipped,1);
  assert.deepEqual(await snapshot(),after);
  for(const kind of ["observation-check-step.v1","observation-research-step.v1"]){
    await query("UPDATE runtime_steps SET checkpoint=$2 WHERE id=$1",[id,{kind,phase:"submit",initialSent:true}]);
    const binding={taskId:randomUUID(),contextId:randomUUID()};
    assert.equal(await store.cancelStep!(id,{binding}),true,"a late observation binding must survive unrelated account contention");
    assert.deepEqual((await store.step!(id))?.cancellation,{binding});
    assert.equal(skipped,1);
    await query("UPDATE account_accounts SET enabled=false WHERE id=$1",[account]);
    assert.equal(await store.cancelStep!(id,{reconciled:true}),false);
    assert.deepEqual((await store.step!(id))?.cancellation,{binding});
    await query("UPDATE account_accounts SET enabled=true WHERE id=$1",[account]);
  }
  await store.close();
});
