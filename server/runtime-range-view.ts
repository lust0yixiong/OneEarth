import {isDeepStrictEqual} from "node:util";
import type {PoolClient} from "pg";
import type {WorkspaceViewContext} from "../src/domain/workspace-view-context";
import {readWorkspaceResearchAction,readWorkspaceResearchState,type WorkspaceResearchState} from "../src/domain/workspace-research-state";
import type {RuntimeAction} from "../src/domain/runtime-action";
import type {RuntimeActionContext,OperationPreparation} from "./runtime-action-domain";
import {runtimeActionDigest,runtimeActionRequestDigest} from "./runtime-action-admission";
import {runtimeOperationTransactions,type RuntimeOperation} from "./runtime-operations";
import {workspaceResearchStateFromOperation} from "./workspace-research-operation";

/** Only the clear control is derived from a verified own range receipt. Keep
 * every other field and non-clear operation in its original order. This is the
 * insertion order of availableChatOperations, not an intent/authority rule. */
export function canonicalResearchRangeControl(view:WorkspaceViewContext|undefined,hasRange:boolean):WorkspaceViewContext|undefined{
 if(!view)return;
 if(view.operations===undefined&&!hasRange)return view;
 const operations:NonNullable<WorkspaceViewContext["operations"]>=(view.operations??[]).filter(kind=>kind!=="clear-research-range");
 if(hasRange){
  const after=new Set(["present-catalogue","return-to-results","save-current","save-batch","save-checked"]);
  const next=operations.findIndex(kind=>after.has(kind));
  operations.splice(next<0?operations.length:next,0,"clear-research-range");
 }
 return {...view,operations};
}
export function sameOwnResearchOperation(context:RuntimeActionContext,op:RuntimeOperation){
 const binding=context.executorBinding;
 return !!binding&&Number.isSafeInteger(op.input.executorCycle)&&Number(op.input.executorCycle)>=0&&Number.isSafeInteger(op.input.executorCallOrder)&&Number(op.input.executorCallOrder)>=0&&op.kind==="workspace-research-range"&&op.conversationId===context.conversationId&&op.conversationId===binding.conversationId&&
  op.runId===binding.originRunId&&op.turnId===binding.originTurnId&&op.input.executorSessionId===binding.sessionId;
}
/** Re-read the original complete operation and sealed authority snapshot. Domain
 * state is inherited only after its exact ledger, frozen target, service step,
 * and original business action receipt all agree; never read current scope. */
export async function readOwnResearchRangeState(db:PoolClient,context:RuntimeActionContext,operation:RuntimeOperation):Promise<WorkspaceResearchState|undefined>{
 const op=await runtimeOperationTransactions.readInTransaction(db,operation.operationId);
 if(!op||op.status!=="complete"||!sameOwnResearchOperation(context,op))return;
 const row=(await db.query<{action:RuntimeAction;digest:string;request_digest:string;context:RuntimeActionContext;preparation:OperationPreparation}>(
  "SELECT action,digest,request_digest,context,preparation FROM runtime_action_admissions WHERE operation_id=$1",[op.operationId])).rows[0];
 if(!row||!isDeepStrictEqual(row.context.executorBinding,context.executorBinding)||row.context.operationId!==op.operationId||
  row.context.conversationId!==op.conversationId||row.context.originRunId!==op.runId||row.context.turnId!==op.turnId||
  row.context.accessHash!==op.input.accessHash||row.context.accessHash!==context.accessHash||
  row.digest!==op.input.runtimeActionDigest||runtimeActionDigest(row.action)!==row.digest||!isDeepStrictEqual(row.action,op.input.runtimeAction)||
  runtimeActionRequestDigest(row.context,row.action)!==row.request_digest||row.preparation.kind!==op.kind||
  Object.entries(row.preparation.input).some(([key,value])=>!isDeepStrictEqual(op.input[key],value)))return;
 const action=readWorkspaceResearchAction(op.input.workspaceResearchAction),before=readWorkspaceResearchState(op.input.beforeState,op.conversationId);
 if(!action||!before||row.context.actionId!==action.actionId||row.context.frozen.researchRevision!==before.revision||action.expectedRevision!==before.revision||
  op.input.stepId!==row.context.stepId||row.preparation.wait.kind!=="service"||row.preparation.wait.stepId!==row.context.stepId||row.preparation.wait.request.actionId!==action.actionId)return;
 const proposal=row.action;
 if(proposal.capability!=="adopt_research_range"&&proposal.capability!=="clear_research_range"||proposal.expectedRevision!==before.revision||
  (proposal.capability==="adopt_research_range"?action.kind!=="adopt-research-range"||!isDeepStrictEqual(proposal.range,action.range):action.kind!=="clear-research-range"))return;
 const target=row.context.rangeTargets?.[proposal.targetRef];
 if(!target||target.capability!==proposal.capability||target.expectedRevision!==before.revision||target.targetActionId!==before.actionId||
  proposal.capability==="adopt_research_range"&&!isDeepStrictEqual(target.range,proposal.range))return;
 const result=op.result;
 if(!result||result.operationId!==op.operationId||result.stepId!==row.context.stepId||result.actionId!==action.actionId||
  result.beforeRevision!==before.revision||result.beforeActionId!==before.actionId)return;
 const state=await workspaceResearchStateFromOperation(db,op);
 if(!state||state.revision!==before.revision+1||state.actionId!==action.actionId)return;
 return state;
}
