import {branchResearchRevisions} from "./research-summary";
import {isDeepStrictEqual} from "node:util";
import {TaskConflict} from "./task-store";
import type {ExecutorBinding} from "./runtime-action-domain";
import type {RuntimeActionPriorCall} from "./runtime-action-adapter-contract";
import {runtimeActionAdapterRevision,type RuntimeReceiptRead} from "./runtime-action-executor";
import type {RuntimeOperation} from "./runtime-operations";
import type {RuntimeAction,RuntimeActionReceipt} from "../src/domain/runtime-action";

type ReceiptSources={
 operations:ReadonlyArray<RuntimeOperation>;
 receipt:(operation:RuntimeOperation)=>RuntimeActionReceipt|undefined;
};

export function savedReceipts(binding:ExecutorBinding,row:RuntimeActionPriorCall){
 const saved=row.input as {binding?:ExecutorBinding;phase?:number;receipts?:RuntimeActionReceipt[];catalogueReceipts?:RuntimeActionReceipt[]}|undefined;
 if(!saved||!isDeepStrictEqual(saved.binding,binding))return;
 const receipts=saved.receipts??[];
 if(!["flash-structured.v9",...branchResearchRevisions].includes(binding.adapter.revision))return receipts;
 if(saved.phase!==row.phase)return;
 const originals=new Map(receipts.map(receipt=>[receipt.operationId,receipt]));
 for(const receipt of saved.catalogueReceipts??[]){
  if(receipt.capability!=="find_materials"||receipt.status!=="complete"||!receipt.result)continue;
  const previous=originals.get(receipt.operationId);
  if(previous&&!isDeepStrictEqual(previous,receipt))throw new TaskConflict("原目录回执的操作与步骤不一致。");
  originals.set(receipt.operationId,receipt);
 }
 return [...originals.values()];
}

/** Producer phase is alternate spelling only when the original admission and
 * the later, already stored input prove the same receipt. */
function receiptFromProducer(binding:ExecutorBinding,producer:RuntimeActionPriorCall,prior:RuntimeActionPriorCall[],id:string,phase:number,sources:ReceiptSources){
 const operation=sources.operations.find(op=>op.operationId===id);
 if(!operation||operation.runId!==binding.originRunId||operation.turnId!==binding.originTurnId||operation.conversationId!==binding.conversationId||
  operation.input.executorSessionId!==binding.sessionId||operation.input.executorCycle!==producer.phase||operation.input.executorCompletion!=="await-result")return;
 const order=operation.input.executorCallOrder;
 if(typeof order!=="number"||!Number.isSafeInteger(order)||order<0||producer.decision?.kind!=="operations")return;
 const spec=producer.decision.operations[order];
 const callId=(binding.adapter.revision===runtimeActionAdapterRevision?"flash":"phase")+"."+producer.phase+"."+order;
 const action=operation.input.runtimeAction as RuntimeAction|undefined;
 if(!action||!spec||spec.completion!=="await-result"||spec.action.capability!==action.capability||
  operation.input.executorCallId!==callId||operation.input.runtimeActionIdentity!=="executor:"+binding.sessionId+":"+producer.phase+":"+callId)return;
 const original=sources.receipt(operation);
 if(!original||original.operationId!==id||original.capability!==action.capability)return;
 // The domain projection may contain optional undefined keys omitted by JSONB.
 const persisted=JSON.parse(JSON.stringify(original)) as RuntimeActionReceipt;
 for(const later of prior){
  if(later.phase<=producer.phase||later.phase>=phase)continue;
  const exact=savedReceipts(binding,later)?.find(receipt=>receipt.operationId===id&&isDeepStrictEqual(receipt,persisted));
  if(exact)return exact;
 }
}

export function readOriginalRuntimeReceipts(binding:ExecutorBinding,prior:RuntimeActionPriorCall[],references:RuntimeReceiptRead["references"],phase:number,sources?:ReceiptSources){
 const result:RuntimeActionReceipt[]=[];
 for(const ref of references){
  const row=prior.find(call=>call.phase===ref.phase);
  const saved=row&&savedReceipts(binding,row);
  if(!Number.isSafeInteger(ref.phase)||ref.phase<0||ref.phase>=phase||!row||!saved)throw new TaskConflict("原回执引用不属于同一执行器会话。");
  for(const id of ref.operationIds){
   const receipt=saved.find(item=>item.operationId===id)??(sources&&receiptFromProducer(binding,row,prior,id,phase,sources));
   if(!receipt)throw new TaskConflict("原回执引用尚未授权或无法核对。");
   if(!result.some(item=>item.operationId===id&&item.stepId===receipt.stepId))result.push(receipt);
  }
 }
 return result;
}
