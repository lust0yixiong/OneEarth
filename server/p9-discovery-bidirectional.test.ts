import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID,createHash} from "node:crypto";
import {startPgCluster,stopOwnedPgClusters} from "../scripts/testing/pg-test-cluster.mjs";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";
import express from "express";
import {Pool} from "pg";
import {postgresTaskStore} from "./postgres-task-store";
import {discoveryA2aStore} from "./discovery-a2a-store";
import {discoveryA2aRouter} from "./discovery-a2a-server";
import {discoveryConfiguration} from "./discovery-config";
import {discoveryInput} from "./discovery-input";
import {workTasks} from "./task-store";
import {runtimeWebToolStore} from "./runtime-web-tool-store";
import {runtimeWebToolChannel} from "./runtime-web-tool-router";
import {discoveryWebTools} from "./discovery-web-tools";
import {researchExecutor} from "./research-executor";
import {TaskCancelled} from "./task-cancellation";
import {webToolPath,type WebToolCall} from "./web-tool-contract";
import {accessGuard,ipv4LoopbackOnly} from "./access";
import {emptyFilters} from "../src/domain/spatial";
import type {DiscoveryInput} from "./discovery-contract";
import type {DiscoveryBinding} from "./discovery-a2a-client";

const pgBin=process.env.ONEEARTH_A2A_TEST_PG_BIN;
const operation={kind:"search" as const,provider:"Bing" as const,query:"fixed NOAA wind dataset"};
function latch(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {promise,resolve};}
async function until(check:()=>boolean|Promise<boolean>){
  const deadline=Date.now()+8000;
  while(!await check()){assert.ok(Date.now()<deadline,"P9 fixed fixture timed out");await delay(15);}
}
test("P9 fixed upstream connects actual runtime and discovery bidirectionally with one owned PostgreSQL cluster",
  {skip:!pgBin&&"set ONEEARTH_A2A_TEST_PG_BIN for the dedicated P9 integration",timeout:60000},async t=>{
  assert.ok(pgBin);
  const directory=mkdtempSync(join(tmpdir(),"p9-"));
  const previous={...process.env},originalFetch=globalThis.fetch;
  const closers:(()=>Promise<unknown>)[]=[];
  async function listen(app:express.Express){
    const server=app.listen(0,"127.0.0.1");
    await once(server,"listening");
    closers.push(()=>new Promise<void>((resolve,reject)=>{
      server.close(error=>error?reject(error):resolve());
      server.closeAllConnections();
    }));
    const address=server.address();
    assert.ok(address&&typeof address!=="string");
    return "http://127.0.0.1:"+address.port;
  }
  t.after(async()=>{
    try{
      const errors:unknown[]=[];
      for(const close of closers.reverse())try{await close();}catch(error){errors.push(error);}
      assert.deepEqual(errors,[],"all owned P9 resources must close");
    }
    finally{
      globalThis.fetch=originalFetch;
      for(const key of Object.keys(process.env))if(!(key in previous))delete process.env[key];
      Object.assign(process.env,previous);
      stopOwnedPgClusters(pgBin,previous,directory);
      rmSync(directory,{recursive:true,force:true});
    }
  });
  const cluster=await startPgCluster(pgBin,directory,previous);
  assert.ok(cluster);
  const runtimeUrl=cluster.database().url,discoveryUrl=cluster.database().url;
  process.env.ONEEARTH_RUNTIME_DATABASE_URL=runtimeUrl;
  process.env.ONEEARTH_DISCOVERY_DATABASE_URL=discoveryUrl;
  process.env.ONEEARTH_DISCOVERY_PROTOCOL="a2a";
  process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN="p9-fixed-recovery-only";
  const runtime=await postgresTaskStore("runtime");
  closers.push(()=>Promise.resolve(runtime.close()));
  const discovery=await postgresTaskStore("discovery");
  closers.push(()=>Promise.resolve(discovery.close()));
  const runtimeSql=new Pool({connectionString:runtimeUrl}),discoverySql=new Pool({connectionString:discoveryUrl});
  closers.push(()=>runtimeSql.end(),()=>discoverySql.end());
  const authority=await runtimeWebToolStore();closers.push(()=>authority.close());
  const delegations=await discoveryA2aStore(discoverySql);
  const configuration=discoveryConfiguration({ONEEARTH_DISCOVERY_CHAT_MODEL:JSON.stringify({executor:"codex",model:"deepseek-flash",provider:"deepseek"}),DEEPSEEK_API_KEY:"p9-fixture-not-a-key"});
  assert.equal(configuration.kind,"configured");
  const prepare=discoveryInput(discovery,configuration,delegations);
  type Control={gate:ReturnType<typeof latch>;publish:ReturnType<typeof latch>;toolDone:boolean;executions:number;aborts:number;callbackLost:boolean;lostAt?:number;acceptanceLost:boolean;requests:string[];callbackStatuses:number[];clientCalls:WebToolCall[];binding?:DiscoveryBinding;grant?:string;call?:WebToolCall;workerRuns:number;messageId:string};
  const controls=new Map<string,Control>();let current:Control;
  const channel=await runtimeWebToolChannel(authority,{capacity:1,pollMs:10,run:async(_operation,signal)=>{
    const control=current;control.executions++;
    signal.addEventListener("abort",()=>control.aborts++,{once:true});
    await control.gate.promise;
    return {hits:[{url:"https://fixed.example.test/wind",title:"Fixed wind dataset",snippet:"Controlled wind measurement"}]};
  }});closers.push(()=>channel.close());
  const runtimeApp=express();
  runtimeApp.use(webToolPath,express.json(),(req,res,next)=>{
    const control=[...controls.values()].find(c=>c.messageId===req.body?.messageId);
    if(control){
      const fromClient=!req.get("x-p9-probe");
      if(fromClient){
        control.clientCalls.push(structuredClone(req.body));
        control.call??=control.clientCalls[0];
      }
      const send=res.json.bind(res);
      res.json=((value:unknown)=>{control.callbackStatuses.push(res.statusCode);
        if(fromClient&&control.callbackLost&&res.statusCode===202){control.callbackLost=false;control.lostAt=control.clientCalls.length;req.socket.destroy();return res;}
        return send(value);
      }) as typeof res.json;
    }next();
  });runtimeApp.all(webToolPath,ipv4LoopbackOnly,accessGuard(),channel.router);
  const runtimeOrigin=await listen(runtimeApp);
  const discoveryApp=express();
  discoveryApp.use(express.json({type:["application/json","application/a2a+json"]}));
  discoveryApp.use((req,res,next)=>{
    if(req.path==="/message:send"){
      const control=controls.get(req.body?.message?.messageId);
      if(control){control.requests.push(JSON.stringify(req.body));control.grant=req.body.message.parts[0].data.input.runtimeWebToolGrant;
        const send=res.json.bind(res);res.json=((value:unknown)=>{
          if(control.acceptanceLost&&res.statusCode===200){control.acceptanceLost=false;req.socket.destroy();return res;}return send(value);
        }) as typeof res.json;
      }
    }next();
  });
  discoveryApp.use(discoveryA2aRouter(delegations,prepare.a2a));
  const discoveryOrigin=await listen(discoveryApp);
  process.env.ONEEARTH_DISCOVERY_URL=discoveryOrigin;
  globalThis.fetch=(async(input,init)=>{
    const url=new URL(input instanceof Request?input.url:String(input));
    assert.ok([runtimeOrigin,discoveryOrigin].includes(url.origin),"P9 forbids external HTTP: "+url.origin);
    return originalFetch(input,init);
  }) as typeof fetch;
  const stop=await workTasks(discovery,async({id,body}:{id:string;body:DiscoveryInput},signal)=>{
    const row=(await discoverySql.query("SELECT task_id,message_id FROM discovery_a2a_delegations WHERE job_id=$1",[id])).rows[0];assert.ok(row);
    const control=controls.get(row.message_id);assert.ok(control);control.workerRuns++;
    const tools=discoveryWebTools(runtimeOrigin,{taskId:row.task_id,messageId:row.message_id},body.runtimeWebToolGrant,false);
    const value=await tools.search("Bing",operation.query,signal);
    control.toolDone=true;await control.publish.promise;
    return {result:{plan:{questionMode:"preserve",dataQuestion:body.query},papers:[],haina:[],searches:[{engine:"Bing",query:operation.query,status:"done",hits:value.hits}],sourceStatus:[],issues:[]}};
  });closers.push(()=>stop());
  const headers={"A2A-Version":"1.0","Content-Type":"application/a2a+json"};
  const callback=async(control:Control,patch:Partial<WebToolCall>={},token=control.grant!)=>{
    assert.ok(control.call);return fetch(runtimeOrigin+webToolPath,{method:"POST",headers:{"Content-Type":"application/json","x-p9-probe":"true",Authorization:"Bearer "+token},body:JSON.stringify({...control.call,...patch})});
  };
  for(const mode of ["complete-retry","cancel-late","revoke-live"] as const)await t.test(mode,async()=>{
    const parentId=randomUUID(),messageId=randomUUID();
    current={gate:latch(),publish:latch(),toolDone:false,executions:0,aborts:0,callbackLost:true,acceptanceLost:mode==="complete-retry",requests:[],callbackStatuses:[],clientCalls:[],workerRuns:0,messageId};
    const control=current;controls.set(messageId,control);
    await runtime.submit(parentId,{query:"Find fixed wind data"});assert.equal((await runtime.claim())?.id,parentId);
    const controller=new AbortController();
    const executor=researchExecutor({executor:"codex",model:"fixed"},{search:false,fetch:false},controller.signal,{researchTaskId:parentId,authority});
    const run=executor.discover(messageId,{query:"Find fixed wind data",history:[],references:[],currentDatasets:[],scope:{filters:emptyFilters(),selection:null,caseId:null,citation:null}},()=>{},
      {onAccepted:async binding=>{
        control.binding=binding;await runtime.append(parentId,{discoveryBinding:binding});
        const unbound=await fetch(runtimeOrigin+webToolPath,{method:"POST",headers:{"Content-Type":"application/json","x-p9-probe":"true",Authorization:"Bearer "+control.grant},body:JSON.stringify({taskId:binding.discoveryId,messageId,callId:randomUUID(),operation})});
        assert.equal(unbound.status,425);
      }});
    // Attach a handler immediately, including the user cancellation branch.
    const outcome=run.then(value=>({value,error:undefined}),error=>({value:undefined,error}));
    try{
      // A client retry after the lost 202 must precede any test-generated replay.
      await until(()=>control.executions===1&&!!control.binding&&control.lostAt!==undefined&&control.clientCalls.length>control.lostAt);
      for(const call of control.clientCalls)assert.deepEqual(call,control.call);
      assert.equal(control.call!.taskId,control.binding!.discoveryId);assert.equal(control.call!.messageId,messageId);
      assert.equal((await callback(control,{taskId:randomUUID()})).status,403);
      assert.equal((await callback(control,{messageId:randomUUID()})).status,403);
      assert.equal((await callback(control,{},"x".repeat(43))).status,403);
      for(let i=0;i<3;i++)assert.equal((await callback(control)).status,202);
      const conflict={...control.call!.operation,query:"different fixed input"};
      assert.equal((await callback(control,{operation:conflict})).status,409);
      assert.equal(control.executions,1);
      const acceptancePosts=control.requests.length;
      assert.equal(acceptancePosts,mode==="complete-retry"?2:1);
      if(mode==="complete-retry")assert.equal(control.requests[0],control.requests[1]);
      if(mode==="complete-retry"){
        control.gate.resolve();await until(()=>control.toolDone);
        const first=await callback(control),second=await callback(control);
        assert.equal(first.status,200);assert.equal(second.status,200);
        assert.deepEqual(await first.json(),await second.json());assert.equal(control.executions,1);
        control.publish.resolve();const done=await outcome;assert.equal(done.error,undefined);assert.ok(done.value);
        assert.equal(done.value.searches[0].hits[0].url,"https://fixed.example.test/wind");
        await runtime.finish(parentId,"complete",{result:done.value});
      }else if(mode==="cancel-late"){
        await runtime.finish(parentId,"cancelled",{code:"cancelled"});controller.abort(new TaskCancelled());
        await executor.close();
        await until(()=>control.aborts===1);control.gate.resolve();
        assert.ok((await outcome).error);
        await until(async()=>(await discovery.get((await discoverySql.query("SELECT job_id FROM discovery_a2a_delegations WHERE message_id=$1",[messageId])).rows[0].job_id))?.status==="cancelled");
      }else{
        assert.equal((await runtime.get(parentId))?.status,"running");
        await authority.revoke(control.grant!);
        assert.equal((await callback(control)).status,403);
        await until(()=>control.aborts===1);control.gate.resolve();
        assert.ok((await outcome).error);
        await runtime.finish(parentId,"failed",{error:"fixed grant revoked"});
        await until(async()=>(await discovery.get((await discoverySql.query("SELECT job_id FROM discovery_a2a_delegations WHERE message_id=$1",[messageId])).rows[0].job_id))?.status==="failed");
      }
      await executor.close();
      assert.equal((await callback(control)).status,403);
      const accepted=(await discoverySql.query("SELECT task_id,job_id FROM discovery_a2a_delegations WHERE message_id=$1",[messageId])).rows;
      assert.equal(accepted.length,1);assert.equal(accepted[0].task_id,control.binding!.discoveryId);assert.equal(control.workerRuns,1);
      const grant=(await runtimeSql.query("SELECT * FROM runtime_web_tool_grants WHERE digest=$1",[createHash("sha256").update(control.grant!).digest("hex")])).rows[0];
      assert.equal(grant.discovery_id,accepted[0].task_id);assert.equal(grant.revoked,true);
      await until(async()=>(await runtimeSql.query("SELECT state FROM runtime_web_tool_calls WHERE call_id=$1",[control.call!.callId])).rows[0]?.state!=="running");
      const calls=(await runtimeSql.query("SELECT state,receipt FROM runtime_web_tool_calls WHERE grant_digest=$1",[grant.digest])).rows;
      assert.equal(calls.length,1);assert.equal(calls[0].state,mode==="complete-retry"?"complete":"failed");
      if(mode!=="complete-retry")assert.equal(calls[0].receipt.value,undefined);
      const terminal=await discovery.terminal(accepted[0].job_id);assert.ok(terminal);
      const parentTerminal=await runtime.terminal(parentId);assert.ok(parentTerminal);
      const discoveryEvents=await discovery.events(accepted[0].job_id,0);
      const resultWrites=discoveryEvents.filter(event=>event.result!==undefined).length;
      assert.equal(resultWrites,mode==="complete-retry"?1:0);
      const terminalWrites=discoveryEvents.filter(event=>event.result!==undefined||event.error!==undefined).length;
      assert.equal(terminalWrites,1);
      assert.equal(await discovery.finish(accepted[0].job_id,"complete",{result:{late:true}}),false);
      assert.equal(await runtime.finish(parentId,"complete",{result:{late:true}}),false);
      assert.deepEqual(await discovery.terminal(accepted[0].job_id),terminal);
      assert.deepEqual(await runtime.terminal(parentId),parentTerminal);
      assert.equal(control.executions,1);
      assert.ok(!JSON.stringify(await runtime.events(parentId,0)).includes(control.grant!));
      const replay=await fetch(discoveryOrigin+"/message:send",{method:"POST",headers,body:control.requests[0]});
      assert.equal(replay.status,200);assert.equal((await replay.json()).task.id,accepted[0].task_id);
      const changed=JSON.parse(control.requests[0]);changed.message.parts[0].data.input.query="Different fixed research";
      assert.equal((await fetch(discoveryOrigin+"/message:send",{method:"POST",headers,body:JSON.stringify(changed)})).status,409);
      assert.equal(control.workerRuns,1);assert.equal(control.executions,1);
      t.diagnostic(JSON.stringify({mode,parentId,messageId,taskId:accepted[0].task_id,jobId:accepted[0].job_id,workerRuns:control.workerRuns,
        effects:control.executions,clientCalls:control.clientCalls.length,lostAt:control.lostAt,acceptancePosts,resultWrites,terminalWrites,callbackStatuses:control.callbackStatuses,receipt:calls[0].state,revoked:grant.revoked,abortCount:control.aborts}));
    }finally{control.gate.resolve();control.publish.resolve();controller.abort();await outcome;await executor.close();}
  });
});
