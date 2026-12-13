import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import {readWorkspaceResearchAction} from "../src/domain/workspace-research-state";
import assert from "node:assert/strict";
import test from "node:test";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import {Pool} from "pg";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import type {DiscoveryResponse} from "../src/domain/types";
import type {WorkspaceViewContext} from "../src/domain/workspace-view-context";
import type {WorkspaceCatalogueApplication,WorkspaceEffectCommand,WorkspaceEffectReceipt} from "../src/domain/workspace-action-effect";
import {cataloguePresentationTarget} from "../src/domain/catalogue-presentation";
import type {RuntimeActionContext} from "./runtime-action-domain";
import type {RuntimeOperation,RuntimeOperationStep} from "./runtime-operations";
import {runtimeActionAdmission,runtimeActionDigest} from "./runtime-action-admission";
import {runtimeMapOperations,runWorkspaceMapOperation} from "./runtime-map-operation";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeTaskLease} from "./runtime-task-lease";
import {deriveRuntimeActionPhaseContext} from "./runtime-action-factory";
import {canonicalResearchRangeControl,readOwnResearchRangeState} from "./runtime-range-view";
import {workspaceResearchStateStore} from "./workspace-research-state";
import {workspaceRangeActionDomain,runWorkspaceResearchOperation} from "./workspace-research-operation";
import {lockVerifiedActionInTransaction} from "./runtime-action-admission";
const database=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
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


