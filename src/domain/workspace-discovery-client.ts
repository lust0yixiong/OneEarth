import {archivedOperationObjects} from "./research-object-archive";
import { accountLocal } from "./account-runtime";
import {sameOriginRequest} from "./same-origin-request";
import {randomId} from "./id";
import {workspaceIdPattern,workspaceResearchPath} from "./workspace-research-state";
import {readWorkspaceDiscoveryAccepted,readWorkspaceDiscoveryView,readWorkspaceDiscoveryRunInventory,validWorkspaceDiscoveryKey,workspaceDiscoveryAccessHeader,
  type WorkspaceDiscoveryView,type WorkspaceDiscoveryRunInventory} from "./workspace-discovery";

export type WorkspaceDiscoveryAdmission={actionId:string;expectedRevision:number;accessKey:string};
export type WorkspaceDiscoveryHandle=Pick<WorkspaceDiscoveryAdmission,"actionId"|"accessKey"> & {operationId?:string};

export const workspaceDiscoveriesChanged="oneearth:workspace-discoveries-changed";
const storageKey=(conversationId:string)=>`oneearth.workspace-discovery.v1.${conversationId}`;
const maxSavedOperations=8;

export function newWorkspaceOperationAccessKey():string {
  const bytes=crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes,byte=>byte.toString(16).padStart(2,"0")).join("");
}

export function newWorkspaceDiscoveryHandle():WorkspaceDiscoveryHandle {
  return {actionId:randomId(),accessKey:newWorkspaceOperationAccessKey()};
}

function isHandle(value:unknown):value is WorkspaceDiscoveryHandle {
  if(!value || typeof value!=="object")return false;
  const {actionId,accessKey,operationId}=value as Partial<WorkspaceDiscoveryHandle>;
  return typeof actionId==="string" && workspaceIdPattern.test(actionId) &&
    validWorkspaceDiscoveryKey(accessKey) &&
    (operationId===undefined || (typeof operationId==="string" && workspaceIdPattern.test(operationId)));
}

export function savedWorkspaceDiscoveries(conversationId:string):WorkspaceDiscoveryHandle[] {
  try {
    const saved:unknown=JSON.parse(accountLocal().getItem(storageKey(conversationId)) ?? "[]");
    if(!Array.isArray(saved))return [];
    return saved.slice(0,maxSavedOperations).filter(isHandle).map(({actionId,accessKey,operationId})=>
      ({actionId,accessKey,operationId}));
  } catch {return [];}
}

export function saveWorkspaceDiscovery(conversationId:string,handle:WorkspaceDiscoveryHandle) {
  const saved=savedWorkspaceDiscoveries(conversationId);
  const index=saved.findIndex(item=>item.actionId===handle.actionId);
  if(index===-1)saved.unshift(handle);
  else saved[index]=handle;
  accountLocal().setItem(storageKey(conversationId),JSON.stringify(saved.slice(0,maxSavedOperations)));
  window.dispatchEvent(new CustomEvent(workspaceDiscoveriesChanged,{detail:conversationId}));
}

export function removeWorkspaceDiscovery(conversationId:string,actionId:string) {
  const saved=savedWorkspaceDiscoveries(conversationId).filter(item=>item.actionId!==actionId);
  accountLocal().setItem(storageKey(conversationId),JSON.stringify(saved));
  window.dispatchEvent(new CustomEvent(workspaceDiscoveriesChanged,{detail:conversationId}));
}

function operationUrl(conversationId:string,id:string){
  return `${workspaceResearchPath(conversationId)}/operations/${encodeURIComponent(id)}`;
}

function fetchOperation(path:string,accessKey:string,options:RequestInit={}) {
  const timeout=AbortSignal.timeout(10000);
  return sameOriginRequest(path,{...options,cache:"no-store",redirect:"error",
    signal:options.signal ? AbortSignal.any([timeout,options.signal]) : timeout,
    headers:{...options.headers,[workspaceDiscoveryAccessHeader]:accessKey},
  });
}

function readAdmission(value:unknown,conversationId:string,actionId:string):string|undefined {
  const receipt=readWorkspaceDiscoveryAccepted(value);
  if(receipt?.conversationId===conversationId && receipt.actionId===actionId)return receipt.operationId;
}

