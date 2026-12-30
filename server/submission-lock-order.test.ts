import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {Pool,type PoolClient} from "pg";
import {advanceSession} from "./advance-session.fixture";
import {postgresTaskStore} from "./postgres-task-store";
import {accountRequest} from "./account-ownership";
import {TaskConflict} from "./task-store";

// Record completed lock calls, not simulated waits. The single local engine
// cannot establish a PostgreSQL deadlock or the absence of one.
test("account Chat, direct tasks and operations serialize the same ID after the owner checks",{timeout:25000},async t=>{
  const {pool,db,newThread,asReader,principal}=await advanceSession(t);
  const prior=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
  process.env.ONEEARTH_RUNTIME_DATABASE_URL="postgresql://memory.invalid/synthetic";
  t.after(()=>{if(prior===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=prior;});
  let locks:string[]=[];
  const traced=async()=>{
    const client=await pool.connect();
    const original=client.query.bind(client);
    const query=async(sql:string,args?:unknown[])=>{
      const result=await original(sql,args);
      if(sql.includes("pg_advisory_xact_lock(7142532)"))locks.push("chat");
      if(/^SELECT a\.id FROM account_accounts a JOIN account_workspaces .*FOR UPDATE OF a/u.test(sql))locks.push("account");
      if(sql.includes("7142592"))locks.push(String(args?.[0]).split(":")[0]);
      if(sql.includes("7142530"))locks.push("submission");
      return result;
    };
    client.query=query as PoolClient["query"];
    return client;
  };
  t.mock.method(Pool.prototype,"connect",traced);
  t.mock.method(Pool.prototype,"query",pool.query);
  const store=await postgresTaskStore("runtime");
  try{
    const conversationId=await newThread(),id=randomUUID(),operationId=randomUUID();
    const body={conversationId,turnId:randomUUID(),question:"合成问题"};
    const chat=()=>asReader(0,()=>store.chat.admit(id,body,4));
    const direct=()=>asReader(1,async()=>store.submit(id,body));
    const op=(value:string)=>asReader(1,()=>store.operations.create({operationId:value,conversationId,kind:"discover-materials",input:{}}));
    const sequence=["account","conversation","task","submission"];
    locks=[];
    assert.equal((await chat())?.started,true);
    const chatLocks=locks;
    locks=[];
    assert.equal((await direct()).id,id);
    const directLocks=locks;
    locks=[];
    assert.equal((await op(operationId)).operationId,operationId);
    const operationLocks=locks;
    t.diagnostic(JSON.stringify({chatLocks,directLocks,operationLocks}));
    assert.deepEqual(operationLocks,sequence);
    assert.deepEqual(directLocks,sequence);
    assert.deepEqual(chatLocks,["chat",...sequence]);
    await assert.rejects(asReader(1,async()=>store.submit(id,{...body,question:"不同输入"})),TaskConflict);
    await assert.rejects(op(id),TaskConflict);
    assert.equal((await chat())?.started,false);
    assert.equal((await db.query("SELECT 1 FROM runtime_chat_messages WHERE id=$1",[id])).rows.length,1);
    assert.equal((await db.query("SELECT 1 FROM runtime_tasks WHERE id=$1",[id])).rows.length,0);
    assert.equal((await db.query("SELECT 1 FROM runtime_operations WHERE operation_id=$1",[operationId])).rows.length,1);
    const other={accountId:randomUUID(),workspaceId:randomUUID()},sessionHash=randomUUID(),otherThread=randomUUID();
    await db.query("INSERT INTO account_accounts(id) VALUES($1)",[other.accountId]);
    await db.query("INSERT INTO account_workspaces(id,account_id) VALUES($1,$2)",[other.workspaceId,other.accountId]);
    await db.query("INSERT INTO account_sessions(hash,account_id,expires_at,active_until) VALUES($1,$2,$3,$3)",
      [sessionHash,other.accountId,Date.now()+60000]);
    locks=[];
    await assert.rejects(accountRequest.run({principal:other,sessionHash},
      ()=>store.chat.admit(id,{...body,conversationId:otherThread},4)),{status:404});
    assert.deepEqual(locks,["chat","account","conversation","task"]);
    assert.equal((await db.query("SELECT 1 FROM account_resource_owners WHERE id=$1",[otherThread])).rows.length,0);
    await db.query("UPDATE account_accounts SET enabled=false WHERE id=$1",[principal.accountId]);
    locks=[];
    await assert.rejects(chat(),{status:403});
    assert.equal(locks.includes("submission"),false);
  }finally{await store.close();}
});
