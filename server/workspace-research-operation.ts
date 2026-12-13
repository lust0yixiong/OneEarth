import {assertRuntimeFreshAdmissionOpen} from "./runtime-fresh-admission";
import {accountAccessHash} from "./account-ownership";
import {createHash,randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {PoolClient} from "pg";
import {createClarificationPrompt} from "../src/domain/clarification";
import type {ResearchRangeInput} from "../src/domain/research-range";
import {grantsWorkspaceRangeAdoption as authorizesResearchRangeAdoption,grantsWorkspaceRangeClear as authorizesResearchRangeClear} from "./workspace-range-command-grant";
import {readWorkspaceResearchAction,readWorkspaceResearchObservation,readWorkspaceResearchState,type WorkspaceResearchAction,type WorkspaceResearchState} from "../src/domain/workspace-research-state";
import type {RuntimeAction,RuntimeActionReceipt} from "../src/domain/runtime-action";
import type {RuntimeActionContext,RuntimeActionDomain} from "./runtime-action-domain";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import {runtimeTaskLease} from "./runtime-task-lease";
import {spatialCoverageClient} from "./spatial-coverage-client";
import {coverageAllowsNewDirectoryAction} from "./coverage-freshness";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {TaskConflict,TaskParked,type Payload} from "./task-store";
import {applyWorkspaceResearchActionInTransaction,lockWorkspaceResearchState,previousWorkspaceResearchAction,
 readWorkspaceResearchCoverage,workspaceResearchActionDigest,workspaceResearchRejected,workspaceResearchSchema,
 WorkspaceResearchConflict,WorkspaceResearchCoverageStale,type WorkspaceResearchDecision} from "./workspace-research-state";

export const workspaceResearchOperationKind="workspace-research-range";
export type WorkspaceRangeTarget={capability:"adopt_research_range"|"clear_research_range";range?:ResearchRangeInput;
 expectedRevision:number;targetActionId:string|null;explicitlyAuthorized:boolean};
type RangeInput={workspaceResearchAction:WorkspaceResearchAction;beforeState:WorkspaceResearchState;stepId:string};
type Verify=(db:PoolClient,operation:RuntimeOperation)=>Promise<boolean>;

/** The reference names one exact server-observed target. It does not grant write permission. */
export async function buildWorkspaceRangeTargets(db:PoolClient,body:RuntimeTurnInput):Promise<Record<string,WorkspaceRangeTarget>>{
 await db.query(workspaceResearchSchema);
 const state=await lockWorkspaceResearchState(db,body.conversationId);
 const observation=readWorkspaceResearchObservation(body.serverWorkspaceResearchAction);
 const targets:Record<string,WorkspaceRangeTarget>={};
 const add=(target:WorkspaceRangeTarget)=>{
  const digest=createHash("sha256").update(JSON.stringify({conversationId:body.conversationId,...target,explicitlyAuthorized:undefined})).digest("hex");
  targets["range:"+digest]=target;
 };
 if(observation?.range&&observation.expectedRevision===state.revision)add({capability:"adopt_research_range",range:observation.range,
  expectedRevision:state.revision,targetActionId:state.actionId,explicitlyAuthorized:authorizesResearchRangeAdoption(body.query)});
 // A clear proposal names the original saved range, never whatever is current on resume.
 if(state.range)add({capability:"clear_research_range",expectedRevision:state.revision,targetActionId:state.actionId,
  explicitlyAuthorized:!!observation&&observation.expectedRevision===state.revision&&!observation.range&&authorizesResearchRangeClear(body.query)});
 return targets;
}
function inputFor(op:RuntimeOperation):RangeInput|undefined{
 if(op.kind!==workspaceResearchOperationKind)return;
 const input=op.input as Partial<RangeInput>;
 const action=readWorkspaceResearchAction(input.workspaceResearchAction);
 const beforeState=readWorkspaceResearchState(input.beforeState,op.conversationId);
 if(!action||!beforeState||beforeState.revision!==action.expectedRevision||typeof input.stepId!=="string")return;
 return {workspaceResearchAction:action,beforeState,stepId:input.stepId};
}
function rangeAction(context:RuntimeActionContext,action:RuntimeAction){
 if(action.capability!=="adopt_research_range"&&action.capability!=="clear_research_range")throw Error("研究范围能力不匹配。");
 const result=readWorkspaceResearchAction({kind:action.capability==="adopt_research_range"?"adopt-research-range":"clear-research-range",
  actionId:context.actionId,expectedRevision:action.expectedRevision,...(action.capability==="adopt_research_range"?{range:action.range}:{})});
 if(!result)throw Error("原研究范围动作无效。");
 return result;
}
export async function preflightWorkspaceRangeAction(action:RuntimeAction,coverage=spatialCoverageClient(),signal=new AbortController().signal){
 if(action.capability!=="adopt_research_range")return;
 const checked=await readWorkspaceResearchCoverage(action.range.scope,coverage,signal);
 if(checked.status==="unknown"&&checked.reason==="expired")throw new WorkspaceResearchCoverageStale();
 if(!coverageAllowsNewDirectoryAction(checked)||!checked.summary)throw Object.assign(Error("时空服务未确认当前发布目录的新鲜度。"),{code:"WORKSPACE_COVERAGE_UNAVAILABLE"});
}
function rangeLabel(range:ResearchRangeInput|null){
 if(!range)return "尚未采用研究范围";
 const {scope}=range;
 const {filters}=scope.coverageScope.summary;
 const conditions=[filters.need,filters.type,filters.source,filters.period].filter(value=>value&&value!=="all").join("，");
 const [lng,lat]=scope.selection.point;
 return `「${scope.place||"已选网格"}」（经度${lng.toFixed(3)}、纬度${lat.toFixed(3)}，H3 ${scope.selection.grid.n}级网格${conditions?"；条件："+conditions:""}）`;
}
export function workspaceRangeConfirmationQuestion(before:WorkspaceResearchState,action:WorkspaceResearchAction){
 return (action.kind==="adopt-research-range"?`确认将后续研究范围从${rangeLabel(before.range)}改为${rangeLabel(action.range)}？`:
  `确认清除本会话已采用的研究范围${rangeLabel(before.range)}？清除后，后续新查找不再默认限定此范围。`).slice(0,500);
}
export function workspaceRangeActionDomain(_operations:RuntimeOperationsStore,coverage=spatialCoverageClient()):RuntimeActionDomain{
 return {capabilities:["adopt_research_range","clear_research_range"],preflight:(_context,action)=>preflightWorkspaceRangeAction(action,coverage),
  async prepare(db,context,proposal){
   await db.query(workspaceResearchSchema);
   const action=rangeAction(context,proposal);
   const state=await lockWorkspaceResearchState(db,context.conversationId);
   if(state.revision!==action.expectedRevision)throw new WorkspaceResearchConflict(state);
   return {kind:workspaceResearchOperationKind,input:{workspaceResearchAction:action,beforeState:state,stepId:context.stepId},
    confirmationPrompt:createClarificationPrompt("confirmation",workspaceRangeConfirmationQuestion(state,action))!,
    checkpoint:{stepId:context.stepId},wait:{stepId:context.stepId,kind:"service",request:{kind:"apply-workspace-research-range",actionId:action.actionId}},wakeAt:Date.now()};
  },
  receipt:workspaceResearchOperationReceipt,
 };
}
export function workspaceResearchOperationReceipt(op:RuntimeOperation):RuntimeActionReceipt|undefined{
 const input=inputFor(op);
 if(!input||!["complete","failed","cancelled"].includes(op.status))return;
 const decision=op.result?.workspaceResearchDecision as WorkspaceResearchDecision|undefined;
 const businessStepId=typeof op.result?.stepId==="string"?op.result.stepId:input.stepId;
 const capability=input.workspaceResearchAction.kind==="adopt-research-range"?"adopt_research_range":"clear_research_range";
 return {operationId:op.operationId,stepId:businessStepId,capability,status:op.status as "complete"|"failed"|"cancelled",
  ...(decision?.status===200?{result:{revision:decision.state.revision,...(decision.state.range?{range:{scope:decision.state.range.scope}}:{}),
   state:decision.state,sourceActionId:input.workspaceResearchAction.actionId,beforeRevision:input.beforeState.revision,beforeActionId:input.beforeState.actionId,
   actionId:input.workspaceResearchAction.actionId,operationId:op.operationId,stepId:businessStepId,workspaceResearchDecision:decision}}:
   decision?{result:{revision:input.beforeState.revision,error:decision.error,code:decision.code,...(decision.state?{state:decision.state}:{}),
    beforeRevision:input.beforeState.revision,beforeActionId:input.beforeState.actionId,actionId:input.workspaceResearchAction.actionId,
    operationId:op.operationId,stepId:businessStepId,workspaceResearchDecision:decision}}:{})};
}

/** The business write, original action result, step receipt and operation terminal share one fenced transaction. */
export async function runWorkspaceResearchOperation(operations:RuntimeOperationsStore,op:RuntimeOperation,signal:AbortSignal,
 verify:Verify,coverage=spatialCoverageClient()):Promise<TaskParked>{
 const input=inputFor(op);
 if(!input)throw Error("原研究范围操作不可用。");
 const {workspaceResearchAction:action}=input;
 const steps=await operations.steps(op.operationId);
 const step=steps.filter(s=>s.kind==="service").at(-1);
 const stepId=step?.stepId;
 if(!stepId||!step||step.kind!=="service"||step.state!=="waiting")return new TaskParked();
 const dispatch=await operations.prepareDispatch(op.operationId,stepId);
 if(!dispatch)return new TaskParked();
 const checked=action.kind==="adopt-research-range"?await readWorkspaceResearchCoverage(action.range.scope,coverage,signal):undefined;
 signal.throwIfAborted();
 await operations.transaction(async db=>{
  const original=await operations.readInTransaction(db,op.operationId,true);
  const lease=runtimeTaskLease.getStore();
  if(!original||!isDeepStrictEqual(inputFor(original),input)||lease?.id!==op.operationId)return;
  if(!(await db.query(`SELECT 1 FROM runtime_tasks WHERE id=$1 AND status='running' AND lease_owner=$2 AND lease_fence=$3 AND lease_until>$4 FOR UPDATE`,
   [op.operationId,lease.owner,lease.fence,Date.now()])).rowCount)return;
  if(!await verify(db,original))return;
  const currentStep=await operations.readStepInTransaction(db,op.operationId,stepId);
  if(currentStep?.state!=="waiting"||currentStep.requestId!==dispatch.requestId)return;
  const state=await lockWorkspaceResearchState(db,op.conversationId);
  const saved=await previousWorkspaceResearchAction(db,op.conversationId,action.actionId,workspaceResearchActionDigest(action));
  let decision:WorkspaceResearchDecision;
  if(saved)decision=saved;
  else if(!isDeepStrictEqual(state,input.beforeState))decision=workspaceResearchRejected(409,"WORKSPACE_REVISION_CONFLICT",state);
  else decision=await applyWorkspaceResearchActionInTransaction(db,op.conversationId,action,
   {source:"operation",operationId:op.operationId,stepId},checked,signal);
  signal.throwIfAborted();
  const result:Payload={workspaceResearchDecision:decision,beforeRevision:input.beforeState.revision,beforeActionId:input.beforeState.actionId,
   actionId:action.actionId,operationId:op.operationId,stepId};
  const receipt=await operations.receiptInTransaction(db,{operationId:op.operationId,stepId,kind:"service",requestId:dispatch.requestId,
   receiptId:dispatch.requestId,payload:result},{requireLease:true});
  if(receipt.status!=="accepted")throw Error("原研究范围业务回执未获接收，回滚写入。");
  if(!await operations.finishInTransaction(db,op.operationId,decision.status===200?"complete":"failed",result))
   throw Error("原研究范围操作无法完成，回滚写入。");
 });
 return new TaskParked();
}

/** UI and executor both call the runtime admission; this facade only waits for a truthful business result. */
export function workspaceResearchActionHandlers(operations:RuntimeOperationsStore,
 admission:ReturnType<typeof import("./runtime-action-admission").runtimeActionAdmission>,waitMs=1200,coverage=spatialCoverageClient()):import("./workspace-research-state").WorkspaceResearchActionHandlers{
 const identity=(conversationId:string,actionId:string)=>"ui:"+conversationId+":"+actionId;
 const hash=accountAccessHash;
 async function view(op:RuntimeOperation):Promise<import("../src/domain/workspace-research-state").WorkspaceResearchOperationView|undefined>{
  const input=inputFor(op);if(!input)return;
  const base={conversationId:op.conversationId,actionId:input.workspaceResearchAction.actionId,operationId:op.operationId,stepId:input.stepId};
  const decision=op.result?.workspaceResearchDecision as WorkspaceResearchDecision|undefined;
  if(decision?.status===200)return {...base,status:"applied",state:decision.state};
  if(decision)return {...base,status:"rejected",error:decision.error,code:decision.code,...(decision.state?{state:decision.state}:{})};
  if(op.status==="cancelled"||op.status==="failed")return {...base,status:"rejected",error:op.status==="cancelled"?"原研究范围操作已取消。":"原研究范围操作未能完成。",code:op.status==="cancelled"?"WORKSPACE_OPERATION_CANCELLED":"WORKSPACE_OPERATION_FAILED"};
  return {...base,status:"accepted"};
 }
 async function lookup(conversationId:string,actionId:string,accessKey:string){
  const op=await operations.transaction(async db=>{
   const row=(await db.query<{operation_id:string}>("SELECT operation_id FROM runtime_action_admissions WHERE identity=$1 AND conversation_id=$2",
    [identity(conversationId,actionId),conversationId])).rows[0];
   return row&&operations.readInTransaction(db,row.operation_id);
  });
  if(!op||op.input.accessHash!==hash(accessKey))return;
  return view(op);
 }
 return {read:lookup,async cancel(conversationId,actionId,accessKey){
  const op=await operations.transaction(async db=>{
   const row=(await db.query<{operation_id:string}>("SELECT operation_id FROM runtime_action_admissions WHERE identity=$1 AND conversation_id=$2",[identity(conversationId,actionId),conversationId])).rows[0];
   if(!row)return;
   const original=await operations.readInTransaction(db,row.operation_id,true);
   if(!original||original.kind!==workspaceResearchOperationKind||original.conversationId!==conversationId||original.input.accessHash!==hash(accessKey))return;
   if(["queued","running"].includes(original.status))await operations.cancelInTransaction(db,original.operationId,original.result??{code:"WORKSPACE_OPERATION_CANCELLED"});
   return operations.readInTransaction(db,original.operationId);
  });
  return op?view(op):undefined;
 },async submit(conversationId,action,accessKey){
  const resolved:RuntimeAction=action.kind==="adopt-research-range"?{capability:"adopt_research_range",targetRef:"ui:"+action.actionId,range:action.range,expectedRevision:action.expectedRevision}:
    {capability:"clear_research_range",targetRef:"ui:"+action.actionId,expectedRevision:action.expectedRevision};
  const context:RuntimeActionContext={operationId:randomUUID(),stepId:randomUUID(),conversationId,
   actionId:action.actionId,accessHash:hash(accessKey),request:action,confirmed:true,frozen:{researchRevision:action.expectedRevision}};
  let op:RuntimeOperation;
  try{
   const previous=await operations.transaction(db=>admission.lookup(db,identity(conversationId,action.actionId),context,resolved));
   if(previous)op=previous;
   else{
    assertRuntimeFreshAdmissionOpen();
    await preflightWorkspaceRangeAction(resolved,coverage);
    op=await operations.transaction(async db=>{
     const state=await lockWorkspaceResearchState(db,conversationId);
     context.frozen={researchRevision:state.revision,...(state.range?{scope:state.range.scope}:{})};
     return admission.admit(db,identity(conversationId,action.actionId),context,resolved,{},"explicit-ui");
    });
   }
  }catch(error){
   if(error instanceof TaskConflict)throw Object.assign(error,{status:409,code:"WORKSPACE_ACTION_ID_CONFLICT"});
   throw error;
  }
  if(op.input.accessHash!==hash(accessKey))throw Error("原研究范围动作访问身份不匹配。");
  let result=await view(op);
  const until=Date.now()+waitMs;
  while(result?.status==="accepted"&&Date.now()<until){
   await new Promise(done=>setTimeout(done,40));
   result=await lookup(conversationId,action.actionId,accessKey);
  }
  if(!result)throw Error("原研究范围操作读回失败。");
  return {status:result.status==="accepted"?202:result.status==="applied"?200:result.code==="WORKSPACE_COVERAGE_UNAVAILABLE"?503:409,view:result};
 }};
}

/** Resolve a successful operation's original business state without rebinding it to today's conversation state. */
export async function workspaceResearchStateFromOperation(db:PoolClient,op:RuntimeOperation):Promise<WorkspaceResearchState|undefined>{
 const input=inputFor(op),decision=op.result?.workspaceResearchDecision as WorkspaceResearchDecision|undefined;
 if(!input||op.status!=="complete"||decision?.status!==200||decision.state.actionId!==input.workspaceResearchAction.actionId||
  decision.state.conversationId!==op.conversationId||decision.state.revision!==input.beforeState.revision+1)return;
 const stepId=op.result?.stepId;
 if(typeof stepId!=="string")return;
 const saved=(await db.query<{digest:string;origin:unknown;decision:WorkspaceResearchDecision}>(`SELECT digest,origin,decision FROM runtime_workspace_research_actions
  WHERE conversation_id=$1 AND action_id=$2`,[op.conversationId,input.workspaceResearchAction.actionId])).rows[0];
 const step=(await db.query<{state:string;receipt:{payload:Payload;late:boolean}}>(`SELECT state,receipt FROM runtime_operation_steps WHERE operation_id=$1 AND step_id=$2`,[op.operationId,stepId])).rows[0];
 if(!saved||saved.digest!==workspaceResearchActionDigest(input.workspaceResearchAction)||!isDeepStrictEqual(saved.origin,{source:"operation",operationId:op.operationId,stepId})||
  !isDeepStrictEqual(saved.decision,decision)||step?.state!=="received"||step.receipt?.late||!isDeepStrictEqual(step.receipt.payload,op.result))return;
 return decision.state;
}
export async function buildWorkspaceRangeTargetsFromOperation(db:PoolClient,body:RuntimeTurnInput,op:RuntimeOperation):Promise<Record<string,WorkspaceRangeTarget>>{
 if(body.conversationId!==op.conversationId)return {};
 const state=await workspaceResearchStateFromOperation(db,op);
 if(!state)return {};
 const observation=readWorkspaceResearchObservation(body.serverWorkspaceResearchAction);
 const targets:Record<string,WorkspaceRangeTarget>={};
 const add=(target:WorkspaceRangeTarget)=>{
  const digest=createHash("sha256").update(JSON.stringify({conversationId:body.conversationId,operationId:op.operationId,stepId:op.result?.stepId,...target,explicitlyAuthorized:undefined})).digest("hex");
  targets["range:"+digest]=target;
 };
 // The original user observation remains the only adopt candidate. A later
 // revision needs an exact confirmation; the model cannot invent fresh authority.
 if(observation?.range)add({capability:"adopt_research_range",range:observation.range,expectedRevision:state.revision,targetActionId:state.actionId,explicitlyAuthorized:false});
 if(state.range)add({capability:"clear_research_range",expectedRevision:state.revision,targetActionId:state.actionId,
  explicitlyAuthorized:authorizesResearchRangeClear(body.query)&&observation?.expectedRevision===state.revision&&!observation?.range});
 return targets;
}
