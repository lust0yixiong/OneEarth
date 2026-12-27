import {modelExecutionContext} from "./model-execution-context";
import {grant,accessFixture} from "./fixtures/service-grants";
import {startSpatialFixture} from "./fixtures/spatial";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {buildNavigationTargets,navigationActionDomain} from "./workspace-navigation-operation";
import {resolveRuntimeAction,runtimeActionDigest,runtimeActionRequestDigest} from "./runtime-action-admission";
import {readRuntimeActionDecision,assertRuntimeActionPhase} from "./runtime-action-executor";
import {flashRuntimeActionAdapters} from "./runtime-action-registry";
import {resolveMapNavigation} from "./place-navigation";
import {runWorkspaceMapOperation,runtimeMapOperations} from "./runtime-map-operation";
import {runtimeTaskLease} from "./runtime-task-lease";
import type {RuntimeActionContext} from "./runtime-action-domain";
import type {RuntimeOperation,RuntimeOperationsStore,RuntimeOperationStep} from "./runtime-operations";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import {readWorkspaceActionEffect} from "../src/domain/workspace-action-effect";

function fixture(query="飞到120.2E, 30.3N"){
 const conversationId=randomUUID(),runId=randomUUID(),turnId=randomUUID();
 const body={query,turnId,conversationId,config:{executor:"codex" as const,provider:"deepseek" as const,model:"deepseek-flash"},history:[],
  context:{caseId:null,citation:null,selection:null,filters:emptyFilters(),gridSystem:"h3" as const,layer:"all" as const,camera:{center:[105,20] as [number,number],zoom:1,reason:"fixture"},
   workspaceView:{version:1 as const,surface:"earth" as const,map:{mode:"catalog" as const,camera:{center:[105,20] as [number,number],zoom:1},gridSystem:"h3" as const,layer:"all" as const,filters:{type:"",source:"",place:"",period:null,utcWindow:null,depth:null,maxDem:null},mesh:false}}}};
 const context:RuntimeActionContext={operationId:randomUUID(),stepId:randomUUID(),actionId:randomUUID(),originRunId:runId,turnId,conversationId,
  accessHash:"a".repeat(64),pageHash:"b".repeat(64),confirmed:true,body,frozen:{researchRevision:0},navigationTargets:buildNavigationTargets(body)};
 const targetRef=Object.keys(context.navigationTargets!)[0];
 const action=resolveRuntimeAction({capability:"navigate_map",targetRef,place:context.navigationTargets![targetRef].place},context);
 return {context,action};
}

test("original navigation grants one exact place; questions, negation and unsupported compounds grant no target",async()=>{
 const {context,action}=fixture();
 assert.equal(action.capability,"navigate_map");
 const prepared=await navigationActionDomain().prepare({} as any,context,action);
 assert.equal(prepared.kind,"workspace-map");assert.equal(prepared.wait.kind,"service");
 assert.equal(prepared.input.researchRevision,0);assert.equal(prepared.input.executorAction,true);
 assert.deepEqual((prepared.input.navigation as any).expectedView,context.body!.context.workspaceView);
 for(const query of ["杭州在哪？","不要飞到杭州","飞到杭州，然后分析森林"]){
  const body={...context.body!,query};assert.deepEqual(buildNavigationTargets(body),{});
 }
 const follow=buildNavigationTargets({...context.body!,query:"飞到杭州，再查这里"});
 assert.equal(Object.values(follow)[0]?.arrivalCatalogue?.present,false);
 assert.throws(()=>resolveRuntimeAction({capability:"navigate_map",targetRef:Object.keys(context.navigationTargets!)[0],place:"上海"},context),/未获授权/u);
 await assert.rejects(navigationActionDomain().prepare({} as any,{...context,pageHash:undefined},action),/原页面/u);
});

test("only the new Flash revision can parse and advertise navigation; old native sessions keep their capability set",()=>{
 const decision={kind:"operations",operations:[{action:{capability:"navigate_map",targetRef:"navigation:original",place:"杭州"}}]};
 assert.throws(()=>readRuntimeActionDecision(JSON.stringify(decision),true));
 const parsed=readRuntimeActionDecision(JSON.stringify(decision),true,true);assert.equal(parsed.kind,"operations");
 assert.throws(()=>assertRuntimeActionPhase({...decision,operations:[...decision.operations,...decision.operations]} as any),/一个原地图导航/u);
 const adapters=flashRuntimeActionAdapters();
 for(const revision of ["flash-structured.v2","flash-structured.v3"]){const a=adapters.find(a=>a.capabilities.identity.revision===revision)!;assert.ok(a);assert.ok(!a.capabilities.actions.includes("navigate_map"));assert.equal(a.accepts({executor:"codex",provider:"deepseek",model:"deepseek-flash"}),false);}
 assert.ok(adapters.find(a=>a.capabilities.identity.revision==="flash-structured.v4")!.capabilities.actions.includes("navigate_map"));
});

test("coordinates do not ask a model or geocoder; named navigation retains its real place-service provenance",async()=>{
 const coordinate=await resolveMapNavigation({adminBoundaryDir:"/unused",researchRegionService:{locate:async()=>assert.fail("coordinates must not lookup")}} as any,"120.2E, 30.3N",new AbortController().signal);
 assert.deepEqual(coordinate?.camera.center,[120.2,30.3]);assert.equal(coordinate?.source.kind,"user-coordinates");
 const region={label:"固定杭州",status:"located",geometry:{type:"Polygon",coordinates:[[[119,29],[121,29],[121,31],[119,31],[119,29]]]},precision:"boundary",source:"固定权威定位",sourceUrl:"https://example.invalid/place"};
 const named=await resolveMapNavigation({adminBoundaryDir:"/unused",researchRegionService:{locate:async()=>region}} as any,"杭州",new AbortController().signal);
 assert.equal(named?.source.name,region.source);assert.equal(named?.source.url,region.sourceUrl);assert.ok(named?.camera.center);
});

