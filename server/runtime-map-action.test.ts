import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {boundCatalogueMapBatch,cataloguePresentationTarget,catalogueSourceOwner} from "../src/domain/catalogue-presentation";
import {readWorkspaceActionEffect,mergeWorkspaceActionEffects,type WorkspaceActionEffect} from "../src/domain/workspace-action-effect";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import type {DiscoveryResponse} from "../src/domain/types";
import type {RuntimeOperationsStore,RuntimeOperation,RuntimeOperationStep} from "./runtime-operations";
import {runtimeMapOperations,prepareCatalogueAction,buildCatalogueTargets,runWorkspaceMapOperation,catalogueActionDomain} from "./runtime-map-operation";
import {runtimeActionDigest,runtimeActionRequestDigest} from "./runtime-action-admission";
import {runtimeTaskLease} from "./runtime-task-lease";
import type {RuntimeActionContext} from "./runtime-action-domain";

function fixture(){
 const sourceRunId=randomUUID(),sourceTurnId=randomUUID(),conversationId=randomUUID(),sourceBatchId=randomUUID();
 const grid=gridSpec("h3",2),point:[number,number]=[105,25],cellId=cellAt(point,grid),revision="a".repeat(64);
 const result:DiscoveryResponse={message:"原目录",resultBatch:{batchId:sourceBatchId,taskId:sourceRunId,conversationId,turnId:sourceTurnId,kind:"catalogue",status:"complete",
  query:"冻结目录",conditions:["权威覆盖修订："+revision],channels:[{source:"authoritative-grid-catalogue",status:"done"}],itemIds:["haina:1"]},
  gridCoverage:{status:"ready",cellId,gridKey:grid.key,scopeId:randomUUID(),revision,count:1,members:[],sourceIds:["haina:1"],
   summary:{selection:{id:cellId,grid,point},filters:emptyFilters(),caseId:null,layer:"all",metric:"products",candidateCount:null,candidateIdentity:null}},
  hainaRecords:[{id:1,name:"固定原条目",description:"test",provider:"test",source:"test",version:"original-1",license:"Public",access:"Public",labels:[],card:{tags:[]}}]};
 const source={sourceRunId,sourceTurnId,sourceBatchId,result};
 const context:RuntimeActionContext={operationId:randomUUID(),stepId:randomUUID(),conversationId,actionId:randomUUID(),accessHash:"b".repeat(64),confirmed:false,
  pageHash:"c".repeat(64),originRunId:randomUUID(),turnId:randomUUID(),body:{conversationId,turnId:randomUUID(),query:"绘制原批次",previousTaskId:sourceRunId,
   context:{caseId:null,filters:emptyFilters(),selection:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[105,25],zoom:2,reason:"test"}},config:{executor:"codex",model:"fixture"},history:[]},
  frozen:{researchRevision:1},catalogueTargets:{original:source}};
 return {source,context};
}
const dbFor=(source:ReturnType<typeof fixture>["source"],hash:string|null=null)=>({query:async(sql:string)=>sql.includes("runtime_workspace_research_states")?{rows:[{revision:1,action_id:null,range:null}]}:sql.includes("pg_advisory_xact_lock")?{rows:[]}:({rows:[{body:JSON.stringify({conversationId:source.result.resultBatch!.conversationId,turnId:source.sourceTurnId}),result:source.result,access_hash:hash}]})});

test("map preparation freezes original source without rewriting its owner and creates a reviewable exact confirmation",async()=>{
 const {source,context}=fixture();
 const prepared=await prepareCatalogueAction(dbFor(source) as any,context,{capability:"present_catalogue",targetRef:"original",target:source});
 const command=prepared.wait.request.command as any;
 assert.equal(command.target.runId,context.originRunId);assert.equal(command.target.turnId,context.turnId);
 assert.equal(command.target.sourceRunId,source.sourceRunId);assert.equal(command.target.sourceTurnId,source.sourceTurnId);
 assert.equal(command.result.resultBatch.taskId,source.sourceRunId);
 assert.deepEqual(catalogueSourceOwner(command.target),{runId:source.sourceRunId,conversationId:context.conversationId,turnId:source.sourceTurnId});
 assert.ok(boundCatalogueMapBatch(command.result,catalogueSourceOwner(command.target)));
 assert.match(prepared.confirmationPrompt!.question,/冻结目录.*1.*固定原条目/u);
 const effect:WorkspaceActionEffect={version:1,conversationId:context.conversationId,runId:context.originRunId!,turnId:context.turnId!,actionId:context.operationId,
  operationId:context.operationId,effectId:context.stepId,stepId:context.stepId,stepOrder:1,kind:"catalogue-presentation",status:"waiting",expiresAt:Date.now()+10000,command};
 assert.deepEqual(readWorkspaceActionEffect(effect,context.originRunId!),effect);
 assert.equal(readWorkspaceActionEffect({...effect,command:{...command,target:{...command.target,sourceRunId:randomUUID()}}},context.originRunId!),undefined);
});

