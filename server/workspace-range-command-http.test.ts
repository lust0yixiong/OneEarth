import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import https from "node:https";
import http from "node:http";
import {once} from "node:events";
import {spawn,type ChildProcess} from "node:child_process";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID,randomBytes} from "node:crypto";
import {Pool} from "pg";
import {createRuntimeApi} from "./runtime-api-service";
import {gridSpec,cellAt,emptyFilters} from "../src/domain/spatial";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {closeRuntimeModelCapacity} from "./runtime-model-capacity";
const fixture=process.env.ONEEARTH_RANGE_GRANT_TEST_DATABASE_URL;
test("normal Flash API cannot turn explanatory or conditional range text into a write grant",{skip:!fixture,timeout:60000},async t=>{
 assert.ok(fixture);assertPgTestDsn(fixture);
 const scratch=await mkdtemp(join(tmpdir(),"oe-range-command-")),saved=new Map<string,string|undefined>(),pg=new Pool({connectionString:fixture});
 const set=(k:string,v:string)=>{saved.set(k,process.env[k]);process.env[k]=v;};
 set("ONEEARTH_RUNTIME_DATABASE_URL",fixture);set("ONEEARTH_EXECUTOR_LOOP_ENABLED","true");set("DEEPSEEK_API_KEY","RANGE_GRANT_FIXTURE_ONLY");
 set("ONEEARTH_SPATIAL_URL","http://127.0.0.1:12105");set("ONEEARTH_DISCOVERY_URL","http://127.0.0.1:12105");
 const grid=gridSpec("h3",2),point:[number,number]=[105,25],selection={id:cellAt(point,grid),grid,point};
 const coverageScope={id:randomUUID(),revision:"d".repeat(64),summary:{selection,filters:emptyFilters(),caseId:null,layer:"all",metric:"products",candidateCount:null,candidateIdentity:null}};
 const range={scope:{kind:"grid",place:"固定范围",selection,coverageScope}},modelCalls:any[]=[];
 const upstream=express();upstream.use(express.json({limit:"1mb"}));
 upstream.post("/api/coverage/cells",(req,res)=>{assert.equal(req.body.id,coverageScope.id);assert.equal(req.body.revision,coverageScope.revision);res.json({revision:coverageScope.revision,watermark:coverageWatermarkFixture(coverageScope.revision),ready:[selection.id],scope:coverageScope.summary,cells:[[selection.id,0]],members:[[selection.id,[]]]});});
 upstream.post("/model",(req,res)=>{
  assert.equal(req.get("authorization"),"Bearer RANGE_GRANT_FIXTURE_ONLY");const input=JSON.parse(req.body.input[1].content[0].text.split("ONEEARTH_EXECUTOR_INPUT\n")[1]);modelCalls.push(input);
  let decision:any;
  if(input.phase===0){const capability=input.session.query.startsWith("清除")?"clear_research_range":"adopt_research_range";
   const entry=Object.entries(input.targets.ranges).find(([,target]:any)=>target.capability===capability);assert.ok(entry,"normal product entry must expose the observed exact target");decision={kind:"operations",operations:[{action:{capability,targetRef:entry[0]}}]};
  }else{assert.equal(input.receipts.length,1);assert.equal(input.receipts[0].status,"complete");assert.equal(input.receipts[0].capability,"adopt_research_range");decision={kind:"answer",message:"已按原规范命令采用范围"};}
  res.type("text/event-stream").end("data: "+JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"fixed",output_index:0,content_index:0,text:JSON.stringify(decision)})+"\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
 });
 upstream.post("/message:send",(_req,res)=>res.status(503).json({error:"No discovery required by this fixed test"}));
 const provider=upstream.listen(12105,"127.0.0.1");await once(provider,"listening");
 const originalTransport=https.request;
 https.request=((options:any,callback:any)=>{assert.equal(options.hostname,"api.deepseek.com");assert.equal(options.path,"/responses");return http.request({...options,protocol:"http:",hostname:"127.0.0.1",port:12105,path:"/model"},callback);}) as typeof https.request;
 const preload=join(scratch,"https-fixture.mjs");await writeFile(preload,`import https from 'node:https';import http from 'node:http';import assert from 'node:assert/strict';import {syncBuiltinESMExports} from 'node:module';https.request=(o,c)=>{assert.equal(o.hostname,'api.deepseek.com');assert.equal(o.path,'/responses');assert.equal(o.headers.authorization,'Bearer RANGE_GRANT_FIXTURE_ONLY');return http.request({...o,protocol:'http:',hostname:'127.0.0.1',port:12105,path:'/model'},c);};syncBuiltinESMExports();`);
 const built=await createRuntimeApi(join(scratch,"api")),app=express();app.use(built.business);const api=app.listen(12104,"127.0.0.1");await once(api,"listening");
 const workers:ChildProcess[]=[],errors:string[]=[];
 for(let i=0;i<2;i++){const child=spawn(process.execPath,["--import",preload,"--import","tsx","server/runtime-worker.ts"],{env:{...process.env,ONEEARTH_STATE_DIR:join(scratch,"worker")},stdio:["ignore","ignore","pipe"]});child.stderr!.on("data",value=>errors.push(String(value)));workers.push(child);}
 t.after(async()=>{for(const worker of workers)if(worker.exitCode===null&&worker.signalCode===null){const exit=once(worker,"exit");worker.kill("SIGTERM");await exit;}
  api.closeAllConnections();provider.closeAllConnections();await Promise.all([new Promise<void>(r=>api.close(()=>r())),new Promise<void>(r=>provider.close(()=>r())),built.close(),pg.end(),closeRuntimeModelCapacity()]);https.request=originalTransport;for(const [k,v]of saved)if(v===undefined)delete process.env[k];else process.env[k]=v;await rm(scratch,{recursive:true,force:true});console.log(JSON.stringify({workerCleanup:workers.map(w=>({pid:w.pid,exitCode:w.exitCode,signal:w.signalCode})),ports:[12104,12105]}));});
 const base="http://127.0.0.1:12104",get=(path:string,key?:string)=>fetch(base+path,{headers:key?{[workspaceDiscoveryAccessHeader]:key}:{},signal:AbortSignal.timeout(30000)});
 async function until(fn:()=>Promise<any>,label:string){const end=Date.now()+25000;while(Date.now()<end){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,50));}throw Error(label+errors.join("\n"));}
 for(const [query,clear,canonical]of [["采用当前选格作为研究范围这句话是什么意思",false,false],["采用当前选格作为研究范围，先讨论，暂缓执行",false,false],["清除当前研究范围。先讨论，暂缓执行",true,false],["采用当前选格",false,true]] as const){
  const conversationId=randomUUID(),runId=randomUUID(),key=randomBytes(32).toString("hex"),statePath="/api/workspaces/"+conversationId+"/research-state";let revision=0;
  if(clear){const actionId=randomUUID(),rangeKey=randomBytes(32).toString("hex");const accepted=await fetch(base+"/api/workspaces/"+conversationId+"/actions",{method:"POST",headers:{"content-type":"application/json",[workspaceDiscoveryAccessHeader]:rangeKey},body:JSON.stringify({kind:"adopt-research-range",actionId,expectedRevision:0,range})});assert.ok([200,202].includes(accepted.status));await until(async()=>{const view=await (await get("/api/workspaces/"+conversationId+"/actions/"+actionId,rangeKey)).json();return view.status==="applied";},"structured UI range setup did not apply");revision=1;}
  const context={filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"fixed"}};
  // Match normal UI: a clear/replace observation is not a workspaceResearch read grant.
  const submission={context,config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},workspaceResearchAction:{actionId:randomUUID(),expectedRevision:revision,...(!clear?{range}:{})}};
  const response=await fetch(base+"/api/ag-ui",{method:"POST",headers:{"content-type":"application/json",accept:"text/event-stream",[workspaceDiscoveryAccessHeader]:key},body:JSON.stringify({protocolVersion:"1.0",runId,threadId:conversationId,messages:[{id:randomUUID(),role:"user",content:query}],tools:[],context:[],state:{},forwardedProps:{oneearth:{version:1,submission}}}),signal:AbortSignal.timeout(30000)});
  assert.equal(response.status,200,await (response.status!==200?response.text():Promise.resolve("")));const text=await response.text(),events=text.split("\n\n").filter(v=>v.startsWith("data: ")).map(v=>JSON.parse(v.slice(6))),terminal=events.at(-1);
  const state=await (await get(statePath)).json(),ops=await (await get("/api/tasks/"+runId+"/operations",key)).json();assert.equal(ops.runtimeOperations.length,1);
  if(canonical){assert.equal(state.revision,1);assert.equal(ops.runtimeOperations[0].status,"complete");assert.equal(terminal.type,"RUN_FINISHED");assert.equal(terminal.result.oneearth.response.message,"已按原规范命令采用范围");}
  else{assert.equal(state.revision,revision);assert.equal(ops.runtimeOperations[0].steps[0].kind,"human");assert.equal(ops.runtimeOperations[0].steps[0].state,"waiting");assert.equal(terminal.outcome.type,"interrupt");assert.ok(terminal.outcome.interrupts[0].message.includes(clear?"清除":"改为"));await fetch(base+"/api/tasks/"+runId,{method:"DELETE",headers:{[workspaceDiscoveryAccessHeader]:key}});}
  const calls=modelCalls.filter(call=>call.session.originRunId===runId);assert.equal(calls.length,canonical?2:1);assert.doesNotMatch(JSON.stringify(calls),new RegExp(key));
  const stored=(await pg.query("SELECT input FROM runtime_action_calls WHERE session_id=$1 AND phase=0",[runId])).rows[0].input;assert.equal(stored.context.body.serverExecutorInput.scope,undefined,"an action observation does not grant scope reads");
 }
 console.log(JSON.stringify({normalApi:true,actualWorkers:workers.map(w=>w.pid),counterexamplesRequireExactCardAndZeroWrites:3,canonicalSameRunReceiptBeforeAnswer:true,modelCalls:modelCalls.length,noSyntheticReadScopeBinding:true}));
});
