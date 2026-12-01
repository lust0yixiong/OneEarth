import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {arrivalCatalogueFromOperation,navigationFlightFromSteps,validNavigationViewReceipt} from "./navigation-arrival";
import {buildNavigationTargets,navigationActionDomain} from "./workspace-navigation-operation";
import {resolveRuntimeAction,runtimeActionDigest,runtimeActionRequestDigest} from "./runtime-action-admission";
import {buildCatalogueQueryTargets} from "./runtime-action-factory";
import {sameNavigationView} from "../src/domain/navigation-view";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import type {RuntimeActionContext,ExecutorBinding} from "./runtime-action-domain";
import type {RuntimeOperation,RuntimeOperationStep} from "./runtime-operations";

async function fixture(){
 const conversationId=randomUUID(),runId=randomUUID(),turnId=randomUUID(),pageHash="b".repeat(64);
 const before={version:1 as const,surface:"earth" as const,map:{mode:"catalog" as const,camera:{center:[105,20] as [number,number],zoom:1},gridSystem:"h3" as const,layer:"all" as const,filters:{type:"",source:"",place:"",period:null,depth:null,maxDem:null,utcWindow:null},mesh:false}};
 const body={query:"飞到杭州，再查这里",turnId,conversationId,config:{executor:"codex" as const,provider:"deepseek" as const,model:"deepseek-flash"},history:[],
  context:{caseId:null,citation:null,selection:null,filters:emptyFilters(),gridSystem:"h3" as const,layer:"all" as const,camera:{center:[105,20] as [number,number],zoom:1,reason:"fixture"},workspaceView:before}};
 const binding:ExecutorBinding={version:2,originRunId:runId,originTurnId:turnId,sessionId:runId,conversationId,adapter:{kind:"codex",id:"flash-structured",revision:"flash-structured.v4"},config:body.config,budgetOwnerId:runId,capabilities:["navigate_map","query_catalogue"]};
 const context:RuntimeActionContext={operationId:randomUUID(),stepId:randomUUID(),actionId:randomUUID(),originRunId:runId,turnId,conversationId,
  accessHash:"a".repeat(64),pageHash,executorBinding:binding,confirmed:true,body,frozen:{researchRevision:0},navigationTargets:buildNavigationTargets(body)};
 const ref=Object.keys(context.navigationTargets!)[0],action=resolveRuntimeAction({capability:"navigate_map",targetRef:ref,place:"杭州"},context),digest=runtimeActionDigest(action);
 const prepared=await navigationActionDomain().prepare({} as any,context,action),now=Date.now(),point:[number,number]=[120.2,30.3],grid=gridSpec("h3",6);
 const resolution={place:"杭州",camera:{center:point,zoom:60,reason:"fixture"},label:"杭州",source:{kind:"place-service",name:"fixture"},message:"权威定位"};
 const command={kind:"flight" as const,camera:resolution.camera,placeLabel:resolution.label,expectedView:before,targetRevision:"c".repeat(64)};
 const resulting={...before,map:{...before.map,camera:{center:point,zoom:60},mesh:true}};
 const flight={state:"arrived" as const,observedAt:now,ground:{id:cellAt(point,grid),level:6,point}},browserStepId=randomUUID(),scopeStepId=randomUUID(),dispatch=randomUUID(),scopeDispatch=randomUUID();
 const scope={kind:"grid",place:"杭州",selection:{id:flight.ground.id,point,grid},conditionRevision:1,coverageScope:{id:randomUUID(),revision:"d".repeat(64),summary:{selection:{id:flight.ground.id,point,grid},filters:emptyFilters(),caseId:null,layer:"all",metric:"products",candidateCount:null,candidateIdentity:null}}};
 const steps:RuntimeOperationStep[]=[
  {...prepared.wait,operationId:context.operationId,ordinal:1,state:"received",requestId:dispatch,receipt:{receiptId:dispatch,receivedAt:now,late:false,payload:{resolution}}},
  {operationId:context.operationId,stepId:browserStepId,ordinal:2,kind:"browser",owner:pageHash,expiresAt:now+45000,request:{command,startedAt:now-10},state:"received",
   receipt:{receiptId:browserStepId,receivedAt:now,late:false,payload:{kind:"flight",flight,resultingView:{version:1,targetRevision:command.targetRevision,observedAt:now,view:resulting}}}},
  {operationId:context.operationId,stepId:scopeStepId,ordinal:3,kind:"service",expiresAt:now+45000,request:{capability:"authorize-navigation-arrival",flightStepId:browserStepId},state:"received",requestId:scopeDispatch,
   receipt:{receiptId:scopeDispatch,receivedAt:now,late:false,payload:{scope}}},
 ] as RuntimeOperationStep[];
 const op={type:"workspace-operation",operationId:context.operationId,runId,turnId,conversationId,kind:"workspace-map",status:"complete",input:{...prepared.input,
  executorSessionId:runId,runtimeAction:action,runtimeActionDigest:digest,runtimeActionStepId:context.stepId,accessHash:context.accessHash},result:{navigation:{status:"arrived",resolution,flight},arrivalScope:scope}} as RuntimeOperation;
 const admission={action,digest,request_digest:runtimeActionRequestDigest(context,action),context,preparation:prepared,confirmation:{kind:"explicit-user",actionDigest:digest,requestDigest:runtimeActionRequestDigest(context,action)}};
 const db={async query(sql:string){if(sql.includes("FROM runtime_action_admissions"))return {rows:[admission]};if(sql.includes("FROM runtime_operation_steps"))return {rows:steps.map(s=>({operation_id:op.operationId,step_id:s.stepId,ordinal:s.ordinal,wait:{stepId:s.stepId,kind:s.kind,request:s.request,owner:s.owner,expiresAt:s.expiresAt},state:s.state,request_id:s.requestId,receipt:s.receipt}))};throw Error(sql);}};
 return {op,steps,context,db,flight,command,resulting,scope};
}

