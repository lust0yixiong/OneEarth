import {provenanceForBinding} from "../src/domain/observation-source";
import {runtimeTaskLease} from "./runtime-task-lease";
import {isDeepStrictEqual} from "node:util";
import type {RuntimeAction,RuntimeObservationTarget} from "../src/domain/runtime-action";
import type {RuntimeActionContext,RuntimeActionDomain} from "./runtime-action-domain";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import {observationModelMaterials} from "./observation-artifacts";
import {executeObservationRead,type ObservationReadReceipt} from "./observation-adapter";
import {observationCheckSkill,observationSha256,validObservationEvidence} from "./observation-check-contract";
import {observationResponse} from "./runtime-observation";
import {lockVerifiedActionInTransaction,runtimeActionDigest} from "./runtime-action-admission";
import {TaskConflict,TaskParked} from "./task-store";
import {AgUiInputError} from "./ag-ui-input";

export const workspaceObservationOperationKind="read-observation";

export async function buildObservationTargets(body:RuntimeTurnInput){
 const selected=body.context.attachedScope?.filter(item=>item.kind==="observation")??[];
 const targets:Record<string,RuntimeObservationTarget>={};
 if(!selected.length)return targets;
 const grants=await observationModelMaterials().catch(()=>[]);
 for(const attachment of selected){
  const grant=grants.find(item=>item.artifactId===attachment.artifactId&&item.version===attachment.version);
  if(!grant||!grant.variables.length||!observationSha256(grant.sha256))throw new AgUiInputError(
   "所选观测文件的原版本或模型读取权限无法核对，请重新选择。",422,"EXECUTOR_OBSERVATION_ATTACHMENT_UNAUTHORIZED");
  for(const variable of grant.variables){
   const target={artifactId:grant.artifactId,version:grant.version,variable,title:grant.title,sha256:grant.sha256,allowedVariables:[...grant.variables],...(grant.sourceBinding?{sourceBinding:grant.sourceBinding}:{})};
   const targetRef="observation:"+runtimeActionDigest({conversationId:body.conversationId,artifactId:grant.artifactId,version:grant.version,variable});
   targets[targetRef]=target;
  }
 }
 return targets;
}

export function publicObservationTargets(targets:Record<string,RuntimeObservationTarget>){
 return Object.fromEntries(Object.entries(targets).map(([ref,{sha256:_digest,sourceBinding:_source,...target}])=>[ref,target]));
}

async function stillGranted(target:RuntimeObservationTarget){
 return (await observationModelMaterials().catch(()=>[])).some(item=>item.artifactId===target.artifactId&&item.version===target.version&&
  item.sha256===target.sha256&&item.variables.includes(target.variable)&&isDeepStrictEqual([...item.variables].sort(),[...target.allowedVariables].sort())&&isDeepStrictEqual(item.sourceBinding,target.sourceBinding));
}

export class ObservationAuthorizationChanged extends TaskConflict {
 readonly code="EXECUTOR_OBSERVATION_AUTHORIZATION_CHANGED";
 constructor(){super("原观测文件、版本或模型读取权限已变化；原读据保留，未继续向模型投递。");}
}
export async function assertObservationContextGranted(context:RuntimeActionContext){
 for(const target of [...Object.values(context.observationTargets??{}),...(context.observationHistory??[]).map(item=>item.target)])if(!await stillGranted(target))throw new ObservationAuthorizationChanged();
}

type ObservationOperationInput={stepId:string;target:RuntimeObservationTarget};
function observationInput(op:RuntimeOperation):ObservationOperationInput|undefined{
 if(op.kind!==workspaceObservationOperationKind)return;
 const input=op.input as Partial<ObservationOperationInput>;
 if(typeof input.stepId==="string"&&input.target&&observationSha256(input.target.sha256)&&Array.isArray(input.target.allowedVariables)&&input.target.allowedVariables.includes(input.target.variable))return {stepId:input.stepId,target:input.target};
}
function observationEvidence(op:RuntimeOperation){
 const input=observationInput(op),evidence=op.result?.evidence;
 if(!input||op.result?.status!=="read"||!validObservationEvidence(evidence))return;
 const target=input.target;
 if(evidence.artifactId===target.artifactId&&evidence.version===target.version&&
  evidence.variable===target.variable&&evidence.sha256===target.sha256&&isDeepStrictEqual(evidence.artifactSource,provenanceForBinding(target.sourceBinding)))return evidence;
}

