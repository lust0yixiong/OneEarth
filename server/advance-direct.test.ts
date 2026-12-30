import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {Pool} from "pg";
import {advanceSession} from "./advance-session.fixture";
import {postgresTaskStore} from "./postgres-task-store";
import {TaskConflict} from "./task-store";
import {readAgUiInput} from "./ag-ui-input";
import {emptyFilters} from "../src/domain/spatial";

test("a strict runtime store only replays direct tasks and retains a previously admitted Chat handoff",{timeout:20000},async t=>{
  const {pool,db,asReader,newThread,principal}=await advanceSession(t);
  const url=process.env.ONEEARTH_RUNTIME_DATABASE_URL,paused=process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED;
  t.after(()=>{
    for(const [name,value] of [["ONEEARTH_RUNTIME_DATABASE_URL",url],["ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED",paused]] as const)
      if(value===undefined)delete process.env[name];else process.env[name]=value;
  });
  process.env.ONEEARTH_RUNTIME_DATABASE_URL="postgresql://memory.invalid/synthetic";
  delete process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED;
  t.mock.method(Pool.prototype,"connect",pool.connect);
  t.mock.method(Pool.prototype,"query",pool.query);
  const legacy=await postgresTaskStore("runtime");
  const original=randomUUID(),denied=randomUUID(),admitted=randomUUID();
  const body={conversationId:await newThread(),turnId:randomUUID(),question:"合成任务"};
  const threadId=await newThread(),turnId=randomUUID();
  const input=readAgUiInput({threadId,runId:admitted,protocolVersion:"1.0",state:{},context:[],tools:[],
    messages:[{role:"user",id:turnId,content:"合成任务"}],forwardedProps:{oneearth:{version:1,submission:{
      context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",
        camera:{center:[0,0],zoom:1,reason:"fixture"}},config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},
    }}}});
  try{
    assert.equal((await asReader(0,async()=>legacy.submit(original,body))).id,original);
    const saved=await asReader(0,()=>legacy.chat.admit(admitted,input.body,4,{turnId,threadId,fingerprint:input.fingerprint}));
    assert.equal(saved?.started,true);
  }finally{await legacy.close();}
  const current=await postgresTaskStore("runtime","enforce");
  try{
    const proposed={...body,turnId:randomUUID(),handoff:true};
    const submit=()=>asReader(1,async()=>current.submit(denied,proposed,{handoff:true}));
    await assert.rejects(submit(),{status:409,code:"ADVANCE_REFRESH_REQUIRED"});
    process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED="false";
    await assert.rejects(submit(),{status:503,code:"RUNTIME_FRESH_ADMISSION_PAUSED"});
    assert.equal(await current.get(denied),undefined);
    assert.equal((await db.query("SELECT 1 FROM account_resource_owners WHERE kind='task' AND id=$1",[denied])).rows.length,0);
    const replay=()=>asReader(1,async()=>current.submit(original,body));
    assert.equal((await replay()).id,original);
    await assert.rejects(asReader(1,async()=>current.submit(original,{...body,question:"不同问题"})),TaskConflict);
    // Only the private queue callback can continue an accepted planning record.
    assert.equal(await asReader(1,()=>current.chat.promote(admitted)),true);
    assert.equal(await asReader(1,()=>current.chat.promote(admitted)),false);
    assert.equal((await current.get(admitted))?.status,"queued");
    assert.equal((await db.query("SELECT * FROM runtime_tasks")).rows.length,2);
    assert.equal((await db.query("SELECT 1 FROM runtime_advance_acceptances WHERE run_id=$1",[admitted])).rows.length,1);
    await db.query("UPDATE account_accounts SET enabled=false WHERE id=$1",[principal.accountId]);
    await assert.rejects(replay(),{status:403});
  }finally{await current.close();}
});
