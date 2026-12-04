import {observationDeliveryView} from "./observation-delivery";
import {runtimeActionDigest,runtimeActionRequestDigest} from "./runtime-action-admission";
import {readMapApplicationInTransaction,readControlApplicationInTransaction} from "./workspace-map-application";
import {isDeepStrictEqual} from "node:util";
import type {Router} from "express";
import type {PoolClient} from "pg";
import {readExecutorAuthority,equalExecutorKey} from "./executor-run-authority";
import type {ExecutorBinding,RuntimeActionContext,OperationPreparation} from "./runtime-action-domain";
import type {RuntimeAction} from "../src/domain/runtime-action";
import {workspaceResearchStateFromOperation} from "./workspace-research-operation";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {readWorkspaceEffectReceipt} from "../src/domain/workspace-action-effect";
import type {RuntimeOperationStep} from "./runtime-operations";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import type {RuntimeActionLoop} from "./runtime-action-loop";
import {workspaceIdPattern,readWorkspaceResearchAction,readWorkspaceResearchState} from "../src/domain/workspace-research-state";
import {validWorkspaceDiscoveryKey,workspaceDiscoveryAccessHeader,readWorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import type {RuntimeOperationInventoryItem,RuntimeOperationInventoryStep} from "../src/domain/runtime-action-inventory";
import {readAgUiInterrupt} from "./postgres-ag-ui-interrupt";
import {modelSafeText,modelSafeValue} from "./model-context-safety";
import {runtimeActionModelReceipt} from "./runtime-action-executor";
import {cancelledWorkspaceDiscoveryReceipt} from "./workspace-discovery-cancellation";

const id=(value:unknown):value is string=>typeof value==="string"&&workspaceIdPattern.test(value);
const privateKeys=new Set(["input","body","context","checkpoint","config","binding","request","requestId","owner","accessHash","accessKey","access_hash","pageHash","pageToken","claimParentHash","authorization","api_key","secret"]);
/** Public domain facts only; transport configuration and bearer material never
 * become the generic operation status API. Original private facts stay stored. */
function safe(value:unknown):any{
 if(typeof value==="string")return modelSafeText(value).replace(/https?:\/\/(?:localhost|[^/\s]*\.local|127\.[\d.]+|10\.[\d.]+|192\.168\.[\d.]+|172\.(?:1[6-9]|2\d|3[01])\.[\d.]+|169\.254\.[\d.]+|\[::1\])(?=[:/\s"\\]|$)[^\s"<>]*/giu,"[internal locator]");
 if(Array.isArray(value))return value.map(safe);
 if(value&&typeof value==="object")return Object.fromEntries(Object.entries(value).filter(([key])=>!privateKeys.has(key)&&!["runTrace","conversationEvidence","conversationAssertionEvidence"].includes(key)).map(([key,item])=>[key,safe(item)]));
 return value;
}
function stepFacts(op:RuntimeOperation,step:RuntimeOperationStep):Record<string,unknown>{
 const raw=step.receipt?.payload??{};
 if(step.kind==="human")return safe({approved:raw.approved,runId:raw.runId,humanResponse:raw.humanResponse});
 if(step.kind==="browser")return safe(readWorkspaceEffectReceipt(raw)??{});
 if(op.kind==="discover-materials")return safe({batchId:raw.batchId,channels:raw.channels,diagnostic:raw.diagnostic,truncated:raw.truncated,
  ...(op.input.searchScope==="discovery-managed"&&raw.webResearch?{webResearch:raw.webResearch}:{})});
 if(op.kind==="research-web")return safe({webResearch:raw.webResearch});
 if(op.kind==="query-catalogue")return safe({catalogue:raw.catalogue,targetRef:raw.targetRef});
 if(op.kind==="workspace-research-range")return safe({workspaceResearchDecision:raw.workspaceResearchDecision,beforeRevision:raw.beforeRevision,beforeActionId:raw.beforeActionId,actionId:raw.actionId,operationId:raw.operationId,stepId:raw.stepId});
 if(op.kind==="workspace-map")return safe({result:raw.result,resolution:raw.resolution,error:raw.error,code:raw.code});
 return {};
}
async function authorizedSession(db:PoolClient,runId:string,key:unknown){
 if(!id(runId)||!validWorkspaceDiscoveryKey(key))return;
 const row=(await db.query<{body:string;thread_id:string;turn_id:string}>(`SELECT m.body,a.thread_id,a.turn_id FROM runtime_chat_messages m JOIN runtime_agui_runs a ON a.id=m.id WHERE m.id=$1`,[runId])).rows[0];
 if(!row)return;
 let body:RuntimeTurnInput;try{body=JSON.parse(row.body) as RuntimeTurnInput;}catch{return;}
 const data=body.serverRuntimeAction;
 if(!data||row.thread_id!==body.conversationId||row.turn_id!==body.turnId)return;
 const authority=await readExecutorAuthority(db,runId);
 if(!authority||authority.conversation_id!==row.thread_id||authority.turn_id!==row.turn_id||!equalExecutorKey(authority.access_hash,key))return;
 const session=(await db.query<{binding:ExecutorBinding;context:RuntimeActionContext}>("SELECT binding,context FROM runtime_action_sessions WHERE session_id=$1",[data.binding.sessionId])).rows[0];
 if(!session||!isDeepStrictEqual(session.binding,data.binding)||!isDeepStrictEqual(session.context,data.context)||session.binding.conversationId!==row.thread_id)return;
 if(runId===session.binding.originRunId){if(body.turnId!==session.binding.originTurnId||session.context.accessHash!==authority.access_hash)return;}
 else{
  // A matching body pointer is insufficient: only a real single claim of a
  // same-session original card grants a human child the session inventory.
  const parent=(await db.query<{body:string;thread_id:string;resolution:string}>(`SELECT m.body,i.thread_id,i.resolution FROM runtime_agui_interrupts i JOIN runtime_chat_messages m ON m.id=i.id WHERE i.consumed_by=$1`,[runId])).rows;
  if(parent.length!==1||parent[0].thread_id!==row.thread_id||!["resolved","cancelled"].includes(parent[0].resolution))return;
  let original:RuntimeTurnInput;try{original=JSON.parse(parent[0].body) as RuntimeTurnInput;}catch{return;}
  if(!isDeepStrictEqual(original.serverRuntimeAction?.binding,session.binding))return;
 }
 const budget=(await db.query<{owner_id:string}>("SELECT owner_id FROM runtime_model_budget_owners WHERE execution_task_id=$1",[runId])).rows[0];
 if(budget?.owner_id!==session.binding.budgetOwnerId)return;
 return {body,session};
}
type InventoryAdmission={operation_id:string;context:RuntimeActionContext;action:RuntimeAction;digest:string;request_digest:string;preparation:OperationPreparation};
/** These fields attest original admitted facts; they do not grant a new scope or write. */
function originalAdmission(op:RuntimeOperation,row:InventoryAdmission|undefined):row is InventoryAdmission{
 if(!row)return false;
 const context=row.context,binding=context.executorBinding;
 return row.preparation?.kind===op.kind&&row.operation_id===op.operationId&&context.operationId===op.operationId&&context.conversationId===op.conversationId&&
  context.originRunId===op.runId&&context.turnId===op.turnId&&!!binding&&binding.originRunId===op.runId&&binding.originTurnId===op.turnId&&
  binding.conversationId===op.conversationId&&binding.sessionId===op.input.executorSessionId&&context.accessHash===op.input.accessHash&&
  id(context.actionId)&&id(context.stepId)&&row.digest===op.input.runtimeActionDigest&&runtimeActionDigest(row.action)===row.digest&&
  isDeepStrictEqual(row.action,op.input.runtimeAction)&&row.request_digest===runtimeActionRequestDigest(context,row.action)&&!!row.preparation?.input&&
  Object.entries(row.preparation.input).every(([key,value])=>isDeepStrictEqual(op.input[key],value));
}
async function researchTransition(db:PoolClient,op:RuntimeOperation,row:InventoryAdmission|undefined,steps:RuntimeOperationInventoryStep[]){
 if(op.kind!=="workspace-research-range"||!originalAdmission(op,row))return;
 const action=readWorkspaceResearchAction(op.input.workspaceResearchAction),before=readWorkspaceResearchState(op.input.beforeState,op.conversationId);
 if(!action||!before||row.context.actionId!==action.actionId||row.context.frozen?.researchRevision!==before.revision||
  action.expectedRevision!==before.revision||op.input.stepId!==row.context.stepId||row.preparation.wait.kind!=="service"||
  row.preparation.wait.stepId!==row.context.stepId||row.preparation.wait.request.actionId!==action.actionId)return;
 const proposal=row.action;
 if(proposal.capability!=="adopt_research_range"&&proposal.capability!=="clear_research_range"||proposal.expectedRevision!==before.revision||
  (proposal.capability==="adopt_research_range"?action.kind!=="adopt-research-range"||!isDeepStrictEqual(proposal.range,action.range):action.kind!=="clear-research-range"))return;
 const target=row.context.rangeTargets?.[proposal.targetRef];
 if(!target||target.capability!==proposal.capability||target.expectedRevision!==before.revision||target.targetActionId!==before.actionId||
  proposal.capability==="adopt_research_range"&&!isDeepStrictEqual(target.range,proposal.range))return;
 const result=op.result,step=steps.find(value=>value.stepId===row.context.stepId);
 if(!result||result.operationId!==op.operationId||result.stepId!==row.context.stepId||result.actionId!==action.actionId||
  result.beforeRevision!==before.revision||result.beforeActionId!==before.actionId||step?.kind!=="service"||step.state!=="received"||!step.receipt||step.receipt.late)return;
 const decision=result.workspaceResearchDecision as {status?:unknown;state?:unknown}|undefined;
 if(decision?.status!==200||!readWorkspaceResearchState(decision.state,op.conversationId))return;
 const original=await workspaceResearchStateFromOperation(db,op),state=readWorkspaceResearchState(original,op.conversationId);
 if(!state||state.revision!==before.revision+1||state.actionId!==action.actionId)return;
 return {stepId:row.context.stepId,beforeRevision:before.revision,beforeActionId:before.actionId,revision:state.revision,actionId:action.actionId};
}
export function runtimeActionInventory(operations:RuntimeOperationsStore,admission:RuntimeActionLoop["admission"]){
 async function members(db:PoolClient,runId:string,key:unknown){
  const allowed=await authorizedSession(db,runId,key);if(!allowed)return;
  const {binding,context}=allowed.session;
  const rows=(await db.query<InventoryAdmission>("SELECT operation_id,context,action,digest,request_digest,preparation FROM runtime_action_admissions WHERE context#>>'{executorBinding,sessionId}'=$1",[binding.sessionId])).rows;
  const ops:RuntimeOperation[]=[];
  for(const row of rows){
   const op=await operations.readInTransaction(db,row.operation_id);
   if(!op||row.context.operationId!==op.operationId||op.input.runtimeActionDigest!==row.digest||runtimeActionDigest(row.action)!==row.digest||!isDeepStrictEqual(op.input.runtimeAction,row.action)||!Number.isSafeInteger(op.input.executorCycle)||Number(op.input.executorCycle)<0||!Number.isSafeInteger(op.input.executorCallOrder)||Number(op.input.executorCallOrder)<0||!isDeepStrictEqual(row.context.executorBinding,binding)||op.input.executorSessionId!==binding.sessionId||op.conversationId!==binding.conversationId||op.runId!==binding.originRunId||op.turnId!==binding.originTurnId||op.input.accessHash!==context.accessHash)return;
   ops.push(op);
  }
  ops.sort((a,b)=>Number(a.input.executorCycle)-Number(b.input.executorCycle)||Number(a.input.executorCallOrder)-Number(b.input.executorCallOrder)||a.operationId.localeCompare(b.operationId));
  return {conversationId:binding.conversationId,body:allowed.body,ops,admissions:new Map(rows.map(row=>[row.operation_id,row]))};
 }
 async function view(db:PoolClient,op:RuntimeOperation,row:InventoryAdmission|undefined):Promise<RuntimeOperationInventoryItem>{
  const steps:RuntimeOperationInventoryStep[]=[];
  for(const step of await operations.stepsInTransaction(db,op.operationId)){
   const item:RuntimeOperationInventoryStep={stepId:step.stepId,kind:step.kind,state:step.state,ordinal:step.ordinal,...(step.expiresAt!==undefined?{expiresAt:step.expiresAt}:{})};
   if(step.kind==="browser"){
    if(op.input.control){
     const application=await readControlApplicationInTransaction(db,op.operationId,step.stepId);
     if(application)item.controlApplication=safe(application);
    }else{
     const application=await readMapApplicationInTransaction(db,op.operationId,step.stepId);
     if(application)item.application=safe(application);
    }
   }
   if(step.kind==="human"){
    const interrupt=(await db.query<{id:string}>("SELECT id FROM runtime_agui_interrupts WHERE operation_id=$1 AND operation_step_id=$2",[op.operationId,step.stepId])).rows[0];
    const card=interrupt?await readAgUiInterrupt(db,interrupt.id):undefined;
    if(card){item.interruptId=card.id;item.interruptStatus=card.status;}
    if(step.request.prompt)item.prompt=safe(step.request.prompt);
   }
   if(step.receipt)item.receipt={late:step.receipt.late,receivedAt:step.receipt.receivedAt,payload:stepFacts(op,step)};
   steps.push(item);
  }
  const transition=await researchTransition(db,op,row,steps);
  const frozen=op.kind==="workspace-map"&&op.input.executorAction===true&&originalAdmission(op,row)&&row.action.capability==="present_catalogue"?row.context.frozen?.researchRevision:undefined;
  const rangeDecision=op.kind==="workspace-research-range"?op.result?.workspaceResearchDecision as {status?:unknown;state?:unknown}|undefined:undefined;
  const receipt=rangeDecision?.status===200&&!readWorkspaceResearchState(rangeDecision.state,op.conversationId)?undefined:admission.receipt(op),facts=op.kind==="discover-materials"?(op.result?.result?{result:op.result.result}:undefined):op.kind==="query-catalogue"?(op.result?.catalogue?{catalogue:op.result.catalogue}:undefined):op.kind==="workspace-research-range"?(op.result?{workspaceResearchDecision:op.result.workspaceResearchDecision,humanResponse:op.result.humanResponse}:undefined):op.kind==="workspace-map"?(op.result?{result:op.result.result,navigation:op.result.navigation,presentation:op.result.presentation,businessApplication:op.result.businessApplication,rendering:op.result.rendering,error:op.result.error,code:op.result.code,humanResponse:op.result.humanResponse}:undefined):undefined;
  return {operationId:op.operationId,conversationId:op.conversationId,runId:op.runId,turnId:op.turnId,accessRunId:op.runId??op.operationId,kind:op.kind,capability:(op.input.runtimeAction as {capability:RuntimeOperationInventoryItem["capability"]}).capability,status:op.status,
   phase:Number(op.input.executorCycle),callOrder:Number(op.input.executorCallOrder),...(transition?{researchTransition:transition}:{}),...(typeof frozen==="number"&&Number.isSafeInteger(frozen)&&frozen>=0?{frozenResearchRevision:frozen}:{}),...(typeof op.input.query==="string"?{query:safe(op.input.query)}:{}),steps,...(receipt?{receipt:safe(runtimeActionModelReceipt(receipt))}:{}),...(facts?{result:safe(facts)}:{})};
 }
 function restrictedItem(item:RuntimeOperationInventoryItem):RuntimeOperationInventoryItem{
  const {operationId,conversationId,runId,turnId,accessRunId,kind,capability,status,phase,callOrder}=item;
  const steps=item.steps.map(({stepId,kind,state,ordinal,expiresAt})=>({stepId,kind,state,ordinal,expiresAt}));
  return {operationId,conversationId,runId,turnId,accessRunId,kind,capability,status,phase,callOrder,steps};
 }
 async function restrictObservation(body:RuntimeTurnInput,items:RuntimeOperationInventoryItem[]){
  const observationReceipts=items.flatMap(item=>item.receipt?.capability==="read_observation"?[item.receipt]:[]);
  return await observationDeliveryView(body,{runtimeActionReceipts:observationReceipts})==="restricted";
 }
 return {
 async list(runId:string,key:unknown){return operations.transaction(async db=>{
  const found=await members(db,runId,key);if(!found)return;
  const items=await Promise.all(found.ops.map(op=>view(db,op,found.admissions.get(op.operationId))));
  const restricted=await restrictObservation(found.body,items);
  return {version:1 as const,runId,conversationId:found.conversationId,operations:restricted?[]:
   found.ops.filter(op=>op.kind==="discover-materials").map(op=>({version:1,operationId:op.operationId,
    actionId:op.input.actionId,conversationId:op.conversationId,status:op.status,query:op.input.query,
    revision:op.input.researchRevision,...(readWorkspaceDiscoveryResult(op.result?.result)?{result:op.result!.result}:{})})),
   runtimeOperations:restricted?items.map(restrictedItem):items};
 });},
 async read(runId:string,operationId:string,key:unknown){return operations.transaction(async db=>{
  const found=await members(db,runId,key),op=found?.ops.find(op=>op.operationId===operationId);
  if(!found||!op)return;
  const item=await view(db,op,found.admissions.get(op.operationId));
  return await restrictObservation(found.body,[item])?restrictedItem(item):item;
 });},
 async cancel(runId:string,operationId:string,key:unknown){return operations.transaction(async db=>{
  const found=await members(db,runId,key),member=found?.ops.find(op=>op.operationId===operationId);if(!member)return;
  const op=await operations.readInTransaction(db,member.operationId,true);if(!op)return;
  if(["queued","running"].includes(op.status)){
   const partial=cancelledWorkspaceDiscoveryReceipt(op);
   await operations.cancelInTransaction(db,op.operationId,partial??op.result??(op.kind==="workspace-map"?{result:op.input.retained}:undefined));
  }
  const item=await view(db,(await operations.readInTransaction(db,op.operationId))!,found!.admissions.get(op.operationId));
  return await restrictObservation(found!.body,[item])?restrictedItem(item):item;
 });},
 };
}
export function runtimeActionInventoryRoutes(router:Router,inventory:ReturnType<typeof runtimeActionInventory>){
 router.get("/api/tasks/:runId/operations",async(req,res,next)=>{
  const result=await inventory.list(req.params.runId,req.get(workspaceDiscoveryAccessHeader));if(!result){next();return;}res.set("Cache-Control","no-store").json(result);
 });
 for(const method of ["get","delete"] as const)router[method]("/api/tasks/:runId/operations/:operationId",async(req,res)=>{
  const {runId,operationId}=req.params,key=req.get(workspaceDiscoveryAccessHeader);
  if(!id(runId)||!id(operationId)){res.sendStatus(404);return;}
  const result=method==="get"?await inventory.read(runId,operationId,key):await inventory.cancel(runId,operationId,key);
  if(!result){res.status(404).json({code:"RUNTIME_OPERATION_NOT_FOUND",error:"找不到原运行获准的操作。"});return;}
  res.set("Cache-Control","no-store").json({version:1,runId,conversationId:result.conversationId,operation:result});
 });
}