export function observationActionDomain():RuntimeActionDomain{
 return {capabilities:["read_observation"],async prepare(_db,context,action){
  if(action.capability!=="read_observation"||!context.body?.context.attachedScope?.some(item=>item.kind==="observation"&&item.artifactId===action.target.artifactId&&item.version===action.target.version)||!isDeepStrictEqual(context.observationTargets?.[action.targetRef],action.target)||
   !await stillGranted(action.target))throw new TaskConflict("所选观测原文件、变量或版本已失去读取授权。");
  const input={stepId:context.stepId,target:action.target};
  return {kind:workspaceObservationOperationKind,input,checkpoint:{stepId:context.stepId},
   wait:{stepId:context.stepId,kind:"service",request:{target:action.target}},wakeAt:Date.now()};
 },receipt(op){
  if(!["complete","failed","cancelled"].includes(op.status))return;
  const input=observationInput(op);if(!input)return;
  const evidence=observationEvidence(op),unconfirmed=op.status==="complete"&&!evidence;
  return {operationId:op.operationId,stepId:input.stepId,capability:"read_observation",status:unconfirmed?"failed":op.status as "complete"|"failed"|"cancelled",
   result:{...(evidence?{evidence}:{}),status:unconfirmed?"failed":String(op.result?.status??op.status),...(unconfirmed?{reason:"original_receipt_unconfirmed"}:typeof op.result?.reason==="string"?{reason:op.result.reason}:{})}};
 }};
}

export function workspaceObservationHistoryReference(history:RuntimeObservationHistory){
 const evidence=history.evidence;
 const check={skill:observationCheckSkill as typeof observationCheckSkill,purpose:"describe" as const,artifactId:evidence.artifactId,version:evidence.version,variable:evidence.variable};
 return observationResponse({status:"verified",evidence},check,0,"archive").result.answerNotes?.references?.[0];
}

export function workspaceObservationReference(op:RuntimeOperation){
 if(op.status!=="complete")return;
 const evidence=observationEvidence(op);
 if(!evidence)return;
 const check={skill:observationCheckSkill as typeof observationCheckSkill,purpose:"describe" as const,artifactId:evidence.artifactId,version:evidence.version,variable:evidence.variable};
 return observationResponse({status:"verified",evidence},check,0).result.answerNotes?.references?.[0];
}

export async function runWorkspaceObservationOperation(operations:RuntimeOperationsStore,operation:RuntimeOperation,signal:AbortSignal){
 const input=observationInput(operation);
 if(!input)throw Error("原观测操作不可用。");
 const {stepId,target}=input,operationId=operation.operationId;
 const verified=await operations.transaction(async db=>{
  const current=await operations.readInTransaction(db,operationId,true);
  return !!current&&await lockVerifiedActionInTransaction(db,current,{expectedStepId:stepId,allowedStates:["waiting"]});
 });
 if(!verified)return new TaskParked();
 const dispatch=await operations.prepareDispatch(operationId,stepId);
 if(!dispatch)return new TaskParked();
 const registry=process.env.ONEEARTH_SKILL_REGISTRY;
 let result:ObservationReadReceipt={status:"failed",reason:"authorization_changed"};
 if(registry&&await stillGranted(target)){
  const {artifactId,version,variable}=target;
  try{
   result=await executeObservationRead({artifactId,version,variable},registry,target.sha256,dispatch.requestId,signal,async()=>{},true);
  }catch(error){
   signal.throwIfAborted();
   result={status:"failed",reason:"reader_unavailable"};
  }
 }
 if(result.status==="read"&&!isDeepStrictEqual(result.evidence.artifactSource,provenanceForBinding(target.sourceBinding)))result={status:"failed",reason:"authorization_changed"};
 const retained=result;
 await runtimeTaskLease.run(undefined,()=>operations.transaction(async db=>{
  const current=await operations.readInTransaction(db,operationId,true);
  const step=await operations.readStepInTransaction(db,operationId,stepId);
  if(!current||!["cancelled","failed","complete"].includes(current.status)||!isDeepStrictEqual(current.input,operation.input)||
   !isDeepStrictEqual(observationInput(current),input)||step?.requestId!==dispatch.requestId)return;
  await operations.receiptInTransaction(db,{operationId,stepId,kind:"service",requestId:dispatch.requestId,
   receiptId:dispatch.requestId,payload:retained},{wake:false});
 }));
 signal.throwIfAborted();
 await operations.transaction(async db=>{
  const current=await operations.readInTransaction(db,operationId,true);
  if(!current||!isDeepStrictEqual(observationInput(current),input)||
   !await lockVerifiedActionInTransaction(db,current,{expectedStepId:stepId,allowedStates:["waiting"]}))return;
  const step=await operations.readStepInTransaction(db,operationId,stepId);
  if(step?.requestId!==dispatch.requestId)return;
  if(result.status==="read"&&(!await stillGranted(target)||!isDeepStrictEqual(result.evidence.artifactSource,provenanceForBinding(target.sourceBinding))))result={status:"failed",reason:"authorization_changed"};
  signal.throwIfAborted();
  const saved=await operations.receiptInTransaction(db,{operationId,stepId,kind:"service",requestId:dispatch.requestId,
   receiptId:dispatch.requestId,payload:retained},{requireLease:true});
  if(saved.status!=="accepted")throw Error("原观测读取回执未获持久受理。");
  if(!await operations.finishInTransaction(db,operationId,result.status==="read"?"complete":"failed",result))
   throw Error("无法保存原观测操作终态。");
 });
 return new TaskParked();
}

