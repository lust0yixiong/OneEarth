import {readVerifiedResearchTransition} from "./map-range-inheritance";
import {readWorkspaceCatalogueApplication,readWorkspaceControlApplication} from "./workspace-action-effect";
import type {RuntimeActionCapability,RuntimeActionReceipt} from "./runtime-action";
import type {WorkspaceDiscoveryBatch,WorkspaceDiscoveryRunInventory} from "./workspace-discovery";
import {readWorkspaceDiscoveryResult,readWorkspaceDiscoveryRunInventory,workspaceDiscoveryAccessHeader,validWorkspaceDiscoveryKey} from "./workspace-discovery";
import {workspaceIdPattern} from "./workspace-research-state";
import {sameOriginRequest} from "./same-origin-request";

export type {RuntimeOperationInventoryItem as RuntimeOperationView,RuntimeOperationInventoryStep as RuntimeOperationStepView} from "./runtime-action-inventory";
import type {RuntimeOperationInventoryItem as RuntimeOperationView,RuntimeOperationInventoryStep as RuntimeOperationStepView} from "./runtime-action-inventory";
import {validClarificationPrompt} from "./clarification";
export type RuntimeRunOperationInventory=WorkspaceDiscoveryRunInventory&{runtimeOperations:RuntimeOperationView[]};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==="string"&&workspaceIdPattern.test(v);
const ordinal=(v:unknown):v is number=>typeof v==="number"&&Number.isSafeInteger(v)&&v>=0;
const capabilities=new Set<RuntimeActionCapability>(["find_materials","adopt_research_range","clear_research_range","query_catalogue","present_catalogue","navigate_map","read_observation","set_map_control","workspace_collection","research_web"]);
export const runtimeOperationActive=(op:Pick<RuntimeOperationView,"status">)=>op.status==="queued"||op.status==="running";
export function readRuntimeOperationView(value:unknown,conversationId:string):RuntimeOperationView|undefined{
 if(!object(value)||!id(value.operationId)||value.conversationId!==conversationId||!id(value.accessRunId)||
   value.runId!==undefined&&!id(value.runId)||value.turnId!==undefined&&!id(value.turnId)||typeof value.kind!=="string"||
   !capabilities.has(value.capability as RuntimeActionCapability)||!["queued","running","complete","failed","cancelled"].includes(String(value.status))||
   !ordinal(value.phase)||!ordinal(value.callOrder)||!Array.isArray(value.steps))return;
 const steps:RuntimeOperationStepView[]=[],seen=new Set<string>();
 for(const raw of value.steps){
  if(!object(raw)||!id(raw.stepId)||seen.has(raw.stepId)||!["human","browser","service"].includes(String(raw.kind))||
    !["waiting","received","expired","cancelled","failed"].includes(String(raw.state))||!ordinal(raw.ordinal)||raw.ordinal<1||
    raw.expiresAt!==undefined&&!ordinal(raw.expiresAt)||raw.interruptId!==undefined&&!id(raw.interruptId)||raw.interruptStatus!==undefined&&!["pending","resolved","cancelled","unavailable"].includes(String(raw.interruptStatus))||
    raw.prompt!==undefined&&!validClarificationPrompt(raw.prompt))return;
  if(raw.receipt!==undefined&&(!object(raw.receipt)||typeof raw.receipt.late!=="boolean"||!ordinal(raw.receipt.receivedAt)||!object(raw.receipt.payload)))return;
  const application=readWorkspaceCatalogueApplication(raw.application);
  const controlApplication=readWorkspaceControlApplication(raw.controlApplication);
  if(raw.controlApplication!==undefined&&(!controlApplication||value.capability!=="set_map_control"||controlApplication.operationId!==value.operationId||controlApplication.stepId!==raw.stepId))return;
  if(raw.application!==undefined&&(!application||application.operationId!==value.operationId||application.stepId!==raw.stepId))return;
  seen.add(raw.stepId);steps.push({stepId:raw.stepId,kind:raw.kind as RuntimeOperationStepView["kind"],state:raw.state as RuntimeOperationStepView["state"],ordinal:raw.ordinal,
    ...(raw.expiresAt!==undefined?{expiresAt:raw.expiresAt as number}:{}),...(raw.interruptId?{interruptId:raw.interruptId as string}:{}),
    ...(raw.interruptStatus?{interruptStatus:raw.interruptStatus as RuntimeOperationStepView["interruptStatus"]}:{}),...(raw.prompt?{prompt:raw.prompt as RuntimeOperationStepView["prompt"]}:{}),
    ...(application?{application}:{}),...(controlApplication?{controlApplication}:{}),...(raw.receipt?{receipt:raw.receipt as RuntimeOperationStepView["receipt"]}:{})});
 }
 const researchTransition=readVerifiedResearchTransition(value.researchTransition);
 if(value.researchTransition!==undefined&&(!researchTransition||value.status!=="complete"||
   value.capability!=="adopt_research_range"&&value.capability!=="clear_research_range"||
   !steps.some(step=>step.stepId===researchTransition.stepId&&step.kind==="service"&&step.state==="received"&&step.receipt?.late===false)))return;
 if(value.frozenResearchRevision!==undefined&&(!ordinal(value.frozenResearchRevision)||value.capability!=="present_catalogue"))return;
 const receipt=value.receipt;
 if(receipt!==undefined&&(!object(receipt)||receipt.operationId!==value.operationId||!id(receipt.stepId)||receipt.capability!==value.capability||
  !["complete","failed","cancelled"].includes(String(receipt.status))))return;
 if(value.result!==undefined&&!object(value.result))return;
 return {operationId:value.operationId,conversationId,accessRunId:value.accessRunId,kind:value.kind,capability:value.capability as RuntimeActionCapability,
   status:value.status as RuntimeOperationView["status"],phase:value.phase,callOrder:value.callOrder,steps,
   ...(researchTransition?{researchTransition}:{}),...(value.frozenResearchRevision!==undefined?{frozenResearchRevision:value.frozenResearchRevision as number}:{}),
   ...(typeof value.query==="string"?{query:value.query}:{}),...(value.runId?{runId:value.runId as string}:{}),...(value.turnId?{turnId:value.turnId as string}:{}),
   ...(receipt?{receipt:receipt as RuntimeActionReceipt}:{}),...(value.result?{result:value.result as Record<string,unknown>}:{})};
}
export function readRuntimeRunOperationInventory(value:unknown):RuntimeRunOperationInventory|undefined{
 const discovery=readWorkspaceDiscoveryRunInventory(value);if(!discovery)return;
 if(!object(value)||value.runtimeOperations!==undefined&&!Array.isArray(value.runtimeOperations))return;
 const runtimeOperations:RuntimeOperationView[]=[],seen=new Set<string>();
 for(const raw of value.runtimeOperations??[]){
  const op=readRuntimeOperationView(raw,discovery.conversationId);
  if(!op||seen.has(op.operationId))return;seen.add(op.operationId);runtimeOperations.push(op);
 }
 return {...discovery,runtimeOperations};
}
/** The run inventory includes authorized historical items on a resumed turn.
 * Check the original run, turn and service step even for a zero-hit search. */
