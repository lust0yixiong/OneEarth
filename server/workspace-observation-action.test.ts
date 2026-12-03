import assert from "node:assert/strict";
import test,{type TestContext} from "node:test";
import {createHash,randomUUID} from "node:crypto";
import {mkdtemp,writeFile,rm,chmod} from "node:fs/promises";
import path from "node:path";
import {buildObservationTargets,observationActionDomain,runWorkspaceObservationOperation,workspaceObservationReference,assertObservationContextGranted,ObservationAuthorizationChanged} from "./workspace-observation-action";
import {runtimeActionDigest,runtimeActionRequestDigest,resolveRuntimeAction} from "./runtime-action-admission";
import {runtimeTaskLease} from "./runtime-task-lease";
import type {RuntimeOperation,RuntimeOperationStep,RuntimeOperationsStore} from "./runtime-operations";
import type {RuntimeActionContext} from "./runtime-action-domain";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {emptyFilters} from "../src/domain/spatial";
import {createRuntimeActionRegistry,flashRuntimeActionAdapters} from "./runtime-action-registry";
import {buildRuntimeActionPublicInput,publicRuntimeActionReceipt} from "./runtime-action-public-input";
import {executorAuthorizedSources,protectedObservationHistory} from "./executor-run-authority";
import {nativeTools} from "./native-executors/protocol";
import {evidenceContinuityRevision} from "./research-summary";

