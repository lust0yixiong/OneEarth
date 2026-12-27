import {readAnswerProjection} from "./answer-projection";
import {archivedResearchObjects} from "./research-object-archive";
import {historyReply,type HistoryReply} from "./history-reply";
import {sameOriginRequest} from "./same-origin-request";
import {readResearchDelivery,type ResearchDelivery} from "./research-delivery";
import {matchesTaskIdentity,readTaskLifecycle,type TaskLifecycle} from "./task-lifecycle-client";
import type {DiscoveryAttempt,DiscoveryResponse,Message,RunTrace} from "./types";
import type {BrowserWorkspaceReceipt,WorkspaceReceipt} from "./turn-context";
import {validBrowserWorkspaceReceipt} from "./workspace-receipt";

import {workspaceToolCallId,workspaceToolReceiptPath} from "./native-workspace-tool";
import {samePublishedRaster} from "./published-raster-observation";
import {archivedNativeSummaries} from "./native-summary-client";
import {workspaceObservationTarget} from "./workspace-published-layer";
import {readChatArchiveAccessKey} from "./session-storage";
import {accountHistoryPath,type AccountHistory,type RunAccess} from "./account-history";
import {hasAccount,workspaceHeaders} from "./account-runtime";
import {validWorkspaceDiscoveryKey,workspaceDiscoveryAccessHeader} from "./workspace-discovery";
import {readWorkspaceResearchState,workspaceIdPattern,workspaceResearchPath,
  type WorkspaceResearchAction,type WorkspaceResearchState} from "./workspace-research-state";

export async function loadWorkspaceResearchState(conversationId:string,signal?:AbortSignal):Promise<WorkspaceResearchState> {
  if(!workspaceIdPattern.test(conversationId))throw Error("会话编号无效。");
  const timeout=AbortSignal.timeout(5000);
  const response=await fetch(workspaceResearchPath(conversationId)+"/research-state",{
    cache:"no-store",redirect:"error",signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
  });
  const state=response.ok && readWorkspaceResearchState(await response.json(),conversationId);
  if(!state)throw Error("暂时无法读取会话研究范围。");
  return state;
}

export class WorkspaceResearchActionError extends Error {
  constructor(message:string,readonly state?:WorkspaceResearchState){super(message);}
}

export async function submitWorkspaceResearchAction(conversationId:string,action:WorkspaceResearchAction) {
  const response=await sameOriginRequest(workspaceResearchPath(conversationId)+"/actions",{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(action),
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000),
  });
  const data=await response.json().catch(()=>undefined);
  if(response.ok){
    const state=readWorkspaceResearchState(data,conversationId);
    if(state?.actionId===action.actionId && state.revision===action.expectedRevision+1 &&
      (state.range!==null)===(action.kind==="adopt-research-range"))return state;
    throw Error("无法确认本次研究范围修改。");
  }
  const state=data?.code==="WORKSPACE_REVISION_CONFLICT" && response.status===409
    ? readWorkspaceResearchState(data.state,conversationId) : undefined;
  throw new WorkspaceResearchActionError(
    typeof data?.error==="string" ? data.error : "暂时无法修改研究范围，请重试。",state,
  );
}


export async function cancelChatRequest(id:string,signal:AbortSignal) {
  const accessKey=await readChatArchiveAccessKey(id);
  const response=await sameOriginRequest("/api/tasks/"+encodeURIComponent(id),{method:"DELETE",signal,redirect:"error",
    ...(accessKey?{headers:{[workspaceDiscoveryAccessHeader]:accessKey}}:{})});
  if (response.status!==204 && response.status!==409) throw Error("暂时无法取消本轮，请重试。");
  return response.status===204;
}

export const researchRecordId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function discoveryClarificationResult(result:Pick<DiscoveryResponse,"clarification"|"discoveryClarification"|"questionCheck">):boolean {
  return result.clarification===true && result.discoveryClarification===true && !result.questionCheck;
}

export function isClarificationAttempt(attempt:DiscoveryAttempt|undefined) {
  return !!(attempt?.nativeResume || attempt?.clarificationAnswer || attempt?.clarificationReply);
}

