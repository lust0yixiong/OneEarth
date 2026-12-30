import type {AdvanceHead} from "./advance-draft";
import {accountSignal,hasAccount,workspaceHeaders} from "./account-runtime";
import {workspaceHeader} from "./account-session";
import {ChatResponseError} from "./chat-response";
import {validWorkspaceDiscoveryKey,workspaceDiscoveryAccessHeader} from "./workspace-discovery";
import {workspaceIdPattern,workspaceResearchPath} from "./workspace-research-state";

export type {AdvanceHead} from "./advance-draft";

const conflicts:Readonly<Record<string,string>>={
  ADVANCE_READ_ONLY:"会话分支无法唯一核对，请按原编号查看记录。",
  ADVANCE_ACTIVE:"会话中还有运行中的任务，请先核对原任务。",
  ADVANCE_PENDING:"会话中有待处理的问题或工作台回执，请先核对原记录。",
  ADVANCE_STALE:"会话状态已变化，请重新核对当前会话后再提交。",
  ADVANCE_PARENT_CONFLICT:"上一轮已变化，请核对当前会话后再提交。",
};

export function advanceConflictError(code:unknown):ChatResponseError|undefined{
  if(typeof code==="string"&&Object.hasOwn(conflicts,code))return new ChatResponseError(conflicts[code],code);
}

const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const validId=(value:unknown):value is string=>typeof value==="string"&&workspaceIdPattern.test(value);

export function validAdvanceProof(value:unknown):value is AdvanceHead["advanceProof"]{
  return object(value)&&Object.keys(value).length===2&&Object.hasOwn(value,"version")&&Object.hasOwn(value,"token")&&
    typeof value.version==="string"&&/^(?:0|[1-9][0-9]{0,18})$/u.test(value.version)&&
    typeof value.token==="string"&&/^[a-f0-9]{64}$/u.test(value.token);
}

export function parseAdvanceHead(value:unknown):AdvanceHead|undefined{
  if(!object(value)||!["identityVersion","advanceProof","effectiveParent","scopeRevision"].every(key=>Object.hasOwn(value,key))||
    value.identityVersion!==2||!validAdvanceProof(value.advanceProof)||
    (value.effectiveParent!==null&&!validId(value.effectiveParent))||
    typeof value.scopeRevision!=="number"||!Number.isSafeInteger(value.scopeRevision)||value.scopeRevision<0)return;
  const pending=Object.hasOwn(value,"pendingWorkspaceToolCallIds");
  if(Object.keys(value).length!==(pending?5:4))return;
  const ids:string[]=[];
  if(pending){
    const calls=value.pendingWorkspaceToolCallIds;
    if(!Array.isArray(calls)||calls.length>64)return;
    for(const call of calls){
      if(typeof call!=="string"||!call.startsWith("workspace:")||!validId(call.slice(10))||ids.includes(call))return;
      ids.push(call);
    }
  }
  return Object.freeze({identityVersion:2 as const,
    advanceProof:Object.freeze({version:value.advanceProof.version,token:value.advanceProof.token}),
    effectiveParent:value.effectiveParent,scopeRevision:value.scopeRevision,
    ...(pending?{pendingWorkspaceToolCallIds:Object.freeze(ids)}:{})});
}

/** Only reads a claimed workspace. The editor must compare the returned head
 * to what was displayed. Never create a thread or downgrade on a failed read. */
export async function loadAdvanceHead(conversationId:string,signal:AbortSignal,accessKey?:string,parentRunId?:string):Promise<AdvanceHead>{
  const bound=AbortSignal.any([signal,accountSignal,AbortSignal.timeout(5000)]);
  bound.throwIfAborted();
  const headers=workspaceHeaders();
  if(!hasAccount()||!headers[workspaceHeader]||!validId(conversationId)||
     (accessKey!==undefined&&!validWorkspaceDiscoveryKey(accessKey))||(parentRunId!==undefined&&!validId(parentRunId)))
    throw new ChatResponseError("无法核对当前账号、会话或原轮身份。","ADVANCE_HEAD_UNAVAILABLE");
  if(accessKey!==undefined)headers[workspaceDiscoveryAccessHeader]=accessKey;
  const path=workspaceResearchPath(conversationId)+"/advance"+
    (parentRunId===undefined?"":"?previousTaskId="+encodeURIComponent(parentRunId));
  const response=await fetch(path,{method:"GET",headers,signal:bound,mode:"same-origin",
    credentials:"same-origin",cache:"no-store",redirect:"error"});
  const data:unknown=await response.json().catch(()=>undefined);
  bound.throwIfAborted();
  if(response.status===409&&object(data)){
    const error=advanceConflictError(data.code);
    if(error)throw error;
  }
  const head=response.status===200&&!response.redirected&&parseAdvanceHead(data);
  if(!head)throw new ChatResponseError("无法确认当前会话进度，请重新核对。","ADVANCE_HEAD_UNAVAILABLE");
  return head;
}