// A small original classic NetCDF file: four real time slots, one fill marker.
function classic(){
 const u32=(v:number)=>{const b=Buffer.alloc(4);b.writeUInt32BE(v);return b;};
 const pad=(b:Buffer)=>Buffer.concat([b,Buffer.alloc((4-b.length%4)%4)]);
 const name=(v:string)=>Buffer.concat([u32(Buffer.byteLength(v)),pad(Buffer.from(v))]);
 const attrs=(entries:Array<[string,string|number]>)=>entries.length?Buffer.concat([u32(12),u32(entries.length),...entries.flatMap(([key,value])=>{
  const raw=typeof value==="string"?Buffer.from(value):Buffer.alloc(8);if(typeof value==="number")raw.writeDoubleBE(value);
  return [name(key),u32(typeof value==="string"?2:6),u32(typeof value==="string"?raw.length:1),pad(raw)];
 })]):Buffer.alloc(8);
 const variables=[{name:"TIME",values:[0,24,48,72],attrs:[["units","hours since 2020-01-01T00:00:00Z"],["axis","T"]] as Array<[string,string|number]>},
  {name:"WSPD",values:[1,1e35,2,3],attrs:[["units","m/s"],["standard_name","wind_speed"],["_FillValue",1e35]] as Array<[string,string|number]>}];
 const header=(offsets:number[])=>Buffer.concat([Buffer.from([67,68,70,1]),u32(0),u32(10),u32(1),name("TIME"),u32(4),Buffer.alloc(8),u32(11),u32(2),
  ...variables.flatMap((v,i)=>[name(v.name),u32(1),u32(0),attrs(v.attrs),u32(6),u32(32),u32(offsets[i]??0)])]);
 const size=header([]).length;
 return Buffer.concat([header([size,size+32]),...variables.map(v=>{const bytes=Buffer.alloc(32);v.values.forEach((n,i)=>bytes.writeDoubleBE(n,i*8));return bytes;})]);
}
async function fixture(t:TestContext,nc=false,source=false){
 const dir=await mkdtemp("/tmp/oe-observation-action-"),registry=path.join(dir,"registry.json"),bytes=nc?classic():Buffer.from(JSON.stringify({schema:"oneearth.observations.v1",variables:{WSPD:{unit:"m/s",records:[{at:"2020-01-01",value:1},{at:"2020-01-03",value:2}]}}}));
 const sha256=createHash("sha256").update(bytes).digest("hex");await writeFile(path.join(dir,nc?"original.nc":"original.json"),bytes);
 const entry={id:"original-buoy",version:"A",title:"原受权观测",variables:["WSPD"],sha256,path:nc?"original.nc":"original.json",modelVisible:true,...(source?{source:{dataUrl:"https://catalog.example.org/source/original.nc",catalogUrl:"https://catalog.example.org/item/original",versionLabel:"original-edition",referenceUrls:["https://catalog.example.org/original-metadata"]}}:{})};
 const set=(changes:Record<string,unknown>={})=>writeFile(registry,JSON.stringify({artifacts:[{...entry,...changes}]}));await set();
 const old=new Map(["ONEEARTH_SKILL_REGISTRY","ONEEARTH_SKILL_SERVICE_TOKEN","ONEEARTH_SKILL_RECEIPT_GATE_DIR"].map(key=>[key,process.env[key]]));
 process.env.ONEEARTH_SKILL_REGISTRY=registry;process.env.ONEEARTH_SKILL_SERVICE_TOKEN="isolated-observation-authorization-token";delete process.env.ONEEARTH_SKILL_RECEIPT_GATE_DIR;
 t.after(async()=>{for(const [key,value] of old)if(value===undefined)delete process.env[key];else process.env[key]=value;await rm(dir,{recursive:true,force:true});});
 const body:RuntimeTurnInput={query:"核对原观测实际变量和非缺测时间",conversationId:randomUUID(),turnId:randomUUID(),config:{executor:"codex",model:"deepseek-flash",provider:"deepseek"},history:[],context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"fixture"},attachedScope:[{kind:"observation",artifactId:entry.id,version:entry.version,title:entry.title}]}};
 const targets=await buildObservationTargets(body),targetRef=Object.keys(targets)[0];
 const context:RuntimeActionContext={operationId:randomUUID(),stepId:randomUUID(),actionId:randomUUID(),conversationId:body.conversationId,originRunId:randomUUID(),turnId:body.turnId,body,accessHash:"a".repeat(64),confirmed:true,frozen:{researchRevision:0},observationTargets:targets};
 const action=resolveRuntimeAction({capability:"read_observation",targetRef},context);
 return {dir,registry,entry,set,body,context,action,targetRef};
}
async function storeFixture(f:Awaited<ReturnType<typeof fixture>>,options:{beforeRead?:()=>Promise<void>;beforeFinish?:()=>Promise<void>}={}){
 const prepared=await observationActionDomain().prepare({} as any,f.context,f.action),digest=runtimeActionDigest(f.action),requestDigest=runtimeActionRequestDigest(f.context,f.action);
 const op={type:"workspace-operation",kind:prepared.kind,operationId:f.context.operationId,runId:f.context.originRunId,turnId:f.context.turnId,conversationId:f.body.conversationId,status:"running",currentStepId:f.context.stepId,
  input:{...prepared.input,accessHash:f.context.accessHash,runtimeAction:f.action,runtimeActionDigest:digest},checkpoint:prepared.checkpoint} as RuntimeOperation;
 const step={...prepared.wait,operationId:op.operationId,ordinal:1,state:"waiting"} as RuntimeOperationStep;
 const facts:any[]=[];let finished=0,queries=0;
 const db={query:async(sql:string)=>{
  queries++;
  if(sql.includes("FROM runtime_tasks t JOIN runtime_operations"))return {rows:op.status==="running"?[{body:op,current_step_id:op.currentStepId}]:[],rowCount:op.status==="running"?1:0};
  if(sql.includes("FROM runtime_operation_steps"))return {rowCount:step.state==="waiting"?1:0,rows:[]};
  if(sql.includes("FROM runtime_action_admissions"))return {rows:[{digest,action:f.action,context:f.context,preparation:prepared,request_digest:requestDigest,confirmation:{kind:"explicit-user",actionDigest:digest,requestDigest}}]};
  throw Error("unexpected query "+sql);
 }};
 const store={transaction:async(work:any)=>work(db),readInTransaction:async()=>op,readStepInTransaction:async()=>{await options.beforeFinish?.();return step;},
  prepareDispatch:async()=>{step.requestId=randomUUID();await options.beforeRead?.();return {requestId:step.requestId};},
  receiptInTransaction:async(_db:any,receipt:any)=>{facts.push(receipt);const late=op.status!=="running";step.receipt={receiptId:receipt.receiptId,payload:receipt.payload,receivedAt:Date.now(),late};step.state=late?"cancelled":"received";return {status:late?"late":"accepted",step};},
  finishInTransaction:async(_db:any,_id:string,status:any,result:any)=>{finished++;op.status=status;op.result=result;op.currentStepId=undefined;return true;}} as unknown as RuntimeOperationsStore;
 const run=(signal=new AbortController().signal)=>runtimeTaskLease.run({id:op.operationId,owner:"worker",fence:1},()=>runWorkspaceObservationOperation(store,op,signal));
 return {store,op,step,facts,run,finished:()=>finished,queries:()=>queries};
}

