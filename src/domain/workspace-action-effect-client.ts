import {sameOriginRequest} from "./same-origin-request";
import {workspaceDiscoveryAccessHeader} from "./workspace-discovery";
import {readWorkspaceActionEffect,readWorkspaceCatalogueApplication,readWorkspaceControlApplication,workspaceEffectReceiptPath,workspacePageHeader,
  type WorkspaceActionEffect,type WorkspaceControlApplication,type WorkspaceEffectReceipt,type WorkspaceCatalogueApplication} from "./workspace-action-effect";

export function createWorkspacePageToken() {
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(32)),
    byte=>byte.toString(16).padStart(2,"0")).join("");
}

function sameWorkspaceEffect(a:WorkspaceActionEffect,b:WorkspaceActionEffect){
  return a.runId===b.runId && a.conversationId===b.conversationId && a.turnId===b.turnId &&
    a.actionId===b.actionId && a.operationId===b.operationId && a.effectId===b.effectId &&
    a.stepId===b.stepId && a.stepOrder===b.stepOrder && a.kind===b.kind;
}

export function advancesWorkspaceActionEffect(current:WorkspaceActionEffect|undefined,next:WorkspaceActionEffect){
  if(!current)return true;
  if(sameWorkspaceEffect(current,next))return current.status==="waiting" || next.status===current.status;
  return current.runId===next.runId && current.conversationId===next.conversationId && current.turnId===next.turnId &&
    current.actionId===next.actionId && !!current.operationId && current.operationId===next.operationId &&
    current.effectId!==next.effectId && current.stepId!==next.stepId &&
    current.stepOrder!==undefined && next.stepOrder!==undefined && next.stepOrder>current.stepOrder;
}

export async function reportWorkspaceActionEffect(effect:WorkspaceActionEffect,token:string,receipt:WorkspaceEffectReceipt) {
  const endpoint=workspaceEffectReceiptPath(effect.conversationId,effect.actionId,effect.effectId);
  const body=JSON.stringify(receipt);
  // A lost HTTP response can only replay the same already observed fact.
  for(let attempt=0;attempt<2;attempt++){
    const response=await sameOriginRequest(endpoint,{method:"PUT",body,cache:"no-store",redirect:"error",keepalive:true,
      headers:{"Content-Type":"application/json",[workspacePageHeader]:token},signal:AbortSignal.timeout(4000)})
      .catch(()=>undefined);
    if(response?.ok){
      const saved=readWorkspaceActionEffect(await response.json().catch(()=>undefined),effect.runId);
      if(saved && sameWorkspaceEffect(saved,effect))return saved;
      return;
    }
    if(response && response.status<500)return;
  }
}

export type CatalogueActionView={conversationId:string;actionId:string;operationId:string;stepId:string;status:string;operationStatus:string;
 effects:WorkspaceActionEffect[];result?:unknown};
export type CatalogueActionRequest={kind:"present-catalogue";actionId:string;sourceRunId:string;sourceBatchId:string;targetRef:string;
 expectedResearchRevision:number;context:import("./types").DiscoveryContext};
export async function catalogueWorkspaceAction(conversationId:string,actionId:string,accessKey:string,
 input?:{request:CatalogueActionRequest;pageToken:string;sourceReference:{accessRunId:string;accessKey:string}},signal?:AbortSignal):Promise<CatalogueActionView|undefined>{
 const response=await sameOriginRequest("/api/workspaces/"+encodeURIComponent(conversationId)+"/actions"+(input?"":"/"+encodeURIComponent(actionId)),{
  method:input?"POST":"GET",headers:{[workspaceDiscoveryAccessHeader]:accessKey,...(input?{"Content-Type":"application/json",[workspacePageHeader]:input.pageToken}:{})},
  ...(input?{body:JSON.stringify({...input.request,sourceReference:input.sourceReference,workspacePage:{token:input.pageToken}})}:{}),cache:"no-store",redirect:"error",
  signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000)});
 if(response.status===404)return;
 const value=await response.json().catch(()=>undefined);
 if(!response.ok)throw Error(typeof value?.error==="string"?value.error:"无法读取原目录操作。");
 if(value?.conversationId!==conversationId||value.actionId!==actionId||typeof value.operationId!=="string"||!Array.isArray(value.effects))throw Error("目录操作身份不一致。");
 const effects=value.effects.flatMap((item:unknown)=>{
  const raw=item as {runId?:unknown};
  const effect=typeof raw?.runId==="string"?readWorkspaceActionEffect(item,raw.runId):undefined;
  return effect?[effect]:[];
 });
 return {...value,effects};
}

/** Application is an independent immutable browser fact. Retrying its exact
 * bytes never applies the target a second time and never completes rendering. */
export function reportWorkspaceActionApplication(effect:WorkspaceActionEffect,token:string,
 fact:import("./workspace-action-effect").WorkspaceCatalogueApplicationWrite):Promise<WorkspaceCatalogueApplication|undefined>;
export function reportWorkspaceActionApplication(effect:WorkspaceActionEffect,token:string,
 fact:import("./workspace-action-effect").WorkspaceCatalogueApplicationWrite,kind:"workspace-control"):Promise<WorkspaceControlApplication|undefined>;
export async function reportWorkspaceActionApplication(effect:WorkspaceActionEffect,token:string,
 fact:import("./workspace-action-effect").WorkspaceCatalogueApplicationWrite,kind?:"workspace-control"){
 if(!effect.operationId||!effect.stepId)return;
 const endpoint=workspaceEffectReceiptPath(effect.conversationId,effect.actionId,effect.effectId).replace(/\/receipt$/u,"/application");
 const body=JSON.stringify(fact);
 for(let attempt=0;attempt<2;attempt++){
  const response=await sameOriginRequest(endpoint,{method:"PUT",body,cache:"no-store",redirect:"error",keepalive:true,
   headers:{"Content-Type":"application/json",[workspacePageHeader]:token},signal:AbortSignal.timeout(4000)}).catch(()=>undefined);
  if(response?.ok){
   const raw=await response.json().catch(()=>undefined);
   const value=kind==="workspace-control"?readWorkspaceControlApplication(raw):readWorkspaceCatalogueApplication(raw);
   if(value?.operationId===effect.operationId&&value.stepId===effect.stepId&&value.state===fact.state&&value.observedAt===fact.observedAt&&value.targetRevision===fact.targetRevision)return value;
   return;
  }
  if(response&&response.status<500)return;
 }
}
