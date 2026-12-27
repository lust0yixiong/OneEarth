import {allowsIndependentResearch,verifyRuntimeWebProposal,verifySavedRuntimeWebBinding} from "./workspace-web-research";
import {accountsEnabled,accountTaskActive} from "./account-ownership";
import {hasWorkspaceCollectionGrant} from "./workspace-collection-operation";
import {resolveWorkspaceCollectionTarget} from "../src/domain/workspace-collection-action";
import {hasMapControlGrant,mapControlAllowed} from "./workspace-control-action";
import {explicitMapNavigation} from "./navigation-command-grant";
import {assertRuntimeFreshAdmissionOpen} from "./runtime-fresh-admission";
import {grantsWorkspaceRangeAdoption,grantsWorkspaceRangeClear} from "./workspace-range-command-grant";
import {createHash,randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {PoolClient} from "pg";
import type {RuntimeAction,RuntimeActionProposal} from "../src/domain/runtime-action";
import type {RuntimeActionContext,RuntimeActionDomains,OperationPreparation} from "./runtime-action-domain";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import {TaskConflict,type Payload} from "./task-store";
import {modelExecutionContext} from "./model-execution-context";
import {runtimeTaskLease} from "./runtime-task-lease";
import {createClarificationPrompt} from "../src/domain/clarification";

export const runtimeActionSchema=`
 SELECT pg_advisory_xact_lock(7142592);
 CREATE TABLE IF NOT EXISTS runtime_action_sessions(session_id uuid PRIMARY KEY,binding jsonb NOT NULL,context jsonb NOT NULL,active_run_id uuid NOT NULL,active_turn_id uuid NOT NULL);
 CREATE TABLE IF NOT EXISTS runtime_action_calls(session_id uuid NOT NULL REFERENCES runtime_action_sessions(session_id),phase integer NOT NULL,input jsonb NOT NULL,state text NOT NULL DEFAULT 'started',decision jsonb,error jsonb,ready boolean NOT NULL DEFAULT false,PRIMARY KEY(session_id,phase));
 ALTER TABLE runtime_action_calls ADD COLUMN IF NOT EXISTS error jsonb;
 ALTER TABLE runtime_action_calls ADD COLUMN IF NOT EXISTS admission_recovery_deadline bigint;
 CREATE TABLE IF NOT EXISTS runtime_action_admissions(identity text PRIMARY KEY,conversation_id uuid NOT NULL,operation_id uuid UNIQUE NOT NULL REFERENCES runtime_operations(operation_id),digest text NOT NULL,request_digest text NOT NULL,action jsonb NOT NULL,context jsonb NOT NULL,preparation jsonb NOT NULL,confirmation jsonb NOT NULL);
 CREATE INDEX IF NOT EXISTS runtime_action_admissions_session ON runtime_action_admissions((context#>>'{executorBinding,sessionId}'));
 CREATE INDEX IF NOT EXISTS runtime_agui_interrupts_consumed_child ON runtime_agui_interrupts(consumed_by) WHERE consumed_by IS NOT NULL;
`;
const canonical=(v:any):any=>Array.isArray(v)?v.map(canonical):v&&typeof v==="object"?Object.fromEntries(Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>[k,canonical(v[k])])):v;
export const runtimeActionDigest=(v:unknown)=>createHash("sha256").update(JSON.stringify(canonical(v))).digest("hex");
export function resolveRuntimeAction(proposal:RuntimeActionProposal,context:RuntimeActionContext):RuntimeAction{
 if(proposal.capability==="find_materials"){
  if(context.independentDiscoveryBlocked||context.body&&!allowsIndependentResearch(context.body.query))throw new TaskConflict("原请求仅授权原来源，本轮未受理独立查找。");
  return proposal;
 }
 if(proposal.capability==="research_web"){
  if(!verifyRuntimeWebProposal(proposal.proposal,context.webTargets,context.body?.query??"",context.executorBinding?.discoverySourceAuthority?.policy))throw new TaskConflict("网页取证未获原用户范围或原来源授权。");
  return proposal;
 }
 if(proposal.capability==="workspace_collection"){
  const snapshot=context.body?.context.workspaceCollection,target=snapshot&&resolveWorkspaceCollectionTarget(snapshot,proposal.proposal);
  if(!target||!context.pageHash)throw new TaskConflict("原候选编号、资料集合或原页面未获授权。");
  return {...proposal,target};
 }
 if(proposal.capability==="set_map_control"){
  const view=context.body?.context.workspaceView;
  if(!view||!mapControlAllowed(view,proposal.action))throw new TaskConflict("原地图控件选项未获授权。");
  return {capability:proposal.capability,target:{view,action:proposal.action}};
 }
 if(proposal.capability==="navigate_map"){
  const target=context.navigationTargets?.[proposal.targetRef];if(!target||target.capability!=="navigate_map"||target.place!==proposal.place)throw new TaskConflict("原地图导航目标输入未获授权。");
  return {...proposal,target};
 }
 if(proposal.capability==="read_observation"){
  const target=context.observationTargets?.[proposal.targetRef];
  if(!target)throw new TaskConflict("原观测文件变量未获本轮授权。");
  return {capability:"read_observation",targetRef:proposal.targetRef,target};
 }
 if(proposal.capability==="query_catalogue"){
  const target=context.catalogueQueryTargets?.[proposal.targetRef];if(!target||target.capability!=="query_catalogue")throw new TaskConflict("原目录查询范围未获授权。");
  return {...target,targetRef:proposal.targetRef};
 }
 if(proposal.capability==="present_catalogue"){
  const target=context.catalogueTargets?.[proposal.targetRef];if(!target)throw new TaskConflict("原目录目标未获本轮授权。");
  return {capability:"present_catalogue",targetRef:proposal.targetRef,target};
 }
 const target=context.rangeTargets?.[proposal.targetRef];
 if(!target||target.capability!==proposal.capability)throw new TaskConflict("原研究范围目标未获本轮授权。");
 if(proposal.capability==="adopt_research_range"){
  if(!target.range)throw new TaskConflict("原采用范围目标不可用。");
  return {capability:"adopt_research_range",targetRef:proposal.targetRef,range:target.range,expectedRevision:target.expectedRevision};
 }
 return {capability:"clear_research_range",targetRef:proposal.targetRef,expectedRevision:target.expectedRevision};
}
export async function lockActionRun(db:PoolClient,runId:string,conversationId:string,turnId:string,recovering=false){
 const execution=modelExecutionContext.getStore(),lease=runtimeTaskLease.getStore();
 if(execution?.taskId!==runId)throw new TaskConflict("操作不属于当前原运行。");
 if(accountsEnabled()&&!(await db.query(`SELECT 1 FROM account_resource_owners t
  JOIN account_resource_owners c USING(account_id,workspace_id)
  JOIN account_accounts a ON a.id=t.account_id AND a.enabled
  JOIN account_workspaces w ON w.account_id=a.id AND w.id=t.workspace_id
  WHERE t.kind='task' AND t.id=$1 AND c.kind='conversation' AND c.id=$2`,[runId,conversationId])).rowCount)
  throw new TaskConflict("原运行与会话的账号工作区不再可用。");
 const row=(await db.query<{status:string;terminal:boolean}>(`SELECT m.status,a.terminal FROM runtime_chat_messages m JOIN runtime_agui_runs a ON a.id=m.id WHERE m.id=$1 AND a.thread_id=$2 AND a.turn_id=$3 FOR UPDATE OF m`,[runId,conversationId,turnId])).rows[0];
 if(!row||row.terminal||!["planning","handed_off"].includes(row.status))throw new TaskConflict("原轮已停止受理操作。");
 if(execution.role==="background"){
  if(lease?.id!==runId||!(await db.query(`SELECT id FROM runtime_tasks WHERE id=$1 AND status='running' AND lease_owner=$2 AND lease_fence=$3 AND lease_until>$4 FOR UPDATE`,[runId,lease.owner,lease.fence,Date.now()])).rowCount)throw new TaskConflict("原执行器租约已改变。");
 }else if(!recovering&&(await db.query(`SELECT id FROM runtime_tasks WHERE id=$1 AND status='running' AND lease_until>$2`,[runId,Date.now()])).rowCount)throw new TaskConflict("原轮已由worker接手。");
}
export async function lockVerifiedActionInTransaction(db:PoolClient,operation:RuntimeOperation,options:{expectedStepId?:string;allowedStates?:string[]}={}):Promise<boolean>{
 if(!await accountTaskActive(db,operation.operationId))return false;
 const lease=runtimeTaskLease.getStore();
 if(lease?.id!==operation.operationId)return false;
 const live=(await db.query<{body:RuntimeOperation;current_step_id:string|null}>(`SELECT o.body,o.current_step_id FROM runtime_tasks t JOIN runtime_operations o ON o.operation_id=t.id
 WHERE t.id=$1 AND t.status='running' AND t.lease_owner=$2 AND t.lease_fence=$3 AND t.lease_until>$4 FOR UPDATE OF t,o`,[operation.operationId,lease.owner,lease.fence,Date.now()])).rows[0];
 if(!live||(live.current_step_id??undefined)!==operation.currentStepId||live.current_step_id&&options.expectedStepId!==undefined&&options.expectedStepId!==live.current_step_id||!isDeepStrictEqual(live.body.input,operation.input)||live.body.conversationId!==operation.conversationId)return false;
 const stepId=options.expectedStepId??live.current_step_id;
 if(!stepId)return false;
 const current=(await db.query(`SELECT 1 FROM runtime_operation_steps WHERE operation_id=$1 AND step_id=$2 AND state=ANY($3::text[])`,[operation.operationId,stepId,options.allowedStates??["waiting"]])).rowCount;
 if(!current)return false;
 const row=(await db.query<{identity:string;digest:string;action:RuntimeAction;context:RuntimeActionContext;preparation:OperationPreparation;request_digest:string;confirmation:{kind:string;runId?:string;stepId?:string;actionDigest?:string;requestDigest?:string}}>("SELECT * FROM runtime_action_admissions WHERE operation_id=$1 FOR SHARE",[operation.operationId])).rows[0];
 if(!row||row.context.conversationId!==operation.conversationId||row.context.accessHash!==operation.input.accessHash||runtimeActionDigest(row.action)!==row.digest||
  row.context.operationId!==operation.operationId||Object.entries(row.preparation.input).some(([k,v])=>!isDeepStrictEqual(operation.input[k],v))||operation.input.runtimeActionDigest!==row.digest||!isDeepStrictEqual(operation.input.runtimeAction,row.action))return false;
 if(row.confirmation.kind==="explicit-ui"||row.confirmation.kind==="explicit-user"){
  if(row.confirmation.actionDigest!==row.digest||row.confirmation.requestDigest!==row.request_digest)return false;
  if(row.action.capability==="research_web")return verifySavedRuntimeWebBinding(row.action.proposal,row.context.webTargets,row.context.body?.query??"",row.context.executorBinding?.discoverySourceAuthority?.policy);
  if(row.action.capability==="read_observation"){
   if(!isDeepStrictEqual(row.context.observationTargets?.[row.action.targetRef],row.action.target)||
    !row.context.body?.context.attachedScope?.some(item=>item.kind==="observation"&&item.artifactId===(row.action as Extract<RuntimeAction,{capability:"read_observation"}>).target.artifactId&&item.version===(row.action as Extract<RuntimeAction,{capability:"read_observation"}>).target.version))return false;
   return true;
  }
  if(row.confirmation.kind==="explicit-user"&&row.action.capability!=="find_materials"&&row.action.capability!=="query_catalogue"){
   if(row.action.capability==="present_catalogue")return false;
   if(row.action.capability==="workspace_collection"){
    const snapshot=row.context.body?.context.workspaceCollection;
    const target=snapshot&&resolveWorkspaceCollectionTarget(snapshot,row.action.proposal);
    return !!row.context.pageHash&&!!target&&isDeepStrictEqual(target,row.action.target)&&
     hasWorkspaceCollectionGrant(row.context.body?.query??"",target,snapshot?.batch?.visibleIds);
   }
   if(row.action.capability==="set_map_control"){
    const {view,action}=row.action.target;
    return !!row.context.pageHash&&isDeepStrictEqual(view,row.context.body?.context.workspaceView)&&
     hasMapControlGrant(row.context.body?.query??"",action,view)&&mapControlAllowed(view,action);
   }
   if(row.action.capability==="navigate_map"){
    const target=row.context.navigationTargets?.[row.action.targetRef],explicit=explicitMapNavigation(row.context.body?.query??"");
    return !!target&&target.explicitlyAuthorized===true&&!!row.context.pageHash&&row.context.body?.context.workspaceView?.surface==="earth"&&
     explicit?.place===row.action.place&&isDeepStrictEqual(explicit.arrivalCatalogue,target.arrivalCatalogue)&&target.place===row.action.place&&target.query===row.context.body.query&&target.turnId===row.context.body.turnId&&isDeepStrictEqual(target,row.action.target);
   }
   const target=row.context.rangeTargets?.[row.action.targetRef];
   if(row.action.capability==="adopt_research_range"&&!grantsWorkspaceRangeAdoption(row.context.body?.query??"")||row.action.capability==="clear_research_range"&&!grantsWorkspaceRangeClear(row.context.body?.query??""))return false;
   if(!target?.explicitlyAuthorized||target.capability!==row.action.capability||target.expectedRevision!==row.action.expectedRevision||row.action.capability==="adopt_research_range"&&!isDeepStrictEqual(target.range,row.action.range))return false;
  }
  return true;
 }
 if(row.confirmation.kind!=="human"||!row.confirmation.runId||!row.confirmation.stepId)return false;
 return !!(await db.query(`SELECT 1 FROM runtime_operation_steps s JOIN runtime_agui_interrupts i ON i.operation_id=s.operation_id AND i.operation_step_id=s.step_id
 WHERE s.operation_id=$1 AND s.step_id=$2 AND s.state='received' AND i.consumed_by=$3 AND i.resolution='resolved' AND s.receipt#>>'{payload,approved}'='true' AND s.wait#>'{request,target}'=$4::jsonb`,[operation.operationId,row.confirmation.stepId,row.confirmation.runId,JSON.stringify(row.action)])).rowCount;
}
export function runtimeActionRequestDigest(context:RuntimeActionContext,action?:RuntimeAction){
 return runtimeActionDigest({request:context.request??action,conversationId:context.conversationId,accessHash:context.accessHash,
  ...(context.executorBinding?{executorBinding:context.executorBinding,frozen:context.frozen,body:context.body,rangeTargets:context.rangeTargets,catalogueQueryTargets:context.catalogueQueryTargets,catalogueTargets:context.catalogueTargets,...(context.navigationTargets?{navigationTargets:context.navigationTargets}:{}),...(context.observationTargets?{observationTargets:context.observationTargets}:{}),...(context.observationHistory?{observationHistory:context.observationHistory}:{}),...(context.webTargets?{webTargets:context.webTargets}:{}),...(context.independentDiscoveryBlocked?{independentDiscoveryBlocked:true}:{})}:{}),
  ...(context.pageHash?{pageHash:context.pageHash}:{})});
}
export function runtimeActionAdmission(operations:RuntimeOperationsStore,domains:RuntimeActionDomains){
 return {
 async lookup(db:PoolClient,identity:string,context:RuntimeActionContext,action?:RuntimeAction){
  const saved=(await db.query<{operation_id:string;request_digest:string}>("SELECT operation_id,request_digest FROM runtime_action_admissions WHERE identity=$1",[identity])).rows[0];
  if(!saved)return;
  if(saved.request_digest!==runtimeActionRequestDigest(context,action))throw new TaskConflict("原动作身份、内容或读取权限不一致。");
  return operations.readInTransaction(db,saved.operation_id);
 },
 async admit(db:PoolClient,identity:string,context:RuntimeActionContext,action:RuntimeAction,metadata:Payload={},explicitKind:"explicit-ui"|"explicit-user"="explicit-user"){
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,7142593))",[identity]);
  const digest=runtimeActionDigest(action);
  const requestDigest=runtimeActionRequestDigest(context,action);
  const saved=(await db.query<{operation_id:string;digest:string;request_digest:string}>("SELECT operation_id,digest,request_digest FROM runtime_action_admissions WHERE identity=$1",[identity])).rows[0];
  if(saved){if(saved.request_digest!==requestDigest)throw new TaskConflict("同一原动作身份已用于另一份内容。");return (await operations.readInTransaction(db,saved.operation_id))!;}
  // A worker may still admit the next verified phase of an accepted Chat.
  if(explicitKind==="explicit-ui")assertRuntimeFreshAdmissionOpen();
  const domain=domains.find(d=>d.capabilities.includes(action.capability));if(!domain)throw new TaskConflict("此执行器未注册该领域能力。");
  const prepared=await domain.prepare(db,context,action);
  let preparation:OperationPreparation=prepared;
  const confirmation=context.confirmed?{kind:explicitKind,actionDigest:digest,requestDigest}:{kind:"pending"};
  if(!context.confirmed&&action.capability!=="find_materials"&&action.capability!=="query_catalogue"&&action.capability!=="read_observation"){
   const prompt=prepared.confirmationPrompt??createClarificationPrompt("confirmation",action.capability==="adopt_research_range"?"确认采用此处列出的原研究范围？":action.capability==="clear_research_range"?"确认清除本会话当前的原研究范围？":"确认按原目录批次在本页面实际绘制？")!;
   const humanStepId=randomUUID();
   preparation={...prepared,wakeAt:Date.now()+180000,checkpoint:{kind:"runtime-action-confirmation.v2",stepId:humanStepId},wait:{stepId:humanStepId,kind:"human",request:{prompt,target:action,targetDigest:digest,responseSchema:{type:"object",additionalProperties:false,properties:{optionId:{enum:["approve","decline"]},text:{type:"string",minLength:1,maxLength:4000}},anyOf:[{required:["optionId"]},{required:["text"]}]},threadId:context.conversationId,turnId:context.turnId},expiresAt:Date.now()+180000}};
  }
  const op=await operations.createInTransaction(db,{operationId:context.operationId,conversationId:context.conversationId,
   ...(context.originRunId&&context.turnId?{runId:context.originRunId,turnId:context.turnId}:{}),...preparation,
   input:{...prepared.input,...metadata,accessHash:context.accessHash,runtimeAction:action,runtimeActionDigest:digest,runtimeActionIdentity:identity}});
  await db.query("INSERT INTO runtime_action_admissions(identity,conversation_id,operation_id,digest,request_digest,action,context,preparation,confirmation) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",[identity,context.conversationId,op.operationId,digest,requestDigest,action,context,prepared,confirmation]);
  return op;
 },
 receipt(op:RuntimeOperation){
  const receipt=domains.find(d=>d.capabilities.includes((op.input.runtimeAction as RuntimeAction)?.capability))?.receipt(op);
  return receipt&&op.result?.humanResponse?{...receipt,humanResponse:op.result.humanResponse as import("../src/domain/runtime-action").RuntimeActionReceipt["humanResponse"]}:receipt;
 },
 };
}
