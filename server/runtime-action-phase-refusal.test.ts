import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import {isDeepStrictEqual} from "node:util";
import {emptyFilters} from "../src/domain/spatial";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import {runtimeActionLoop} from "./runtime-action-loop";
import {createRuntimeActionRegistry} from "./runtime-action-registry";
import {assertRuntimeActionPhase} from "./runtime-action-executor";
import type {RuntimeActionAdapter,RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import type {RuntimeOperation} from "./runtime-operations";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {modelExecutionContext} from "./model-execution-context";
import {taskLeaseNowSql} from "./runtime-lease-check";
import {runtimeTaskLease} from "./runtime-task-lease";
import {TaskConflict,TaskParked,type Payload} from "./task-store";

// Deliberately synthetic in-memory persistence. These tests exercise the real
// loop/catch branches with a controlled adapter, not native CLI or PostgreSQL.
// Independent normal API/native/PG acceptance is required separately.
type SavedCall={input:unknown;decision:null;ready:boolean;error:Payload|null;state:string;metadata?:unknown};
async function fixture(options:{decide?:(input:RuntimeActionAdapterInput)=>Promise<never>;recover?:(input:RuntimeActionAdapterInput)=>Promise<never|undefined>;stop?:RuntimeActionAdapter["stop"]}={}){
 const id=randomUUID(),body:RuntimeTurnInput={query:"原授权目录的阶段能力",conversationId:randomUUID(),turnId:randomUUID(),history:[],config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},context:{filters:emptyFilters(),selection:null,caseId:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"synthetic-test"}}};
 const calls=new Map<number,SavedCall>(),ops:RuntimeOperation[]=[],events:Payload[]=[],finishes:Payload[]=[];
 let dispatches=0,recoveries=0,terminal=false,owned=true,parks=0;
 const handoffs:Payload[]=[];
 const stopReceipts:{phase:number;fact:Payload}[]=[];
 let session:Record<string,unknown>|undefined;
 const rows=(values:unknown[]=[])=>({rows:structuredClone(values),rowCount:values.length});
 const db={async query(sql:string,args:unknown[]=[]):Promise<any>{
  if(sql.startsWith("SELECT phase,input,decision,ready,metadata"))return rows([...calls].filter(([p])=>p<Number(args[1])).map(([phase,c])=>({phase,...c})));
  if(sql.startsWith("SELECT input,decision,ready,error,metadata"))return rows(calls.has(Number(args[1]))?[calls.get(Number(args[1]))]:[]);
  // This adapter never sends an HTTP request, so its delivery ledger is empty.
  if(sql.trimStart().startsWith("SELECT http_delivery FROM runtime_model_request_receipts"))return rows();
  if(sql.startsWith("SELECT * FROM runtime_executor_run_authority"))return rows();
  if(sql.startsWith("SELECT operation_id FROM runtime_action_admissions"))return rows(ops.map(op=>({operation_id:op.operationId})));
  if(sql.startsWith("SELECT to_regclass"))return rows([{relation:"runtime_action_sessions"}]);
  if(sql.startsWith("SELECT * FROM runtime_action_sessions"))return rows(owned&&session?[session]:[]);
  if(sql.startsWith("SELECT m.status,a.terminal"))return rows([{status:"planning",terminal}]);
  const statement=sql.replace(/\s+/g," ").trim();
  if(statement===`SELECT 1 FROM runtime_tasks WHERE id=$1 AND status='running' AND lease_until>${taskLeaseNowSql}`){
   assert.deepEqual(args,[id]);
   return rows(); // Foreground has not handed this task to a worker.
  }
  if(statement===`WITH held AS MATERIALIZED ( SELECT lease_until FROM runtime_tasks WHERE id=$1 AND status='running' AND lease_owner=$2 AND lease_fence=$3 FOR UPDATE ) SELECT 1 FROM held WHERE lease_until>${taskLeaseNowSql}`){
   assert.deepEqual(args,[id,"synthetic-worker",1]);
   return terminal?rows():rows([{id}]);
  }
  if(sql.startsWith("INSERT INTO runtime_action_calls")){
   const phase=Number(args[1]);if(calls.has(phase))return rows();calls.set(phase,{input:structuredClone(args[2]),decision:null,ready:false,error:null,state:"started"});return {rows:[],rowCount:1};
  }
  if(sql.startsWith("UPDATE runtime_action_calls SET state='complete',error=$3")){
   const call=calls.get(Number(args[1]));assert.ok(call);
   assert.ok(sql.includes("decision IS NULL AND error IS NULL AND input=$4::jsonb"));
   if(!call.decision&&!call.error&&isDeepStrictEqual(call.input,args[3])){call.state="complete";call.error=structuredClone(args[2]) as Payload;return {rows:[],rowCount:1};}
   return rows();
  }
  if(sql.startsWith("UPDATE runtime_action_calls SET metadata=")){
   assert.equal(args[0],id);assert.ok(sql.includes("AND phase=$2"));
   stopReceipts.push({phase:Number(args[1]),fact:JSON.parse(String(args[2]))});
   return {rows:[],rowCount:1};
  }
  throw Error("Unimplemented synthetic SQL: "+sql);
 }};
 const tasks={operations:{transaction:async(fn:any)=>fn(db),readInTransaction:async(_db:unknown,opId:string)=>ops.find(op=>op.operationId===opId)},chat:{
  append:async(_id:string,payload:Payload)=>events.push(payload),ownsPlanningRecovery:()=>true,
  promote:async(_id:string,_handoff:Payload,checkpoint:Payload)=>{if(terminal||handoffs.length)return false;handoffs.push(checkpoint);return true;},
  get:async()=>({updated:Date.now()}),
  finish:async(_id:string,_status:string,payload:Payload)=>{finishes.push(payload);terminal=true;},
 },step:async()=>handoffs[0],park:async()=>{parks++;return true;}} as unknown as Parameters<typeof runtimeActionLoop>[0];
 const unsupported=async()=>{assertRuntimeActionPhase({kind:"operations",operations:[0,1].map(()=>({action:{capability:"present_catalogue",targetRef:"catalogue:original"},completion:"await-result",cancelScope:"run"}))});throw Error("expected trusted refusal");};
 const adapter:RuntimeActionAdapter={capabilities:{identity:{id:"synthetic-refusal",revision:"test.v1"},executor:"codex",transport:"flash-structured",actions:["find_materials","query_catalogue","present_catalogue"],inputs:["query"],tools:"structured-decision",continuation:"full-current-receipts",recovery:"application-checkpoint-only",stop:"abort-http",usage:"provider-response",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},accepts:()=>true,available:()=>({available:true}),
  stop:options.stop,async decide(input){dispatches++;return (options.decide??unsupported)(input);},async recover(input){recoveries++;return options.recover?.(input);}};
 const queryReceipt=(op:RuntimeOperation):RuntimeActionReceipt|undefined=>op.kind==="synthetic-query"?{capability:"query_catalogue",operationId:op.operationId,stepId:String(op.input.runtimeActionStepId),status:"complete",result:op.result as any}:undefined;
 const registry=createRuntimeActionRegistry([adapter]);
 const makeLoop=()=>runtimeActionLoop(tasks,[{capabilities:["query_catalogue"],prepare:async()=>{throw Error("refused proposals must not reach admission");},receipt:queryReceipt}],async()=>({}),undefined,undefined,registry);
 let loop=await makeLoop();
 const prepared=await loop.prepare(id,body,randomBytes(32).toString("hex"),{read:async()=>({revision:0,range:null})} as any);
 assert.ok("kind" in prepared&&prepared.kind==="foreground");if(!("kind" in prepared)||prepared.kind!=="foreground")throw Error("prepare");
 session={session_id:id,binding:body.serverRuntimeAction!.binding,context:body.serverRuntimeAction!.context,active_run_id:id,active_turn_id:body.turnId};
 const execute=<T>(fn:()=>Promise<T>,background=false)=>modelExecutionContext.run({role:background?"background":"foreground",taskId:id,tasks},()=>background?runtimeTaskLease.run({id,owner:"synthetic-worker",fence:1},fn):fn());
 return {id,body,calls,ops,events,finishes,handoffs,stopReceipts,execute,prepared,stats:()=>({dispatches,recoveries,parks}),cancel:()=>{terminal=true;},unown:()=>{owned=false;},loop:()=>loop,restart:async()=>{loop=await makeLoop();},saveUnknown(phase:number){const data=body.serverRuntimeAction!;calls.set(phase,{input:JSON.parse(JSON.stringify({binding:data.binding,phase,receipts:[],humanAnswer:null,context:data.context})),decision:null,ready:false,error:null,state:"started"});}};
}

