import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes,randomUUID} from "node:crypto";
import https from "node:https";
import {EventEmitter} from "node:events";
import {Readable} from "node:stream";
import express from "express";
import {Pool,type PoolClient} from "pg";
import {advanceSession} from "./advance-session.fixture";
import {createRuntimeApi} from "./runtime-api-service";
import {accountStore} from "./account-store";
import {request} from "./advance-request.fixture";
import {emptyFilters} from "../src/domain/spatial";
import {workspaceHeader} from "../src/domain/account-session";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";

// Run the complete business router without a listening socket. Pool transport
// and the provider are local substitutes. Account authentication is real.
test("only an explicit successful cutover makes the proof rule survive runtime reconstruction",{timeout:45000},async t=>{
  const state=mkdtempSync(join(tmpdir(),"oe-advance-"));
  const {pool,db}=await advanceSession(t);
  // PGlite provides one physical session. Observe the real API's owner
  // releases before emulating session teardown between successive instances.
  const owners:{key:string;released:boolean;destroyed:boolean}[]=[];
  let loseChat=false;
  const connect=async()=>{
    const client=await pool.connect(),query=client.query.bind(client),release=client.release.bind(client);
    let owner:typeof owners[number]|undefined;
    client.query=(async(sql:string,args?:unknown[])=>{
      const chat=sql.includes("pg_try_advisory_lock(7142531)");
      const web=sql.includes("pg_try_advisory_lock($1::bigint)")&&sql.includes("AS locked");
      if(chat&&loseChat){loseChat=false;return {rows:[{acquired:false}],rowCount:1};}
      const result=await query(sql,args);
      if(chat||web){
        assert.equal(result.rows[0][chat?"acquired":"locked"],true);
        owner={key:chat?"7142531":String(args?.[0]),released:false,destroyed:false};
        owners.push(owner);
      }
      return result;
    }) as PoolClient["query"];
    client.release=value=>{
      if(owner){
        assert(!owner.released);
        owner.released=true;
        owner.destroyed=value===true;
      }
      return release(value);
    };
    return client;
  };
  t.mock.method(Pool.prototype,"connect",connect);
  t.mock.method(Pool.prototype,"query",pool.query);
  const overrides={ONEEARTH_RUNTIME_DATABASE_URL:"postgresql://memory.invalid/synthetic",
    ONEEARTH_EXECUTOR_LOOP_ENABLED:"true",ONEEARTH_ACTION_ADMISSION_ENABLED:"true",DEEPSEEK_API_KEY:"SYNTHETIC_ONLY"};
  const saved=new Map(Object.keys(overrides).map(k=>[k,process.env[k]]));
  Object.assign(process.env,overrides);
  t.after(()=>{
    for(const [k,v] of saved)if(v===undefined)delete process.env[k];else process.env[k]=v;
    rmSync(state,{recursive:true});
  });
  let calls=0;
  t.mock.method(https,"request",(_options:unknown,receive:(data:Readable)=>void)=>Object.assign(new EventEmitter(),{
    destroy(){},end(){
      calls++;
      const frame={type:"response.completed",sequence_number:1,response:{status:"completed",
        output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({kind:"answer",message:"赤道分隔南北半球。"})}]}],
        usage:{input_tokens:17,output_tokens:4,total_tokens:21}}};
      const reply=Object.assign(Readable.from([Buffer.from("data: "+JSON.stringify(frame)+"\n\n")]),
        {statusCode:200,headers:{"content-type":"text/event-stream"}});
      queueMicrotask(()=>receive(reply));
    },
  }));
  type Options=NonNullable<Parameters<typeof createRuntimeApi>[1]>;
  const accounts=await accountStore(pool);
  const invitation=await accounts.issueInvite({expiresAt:Date.now()+90000,actorId:"synthetic-admin"});
  const user=await accounts.redeem(invitation.code,"127.0.0.1");
  const threadId=randomUUID(),base="/api/workspaces/"+threadId;
  const headers={cookie:"oneearth_session="+user.token,[workspaceHeader]:user.principal.workspaceId};
  const packet=()=>({id:randomUUID(),turn:randomUUID(),key:randomBytes(32).toString("hex")});
  const old=packet(),denied=packet(),next=packet();
  const wire=(r:ReturnType<typeof packet>,fields:object={})=>({
    threadId,runId:r.id,protocolVersion:"1.0",state:{},context:[],tools:[],
    messages:[{role:"user",id:r.turn,content:"请解释赤道。"}],forwardedProps:{oneearth:{version:1,submission:{
      context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",
        camera:{center:[0,0],zoom:1,reason:"fixture"}},
      config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},...fields,
    }}},
  });
  const source={previousTaskId:old.id,discoveryRunReference:{runId:old.id,accessKey:old.key}};
  async function released(chatExpected:boolean){
    assert.equal(owners.length,chatExpected?2:1);
    assert.equal(owners.filter(row=>row.key==="7142531"&&row.destroyed).length,Number(chatExpected));
    for(const row of owners){
      assert(row.released);
      const result=await db.query("SELECT pg_advisory_unlock($1::bigint) ok",[row.key]);
      assert.equal(result.rows[0].ok,true);
    }
    owners.length=0;
    assert.equal((await db.query("SELECT 1 FROM pg_locks WHERE locktype='advisory' AND pid=pg_backend_pid()")).rows.length,0);
  }
  async function boot(options:Options|undefined,work:(app:express.Express)=>Promise<void>){
    const api=await createRuntimeApi(state,options);
    try{
      const app=express();app.use(api.business);
      await work(app);
    }finally{await api.close();}
    await released(true);
  }
  const post=(app:express.Express,r:ReturnType<typeof packet>,fields:object={})=>
    request(app,"POST","/api/ag-ui",wire(r,fields),{...headers,[workspaceDiscoveryAccessHeader]:r.key});
  const code=(response:Awaited<ReturnType<typeof post>>,expected:string)=>{
    assert.equal(response.status,409,expected);
    assert.equal(JSON.parse(response.body).code,expected);
  };
  async function afterCutover(app:express.Express){
    const before=calls;
    code(await post(app,old),"RUN_ALREADY_ACCEPTED");
    code(await post(app,denied,source),"ADVANCE_REFRESH_REQUIRED");
    const refused=await db.query(`SELECT 1 FROM runtime_advance_acceptances WHERE run_id=$1
      UNION ALL SELECT 1 FROM runtime_chat_messages WHERE id=$1
      UNION ALL SELECT 1 FROM account_resource_owners WHERE id=$1 AND kind='task'
      UNION ALL SELECT 1 FROM runtime_model_request_receipts WHERE execution_task_id=$1`,[denied.id]);
    assert.equal(refused.rows.length,0);assert.equal(calls,before);
  }
  const persist:Options={advanceMode:"enforce",persistAdvanceEnforcement:true};
  await boot({advanceMode:"enforce"},async app=>{
    assert.equal((await request(app,"GET",base+"/research-state",undefined,headers)).status,200);
    code(await post(app,denied),"ADVANCE_REFRESH_REQUIRED");
  });
  loseChat=true;
  await assert.rejects(createRuntimeApi(state,persist),/已有 Chat 接收进程/);
  assert(!loseChat);
  await released(false);
  await boot(undefined,async app=>{
    const first=await post(app,old);
    assert.equal(first.status,200);
    assert(first.body.includes("RUN_FINISHED"));assert.equal(calls,1);
  });
  await boot(persist,afterCutover);
  await boot(undefined,afterCutover);
  await boot({advanceMode:"compat"},async app=>{
    await afterCutover(app);
    const head=await request(app,"GET",base+"/advance?previousTaskId="+old.id,undefined,
      {...headers,[workspaceDiscoveryAccessHeader]:old.key});
    assert.equal(head.status,200);
    const {advanceProof,identityVersion,effectiveParent}=JSON.parse(head.body);
    assert.equal(effectiveParent,old.id);
    assert.equal(advanceProof.version,"2");
    const proved=await post(app,next,{...source,advanceProof,identityVersion});
    assert.equal(proved.status,200);assert(proved.body.includes("RUN_FINISHED"));
    assert.equal(calls,2);
  });
  const rows=await db.query(`SELECT a.run_id,a.fingerprint_version,b.requests,r.execution_task_id FROM runtime_advance_acceptances a
      JOIN runtime_model_budgets b ON a.run_id=b.task_id JOIN runtime_model_request_receipts r ON r.task_id=b.task_id
      ORDER BY a.fingerprint_version`);
  assert.deepEqual(rows.rows,[old,next].map((p,i)=>({run_id:p.id,fingerprint_version:i+1,requests:1,execution_task_id:p.id})));
  assert.equal((await db.query("SELECT 1 FROM runtime_model_slots WHERE owner IS NOT NULL")).rows.length,0);
  assert.equal((await db.query("SELECT 1 FROM runtime_chat_messages WHERE status='planning'")).rows.length,0);
});
