import {isDeepStrictEqual} from "node:util";
import {TaskConflict} from "./task-store";
import type {ExecutorBinding} from "./runtime-action-domain";
import type {RuntimeActionPriorCall} from "./runtime-action-adapter-contract";
import type {RuntimeActionDecision} from "./runtime-action-executor";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
export function readOriginalRuntimeReceipts(binding:ExecutorBinding,prior:RuntimeActionPriorCall[],references:Extract<RuntimeActionDecision,{kind:"read_receipts"}>["references"],phase:number){
  const result:RuntimeActionReceipt[]=[];
  for(const ref of references){
   const row=prior.find(call=>call.phase===ref.phase),saved=row?.input as {binding?:ExecutorBinding;receipts?:RuntimeActionReceipt[]}|undefined;
   if(ref.phase>=phase||!saved||!isDeepStrictEqual(saved.binding,binding))throw new TaskConflict("原回执引用不属于同一执行器会话。");
   for(const id of ref.operationIds){const receipt=saved.receipts?.find(r=>r.operationId===id);if(!receipt)throw new TaskConflict("原回执引用尚未授权或无法核对。");if(!result.some(r=>r.operationId===id&&r.stepId===receipt.stepId))result.push(receipt);}
  }
  return result;
 }