export function displayedChatMessages(messages:Message[], recoverable:ReadonlySet<string>) {
  const turns=new Set(messages.filter(m=>m.role==="user" && (m.clarificationAnswer || m.clarificationReply)).map(m=>m.id));
  const finished=new Set(messages.flatMap(m=>m.role==="assistant" && !m.failed && m.replyTo ? [m.replyTo] : []));
  const failure=new Map<string,string>();
  const isReplyFailure=(m:Message)=>m.role==="assistant" && m.failed && m.replyTo &&
    (turns.has(m.replyTo) || isClarificationAttempt(m.retry));
  for(const m of messages){
    if(!isReplyFailure(m))continue;
    const turn=m.replyTo!, current=failure.get(turn);
    if(!current || recoverable.has(m.id) && !recoverable.has(current))failure.set(turn,m.id);
  }
  return messages.filter(m=>!isReplyFailure(m) ||
    (!finished.has(m.replyTo!) && failure.get(m.replyTo!)===m.id));
}

export interface ResearchRecord {
  catalogueRead?:import("./answer-projection").CatalogueRead;
  researchObjects?:import("./research-object").ResearchObject[];
  id:string;
  question:string;
  conversationId:string;
  turnId:string;
  created:number;
  updated:number;
  result:DiscoveryResponse;
  interrupt?:unknown;
  workspaceTool?:unknown;
  workspaceEffect?:unknown;
  workspaceEffects?:unknown[];
  workspaceReceipt?:WorkspaceReceipt;
  taskLifecycle?:TaskLifecycle;
  researchProgress?:unknown;
  researchDelivery?:ResearchDelivery;
  cataloguePresentation?:unknown;
  researchRange?:Extract<import("./question-scope").ScopeItem,{kind:"grid"}>;
}

export async function completedResearch(signal:AbortSignal):Promise<AccountHistory["records"]>{
  if(!hasAccount())throw Error("请先登录。");
  const response=await sameOriginRequest(accountHistoryPath,{cache:"no-store",headers:workspaceHeaders(),signal});
  const data:AccountHistory=response.ok && await response.json();
  if(!Array.isArray(data?.records))throw Error("暂时无法查看已完成的研究。");
  const seen=new Set<string>();
  return data.records.map(row=>{
    if(!row || typeof row.runId!=="string" || !researchRecordId.test(row.runId) || seen.has(row.runId) ||
      !Number.isSafeInteger(row.updated) || row.updated<=0 || !Number.isFinite(new Date(row.updated).getTime()))
      throw Error("研究列表格式无效。");
    seen.add(row.runId);
    return {runId:row.runId,updated:row.updated};
  }).sort((a,b)=>b.updated-a.updated);
}

/** Explicit owner action only. Keep the grant in the caller's in-memory
 * operation and never add it to the persisted transcript or request URL. */
export async function acquireTaskAccess(id:string,signal:AbortSignal):Promise<RunAccess>{
  if(!hasAccount()||!researchRecordId.test(id))throw Error("无法核对原账号任务。");
  const requestSignal=AbortSignal.any([signal,AbortSignal.timeout(10000)]),task="/api/tasks/"+id;
  requestSignal.throwIfAborted();
  const issued=await sameOriginRequest(task+"/access",{method:"POST",headers:workspaceHeaders(),
    cache:"no-store",signal:requestSignal});
  const grant:RunAccess=issued.ok && await issued.json();
  requestSignal.throwIfAborted();
  const now=Date.now();
  if(grant?.runId!==id || !validWorkspaceDiscoveryKey(grant.accessKey) ||
     !Number.isSafeInteger(grant.expiresAt) || grant.expiresAt<=now || grant.expiresAt>now+15*60_000)
    throw Error("无法读取此研究记录。");
  return grant;
}

// Only an explicit archive navigation can request a single record reread.
// Background hydration, tool recovery and other task operations never use this grant.
export async function loadResearchRecord(id:string,signal?:AbortSignal,source?:"history-link",retain?:(reply:HistoryReply)=>void):Promise<ResearchRecord>{
  if(!researchRecordId.test(id))throw Error("研究记录编号无效。");
  const historyLink=source==="history-link" && hasAccount();
  const accessKey=await readChatArchiveAccessKey(id,historyLink),timeout=AbortSignal.timeout(10000);
  const requestSignal=signal ? AbortSignal.any([signal,timeout]) : timeout;
  const task="/api/tasks/"+id;
  const read=(key?:string)=>sameOriginRequest(task+"/record",{cache:"no-store",signal:requestSignal,
    headers:{...workspaceHeaders(),...(key?{[workspaceDiscoveryAccessHeader]:key}:{})}});
  let restored:RunAccess|undefined;
  let response=await read(accessKey);
  if(historyLink && accessKey===undefined && response.status===404){
    requestSignal.throwIfAborted();
    const grant=await acquireTaskAccess(id,requestSignal);
    response=await read(grant.accessKey);
    restored=grant;
  }
  const record=await parseResearchRecord(response,id);
  requestSignal.throwIfAborted();
  if(restored && retain && !requestSignal.aborted){
    const reply=historyReply(record,restored);
    if(reply)retain(reply);
  }
  return record;
}