test("the current Flash adapter admits observation rounds, earlier revisions remain resolvable and native adds no tool",()=>{
 const registry=createRuntimeActionRegistry(flashRuntimeActionAdapters());
 for(const revision of ["flash-structured.v2","flash-structured.v3","flash-structured.v4","flash-structured.v5","flash-structured.v6","flash-structured.v7","flash-structured.v8","flash-structured.v9","flash-structured.v10","flash-structured.v11"]){const adapter=registry.resolve({adapter:{id:"flash-structured",revision}} as any)!;assert.ok(adapter);assert.equal(adapter.capabilities.actions.includes("read_observation"),["flash-structured.v4","flash-structured.v5","flash-structured.v6","flash-structured.v7","flash-structured.v8","flash-structured.v9","flash-structured.v10","flash-structured.v11"].includes(revision));}
 assert.equal(registry.profiles().filter(p=>p.id==="flash-structured").length,1);assert.equal(registry.profiles()[0].adapter.revision,evidenceContinuityRevision);
 assert.ok(registry.resolve({adapter:{id:"flash-structured",revision:evidenceContinuityRevision}} as any)?.capabilities.actions.includes("read_observation"));
 assert.equal(nativeTools({capabilities:["read_observation"]} as any,{observationTargets:{any:{}}} as any,false).some(tool=>tool.name==="read_observation"),false);
});
test("server binds original artifact, variable set and digest; changed model grant or expanded variables cannot reuse it",async t=>{
 const f=await fixture(t);const target=f.context.observationTargets![f.targetRef];assert.equal(target.sha256,f.entry.sha256);assert.deepEqual(target.allowedVariables,["WSPD"]);
 await assertObservationContextGranted(f.context);await f.set({modelVisible:false});await assert.rejects(assertObservationContextGranted(f.context),ObservationAuthorizationChanged);
 await assert.rejects(observationActionDomain().prepare({} as any,f.context,f.action),/授权/);
 await f.set({variables:["WSPD","WDIR"]});await assert.rejects(assertObservationContextGranted(f.context),ObservationAuthorizationChanged);
 await f.set({version:"B"});await assert.rejects(buildObservationTargets(f.body),/权限无法核对/);
});
for(const nc of [false,true])test("leased authorized original "+(nc?"NetCDF":"JSON")+" C reader saves an exact step receipt and never finishes product Chat",async t=>{
 const f=await fixture(t,nc),s=await storeFixture(f);await s.run();assert.equal(s.op.status,"complete");assert.equal(s.finished(),1);assert.equal(s.facts.length,1);
 const receipt=observationActionDomain().receipt(s.op)!;assert.equal(receipt.capability,"read_observation");if(receipt.capability!=="read_observation")return;
 assert.equal(receipt.result?.evidence?.sha256,f.entry.sha256);assert.equal(receipt.result?.evidence?.count,nc?3:2);
 if(nc){assert.equal(receipt.result?.evidence?.netcdf?.firstUtc,"2020-01-01T00:00:00.000Z");assert.equal(receipt.result?.evidence?.netcdf?.lastUtc,"2020-01-04T00:00:00.000Z");assert.equal(receipt.result?.evidence?.netcdf?.excluded.missingValue,1);}
 assert.equal(workspaceObservationReference(s.op)?.evidenceLevel,"observation-file");
 const safe=publicRuntimeActionReceipt(receipt);assert.ok(!JSON.stringify(safe).includes(f.entry.sha256));assert.ok(JSON.stringify(safe).includes('"count":'+(nc?3:2)));
 const binding={originRunId:f.context.originRunId,originTurnId:f.body.turnId,sessionId:f.context.originRunId,conversationId:f.body.conversationId,adapter:{id:"flash-structured",revision:"flash-structured.v4"},config:f.body.config,capabilities:["read_observation"]};
 const value=buildRuntimeActionPublicInput({binding,context:{...f.context,citationReferences:[{number:1,reference:workspaceObservationReference(s.op)!}]},phase:1,receipts:[receipt],prior:[]} as any);
 assert.ok(!JSON.stringify(value).includes(f.entry.sha256));assert.ok(!JSON.stringify(value).includes(f.dir));
});
test("revocation after admission prevents the real reader from opening the file",async t=>{
 const f=await fixture(t),s=await storeFixture(f,{beforeRead:async()=>{await f.set({modelVisible:false});await rm(path.join(f.dir,"original.json"));}});
 await s.run();assert.equal(s.op.status,"failed");assert.equal(s.op.result?.reason,"authorization_changed");assert.equal(s.facts[0].payload.status,"failed");
});
test("a read acquired before later revocation stays in its original step but is not returned as model evidence",async t=>{
 const f=await fixture(t);let once=false;const s=await storeFixture(f,{beforeFinish:async()=>{if(!once){once=true;await f.set({modelVisible:false});}}});
 await s.run();assert.equal(s.op.status,"failed");assert.equal(s.facts[0].payload.status,"read");assert.equal(s.facts[0].payload.evidence.sha256,f.entry.sha256);const published=observationActionDomain().receipt(s.op);assert.equal(published?.capability==="read_observation"?published.result?.evidence:undefined,undefined);
});
test("cancelled operation keeps the late original read receipt without reopening or completing it",async t=>{
 const f=await fixture(t);let s:Awaited<ReturnType<typeof storeFixture>>,once=false;
 s=await storeFixture(f,{beforeFinish:async()=>{if(!once){once=true;s.op.status="cancelled";s.op.currentStepId=undefined;s.step.state="cancelled";}}});
 await s.run();assert.equal(s.op.status,"cancelled");assert.equal(s.finished(),0);assert.equal(s.facts[0].payload.status,"read");assert.equal(s.step.receipt?.late,true);
});
test("ordinary previousTaskId never exports protected observation answer text, while public parent history is kept",async()=>{
 const id=randomUUID(),conversationId=randomUUID(),protectedResult={message:"PRIVATE_VALUE_COUNT_927",answerNotes:{references:[{kind:"asset",id:"observation:any",evidenceLevel:"observation-file"}]}};
 assert.equal(protectedObservationHistory({},protectedResult),true);
 assert.equal(protectedObservationHistory({serverExecutorInput:{selectedContext:{observationHistory:[{evidence:{}}]}}},{}),true);
 const tasks={get:async()=>({status:"complete",body:JSON.stringify({conversationId,query:"原观测问题"})}),workspaceDiscoveryArchive:async()=>undefined,terminal:async()=>({result:protectedResult})};
 const sources=await executorAuthorizedSources({} as any,tasks as any,conversationId,id);assert.deepEqual(sources.history,[]);assert.ok(!JSON.stringify(sources).includes("PRIVATE_VALUE"));
 const publicTasks={...tasks,terminal:async()=>({result:{message:"公开目录说明"}})};
 assert.equal((await executorAuthorizedSources({} as any,publicTasks as any,conversationId,id)).history.length,2);
});

