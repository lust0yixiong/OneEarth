import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import {once} from "node:events";
import {appendFile,mkdir,writeFile,access} from "node:fs/promises";
import {createServer} from "node:net";
import {dirname,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as pause} from "node:timers/promises";
import express from "express";
import {Pool} from "pg";
import {emptyFilters,cellAt,gridSpec} from "../../src/domain/spatial.ts";
import {validContext} from "../../server/validation.ts";
import {discoveryRequestFingerprint,discoveryDelegationLookupPath} from "../../server/discovery-request-fingerprint.ts";

const source=resolve(dirname(fileURLToPath(import.meta.url)),"../..");
const evidence=process.env.ONEEARTH_PRODUCT_EVIDENCE,scratch=process.env.ONEEARTH_STATE_DIR;
assert.equal(process.env.ONEEARTH_PRODUCT_FIXTURE,"loopback-only");
assert.equal(new URL(process.env.ONEEARTH_RUNTIME_DATABASE_URL).host,"127.0.0.1:56578");
assert.match(new URL(process.env.ONEEARTH_RUNTIME_DATABASE_URL).pathname,/^\/oneearth_product_chain_test_[a-f0-9]{12}$/u);
assert.equal(await access(join(source,".env")).then(()=>true,()=>false),false,"A fixture source must not load real deployment .env");
await mkdir(evidence,{recursive:true});
const deny=createServer();await assert.rejects(new Promise((yes,no)=>{deny.once("error",no);deny.listen(11906,"127.0.0.1",()=>deny.close(yes));}),e=>e.code==="EPERM"||e.code==="EACCES");
const db=new Pool({connectionString:process.env.ONEEARTH_RUNTIME_DATABASE_URL});
const apiUrl="http://127.0.0.1:11904",fixtureUrl="http://127.0.0.1:11905";
const roles=[],modelCalls=[],modelAttempts=[],legacyCalls=[],discoveryAttempts=[],submissions=[],spatialCalls=[],remoteTasks=new Map(),scopes=new Map();
const revision="d".repeat(64);let enabled=true,stopping=false,generation=0;
const gates={model:{enabled:false,query:"",released:false,heldRunIds:[]},discovery:{enabled:false,query:"",released:false,heldRemoteIds:[]}},heldArtifacts=new Map();
const log=(file,value)=>appendFile(join(evidence,file),JSON.stringify({at:Date.now(),...value})+"\n");
const clean=value=>String(value).replace(/postgres(?:ql)?:\/\/[^\s'"]+/gu,"[disposable database]");
async function waitFor(fn,label,ms=25000){const end=Date.now()+ms;for(;;){const v=await fn();if(v)return v;if(Date.now()>=end)throw Error("Timed out waiting for "+label);await pause(50);}}
function discoveryMaterials(receipts){
  return receipts.flatMap(receipt=>receipt.capability==="find_materials"&&receipt.result?[receipt.result]:[]);
}
function findMaterials(query,completion="await-result",cancelScope="run"){
  return {action:{capability:"find_materials",query},completion,cancelScope};
}
function choose(input){
  const {query:q,authorized,receipts,requestedReceipts=[]}=input;
  assert.equal(q,input.session.query);
  assert.equal(typeof q,"string");
  const current=discoveryMaterials(receipts);
  const actual=[...(authorized?.materials??[]),...discoveryMaterials(requestedReceipts),...current];
  const materials=[...new Map(actual.map(row=>[row.batchId,row])).values()];
  const hasReceipts=receipts.length>0;
  if(q.includes("开发续接受理恢复")){
    if(!hasReceipts)return {kind:"operations",operations:[findMaterials("开发续接首项")]};
    if(current.length===1&&input.phase===1)return {kind:"operations",operations:[findMaterials("开发续接第一项"),findMaterials("开发恢复第二项")]};
  }
  if(!hasReceipts&&q.includes("开发仅独立"))return {kind:"operations",operations:[findMaterials("开发独立后续资料","independent","independent")]};
  if(!hasReceipts&&q.includes("开发部分受理恢复"))return {kind:"operations",operations:[findMaterials("开发恢复第一项"),findMaterials("开发恢复第二项")]};
  const find=/再查|继续查找|再发现|新资料|更多资料/u.test(q);
  if(!hasReceipts&&(!materials.length||find)){
    if(/比例尺|你好|解释概念/u.test(q))return {kind:"answer",message:"比例尺表示图上距离与实际距离的比例。"};
    const count=/顺序/u.test(q)?1:/两批|两项|多个/u.test(q)?2:1;
    const operations=Array.from({length:count},(_,index)=>findMaterials(q+" · "+(index===0?"第一批":"第二批")));
    if(/独立/u.test(q))operations.push(findMaterials(q+" · 独立后续资料","independent","independent"));
    return {kind:"operations",operations};
  }
  if(input.phase===1&&/顺序/u.test(q)&&current.length===1){
    return {kind:"operations",operations:[findMaterials(q+" · 第二批（读取 "+current[0].items[0].id+" 后继续）")]};
  }
  assert.ok(materials.length,"An answer about source data must read actual material from its received model wire");
  const selected=/第二批/u.test(q)&&!hasReceipts?[materials[1]??materials.at(-1)]:materials;
  const details=selected.map(row=>"资料批次 "+(materials.indexOf(row)+1)+"（"+row.batchId+"）"+row.items.map(item=>item.title+" · "+item.id+" · "+(item.url??item.source)).join("；")+(row.complete?"":"；资料尚不完整："+row.limitation)).join("\n\n");
  return {kind:"answer",message:"依据本轮获准的原资料：\n\n"+details};
}
function stream(res,text){const event=(type,sequence_number,extra)=>"data: "+JSON.stringify({type,sequence_number,item_id:"fixture",output_index:0,content_index:0,...extra})+"\n\n";
  res.set({"Content-Type":"text/event-stream","Cache-Control":"no-cache"});res.end(event("response.output_text.delta",0,{delta:text})+event("response.output_text.done",1,{text})+event("response.completed",2,{response:{status:"completed",usage:{input_tokens:100,output_tokens:30,total_tokens:130}}}));}
const app=express();app.use(express.json({limit:"2mb",type:["application/json","application/a2a+json"]}));
app.post("/model",async(req,res)=>{
  const attempt={ordinal:modelAttempts.length+1,role:req.headers["x-oneearth-fixture-role"],wire:req.body};modelAttempts.push(attempt);await log("model-attempts.ndjson",attempt);
  assert.equal(req.headers.authorization,"Bearer ONEEARTH_PRODUCT_FIXTURE_ONLY");
  const wire=req.body;assert.equal(wire.model,"deepseek-flash");assert.equal(wire.stream,true);assert.deepEqual(wire.tools,[]);assert.equal(wire.tool_choice,"none");
  const prompt=wire.input[1].content[0].text,marker="ONEEARTH_EXECUTOR_INPUT\n";
  if(!prompt.includes(marker)){
    const payload=JSON.parse(prompt.split("\n").at(-1));assert.equal(typeof payload.question,"string","Legacy fixed controls still parse their actual received wire");
    const plain=prompt.startsWith("你是 OneEarth 的对话助手。本轮已经完成意图分类");
    assert.ok(plain||prompt.includes("decide"),"Only the existing foreground planner and plain-answer controls are permitted");
    const decision=plain?"比例尺表示图上距离与实际距离的比例。本轮问题是："+payload.question:{decide:{kind:"respond",reply:null,targets:[]},
      ...(payload.gridCoverage?.status==="ready"||payload.adoptedRangeUnavailable?{gridIntent:"none"}:{}),
      ...(payload.layerObservation?{layerObservationUse:"unrelated"}:{}),...(payload.caseObservation?{caseObservationUse:"unrelated"}:{}),
      ...(payload.observationMaterials||payload.observationUnavailable?{observationUse:"unrelated"}:{})};
    const entry={ordinal:attempt.ordinal,role:attempt.role,mode:plain?"legacy-public-answer":"legacy-planning",payload,decision,wire};legacyCalls.push(entry);await log("legacy-model-wire.ndjson",entry);
    stream(res,plain?decision:JSON.stringify(decision));return;
  }
  const input=JSON.parse(prompt.split(marker).at(-1));
  const {originRunId:runId,conversationId}=input.session;
  assert.ok(runId&&conversationId);
  assert.ok(Number.isSafeInteger(input.phase)&&Array.isArray(input.receipts));
  const entry={ordinal:modelCalls.length+1,role:req.headers["x-oneearth-fixture-role"],runId,input,decision:null,wire};modelCalls.push(entry);await log("model-wire.ndjson",{phase:"request",...entry});
  if(gates.model.enabled&&!gates.model.released&&input.phase===0&&input.session.query.includes(gates.model.query)){
    gates.model.heldRunIds.push(runId);
    await waitFor(()=>{if(res.destroyed)throw Error("Held model response was closed");return gates.model.released;},"model gate release",105000);
  }
  const decision=choose(input);entry.decision=decision;await log("model-wire.ndjson",{phase:"response",ordinal:entry.ordinal,runId:entry.runId,decision});
  stream(res,JSON.stringify(decision));
});
const direct=(res,kind,value,extra={})=>res.json({message:{role:"ROLE_AGENT",messageId:randomUUID(),contextId:randomUUID(),parts:[{data:{kind,value,...extra}}]}});
app.post("/message:send",async(req,res)=>{
  const {messageId,parts}=req.body.message,{kind,input}=parts[0].data;
  if(kind==="oneearth.paper.query.v1")return direct(res,"oneearth.paper.result.v1",{records:[],nextCursor:null,total:0,cached:true,catalog:{complete:true,revision:"fixed-paper"}},{operation:"list"});
  if(kind==="oneearth.haina.catalog.query.v1")return direct(res,"oneearth.haina.catalog.result.v1",{records:[],nextCursor:null,total:0,complete:true,synced:"2026-11-29T00:00:00.000Z",endpoint:fixtureUrl,areaId:"fixture",warning:"",refreshing:false});
  assert.equal(kind,"oneearth.discovery.request.v1");
  const attempt={ordinal:discoveryAttempts.length+1,requestId:messageId};
  discoveryAttempts.push(attempt);
  const op=(await db.query(`SELECT s.operation_id AS "operationId",o.body->>'runId' AS "runId",r.checkpoint FROM runtime_operation_steps s JOIN runtime_operations o ON o.operation_id=s.operation_id JOIN runtime_steps r ON r.id=s.operation_id WHERE s.request_id=$1`,[messageId])).rows[0];
  assert.ok(op,"A discovery request must belong to a persisted operation");
  attempt.operationId=op.operationId;
  attempt.runId=op.runId;
  assert.equal(op.checkpoint.delegation.messageId,messageId);assert.equal(op.checkpoint.delegation.submitted,true);
  assert.ok(!submissions.some(x=>x.operationId===op.operationId),"An operation may not submit a duplicate A2A request");
  const remoteId=randomUUID(),nonce=randomBytes(12).toString("hex"),partial=/部分|取消|独立后续/u.test(input.query);
  const item={id:"dataset:"+op.operationId+":"+nonce,kind:"dataset",title:(input.query.includes("第二批")?"第二批":"第一批")+"固定公开观测资料 "+nonce,source:"隔离固定目录",url:"https://example.test/oneearth/product/"+op.operationId+"/"+nonce};
  const task={id:remoteId,contextId:randomUUID(),status:{state:partial?"TASK_STATE_WORKING":"TASK_STATE_COMPLETED"},artifacts:[{artifactId:"fixed-discovery",parts:[{data:{kind:"oneearth.discovery.event.v1",event:{seq:1,result:{
    plan:{dataQuestion:input.query,questionMode:"preserve",dataNeed:null,paper:{region:[],facets:[]},web:[],researchIntent:{purpose:input.query,task:input.query,region:null,time:null,months:[]},conversationContext:input.query,hainaQueries:[],paperQueries:[],webQueries:[]},
    papers:[],haina:[item],searches:[],sourceStatus:[{source:"隔离目录",status:partial?"running":"done",count:1}],issues:[],
  }}}}]}]};
  const gateHeld=gates.discovery.enabled&&!gates.discovery.released&&input.query.includes(gates.discovery.query);
  if(gateHeld){heldArtifacts.set(remoteId,task.artifacts);task.artifacts=[];task.status.state="TASK_STATE_WORKING";gates.discovery.heldRemoteIds.push(remoteId);}
  const entry={...op,checkpoint:undefined,requestId:messageId,remoteId,input,nonce,item,partial,gateHeld,fingerprint:discoveryRequestFingerprint(kind,input)};
  submissions.push(entry);remoteTasks.set(remoteId,task);await log("discovery.ndjson",entry);res.json({task});
});
app.get(discoveryDelegationLookupPath+"/:id",(req,res)=>{
  if(req.headers.authorization!=="Bearer "+process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN)return res.sendStatus(404);
  const entry=submissions.find(x=>x.requestId===req.params.id);
  if(!entry)return res.status(404).json({code:"DELEGATION_NOT_FOUND",idempotentReplay:true});
  if(req.headers["x-oneearth-request-fingerprint"]!==entry.fingerprint)return res.sendStatus(409);
  res.json({taskId:entry.remoteId,idempotentReplay:true});
});
app.get("/tasks/:id",(req,res)=>{const task=remoteTasks.get(req.params.id);if(!task)return res.sendStatus(404);res.json(task);});
app.post(/^\/tasks\/([^/]+):cancel$/,(req,res)=>{const task=remoteTasks.get(req.params[0]);if(!task)return res.sendStatus(404);task.status.state="TASK_STATE_CANCELED";void log("remote-stops.ndjson",{remoteId:task.id});res.json(task);});
function registerScope(filters,selection,batch=null){
  assert.ok(validContext({filters,selection,caseId:null,layer:"all",gridSystem:selection?.grid.system??"h3",camera:{center:selection?.point??[0,0],zoom:1,reason:"fixed spatial"},citation:null}));
  const summary={filters,selection,caseId:batch?.caseId??null,layer:batch?.layer??"all",metric:batch?.metric??"products",candidateCount:batch?new Set(batch.ids).size:null,
    candidateIdentity:batch?createHash("sha256").update(JSON.stringify(batch.ids)).digest("hex"):null};
  const scope={id:randomUUID(),revision,summary};scopes.set(scope.id,scope);return scope;
}
app.get("/api/coverage/revision",(_req,res)=>res.json({revision}));
app.post("/api/coverage/scopes",(req,res)=>{if(req.body.revision&&req.body.revision!==revision)return res.sendStatus(409);
  const scope=registerScope(req.body.filters,req.body.selection??req.body.batch?.selection??null,req.body.batch??null);spatialCalls.push({operation:"register",scope});res.json({id:scope.id,revision,scope:scope.summary});});
app.post("/api/coverage/cells",(req,res)=>{const scope=scopes.get(req.body.id);if(!scope||req.body.revision&&req.body.revision!==revision)return res.sendStatus(410);
  const cells=req.body.cells;if(!Array.isArray(cells)||!cells.every(x=>typeof x==="string")||scope.summary.selection&&cells.some(x=>x!==scope.summary.selection.id))return res.sendStatus(400);
  spatialCalls.push({operation:"read",id:scope.id,cells});res.json({revision,ready:cells,pending:0,cells:cells.map(id=>[id,0]),members:cells.map(id=>[id,[]]),sourceIds:cells.map(id=>[id,[]]),scope:scope.summary});});
function start(role,entry){
  const env={...process.env,ONEEARTH_PRODUCT_ROLE:role,ONEEARTH_EXECUTOR_LOOP_ENABLED:String(enabled)};
  const child=spawn(process.execPath,["--import",join(source,"scripts/isolated-product-chain/https-preload.mjs"),"--import","tsx",join(source,entry)],{cwd:source,env,stdio:["ignore","pipe","pipe"]});
  const item={role,pid:child.pid,child,startedAt:Date.now(),output:"",ready:false,generation};roles.push(item);
  const save=async chunk=>{const text=clean(chunk);item.output+=text;await appendFile(join(evidence,role+".log"),text);if(role==="index"?text.includes("OneEarth workbench on"):text.includes("OneEarth runtime worker started"))item.ready=true;};
  child.stdout.on("data",chunk=>void save(chunk));child.stderr.on("data",chunk=>void save(chunk));
  item.exited=new Promise(resolve=>{child.once("error",error=>resolve(item.exit={error:error.message}));child.once("exit",(code,signal)=>resolve(item.exit={code,signal}));});return item;
}
async function stopGroup(){await Promise.all(roles.filter(x=>!x.exit).map(async item=>{item.child.kill("SIGTERM");await Promise.race([item.exited,pause(4000)]);if(!item.exit){item.child.kill("SIGKILL");await item.exited;}}));}
async function startGroup(){generation++;
  // All three normal entrypoints are dispatched before any readiness wait or product schema query.
  const group=[start("index","server/index.ts"),start("worker-1","server/runtime-worker.ts"),start("worker-2","server/runtime-worker.ts")];
  await waitFor(()=>{for(const item of group)if(item.exit)throw Error(item.role+" exited: "+item.output.slice(-2500));return group.every(item=>item.ready);},"normal index and both workers",45000);
  const tables=(await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename LIKE 'runtime_product_executor_%' ORDER BY tablename")).rows.map(x=>x.tablename);
  assert.deepEqual(tables,["runtime_product_executor_calls","runtime_product_executor_sessions"]);
  await saveManifest();
}
async function saveManifest(){await writeFile(join(evidence,"manifest.json"),JSON.stringify({sourceDir:source,tree:process.env.ONEEARTH_PRODUCT_TREE??null,apiUrl,fixtureUrl,database:new URL(process.env.ONEEARTH_RUNTIME_DATABASE_URL).pathname.slice(1),
  controllerPid:process.pid,frontendIndexSha256:process.env.ONEEARTH_PRODUCT_DIST_SHA,registryEnabled:enabled,generation,roles:roles.map(({role,pid,ready,exit,startedAt,generation})=>({role,pid,ready,exit,startedAt,generation})),
  startup:"normal index.ts plus two runtime-worker.ts spawned together before any readiness wait; no product table precreation",wireLog:join(evidence,"model-wire.ndjson"),discoveryLog:join(evidence,"discovery.ndjson"),
  scopeSamplesEndpoint:fixtureUrl+"/control/scope",countersEndpoint:fixtureUrl+"/control/state",stopCommand:"curl -X POST "+fixtureUrl+"/control/stop",sourceUrlsAreSynthetic:true,staticSqliteCache:"fixture prewarmed; no cold-cache concurrency claim"},null,2)+"\n");}
app.get("/control/state",(_req,res)=>res.json({modelCount:modelAttempts.length,validProductModelCount:modelCalls.length,legacyModelCount:legacyCalls.length,discoveryAttemptCount:discoveryAttempts.length,discoveryAttempts,discoveryCount:submissions.length,spatialCount:spatialCalls.length,registryEnabled:enabled,generation,gates,
  modelCalls:modelCalls.map(({ordinal,runId,role,decision})=>({ordinal,runId,role,decision})),submissions,roles:roles.map(({role,pid,ready,exit,startedAt,generation})=>({role,pid,ready,exit,startedAt,generation}))}));
app.get("/control/scope",(req,res)=>{const grid=gridSpec("h3",2),point=req.query.which==="B"?[120,30]:[105,25],selection={id:cellAt(point,grid),point,grid};const scope=registerScope(emptyFilters(),selection);res.json({revision,range:{scope:{kind:"grid",place:"隔离研究网格",selection,coverageScope:scope}}});});
app.post("/control/gates",(req,res)=>{
  for(const kind of ["model","discovery"])if(req.body[kind])Object.assign(gates[kind],{enabled:req.body[kind].enabled===true,query:String(req.body[kind].query??""),released:false});
  if(req.body.model)gates.model.heldRunIds=[];
  if(req.body.discovery)gates.discovery.heldRemoteIds=[];
  res.json(gates);
});
app.post("/control/release",(req,res)=>{
  if(req.body.kind==="model")gates.model.released=true;
  else if(req.body.kind==="discovery"){
    gates.discovery.released=true;
    for(const [id,artifacts]of heldArtifacts){const task=remoteTasks.get(id);if(task?.status.state==="TASK_STATE_WORKING"){task.artifacts=artifacts;task.status.state="TASK_STATE_COMPLETED";}}
    heldArtifacts.clear();
  }else for(const [id,task]of remoteTasks)if(!req.body.remoteId||id===req.body.remoteId)if(task.status.state==="TASK_STATE_WORKING")task.status.state="TASK_STATE_COMPLETED";
  res.json({ok:true});
});
app.post("/control/restart",async(req,res)=>{await stopGroup();enabled=req.body.enabled!==false;await startGroup();res.json({ok:true,registryEnabled:enabled,generation});});
// Fault injection belongs to this disposable fixture, never a product adapter.
const admissionLock=62430411;let admissionHolder;
app.post("/control/admission-fault",async(_req,res)=>{
  assert.ok(!admissionHolder,"Only one admission fault may be active");
  await db.query(`CREATE FUNCTION oneearth_fixture_hold_admission() RETURNS trigger LANGUAGE plpgsql AS $fn$
  BEGIN IF NEW.body#>>'{input,query}'='开发恢复第二项' THEN PERFORM pg_advisory_xact_lock(62430411::bigint); END IF; RETURN NEW; END $fn$;
  CREATE TRIGGER oneearth_fixture_hold_admission BEFORE INSERT ON runtime_operations FOR EACH ROW EXECUTE FUNCTION oneearth_fixture_hold_admission();`);
  admissionHolder=await db.connect();await admissionHolder.query("SELECT pg_advisory_lock($1::bigint)",[admissionLock]);
  await log("admission-fault.ndjson",{phase:"armed",query:"开发恢复第二项"});res.json({armed:true});
});
app.get("/control/admission-fault",async(_req,res)=>{
  const row=(await db.query("SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND objid=$1 AND NOT granted) AS blocked",[admissionLock])).rows[0];res.json(row);
});
app.post("/control/crash-restart",async(req,res)=>{
  assert.ok(admissionHolder,"Arm the admission fault first");
  const kind=req.body.kind??"all";assert.ok(["all","index","workers"].includes(kind));
  const old=roles.filter(item=>!item.exit&&(kind==="all"||kind==="index"&&item.role==="index"||kind==="workers"&&item.role!=="index"));for(const item of old)item.child.kill("SIGKILL");
  await Promise.all(old.map(item=>item.exited));assert.ok(old.every(item=>item.exit.signal==="SIGKILL"));
  await admissionHolder.query("SELECT pg_advisory_unlock($1::bigint)",[admissionLock]);admissionHolder.release();admissionHolder=undefined;
  await db.query("DROP TRIGGER oneearth_fixture_hold_admission ON runtime_operations; DROP FUNCTION oneearth_fixture_hold_admission()");
  await log("admission-fault.ndjson",{phase:"crashed-before-second-insert",oldPids:old.map(({role,pid})=>({role,pid}))});
  generation++;const restarted=old.map(item=>start(item.role,item.role==="index"?"server/index.ts":"server/runtime-worker.ts"));
  await waitFor(()=>{for(const item of restarted)if(item.exit)throw Error(item.output);return restarted.every(item=>item.ready);},"normal replacement roles",45000);await saveManifest();
  const current=roles.filter(item=>!item.exit).map(({role,pid})=>({role,pid}));
  await log("admission-fault.ndjson",{phase:"normal-restarted",newPids:current});res.json({oldPids:old.map(({role,pid})=>({role,pid})),newPids:current});
});
let stopController;
app.post("/control/stop",(_req,res)=>{res.json({ok:true});setTimeout(()=>void stopController(),25);});
app.use((error,_req,res,_next)=>{void log("fixture-errors.ndjson",{error:clean(error.stack??error)});res.status(500).json({error:"Fixed fixture rejected a request"});});
const server=app.listen(11905,"127.0.0.1");await once(server,"listening");
const finished=new Promise(resolve=>{
  stopController=async()=>{if(stopping)return;stopping=true;await stopGroup();if(admissionHolder){await admissionHolder.query("SELECT pg_advisory_unlock($1::bigint)",[admissionLock]);admissionHolder.release();admissionHolder=undefined;}server.closeAllConnections();await new Promise(done=>server.close(done));await db.end();await saveManifest();resolve();};
  process.once("SIGTERM",()=>void stopController());process.once("SIGINT",()=>void stopController());
});
// Only the unrelated isolated SQLite cache is warmed. Product/PostgreSQL tables
// are still created by the three normal roles dispatched concurrently below.
const {constellationService,parseSources}=await import("../../server/constellations.ts");
const staticCache=constellationService(join(scratch,"observations.sqlite"),parseSources(undefined));
const staticFeed=staticCache.latest();staticCache.close();
await writeFile(join(evidence,"static-cache-prewarm.json"),JSON.stringify({scope:"isolated observations.sqlite only",rows:staticFeed.records.length,productPgPrecreation:false,coldSqliteConcurrencyVerified:false},null,2)+"\n");
try{await startGroup();console.log(JSON.stringify({ready:true,apiUrl,fixtureUrl,manifest:join(evidence,"manifest.json")}));await finished;}
finally{if(!stopping)await stopController();}
