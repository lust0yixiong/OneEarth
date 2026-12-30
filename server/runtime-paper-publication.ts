import {validCurrentPage,validPaperHead} from "../src/domain/current-paper";
import {paperId,type PaperRecord} from "../src/domain/paper-record";
import {AgUiInputError} from "./ag-ui-input";
import {DiscoveryA2AError,queryPapers} from "./discovery-a2a-client";
import type {RuntimeActionContext} from "./runtime-action-domain";
import type {ExecutorAuthorizedContext} from "./executor-run-authority";
import type {PaperCurrentHead} from "./discovery-materials-contract";

// Only explicit detail responses qualify. Unknown errors also map to 503
// below, but must never be treated as an optional catalogue omission.
export class PaperDetailGap extends AgUiInputError {}

const unavailable=(Failure=AgUiInputError)=>new Failure("当前资料发布状态无法核对。",503,"EXECUTOR_DATASET_UNAVAILABLE");
const changed=()=>new AgUiInputError("资料已撤下或发布版本已改变，请重新选择。",409,"EXECUTOR_DATASET_CHANGED");

// Non-spatial uses only. Neither the archive nor the workbench search index
// can grant a new use. Pin subsequent batches and the final recheck to one head.
export async function currentPaperRecords(ids:readonly string[],signal:AbortSignal,expectedHead?:PaperCurrentHead,
 query:typeof queryPapers=queryPapers){
 if(!ids.length||new Set(ids).size!==ids.length||![...ids].every(id=>typeof id==="string"&&paperId(id))||
    expectedHead!==undefined&&!validPaperHead(expectedHead))
  throw new AgUiInputError("请选择互异的原资料编号。",400,"EXECUTOR_DATASET_INPUT_INVALID");
 try{
  let head=expectedHead&&{...expectedHead};
  const records:PaperRecord[]=[],keys=new Set<string>();
  for(let i=0;i<ids.length;i+=20){
   signal.throwIfAborted();
   const batch=ids.slice(i,i+20);
   const page=await query({operation:"current",ids:batch,...(head?{expectedHead:head}:{})},signal);
   signal.throwIfAborted();
   if(!validCurrentPage(page,batch))throw unavailable();
   if(head&&(head.generation!==page.head.generation||head.revision!==page.head.revision))throw changed();
   head??=page.head;
   for(const record of page.records){
    if(record.need.holding!==undefined&&record.need.holding?.access!=="public")
     throw new AgUiInputError("此资料未获准用于当前请求。",403,"EXECUTOR_DATASET_FORBIDDEN");
    if(keys.has(record.dsKey))throw changed();
    keys.add(record.dsKey);
    records.push(record);
   }
  }
  if(!head)throw unavailable();
  return {head,records};
 }catch(error){
  signal.throwIfAborted();
  if(error instanceof AgUiInputError)throw error;
  if(error instanceof DiscoveryA2AError){
   if(error.status===401||error.status===403||error.status===410)throw new AgUiInputError("当前资料读取许可不可用。",error.status,"EXECUTOR_DATASET_FORBIDDEN");
   if(error.status===409)throw changed();
   const detailGap=!expectedHead&&ids.length<=20&&(
    (error.reason==="CURRENT_DETAIL_HTTP_GAP"&&(error.status===404||error.status===503))||
    (error.reason==="CURRENT_DETAIL_WRONG_ID"&&error.status===undefined));
   const Failure=detailGap?PaperDetailGap:AgUiInputError;
   if(error.status===404)throw new Failure("当前发布中找不到所选资料。",404,"EXECUTOR_DATASET_NOT_FOUND");
   throw unavailable(Failure);
  }
  throw unavailable();
 }
}

export type PaperUseBinding={head:PaperCurrentHead;items:{id:string;dsKey:string}[]};

export function selectedPaperIds(input:ExecutorAuthorizedContext){
 const selected=input.selectedContext;
 const references=[...(selected?.answerReferences??[]),...(input.priorCatalogueSources??[])];
 return [...new Set([
  ...input.materials.flatMap(batch=>batch.items.map(item=>item.id)),
  ...(selected?.datasets??[]).map(fact=>fact.id),
  ...references.flatMap(({reference})=>reference.kind==="asset"?[reference.id]:[]),
 ].filter(paperId))];
}

export async function bindPaperUse(input:ExecutorAuthorizedContext,signal:AbortSignal,expected?:PaperUseBinding,
 query:typeof queryPapers=queryPapers,initial?:PaperCurrentHead){
 const selected=input.selectedContext;
 if(selected?.datasets?.some(row=>row.origin==="published-local")||
    selected?.answerReferences?.some(ref=>ref.datasetMetadata?.origin==="published-local"))
  throw new AgUiInputError("历史目录元数据不能用于新一轮研究。",422,"EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED");
 const ids=selectedPaperIds(input);
 if(!ids.length&&!expected&&!initial)return;
 if(!ids.length||expected&&(!validPaperHead(expected.head)||!Array.isArray(expected.items)||
    expected.items.length!==ids.length||ids.some((id,i)=>expected.items[i]?.id!==id)))throw changed();
 const {head,records}=await currentPaperRecords(ids,signal,expected?.head??initial,query);
 const items=records.map(({id,dsKey})=>({id,dsKey}));
 if(expected&&items.some((item,i)=>item.dsKey!==expected.items[i].dsKey))throw changed();
 const facts=[...(input.selectedContext?.datasets??[]),...(input.selectedContext?.answerReferences??[]).flatMap(ref=>ref.datasetMetadata?[ref.datasetMetadata]:[])];
 for(const fact of facts){
  if(fact.origin!=="published-paper")continue;
  const row=items.find(item=>item.id===fact.id);
  if(!row||row.dsKey!==fact.metadata.datasetId||fact.metadata.recordId!==row.id)throw changed();
 }
 return {head,items};
}

export async function recheckPaperUse(context:RuntimeActionContext,signal:AbortSignal){
 const input=context.body?.serverExecutorInput;
 if(!input){
  if(context.paperUse)throw changed();
  return;
 }
 if(!context.paperUse&&selectedPaperIds(input).length)throw changed();
 await bindPaperUse(input,signal,context.paperUse);
}