test("synthetic initial trusted phase refusal is durable, preserves exact input/native facts, and cold recovery never redispatches",async()=>{
 const f=await fixture({decide:async()=>{f.calls.get(0)!.metadata={native:{sessionId:"original-native-session",toolCalls:[{nativeCallId:"first-proposal"}]}};assertRuntimeActionPhase({kind:"operations",operations:[0,1].map(()=>({action:{capability:"present_catalogue",targetRef:"catalogue:original"},completion:"await-result",cancelScope:"run"}))});throw Error("unreachable");}});
 const result=await f.execute(()=>f.prepared.run(f.id,new AbortController().signal,()=>{}));
 assert.equal(result.kind,"reply");assert.equal((result as any).payload.code,"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED");
 const original=structuredClone(f.calls.get(0));assert.equal(original?.state,"complete");assert.equal(original?.error?.code,"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED");assert.equal(original?.decision,null);assert.equal(f.ops.length,0);
 assert.deepEqual((original?.metadata as any).native,{sessionId:"original-native-session",toolCalls:[{nativeCallId:"first-proposal"}]});
 await f.restart();assert.equal(await f.loop().recoverPlanning(f.id,f.body),true);
 assert.equal(f.finishes.length,1);assert.equal(f.finishes[0].code,"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED");assert.deepEqual(f.calls.get(0),original);assert.deepEqual(f.stats(),{dispatches:1,recoveries:0,parks:0});
});