test("public titles, wrong channel, coverage and changed original versions never grant catalogue rendering",async()=>{
 const {source,context}=fixture();
 for(const change of [
  (r:DiscoveryResponse)=>{r.resultBatch!.channels=[{source:"public-search",status:"done"}];},
  (r:DiscoveryResponse)=>{r.gridCoverage={status:"unknown",reason:"pending"} as any;},
  (r:DiscoveryResponse)=>{r.hainaRecords=[];},
 ]){
  const modified=structuredClone(source);change(modified.result);
  assert.equal(cataloguePresentationTarget(modified.result,{runId:source.sourceRunId,conversationId:context.conversationId,turnId:source.sourceTurnId}),undefined);
 }
 const changed=structuredClone(source);changed.result.hainaRecords![0].version="changed";
 await assert.rejects(prepareCatalogueAction(dbFor(changed) as any,context,{capability:"present_catalogue",targetRef:"original",target:source}),/批次已变化/u);
 const body=context.body!;
 assert.equal(Object.keys(await buildCatalogueTargets(dbFor(source,"d".repeat(64)) as any,body,context.accessHash)).length,0);
});

test("map operation reads and merges retain every operation/step independently",async()=>{
 const {source,context}=fixture();
 const prepared=await prepareCatalogueAction(dbFor(source) as any,context,{capability:"present_catalogue",targetRef:"original",target:source});
 const operations=[0,1].map(()=>({type:"workspace-operation",operationId:randomUUID(),runId:context.originRunId,turnId:context.turnId,
  conversationId:context.conversationId,kind:"workspace-map",input:prepared.input,status:"running",currentStepId:randomUUID()} as RuntimeOperation));
 const steps=new Map(operations.map(op=>[op.operationId,{...prepared.wait,operationId:op.operationId,stepId:op.currentStepId!,ordinal:1,state:"waiting"} as RuntimeOperationStep]));
 const store={transaction:async(fn:any)=>fn({query:async()=>({rows:[]})}),listForRun:async()=>operations,steps:async(id:string)=>[steps.get(id)!]} as unknown as RuntimeOperationsStore;
 const effects=await runtimeMapOperations(store).readAll(context.originRunId!);
 assert.equal(effects.length,2);assert.notEqual(effects[0].operationId,effects[1].operationId);assert.equal(effects[0].command,undefined);
 const merged=mergeWorkspaceActionEffects(effects,[{...effects[1],status:"expired"}]);
 assert.equal(merged!.length,2);assert.equal(merged![0].status,"waiting");assert.equal(merged![1].status,"expired");
 assert.equal(mergeWorkspaceActionEffects(merged,[effects[1]])![1].status,"expired");
});

test("a fenced actual rendering receipt completes only the map operation; product Chat stays with original executor",async()=>{
 const {source,context}=fixture();
 const prepared=await prepareCatalogueAction(dbFor(source) as any,context,{capability:"present_catalogue",targetRef:"original",target:source});
 const action={capability:"present_catalogue",targetRef:"original",target:source},digest=runtimeActionDigest(action);
 const op={type:"workspace-operation",operationId:context.operationId,runId:context.originRunId,turnId:context.turnId,conversationId:context.conversationId,
  kind:"workspace-map",input:{...prepared.input,accessHash:context.accessHash,runtimeAction:action,runtimeActionDigest:digest},checkpoint:prepared.checkpoint,status:"running"} as RuntimeOperation;
 const command=prepared.wait.request.command as any;
 const presentation={conversationId:context.conversationId,turnId:context.turnId!,batchId:source.sourceBatchId,coverageRevision:command.target.coverageRevision,
  items:[{datasetId:"haina:1",version:"original-1",state:"rendered",observedAt:Date.now()}]};
 const step={...prepared.wait,operationId:op.operationId,ordinal:1,state:"received",receipt:{receiptId:context.stepId,payload:{kind:"catalogue-presentation",presentation,application:{state:"applied"}},receivedAt:Date.now(),late:false}} as RuntimeOperationStep;
 const queries:string[]=[];
 const db={query:async(sql:string)=>{queries.push(sql);
  if(sql.includes("FROM runtime_tasks t JOIN runtime_operations"))return {rows:[{body:op,current_step_id:null}],rowCount:1};
  if(sql.includes("FROM runtime_operation_steps"))return {rows:[{}],rowCount:1};
  if(sql.includes("to_regclass"))return {rows:[]};
  if(sql.includes("FROM runtime_action_admissions"))return {rows:[{identity:"test",digest,action,context,preparation:prepared,request_digest:runtimeActionRequestDigest(context,action as any),confirmation:{kind:"explicit-ui",actionDigest:digest,requestDigest:runtimeActionRequestDigest(context,action as any)}}]};
  throw Error(sql);
 }};
 let finished=0;
 const store={readStep:async()=>step,steps:async()=>[step],transaction:async(fn:any)=>fn(db),
  finishInTransaction:async(tx:any,_id:string,_status:string,result:any,projection:any)=>{finished++;await projection(tx);op.status="complete";op.result=result;return true;}} as unknown as RuntimeOperationsStore;
 await runtimeTaskLease.run({id:op.operationId,owner:"worker",fence:1},()=>runWorkspaceMapOperation({} as any,store,op,prepared.checkpoint,new AbortController().signal,()=>{}));
 assert.equal(finished,1);assert.equal(queries.some(sql=>sql.includes("UPDATE runtime_chat_messages")||sql.includes("runtime_chat_events")),false);
 const receipt=catalogueActionDomain().receipt(op);
 assert.equal(receipt?.capability,"present_catalogue");
 assert.equal((receipt?.result as any)?.status,"rendered");assert.deepEqual((receipt!.result as any).rendering.items,presentation.items);
});
