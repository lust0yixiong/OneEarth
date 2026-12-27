import {assertRuntimeActionPrivateInput} from "./runtime-action-privacy";
import {isDeepStrictEqual} from "node:util";
import type {PoolClient} from "pg";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {ExecutorBinding,RuntimeActionContext,OperationPreparation} from "./runtime-action-domain";
import type {AgUiResume} from "./ag-ui-interrupt";
import {TaskConflict} from "./task-store";
import {equalExecutorKey,readExecutorAuthority} from "./executor-run-authority";
import {runtimeOperationTransactions as operations} from "./runtime-operations";
import {bindRuntimeModelBudgetOwner} from "./runtime-model-budget";
import {lockWorkspaceResearchState,WorkspaceResearchConflict} from "./workspace-research-state";

export const runtimeActionCheckpointKind="runtime-action-loop.v2";
export const executorWaitEvent={runtimePhase:{phase:"waiting-executor"},executorRecovery:{state:"unconfirmed",code:"PRODUCT_EXECUTOR_OUTCOME_UNKNOWN"}};
export type RuntimeActionSessionInput={binding:ExecutorBinding;context:RuntimeActionContext;phase:number;claimParentHash?:string;resumeView?:RuntimeTurnInput["context"]["workspaceView"];humanAnswer?:unknown};
export async function actionSessionForRun(db:PoolClient,id:string){
 if(!(await db.query("SELECT to_regclass('runtime_action_sessions') AS relation")).rows[0]?.relation)return;
 return (await db.query<{session_id:string;binding:ExecutorBinding;context:RuntimeActionContext;active_run_id:string;active_turn_id:string}>("SELECT * FROM runtime_action_sessions WHERE active_run_id=$1",[id])).rows[0];
}
export async function bindRuntimeActionResume(db:PoolClient,body:RuntimeTurnInput,resume:AgUiResume|undefined,key:unknown,currentContext?:RuntimeTurnInput["context"]){
 if(!resume)return;
 const session=await actionSessionForRun(db,resume.interruptId);if(!session)return;
 const authority=await readExecutorAuthority(db,resume.interruptId);
 if(session.binding.conversationId!==body.conversationId||!authority||!equalExecutorKey(authority.access_hash,key))throw new TaskConflict("原执行器确认卡权限无法核对。");
 assertRuntimeActionPrivateInput({query:body.query,answer:resume.payload},[authority.access_hash],typeof key==="string"?[key]:[]);
 const calls=await db.query<{phase:number;decision:{kind:string}}>("SELECT phase,decision FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase DESC LIMIT 1",[session.session_id]);
 const current=calls.rows[0];if(!current)throw new TaskConflict("原执行器阶段不可核对。");
 if(resume.operation){
  const row=(await db.query<{action:any;context:RuntimeActionContext}>("SELECT action,context FROM runtime_action_admissions WHERE operation_id=$1 AND context#>>'{executorBinding,sessionId}'=$2",[resume.operation.operationId,session.session_id])).rows[0];
  const op=await operations.readInTransaction(db,resume.operation.operationId);
  if(!row||!op||op.activeRunId!==resume.interruptId||op.currentStepId!==resume.operation.stepId)throw new TaskConflict("确认对象不再是原操作。");
  if(resume.status==="resolved"){
   if(row.action.capability==="adopt_research_range"||row.action.capability==="clear_research_range"){
    const state=await lockWorkspaceResearchState(db,body.conversationId);if(state.revision!==row.action.expectedRevision)throw new WorkspaceResearchConflict(state);
   }
   // The admission freezes the phase-derived view, including only verified
   // completed original-page transitions. Never compare against current global
   // state or rewrite this pending confirmation at approval time.
   if((row.action.capability==="present_catalogue"||row.action.capability==="navigate_map")&&(!currentContext?.workspaceView||!isDeepStrictEqual(currentContext.workspaceView,row.context.body?.context.workspaceView)))throw new TaskConflict("原绘制视图已经改变。");
  }
 }else if(current.decision?.kind!=="clarify")throw new TaskConflict("原轮并非执行器追问。");
 const source=session.context.body;
 if(!source?.context||source.conversationId!==body.conversationId||
   !isDeepStrictEqual(session.binding.config,source.config))throw new TaskConflict("原执行器输入或模型绑定缺失。");
 const parentRow=(await db.query<{body:string}>("SELECT body FROM runtime_chat_messages WHERE id=$1",[resume.interruptId])).rows[0];
 const parentBody=parentRow?JSON.parse(parentRow.body) as RuntimeTurnInput:undefined;
 return {...body,context:source.context,config:session.binding.config,deepseekTools:source.deepseekTools,serverWorkspaceResearch:source.serverWorkspaceResearch,
  serverExecutorInput:source.serverExecutorInput,serverRuntimeAction:{binding:session.binding,context:session.context,phase:resume.operation?current.phase:current.phase+1,claimParentHash:authority.access_hash,...(currentContext?.workspaceView?{resumeView:currentContext.workspaceView}:{}),...(resume.operation?(parentBody?.serverRuntimeAction?.humanAnswer!==undefined?{humanAnswer:parentBody.serverRuntimeAction.humanAnswer}:{}):{humanAnswer:resume.payload})}};
}
/** Insert immutable origin binding and move only the active delivery identity.
 * This runs in the same transaction as the new AGUI row and the single claim. */
