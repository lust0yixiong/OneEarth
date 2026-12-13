import assert from "node:assert/strict";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {homedir} from "node:os";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {isDeepStrictEqual} from "node:util";
import {runtimeActionAdapterRevision} from "../../server/runtime-action-executor.ts";
import {parseEnv} from "node:util";
import {setTimeout as pause} from "node:timers/promises";
import {Pool} from "pg";
import {chromium} from "playwright-core";
import {openQuestion} from "./browser-entry.mjs";
import {readWorkspaceResearchAction,readWorkspaceResearchOperationView} from "../../src/domain/workspace-research-state.ts";
import {workspaceDiscoveryAccessHeader} from "../../src/domain/workspace-discovery.ts";
import {emptyFilters} from "../../src/domain/spatial.ts";

const base="http://127.0.0.1:11904",control="http://127.0.0.1:11905",mode=process.env.ONEEARTH_REVIEW_MODE??"partial-start",old=process.env.ONEEARTH_REVIEW_EXPECT==="rejected-43";
const output=process.env.ONEEARTH_PRODUCT_BROWSER_EVIDENCE;assert.ok(output);await mkdir(output,{recursive:true});
const manifest=JSON.parse(await readFile(process.env.ONEEARTH_PRODUCT_MANIFEST,"utf8"));assert.equal(manifest.apiUrl,base);assert.match(manifest.database,/^oneearth_product_chain_test_[a-f0-9]{12}$/u);
const env=parseEnv(await readFile(join(homedir(),"Library/Application Support/OneEarth Next/iterations/native-agui-20261126/m2-runtime-fixture/test.env"),"utf8")),url=new URL(env.ONEEARTH_AGUI_TEST_DATABASE_URL);
assert.equal(url.host,"127.0.0.1:56578");url.pathname="/"+manifest.database;
const db=new Pool({connectionString:url.href,options:"-c default_transaction_read_only=on"});
const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const post=async(path,body)=>{const r=await fetch(control+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});assert.equal(r.status,200);return r.json();};
async function waitFor(fn,label,ms=70000){const end=Date.now()+ms;for(;;){const found=await fn();if(found)return found;if(Date.now()>end)throw Error("Timeout: "+label);await pause(150);}}
async function facts(id){const [ops,calls,cycles,term,budget]=await Promise.all([
 db.query(`SELECT o.body,o.result,t.status,t.lease_owner,t.lease_fence FROM runtime_operations o JOIN runtime_tasks t ON t.id=o.operation_id WHERE o.body->>'runId'=$1 ORDER BY o.body#>>'{input,executorCallId}'`,[id]),
 db.query("SELECT invocation_id,state,decision,outcome,input_hash,input FROM runtime_product_executor_calls WHERE run_id=$1 ORDER BY invocation_id",[id]),
 db.query("SELECT cycle_id,ready,outcome FROM runtime_executor_loop_cycles WHERE run_id=$1 ORDER BY cycle_id",[id]),
 db.query("SELECT event FROM runtime_agui_events WHERE run_id=$1 AND event->>'type' IN ('RUN_FINISHED','RUN_ERROR') ORDER BY seq",[id]),
 db.query("SELECT requests FROM runtime_model_budgets WHERE task_id=$1",[id])]);
 return {operations:ops.rows,calls:calls.rows,cycles:cycles.rows,terminal:term.rows.map(x=>x.event),requests:budget.rows[0]?.requests};
}
const same=(left,right,label)=>assert.ok(isDeepStrictEqual(left,right),label);
function fingerprint(value){
 const canonical=x=>Array.isArray(x)?x.map(canonical):x&&typeof x==="object"?
  Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])])):x;
 return digest(canonical(value));
}
async function currentFacts(run){
 const f=await facts(run.id);
 const {rows:sessions}=await db.query("SELECT session_id,binding FROM runtime_action_sessions WHERE active_run_id=$1 AND active_turn_id=$2",[run.id,run.turn]);
 assert.equal(sessions.length,1);
 const {session_id:sid,binding}=sessions[0];
 assert.equal(binding.sessionId,sid);assert.equal(binding.originRunId,run.id);
 assert.equal(binding.originTurnId,run.turn);assert.equal(binding.conversationId,run.conv);
 const {rows:phases}=await db.query("SELECT phase,input,state,decision,error,ready FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[sid]);
 const {rows:admissions}=await db.query(`SELECT identity,operation_id,conversation_id,action,context
  FROM runtime_action_admissions WHERE context#>>'{executorBinding,sessionId}'=$1 OR identity LIKE $2`,[sid,"executor:"+sid+":%"]);
 return {...f,sid,binding,phases,admissions};
}
function checkAdmissions(f,run,last,blocked){
 const proof=[];
 assert.equal(f.admissions.length,f.operations.length);
 for(let phase=0;phase<=last;phase++){
  const c=f.phases[phase];
  assert.equal(c.phase,phase);assert.equal(c.input.phase,phase);
  same(c.input.binding,f.binding,"input binding");
  assert.equal(c.state,"complete");assert.equal(c.error,null);
  assert.equal(c.ready,!(blocked&&phase===last));
  assert.equal(c.decision.kind,"operations");assert.equal(c.decision.operations.length,phase===last?2:1);
  const admitted=[];
  for(const [order,spec] of c.decision.operations.entries()){
   const callId=(f.binding.adapter.revision===runtimeActionAdapterRevision?"flash":"phase")+"."+phase+"."+order;
   const identity="executor:"+f.sid+":"+phase+":"+callId;
   const a=f.admissions.filter(x=>x.identity===identity);
   const ops=f.operations.filter(x=>x.body.input.executorCallId===callId);
   const count=blocked&&phase===last&&order===1?0:1;
   assert.equal(a.length,count);assert.equal(ops.length,count);
   if(!count)continue;
   const row=a[0],{body}=ops[0],i=body.input;
   assert.equal(row.conversation_id,run.conv);assert.equal(row.operation_id,body.operationId);
   assert.equal(row.context.operationId,body.operationId);
   same(row.context.executorBinding,f.binding,"admission binding");
   same(row.context.request,spec.action,"admitted decision item");
   same(i.runtimeAction,row.action,"admitted action");
   assert.equal(i.runtimeActionIdentity,identity);assert.equal(i.executorSessionId,f.sid);
   assert.equal(i.executorCycle,phase);assert.equal(i.executorCallOrder,order);
   assert.equal(i.executorCompletion,spec.completion);assert.equal(i.executorCancelScope,spec.cancelScope);
   assert.equal(i.query,spec.action.query);
   admitted.push({order,callId,operationId:body.operationId});
  }
  proof.push({phase,ready:c.ready,state:c.state,error:c.error,proposed:c.decision.operations.length,
   inputDigest:fingerprint(c.input),decisionDigest:fingerprint(c.decision),admitted});
 }
 assert.equal(proof.reduce((n,x)=>n+x.admitted.length,0),f.operations.length);
 return proof;
}
async function heldBy(run,cycle){
 const controlState=await fetch(control+"/control/state").then(r=>r.json());
 const calls=controlState.modelCalls.filter(x=>x.runId===run.id);
 assert.equal(calls.length,cycle+1);
 const role=calls[cycle].role;
 assert.ok(cycle?/^worker-[12]$/.test(role):role==="index");
 const roles=controlState.roles.filter(x=>x.ready&&!x.exit);
 const owner=roles.find(x=>x.role===role);assert.ok(owner);
 const {rows}=await db.query(`SELECT a.client_port FROM pg_locks l JOIN pg_stat_activity a USING(pid)
   WHERE a.datname=current_database() AND l.locktype='advisory' AND l.objid=62430411 AND NOT l.granted`);
 assert.equal(rows.length,1);
 const connections=execFileSync("/usr/sbin/lsof",["-nP","-a","-p",String(owner.pid),"-iTCP:56578","-Fn"],{encoding:"utf8"});
 assert.ok(connections.split("\n").includes("n127.0.0.1:"+rows[0].client_port+"->127.0.0.1:56578"),"waiting connection owned by model caller");
 return {role,pid:owner.pid,clientPort:rows[0].client_port,roles:roles.map(({role,pid})=>({role,pid}))};
}
const protectedGet=async(run,suffix="")=>{const r=await fetch(base+"/api/tasks/"+run.id+suffix,{headers:{"X-OneEarth-Operation-Key":run.key}});assert.equal(r.status,200);return r.json();};
async function submit(query){const id=randomUUID(),conv=randomUUID(),turn=randomUUID(),key=randomBytes(32).toString("hex");
 const scope=await fetch(control+"/control/scope?which=A").then(r=>r.json());
 const actionId=randomUUID(),path=base+"/api/workspaces/"+conv+"/actions";
 const body=JSON.stringify({kind:"adopt-research-range",actionId,expectedRevision:0,range:scope.range});
 const request=readWorkspaceResearchAction(JSON.parse(body));assert.ok(request?.range);
 const original=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body});
 const missing=(await original.json()).error==="研究范围操作缺少原访问身份。";
 report.original={status:original.status,category:missing?"missing-range-access":"other"};
 assert.equal(original.status,400);assert.ok(missing);
 const headers={[workspaceDiscoveryAccessHeader]:randomBytes(32).toString("hex")};
 const adopted=await fetch(path,{method:"POST",headers:{...headers,"Content-Type":"application/json"},body});
 const initial=readWorkspaceResearchOperationView(await adopted.json(),conv,actionId);
 assert.ok(initial);assert.ok(initial.status==="accepted"||initial.status==="applied");
 assert.equal(adopted.status,initial.status==="accepted"?202:200);
 report.range={http:adopted.status,initial:initial.status,actionId,operationId:initial.operationId,stepId:initial.stepId};
 const authority=await waitFor(async()=>{
  const response=await fetch(path+"/"+actionId,{headers,cache:"no-store"});
  assert.equal(response.status,200);
  const current=readWorkspaceResearchOperationView(await response.json(),conv,actionId);
  assert.ok(current);assert.equal(current.operationId,initial.operationId);assert.equal(current.stepId,initial.stepId);
  if(current.status==="accepted")return;
  assert.equal(current.status,"applied");assert.equal(current.state.revision,1);
  assert.deepEqual(current.state.range.scope,{...request.range.scope,conditionRevision:1});
  if(initial.status==="applied")assert.deepEqual(current.state,initial.state);
  report.range.final=current.status;report.range.revision=current.state.revision;
  return current.state;
 },"original research range applied");
 const input={protocolVersion:"1.0",runId:id,threadId:conv,state:{},messages:[{id:turn,role:"user",content:query}],context:[],tools:[],forwardedProps:{oneearth:{version:1,submission:{
  context:{filters:emptyFilters(),selection:null,caseId:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"development-review"}},workspaceResearch:{revision:1,actionId},
  config:{provider:"deepseek",executor:"codex",model:"deepseek-flash"}}}}};
 const r=await fetch(base+"/api/ag-ui",{method:"POST",headers:{"Content-Type":"application/json","X-OneEarth-Operation-Key":key},body:JSON.stringify(input),signal:AbortSignal.timeout(120000)});if(r.status!==200)throw Error("AG-UI "+r.status+": "+await r.text());void r.text().catch(()=>{});return {id,conv,turn,key,scope:authority.range.scope};
}
let browser,report={mode,expected:old?"rejected-43":"repaired",source:manifest.sourceDir,database:manifest.database};
try{
 if(mode.startsWith("partial")){
  await post("/control/admission-fault",{});const resumed=mode==="partial-resume",cycle=resumed?1:0;
  const run=await submit(resumed?"开发续接受理恢复":"开发部分受理恢复");report.runId=run.id;
  assert.ok(!old,"rejected-43 requires the archived legacy fixture");
  const blocked=await waitFor(async()=>{
   const lock=await fetch(control+"/control/admission-fault").then(r=>r.json());
   if(!lock.blocked)return;
   const f=await currentFacts(run);
   return f.operations.length===cycle+1&&f.operations.every(x=>x.status==="complete")?f:undefined;
  },"committed first operation and persisted two-call decision before second insert");
  assert.equal(blocked.phases.length,cycle+1);assert.equal(blocked.terminal.length,0);
  const first=blocked.operations.find(x=>x.body.input.executorCycle===cycle);
  assert.ok(first&&first.result);const originalBody=first.body,firstResult=first.result,originalRequestCount=blocked.requests;
  assert.equal(originalRequestCount,cycle+1);
  report.before={sessionId:blocked.sid,terminalCount:0,phases:checkAdmissions(blocked,run,cycle,true),
   firstBody:fingerprint(originalBody),firstResult:fingerprint(firstResult)};
  const owner=await heldBy(run,cycle);report.waiting=owner;
  const restart=await post("/control/crash-restart",{kind:resumed?"workers":"index"});report.restart=restart;
  same(restart.oldPids,owner.roles.filter(o=>resumed?o.role!=="index":o.role==="index"),"replaced role set");
  assert.ok(restart.oldPids.some(o=>o.pid===owner.pid&&o.role===owner.role));
  const after=(await fetch(control+"/control/state").then(r=>r.json())).roles;
  for(const {role,pid} of restart.oldPids){
   assert.equal(after.find(x=>x.pid===pid)?.exit?.signal,"SIGKILL");
   const replacement=restart.newPids.find(x=>x.role===role);assert.ok(replacement&&replacement.pid!==pid);
   assert.ok(after.some(x=>x.pid===replacement.pid&&x.ready&&!x.exit));
  }
  {
   const f=await waitFor(async()=>{const x=await currentFacts(run);return x.terminal.length?x:undefined;},"reconciled original run terminal");
   assert.equal(f.sid,blocked.sid);same(f.binding,blocked.binding,"session binding retained");
   report.after=checkAdmissions(f,run,cycle,false);
   for(const before of blocked.phases){
    const current=f.phases[before.phase];
    same(current.input,before.input,"complete phase input unchanged");
    same(current.decision,before.decision,"complete decision unchanged");
   }
   for(const row of blocked.admissions)same(f.admissions.find(x=>x.identity===row.identity),row,"existing admission unchanged");
   assert.equal(f.terminal.length,1);assert.equal(f.terminal[0].type,"RUN_FINISHED");assert.equal(f.operations.length,resumed?3:2);assert.ok(f.operations.every(x=>x.status==="complete"));
   assert.equal(f.requests,resumed?3:2);assert.equal(new Set(f.operations.map(x=>x.body.input.executorCallId)).size,f.operations.length);
   const owners=(await db.query("SELECT execution_task_id,owner_id FROM runtime_model_budget_owners WHERE execution_task_id=ANY($1::uuid[])",[[run.id,...f.operations.map(x=>x.body.operationId)]])).rows;
   assert.equal(owners.length,f.operations.length+1);assert.ok(owners.every(x=>x.owner_id===run.id));
   const recovered=f.operations.find(x=>x.body.operationId===first.body.operationId);same(recovered.body,originalBody,"original first body");same(recovered.result,firstResult,"original first result");report.retained={firstBody:fingerprint(recovered.body),firstResult:fingerprint(recovered.result)};
   for(const op of f.operations){assert.equal(op.body.runId,run.id);assert.equal(op.body.turnId,run.turn);assert.equal(op.body.conversationId,run.conv);assert.equal(op.body.input.accessHash,createHash("sha256").update(run.key).digest("hex"));assert.equal(op.body.input.researchRevision,1);assert.deepEqual(op.body.input.scope,run.scope);}
   const state=await fetch(control+"/control/state").then(r=>r.json()),submissions=state.submissions.filter(x=>x.runId===run.id);assert.equal(submissions.length,f.operations.length);
   assert.equal(new Set(submissions.map(x=>x.operationId)).size,f.operations.length);assert.equal(state.modelCalls.filter(x=>x.runId===run.id).length,resumed?3:2);
   const record=await protectedGet(run,"/record"),inv=await protectedGet(run,"/operations");assert.equal(record.result.workspaceDiscoveries.length,f.operations.length);assert.equal(inv.operations.length,f.operations.length);
   const wrong=await fetch(base+"/api/tasks/"+run.id+"/operations",{headers:{"X-OneEarth-Operation-Key":"0".repeat(64)}});assert.equal(wrong.status,404);
   same(inv.operations.map(x=>x.operationId).sort(),f.operations.map(x=>x.body.operationId).sort(),"inventory identities");
   report.verified={budgetOwners:owners,terminal:f.terminal[0].type,requests:f.requests,originalRequestCount,modelCount:state.modelCalls.filter(x=>x.runId===run.id).length,discoveryCount:submissions.length,archiveCount:record.result.workspaceDiscoveries.length,inventoryCount:inv.operations.length,wrongStatus:wrong.status};
  }
 }else{
  assert.equal(mode,"independent");await post("/control/gates",{discovery:{enabled:true,query:"开发独立后续资料"}});
  browser=await chromium.launch({headless:true,executablePath:"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"});const context=await browser.newContext({viewport:{width:1512,height:1000}});
  await context.route("**/*",route=>{const u=new URL(route.request().url());return u.origin===base||["blob:","data:"].includes(u.protocol)?route.continue():route.abort();});
  const page=await context.newPage();let run;let posts=0;page.on("request",req=>{if(req.method()==="POST"&&new URL(req.url()).pathname==="/api/ag-ui"){posts++;const i=req.postDataJSON();run={id:i.runId,key:req.headers()["x-oneearth-operation-key"]};}});
  const form=await openQuestion(page,base);
  await form.input.fill("开发仅独立后台资料查找");await form.send.click();await waitFor(()=>run,"actual browser submission");report.runId=run.id;
  const f=await waitFor(async()=>{const x=await facts(run.id);return x.terminal.length?x:undefined;},"original independent acknowledgement");assert.equal(f.terminal.length,1);
  if(old){assert.equal(f.terminal[0].code,"EXECUTOR_INDEPENDENT_ANSWER_REQUIRED");report.reproduced={terminal:f.terminal,requests:f.requests};}
  else{assert.equal(f.terminal[0].type,"RUN_FINISHED");assert.equal(f.requests,1);const before=await protectedGet(run,"/record");assert.match(before.result.message,/已受理|后台/u);assert.equal(before.result.workspaceDiscoveries?.length??0,0);
   await page.locator("#message-"+run.id+"[data-runtime-phase=complete]").waitFor({timeout:30000});const text=await page.locator("#message-"+run.id).textContent();
   await waitFor(async()=>{const s=await fetch(control+"/control/state").then(r=>r.json());return s.gates.discovery.heldRemoteIds.length>0;},"actual service gate still holding unfinished independent job");
   assert.ok((await facts(run.id)).operations.some(x=>x.status==="running"));
   await page.getByRole("button",{name:"查看本会话资料记录",exact:true}).click();
   const details=page.locator('details[data-run-id="'+run.id+'"]');await details.waitFor({timeout:30000});await details.locator("summary").click();
   await details.getByText("正在查找",{exact:true}).waitFor();await page.screenshot({path:output+"/acknowledged-while-working.png"});
   await post("/control/release",{kind:"discovery"});const late=await waitFor(async()=>{const x=await facts(run.id);return x.operations[0]?.status==="complete"?x:undefined;},"independent job finishes after Chat delivery");
   assert.deepEqual(await protectedGet(run,"/record"),before);assert.equal(await page.locator("#message-"+run.id).textContent(),text);assert.equal(late.terminal.length,1);assert.equal(late.requests,1);assert.equal(posts,1);
   const state=await fetch(control+"/control/state").then(r=>r.json());assert.equal(state.submissions.filter(x=>x.runId===run.id).length,1);assert.equal(state.modelCalls.filter(x=>x.runId===run.id).length,1);
   assert.equal(late.operations[0].result.result.complete,false,"The fixture source channel is still incomplete even though the job finished");
   await details.getByRole("button",{name:"刷新资料状态",exact:true}).click();await details.getByText("查找部分完成",{exact:true}).waitFor();assert.notEqual(await details.getAttribute("open"),null);
   await page.screenshot({path:output+"/late-no-second-terminal.png"});report.verified={terminal:late.terminal,requests:late.requests,recordHash:digest(before),operations:late.operations.map(x=>({id:x.body.operationId,status:x.status})),posts};
  }
 }
 report.passed=true;console.log(JSON.stringify({passed:true,mode,output}));
}catch(error){report.error=error.stack;throw error;}
finally{if(browser)await browser.close();await db.end();await writeFile(output+"/result.json",JSON.stringify(report,null,2)+"\n");}