for(const kind of ["answer","clarify"] as const)test("cold planning and worker continuation refuse revoked persisted "+kind+" without another model call or publishing protected text",async t=>{
 const f=await fixture(t),{runtimeActionLoop}=await import("./runtime-action-loop"),{modelExecutionContext}=await import("./model-execution-context");
 const id=f.context.originRunId!,binding={version:2 as const,originRunId:id,originTurnId:f.body.turnId,sessionId:id,conversationId:f.body.conversationId,budgetOwnerId:id,adapter:{kind:"codex" as const,id:"flash-structured",revision:"flash-structured.v4"},config:f.body.config,capabilities:["read_observation" as const]};
 const context={...f.context,executorBinding:binding},body={...f.body,serverRuntimeAction:{binding,context,phase:0}};
 const decision={kind,message:"RESTRICTED_STORED_927",...(kind==="clarify"?{prompt:{kind:"chat",question:"RESTRICTED_STORED_927"}}:{})};
 const call={input:JSON.parse(JSON.stringify({binding,phase:0,receipts:[],humanAnswer:null,context})),decision,ready:true},before=structuredClone(call),finishes:any[]=[];
 const session={session_id:id,binding,context,active_run_id:id,active_turn_id:body.turnId};
 const db={query:async(sql:string)=>{
  if(sql.startsWith("SELECT input,decision"))return {rows:[call]};
  if(sql.includes("to_regclass"))return {rows:[{relation:"runtime_action_sessions"}]};
  if(sql.startsWith("SELECT * FROM runtime_action_sessions"))return {rows:[session]};
  if(sql.startsWith("SELECT operation_id")||sql.startsWith("SELECT phase,input")||sql.includes("FROM runtime_executor_run_authority"))return {rows:[]};
  throw Error("unexpected planning SQL "+sql);
 }};
 const tasks={operations:{transaction:async(work:any)=>work(db)},chat:{ownsPlanningRecovery:()=>true,finish:async(_id:string,status:string,payload:any)=>finishes.push({status,payload})}} as any;
 const loop=await runtimeActionLoop(tasks,[],async()=>({}));await f.set({modelVisible:false});
 await loop.recoverPlanning(id,body);
 assert.equal(finishes[0].status,"failed");assert.equal(finishes[0].payload.code,"EXECUTOR_OBSERVATION_AUTHORIZATION_CHANGED");assert.ok(!JSON.stringify(finishes).includes("RESTRICTED_STORED_927"));assert.deepEqual(call,before);
 const worker=await modelExecutionContext.run({role:"background",taskId:id,tasks},()=>loop.run(id,body,0,new AbortController().signal));
 assert.equal((worker as any).code,"EXECUTOR_OBSERVATION_AUTHORIZATION_CHANGED");assert.ok(!JSON.stringify(worker).includes("RESTRICTED_STORED_927"));assert.deepEqual(call,before);
});