export async function admitRuntimeActionSession(db:PoolClient,id:string,body:RuntimeTurnInput,resume?:AgUiResume){
 const data=body.serverRuntimeAction;if(!data)return;
 const {binding,context}=data;
 if(binding.conversationId!==body.conversationId||binding.config.executor!==body.config.executor)throw new TaskConflict("原执行器绑定不一致。");
 if(!resume){
  if(binding.originRunId!==id||binding.originTurnId!==body.turnId||binding.sessionId!==id)throw new TaskConflict("新会话没有原执行器身份。");
  await db.query("INSERT INTO runtime_action_sessions(session_id,binding,context,active_run_id,active_turn_id) VALUES($1,$2,$3,$4,$5)",[binding.sessionId,binding,context,id,body.turnId]);
 }else{
  const source=await actionSessionForRun(db,resume.interruptId);
  const parentAuthority=await readExecutorAuthority(db,resume.interruptId);
  if(!parentAuthority||parentAuthority.access_hash!==data.claimParentHash)throw new TaskConflict("原确认授权已改变。");
  if(!source||!isDeepStrictEqual(source.binding,binding)||!isDeepStrictEqual(source.context,context))throw new TaskConflict("原执行器会话已被另一轮领取。");
  if(resume.operation){
   const row=(await db.query<{action:any;context:RuntimeActionContext;preparation:OperationPreparation}>("SELECT action,context,preparation FROM runtime_action_admissions WHERE operation_id=$1 FOR UPDATE",[resume.operation.operationId])).rows[0];
   const op=await operations.readInTransaction(db,resume.operation.operationId,true),step=await operations.readStepInTransaction(db,resume.operation.operationId,resume.operation.stepId);
   if(!row||!op||op.currentStepId!==resume.operation.stepId||op.activeRunId!==resume.interruptId||step?.kind!=="human"||step.state!=="waiting")throw new TaskConflict("原确认步骤已经改变。");
   if(resume.status==="resolved"&&(row.action.capability==="adopt_research_range"||row.action.capability==="clear_research_range")){
    const state=await lockWorkspaceResearchState(db,body.conversationId);if(state.revision!==row.action.expectedRevision)throw new WorkspaceResearchConflict(state);
   }
   if(resume.status==="resolved"&&(row.action.capability==="present_catalogue"||row.action.capability==="navigate_map")&&!isDeepStrictEqual(data.resumeView,row.context.body?.context.workspaceView))throw new TaskConflict("原绘制确认视图已改变。");
   const humanReview=resume.status==="resolved"&&typeof body.clarificationAnswer?.text==="string"&&!!body.clarificationAnswer.text.trim();
   const approved=resume.status==="resolved"&&body.clarificationAnswer?.optionId==="approve"&&body.clarificationAnswer.text===undefined;
   const received=await operations.receiptInTransaction(db,{operationId:op.operationId,stepId:step.stepId,kind:"human",receiptId:id,payload:{approved,runId:id,...(resume.status==="resolved"?{humanResponse:resume.payload}:{})}},{wake:false,resumeRun:{runId:id,conversationId:body.conversationId,turnId:body.turnId}});
   if(received.status!=="accepted")throw new TaskConflict("原确认步骤已有答复。");
   if(approved){
    await db.query("UPDATE runtime_action_admissions SET confirmation=$2 WHERE operation_id=$1",[op.operationId,{kind:"human",runId:id,stepId:step.stepId}]);
    const preparedWait=row.preparation.wait;
    const now=Date.now(),duration=preparedWait.expiresAt!==undefined&&typeof preparedWait.request.startedAt==="number"?preparedWait.expiresAt-preparedWait.request.startedAt:45000;
    const businessWait=preparedWait.kind==="browser"||row.action.capability==="navigate_map"?{...preparedWait,expiresAt:now+duration,request:{...preparedWait.request,startedAt:now}}:preparedWait;
    if(!await operations.waitInTransaction(db,op.operationId,businessWait,row.preparation.checkpoint,{wakeAt:businessWait.kind==="browser"?businessWait.expiresAt:row.preparation.wakeAt,runId:id}))throw new TaskConflict("原确认操作无法继续。");
   }else if(resume.status==="resolved"){
    if(!await operations.rejectHumanInTransaction(db,op.operationId,step.stepId,id,{humanResponse:{status:"not-approved",answer:resume.payload,target:row.action,...(humanReview?{reason:"human-review",reviewOf:{interruptId:resume.interruptId,operationId:op.operationId,stepId:step.stepId}}:{})}}))throw new TaskConflict("原未批准回执无法保存。");
   }else await operations.cancelInTransaction(db,op.operationId,{actionReceipt:{operationId:op.operationId,stepId:step.stepId,capability:row.action.capability,status:"cancelled"}},{settleWithRun:true});
   if(humanReview){
    const siblings=(await db.query<{operation_id:string;action:unknown;confirmation:{kind:string}}>("SELECT operation_id,action,confirmation FROM runtime_action_admissions WHERE context#>>'{executorBinding,sessionId}'=$1 AND operation_id<>$2",[binding.sessionId,op.operationId])).rows;
    for(const sibling of siblings){
     const pending=await operations.readInTransaction(db,sibling.operation_id,true);
     if(!pending||pending.input.executorCycle!==op.input.executorCycle||sibling.confirmation.kind!=="pending"||!["queued","running"].includes(pending.status)||!pending.currentStepId)continue;
     const wait=await operations.readStepInTransaction(db,pending.operationId,pending.currentStepId);
     if(wait?.kind!=="human"||wait.state!=="waiting")continue;
     const superseded=await operations.receiptInTransaction(db,{operationId:pending.operationId,stepId:wait.stepId,kind:"human",receiptId:id+":superseded:"+wait.stepId,
      payload:{approved:false,runId:id,humanReview:{operationId:op.operationId,stepId:step.stepId}}},{wake:false,resumeRun:{runId:id,conversationId:body.conversationId,turnId:body.turnId}});
     if(superseded.status!=="accepted"||!await operations.rejectHumanInTransaction(db,pending.operationId,wait.stepId,id,{humanResponse:{status:"not-approved",reason:"superseded-by-human-review",answer:resume.payload,target:sibling.action,
      reviewOf:{interruptId:resume.interruptId,operationId:op.operationId,stepId:step.stepId}}}))throw new TaskConflict("旧未批准动作无法原子登记人工复核事实。");
    }
   }
  }
  // Preserve origin ownership and budget on every accepted operation. Rebind
  // only pending operations to the new public delivery run.
  const rows=await db.query<{operation_id:string}>("SELECT operation_id FROM runtime_action_admissions WHERE context#>>'{executorBinding,sessionId}'=$1",[binding.sessionId]);
  for(const row of rows.rows){const op=await operations.readInTransaction(db,row.operation_id);if(op&&op.input.executorCancelScope!=="independent"&&["queued","running"].includes(op.status))await operations.linkRunInTransaction(db,op.operationId,{runId:id,conversationId:body.conversationId,turnId:body.turnId});}
  if(resume.status==="cancelled"){
   // Chat admission ends this run after reclaiming all of its operations.
   for(const row of rows.rows){const op=await operations.readInTransaction(db,row.operation_id,true);if(op&&op.input.executorCancelScope!=="independent"&&["queued","running"].includes(op.status)){
    const retained=op.kind==="discover-materials"?(await import("./workspace-discovery-cancellation")).cancelledWorkspaceDiscoveryReceipt(op):undefined;
    await operations.cancelInTransaction(db,op.operationId,retained??op.result??(op.kind==="workspace-map"?{result:op.input.retained}:undefined),{settleWithRun:true});
   }}
  }
  if(resume.operation&&resume.status==="resolved"&&body.clarificationAnswer?.optionId==="approve"){
   const op=await operations.readInTransaction(db,resume.operation.operationId);
   if(op?.kind==="workspace-map"&&op.currentStepId){const step=await operations.readStepInTransaction(db,op.operationId,op.currentStepId);if(step)await (await import("./runtime-map-operation")).projectMapEffectInitial(db,op,step);}
  }
  if(!(await db.query("UPDATE runtime_action_sessions SET active_run_id=$3,active_turn_id=$4 WHERE session_id=$1 AND active_run_id=$2",[binding.sessionId,resume.interruptId,id,body.turnId])).rowCount)throw new TaskConflict("原执行器会话已被领取。");
 }
 await bindRuntimeModelBudgetOwner(db,id,binding.budgetOwnerId);
}
