import {readWorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {readManagedDiscoveryWeb} from "./workspace-web-research";
import type {RuntimeOperation} from "./runtime-operations";

/** One business projection for both operation and whole-run cancellation.
 * Checkpoint material is eligible only under its original batch and query. */
export function cancelledWorkspaceDiscoveryReceipt(operation:RuntimeOperation){
  if(operation.kind!=="discover-materials")return;
  const saved=readWorkspaceDiscoveryResult(operation.checkpoint?.validatedResult??operation.result?.result);
  if(!saved||saved.batchId!==operation.operationId||saved.query!==operation.input.query)return;
  const webResearch=readManagedDiscoveryWeb({...operation,status:"cancelled",
    result:{webResearch:operation.checkpoint?.validatedWebResearch??operation.result?.webResearch}});
  return {result:{...saved,complete:false,limitation:"操作已取消。以下仅为取消前已保存的结果。"},
    ...(webResearch?{webResearch}:{})};
}