export class DiscoveryNotAccepted extends Error {
  constructor(message:string,readonly revisionConflict=false){super(message);}
}

export async function submitWorkspaceDiscovery(conversationId:string,handle:WorkspaceDiscoveryHandle,expectedRevision:number,query:string) {
  const response=await fetchOperation(`${workspaceResearchPath(conversationId)}/actions`,handle.accessKey,{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({kind:"discover-materials",actionId:handle.actionId,expectedRevision,query}),
  });
  if(response.status===202){
    const operationId=readAdmission(await response.json(),conversationId,handle.actionId);
    if(operationId)return operationId;
  }
  if(response.status===409)throw new DiscoveryNotAccepted("会话研究状态已变化，请核对后重新查找。",true);
  if([400,401,403,404,413,415,422].includes(response.status))throw new DiscoveryNotAccepted("查找未受理，请检查查找内容后再试。");
  throw Error("暂时无法确认查找是否受理，正在读取原操作。");
}

export async function readWorkspaceDiscoveryAdmission(conversationId:string,handle:WorkspaceDiscoveryHandle,signal:AbortSignal) {
  const path=`${workspaceResearchPath(conversationId)}/actions/${encodeURIComponent(handle.actionId)}`;
  const response=await fetchOperation(path,handle.accessKey,{signal});
  if(response.status===404)return;
  const operationId=response.ok && readAdmission(await response.json(),conversationId,handle.actionId);
  if(operationId)return operationId;
  throw Error("暂时无法核对原操作是否受理。");
}

export async function loadWorkspaceDiscovery(conversationId:string,handle:WorkspaceDiscoveryHandle & {operationId:string},signal:AbortSignal):Promise<WorkspaceDiscoveryView> {
  const response=await fetchOperation(operationUrl(conversationId,handle.operationId),handle.accessKey,{signal});
  const view=response.ok && readWorkspaceDiscoveryView(await response.json());
  if(view && view.operationId===handle.operationId && view.actionId===handle.actionId && view.conversationId===conversationId)
    return view;
  throw Error("暂时无法读取原查找操作。");
}

/** Explicit archive read. A summary or a client-side list does not prove publication. */
export async function readDiscoveryObjectArchive(conversationId:string,handle:WorkspaceDiscoveryHandle&{operationId:string},signal:AbortSignal){
  if(!workspaceIdPattern.test(conversationId)||!isHandle(handle)||!workspaceIdPattern.test(handle.operationId))throw Error("资料操作身份无效。");
  const response=await fetchOperation(operationUrl(conversationId,handle.operationId)+"/record",handle.accessKey,{signal});
  const view=response.ok&&readWorkspaceDiscoveryView(await response.json());
  signal.throwIfAborted();
  if(!view||view.operationId!==handle.operationId||view.actionId!==handle.actionId||view.conversationId!==conversationId||
     view.status!=="complete"||!view.result)throw Error("无法核对原资料操作。");
  return {view,researchObjects:archivedOperationObjects(view)};
}

export async function cancelWorkspaceDiscovery(conversationId:string,handle:WorkspaceDiscoveryHandle & {operationId:string}) {
  const response=await fetchOperation(operationUrl(conversationId,handle.operationId),handle.accessKey,{method:"DELETE"});
  if(!response.ok && response.status!==409)throw Error("暂时无法确认取消，请查看原操作状态。");
}

/** Read the operation identities already admitted for this run; never replay its submission. */
export async function loadChatOperationInventory(conversationId:string,runId:string,accessKey:string,signal:AbortSignal):Promise<WorkspaceDiscoveryRunInventory|undefined>{
  if(!workspaceIdPattern.test(conversationId)||!workspaceIdPattern.test(runId)||!validWorkspaceDiscoveryKey(accessKey))
    throw Error("资料记录凭据无效。");
  const response=await fetchOperation(`/api/tasks/${encodeURIComponent(runId)}/operations`,accessKey,{signal});
  if(response.status===404)return;
  const inventory=response.ok&&readWorkspaceDiscoveryRunInventory(await response.json());
  if(!inventory||inventory.runId!==runId||inventory.conversationId!==conversationId)throw Error("暂时无法读取本轮资料记录。");
  return inventory;
}
