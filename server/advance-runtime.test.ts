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
import {Pool} from "pg";
import {advanceSession} from "./advance-session.fixture";
import {createRuntimeApi} from "./runtime-api-service";
import {accountStore} from "./account-store";
import {request} from "./advance-request.fixture";
import {emptyFilters} from "../src/domain/spatial";
import {workspaceHeader} from "../src/domain/account-session";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";

// Run the complete business router without a listening socket. Pool transport
// and the provider are local substitutes. Account authentication is real.
test("runtime assembly authenticates before enforcing and accepts a proved first turn once",{timeout:35000},async t=>{
  const state=mkdtempSync(join(tmpdir(),"oe-advance-"));
  const {pool,db}=await advanceSession(t);
  t.mock.method(Pool.prototype,"connect",pool.connect);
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
  const api=await createRuntimeApi(state,{advanceMode:"enforce"});
  try{
    const app=express();app.use(api.business);
    const accounts=await accountStore(pool);
    const invitation=await accounts.issueInvite({expiresAt:Date.now()+60000,actorId:"synthetic-admin"});
    const session=await accounts.redeem(invitation.code,"127.0.0.1");
    const access=randomBytes(32).toString("hex");
    const headers={cookie:"oneearth_session="+session.token,[workspaceHeader]:session.principal.workspaceId,
      [workspaceDiscoveryAccessHeader]:access};
    const threadId=randomUUID(),runId=randomUUID(),turnId=randomUUID();
    const base="/api/workspaces/"+threadId;
    const get=(path:string)=>request(app,"GET",path,undefined,headers);
    const initial=await get(base+"/research-state");assert.equal(initial.status,200);
    const wire=(extra:object={})=>({threadId,runId,protocolVersion:"1.0",state:{},context:[],tools:[],
      messages:[{role:"user",id:turnId,content:"请解释赤道。"}],forwardedProps:{oneearth:{version:1,submission:{
        context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",
          camera:{center:[0,0],zoom:1,reason:"fixture"}},
        config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},...extra,
      }}}});
    const post=(input:unknown,h:Record<string,string>=headers)=>request(app,"POST","/api/ag-ui",input,h);
    assert.equal((await post(wire(),{})).status,401);
    assert.equal((await post(wire(),{...headers,[workspaceHeader]:randomUUID()})).status,403);
    const denied=await post(wire());
    assert.equal(denied.status,409);
    assert.equal(JSON.parse(denied.body).code,"ADVANCE_REFRESH_REQUIRED");
    const counts=async()=>(await db.query(`SELECT
      (SELECT count(*)::int FROM runtime_advance_acceptances WHERE run_id=$1) AS admitted,
      (SELECT count(*)::int FROM account_resource_owners WHERE kind='task' AND id=$1) AS owned,
      (SELECT count(*)::int FROM runtime_model_request_receipts WHERE execution_task_id=$1) AS charged`,[runId])).rows[0];
    assert.deepEqual(await counts(),{admitted:0,owned:0,charged:0});
    assert.equal(calls,0);
    const current=await get(base+"/advance");
    assert.equal(current.status,200);
    const {advanceProof,identityVersion}=JSON.parse(current.body);
    assert.equal(advanceProof.version,"0");
    const fresh=wire({advanceProof,identityVersion});
    const accepted=await post(fresh);
    assert.equal(accepted.status,200);
    assert(accepted.body.includes("RUN_FINISHED"));
    const replay=await post(fresh);
    assert.equal(replay.status,409);
    assert.equal(JSON.parse(replay.body).code,"RUN_ALREADY_ACCEPTED");
    assert.deepEqual(await counts(),{admitted:1,owned:1,charged:1});
    assert.equal(calls,1);
  }finally{await api.close();}
});