// Real PG domain writes and controlled browser receipts through their original
// operation APIs; this is a runtime composition test, not Chrome rendering.
test("own adopted/cleared range controls compose with original map frames without inheriting global changes",{skip:!database,timeout:25000},async t=>{
 assert.ok(database);assertPgTestDsn(database);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 const tasks=await postgresTaskStore("runtime"),db=new Pool({connectionString:database}),research=await workspaceResearchStateStore(new Pool({connectionString:database})),map=runtimeMapOperations(tasks.operations);await map.initialize();
 t.after(async()=>{await Promise.all([tasks.close(),db.end(),research.close()]);if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;});
 const f=fixture(),context:RuntimeActionContext={...f.context,body:structuredClone(f.context.body),executorBinding:{...f.context.executorBinding!,adapter:{kind:"codex",revision:"flash-structured.v2"},capabilities:["adopt_research_range","clear_research_range","present_catalogue"]}};
 context.body!.context.workspaceView={...f.before,operations:["open-saved","open-research-lists","adopt-research-range","present-catalogue"]};
 const initial=structuredClone(context),all:RuntimeOperation[]=[];
 const gridCoverage=f.result.gridCoverage!;assert.equal(gridCoverage.status,"ready");if(gridCoverage.status!=="ready")throw Error();
 assert.ok(gridCoverage.summary);
 const revision=gridCoverage.revision;assert.ok(typeof revision==="string");
 const watermark=coverageWatermarkFixture(revision);
 const parsed=readWorkspaceResearchAction({kind:"adopt-research-range",actionId:randomUUID(),expectedRevision:0,range:{scope:{kind:"grid",place:"原目标范围",selection:gridCoverage.summary.selection,coverageScope:{id:gridCoverage.scopeId!,revision:gridCoverage.revision,summary:gridCoverage.summary}}}});
 assert.ok(parsed?.kind==="adopt-research-range");if(!parsed||parsed.kind!=="adopt-research-range")throw Error();const range=parsed.range;
 async function completeMap(phase:number,beforeView:WorkspaceViewContext,afterView:WorkspaceViewContext){
  const phaseContext=await deriveRuntimeActionPhaseContext(tasks.operations,context,all,phase);
  assert.deepEqual(beforeView,phaseContext.body!.context.workspaceView);
  const c={...phaseContext,operationId:randomUUID(),stepId:randomUUID(),actionId:randomUUID(),body:{...phaseContext.body!,context:{...phaseContext.body!.context,workspaceView:beforeView}}};
  const now=Date.now(),command={...f.command,expectedView:beforeView,targetRevision:runtimeActionDigest({target:f.command.target,view:beforeView,researchRevision:c.frozen.researchRevision})};
  const prepared={...f.prepared,input:{...f.prepared.input,body:c.body},checkpoint:{stepId:c.stepId},wait:{...f.prepared.wait,stepId:c.stepId,expiresAt:now+45000,request:{command,startedAt:now}},wakeAt:now+45000};
  const admission=runtimeActionAdmission(tasks.operations,[{capabilities:["present_catalogue"],prepare:async()=>prepared,receipt:()=>undefined}]);
  const op=await tasks.operations.transaction(tx=>admission.admit(tx,"map-composition:"+c.operationId,c,f.action,{executorSessionId:c.executorBinding!.sessionId,executorCycle:phase,executorCallOrder:0},"explicit-ui"));
  const observedAt=Date.now(),receipt={...f.receipt,presentation:{...f.receipt.presentation,items:f.receipt.presentation.items.map(item=>({...item,observedAt}))},resultingView:{version:1 as const,targetRevision:command.targetRevision,observedAt,view:afterView}};
  assert.equal((await map.application(f.conversationId,op.operationId,c.stepId,f.token,{state:"applied",targetRevision:command.targetRevision,observedAt})).status,200);
  assert.equal((await map.receipt(f.conversationId,op.operationId,c.stepId,f.token,receipt))?.status,200);
  const task=await tasks.claim();assert.equal(task?.id,op.operationId);assert.ok(task?.lease);
  await runtimeTaskLease.run(task!.lease,async()=>runWorkspaceMapOperation({} as any,tasks.operations,(await tasks.operations.read(op.operationId))!,task!.checkpoint,new AbortController().signal,()=>{}));
  const completed=(await tasks.operations.read(op.operationId))!;assert.equal(completed.status,"complete");all.push(completed);return completed;
 }
 async function completeRange(phase:number,adopt:boolean,own=true){
  const before=await research.read(f.conversationId),actionId=randomUUID(),targetRef="range:"+actionId,capability=adopt?"adopt_research_range" as const:"clear_research_range" as const;
  const c:RuntimeActionContext={...context,operationId:randomUUID(),stepId:randomUUID(),actionId,confirmed:true,
   ...(own?{}:{executorBinding:undefined,originRunId:undefined,turnId:undefined}),
   request:adopt?{kind:"adopt-research-range",actionId,expectedRevision:before.revision,range}:{kind:"clear-research-range",actionId,expectedRevision:before.revision},
   frozen:{researchRevision:before.revision,...(before.range?{scope:before.range.scope}:{})},
   rangeTargets:{[targetRef]:{capability,expectedRevision:before.revision,targetActionId:before.actionId,...(adopt?{range}:{}),explicitlyAuthorized:true}}};
  const action=adopt?{capability:"adopt_research_range" as const,targetRef,expectedRevision:before.revision,range}:{capability:"clear_research_range" as const,targetRef,expectedRevision:before.revision};
  const admission=runtimeActionAdmission(tasks.operations,[workspaceRangeActionDomain(tasks.operations)]);
  const op=await tasks.operations.transaction(tx=>admission.admit(tx,"range-composition:"+actionId,c,action,own?{executorSessionId:c.executorBinding!.sessionId,executorCycle:phase,executorCallOrder:0}:{} ,"explicit-ui"));
  const task=await tasks.claim();assert.equal(task?.id,op.operationId);assert.ok(task?.lease);
  await runtimeTaskLease.run(task!.lease,()=>runWorkspaceResearchOperation(tasks.operations,op,new AbortController().signal,lockVerifiedActionInTransaction,async()=>({...gridCoverage,watermark})));
  const completed=(await tasks.operations.read(op.operationId))!;assert.equal(completed.status,"complete");all.push(completed);return completed;
 }
 const after0={...f.after,operations:context.body!.context.workspaceView!.operations};
 const map0=await completeMap(0,context.body!.context.workspaceView!,after0);
 const noOwn=await deriveRuntimeActionPhaseContext(tasks.operations,context,[map0],1);assert.deepEqual(noOwn.body!.context.workspaceView,after0,"no own range receipt means no control normalization");
 const adopted=await completeRange(1,true);
 const adoptedView=await deriveRuntimeActionPhaseContext(tasks.operations,context,all,2);
 assert.equal(adoptedView.frozen.researchRevision,1);assert.deepEqual(adoptedView.body!.context.workspaceView,canonicalResearchRangeControl(after0,true));
 const after2={...after0,map:{...after0.map!,camera:{center:[103,25] as [number,number],zoom:5}}};
 const map2=await completeMap(2,adoptedView.body!.context.workspaceView!,canonicalResearchRangeControl(after2,true)!);
 await completeRange(3,false);
 const cleared=await deriveRuntimeActionPhaseContext(tasks.operations,context,all,4);
 assert.equal(cleared.frozen.researchRevision,2);assert.equal(cleared.frozen.scope,undefined);
 assert.deepEqual(cleared.body!.context.workspaceView,canonicalResearchRangeControl(after2,false),"earlier frame does not restore an old clear control");
 await completeRange(4,true);
 const adoptedAgain=await deriveRuntimeActionPhaseContext(tasks.operations,context,all,5);
 assert.equal(adoptedAgain.frozen.researchRevision,3);assert.deepEqual(adoptedAgain.body!.context.workspaceView,canonicalResearchRangeControl(after2,true),"latest own range applies consistently to each interleaved before/after frame");
 const foreignCamera=structuredClone(context);foreignCamera.body!.context.workspaceView!.map!.camera={center:[110,25],zoom:2};
 await assert.rejects(deriveRuntimeActionPhaseContext(tasks.operations,foreignCamera,all,5),/视图过渡/u);
 const foreignLayer=structuredClone(context);foreignLayer.body!.context.workspaceView!.activeLayer={id:"foreign",title:"其他发布",status:"ready",controls:[]};
 await assert.rejects(deriveRuntimeActionPhaseContext(tasks.operations,foreignLayer,all,5),/视图过渡/u);
 assert.deepEqual(context,initial,"immutable original session context is unchanged");
 const saved=(await db.query("SELECT context FROM runtime_action_admissions WHERE operation_id=$1",[adopted.operationId])).rows[0].context;
 await db.query("UPDATE runtime_action_admissions SET context=jsonb_set(context,'{frozen,researchRevision}','99') WHERE operation_id=$1",[adopted.operationId]);
 assert.equal(await tasks.operations.transaction(tx=>readOwnResearchRangeState(tx,context,adopted)),undefined,"a changed frozen authority descriptor cannot produce a successor");
 await db.query("UPDATE runtime_action_admissions SET context=$2 WHERE operation_id=$1",[adopted.operationId,saved]);
 const external=await completeRange(5,false,false);assert.equal((await research.read(f.conversationId)).revision,4);
 const unaffected=await deriveRuntimeActionPhaseContext(tasks.operations,context,all,6);
 assert.equal(unaffected.frozen.researchRevision,3);assert.deepEqual(unaffected.body!.context.workspaceView,canonicalResearchRangeControl(after2,true),"a manual/global change never becomes own grant or frozen scope");
 assert.equal(await tasks.operations.transaction(tx=>readOwnResearchRangeState(tx,context,external)),undefined);
 assert.equal(map2.status,"complete");
});
