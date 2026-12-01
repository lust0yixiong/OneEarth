import assert from "node:assert/strict";
import test from "node:test";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import {Pool} from "pg";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import type {DiscoveryResponse} from "../src/domain/types";
import type {WorkspaceViewContext} from "../src/domain/workspace-view-context";
import {sameCatalogueView,validCatalogueAppliedView} from "../src/domain/catalogue-view-transition";
import {readWorkspaceActionEffect,readWorkspaceEffectReceipt,type WorkspaceCatalogueApplication,type WorkspaceEffectCommand,type WorkspaceEffectReceipt} from "../src/domain/workspace-action-effect";
import {cataloguePresentationTarget} from "../src/domain/catalogue-presentation";
import type {RuntimeActionContext} from "./runtime-action-domain";
import type {RuntimeOperation,RuntimeOperationStep} from "./runtime-operations";
import {runtimeActionAdmission,runtimeActionSchema,runtimeActionDigest} from "./runtime-action-admission";
import {readCompletedCatalogueViewTransition,validCatalogueViewReceipt} from "./catalogue-view-transition";
import {runtimeMapOperations,runWorkspaceMapOperation} from "./runtime-map-operation";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeTaskLease} from "./runtime-task-lease";

function fixture(){
 const operationId=randomUUID(),stepId=randomUUID(),conversationId=randomUUID(),turnId=randomUUID(),runId=randomUUID(),sourceRunId=randomUUID(),sourceTurnId=randomUUID(),batchId=randomUUID();
 const token=randomBytes(32).toString("hex"),pageHash=createHash("sha256").update(token).digest("hex"),now=Date.now();
 const grid=gridSpec("h3",2),point:[number,number]=[105,25],selection={id:cellAt(point,grid),point,grid},filters=emptyFilters(),revision="a".repeat(64);
 const result:DiscoveryResponse={message:"原目录成员区域",resultBatch:{batchId,taskId:sourceRunId,turnId:sourceTurnId,conversationId,query:"原目录",kind:"catalogue",status:"complete",conditions:["权威覆盖修订："+revision],itemIds:["haina:1"],channels:[{source:"authoritative-grid-catalogue",status:"done"}]},
  gridCoverage:{status:"ready",scopeId:randomUUID(),revision,cellId:selection.id,gridKey:grid.key,count:1,members:[],sourceIds:["haina:1"],summary:{selection,filters,caseId:null,layer:"all",metric:"products",candidateCount:null,candidateIdentity:null}},
  hainaRecords:[{id:1,name:"原目录成员",description:"合法无数据几何元数据",provider:"fixture",source:"fixture",version:"original-1",license:"Public",access:"Public",labels:[],card:{tags:[]}}]};
 const before:WorkspaceViewContext={version:1,surface:"earth",publishedLayerActions:true,map:{mode:"catalog",camera:{center:[105,25],zoom:2},gridSystem:"h3",layer:"all",mesh:true,filters:{type:filters.type,source:filters.source,place:filters.place,period:filters.period,depth:filters.depth,maxDem:filters.maxDem,utcWindow:null}}};
 const after:WorkspaceViewContext={...before,map:{...before.map!,camera:{center:[104,25],zoom:4},selection:{id:selection.id,gridKey:grid.key,point,simulated:false}},candidates:{count:1,title:"原目录"}};
 const source={sourceRunId,sourceTurnId,sourceBatchId:batchId,result};
 const action={capability:"present_catalogue" as const,targetRef:"original",target:source};
 const binding={version:2 as const,originRunId:runId,originTurnId:turnId,conversationId,sessionId:runId,adapter:{kind:"codex" as const,revision:"fixture"},config:{executor:"codex" as const,model:"fixture"},budgetOwnerId:runId,capabilities:["present_catalogue" as const]};
 const body={conversationId,turnId,query:"呈现原目录",history:[],config:binding.config,context:{filters,selection:null,citation:null,caseId:null,gridSystem:"h3" as const,layer:"all" as const,camera:{center:point,zoom:2,reason:"fixture"},workspaceView:before}};
 const context:RuntimeActionContext={operationId,stepId,conversationId,actionId:randomUUID(),confirmed:true,accessHash:"b".repeat(64),pageHash,originRunId:runId,turnId,body,frozen:{researchRevision:0},executorBinding:binding,catalogueTargets:{original:source}};
 const target=cataloguePresentationTarget(result,{runId,conversationId,turnId},{runId:sourceRunId,conversationId,turnId:sourceTurnId})!;
 const targetRevision=runtimeActionDigest({target,view:before,researchRevision:0});
 const command:Extract<WorkspaceEffectCommand,{kind:"catalogue-presentation"}>={kind:"catalogue-presentation",target,targetRevision,expectedView:before,result:{...result,workspaceOperation:{kind:"present-catalogue",batchId}}};
 const prepared={kind:"workspace-map",input:{body,retained:result,pageHash,executionRunId:runId,executionTurnId:turnId,executorAction:true,source},wait:{stepId,kind:"browser" as const,owner:pageHash,expiresAt:now+45000,request:{command,startedAt:now}},checkpoint:{stepId},wakeAt:now+45000};
 const op={type:"workspace-operation",operationId,conversationId,runId,turnId,status:"running",kind:"workspace-map",input:prepared.input} as RuntimeOperation;
 const step={...prepared.wait,operationId,ordinal:1,state:"waiting"} as RuntimeOperationStep;
 const application:WorkspaceCatalogueApplication={state:"applied",observedAt:now,targetRevision,operationId,stepId,sourceRunId,sourceTurnId,batchId,coverageRevision:revision,items:target.items};
 const receipt:Extract<WorkspaceEffectReceipt,{kind:"catalogue-presentation"}>={kind:"catalogue-presentation",presentation:{conversationId,turnId,batchId,coverageRevision:revision,items:target.items.map(item=>({...item,state:"rendered",observedAt:now}))},resultingView:{version:1,targetRevision,observedAt:now,view:after}};
 return {operationId,stepId,conversationId,turnId,runId,sourceRunId,sourceTurnId,batchId,token,pageHash,now,result,before,after,action,context,command,prepared,op,step,application,receipt};
}

