import {isDeepStrictEqual} from "node:util";
import {
 authorizesWorkspaceViewAction,workspaceViewActionAllowed,type WorkspaceViewAction,type WorkspaceViewContext,
} from "../src/domain/workspace-view-context";
import {createClarificationPrompt} from "../src/domain/clarification";
import {readWorkspaceEffectReceipt,type WorkspaceControlCommand} from "../src/domain/workspace-action-effect";
import {resolveWorkspaceForestPublication} from "./workspace-forest-publication";
import {resolveWorkspaceC40Publication} from "./workspace-c40-publication";
import {runtimeActionDigest} from "./runtime-action-admission";
import {TaskConflict} from "./task-store";
import type {RuntimeActionDomain} from "./runtime-action-domain";

export function hasMapControlGrant(query:string,action:WorkspaceViewAction,view:WorkspaceViewContext|undefined){
 if(!authorizesWorkspaceViewAction(query)||!mapControlAllowed(view,action))return false;
 const control=view?.activeLayer?.controls.find(item=>item.id===action.controlId);
 if(!control)return false;
 const dates=query.match(/\b\d{4}-\d{2}-\d{2}\b/gu);
 if(dates?.length)return dates.every(date=>date===action.valueId);
 const normalized=query.normalize("NFKC").toLowerCase();
 const choice=control.options.find(item=>item.id===action.valueId);
 if(choice&&[choice.id,choice.label].some(value=>normalized.includes(value.normalize("NFKC").toLowerCase())))return true;
 if(control.ordered){
  const index=control.options.findIndex(item=>item.id===control.current.id);
  const step=/上一(?:项|期|页|帧|个)|前一个/u.test(query)?-1:/下一(?:项|期|页|帧|个)|后一个/u.test(query)?1:0;
  if(step&&index>=0&&control.options[index+step]?.id===action.valueId)return true;
 }
 return false;
}

export function mapControlAllowed(view:WorkspaceViewContext|undefined,action:WorkspaceViewAction){
 const published=action.layerId==="forest"&&action.controlId==="time"||action.layerId==="c40"&&action.controlId==="city";
 return view?.surface==="earth"&&(!published||!!action.publicationRevision)&&workspaceViewActionAllowed(view,action,publication=>publication.revision===action.publicationRevision);
}

export async function verifyMapControlPublication(view:WorkspaceViewContext,action:WorkspaceViewAction,signal:AbortSignal){
 if(!mapControlAllowed(view,action))return false;
 if(!action.publicationRevision)return workspaceViewActionAllowed(view,action);
 if(action.layerId==="forest"){
  const current=await resolveWorkspaceForestPublication(view,signal);
  return current.proof?.revision===action.publicationRevision&&current.lookup?.({mode:"exact",date:action.valueId}).choice?.id===action.valueId;
 }
 if(action.layerId==="c40"){
  const current=await resolveWorkspaceC40Publication(view,action.valueId,signal,{semanticDecision:true});
  return current.proof?.revision===action.publicationRevision&&current.lookup?.(action.valueId).choice?.id===action.valueId;
 }
 return false;
}

export function workspaceControlActionDomain():RuntimeActionDomain{
 return {capabilities:["set_map_control"],async prepare(db,context,operation){
  if(operation.capability!=="set_map_control")throw new TaskConflict("地图控件领域不受理此能力。");
  const {action,view}=operation.target;
  const body=context.body,runId=context.originRunId,turnId=context.turnId;
  if(!body||!runId||!turnId||!context.pageHash||!isDeepStrictEqual(view,body.context.workspaceView)||!mapControlAllowed(view,action))
   throw new TaskConflict("地图控件缺少原页面或可核对的发布选项。");
  const targetRevision=runtimeActionDigest({view,action,operationId:context.operationId,research:context.frozen.researchRevision});
  const command:WorkspaceControlCommand={kind:"workspace-control",expectedView:view,action,targetRevision};
  const startedAt=Date.now(),expiresAt=startedAt+45_000;
  const retained={message:"已受理原地图控件切换，等待原页面的实际回执。"};
  // Start with a service step. The claiming worker rechecks the frozen
  // publication before exposing an executable command to the original page.
  return {kind:"workspace-map",confirmationPrompt:createClarificationPrompt("confirmation","确认将原地图控件切换到「"+action.valueId+"」？")!,
   input:{body,retained,pageHash:context.pageHash,executorAction:true,executionRunId:runId,executionTurnId:turnId,control:command},
   checkpoint:{stepId:context.stepId,cancelledResult:retained,failedResult:retained},
   wait:{stepId:context.stepId,kind:"service",request:{capability:"set_map_control"},expiresAt},wakeAt:startedAt};
 },receipt(op){
  const command=op.input.control as WorkspaceControlCommand|undefined;
  if(op.kind!=="workspace-map"||!command||!["complete","failed","cancelled"].includes(op.status))return;
  const receipt=readWorkspaceEffectReceipt(op.result?.control);
  return {operationId:op.operationId,stepId:op.currentStepId??String(op.checkpoint?.stepId??op.input.runtimeActionStepId),capability:"set_map_control",
   status:op.status as "complete"|"failed"|"cancelled",...(receipt?.kind==="workspace-control"?{result:{...receipt,action:command.action}}:{})};
 }};
}