export function currentDiscoveryReceiptBatches(inventory:RuntimeRunOperationInventory,turn:{runId:string;turnId:string;conversationId:string}):WorkspaceDiscoveryBatch[]{
 if(inventory.runId!==turn.runId||inventory.conversationId!==turn.conversationId)return [];
 const discovery=new Map(inventory.operations.map(view=>[view.operationId,view]));
 return inventory.runtimeOperations.flatMap(operation=>{
  if(operation.runId!==turn.runId||operation.accessRunId!==turn.runId||operation.turnId!==turn.turnId||
   operation.conversationId!==turn.conversationId||operation.kind!=="discover-materials"||
   operation.capability!=="find_materials"||operation.status!=="complete")return [];
  const view=discovery.get(operation.operationId),receipt=operation.receipt;
  if(view?.status!=="complete"||receipt?.capability!=="find_materials"||
   receipt.operationId!==operation.operationId||receipt.status!=="complete")return [];
  const result=readWorkspaceDiscoveryResult(receipt.result);
  if(!result||result.batchId!==operation.operationId||view.result?.batchId!==result.batchId||
   view.query!==result.query||view.result.query!==result.query)return [];
  const step=operation.steps.find(value=>value.stepId===receipt.stepId);
  if(step?.kind!=="service"||step.state!=="received"||step.receipt?.late!==false||
   step.receipt.payload.batchId!==result.batchId)return [];
  return [{...result,operationId:operation.operationId}];
 });
}
// A matching empty receipt contributes no rows to a pending preview.
export function currentDiscoveryPreviews(inventory:RuntimeRunOperationInventory,turn:{runId:string;turnId:string;conversationId:string}):WorkspaceDiscoveryBatch[]{
 return currentDiscoveryReceiptBatches(inventory,turn).filter(batch=>batch.items.length>0);
}
async function fetchRun(runId:string,accessKey:string,suffix:string,method="GET",signal?:AbortSignal){
 if(!id(runId)||!validWorkspaceDiscoveryKey(accessKey))throw Error("原轮操作访问能力无效。");
 return sameOriginRequest("/api/tasks/"+encodeURIComponent(runId)+"/operations"+suffix,{method,headers:{[workspaceDiscoveryAccessHeader]:accessKey},
  cache:"no-store",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000)});
}
export async function loadRuntimeRunOperationInventory(conversationId:string,runId:string,accessKey:string,signal:AbortSignal):Promise<RuntimeRunOperationInventory|undefined>{
 const response=await fetchRun(runId,accessKey,"","GET",signal);if(response.status===404)return;
 const inventory=response.ok&&readRuntimeRunOperationInventory(await response.json().catch(()=>undefined));
 if(!inventory||inventory.runId!==runId||inventory.conversationId!==conversationId)throw Error("暂时无法读取原轮操作记录。");
 return inventory;
}
export async function readRuntimeRunOperation(conversationId:string,runId:string,operationId:string,accessKey:string,signal?:AbortSignal){
 if(!id(operationId))throw Error("原操作编号无效。");
 const response=await fetchRun(runId,accessKey,"/"+encodeURIComponent(operationId),"GET",signal);if(response.status===404)return;
 const value=await response.json().catch(()=>undefined);
 const op=response.ok&&value?.version===1&&value.runId===runId&&value.conversationId===conversationId&&readRuntimeOperationView(value.operation,conversationId);
 if(!op||op.operationId!==operationId)throw Error("暂时无法读取原操作事实。");return op;
}
export async function cancelRuntimeRunOperation(runId:string,operationId:string,accessKey:string){
 if(!id(operationId))throw Error("原操作编号无效。");
 const response=await fetchRun(runId,accessKey,"/"+encodeURIComponent(operationId),"DELETE");
 if(!response.ok&&response.status!==409)throw Error("取消结果暂时无法核对，请重新读取原操作。");
}
