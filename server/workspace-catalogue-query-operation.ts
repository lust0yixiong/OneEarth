import {isDeepStrictEqual} from "node:util";
import type {PoolClient} from "pg";
import type {RuntimeAction,RuntimeCatalogueTarget} from "../src/domain/runtime-action";
import {cataloguePresentationTarget} from "../src/domain/catalogue-presentation";
import {readResearchRangeScope,type ResearchRangeInput} from "../src/domain/research-range";
import {hainaNeed} from "../src/domain/haina";
import type {Asset} from "../src/domain/datasets";
import type {DiscoveryResponse} from "../src/domain/types";
import {currentPaperRecords} from "./runtime-paper-publication";
import {gridCatalogueAnswer,gridCataloguePaperIds} from "./grid-catalogue-answer";
import {readGridHainaRecords} from "./runtime-turn-haina";
import {coverageForNewDirectoryAction} from "./coverage-freshness";
import {gridCatalogueBatch} from "./runtime-result-batch";
import {lockWorkspaceResearchState,readWorkspaceResearchCoverage} from "./workspace-research-state";
import {lockVerifiedActionInTransaction,runtimeActionDigest} from "./runtime-action-admission";
import type {RuntimeActionContext,RuntimeActionDomain} from "./runtime-action-domain";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import type {RuntimeServices} from "./runtime-turn";
import {TaskConflict,TaskParked,type Payload} from "./task-store";

const kind="query-catalogue";
type Input={scope:ResearchRangeInput["scope"];expectedResearchRevision:number;sourceTurnId:string;sourceBatchId:string;stepId:string;query:string};
type CatalogueResult={catalogue:DiscoveryResponse;targetRef?:string;target?:RuntimeCatalogueTarget};
function queryInput(op:RuntimeOperation):Input|undefined{
 if(op.kind!==kind)return;
 const input=op.input as unknown as Input;
 if(typeof input.stepId!=="string"||typeof input.sourceBatchId!=="string"||typeof input.sourceTurnId!=="string"||
  !readResearchRangeScope({...input.scope,conditionRevision:Math.max(1,input.expectedResearchRevision)}))return;
 return input;
}
function sourceFor(op:RuntimeOperation,input:Input,catalogue:DiscoveryResponse):RuntimeCatalogueTarget{
 return {sourceRunId:op.operationId,sourceTurnId:input.sourceTurnId,sourceBatchId:input.sourceBatchId,result:catalogue};
}
function queryResult(op:RuntimeOperation):CatalogueResult|undefined{
 const input=queryInput(op),value=op.result as CatalogueResult|undefined;
 if(!input||!value?.catalogue||value.catalogue.resultBatch?.taskId!==op.operationId||value.catalogue.resultBatch.turnId!==input.sourceTurnId||
  value.catalogue.resultBatch.conversationId!==op.conversationId||value.catalogue.resultBatch.batchId!==input.sourceBatchId)return;
 const target=sourceFor(op,input,value.catalogue);
 const drawable=cataloguePresentationTarget(value.catalogue,{runId:target.sourceRunId,conversationId:op.conversationId,turnId:target.sourceTurnId});
 return {catalogue:value.catalogue,...(drawable?{targetRef:"catalogue:"+op.operationId+":"+input.sourceBatchId,target}:{})};
}
export function queryCatalogueActionDomain():RuntimeActionDomain{
 return {capabilities:["query_catalogue"],async prepare(db,context,action){
  if(action.capability!=="query_catalogue")throw new TaskConflict("目录查询领域不受理此能力。");
  const authorized=context.catalogueQueryTargets?.[action.targetRef];
  if(!authorized||authorized.capability!=="query_catalogue"||!isDeepStrictEqual(authorized.scope,action.scope)||authorized.expectedResearchRevision!==action.expectedResearchRevision||!isDeepStrictEqual(authorized.navigationSource,action.navigationSource))
   throw new TaskConflict("目录查询不在原研究范围授权中。");
  const scope=readResearchRangeScope({...action.scope,conditionRevision:Math.max(1,action.expectedResearchRevision)});
  if(!scope)throw new TaskConflict("目录查询缺少原权威覆盖范围。");
  if(action.expectedResearchRevision!==context.frozen.researchRevision)throw new TaskConflict("目录查询与原冻结研究修订不一致。");
  if(!context.executorBinding){
   const state=await lockWorkspaceResearchState(db,context.conversationId);
   if(state.revision!==action.expectedResearchRevision)throw new TaskConflict("原研究修订已经变化，请核对目录查询范围。");
  }
  const input:Input={scope:action.scope,expectedResearchRevision:action.expectedResearchRevision,sourceTurnId:context.turnId??context.actionId,
   sourceBatchId:context.stepId,stepId:context.stepId,...(action.navigationSource?{navigationSource:action.navigationSource}:{}),query:"读取原授权范围目录："+scope.place};
  return {kind,input,checkpoint:{stepId:context.stepId},wait:{stepId:context.stepId,kind:"service",request:{scope:action.scope,sourceBatchId:context.stepId}},wakeAt:Date.now()};
 },receipt(op){
  if(op.kind!==kind||!["complete","failed","cancelled"].includes(op.status))return;
  const input=queryInput(op);if(!input)return;
  return {operationId:op.operationId,stepId:input.stepId,capability:"query_catalogue",status:op.status as "complete"|"failed"|"cancelled",result:queryResult(op)};
 }};
}