export type RuntimeObservationHistory={sourceRunId:string;sourceTurnId:string;operationId?:string;stepId?:string;target:RuntimeObservationTarget;evidence:import("./observation-check-contract").ObservationEvidence};
/** Reuse only authenticated original structured receipts, never Chat prose. */
export async function bindObservationHistory(operations:RuntimeOperationsStore,tasks:import("./task-store").TaskStore,
 body:RuntimeTurnInput,reference:import("../src/domain/workspace-discovery").WorkspaceDiscoveryRunReference|undefined):Promise<RuntimeObservationHistory[]>{
 if(!reference)return [];
 const {readExecutorAuthority,equalExecutorKey}=await import("./executor-run-authority");
 const parent=await tasks.get(reference.runId);
 if(!parent||!["complete","failed","cancelled"].includes(parent.status))throw new TaskConflict("原观测轮尚无可核对的已保存读据。");
 const original=JSON.parse(parent.body) as RuntimeTurnInput;
 const authority=await operations.transaction(db=>readExecutorAuthority(db,reference.runId));
 if(original.conversationId!==body.conversationId||!authority||authority.conversation_id!==body.conversationId||authority.turn_id!==original.turnId||!equalExecutorKey(authority.access_hash,reference.accessKey))throw new TaskConflict("原观测轮、会话或访问权限无法核对。");
 const binding=original.serverRuntimeAction?.binding;
 let owned:RuntimeOperation[]=[],inherited:RuntimeObservationHistory[]=[];
 if(binding){
  owned=await operations.transaction(async db=>{
   const session=(await db.query<{binding:unknown;context:RuntimeActionContext}>("SELECT binding,context FROM runtime_action_sessions WHERE session_id=$1",[binding.sessionId])).rows[0];
   if(!session||!isDeepStrictEqual(session.binding,binding)||!isDeepStrictEqual(session.context,original.serverRuntimeAction?.context))throw new TaskConflict("原观测执行器会话无法核对。");
   const origin=await readExecutorAuthority(db,binding.originRunId);
   if(!origin||origin.conversation_id!==body.conversationId||origin.turn_id!==binding.originTurnId||origin.access_hash!==session.context.accessHash)throw new TaskConflict("原观测会话的授权归属无法核对。");
   inherited=session.context.observationHistory??[];
   const rows=(await db.query<{operation_id:string}>("SELECT operation_id FROM runtime_action_admissions WHERE context#>>'{executorBinding,sessionId}'=$1",[binding.sessionId])).rows;
   const all:RuntimeOperation[]=[];for(const row of rows){const op=await operations.readInTransaction(db,row.operation_id);if(op)all.push(op);}return all;
  });
 }
 const inheritedByOperation=new Map(inherited.filter(item=>item.operationId).map(item=>[item.operationId!,item]));
 for(const operationId of inheritedByOperation.keys())if(!owned.some(op=>op.operationId===operationId)){
  const op=await operations.read(operationId);if(!op)throw new TaskConflict("原继承观测操作无法核对。");owned.push(op);
 }
 const history:RuntimeObservationHistory[]=[];
 for(const op of owned.filter(op=>op.kind===workspaceObservationOperationKind&&op.status==="complete")){
  const input=observationInput(op),evidence=observationEvidence(op);if(!input||!evidence||!binding)continue;
  const row=await operations.transaction(async db=>(await db.query<{action:RuntimeAction;context:RuntimeActionContext;digest:string;preparation:{input:Record<string,unknown>}}>("SELECT action,context,digest,preparation FROM runtime_action_admissions WHERE operation_id=$1",[op.operationId])).rows[0]);
  const inheritedFact=inheritedByOperation.get(op.operationId),owner=inheritedFact?row?.context.executorBinding:binding;
  const sourceAuthority=op.runId?await operations.transaction(db=>readExecutorAuthority(db,op.runId!)):undefined;
  if(!row||!owner||!sourceAuthority||sourceAuthority.conversation_id!==body.conversationId||sourceAuthority.turn_id!==op.turnId||sourceAuthority.access_hash!==op.input.accessHash||owner.conversationId!==body.conversationId||row.context.conversationId!==body.conversationId||row.action.capability!=="read_observation"||op.conversationId!==body.conversationId||op.runId!==owner.originRunId||op.turnId!==owner.originTurnId||
   op.input.executorSessionId!==owner.sessionId||row.context.executorBinding?.sessionId!==owner.sessionId||row.context.accessHash!==op.input.accessHash||
   row.digest!==runtimeActionDigest(row.action)||op.input.runtimeActionDigest!==row.digest||!isDeepStrictEqual(op.input.runtimeAction,row.action)||
   !isDeepStrictEqual(row.action.target,input.target)||!isDeepStrictEqual(row.context.observationTargets?.[row.action.targetRef],input.target)||
   !isDeepStrictEqual(row.preparation.input.target,input.target)||row.preparation.input.stepId!==input.stepId)throw new TaskConflict("原观测受理事实无法核对。");
  const step=await operations.readStep(op.operationId,input.stepId);
  if(step?.kind!=="service"||step.state!=="received"||step.receipt?.late||!step.requestId||step.receipt?.receiptId!==step.requestId||
   !isDeepStrictEqual(step.request.target,input.target)||step.receipt.payload.status!=="read"||!isDeepStrictEqual(step.receipt.payload.evidence,evidence))throw new TaskConflict("原观测步骤读据无法核对。");
  if(inheritedFact&&(inheritedFact.sourceRunId!==op.runId||inheritedFact.sourceTurnId!==op.turnId||inheritedFact.stepId!==input.stepId||!isDeepStrictEqual(inheritedFact.target,input.target)||!isDeepStrictEqual(inheritedFact.evidence,evidence)))throw new TaskConflict("原继承观测读据已变化。");
  if(!await stillGranted(input.target))throw new ObservationAuthorizationChanged();
  history.push({sourceRunId:op.runId!,sourceTurnId:op.turnId!,operationId:op.operationId,stepId:input.stepId,target:input.target,evidence});
 }
 // Legacy records with no original operation can be reused only when their
 // persisted permission snapshot supplies the original full grant as well.
 if(!binding){
  const saved=(await tasks.terminal(reference.runId))?.result as {observationCheckResult?:{status?:string;evidence?:unknown}}|undefined;
  const evidence=saved?.observationCheckResult?.status==="verified"?saved.observationCheckResult.evidence:undefined;
  if(validObservationEvidence(evidence)){
   const materials=((await tasks.step?.(reference.runId))?.materials??[]) as import("./observation-artifacts").PinnedObservationMaterial[];
   const grant=materials.find(item=>item.artifactId===evidence.artifactId&&item.version===evidence.version&&item.sha256===evidence.sha256&&item.variables.includes(evidence.variable));
   if(!grant)throw new TaskConflict("旧观测记录缺少原授权快照，请重新附加原件核对。");
   const target:RuntimeObservationTarget={artifactId:grant.artifactId,version:grant.version,variable:evidence.variable,title:grant.title,sha256:grant.sha256,allowedVariables:grant.variables,...(grant.sourceBinding?{sourceBinding:grant.sourceBinding}:{})};
   if(!await stillGranted(target)||!isDeepStrictEqual(evidence.artifactSource,provenanceForBinding(target.sourceBinding)))throw new ObservationAuthorizationChanged();
   history.push({sourceRunId:reference.runId,sourceTurnId:original.turnId,target,evidence});
  }
 }
 return history.slice(0,20);
}
