import {isDeepStrictEqual} from "node:util";
import type {PoolClient} from "pg";
import {runtimeOperationTransactions,type RuntimeOperation,type RuntimeOperationStep} from "./runtime-operations";
import type {RuntimeActionContext} from "./runtime-action-domain";
import type {RuntimeCatalogueQueryTarget,RuntimeNavigationResolution} from "../src/domain/runtime-action";
import {readWorkspaceEffectReceipt,type WorkspaceEffectCommand,type WorkspaceEffectReceipt} from "../src/domain/workspace-action-effect";
import {validFlightMapReceipt,matchesFlightGround} from "../src/domain/flight-catalogue";
import {mergeWorkspaceEffectReceipt} from "./postgres-workspace-effects";
import {runtimeActionDigest,runtimeActionRequestDigest} from "./runtime-action-admission";
import {explicitMapNavigation} from "./navigation-command-grant";
import {sameNavigationView} from "../src/domain/navigation-view";
import {readResearchRangeScope} from "../src/domain/research-range";
import {sameResearchFilters} from "../src/domain/workspace-research-state";

const near=(a:number,b:number)=>Math.abs((((a-b+180)%360+360)%360)-180)<=.5;
export function validNavigationViewReceipt(command:Extract<WorkspaceEffectCommand,{kind:"flight"}>,receipt:Extract<WorkspaceEffectReceipt,{kind:"flight"}>,startedAt:number,expiresAt:number){
 const result=receipt.resultingView,view=result?.view,expected=command.expectedView,ground=receipt.flight.state==="arrived"?receipt.flight.ground:undefined;
 if(!result||!view?.map||!expected?.map||!ground||!command.targetRevision||result.targetRevision!==command.targetRevision||
  result.observedAt<startedAt-10000||result.observedAt>expiresAt||result.observedAt>Date.now()+10000||
  !near(view.map.camera.center[0],ground.point[0])||Math.abs(view.map.camera.center[1]-ground.point[1])>.5||
  Math.abs(view.map.camera.zoom-command.camera.zoom)>Math.max(1,command.camera.zoom*.05))return false;
 return sameNavigationView(view,{...expected,map:{...expected.map,camera:view.map.camera}});
}

/** Reconstruct an arrival only from the original durable resolution dispatch
 * and the matching original-page browser step. A shaped flight JSON is not proof. */
export function navigationFlightFromSteps(op:RuntimeOperation,steps:RuntimeOperationStep[]){
 const navigation=op.input.navigation as {place?:unknown;expectedView?:unknown}|undefined;
 const resolutionStep=steps.find(step=>step.stepId===op.input.runtimeActionStepId&&step.kind==="service"&&step.request.capability==="navigate_map");
 const resolution=resolutionStep?.receipt?.payload.resolution as RuntimeNavigationResolution|undefined;
 if(op.kind!=="workspace-map"||!navigation||!resolutionStep||resolutionStep.state!=="received"||resolutionStep.receipt?.late||
  !resolutionStep.requestId||resolutionStep.receipt?.receiptId!==resolutionStep.requestId||!resolution||resolution.place!==navigation.place||resolutionStep.request.place!==navigation.place)return;
 const step=steps.find(step=>step.kind==="browser"&&step.ordinal>resolutionStep.ordinal&&(step.request.command as {kind?:unknown}|undefined)?.kind==="flight");
 const command=step?.request.command as Extract<WorkspaceEffectCommand,{kind:"flight"}>|undefined;
 const receipt=readWorkspaceEffectReceipt(step?.receipt?.payload);
 if(!step||!command||step.state!=="received"||step.receipt?.late||step.owner!==op.input.pageHash||step.receipt?.receiptId!==step.stepId||
  receipt?.kind!=="flight"||!validFlightMapReceipt(receipt.flight)||receipt.flight.state!=="arrived"||!isDeepStrictEqual(command.camera,resolution.camera)||
  command.placeLabel!==resolution.label||!isDeepStrictEqual(command.expectedView,navigation.expectedView)||!step.expiresAt||typeof step.request.startedAt!=="number")return;
 const effect={version:1 as const,conversationId:op.conversationId,runId:op.runId!,turnId:op.turnId!,actionId:op.operationId,effectId:step.stepId,
  kind:"flight" as const,status:"waiting" as const,expiresAt:step.expiresAt,command};
 if(!mergeWorkspaceEffectReceipt(effect,receipt,step.request.startedAt,step.receipt!.receivedAt)||
  !validNavigationViewReceipt(command,receipt,step.request.startedAt,step.expiresAt))return;
 return {resolution,step,flight:receipt.flight,resultingView:receipt.resultingView!.view};
}

