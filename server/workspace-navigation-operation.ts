import {isDeepStrictEqual} from "node:util";
import type {RuntimeActionDomain,RuntimeActionContext} from "./runtime-action-domain";
import type {RuntimeNavigationResult,RuntimeNavigationTarget} from "../src/domain/runtime-action";
import {runtimeActionDigest} from "./runtime-action-admission";
import {createClarificationPrompt} from "../src/domain/clarification";
import {flightCatalogueIntent} from "../src/domain/flight-catalogue";
import {explicitMapNavigation} from "./navigation-command-grant";
import {navigationTarget} from "./place-lookup";
import {TaskConflict} from "./task-store";
import {modelSafeText} from "./model-context-safety";

/** This identity grants an intent proposal for the original input, not invented
 * coordinates or a research scope. The user reviews the exact proposed place. */
export function buildNavigationTargets(body:NonNullable<RuntimeActionContext["body"]>):Record<string,RuntimeNavigationTarget>{
 const view=body.context.workspaceView;
 if(view?.surface!=="earth"||view.map?.mode!=="catalog")return {};
 const explicit=explicitMapNavigation(body.query);if(!explicit)return {};
 const target:RuntimeNavigationTarget={capability:"navigate_map",query:body.query,turnId:body.turnId,place:explicit.place,explicitlyAuthorized:true,...(explicit.arrivalCatalogue?{arrivalCatalogue:explicit.arrivalCatalogue}:{})};
 return {["navigation:"+runtimeActionDigest({conversationId:body.conversationId,target,view})]:target};
}

export function navigationActionDomain():RuntimeActionDomain{
 return {capabilities:["navigate_map"],async prepare(_db,context,action){
  if(action.capability!=="navigate_map")throw new TaskConflict("地图导航领域不受理此能力。");
  const allowed=context.navigationTargets?.[action.targetRef],body=context.body,view=body?.context.workspaceView;
  if(!body||!context.pageHash||!context.originRunId||!context.turnId||view?.surface!=="earth"||view.map?.mode!=="catalog"||
   !allowed||!isDeepStrictEqual(allowed,action.target)||allowed.query!==body.query||allowed.turnId!==body.turnId||allowed.place!==action.place||!allowed.explicitlyAuthorized||
   !action.place.trim()||action.place.length>200||modelSafeText(action.place)!==action.place)
   throw new TaskConflict("地图导航缺少原输入、原页面或可核对的目标。");
  const startedAt=Date.now(),expiresAt=startedAt+45_000;
  const retained={message:"已保存原地图导航提案，等待定位来源和原页面实际到达回执。"};
  return {kind:"workspace-map",confirmationPrompt:createClarificationPrompt("confirmation",
   "确认将原地球页面定位到「"+action.place+"」？定位来源由服务端核对，只移动视图，不采用研究范围、查询目录或加载新资料。")!,
   input:{body,retained,pageHash:context.pageHash,executorAction:true,executionRunId:context.originRunId,executionTurnId:context.turnId,
    navigation:{place:action.place,targetRef:action.targetRef,target:action.target,expectedView:view},researchRevision:context.frozen.researchRevision},
   checkpoint:{stepId:context.stepId,cancelledResult:retained,failedResult:retained},
   wait:{stepId:context.stepId,kind:"service",request:{capability:"navigate_map",place:action.place,startedAt},expiresAt},wakeAt:startedAt};
 },receipt(op){
  if(op.kind!=="workspace-map"||!op.input.navigation||!["complete","failed","cancelled"].includes(op.status))return;
  const result=op.result?.navigation as RuntimeNavigationResult|undefined;
  return {operationId:op.operationId,stepId:String(op.input.runtimeActionStepId),capability:"navigate_map",
   status:op.status as "complete"|"failed"|"cancelled",result:result??{status:op.status==="cancelled"?"cancelled":"unavailable"}};
 }};
}
