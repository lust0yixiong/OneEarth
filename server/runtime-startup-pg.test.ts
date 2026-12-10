import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import assert from "node:assert/strict";
import {spawn,type ChildProcess} from "node:child_process";
import {randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import test from "node:test";
import {Pool} from "pg";
import {postgresTaskStore} from "./postgres-task-store";
import {createRuntimeActions} from "./runtime-action-factory";

const fixture=process.env.ONEEARTH_STARTUP_TEST_DATABASE_URL;
test("runtime startup serializes migrations across processes and leaves action assembly free of DDL",{skip:!fixture,timeout:60000},async t=>{
 assert.ok(fixture);assertPgTestDsn(fixture);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 const audit=new Pool({connectionString:fixture}),children=new Set<ChildProcess>();
 t.after(async()=>{
  for(const child of children)child.kill("SIGKILL");
  await audit.end();
  if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;
 });
 const oid=Number((await audit.query("SELECT oid FROM pg_database WHERE datname=current_database()")).rows[0].oid);
 const childCode=`
 import {postgresTaskStore} from ${JSON.stringify(new URL("./postgres-task-store.ts",import.meta.url).href)};
 import {createRuntimeActions} from ${JSON.stringify(new URL("./runtime-action-factory.ts",import.meta.url).href)};
 process.send({ready:true});
 process.once("message",async()=>{
  let tasks;
  try { tasks=await postgresTaskStore("runtime");await createRuntimeActions(tasks);await tasks.close();process.send({complete:true});process.disconnect(); }
  catch(error){console.error(error);if(tasks)await tasks.close();process.exit(1);}
 });`;
 async function until(check:()=>Promise<boolean>,label:string){
  const end=Date.now()+10000;
  while(!await check()){assert.ok(Date.now()<end,label);await delay(10);}
 }
 async function concurrentStartup(label:string){
  const gate=await audit.connect();
  const actors:{child:ChildProcess;ready:Promise<void>;finished:Promise<void>}[]=[];
  try{
   await gate.query("BEGIN");await gate.query("SELECT pg_advisory_xact_lock(7142511)");
   for(let i=0;i<3;i++){
    const child=spawn(process.execPath,["--import","tsx","--input-type=module","-e",childCode],{cwd:process.cwd(),env:{...process.env,ONEEARTH_RUNTIME_DATABASE_URL:fixture,TSX_DISABLE_CACHE:"1"},stdio:["ignore","pipe","pipe","ipc"]});
    children.add(child);let log="",complete=false;
    child.stdout!.on("data",v=>{log+=String(v);});child.stderr!.on("data",v=>{log+=String(v);});
    const ready=new Promise<void>((resolve,reject)=>{child.on("message",m=>{if((m as {ready?:boolean}).ready)resolve();});child.once("error",reject);child.once("exit",code=>{if(code!==0)reject(Error(label+" startup failed: "+log));});});
    const finished=new Promise<void>((resolve,reject)=>{child.on("message",m=>{if((m as {complete?:boolean}).complete)complete=true;});child.once("error",reject);child.once("exit",code=>{children.delete(child);if(code===0&&complete)resolve();else reject(Error(label+" startup exit "+code+": "+log));});});
    // Observe early failure immediately; Promise.all below remains the assertion.
    void finished.catch(()=>{});actors.push({child,ready,finished});
   }
   await Promise.all(actors.map(a=>a.ready));for(const actor of actors)actor.child.send({start:true});
   await until(async()=>Number((await audit.query("SELECT count(*) n FROM pg_locks WHERE database=$1 AND locktype='advisory' AND objid=7142511 AND NOT granted",[oid])).rows[0].n)===3,label+" did not overlap at the actual migration lock");
   await gate.query("COMMIT");
   await Promise.all(actors.map(a=>a.finished));
  }finally{await gate.query("ROLLBACK");gate.release();for(const actor of actors)if(children.has(actor.child))actor.child.kill("SIGKILL");}
 }
 await t.test("three processes initialize an empty database concurrently",()=>concurrentStartup("empty"));
 const tasks=await postgresTaskStore("runtime");t.after(()=>tasks.close());
 const operationId=randomUUID(),stepId=randomUUID();
 await tasks.operations.create({operationId,conversationId:randomUUID(),kind:"startup-preservation",input:{original:"retained"},checkpoint:{original:"checkpoint"},wait:{stepId,kind:"browser",owner:"original-page",request:{original:"request"}}});
 const original=await tasks.operations.read(operationId),steps=await tasks.operations.steps(operationId);
 await t.test("concurrent migrated restarts retain the original operation and step",async()=>{
  for(let round=0;round<4;round++)await concurrentStartup("existing-"+round);
  assert.deepEqual(await tasks.operations.read(operationId),original);assert.deepEqual(await tasks.operations.steps(operationId),steps);
 });
 await t.test("assembling an initialized loop never waits for parent table migration locks",async()=>{
  const migration=await audit.connect();let completed=false,pending:ReturnType<typeof createRuntimeActions>|undefined;
  try{
   await migration.query("BEGIN");await migration.query("SELECT pg_advisory_xact_lock(7142511)");
   await migration.query("LOCK TABLE runtime_agui_interrupts IN ACCESS EXCLUSIVE MODE");
   pending=createRuntimeActions(tasks);void pending.then(()=>{completed=true;},()=>{});
   await Promise.race([pending,delay(200)]);
   assert.equal(completed,true,"loop assembly attempted DDL outside the serialized task-store migration");
  }finally{await migration.query("ROLLBACK");migration.release();await pending;}
 });
});

async function isolatedStartupSchema(t:import("node:test").TestContext,withFallback=false){
 assert.ok(fixture);assertPgTestDsn(fixture);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL,admin=new Pool({connectionString:fixture});
 const schema="startup_"+randomUUID().replaceAll("-","");
 const stores:Awaited<ReturnType<typeof postgresTaskStore>>[]=[],beforeClose:Array<()=>Promise<void>>=[];
 const fallback=withFallback?schema+"_fallback":undefined;
 const url=new URL(fixture);url.searchParams.set("options","-c search_path="+schema+(fallback?","+fallback:"")+" -c statement_timeout=8000");
 const audit=new Pool({connectionString:url.href});
 t.after(async()=>{
  const stopped=await Promise.allSettled(beforeClose.map(close=>close()));
  try{await Promise.all(stores.map(store=>store.close()));await audit.end();await admin.query('DROP SCHEMA IF EXISTS "'+schema+'" CASCADE');if(fallback)await admin.query('DROP SCHEMA IF EXISTS "'+fallback+'" CASCADE');}
  finally{await admin.end();if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;}
  const failed=stopped.find(result=>result.status==="rejected");if(failed?.status==="rejected")throw failed.reason;
 });
 await admin.query('CREATE SCHEMA "'+schema+'"');if(fallback)await admin.query('CREATE SCHEMA "'+fallback+'"');process.env.ONEEARTH_RUNTIME_DATABASE_URL=url.href;
 const open=async()=>{const store=await postgresTaskStore("runtime");stores.push(store);return store;};
 return {schema,fallback,url:url.href,audit,admin,open,beforeClose};
}

// The same lock gate is used before and after the production change. It does
// not depend on splitting or recognizing the constructor's SQL batch.
test("runtime initialization and an in-flight task transaction complete without a lock-upgrade deadlock",{skip:!fixture,timeout:20000},async t=>{
 const f=await isolatedStartupSchema(t),store=await f.open(),id=randomUUID();
 await store.submit(id,{type:"run",query:"original controlled task"});
 const before=await store.get(id);assert.ok(before);
 const relation=(await f.audit.query<{oid:number}>("SELECT 'runtime_tasks'::regclass::oid AS oid")).rows[0].oid;
 const business=await f.audit.connect();
 let initialized:Promise<{ok:boolean;code?:string;detail?:string}>|undefined;
 const locks=async()=>(await f.audit.query("SELECT a.pid,a.state,a.wait_event_type,a.wait_event,left(a.query,500) AS query,l.mode,l.granted,pg_blocking_pids(a.pid) AS blockers FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE l.relation=$1::oid ORDER BY a.pid,l.mode",[relation])).rows;
 try{
  const businessBackend=Number((await business.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
  await business.query("BEGIN");await business.query("SELECT id FROM runtime_tasks WHERE id=$1 FOR UPDATE",[id]);
  initialized=f.open().then(()=>({ok:true}),error=>({ok:false,code:error.code,detail:error.detail}));
  const deadline=Date.now()+5000;let waiting:Awaited<ReturnType<typeof locks>>=[];
  for(;;){waiting=await locks();if(waiting.some(row=>row.mode==="AccessExclusiveLock"&&!row.granted))break;assert.ok(Date.now()<deadline,"initialization did not reach its real access-exclusive lock request");await delay(10);}
  t.diagnostic(JSON.stringify({phase:"before-business-write",schema:f.schema,relation,businessBackend,locks:waiting}));
  const written=(async()=>{
   try{const r=await business.query("UPDATE runtime_tasks SET updated=updated+1 WHERE id=$1 RETURNING id",[id]);assert.equal(r.rowCount,1);await business.query("COMMIT");return {ok:true};}
   catch(error){await business.query("ROLLBACK");const e=error as {code?:string;detail?:string};return {ok:false,code:e.code,detail:e.detail};}
  })();
  const outcomes=await Promise.all([initialized,written]);
  t.diagnostic(JSON.stringify({phase:"completed",outcomes}));
  assert.deepEqual(outcomes.map(outcome=>outcome.ok),[true,true],JSON.stringify(outcomes));
  const after=await store.get(id);assert.ok(after);assert.equal(after.updated,before.updated+1);assert.equal(after.body,before.body);assert.equal(after.fingerprint,before.fingerprint);assert.equal(after.status,before.status);
  assert.equal((await f.audit.query("SELECT count(*)::int AS n FROM runtime_tasks WHERE id=$1",[id])).rows[0].n,1);
 }finally{await business.query("ROLLBACK").catch(()=>{});business.release();await initialized;}
});

async function waitStartup(check:()=>Promise<boolean>,label:string){
 const deadline=Date.now()+5000;
 while(!await check()){assert.ok(Date.now()<deadline,label);await delay(10);}
}

test("runtime startup migrates a legal old task structure without rewriting its original task and terminal event",{skip:!fixture,timeout:20000},async t=>{
 const f=await isolatedStartupSchema(t),id=randomUUID(),payload={result:{original:"terminal record"}};
 await f.audit.query("CREATE TABLE runtime_tasks(id uuid PRIMARY KEY,body text NOT NULL,fingerprint text NOT NULL,status text NOT NULL,created bigint NOT NULL,updated bigint NOT NULL);CREATE TABLE runtime_events(seq bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,id uuid NOT NULL REFERENCES runtime_tasks(id),at bigint NOT NULL,payload jsonb NOT NULL)");
 await f.audit.query("INSERT INTO runtime_tasks VALUES($1,$2,'original-fingerprint','complete',123,456)",[id,JSON.stringify({original:"body"})]);
 await f.audit.query("INSERT INTO runtime_events(id,at,payload) VALUES($1,456,$2::jsonb)",[id,JSON.stringify(payload)]);
 const before=(await f.audit.query("SELECT * FROM runtime_tasks WHERE id=$1",[id])).rows[0],event=(await f.audit.query("SELECT * FROM runtime_events WHERE id=$1",[id])).rows;
 for(let round=0;round<2;round++){
  const store=await f.open(),task=await store.get(id);assert.ok(task);
  assert.equal(task.body,before.body);assert.equal(task.fingerprint,before.fingerprint);assert.equal(task.status,"complete");assert.equal(task.created,123);assert.equal(task.updated,456);
  assert.deepEqual(await store.terminal(id),payload);
  assert.deepEqual((await f.audit.query("SELECT * FROM runtime_events WHERE id=$1",[id])).rows,event);
 }
 const columns=(await f.audit.query("SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name='runtime_tasks'",[f.schema])).rows.map(row=>row.column_name);
 for(const name of ["lease_owner","lease_until","lease_fence","recovered_fence"])assert.ok(columns.includes(name),name+" was not migrated");
});

test("runtime startup creates and locks the target schema table without changing a same-name fallback table",{skip:!fixture,timeout:20000},async t=>{
 const f=await isolatedStartupSchema(t,true),fallback=f.fallback!;const id=randomUUID();
 await f.admin.query('CREATE TABLE "'+fallback+'".runtime_tasks(id uuid PRIMARY KEY,marker text NOT NULL)');
 await f.admin.query('INSERT INTO "'+fallback+'".runtime_tasks VALUES($1,$2)',[id,"fallback must remain unchanged"]);
 const fallbackOid=Number((await f.admin.query("SELECT to_regclass($1)::oid AS oid",[fallback+".runtime_tasks"])).rows[0].oid);
 const before=(await f.admin.query('SELECT * FROM "'+fallback+'".runtime_tasks')).rows;
 const columns=(await f.admin.query("SELECT column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema=$1 AND table_name='runtime_tasks' ORDER BY ordinal_position",[fallback])).rows;
 assert.equal((await f.admin.query("SELECT to_regclass($1) AS relation",[f.schema+".runtime_tasks"])).rows[0].relation,null);
 const blocker=await f.admin.connect();let targetOid:number|undefined;
 try{
  await blocker.query("BEGIN");await blocker.query('SELECT * FROM "'+fallback+'".runtime_tasks FOR UPDATE');
  for(const phase of ["target missing","target existing"]){
   await f.open();
   const actual=(await f.audit.query("SELECT 'runtime_tasks'::regclass::oid AS oid,current_schema() AS schema,current_schemas(false)::text[] AS schemas")).rows[0];
   const qualified=Number((await f.admin.query("SELECT to_regclass($1)::oid AS oid",[f.schema+".runtime_tasks"])).rows[0].oid);
   assert.equal(Number(actual.oid),qualified);assert.notEqual(qualified,fallbackOid);assert.equal(actual.schema,f.schema);assert.deepEqual(actual.schemas,[f.schema,fallback]);
   if(targetOid!==undefined)assert.equal(qualified,targetOid);targetOid=qualified;
   assert.deepEqual((await f.admin.query('SELECT * FROM "'+fallback+'".runtime_tasks')).rows,before);
   assert.deepEqual((await f.admin.query("SELECT column_name,data_type,is_nullable,column_default FROM information_schema.columns WHERE table_schema=$1 AND table_name='runtime_tasks' ORDER BY ordinal_position",[fallback])).rows,columns);
   t.diagnostic(JSON.stringify({phase,targetOid,fallbackOid,searchPath:actual.schemas,fallbackReadLockHeld:true}));
  }
 }finally{await blocker.query("ROLLBACK");blocker.release();}
});

test("runtime initialization holds its highest task lock before a new business read and releases it after migration",{skip:!fixture,timeout:20000},async t=>{
 const f=await isolatedStartupSchema(t),store=await f.open(),id=randomUUID();await store.submit(id,{original:"initialization-first"});
 const before=await store.get(id);assert.ok(before);
 const ids=(await f.audit.query("SELECT 'runtime_tasks'::regclass::oid AS tasks,'runtime_events'::regclass::oid AS events")).rows[0];
 const gate=await f.audit.connect(),business=await f.audit.connect();let startup:Promise<unknown>|undefined,write:Promise<unknown>|undefined;
 const businessPid=Number((await business.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
 const locks=async()=>(await f.audit.query("SELECT pid,relation,mode,granted,pg_blocking_pids(pid) AS blockers FROM pg_locks WHERE relation=ANY($1::oid[]) ORDER BY pid,relation,mode",[[ids.tasks,ids.events]])).rows;
 try{
  await gate.query("BEGIN");await gate.query("LOCK TABLE runtime_events IN ACCESS EXCLUSIVE MODE");
  startup=f.open().then(()=>({ok:true}),error=>({ok:false,code:error.code,detail:error.detail}));
  await waitStartup(async()=>(await locks()).some(row=>row.relation===ids.events&&!row.granted),"initializer did not reach the owned events lock");
  write=(async()=>{
   try{await business.query("BEGIN");await business.query("SELECT id FROM runtime_tasks WHERE id=$1",[id]);await business.query("UPDATE runtime_tasks SET updated=updated+1 WHERE id=$1",[id]);await business.query("COMMIT");return {ok:true};}
   catch(error){await business.query("ROLLBACK");return {ok:false,code:(error as {code?:string}).code};}
  })();
  await waitStartup(async()=>(await locks()).some(row=>row.pid===businessPid&&row.relation===ids.tasks&&!row.granted),"new business did not wait for the initializer");
  const waiting=await locks();t.diagnostic(JSON.stringify({phase:"initialization-before-business",waiting}));
  assert.ok(waiting.some(row=>row.relation===ids.tasks&&row.mode==="AccessExclusiveLock"&&row.granted));
  assert.ok(waiting.some(row=>row.pid===businessPid&&row.relation===ids.tasks&&row.mode==="AccessShareLock"&&!row.granted),"business read bypassed startup's highest lock");
  await gate.query("COMMIT");const outcomes=await Promise.all([startup,write]);assert.deepEqual(outcomes,[{ok:true},{ok:true}]);
  assert.equal((await store.get(id))!.updated,before.updated+1);
 }finally{await gate.query("ROLLBACK").catch(()=>{});await Promise.all([startup,write]);await business.query("ROLLBACK").catch(()=>{});gate.release();business.release();}
});

test("two real workers accept the original queued task before readiness and consume local A2A material once",{skip:!fixture,timeout:30000},async t=>{
 const f=await isolatedStartupSchema(t),tasks=await f.open();
 const {default:express}=await import("express"),{once}=await import("node:events");
 const {mkdtemp,writeFile,readFile,rm}=await import("node:fs/promises"),{tmpdir}=await import("node:os"),path=await import("node:path"),{fileURLToPath}=await import("node:url");
 const {emptyFilters}=await import("../src/domain/spatial");
 const dir=await mkdtemp(path.join(tmpdir(),"oe-startup-consumer-")),modelLog=path.join(dir,"calls.jsonl");
 const oldPath=process.env.PATH,oldDiscovery=process.env.ONEEARTH_DISCOVERY_URL;
 const query="查找已授权的资料",intent={purpose:query,task:query,region:null,time:null,months:[]};
 const plan={action:"search",goal:query,evidenceNeed:"discover",targets:[],reason:"需要实际材料",clarification:null,researchIntent:intent,conversationContext:query,evidenceGap:"需要实际来源记录"};
 const cli="#!"+process.execPath+"\nimport fs from 'node:fs';let prompt='';for await(const part of process.stdin)prompt+=part;let phase='plan',answer="+JSON.stringify(plan)+";if(prompt.includes('\"remainingModelCalls\"')){phase='evidence';answer={action:'answer',targets:[],gap:null,clarification:null,reason:'已有目录材料'};}else if(prompt.includes('calculationRequests')&&prompt.includes('sections')){phase='answer';let value;try{value=JSON.parse(prompt.slice(prompt.lastIndexOf('\\n')+1));}catch{}const ref=value?.catalogue?.[0]?.ref||'S1';answer={message:'已取得受控目录记录。['+ref+']',sections:[],limitation:'仅目录元数据，未读取原始文件。',followUp:'',researchNotes:[],calculationRequests:[]};}fs.appendFileSync("+JSON.stringify(modelLog)+",JSON.stringify({phase})+'\\n');process.stdout.write(JSON.stringify(answer));";
 await writeFile(path.join(dir,"codex"),cli,{mode:0o700});
 process.env.PATH=dir+path.delimiter+(oldPath??"");
 const paper:import("../src/domain/paper-record").PaperRecord={id:"earthnano:"+"a".repeat(64),dsKey:"doi:10.9999/startup-material",papers:1,paperTitle:"Controlled startup publication",studyContext:"",points:[],need:{product:"Controlled authorized material",name:"Dataset",type:"Dataset",source:"文献资料",status:"Published",detail:"Controlled catalogue metadata only",profile:{role:"data",spatial:"coverage",coverage:"world",access:"Public",limitation:"Only catalogue metadata"},tabs:[]}};
 const remoteId=randomUUID(),remoteContext=randomUUID();
 const material={plan:{dataQuestion:query,questionMode:"preserve",dataNeed:null,paper:{region:[],facets:[]},web:[],researchIntent:intent,conversationContext:query,hainaQueries:[],paperQueries:[],webQueries:[]},papers:[paper],haina:[],searches:[],sourceStatus:[{source:"文献资料",status:"done",count:1}],issues:[]};
 const snapshot=()=>({id:remoteId,contextId:remoteContext,status:{state:"TASK_STATE_COMPLETED"},artifacts:[{artifactId:"startup-result",parts:[{data:{kind:"oneearth.discovery.event.v1",event:{seq:1,result:material}}}]}]});
 const provider=express();provider.use(express.json({type:"application/a2a+json"}));const requests:Array<{at:number;messageId?:string}>=[];
 provider.post("/message:send",(req,res)=>{requests.push({at:Date.now(),messageId:req.body.message?.messageId});res.json({task:snapshot()});});
 provider.get("/tasks/:id",(_req,res)=>res.json(snapshot()));
 const server=provider.listen(0,"127.0.0.1");await once(server,"listening");const addr=server.address();assert.ok(addr&&typeof addr!=="string");process.env.ONEEARTH_DISCOVERY_URL="http://127.0.0.1:"+addr.port;
 type Actor={child:ChildProcess;pid:number|undefined;ready:boolean;readyAt?:number;exit?:number|null;signal?:NodeJS.Signals|null;error?:Error;log:string;finished:Promise<void>};
 const actors:Actor[]=[];let closing=false;
 f.beforeClose.push(async()=>{
  closing=true;let forced=false;
  try{
   for(const actor of actors)if(actor.exit===undefined&&!actor.error)actor.child.kill("SIGTERM");
   const finished=Promise.all(actors.map(actor=>actor.finished));
   const wait=async(ms:number)=>{let timer:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([finished.then(()=>true),new Promise<false>(resolve=>{timer=setTimeout(()=>resolve(false),ms);})]);}finally{clearTimeout(timer);}};
   if(!await wait(3000)){forced=true;for(const actor of actors)if(actor.exit===undefined)actor.child.kill("SIGKILL");assert.ok(await wait(2000),"owned worker did not exit");}
  }finally{
   server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(dir,{recursive:true,force:true});
   if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;
   if(oldDiscovery===undefined)delete process.env.ONEEARTH_DISCOVERY_URL;else process.env.ONEEARTH_DISCOVERY_URL=oldDiscovery;
   t.diagnostic(JSON.stringify({phase:"physical-cleanup",workers:actors.map(({pid,ready,exit,signal,log})=>({pid,ready,exit,signal,log})),providerClosed:!server.listening,forced}));
  }
  assert.equal(forced,false,"owned idle workers required a forced kill");
 });
 const gate=await f.audit.connect();let held=false;
 const id=randomUUID(),body={query,conversationId:randomUUID(),turnId:randomUUID(),history:[],config:{executor:"codex",model:"gpt-6-luna"},context:{filters:emptyFilters(),caseId:null,selection:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"controlled startup"}}};
 const checkActors=()=>{if(closing)return;for(const actor of actors){if(actor.error)throw actor.error;if(actor.exit!==undefined)assert.fail("worker exited before consumption: "+JSON.stringify({pid:actor.pid,code:actor.exit,signal:actor.signal,log:actor.log}));}};
 try{
  await gate.query("BEGIN");held=true;await gate.query("SELECT pg_advisory_xact_lock(7142511)");
  for(let i=0;i<2;i++){
   const child=spawn(process.execPath,["--import",new URL("../scripts/test-legacy-executor.mjs",import.meta.url).href,"--import","tsx",fileURLToPath(new URL("./runtime-worker.ts",import.meta.url))],{cwd:fileURLToPath(new URL("../",import.meta.url)),env:{...process.env,ONEEARTH_RUNTIME_DATABASE_URL:f.url,ONEEARTH_STATE_DIR:path.join(dir,"worker-"+i),ONEEARTH_OBSERVATION_COORDINATOR:i?"false":"true"},stdio:["ignore","pipe","pipe"]});
   let finish!:()=>void;const actor:Actor={child,pid:child.pid,ready:false,log:"",finished:new Promise<void>(resolve=>{finish=resolve;})};actors.push(actor);
   child.stdout!.on("data",bytes=>{actor.log=(actor.log+bytes).slice(-8000);if(actor.log.includes("OneEarth runtime worker started")){actor.ready=true;actor.readyAt??=Date.now();}});
   child.stderr!.on("data",bytes=>{actor.log=(actor.log+bytes).slice(-8000);});
   child.once("error",error=>{actor.error=error;finish();});child.once("close",(code,signal)=>{actor.exit=code;actor.signal=signal;finish();});
  }
  await waitStartup(async()=>{checkActors();return Number((await f.audit.query("SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory' AND objid=7142511 AND NOT granted")).rows[0].n)===2;},"two physical workers did not overlap in initialization");
  assert.ok(actors.every(actor=>!actor.ready));const acceptedAt=Date.now();await tasks.submit(id,body);const accepted=await tasks.get(id);assert.ok(accepted);assert.equal(accepted.status,"queued");assert.equal(requests.length,0);
  t.diagnostic(JSON.stringify({phase:"accepted-before-ready",id,acceptedAt,pids:actors.map(actor=>actor.pid),ready:actors.map(actor=>actor.ready),task:accepted}));
  await gate.query("COMMIT");held=false;
  await waitStartup(async()=>{
   checkActors();const task=await tasks.get(id);
   assert.notEqual(task?.status,"failed",JSON.stringify(await tasks.terminal(id)));
   return actors.every(actor=>actor.ready)&&task?.status==="complete";
  },"original task did not complete through the real workers");
  const terminal=await tasks.terminal(id);assert.ok((terminal?.result as {paperRecords?:{id:string}[]})?.paperRecords?.some(row=>row.id===paper.id),JSON.stringify(terminal));
  assert.equal(requests.length,1,"startup overlap must not duplicate discovery");assert.equal((await tasks.get(id))!.body,accepted.body);
  const rows=(await f.audit.query("SELECT id,lease_fence,lease_owner,lease_until FROM runtime_tasks WHERE id=$1",[id])).rows;assert.equal(rows.length,1);assert.ok(Number(rows[0].lease_fence)>=1);assert.equal(rows[0].lease_owner,null);assert.equal(rows[0].lease_until,null);
  assert.ok(actors.every(actor=>actor.readyAt!>=acceptedAt));const calls=(await readFile(modelLog,"utf8")).trim().split("\n").map(line=>JSON.parse(line));
  t.diagnostic(JSON.stringify({phase:"physical-consumed",id,acceptedAt,workers:actors.map(({pid,readyAt})=>({pid,readyAt})),requests,lease:rows[0],modelCalls:calls}));
 }finally{if(held)await gate.query("ROLLBACK");gate.release();}
});
