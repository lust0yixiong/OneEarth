import test from "node:test";
import assert from "node:assert/strict";
import {Pool,type PoolClient} from "pg";
import {advanceSession} from "./advance-session.fixture";
import {postgresTaskStore} from "./postgres-task-store";
import {readAdvanceEnforcement} from "./postgres-chat-messages";

// Faults affect only the policy transaction in this in-memory test. Let the
// engine decide the durable outcome, then consult it through a prior reader.
test("a failed cutover and a lost commit acknowledgement leave different durable policies",async t=>{
  const {pool,asReader,newThread}=await advanceSession(t);
  const url=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
  t.after(()=>{
    if(url===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;
    else process.env.ONEEARTH_RUNTIME_DATABASE_URL=url;
  });
  process.env.ONEEARTH_RUNTIME_DATABASE_URL="postgresql://memory.invalid/synthetic";
  let fault:"rollback"|"lost"|"none"="none",changes=0;
  const connection=async()=>{
    const client=await pool.connect(),query=client.query.bind(client);
    let modified=false;
    client.query=(async(sql:string,args?:unknown[])=>{
      if(modified && sql.trim()==="COMMIT"){
        modified=false;
        if(fault==="rollback")throw Error("synthetic failure before commit");
        const result=await query(sql,args);
        assert.equal(result.command,"COMMIT");
        if(fault==="lost")throw Error("synthetic lost acknowledgement");
        return result;
      }
      const result=await query(sql,args);
      if(/^UPDATE\s+runtime_advance_policy\b/iu.test(sql.trim())){
        assert.equal(result.rowCount,1);
        modified=true;changes++;
      }
      return result;
    }) as PoolClient["query"];
    return client;
  };
  t.mock.method(Pool.prototype,"connect",connection);
  t.mock.method(Pool.prototype,"query",pool.query);
  const previous=await postgresTaskStore("runtime"),owner=await postgresTaskStore("runtime","enforce");
  const thread=await newThread();
  const inspect=()=>asReader(0,()=>previous.chat.checkLegacyBranch(thread));
  try{
    await owner.chat.acquire();
    fault="rollback";
    await assert.rejects(owner.chat.persistAdvanceEnforcement(),/failure before commit/);
    assert.equal(await readAdvanceEnforcement(pool,"read"),false);
    await inspect();
    fault="lost";
    await assert.rejects(owner.chat.persistAdvanceEnforcement(),/lost acknowledgement/);
    assert.equal(await readAdvanceEnforcement(pool,"read"),true);
    await assert.rejects(inspect(),{status:409,code:"ADVANCE_REFRESH_REQUIRED"});
    fault="none";
    await owner.chat.persistAdvanceEnforcement();
    assert.equal(changes,2,"an already committed rule must not be rewritten");
  }finally{await owner.close();await previous.close();}
});
