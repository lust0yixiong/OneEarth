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
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {runtimeActionAdmission,runtimeActionDigest} from "./runtime-action-admission";
import {runtimeMapOperations,runWorkspaceMapOperation} from "./runtime-map-operation";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeTaskLease} from "./runtime-task-lease";
import {deriveRuntimeActionPhaseContext} from "./runtime-action-factory";
import {executorAccessHash} from "./executor-run-authority";
import {bindAgUiResume,type AgUiResume} from "./ag-ui-interrupt";
import {bindRuntimeActionResume} from "./runtime-action-session";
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

// Controlled original browser facts exercise runtime derivation and both real
// human-claim checks. This is not a claim of actual Chrome rendering.
test("verified original page view facts freeze the next phase card while external navigation remains a conflict",{skip:!database,timeout:20000},async t=>{
 assert.ok(database);assert.equal(new URL(database).host,"127.0.0.1:56578");assert.match(new URL(database).pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const before=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 const tasks=await postgresTaskStore("runtime"),db=new Pool({connectionString:database}),map=runtimeMapOperations(tasks.operations);await map.initialize();
 t.after(async()=>{await Promise.all([tasks.close(),db.end()]);if(before===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=before;});
 const f=fixture(),key=randomBytes(32).toString("hex"),childKey=randomBytes(32).toString("hex");
 const context:RuntimeActionContext={...f.context,accessHash:executorAccessHash(key),body:structuredClone(f.context.body)};
 const binding=context.executorBinding!,body:RuntimeTurnInput={...context.body!,serverRuntimeAction:{binding,context,phase:0}};
 await tasks.chat.admit(f.runId,body,20,{threadId:f.conversationId,turnId:f.turnId,fingerprint:f.runId},undefined,undefined,{accessHash:executorAccessHash(key),sources:[]});
 const domain={capabilities:["present_catalogue" as const],prepare:async(_db:unknown,c:RuntimeActionContext)=>{
  const command={...f.command,expectedView:c.body!.context.workspaceView,targetRevision:runtimeActionDigest({target:f.command.target,view:c.body!.context.workspaceView,researchRevision:c.frozen.researchRevision})};
  return {...f.prepared,input:{...f.prepared.input,body:c.body},wait:{...f.prepared.wait,stepId:c.stepId,request:{command,startedAt:f.now}},checkpoint:{stepId:c.stepId}};
 },receipt:()=>undefined};
 const admission=runtimeActionAdmission(tasks.operations,[domain]);
 const op=await tasks.operations.transaction(tx=>admission.admit(tx,"executor:"+f.runId+":0:flash.0.0",context,f.action,{executorSessionId:binding.sessionId,executorCycle:0,executorCallOrder:0},"explicit-ui"));
 assert.equal((await map.application(f.conversationId,op.operationId,f.stepId,f.token,{state:"applied",observedAt:f.now,targetRevision:f.command.targetRevision!})).status,200);
 assert.equal((await map.receipt(f.conversationId,op.operationId,f.stepId,f.token,f.receipt))?.status,200);
 const task=await tasks.claim();assert.equal(task?.id,op.operationId);assert.ok(task?.lease);
 await runtimeTaskLease.run(task!.lease,async()=>runWorkspaceMapOperation({} as any,tasks.operations,(await tasks.operations.read(op.operationId))!,task!.checkpoint,new AbortController().signal,()=>{}));
 const completed=(await tasks.operations.read(op.operationId))!;
 assert.equal(completed.status,"complete");
 const derived=await deriveRuntimeActionPhaseContext(tasks.operations,context,[completed],1);
 assert.deepEqual(derived.body!.context.workspaceView,f.after);assert.deepEqual(context.body!.context.workspaceView,f.before);
 const wrongPage=await deriveRuntimeActionPhaseContext(tasks.operations,{...context,pageHash:"e".repeat(64)},[completed],1);
 assert.deepEqual(wrongPage.body!.context.workspaceView,f.before,"a different page never inherits the old frame");
 const pendingContext={...derived,operationId:randomUUID(),stepId:randomUUID(),actionId:randomUUID(),request:{capability:"present_catalogue",targetRef:"original"},confirmed:false};
 const pending=await tasks.operations.transaction(tx=>admission.admit(tx,"executor:"+f.runId+":1:flash.1.0",pendingContext,f.action,{executorSessionId:binding.sessionId,executorCycle:1,executorCallOrder:0}));
 const human=(await tasks.operations.readStep(pending.operationId,pending.currentStepId!))!;assert.equal(human.kind,"human");
 await db.query("INSERT INTO runtime_action_calls(session_id,phase,input,state,decision,ready) VALUES($1,1,$2,'complete',$3,true)",[binding.sessionId,{context:derived},{kind:"operations",operations:[{action:{capability:"present_catalogue",targetRef:"original"}}]}]);
 await tasks.chat.finish(f.runId,"complete",{runtimeActionSession:true,runtimeActionInterrupt:{operationId:pending.operationId,stepId:human.stepId},result:{message:String((human.request.prompt as any).question),clarification:true,clarificationPrompt:human.request.prompt}});
 const resume:AgUiResume={interruptId:f.runId,status:"resolved",payload:{optionId:"approve"},operation:{operationId:pending.operationId,stepId:human.stepId}};
 const child:RuntimeTurnInput={...body,turnId:randomUUID(),previousTaskId:f.runId,query:"确认执行",context:{...body.context,workspaceView:f.after}};delete child.serverRuntimeAction;
 const boundLegacy=await bindAgUiResume(tasks,child,resume);
 await assert.rejects(tasks.operations.transaction(tx=>bindRuntimeActionResume(tx,boundLegacy,resume,key,{...child.context,workspaceView:f.before})),/视图已经改变/u);
 const foreign=structuredClone(f.after);foreign.map!.camera.center=[106,25];
 await assert.rejects(tasks.operations.transaction(tx=>bindRuntimeActionResume(tx,boundLegacy,resume,key,{...child.context,workspaceView:foreign})),/视图已经改变/u);
 assert.equal((await tasks.chat.agUiInterrupt(f.runId))?.status,"pending");
 const bound=await tasks.operations.transaction(tx=>bindRuntimeActionResume(tx,boundLegacy,resume,key,child.context));assert.ok(bound);
 const childId=randomUUID();await tasks.chat.admit(childId,bound!,20,{threadId:f.conversationId,turnId:bound!.turnId,fingerprint:childId,resume},undefined,undefined,{accessHash:executorAccessHash(childKey),sources:[],parentRunId:f.runId});
 const step=(await tasks.operations.steps(pending.operationId)).find(s=>s.kind==="browser")!;
 assert.deepEqual((step.request.command as any).expectedView,f.after);
 assert.deepEqual((await db.query("SELECT context FROM runtime_action_sessions WHERE session_id=$1",[binding.sessionId])).rows[0].context,JSON.parse(JSON.stringify(context)));
 assert.equal((await db.query("SELECT owner_id FROM runtime_model_budget_owners WHERE execution_task_id=$1",[childId])).rows[0].owner_id,binding.budgetOwnerId);
 await tasks.finish(childId,"cancelled",{error:"controlled fixture done",code:"cancelled"});
});