test("same authenticated original run reuses only structured original evidence, with zero second file reads and no prose fallback",async t=>{
 const f=await fixture(t);
 const {bindObservationHistory}=await import("./workspace-observation-action"),{executorAccessHash}=await import("./executor-run-authority");
 const key="b".repeat(64),runId=f.context.originRunId!,binding={originRunId:runId,originTurnId:f.body.turnId,sessionId:runId,conversationId:f.body.conversationId};
 f.context.accessHash=executorAccessHash(key);
 const s=await storeFixture(f);await s.run();
 s.op.input.executorSessionId=runId;
 const original={...f.body,serverRuntimeAction:{binding,context:f.context}};
 const tasks={get:async()=>({status:"complete",body:JSON.stringify(original)}),terminal:async()=>({result:{message:"DO_NOT_USE_PROSE_VALUES_9000"}})} as any;
 const prepared=await observationActionDomain().prepare({} as any,f.context,f.action),digest=runtimeActionDigest(f.action);
 const row={action:f.action,digest,context:{...f.context,executorBinding:binding},preparation:prepared};
 const db={query:async(sql:string)=>{
  if(sql.includes("FROM runtime_executor_run_authority"))return {rows:[{conversation_id:f.body.conversationId,turn_id:f.body.turnId,access_hash:executorAccessHash(key)}]};
  if(sql.startsWith("SELECT binding,context"))return {rows:[{binding,context:f.context}]};
  if(sql.startsWith("SELECT operation_id"))return {rows:[{operation_id:s.op.operationId}]};
  if(sql.startsWith("SELECT action,context"))return {rows:[row]};
  throw Error(sql);
 }};
 const operations={transaction:async(work:any)=>work(db),readInTransaction:async()=>s.op,readStep:async()=>s.step} as any;
 await rm(path.join(f.dir,"original.json"));
 const followup={...f.body,query:"接着解释原记录"};
 const history=await bindObservationHistory(operations,tasks,followup,{runId,accessKey:key});
 assert.equal(history.length,1);assert.equal(history[0].evidence.count,2);assert.equal(history[0].operationId,s.op.operationId);assert.ok(!JSON.stringify(history).includes("DO_NOT_USE_PROSE"));
 const nextRun=randomUUID(),nextTurn=randomUUID(),nextKey="f".repeat(64),nextBinding={...binding,originRunId:nextRun,originTurnId:nextTurn,sessionId:nextRun};
 const nextBody={...followup,turnId:nextTurn},nextContext={...f.context,originRunId:nextRun,turnId:nextTurn,body:nextBody,accessHash:executorAccessHash(nextKey),observationTargets:undefined,observationHistory:history};
 const nextOriginal={...nextBody,serverRuntimeAction:{binding:nextBinding,context:nextContext}};
 const nextDb={query:async(sql:string,args:unknown[])=>{
  if(sql.includes("FROM runtime_executor_run_authority"))return {rows:[{conversation_id:f.body.conversationId,turn_id:args[0]===nextRun?nextTurn:f.body.turnId,access_hash:executorAccessHash(args[0]===nextRun?nextKey:key)}]};
  if(sql.startsWith("SELECT binding,context"))return {rows:[{binding:nextBinding,context:JSON.parse(JSON.stringify(nextContext))}]};
  if(sql.startsWith("SELECT operation_id"))return {rows:[]};
  if(sql.startsWith("SELECT action,context"))return {rows:[row]};
  throw Error(sql);
 }};
 const nextOperations={...operations,transaction:async(work:any)=>work(nextDb),read:async()=>s.op};
 const nextTasks={...tasks,get:async()=>({status:"complete",body:JSON.stringify(nextOriginal)})};
 const twice=await bindObservationHistory(nextOperations,nextTasks,nextBody,{runId:nextRun,accessKey:nextKey});
 assert.deepEqual(twice,history,"a second ordinary follow-up keeps the original operation, step, evidence and source grant");
 await assert.rejects(bindObservationHistory(operations,tasks,{...followup,conversationId:randomUUID()},{runId,accessKey:key}),/访问权限无法核对/);
 await assert.rejects(bindObservationHistory(operations,tasks,followup,{runId,accessKey:"c".repeat(64)}),/访问权限无法核对/);
 await f.set({modelVisible:false});await assert.rejects(bindObservationHistory(operations,tasks,followup,{runId,accessKey:key}),ObservationAuthorizationChanged);
});

