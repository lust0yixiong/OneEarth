import {isDeepStrictEqual} from "node:util";
import {createClarificationPrompt} from "../src/domain/clarification";
import {readWorkspaceEffectReceipt,type WorkspaceCollectionCommand} from "../src/domain/workspace-action-effect";
import {resolveWorkspaceCollectionTarget,type WorkspaceCollectionTarget} from "../src/domain/workspace-collection-action";
import type {RuntimeActionDomain} from "./runtime-action-domain";
import {runtimeActionDigest} from "./runtime-action-admission";
import {TaskConflict} from "./task-store";
import {writeAgUiWorkspaceEffect} from "./ag-ui-persistence";

export function hasWorkspaceCollectionGrant(query:string,target:WorkspaceCollectionTarget,visibleIds:string[]=[]){
 const value=query.trim();
 if(/[？?]|不要|不必|无需|不用|别|是否|假如|如果|如何|为什么|怎么|先确认|等我确认/u.test(value))return false;
 const command=value.replace(/^(?:(?:请|帮我|麻烦)\s*)+/u,"");
 switch(target.kind){
  case "open-saved":return /^(?:打开|查看|显示)(?:我(?:的)?|已)?收藏/u.test(command);
  case "open-research-lists":return /^(?:打开|查看|显示)(?:我(?:的)?|已保存的?)?研究清单/u.test(command);
  case "return-to-results":return /^(?:返回|回到)(?:原来|原|候选)?(?:列表|结果|候选)/u.test(command);
  case "save-checked":return /(?:保存|存入|存到)/u.test(command)&&/(?:已?勾选|已选|选中的?)\s*(?:的)?\s*(?:资料|条目|项|这|这几项)/u.test(command);
  case "save-current":return /(?:保存|存入|存到)/u.test(command)&&/(?:当前|这份|本条|这条)(?:一项|这份)?(?:资料|数据|条目)?/u.test(command)&&!/整批|批次|勾选/u.test(command);
  case "save-batch":return /(?:保存|存入|存到)/u.test(command)&&/整批|当前批次|这批|本批|全部候选/u.test(command);
  case "open-candidate":case "compare-candidates":{
   if(target.kind==="open-candidate"?!/^(?:打开|查看)/u.test(command):!/(?:比较|对照|对比)/u.test(command))return false;
   const numerals=["零","一","二","三","四","五","六","七","八","九"];
   const indices=[...command.matchAll(/第\s*(1[0-6]|[1-9]|十[一二三四五六]?|[一二三四五六七八九])/gu)].map(([,n])=>
    /^\d/u.test(n)?Number(n):n.startsWith("十")?10+(n[1]?numerals.indexOf(n[1]):0):numerals.indexOf(n));
   const chosen=indices.map(index=>visibleIds[index-1]).sort(),expected=target.items.map(item=>item.id).sort();
   return chosen.every(Boolean)&&isDeepStrictEqual(chosen,expected);
  }
 }
}

export function workspaceCollectionActionDomain():RuntimeActionDomain{
 return {capabilities:["workspace_collection"],async prepare(db,context,action){
  if(action.capability!=="workspace_collection")throw new TaskConflict("工作台资料领域不受理此能力。");
  const body=context.body,runId=context.originRunId,turnId=context.turnId,pageHash=context.pageHash;
  const view=body?.context.workspaceView,snapshot=body?.context.workspaceCollection;
  const target=snapshot&&resolveWorkspaceCollectionTarget(snapshot,action.proposal);
  if(!runId||!turnId||!pageHash||!view||!target||!isDeepStrictEqual(target,action.target))
   throw new TaskConflict("当前工作台找不到可核对的原候选或保存集合。");
  const startedAt=Date.now(),expiresAt=startedAt+45_000;
  const targetRevision=runtimeActionDigest({operationId:context.operationId,view,target,researchRevision:context.frozen.researchRevision});
  const command:WorkspaceCollectionCommand={kind:"workspace-collection",expectedView:view,target,targetRevision};
  const prompt=createClarificationPrompt("confirmation",target.kind.startsWith("save-")
   ?"确认保存原工作台已选定的 "+target.items.length+" 项资料及其原版次？":"确认在原工作台执行这项资料视图操作？")!;
  const retained={message:"已登记原工作台资料动作，等待原页面效果回执。"};
  if(context.confirmed)await writeAgUiWorkspaceEffect(db,runId,{
   version:1,conversationId:context.conversationId,runId,turnId,runtimeAction:true,actionId:context.operationId,operationId:context.operationId,
   effectId:context.stepId,stepId:context.stepId,stepOrder:1,kind:command.kind,status:"waiting",expiresAt},command);
  return {kind:"workspace-map",confirmationPrompt:prompt,
   input:{body,retained,pageHash,executorAction:true,executionRunId:runId,executionTurnId:turnId,collection:command},
   checkpoint:{stepId:context.stepId,cancelledResult:retained,failedResult:retained},
   wait:{stepId:context.stepId,kind:"browser",request:{command,startedAt},owner:pageHash,expiresAt},wakeAt:expiresAt};
 },receipt(op){
  const command=op.input.collection as WorkspaceCollectionCommand|undefined;
  if(op.kind!=="workspace-map"||!command||!["complete","failed","cancelled"].includes(op.status))return;
  const receipt=readWorkspaceEffectReceipt(op.result?.collection);
  return {operationId:op.operationId,stepId:op.currentStepId??String(op.checkpoint?.stepId??op.input.runtimeActionStepId),capability:"workspace_collection",
   status:op.status as "complete"|"failed"|"cancelled",...(receipt?.kind==="workspace-collection"?{result:{...receipt,operation:command.target.kind,
    items:command.target.items.map(({id,version,publicationVersion})=>({id,version,...(publicationVersion!==undefined?{publicationVersion}:{})}))}}:{})};
 }};
}