export async function arrivalCatalogueFromOperation(db:PoolClient,op:RuntimeOperation,context:RuntimeActionContext){
 if(!context.executorBinding||!op.input.navigation||op.kind!=="workspace-map"||op.status!=="complete"||op.input.executorSessionId!==context.executorBinding.sessionId||
  op.runId!==context.executorBinding.originRunId||op.turnId!==context.executorBinding.originTurnId||op.conversationId!==context.conversationId||op.input.pageHash!==context.pageHash)return;
 const row=(await db.query<any>("SELECT action,digest,request_digest,context,preparation,confirmation FROM runtime_action_admissions WHERE operation_id=$1",[op.operationId])).rows[0];
 const action=row?.action,original=row?.context as RuntimeActionContext|undefined;
 if(action?.capability!=="navigate_map"||!original||action.target?.arrivalCatalogue===undefined||row.digest!==runtimeActionDigest(action)||
  row.digest!==op.input.runtimeActionDigest||!isDeepStrictEqual(action,op.input.runtimeAction)||row.request_digest!==runtimeActionRequestDigest(original,action)||
  original.operationId!==op.operationId||original.stepId!==op.input.runtimeActionStepId||original.frozen.researchRevision!==op.input.researchRevision||
  !isDeepStrictEqual(original.navigationTargets?.[action.targetRef],action.target)||action.target.query!==original.body?.query||action.target.turnId!==original.body?.turnId||
  original.pageHash!==op.input.pageHash||original.accessHash!==op.input.accessHash||original.originRunId!==op.runId||original.turnId!==op.turnId||
  !isDeepStrictEqual(original.executorBinding,context.executorBinding)||row.preparation?.kind!==op.kind||
  Object.entries(row.preparation.input).some(([key,value])=>!isDeepStrictEqual(op.input[key],value))||
  row.confirmation?.kind!=="explicit-user"||row.confirmation.actionDigest!==row.digest||row.confirmation.requestDigest!==row.request_digest||
  !isDeepStrictEqual(explicitMapNavigation(original.body?.query??""),{place:action.place,arrivalCatalogue:action.target.arrivalCatalogue}))return;
 const result=op.result?.navigation as {resolution?:unknown;flight?:unknown;status?:unknown}|undefined;
 const steps=await runtimeOperationTransactions.stepsInTransaction(db,op.operationId),arrival=navigationFlightFromSteps(op,steps);
 if(!arrival||!isDeepStrictEqual(result?.resolution,arrival.resolution)||!isDeepStrictEqual(result?.flight,arrival.flight)||result?.status!=="arrived")return;
 const scope=readResearchRangeScope({...(op.result?.arrivalScope as Record<string,unknown>??{}),conditionRevision:Math.max(1,Number(op.input.researchRevision))});
 const authorized=steps.find(step=>step.kind==="service"&&step.request.capability==="authorize-navigation-arrival"&&step.request.flightStepId===arrival.step.stepId);
 if(!scope||!matchesFlightGround(arrival.flight.ground,scope.selection)||!sameResearchFilters(scope.coverageScope.summary.filters,original.body!.context.filters)||
  !authorized||authorized.state!=="received"||authorized.receipt?.late||!authorized.requestId||authorized.receipt?.receiptId!==authorized.requestId||
  !isDeepStrictEqual(authorized.receipt.payload.scope,scope))return;
 const target:RuntimeCatalogueQueryTarget={capability:"query_catalogue",scope,expectedResearchRevision:context.frozen.researchRevision,
  navigationSource:{operationId:op.operationId,stepId:arrival.step.stepId}};
 return {targetRef:"arrival:"+op.operationId+":"+arrival.step.stepId,target,resultingView:arrival.resultingView,beforeView:original.body!.context.workspaceView};
}
