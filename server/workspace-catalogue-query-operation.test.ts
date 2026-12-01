import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {gridSpec,cellAt,emptyFilters} from "../src/domain/spatial";
import type {RuntimeActionContext} from "./runtime-action-domain";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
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
 const coverage=async()=>({status:"ready",scopeId:action.scope.coverageScope.id,revision:action.scope.coverageScope.revision,
  cellId:summary.selection.id,gridKey:summary.selection.grid.key,summary,count:0,members:[],sourceIds:[]});
 await runWorkspaceCatalogueQueryOperation({coverage} as any,store,op,new AbortController().signal,async()=>true);
 assert.equal(finished,1);assert.equal(op.status,"complete");
 assert.equal(saved.payload.catalogue.gridCoverage.count,0);assert.deepEqual(saved.payload.catalogue.resultBatch.itemIds,[]);
 assert.equal(saved.payload.catalogue.resultBatch.taskId,op.operationId);assert.equal(saved.payload.catalogue.resultBatch.turnId,context.turnId);
 assert.equal(saved.payload.catalogue.resultBatch.batchId,context.stepId);assert.equal(saved.payload.target,undefined);
 assert.equal(queryCatalogueActionDomain().receipt(op)?.capability,"query_catalogue");
 assert.deepEqual(await buildCatalogueTargetsFromOperation(db as any,op),{});
});
