import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";
import {randomUUID} from "node:crypto";
import {spawn,type ChildProcess} from "node:child_process";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import type {Server} from "node:http";
import {EventSchema} from "@ag-ui/core/schemas";
import {Client,Pool} from "pg";
import {agUiWorkbench} from "./ag-ui-workbench";
import {prepareRuntimeChat} from "./runtime-chat-turn";
import {postgresTaskStore} from "./postgres-task-store";
import {taskStatusRoutes,type TaskStore} from "./task-store";
import {closeRuntimeModelCapacity} from "./runtime-model-capacity";
import {emptyFilters} from "../src/domain/spatial";
import type {RuntimeServices} from "./runtime-turn";
import type {PaperRecord} from "../src/domain/paper-record";
const fixture=process.env.ONEEARTH_AGUI_TEST_DATABASE_URL;
const latch=()=>{let resolve!:()=>void;const promise=new Promise<void>(done=>resolve=done);return {promise,resolve};};
const scenarioTimeoutMs=25000;

type WorkerWitness={
 child:ChildProcess;
 ready:ReturnType<typeof latch>;
 closed:ReturnType<typeof latch>;
 stdout:string;
 stderr:string;
 readyAt?:number;
 exit?:{code:number|null;signal:NodeJS.Signals|null;at:number};
 spawnError?:string;
};

function within<T>(operation:Promise<T>,milliseconds:number,label:string):Promise<T>{
 const timer=new AbortController();
 const deadline=delay(milliseconds,undefined,{signal:timer.signal}).then(()=>{throw Error(label+" timed out");});
 return Promise.race([operation,deadline]).finally(()=>timer.abort());
}

async function stopWorker(worker:WorkerWitness){
 const {child,closed}=worker;
 if(!worker.exit&&!worker.spawnError)child.kill("SIGTERM");
 try{
  await within(closed.promise,5000,"worker "+child.pid+" shutdown");
 }catch(error){
  child.kill("SIGKILL");
  await within(closed.promise,1500,"worker "+child.pid+" forced shutdown");
  throw error;
 }
}

async function failureSnapshot(dsn:string,id:string){
 const client=new Client({connectionString:dsn,application_name:"oneearth-agui-diagnostic",
  connectionTimeoutMillis:750,statement_timeout:1000,query_timeout:1250});
 try{
  await client.connect();
  const {rows:[snapshot]}=await client.query(`
    SELECT
      (SELECT to_jsonb(t)-'body'-'fingerprint' FROM runtime_tasks t WHERE t.id=$1) AS task,
      (SELECT to_jsonb(s) FROM runtime_steps s WHERE s.id=$1) AS step,
      (SELECT e.payload FROM runtime_events e JOIN runtime_tasks t ON t.id=e.id
       WHERE e.id=$1 AND t.status NOT IN ('queued','running') AND NOT(e.payload ? 'cancellationReceipt')
         AND NOT(e.payload ? 'remoteStop' AND NOT(e.payload ? 'error' OR e.payload ? 'result'))
       ORDER BY e.seq DESC LIMIT 1) AS terminal,
      (SELECT jsonb_agg(events) FROM (SELECT seq,event FROM runtime_agui_events
       WHERE run_id=$1 ORDER BY seq DESC LIMIT 24) events) AS events,
      (SELECT jsonb_agg(sessions) FROM (SELECT a.pid,a.application_name,a.state,a.wait_event_type,a.wait_event,a.query,
       pg_blocking_pids(a.pid) AS blockers,
       (SELECT jsonb_agg(l) FROM pg_locks l WHERE l.pid=a.pid) AS locks
       FROM pg_stat_activity a WHERE a.datname=current_database() AND a.pid<>pg_backend_pid()
       ORDER BY a.pid) sessions) AS database_sessions
  `,[id]);
  return snapshot;
 }finally{await client.end();}
}
const context={filters:emptyFilters(),caseId:null,selection:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0] as [number,number],zoom:1,reason:"controlled"}};
const config={executor:"codex",model:"gpt-6-luna"};
const paper:PaperRecord={id:"earthnano:"+"b".repeat(64),dsKey:"doi:10.9999/native-cancel",papers:1,paperTitle:"Controlled metadata record",studyContext:"",points:[],need:{product:"Controlled dataset",name:"Dataset",type:"Dataset",source:"文献资料",status:"Published",detail:"Metadata only",profile:{role:"data",spatial:"coverage",coverage:"world",access:"Public",limitation:"Metadata only"},tabs:[]}};