test("only exact admitted resolution/page/step arrival can grant an arrival catalogue target",async()=>{
 const f=await fixture();
 assert.deepEqual(buildCatalogueQueryTargets({...f.context,body:{...f.context.body!,context:{...f.context.body!.context,attachedScope:[f.scope as any]}},frozen:{researchRevision:0,scope:f.scope}}),{});
 assert.ok(Object.keys(buildCatalogueQueryTargets({...f.context,body:{...f.context.body!,query:"读取原研究范围目录"},frozen:{researchRevision:0,scope:f.scope}})).length);
 const target=await arrivalCatalogueFromOperation(f.db as any,f.op,f.context);assert.ok(target);
 assert.equal(target.target.navigationSource?.operationId,f.op.operationId);assert.deepEqual(target.target.scope,f.scope);
 assert.deepEqual(target.resultingView,f.resulting);assert.deepEqual(f.context.frozen,{researchRevision:0});
 for(const mutate of [
  (x:any)=>{x.steps[1].owner="e".repeat(64);},(x:any)=>{x.steps[1].receipt.late=true;},
  (x:any)=>{x.steps[1].receipt.receiptId=randomUUID();},(x:any)=>{x.steps[0].receipt.receiptId=randomUUID();},
  (x:any)=>{x.steps[1].request.command.camera.center=[121.2,31.3];},
  (x:any)=>{x.steps[1].receipt.payload.flight.ground.point=[0,0];},
  (x:any)=>{x.op.status="cancelled";},(x:any)=>{x.steps[1].receipt.payload.flight.state="superseded";},
 ]){
  const bad=await fixture();mutate(bad);assert.equal(await arrivalCatalogueFromOperation(bad.db as any,bad.op,bad.context),undefined);
 }
});

test("a shaped arrival before its original browser receipt grants nothing; mesh visibility is not a move",async()=>{
 const f=await fixture();f.steps[1].state="waiting";f.steps[1].receipt=undefined;
 assert.equal(navigationFlightFromSteps(f.op,f.steps),undefined);assert.equal(await arrivalCatalogueFromOperation(f.db as any,f.op,f.context),undefined);
 assert.equal(sameNavigationView(f.command.expectedView,{...f.command.expectedView,map:{...f.command.expectedView.map,mesh:true}}),true);
 assert.equal(sameNavigationView(f.command.expectedView,{...f.command.expectedView,map:{...f.command.expectedView.map,camera:{center:[110,20],zoom:1}}}),false);
 const arrived=await fixture();const receipt=arrived.steps[1].receipt!.payload as any;
 assert.equal(validNavigationViewReceipt(arrived.command,receipt,Date.now()-1000,Date.now()+45000),true);
 receipt.resultingView.view.map.camera.center=[80,30];
 assert.equal(validNavigationViewReceipt(arrived.command,receipt,Date.now()-1000,Date.now()+45000),false);
});
