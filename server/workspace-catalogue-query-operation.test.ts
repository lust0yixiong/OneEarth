import assert from "node:assert/strict";
import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {gridSpec,cellAt,emptyFilters} from "../src/domain/spatial";
import {cataloguePresentationTarget} from "../src/domain/catalogue-presentation";
import type {DiscoveryResponse} from "../src/domain/types";
import {runtimeActionDigest} from "./runtime-action-admission";
import type {RuntimeActionContext} from "./runtime-action-domain";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import {spatialCoverageClient} from "./spatial-coverage-client";
import {queryCatalogueActionDomain,runWorkspaceCatalogueQueryOperation,buildCatalogueTargetsFromOperation} from "./workspace-catalogue-query-operation";

function fixture(){
 const grid=gridSpec("h3",2),point:[number,number]=[105,25],selection={id:cellAt(point,grid),grid,point};
 const summary={selection,filters:emptyFilters(),caseId:null,layer:"all" as const,metric:"products" as const,candidateCount:null,candidateIdentity:null};
 const scope={kind:"grid" as const,place:"明确授权范围",selection,coverageScope:{id:randomUUID(),revision:"a".repeat(64),summary}};
 const context:RuntimeActionContext={operationId:randomUUID(),stepId:randomUUID(),conversationId:randomUUID(),actionId:randomUUID(),turnId:randomUUID(),accessHash:"b".repeat(64),confirmed:true,frozen:{researchRevision:0},
  catalogueQueryTargets:{original:{capability:"query_catalogue",scope,expectedResearchRevision:0}}};
 const action={capability:"query_catalogue" as const,targetRef:"original",scope,expectedResearchRevision:0};
 const db={query:async()=>({rows:[]})};
 return {context,action,db,summary};
}
test("read catalogue accepts only the exact server-granted scope, never an arbitrary model selection",async()=>{
 const {context,action,db}=fixture();
 const domain=queryCatalogueActionDomain();
 const prepared=await domain.prepare(db as any,context,action);
 assert.equal(prepared.kind,"query-catalogue");assert.equal(prepared.wait.kind,"service");
 assert.equal(prepared.input.sourceBatchId,context.stepId);assert.equal(prepared.input.sourceTurnId,context.turnId);
 const altered=structuredClone(action);altered.scope.place="模型自选范围";
 await assert.rejects(domain.prepare(db as any,context,altered),/原研究范围授权/u);
 await assert.rejects(domain.prepare(db as any,{...context,catalogueQueryTargets:{}},action),/原研究范围授权/u);
});
test("a frozen executor's read scope survives a later UI revision without inheriting the new scope",async()=>{
 const {context,action}=fixture();
 context.executorBinding={version:2} as any;
 const prepared=await queryCatalogueActionDomain().prepare({query:async()=>{throw Error("must not read newer UI state");}} as any,context,action);
 assert.deepEqual(prepared.input.scope,action.scope);
});
test("a true zero catalogue remains a complete original query receipt with no fabricated rendering target",async()=>{
 const {context,action,db,summary}=fixture();
 const prepared=await queryCatalogueActionDomain().prepare(db as any,context,action);
 const op={type:"workspace-operation",operationId:context.operationId,conversationId:context.conversationId,runId:randomUUID(),turnId:context.turnId,
  kind:prepared.kind,input:prepared.input,status:"running",currentStepId:context.stepId} as RuntimeOperation;
 let saved:any,finished=0;
 const store={readStep:async()=>({...prepared.wait,state:"waiting",requestId:context.stepId}),prepareDispatch:async()=>({requestId:context.stepId}),
  readInTransaction:async()=>op,readStepInTransaction:async()=>({...prepared.wait,state:"waiting",requestId:context.stepId}),transaction:async(fn:any)=>fn(db),
  receiptInTransaction:async(_db:any,receipt:any)=>{saved=receipt;return {status:"accepted"};},
  finishInTransaction:async(_db:any,_id:string,status:string,result:any)=>{finished++;op.status=status as any;op.result=result;return true;}} as unknown as RuntimeOperationsStore;
 const coverage=async()=>({status:"ready",watermark:coverageWatermarkFixture(action.scope.coverageScope.revision),scopeId:action.scope.coverageScope.id,revision:action.scope.coverageScope.revision,
  cellId:summary.selection.id,gridKey:summary.selection.grid.key,summary,count:0,members:[],sourceIds:[]});
 await runWorkspaceCatalogueQueryOperation({coverage} as any,store,op,new AbortController().signal,async()=>true);
 assert.equal(finished,1);assert.equal(op.status,"complete");
 assert.equal(saved.payload.catalogue.gridCoverage.count,0);assert.deepEqual(saved.payload.catalogue.resultBatch.itemIds,[]);
 assert.equal(saved.payload.catalogue.resultBatch.taskId,op.operationId);assert.equal(saved.payload.catalogue.resultBatch.turnId,context.turnId);
 assert.equal(saved.payload.catalogue.resultBatch.batchId,context.stepId);assert.equal(saved.payload.target,undefined);
 assert.equal(queryCatalogueActionDomain().receipt(op)?.capability,"query_catalogue");
 assert.deepEqual(await buildCatalogueTargetsFromOperation(db as any,op),{});
});