test("the leased worker saves a resolution, waits for its actual page receipt, then completes only the original navigation operation",async t=>{
  await startSpatialFixture(t);
  const base=process.env.ONEEARTH_SPATIAL_URL!;
  accessFixture("worker",grant("navigation",Number(new URL(base).port),"worker"));
  const dispatch=globalThis.fetch;
  t.mock.method(globalThis,"fetch",async (url:URL,init:RequestInit)=>{
   assert.equal(url.origin,base);
   process.env.ONEEARTH_ROLE="spatial";
   try{return await dispatch(url,init);}finally{process.env.ONEEARTH_ROLE="worker";}
  });
 const {context,action}=fixture(),domain=navigationActionDomain();
 const prepared=await domain.prepare({} as any,context,action),digest=runtimeActionDigest(action);
 const op={type:"workspace-operation",operationId:context.operationId,runId:context.originRunId,turnId:context.turnId,conversationId:context.conversationId,
  kind:prepared.kind,input:{...prepared.input,accessHash:context.accessHash,runtimeAction:action,runtimeActionDigest:digest,runtimeActionStepId:context.stepId},status:"running",currentStepId:context.stepId,checkpoint:prepared.checkpoint} as RuntimeOperation;
 const steps:RuntimeOperationStep[]=[{...prepared.wait,operationId:op.operationId,ordinal:1,state:"waiting"} as RuntimeOperationStep];
 const sql:string[]=[];
 const db={query:async(query:string,args:any[])=>{sql.push(query);
  if(query.includes("FROM runtime_tasks t JOIN runtime_operations"))return {rows:[{body:op,current_step_id:op.currentStepId??null}],rowCount:1};
  if(query.includes("SELECT 1 FROM runtime_operation_steps"))return {rows:[{}],rowCount:args[2].includes(steps.find(s=>s.stepId===args[1])?.state)?1:0};
  if(query.includes("FROM runtime_action_admissions"))return {rows:[{action,digest,context,preparation:prepared,request_digest:runtimeActionRequestDigest(context,action),confirmation:{kind:"explicit-user",actionDigest:digest,requestDigest:runtimeActionRequestDigest(context,action)}}]};
  return {rows:[],rowCount:0};
 }};
 let completed=0;
 const store={transaction:async(fn:any)=>fn(db),readStep:async(_op:string,id:string)=>steps.find(s=>s.stepId===id),steps:async()=>steps,
  prepareDispatch:async()=>({requestId:context.stepId,first:true}),receiptInTransaction:async(_db:any,r:any)=>{const step=steps.find(s=>s.stepId===r.stepId)!;step.state="received";step.receipt={payload:r.payload,receiptId:r.receiptId,receivedAt:Date.now(),late:false};op.currentStepId=undefined;return {status:"accepted",step};},
  waitInTransaction:async(_db:any,_id:string,wait:any,checkpoint:any)=>{const step={...wait,operationId:op.operationId,state:"waiting",ordinal:steps.length+1};steps.push(step);op.currentStepId=step.stepId;op.checkpoint=checkpoint;return step;},
  finishInTransaction:async(_db:any,_id:string,status:any,result:any)=>{op.status=status;op.result=result;completed++;return true;},listForRun:async()=>[op]} as unknown as RuntimeOperationsStore;
 const services={adminBoundaryDir:"/unused",researchRegionService:{locate:async()=>assert.fail("coordinate fixture")}} as any;
 const run=()=>runtimeTaskLease.run({id:op.operationId,owner:"worker",fence:1},()=>
   modelExecutionContext.run({role:"background",taskId:op.operationId,tasks:{spatialExecution:async()=>op.status==="running"?"1":undefined} as never},
     ()=>runWorkspaceMapOperation(services,store,op,op.checkpoint,new AbortController().signal,()=>{})));
 await run();assert.equal(steps[0].state,"received");assert.equal(completed,0);
 await run();assert.equal(steps.length,2);assert.equal(steps[1].kind,"browser");assert.equal(completed,0);
 const command=steps[1].request.command as any;assert.equal(command.kind,"flight");assert.deepEqual(command.expectedView,context.body!.context.workspaceView);
 const effects=await runtimeMapOperations(store).readAll(context.originRunId!);assert.equal(effects.length,1);assert.ok(readWorkspaceActionEffect({...effects[0],command},context.originRunId!));
 const point:[number,number]=[120.2,30.3],grid=gridSpec("h3",6);
 steps[1].state="received";steps[1].receipt={receiptId:steps[1].stepId,receivedAt:Date.now(),late:false,payload:{kind:"flight",flight:{state:"arrived",observedAt:Date.now(),ground:{id:cellAt(point,grid),level:6,point}}}};op.currentStepId=undefined;
 await run();assert.equal(completed,1);assert.equal(op.status,"complete");
 const receipt=domain.receipt(op);assert.equal(receipt?.capability,"navigate_map");assert.equal(receipt?.result?.status,"arrived");
 assert.equal(sql.some(q=>q.includes("UPDATE runtime_chat_messages")||q.includes("runtime_chat_events")),false);
 assert.equal(steps.length,2,"pure navigation must not create catalogue service steps");
});