test("view successors bind the original exact page target and only a fully rendered catalogue application",()=>{
 const f=fixture();assert.equal(validCatalogueAppliedView(f.after,f.command.result,f.before),true);
 assert.equal(validCatalogueViewReceipt(f.op,f.step,f.command,f.receipt,f.application,f.now),true);
 assert.deepEqual(readWorkspaceEffectReceipt(f.receipt),f.receipt);
 for(const change of [
  (x:ReturnType<typeof fixture>)=>{x.receipt.resultingView!.targetRevision="e".repeat(64);},
  (x:ReturnType<typeof fixture>)=>{x.receipt.resultingView!.observedAt=x.now+46000;},
  (x:ReturnType<typeof fixture>)=>{x.receipt.presentation.items[0].version="new-version";},
  (x:ReturnType<typeof fixture>)=>{x.receipt.presentation.items[0].state="failed";},
  (x:ReturnType<typeof fixture>)=>{x.receipt.resultingView!.view.map!.selection!.id="wrong-grid";},
  (x:ReturnType<typeof fixture>)=>{x.receipt.resultingView!.view.activeLayer={id:"other",title:"其他资源",status:"ready",controls:[]};},
  (x:ReturnType<typeof fixture>)=>{x.receipt.resultingView!.view.candidateItems=[{id:"haina:2",label:"其他资料"}];},
  (x:ReturnType<typeof fixture>)=>{x.application.state="not-applied";},
  (x:ReturnType<typeof fixture>)=>{x.application.sourceRunId=randomUUID();},
  (x:ReturnType<typeof fixture>)=>{x.command.expectedView={...x.before,surface:"cases"};},
 ]){const changed=fixture();change(changed);assert.equal(validCatalogueViewReceipt(changed.op,changed.step,changed.command,changed.receipt,changed.application,changed.now),false);}
 assert.equal(validCatalogueViewReceipt(f.op,f.step,f.command,f.receipt,undefined,f.now),false);
 assert.equal(readWorkspaceEffectReceipt({...f.receipt,resultingView:{...f.receipt.resultingView,unexpected:true}}),undefined);
 const reordered=JSON.parse(JSON.stringify(f.before));reordered.map={...reordered.map,camera:{zoom:2,center:[105,25]}};
 assert.equal(sameCatalogueView(reordered,f.before),true);
 assert.equal(sameCatalogueView({...f.before,map:{...f.before.map!,camera:{center:[106,25],zoom:2}}},f.before),false,"external navigation remains a different exact view");
 const effect={version:1,conversationId:f.conversationId,runId:f.runId,turnId:f.turnId,actionId:f.operationId,operationId:f.operationId,stepId:f.stepId,effectId:f.stepId,stepOrder:1,kind:"catalogue-presentation",status:"waiting",expiresAt:f.now+45000,command:f.command};
 assert.deepEqual(readWorkspaceActionEffect(effect,f.runId)?.command,f.command);
});