for(const scenario of ["same publication","new publication","changed filters","candidate batch","lagging_history","lagging_published","unknown","missing watermark","incompatible watermark"] as const){
 test("an expired catalogue handle respects its original authority when there is "+scenario,async t=>{
  const {context,action,summary}=fixture();
  summary.filters.source="haina";
  summary.filters.period=[2019,2021];
  if(scenario==="candidate batch")Object.assign(summary,{candidateCount:1,candidateIdentity:"f".repeat(64)});
  const {id,revision}=action.scope.coverageScope,newScopeId=randomUUID();
  const record={id:1825232,name:"Original directory item",description:"Fixed catalogue metadata",provider:"Fixture",source:"Fixture",
   version:"original-v1",license:"Public",access:"Public",labels:[],card:{tags:[]}};
  const recordId="haina:"+record.id;
  const reads:string[]=[],requests:string[]=[];
  let receipt:Parameters<RuntimeOperationsStore["receiptInTransaction"]>[1]|undefined;
  const digest=runtimeActionDigest(action);
  const db={query:async(sql:string)=>{
   if(sql.includes("runtime_action_admissions"))return {rows:[{action,digest}]};
   if(sql.includes("runtime_operation_steps"))return {rows:[{state:"received",receipt:{payload:receipt?.payload,late:false}}]};
   return {rows:[]};
  }};
  const prepared=await queryCatalogueActionDomain().prepare(db as any,context,action);
  const op={type:"workspace-operation",operationId:context.operationId,conversationId:context.conversationId,
   runId:randomUUID(),turnId:context.turnId,kind:prepared.kind,input:{...prepared.input,runtimeAction:action,runtimeActionDigest:digest},
   status:"running",currentStepId:context.stepId} as RuntimeOperation;
  const waiting={...prepared.wait,state:"waiting",requestId:context.stepId};
  const store={readStep:async()=>waiting,prepareDispatch:async()=>({requestId:context.stepId}),
   readInTransaction:async()=>op,readStepInTransaction:async()=>waiting,transaction:async(fn:(value:typeof db)=>Promise<unknown>)=>fn(db),
   receiptInTransaction:async(_db:unknown,value:typeof receipt)=>{receipt=value;return {status:"accepted"};},
   finishInTransaction:async(_db:unknown,_id:string,status:RuntimeOperation["status"],result:RuntimeOperation["result"])=>{
    op.status=status;op.result=result;return true;
   }} as unknown as RuntimeOperationsStore;
  t.mock.method(globalThis,"fetch",async (url:URL,init:RequestInit)=>{
   const input=JSON.parse(init.body as string);
   requests.push(url.pathname);
   if(url.pathname==="/api/coverage/cells"){
    assert.equal(input.revision,revision);
    assert.deepEqual(input.cells,[summary.selection.id]);
    reads.push(input.id);
    const watermark=scenario==="missing watermark"?undefined:scenario==="incompatible watermark"?{...coverageWatermarkFixture(revision),version:2}:
     coverageWatermarkFixture(revision,scenario==="lagging_history"||scenario==="lagging_published"||scenario==="unknown"?scenario:"current");
    return input.id===id?Response.json({}, {status:410}):Response.json({revision,watermark,scope:summary,ready:[summary.selection.id],
     cells:[[summary.selection.id,1]],members:[[summary.selection.id,["fixture-product"]]],sourceIds:[[summary.selection.id,[recordId]]]});
   }
   if(url.pathname==="/api/coverage/scopes"){
    assert.deepEqual(input,{revision,filters:summary.filters,selection:summary.selection,batch:null});
    if(scenario==="new publication")return Response.json({revision:"c".repeat(64)}, {status:409});
    const scope=scenario==="changed filters"?{...summary,filters:{...summary.filters,source:"paper"}}:summary;
    return Response.json({id:newScopeId,revision,scope});
   }
   assert.equal(url.pathname,"/message:send");
   assert.deepEqual(input.message.parts,[{data:{kind:"oneearth.haina.catalog.query.v1",input:{cursor:record.id-1,limit:1}}}]);
   const value={records:[record],total:1,areaId:"fixture",synced:"2026-11-20T00:00:00Z",endpoint:"https://example.org/catalogue",
    warning:"",complete:true,nextCursor:null,refreshing:false};
   return Response.json({message:{messageId:randomUUID(),contextId:"fixture",role:"ROLE_AGENT",
    parts:[{data:{kind:"oneearth.haina.catalog.result.v1",value}}]}});
  });
  // This fetch mock resolves paths only. No live spatial endpoint is part of this test.
  await runWorkspaceCatalogueQueryOperation({coverage:spatialCoverageClient("fixture://spatial")} as any,store,op,new AbortController().signal,async()=>true);
  const {catalogue}=op.result as {catalogue:DiscoveryResponse};
  assert.deepEqual(receipt?.payload,op.result);
  assert.deepEqual(op.input.scope,action.scope);
  assert.equal(catalogue.resultBatch?.batchId,context.stepId);
  assert.equal(catalogue.resultBatch?.taskId,op.operationId);
  assert.equal(catalogue.resultBatch?.turnId,context.turnId);
  assert.equal(catalogue.resultBatch?.conversationId,context.conversationId);
  const fromReceipt=await buildCatalogueTargetsFromOperation(db as any,op);
  if(scenario==="same publication"||scenario==="lagging_history"){
   assert.deepEqual(requests,["/api/coverage/cells","/api/coverage/scopes","/api/coverage/cells","/message:send"]);
   assert.deepEqual(reads,[id,newScopeId]);
   assert.equal(op.status,"complete");
   assert.equal(catalogue.gridCoverage?.status,"ready");
   assert.equal(catalogue.gridCoverage.revision,revision);
   assert.deepEqual(catalogue.resultBatch?.itemIds,[recordId]);
   const [target]=Object.values(fromReceipt);
   assert.equal(target.sourceRunId,op.operationId);
   assert.equal(target.sourceBatchId,context.stepId);
   assert.deepEqual(cataloguePresentationTarget(target.result,{runId:target.sourceRunId,conversationId:op.conversationId,turnId:target.sourceTurnId})?.items,
    [{datasetId:recordId,version:record.version}]);
  }else{
   const watermarked=scenario==="lagging_published"||scenario==="unknown"||scenario==="missing watermark"||scenario==="incompatible watermark";
   assert.deepEqual(requests,scenario==="candidate batch"?["/api/coverage/cells"]:watermarked?["/api/coverage/cells","/api/coverage/scopes","/api/coverage/cells"]:["/api/coverage/cells","/api/coverage/scopes"]);
   assert.deepEqual(reads,watermarked?[id,newScopeId]:[id]);
   if(watermarked){assert.equal(catalogue.gridCoverage?.status,"unknown");assert.equal(catalogue.resultBatch?.status,"partial");}
   assert.equal(op.status,"failed");
   assert.deepEqual(fromReceipt,{});
  }
 });
}