for(const order of ["cancel-first-late-stop","complete-first","cancel-first-remote-completes"] as const)test("native run cancellation ordering with two physical workers: "+order,{skip:!fixture,timeout:scenarioTimeoutMs},async t=>{
 const started=performance.now();
 const elapsed=()=>Math.round(performance.now()-started);
 assert.ok(fixture);assertPgTestDsn(fixture);
 const old={ONEEARTH_RUNTIME_DATABASE_URL:process.env.ONEEARTH_RUNTIME_DATABASE_URL,PATH:process.env.PATH,ONEEARTH_DISCOVERY_URL:process.env.ONEEARTH_DISCOVERY_URL};
 const dir=await mkdtemp(path.join(tmpdir(),"oe-native-cancel-"));
 const admin=new Pool({connectionString:fixture,connectionTimeoutMillis:1000,statement_timeout:2500,query_timeout:2750});
 const schema="agui_cancel_"+randomUUID().replaceAll("-","");
 const id=randomUUID(),stopGate=latch(),stopEntered=latch(),remoteId=randomUUID(),remoteContext=randomUUID();
 const resources:{tasks?:TaskStore;native?:Awaited<ReturnType<typeof agUiWorkbench>>}={};
 const listeners:Server[]=[],workers:WorkerWitness[]=[];
 const workerFailed=latch();
 let stopping=false,schemaCreated=false;
 const workerFailure=workerFailed.promise.then(()=>{
  const worker=workers.find(item=>item.exit||item.spawnError);
  throw Error("controlled worker "+worker?.child.pid+" exited early: "+JSON.stringify(worker?.exit??worker?.spawnError));
 });
 // Observe the rejection from creation. The scenario still fails via withWorkers.
 void workerFailure.catch(()=>{});
 const withWorkers=<T>(work:Promise<T>)=>Promise.race([work,workerFailure]);
 const timeline:{admissionStartedAt?:number;admissionRespondedAt?:number;providerSubmittedAt?:number;
  providerReadAt?:number;bindingObservedAt?:number}={};
 t.after(async()=>{
  stopping=true;
  stopGate.resolve();
  const errors:unknown[]=[];
  const clean=async(action:()=>Promise<unknown>)=>{
   try{await action();}catch(error){errors.push(error);}
  };
  await clean(async()=>{
   if(resources.tasks&&await within(Promise.resolve(resources.tasks.finish(id,"cancelled",{error:"测试用例结束。",code:"cancelled"})),3000,"finish test task"))
    resources.native?.cancel(id);
  });
  await Promise.all(workers.map(worker=>clean(()=>stopWorker(worker))));
  await clean(()=>within(Promise.resolve(resources.native?.close()),3000,"close native fixture"));
  for(const listener of listeners)listener.closeAllConnections();
  await Promise.all([
   ...listeners.map(listener=>clean(()=>within(new Promise<void>(resolve=>listener.close(()=>resolve())),3000,"close HTTP fixture"))),
   clean(()=>within(Promise.resolve(resources.tasks?.close()),3000,"close task store")),
   clean(()=>within(closeRuntimeModelCapacity(),3000,"close runtime model capacity")),
  ]);
  for(const [key,value] of Object.entries(old)){
   if(value===undefined)delete process.env[key];
   else process.env[key]=value;
  }
  if(schemaCreated)await clean(()=>within(admin.query(`DROP SCHEMA "${schema}" CASCADE`),3000,"drop private schema"));
  await Promise.all([
   clean(()=>within(admin.end(),3000,"close admin pool")),
   clean(()=>within(rm(dir,{recursive:true,force:true}),3000,"remove test state")),
  ]);
  if(errors.length)throw new AggregateError(errors,"Cancellation fixture did not clean up");
 });
 await admin.query(`CREATE SCHEMA "${schema}"`);
 schemaCreated=true;
 const isolated=new URL(fixture);
 // Each case and both worker processes use the same private schema. Pending
 // stop receipts belong to that case's upstream and cannot reach another one.
 isolated.searchParams.set("options","-c search_path="+schema);
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=isolated.href;
 const tasks=resources.tasks=await postgresTaskStore("runtime");
 const {rows:[scope]}=await tasks.operations.transaction(db=>db.query<{schemas:string[]}>("SELECT current_schemas(false)::text[] AS schemas"));
 assert.deepEqual(scope?.schemas,[schema]);
 let ready=false,remoteState="TASK_STATE_WORKING",submits=0,stops=0,mutations=0;
 const cli=`#!${process.execPath}\nlet p='';for await(const b of process.stdin)p+=b;let a;if(p.includes('输出唯一decide分支'))a={decide:{kind:'search',goal:'核对受控目录',targets:[]}};else if(p.includes('remainingModelCalls'))a={action:'answer',targets:[],gap:null,clarification:null,reason:'已有受控目录记录'};else{let v;try{v=JSON.parse(p.slice(p.lastIndexOf('\\n')+1));}catch{}const ref=v?.catalogue?.[0]?.ref||'S1';a={message:'仅取得受控目录元数据。['+ref+']',sections:[],limitation:'未读取原始数据。',followUp:'',researchNotes:[],calculationRequests:[]};}process.stdout.write(JSON.stringify(a));`;
 await writeFile(path.join(dir,"codex"),cli,{mode:0o700});process.env.PATH=dir+path.delimiter+(old.PATH||"");
 const query="仅文献资料核对受控目录",intent={purpose:query,task:query,region:null,time:null,months:[]};
 const material={plan:{dataQuestion:query,questionMode:"preserve",dataNeed:null,paper:{region:[],facets:[]},web:[],researchIntent:intent,conversationContext:query,hainaQueries:[],paperQueries:[],webQueries:[]},papers:[paper],haina:[],searches:[],sourceStatus:[{source:"文献资料",status:"done",count:1}],issues:[]};
 const snapshot=()=>({id:remoteId,contextId:remoteContext,status:{state:remoteState},artifacts:ready?[{artifactId:"real-result",parts:[{data:{kind:"oneearth.discovery.event.v1",event:{seq:1,result:material}}}]}]:[]});
 const provider=express();provider.use(express.json({type:"application/a2a+json"}));provider.post("/message:send",(_req,res)=>{timeline.providerSubmittedAt??=elapsed();submits++;res.json({task:snapshot()});});provider.get("/tasks/:id",(_req,res)=>{timeline.providerReadAt??=elapsed();res.json(snapshot());});
 provider.post(/^\/tasks\/([^/]+):cancel$/,async(_req,res)=>{stops++;stopEntered.resolve();if(order==="cancel-first-late-stop")await stopGate.promise;if(remoteState==="TASK_STATE_WORKING"){mutations++;remoteState="TASK_STATE_CANCELED";}res.json(snapshot());});
 const upstream=provider.listen(0,"127.0.0.1");listeners.push(upstream);await once(upstream,"listening");const pa=upstream.address();assert.ok(pa&&typeof pa!=="string");process.env.ONEEARTH_DISCOVERY_URL="http://127.0.0.1:"+pa.port;
 const services={tasks,push:{latest:()=>({records:[]})},coverage:async()=>undefined,researchRegionService:{locate:async()=>null},adminBoundaryDir:dir,canonicalCache:new Map()} as unknown as RuntimeServices;
 const app=express();app.use(express.json());const native=resources.native=await agUiWorkbench(app,tasks,(id,input)=>prepareRuntimeChat(services,id,input,id=>tasks.chat.latestCompleted(id),{publicAnswer:true}));taskStatusRoutes(app,"/api/tasks",tasks,{researchRecords:true,onCancelled:id=>native.cancel(id)});
 const server=app.listen(0,"127.0.0.1");listeners.push(server);await once(server,"listening");const addr=server.address();assert.ok(addr&&typeof addr!=="string");const base="http://127.0.0.1:"+addr.port;
 for(let i=0;i<2;i++){
  const workerDb=new URL(isolated.href);
  workerDb.searchParams.set("application_name","oneearth-agui-worker-"+i);
  const child=spawn(process.execPath,["--import",new URL("../scripts/test-legacy-executor.mjs",import.meta.url).href,"--import","tsx",
    fileURLToPath(new URL("./runtime-worker.ts",import.meta.url))],{cwd:fileURLToPath(new URL("../",import.meta.url)),env:{...process.env,ONEEARTH_RUNTIME_DATABASE_URL:workerDb.href,ONEEARTH_STATE_DIR:path.join(dir,"worker-"+i),ONEEARTH_OBSERVATION_COORDINATOR:i?"false":"true"},stdio:["ignore","pipe","pipe"]});
  const worker:WorkerWitness={child,ready:latch(),closed:latch(),stdout:"",stderr:""};
  workers.push(worker);
  child.stdout.setEncoding("utf8").on("data",text=>{
   worker.stdout+=text;
   if(worker.readyAt===undefined&&worker.stdout.includes("OneEarth runtime worker started")){
    worker.readyAt=elapsed();
    worker.ready.resolve();
   }
  });
  child.stderr.setEncoding("utf8").on("data",text=>{worker.stderr+=text;});
  child.once("error",error=>{worker.spawnError=error.message;if(!stopping)workerFailed.resolve();});
  child.once("exit",(code,signal)=>{worker.exit={code,signal,at:elapsed()};if(!stopping)workerFailed.resolve();});
  child.once("close",worker.closed.resolve);
 }
 async function until(check:()=>Promise<boolean>){
  for(let i=0;i<240;i++){
   const [expected,task,events]=await withWorkers(Promise.all([check(),tasks.get(id),tasks.chat.agUiEvents(id)]));
   if(task?.status==="failed"||events.some(({event})=>event.type==="RUN_ERROR"))throw Error("Original run failed while waiting for controlled state");
   if(expected)return;
   await withWorkers(delay(20,undefined,{signal:t.signal}));
  }
  assert.fail("controlled native state did not settle");
 }
 try{
  await within(withWorkers(Promise.all(workers.map(worker=>worker.ready.promise))),Math.max(0,scenarioTimeoutMs-elapsed()),"both workers ready");
  timeline.admissionStartedAt=elapsed();
  const threadId=randomUUID(),turnId=randomUUID(),input={protocolVersion:"1.0",runId:id,threadId,messages:[{id:turnId,role:"user",content:query}],tools:[],context:[],state:{},forwardedProps:{oneearth:{version:1,submission:{context,config}}}};
  const response=await withWorkers(fetch(base+"/api/ag-ui",{method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},body:JSON.stringify(input),signal:t.signal}));
  timeline.admissionRespondedAt=elapsed();assert.equal(response.status,200);
  const stream=response.text();
  void stream.catch(()=>{});
  await until(async()=>!!((await tasks.step?.(id))?.delegations as any[])?.[0]?.binding);timeline.bindingObservedAt=elapsed();assert.equal(submits,1);
  const deletes=()=>withWorkers(Promise.all([0,1,2].map(()=>fetch(base+"/api/tasks/"+id,{method:"DELETE",signal:t.signal}))));
  if(order==="complete-first"){
   ready=true;remoteState="TASK_STATE_COMPLETED";await until(async()=>(await tasks.get(id))?.status==="complete");assert.deepEqual((await deletes()).map(r=>r.status),[409,409,409]);
  }else{
   const results=await deletes();assert.deepEqual(results.map(r=>r.status).sort(),[204,409,409]);
   if(order==="cancel-first-remote-completes"){ready=true;remoteState="TASK_STATE_COMPLETED";}
  }
  const frames=(await withWorkers(stream)).split("\n\n").filter(s=>s.startsWith("data: ")).map(s=>EventSchema.parse(JSON.parse(s.slice(6))));const ending=frames.filter(event=>event.type==="RUN_FINISHED"||event.type==="RUN_ERROR");assert.equal(ending.length,1);assert.equal(ending[0].type,"RUN_FINISHED");
  const business=await tasks.terminal(id),eventCount=(await tasks.chat.agUiEvents(id)).length;
  if(order==="complete-first"){assert.ok(!("outcome" in ending[0])||ending[0].outcome?.type!=="cancelled");assert.equal(stops,0);assert.equal(mutations,0);assert.ok((business?.result as any).paperRecords.some((p:any)=>p.id===paper.id));}
  else{
   assert.deepEqual(ending[0].outcome,{type:"cancelled"});assert.equal((await tasks.get(id))?.status,"cancelled");
   if(order==="cancel-first-late-stop"){await withWorkers(stopEntered.promise);assert.equal((await tasks.runtimeStatus!(id)).remoteStop?.state,"pending");stopGate.resolve();}
   await until(async()=>(await tasks.runtimeStatus!(id)).remoteStop?.state==="confirmed");
   assert.equal(JSON.stringify(await tasks.terminal(id)),JSON.stringify(business));assert.equal((await tasks.chat.agUiEvents(id)).length,eventCount);assert.equal(await tasks.recordRemoteStop!(id,{discoveryTaskId:remoteId,state:"unconfirmed"}),false);assert.equal(mutations,order==="cancel-first-late-stop"?1:0);
   const other=randomUUID();assert.equal((await tasks.runtimeStatus!(other)).remoteStop,undefined);
  }
  assert.equal(submits,1);assert.ok(mutations<=1);assert.equal((await fetch(base+"/api/ag-ui",{method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},body:JSON.stringify(input)})).status,409);
  console.log(JSON.stringify({order,physicalWorkers:workers.length,workerReady:workers.map(({child,readyAt})=>({pid:child.pid,readyAt})),timeline,submits,stopRequests:stops,remoteBusinessTransitions:mutations,standardEndings:ending.length,originalRunId:id,lateReceiptNeverReopensStream:true}));
 }catch(error){
  const snapshot=await within(failureSnapshot(isolated.href,id),2200,"capture cancellation failure")
   .catch(cause=>({diagnosticError:String(cause)}));
  console.error(JSON.stringify({order,id,timeline,submits,stops,mutations,snapshot,
   workers:workers.map(({child,readyAt,exit,spawnError,stderr,stdout})=>({pid:child.pid,readyAt,exit,spawnError,stderr,stdout}))}));
  throw error;
 }
});