/** A pure per-operation projection avoids mutating the shared UI catalogue while
 * multiple workers read exact records. The original directory metadata is kept. */
function hainaAssets(material:Awaited<ReturnType<typeof readGridHainaRecords>>):Asset[]{
 return (material.hainaRecords??[]).map((record,index)=>{
  const n=hainaNeed(record,material.hainaCatalog?.synced??"",material.hainaCatalog?.endpoint);
  return {holding:n.holding,canonicalId:n.canonicalId,id:n.datasetId!,datasetId:n.datasetId!,productId:n.datasetId!,version:record.version,
   caseId:"haina",needIndex:index,title:n.product,type:n.type,categories:n.type.split("、"),status:n.status,fit:"海纳专区已收录",
   why:n.profile!.coverage,source:n.source,origins:["haina"],url:n.url,description:n.detail,profile:n.profile,tabs:n.tabs,card:n.card,kind:"dataset"};
 });
}
export async function runWorkspaceCatalogueQueryOperation(services:RuntimeServices,operations:RuntimeOperationsStore,op:RuntimeOperation,
 signal:AbortSignal,verify=lockVerifiedActionInTransaction):Promise<TaskParked>{
 const input=queryInput(op);if(!input)throw Error("原目录查询操作不可用。");
 const step=await operations.readStep(op.operationId,input.stepId);
 if(step?.kind!=="service"||step.state!=="waiting")return new TaskParked();
 const authorized=await operations.transaction(async db=>{const current=await operations.readInTransaction(db,op.operationId,true);return !!current&&await verify(db,current,{expectedStepId:input.stepId,allowedStates:["waiting"]});});
 if(!authorized)return new TaskParked();
 const dispatch=await operations.prepareDispatch(op.operationId,input.stepId);if(!dispatch)return new TaskParked();
 // An expired handle can be recreated from the frozen filters and publication
 // only when the original selection is independent of a candidate batch.
 const coverage=coverageForNewDirectoryAction(await readWorkspaceResearchCoverage(input.scope,services.coverage,signal,true));
 let catalogue:DiscoveryResponse;
 if(coverage.status!=="ready")catalogue={message:"原范围覆盖暂时无法核对，目录查询未取得可授权绘制的结果。",gridCoverage:coverage};
 else{
  const hainaIds=coverage.sourceIds.filter(id=>/^haina:[1-9][0-9]*$/.test(id)).slice(0,20);
  const paperIds=gridCataloguePaperIds(coverage);
  const [hainaRead,paperRead]=await Promise.allSettled([readGridHainaRecords(hainaIds,signal),paperIds.length?currentPaperRecords(paperIds,signal).then(page=>page.records):Promise.resolve([])]);
  signal.throwIfAborted();
  const material=hainaRead.status==="fulfilled"?hainaRead.value:{};
  const papers=paperRead.status==="fulfilled"?paperRead.value:[];
  const answer=gridCatalogueAnswer(coverage,"catalogue",papers,hainaAssets(material));
  const items=answer.answerNotes?.references?.flatMap(ref=>ref.kind==="asset"?[ref.id]:[])??[];
  catalogue={...answer,...material,resultBatch:gridCatalogueBatch({taskId:op.operationId,conversationId:op.conversationId,
    turnId:input.sourceTurnId,batchId:input.sourceBatchId},input.query,items,coverage.revision,coverage.sourceIds.every(id=>items.includes(id)))};
 }
 // The source owner is the real operation, never a fabricated Chat run.
 if(!catalogue.resultBatch)catalogue.resultBatch=gridCatalogueBatch({taskId:op.operationId,conversationId:op.conversationId,
   turnId:input.sourceTurnId,batchId:input.sourceBatchId},input.query,[],coverage.revision,false);
 const source=sourceFor(op,input,catalogue),target=cataloguePresentationTarget(catalogue,{runId:source.sourceRunId,conversationId:op.conversationId,turnId:source.sourceTurnId});
 const result:CatalogueResult={catalogue,...(target?{targetRef:"catalogue:"+op.operationId+":"+input.sourceBatchId,target:source}:{})};
 signal.throwIfAborted();
 await operations.transaction(async db=>{
  const current=await operations.readInTransaction(db,op.operationId,true);
  if(!current||!isDeepStrictEqual(queryInput(current),input)||!await verify(db,current,{expectedStepId:input.stepId,allowedStates:["waiting"]}))return;
  const currentStep=await operations.readStepInTransaction(db,op.operationId,input.stepId);
  if(currentStep?.state!=="waiting"||currentStep.requestId!==dispatch.requestId)return;
  const saved=await operations.receiptInTransaction(db,{operationId:op.operationId,stepId:input.stepId,kind:"service",requestId:dispatch.requestId,
   receiptId:dispatch.requestId,payload:result as unknown as Payload},{requireLease:true});
  if(saved.status!=="accepted")throw Error("原目录查询回执未获持久受理。");
  if(!await operations.finishInTransaction(db,op.operationId,coverage.status==="ready"?"complete":"failed",result as unknown as Payload))
   throw Error("原目录查询终态未能持久保存。");
 });
 return new TaskParked();
}