export async function parseResearchRecord(response:Response,id:string):Promise<ResearchRecord>{
  if(!response.ok)throw Error("没有找到已完成的研究记录。");
  const record:ResearchRecord=await response.json();
  if(record.id!==id||typeof record.question!=="string"||typeof record.conversationId!=="string"||
    typeof record.turnId!=="string"||typeof record.result?.message!=="string")throw Error("研究记录格式无效。");
  const researchDelivery=readResearchDelivery(record.researchDelivery);
  if(record.researchDelivery!==undefined&&!researchDelivery)throw Error("研究交付记录格式无效。");
  const checked={...record,...(researchDelivery?{researchDelivery}:{}),taskLifecycle:readTaskLifecycle(record)};
  delete checked.researchObjects;
  if(Object.hasOwn(checked.result,"answerProjection")&&!readAnswerProjection(checked)){
    delete checked.result.answerProjection;
    checked.result.answerProjectionInvalid=true;
  }
  if(checked.result.answerProjectionInvalid)delete checked.catalogueRead;
  const researchObjects=archivedResearchObjects(checked);
  return researchObjects.length?{...checked,researchObjects}:checked;
}


/** Project the saved stages, public reasoning summaries and invocation summaries. */
export function readArchivedChatTrace(record:ResearchRecord,identity:{id:string;conversationId:string;turnId:string},text:string):RunTrace|undefined {
  if(!matchesTaskIdentity(record,identity) || record.result.message!==text)return;
  const trace=record.result.runTrace;
  if(!trace || !Number.isFinite(trace.started))return;
  const stages=(Array.isArray(trace.stages)?trace.stages:[]).filter((stage):stage is string=>
    typeof stage==="string" && !!stage.trim());
  const calls=(Array.isArray(trace.calls)?trace.calls:[]).flatMap(call=>
    call && typeof call.id==="string" && typeof call.name==="string" && !!call.name.trim() &&
      (call.kind==="Skill" || call.kind==="MCP" || call.kind==="tool") &&
      (call.status==="done" || call.status==="partial" || call.status==="failed")
      ? [{id:call.id,kind:call.kind,name:call.name,status:call.status,input:""}] : []);
  const providerReasoning=archivedNativeSummaries(identity.id,trace.providerReasoning);
  if(stages.length || calls.length || providerReasoning.length)
    return {started:trace.started,stages,calls,...(providerReasoning.length ? {providerReasoning} : {})};
}

export function readWorkspaceReceipt(receipt:WorkspaceReceipt|undefined,taskId:string,conversationId:string,turnId:string) {
  if(!receipt || receipt.taskId!==taskId || !Number.isFinite(receipt.reportedAt) || receipt.turnId!==turnId ||
    receipt.conversationId!==conversationId || receipt.effectId!=="workspace:"+taskId)return;
  const {taskId:_taskId,reportedAt:_reportedAt,observationReportedAt:_observationReportedAt,recovery,...wire}=receipt;
  if(recovery && (!["running","complete","failed"].includes(recovery.state) ||
    !Number.isSafeInteger(recovery.observedAt) || recovery.observedAt<=0 ||
    recovery.message!==undefined && typeof recovery.message!=="string"))return;
  return validBrowserWorkspaceReceipt(wire) ? receipt : undefined;
}

export function readRecordWorkspaceReceipt(record:ResearchRecord) {
  const receipt=readWorkspaceReceipt(record.workspaceReceipt,record.id,record.conversationId,record.turnId);
  if(receipt?.observation && !samePublishedRaster(receipt.observation,workspaceObservationTarget(record.result)))return;
  return receipt;
}

export async function reportWorkspaceReceipt(id:string,receipt:BrowserWorkspaceReceipt) {
  const res=await sameOriginRequest(workspaceToolReceiptPath(id,workspaceToolCallId(id)),{
    method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(receipt),
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000),
  });
  const saved=res.ok ? await res.json().catch(()=>undefined) : undefined;
  const verified=readWorkspaceReceipt(saved,id,receipt.conversationId,receipt.turnId);
  return {settled:res.ok || res.status===400 || res.status===404 || res.status===409,
    receipt:verified?.observation && !samePublishedRaster(verified.observation,receipt.observation) ? undefined : verified};
}
