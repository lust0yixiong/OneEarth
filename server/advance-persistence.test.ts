import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test,{type TestContext} from "node:test";
import {Pool} from "pg";
import {advanceSession} from "./advance-session.fixture";
import {postgresTaskStore} from "./postgres-task-store";
import {readAdvanceEnforcement} from "./postgres-chat-messages";
import {TaskConflict} from "./task-store";

// One in-memory backend. This checks admission decisions, not lock scheduling.
async function fixture(t:TestContext){
  const session=await advanceSession(t);
  const {pool,asReader,newThread}=session;
  const url=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
  const paused=process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED;
  t.after(()=>{
    for(const [name,value] of [["ONEEARTH_RUNTIME_DATABASE_URL",url],["ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED",paused]] as const){
      if(value===undefined)delete process.env[name];else process.env[name]=value;
    }
  });
  process.env.ONEEARTH_RUNTIME_DATABASE_URL="postgresql://memory.invalid/synthetic";
  delete process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED;
  t.mock.method(Pool.prototype,"connect",pool.connect);
  t.mock.method(Pool.prototype,"query",pool.query);
  const open=(mode?:"compat"|"enforce")=>postgresTaskStore("runtime",mode);
  const threadId=await newThread();
  const body={conversationId:threadId,turnId:randomUUID(),query:"合成输入"};
  const run=<T>(action:()=>Promise<T>)=>asReader(0,action);
  const policy=()=>readAdvanceEnforcement(pool,"read");
  return {...session,open,run,threadId,body,policy};
}

test("only the ready enforcing Chat owner can pin admission across live and reopened compatible stores",async t=>{
  const {open,run,threadId,body,policy,db,newThread}=await fixture(t);
  const old=await open(),strict=await open("enforce");
  const original=randomUUID(),prior=randomUUID();
  const input={threadId,turnId:body.turnId,fingerprint:"synthetic"};
  const refresh={status:409,code:"ADVANCE_REFRESH_REQUIRED"};
  try{
    await assert.rejects(strict.chat.persistAdvanceEnforcement());
    await old.chat.acquire();
    await assert.rejects(old.chat.persistAdvanceEnforcement());
    old.chat.release();
    assert.equal(await policy(),false);
    const directBody={...body,conversationId:await newThread()};
    await run(async()=>old.submit(original,directBody));
    await run(()=>old.chat.checkLegacyBranch(threadId));
    assert.equal((await run(()=>old.chat.admit(prior,body,4,input)))?.started,true);
    await strict.chat.acquire(async id=>{
      assert.equal(id,prior);
      await assert.rejects(strict.chat.persistAdvanceEnforcement());
      return true;
    });
    assert.equal(await policy(),false);
    await strict.chat.persistAdvanceEnforcement();
    await strict.chat.persistAdvanceEnforcement();
    assert.equal(await policy(),true);
    strict.chat.release();
    await assert.rejects(strict.chat.persistAdvanceEnforcement());
    assert.equal((await run(()=>old.chat.admit(prior,body,4,input)))?.started,false);
    assert.equal(await run(()=>old.chat.promote(prior)),true);
    const denied=randomUUID();
    for(const store of [old,await open("compat"),await open()]){
      try{
        await assert.rejects(run(()=>store.chat.checkLegacyBranch(threadId)),refresh);
        await assert.rejects(run(()=>store.chat.admit(denied,body,0,input)),refresh);
        await assert.rejects(run(async()=>store.submit(denied,body,{handoff:true})),refresh);
        assert.equal((await run(async()=>store.submit(original,directBody))).id,original);
        await assert.rejects(run(async()=>store.submit(original,{...directBody,query:"异包"})),TaskConflict);
        assert.equal(await store.get(denied),undefined);
      }finally{if(store!==old)await store.close();}
    }
    process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED="false";
    await assert.rejects(run(async()=>old.submit(denied,body)),{status:503,code:"RUNTIME_FRESH_ADMISSION_PAUSED"});
    await assert.rejects(run(()=>old.chat.admit(denied,body,4,input)),{status:503,code:"RUNTIME_FRESH_ADMISSION_PAUSED"});
    assert.equal((await db.query("SELECT 1 FROM account_resource_owners WHERE kind='task' AND id=$1",[denied])).rows.length,0);
    assert.equal(await policy(),true);
  }finally{await strict.close();await old.close();}
});

test("losing the actual Chat session lock prevents the irreversible policy write",async t=>{
  const {open,policy,db}=await fixture(t);
  const strict=await open("enforce");
  try{
    await strict.chat.acquire();
    assert.deepEqual((await db.query("SELECT pg_advisory_unlock(7142531) AS unlocked")).rows,[{unlocked:true}]);
    await assert.rejects(strict.chat.persistAdvanceEnforcement(),/单活/);
    assert.equal(await policy(),false);
  }finally{await strict.close();}
});

test("an existing empty policy table is neither reseeded nor accepted by old writers",async t=>{
  const {open,run,threadId,body,policy,db}=await fixture(t);
  const old=await open(),strict=await open("enforce");
  try{
    await strict.chat.acquire();
    // Shadow the singleton on this one PGlite backend; do not clear the real row.
    await db.exec("CREATE TEMP TABLE runtime_advance_policy(singleton boolean PRIMARY KEY CHECK(singleton),enforced boolean NOT NULL)");
    await assert.rejects(open(),/推进策略/);
    await assert.rejects(open("enforce"),/推进策略/);
    await assert.rejects(policy(),/推进策略/);
    await assert.rejects(strict.chat.persistAdvanceEnforcement(),/推进策略/);
    const id=randomUUID();
    await assert.rejects(run(()=>old.chat.checkLegacyBranch(threadId)),/推进策略/);
    await assert.rejects(run(()=>old.chat.admit(id,body,4,{threadId,turnId:body.turnId,fingerprint:"synthetic"})),/推进策略/);
    await assert.rejects(run(async()=>old.submit(id,body)),/推进策略/);
    assert.equal((await db.query("SELECT * FROM runtime_advance_policy")).rows.length,0);
    assert.equal((await db.query("SELECT 1 FROM account_resource_owners WHERE kind='task' AND id=$1",[id])).rows.length,0);
    assert.equal(await old.get(id),undefined);
  }finally{await strict.close();await old.close();}
});
