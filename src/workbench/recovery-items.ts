import type { ChatRun } from "../domain/native-chat-client";
import type { RuntimeRunOperationInventory } from "../domain/runtime-operation-client";
import { readWorkspaceDiscoveryResult } from "../domain/workspace-discovery";
import { doiResolverUrl } from "../domain/paper-record";
import { canShowSource, accountSignal } from "../domain/account-runtime";
import { sourceHref } from "./materials";

export function recoveredItems(turn:ChatRun,inventory:RuntimeRunOperationInventory){
  const items=new Map<string,{title:string;url:string;excerpt:string}>();
  if(accountSignal.aborted || inventory.conversationId!==turn.threadId||inventory.runId!==turn.runId)return [];
  for(const op of inventory.runtimeOperations){
    const receipt=op.receipt;
    if(op.conversationId!==turn.threadId||op.runId!==turn.runId||op.accessRunId!==turn.runId||op.turnId!==turn.turnId||
      op.status!=="complete"||op.capability!=="find_materials"||receipt?.status!=="complete"||receipt.humanResponse||
      receipt.capability!=="find_materials"||receipt.operationId!==op.operationId)continue;
    const result=readWorkspaceDiscoveryResult(receipt.result);
    if(!result||result.receiptVersion!==1||result.batchId!==op.operationId)continue;
    for(const item of result.items){
      const c=item.catalogue;
      const url=sourceHref(doiResolverUrl(c?.datasetDoi)??item.url);
      if(!url||!canShowSource(url)||c?.access==="restricted")continue;
      const title=c?.datasetTitle||item.title;
      const key=JSON.stringify([item.id,url,c?.version]);
      if(!items.has(key))items.set(key,{title,url,excerpt:[item.source,c?.version,c?.license,"目录线索，尚未核对实际文件。"].filter(Boolean).join(" · ")});
    }
  }
  return [...items.values()];
}