const database=process.env.ONEEARTH_MAP_APPLICATION_TEST_DATABASE_URL;
test("real PG keeps after-view on its original step and inherits only complete non-late original-page facts",{skip:!database,timeout:20000},async t=>{
 assert.ok(database);const url=new URL(database);assert.equal(url.host,"127.0.0.1:56578");assert.match(url.pathname,/^\/oneearth_map_application_test_[a-f0-9]{12}$/);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 const tasks=await postgresTaskStore("runtime"),pool=new Pool({connectionString:database}),map=runtimeMapOperations(tasks.operations);await map.initialize();
 await tasks.operations.transaction(db=>db.query(runtimeActionSchema).then(()=>{}));
 t.after(async()=>{await Promise.all([tasks.close(),pool.end()]);if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;});
 async function admit(f:ReturnType<typeof fixture>){
  const admission=runtimeActionAdmission(tasks.operations,[{capabilities:["present_catalogue"],prepare:async()=>f.prepared,receipt:()=>undefined}]);
  return tasks.operations.transaction(db=>admission.admit(db,"view-test:"+f.operationId,f.context,f.action,{executorSessionId:f.context.executorBinding!.sessionId},"explicit-ui"));
 }
 const f=fixture(),op=await admit(f);
 assert.equal(await tasks.operations.transaction(db=>readCompletedCatalogueViewTransition(db,{...op,status:"complete"},f.pageHash)),undefined,"passed status never replaces actual original operation status");
 assert.equal((await map.application(f.conversationId,f.operationId,f.stepId,f.token,{state:"applied",observedAt:f.now,targetRevision:f.command.targetRevision!})).status,200);
 const malformed=structuredClone(f.receipt);malformed.resultingView!.view.map!.selection!.id="foreign-grid";
 assert.equal((await map.receipt(f.conversationId,f.operationId,f.stepId,f.token,malformed))?.status,409);
 assert.equal((await tasks.operations.readStep(f.operationId,f.stepId))?.state,"waiting");
 assert.equal((await map.receipt(f.conversationId,f.operationId,f.stepId,f.token,f.receipt))?.status,200);
 assert.equal((await map.receipt(f.conversationId,f.operationId,f.stepId,f.token,f.receipt))?.status,200,"same actual fact is idempotent");
 assert.equal(await tasks.operations.transaction(db=>readCompletedCatalogueViewTransition(db,op,f.pageHash)),undefined,"a browser fact alone does not complete or authorize a view successor");
 const task=await tasks.claim();assert.equal(task?.id,f.operationId);assert.ok(task?.lease);
 const current=await tasks.operations.read(f.operationId);assert.ok(current);
 await runtimeTaskLease.run(task.lease,()=>runWorkspaceMapOperation({} as any,tasks.operations,current,task.checkpoint,new AbortController().signal,()=>{}));
 assert.equal((await tasks.operations.read(f.operationId))?.status,"complete");
 const inherited=await tasks.operations.transaction(db=>readCompletedCatalogueViewTransition(db,current,f.pageHash));
 assert.deepEqual(inherited,{operationId:f.operationId,stepId:f.stepId,targetRevision:f.command.targetRevision,beforeView:f.before,resultingView:f.after});
 assert.equal(await tasks.operations.transaction(db=>readCompletedCatalogueViewTransition(db,current,"e".repeat(64))),undefined);
 const changed=structuredClone(f.receipt);changed.resultingView!.view.map!.camera.zoom=5;
 assert.equal((await map.receipt(f.conversationId,f.operationId,f.stepId,f.token,changed))?.status,409,"a later different view cannot replace the original frame");
 const cancelled=fixture();await admit(cancelled);
 assert.equal((await map.application(cancelled.conversationId,cancelled.operationId,cancelled.stepId,cancelled.token,{state:"applied",observedAt:cancelled.now,targetRevision:cancelled.command.targetRevision!})).status,200);
 await tasks.operations.cancel(cancelled.operationId);
 assert.equal((await map.receipt(cancelled.conversationId,cancelled.operationId,cancelled.stepId,cancelled.token,cancelled.receipt))?.status,200,"late original frame remains an original step fact");
 const cancelledOp=await tasks.operations.read(cancelled.operationId);assert.ok(cancelledOp);
 assert.equal((await tasks.operations.readStep(cancelled.operationId,cancelled.stepId))?.receipt?.late,true);
 assert.equal(await tasks.operations.transaction(db=>readCompletedCatalogueViewTransition(db,cancelledOp,cancelled.pageHash)),undefined,"cancelled late fact never grants a view successor");
});
