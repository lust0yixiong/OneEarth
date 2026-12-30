import assert from "node:assert/strict";
import test from "node:test";
import {Pool,type PoolClient} from "pg";
import {advanceSession} from "./advance-session.fixture";
import {postgresTaskStore} from "./postgres-task-store";
import {readAdvanceEnforcement} from "./postgres-chat-messages";

// Single engine. Sample the effective limit at the actual policy row lock.
// Inject lock_not_available here to verify rollback, not wall-clock timing.
test("cutover caps only its own lock wait, preserves shorter limits and leaves the policy unchanged on timeout",async t=>{
  const {pool,db}=await advanceSession(t);
  const saved=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
  t.after(()=>{
    if(saved===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;
    else process.env.ONEEARTH_RUNTIME_DATABASE_URL=saved;
  });
  process.env.ONEEARTH_RUNTIME_DATABASE_URL="postgresql://memory.invalid/synthetic";
  const inspect="SELECT setting::int AS ms FROM pg_catalog.pg_settings WHERE name='lock_timeout' AND unit='ms'";
  const sessionLimit=async()=>Number((await db.query(inspect)).rows[0].ms);
  const observed:number[]=[];
  let fail=true;
  const connect=async()=>{
    const client=await pool.connect(),query=client.query.bind(client);
    client.query=(async(sql:string,args?:unknown[])=>{
      if(sql.includes("FROM runtime_advance_policy") && sql.includes("FOR UPDATE")){
        observed.push(Number((await query(inspect)).rows[0].ms));
        if(fail)throw Object.assign(new Error("fixture: lock timeout"),{code:"55P03"});
      }
      return query(sql,args);
    }) as PoolClient["query"];
    return client;
  };
  t.mock.method(Pool.prototype,"connect",connect);
  t.mock.method(Pool.prototype,"query",pool.query);
  const store=await postgresTaskStore("runtime","enforce");
  try{
    await store.chat.acquire();
    for(const ms of [0,300,5000,5500,60000]){
      await db.exec("SET lock_timeout="+ms);
      await assert.rejects(store.chat.persistAdvanceEnforcement(),{code:"55P03"});
      assert.equal(await sessionLimit(),ms);
      assert.equal(await readAdvanceEnforcement(pool,"read"),false);
    }
    fail=false;
    await store.chat.persistAdvanceEnforcement();
    assert.equal(await readAdvanceEnforcement(pool,"read"),true);
    assert.equal(await sessionLimit(),60000);
    assert.deepEqual(observed,[5000,300,5000,5000,5000,5000]);
  }finally{await store.close();}
});