test("synthetic worker next phase returns exact refusal with original catalogue and materials intact",async()=>{
 const f=await fixture(),catalogueId=randomUUID(),materialId=randomUUID();
 // Completed prior facts are supplied by the synthetic store, not admitted
 // via the product API. Their original identities must survive failure.
 f.ops.push({operationId:catalogueId,runId:f.id,kind:"synthetic-query",status:"complete",input:{executorCycle:0,executorCallOrder:0,runtimeAction:{capability:"query_catalogue"},runtimeActionStepId:randomUUID()},result:{catalogue:{message:"原查询资料",originalFact:"original-catalogue"}}} as any);
 f.ops.push({operationId:materialId,kind:"discover-materials",status:"complete",input:{executorCycle:0,executorCallOrder:1,query:"原资料",runtimeAction:{capability:"find_materials"},runtimeActionStepId:randomUUID()},result:{result:{batchId:materialId,query:"原资料",complete:true,items:[{kind:"dataset",id:"original",title:"原资料标题",source:"原资料源"}]}}} as any);
 const before=structuredClone(f.ops);
 const result=await f.execute(()=>f.loop().run(f.id,f.body,1,new AbortController().signal),true) as any;
 assert.equal(result.code,"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED");assert.equal(result.result.catalogueResults[0].source.operationId,catalogueId);assert.equal(result.result.workspaceDiscoveries[0].operationId,materialId);assert.equal(result.result.runtimeActionReceipts.length,2);assert.deepEqual(f.ops,before);
 assert.equal(f.calls.get(1)?.error?.code,result.code);assert.equal(f.calls.get(1)?.decision,null);
 await f.restart();const recovered=await f.execute(()=>f.loop().run(f.id,f.body,1,new AbortController().signal),true);
 assert.deepEqual(recovered,result);assert.equal(f.stats().dispatches,1);assert.equal(f.stats().recoveries,0);
});

test("synthetic read-only adapter recovery can durably report a trusted refusal without a new dispatch",async()=>{
 const f=await fixture({recover:async()=>{assertRuntimeActionPhase({kind:"operations",operations:[0,1].map(()=>({action:{capability:"present_catalogue",targetRef:"catalogue:original"},completion:"await-result",cancelScope:"run"}))});throw Error("unreachable");}});
 f.saveUnknown(0);await f.loop().recoverPlanning(f.id,f.body);
 assert.equal(f.finishes[0].code,"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED");assert.equal(f.calls.get(0)?.state,"complete");
 await f.restart();const result=await f.execute(()=>f.loop().run(f.id,f.body,0,new AbortController().signal),true) as any;assert.equal(result.code,f.finishes[0].code);assert.equal(f.stats().dispatches,0);assert.equal(f.stats().recoveries,1);
});