/** Only a completed, ledger-bound query and its exact original service receipt
 * authorize a later presentation. An arbitrary JSON result is not authority. */
export async function buildCatalogueTargetsFromOperation(db:PoolClient,op:RuntimeOperation):Promise<Record<string,RuntimeCatalogueTarget>>{
 const input=queryInput(op),result=queryResult(op);
 if(!input||op.status!=="complete"||!result?.target||!result.targetRef)return {};
 const row=(await db.query<{action:RuntimeAction;digest:string}>("SELECT action,digest FROM runtime_action_admissions WHERE operation_id=$1",[op.operationId])).rows[0];
 const step=(await db.query<{state:string;receipt:{payload:unknown;late:boolean}}>("SELECT state,receipt FROM runtime_operation_steps WHERE operation_id=$1 AND step_id=$2",[op.operationId,input.stepId])).rows[0];
 if(row?.action.capability!=="query_catalogue"||runtimeActionDigest(row.action)!==row.digest||op.input.runtimeActionDigest!==row.digest||
  !isDeepStrictEqual(row.action,op.input.runtimeAction)||step?.state!=="received"||step.receipt?.late||!isDeepStrictEqual(step.receipt.payload,op.result))return {};
 return {[result.targetRef]:result.target};
}
export async function readCatalogueOperationSource(db:PoolClient,operationId:string,conversationId:string){
 const row=(await db.query<{body:RuntimeOperation;status:RuntimeOperation["status"];result:Payload|null}>(`SELECT o.body,t.status,o.result
  FROM runtime_operations o JOIN runtime_tasks t ON t.id=o.operation_id WHERE o.operation_id=$1 AND o.body->>'conversationId'=$2`,[operationId,conversationId])).rows[0];
 if(!row)return;
 const op={...row.body,status:row.status,result:row.result??undefined};
 const targets=await buildCatalogueTargetsFromOperation(db,op);
 const target=Object.values(targets)[0];
 return target?{target,accessRunId:op.runId??op.operationId,accessHash:typeof op.input.accessHash==="string"?op.input.accessHash:undefined}:undefined;
}