test("same file SHA with a changed source binding is refused; only original source provenance can become a receipt reference",async t=>{
 const f=await fixture(t,true,true),s=await storeFixture(f);await s.run();
 assert.equal(s.op.status,"complete");assert.equal((s.op.result?.evidence as any).artifactSource.dataUrl,f.entry.source!.dataUrl);
 const original=structuredClone(s.op.result);
 (s.op.result!.evidence as any).artifactSource.dataUrl="https://catalog.example.org/source/other.nc";
 assert.equal(workspaceObservationReference(s.op),undefined);
 const refused=observationActionDomain().receipt(s.op);assert.equal(refused?.capability==="read_observation"?refused.result?.evidence:undefined,undefined);
 s.op.result=original;
 await f.set({source:{...f.entry.source,dataUrl:"https://catalog.example.org/source/other.nc"}});
 await assert.rejects(assertObservationContextGranted(f.context),ObservationAuthorizationChanged);
 assert.equal((s.op.result?.evidence as any).artifactSource.dataUrl,f.entry.source!.dataUrl,"the durable original fact is retained");
});

test("legacy structured observation evidence requires its original persisted permission snapshot and authenticated key",async t=>{
 const f=await fixture(t),s=await storeFixture(f);await s.run();
 const {bindObservationHistory}=await import("./workspace-observation-action"),{executorAccessHash}=await import("./executor-run-authority");
 const key="e".repeat(64),runId=randomUUID();
 const db={query:async()=>({rows:[{conversation_id:f.body.conversationId,turn_id:f.body.turnId,access_hash:executorAccessHash(key)}]})};
 const operations={transaction:async(work:any)=>work(db)} as any;
 const target=f.context.observationTargets![f.targetRef];
 const materials=[{artifactId:target.artifactId,version:target.version,title:target.title,variables:target.allowedVariables,sha256:target.sha256}];
 const tasks={get:async()=>({status:"complete",body:JSON.stringify(f.body)}),step:async()=>({materials}),terminal:async()=>({result:{message:"LEGACY_PROSE_IS_NOT_EVIDENCE_9",observationCheckResult:{status:"verified",evidence:s.op.result?.evidence}}})} as any;
 await rm(path.join(f.dir,"original.json"));
 const history=await bindObservationHistory(operations,tasks,f.body,{runId,accessKey:key});assert.equal(history.length,1);assert.equal(history[0].evidence.count,2);
 await assert.rejects(bindObservationHistory(operations,{...tasks,step:async()=>undefined},f.body,{runId,accessKey:key}),/缺少原授权快照/);
});