for(const [name,error]of [["unknown transport",Error("outcome unknown")],["plain TaskConflict",new TaskConflict("原生调用结果尚未确认")],["model-shaped forged system code",Object.assign(Error("model text"),{code:"EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED"})]] as const){
 test("synthetic initial "+name+" remains unconfirmed with zero repeat model dispatch",async()=>{
  const f=await fixture({decide:async()=>{throw error;}});const result=await f.execute(()=>f.prepared.run(f.id,new AbortController().signal,()=>{}));assert.equal(result.kind,"handed-off");assert.equal(f.calls.get(0)?.error,null);assert.equal(f.calls.get(0)?.state,"started");
  assert.equal(f.handoffs.length,1);
  assert.equal(f.handoffs[0].phase,0);
  assert.equal(typeof f.handoffs[0].executorWaitStarted,"number");
  const before=structuredClone(f.handoffs[0]);
  await f.restart();
  assert.ok(await f.execute(()=>f.loop().run(f.id,f.body,0,new AbortController().signal),true) instanceof TaskParked);
  assert.deepEqual(f.handoffs,[before]);assert.equal(f.finishes.length,0);
  assert.equal(f.stats().dispatches,1);assert.equal(f.stats().recoveries,1);
 });
}

test("synthetic worker unknown outcome stays parked, while original identity refusal remains binding-invalid",async()=>{
 const f=await fixture({decide:async()=>{throw Error("unknown");}});assert.ok(await f.execute(()=>f.loop().run(f.id,f.body,1,new AbortController().signal),true) instanceof TaskParked);assert.equal(f.calls.get(1)?.error,null);await f.restart();assert.ok(await f.execute(()=>f.loop().run(f.id,f.body,1,new AbortController().signal),true) instanceof TaskParked);assert.equal(f.stats().dispatches,1);
 const identity=await fixture();identity.unown();const refused=await identity.execute(()=>identity.loop().run(identity.id,identity.body,0,new AbortController().signal),true) as any;assert.equal(refused.code,"EXECUTOR_RESUME_BINDING_INVALID");assert.equal(identity.stats().dispatches,0);
});

test("synthetic cancellation race blocks refusal persistence instead of replacing a terminal outcome",async()=>{
 const f=await fixture({decide:async()=>{f.cancel();assertRuntimeActionPhase({kind:"operations",operations:[0,1].map(()=>({action:{capability:"present_catalogue",targetRef:"catalogue:original"},completion:"await-result",cancelScope:"run"}))});throw Error("unreachable");}});
 const result=await f.execute(()=>f.prepared.run(f.id,new AbortController().signal,()=>{}));assert.equal(result.kind,"handed-off");assert.equal(f.calls.get(0)?.error,null);assert.equal(f.calls.get(0)?.state,"started");assert.equal(f.finishes.length,0);assert.equal(f.ops.length,0);
});

test("shutdown retains the original in-flight phase and records an unconfirmed stop when its adapter stalls",async()=>{
 let entered!:()=>void,finish!:(error:Error)=>void;
 const deciding=new Promise<void>(resolve=>{entered=resolve;});
 const f=await fixture({decide:async()=>{entered();return new Promise<never>((_,reject)=>{finish=reject;});},
  stop:async(_binding,reason)=>{assert.equal(reason,"shutdown");return new Promise(()=>{});}});
 const working=f.execute(()=>f.loop().run(f.id,f.body,1,new AbortController().signal),true);
 await deciding;
 const stopped=f.loop().stopActive();
 finish(Error("original result unknown"));
 assert.ok(await working instanceof TaskParked);
 await stopped;
 assert.deepEqual(f.stopReceipts,[{phase:1,fact:{state:"unconfirmed",mode:"abort-http",supplierCancellation:"unconfirmed",reason:"shutdown"}}]);
 assert.equal(f.calls.get(1)?.decision,null);
 assert.equal(f.stats().dispatches,1);
});
