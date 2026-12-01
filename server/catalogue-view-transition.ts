import {isDeepStrictEqual} from "node:util";
import type {PoolClient} from "pg";
import {runtimeOperationTransactions,type RuntimeOperation,type RuntimeOperationStep} from "./runtime-operations";
import {runtimeActionDigest} from "./runtime-action-admission";
import type {RuntimeActionContext,OperationPreparation} from "./runtime-action-domain";
import type {RuntimeAction} from "../src/domain/runtime-action";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {readMapApplicationInTransaction} from "./workspace-map-application";
import {readWorkspaceEffectReceipt,type WorkspaceCatalogueApplication,type WorkspaceEffectCommand,type WorkspaceEffectReceipt} from "../src/domain/workspace-action-effect";
import {cataloguePresentationTarget,catalogueSourceOwner} from "../src/domain/catalogue-presentation";
import {sameCatalogueView,validCatalogueAppliedView} from "../src/domain/catalogue-view-transition";
import type {WorkspaceViewContext} from "../src/domain/workspace-view-context";

export function validCatalogueViewReceipt(op:RuntimeOperation,step:RuntimeOperationStep,command:WorkspaceEffectCommand,
 receipt:WorkspaceEffectReceipt,application:WorkspaceCatalogueApplication|undefined,now:number){
 if(command.kind!=="catalogue-presentation"||receipt.kind!=="catalogue-presentation"||!receipt.resultingView)return false;
 const after=receipt.resultingView,target=command.target,body=op.input.body as RuntimeTurnInput|undefined;
 const startedAt=Number(step.request.startedAt);
 if(!command.expectedView||!sameCatalogueView(command.expectedView,body?.context.workspaceView)||
   !command.targetRevision||after.targetRevision!==command.targetRevision||after.observedAt<startedAt||after.observedAt>now+10000||
   step.expiresAt!==undefined&&after.observedAt>step.expiresAt||!application||application.state!=="applied"||
   application.operationId!==op.operationId||application.stepId!==step.stepId||application.targetRevision!==command.targetRevision||
   application.observedAt>after.observedAt||application.batchId!==target.batchId||application.coverageRevision!==target.coverageRevision||
   !isDeepStrictEqual(application.items,target.items))return false;
 const source=catalogueSourceOwner(target);
 if(application.sourceRunId!==source.runId||application.sourceTurnId!==source.turnId||
   !isDeepStrictEqual(cataloguePresentationTarget(command.result,{runId:target.runId,turnId:target.turnId,conversationId:target.conversationId},source),target)||
   receipt.presentation.batchId!==target.batchId||receipt.presentation.coverageRevision!==target.coverageRevision||
   receipt.presentation.items.length!==target.items.length||!target.items.every(expected=>receipt.presentation.items.some(item=>
    item.datasetId===expected.datasetId&&item.version===expected.version&&item.state==="rendered"&&item.observedAt<=after.observedAt)))return false;
 return validCatalogueAppliedView(after.view,command.result,command.expectedView);
}

/** A view successor is inherited only from the original complete, non-late
 * operation. Missing application/render facts and historical/cancelled steps
 * remain readable but cannot replace the executor's frozen view baseline. */
export async function readCompletedCatalogueViewTransition(db:PoolClient,operation:RuntimeOperation,pageHash:string|undefined):Promise<{
 operationId:string;stepId:string;targetRevision:string;beforeView:WorkspaceViewContext;resultingView:WorkspaceViewContext
}|undefined>{
 const op=await runtimeOperationTransactions.readInTransaction(db,operation.operationId);
 if(!op||op.kind!=="workspace-map"||op.status!=="complete"||!op.input.executorAction||!pageHash||op.input.pageHash!==pageHash)return;
 const row=(await db.query<{action:RuntimeAction;digest:string;context:RuntimeActionContext;preparation:OperationPreparation}>(
  "SELECT action,digest,context,preparation FROM runtime_action_admissions WHERE operation_id=$1",[op.operationId])).rows[0];
 if(!row||row.action.capability!=="present_catalogue"||row.digest!==runtimeActionDigest(row.action)||op.input.runtimeActionDigest!==row.digest||
   !isDeepStrictEqual(op.input.runtimeAction,row.action)||row.context.pageHash!==pageHash||row.context.operationId!==op.operationId||
   row.context.conversationId!==op.conversationId||!row.context.executorBinding||
   row.context.executorBinding.sessionId!==op.input.executorSessionId||row.context.executorBinding.originRunId!==op.runId||
   row.context.executorBinding.originTurnId!==op.turnId||row.context.accessHash!==op.input.accessHash||
   !isDeepStrictEqual(row.context.body,op.input.body)||
   !isDeepStrictEqual(op.input.source,row.action.target))return;
 const steps=await runtimeOperationTransactions.stepsInTransaction(db,op.operationId);
 const step=steps.filter(step=>step.kind=="browser"&&step.state==="received"&&!step.receipt?.late).at(-1);
 if(!step||!step.receipt||step.owner!==pageHash)return;
 const command=step.request.command as WorkspaceEffectCommand,receipt=readWorkspaceEffectReceipt(step.receipt.payload);
 if(command.kind!=="catalogue-presentation"||!receipt||receipt.kind!=="catalogue-presentation"||!receipt.resultingView||
   !sameCatalogueView(command.expectedView,row.context.body?.context.workspaceView)||
   !isDeepStrictEqual(command,(row.preparation.wait.request.command as WorkspaceEffectCommand)))return;
 const application=await readMapApplicationInTransaction(db,op.operationId,step.stepId);
 if(!validCatalogueViewReceipt(op,step,command,receipt,application,step.receipt.receivedAt))return;
 return {operationId:op.operationId,stepId:step.stepId,targetRevision:receipt.resultingView.targetRevision,
  beforeView:command.expectedView!,resultingView:receipt.resultingView.view};
}
