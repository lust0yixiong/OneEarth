import {readWorkspaceDiscoveryResult,workspaceDiscoveryQuery} from "../src/domain/workspace-discovery";
import type {RuntimeActionDomain} from "./runtime-action-domain";
import {modelSafeText} from "./model-context-safety";
import {assertPublicAnswerSafe} from "./public-answer-stream";
import {TaskConflict} from "./task-store";
/** One discovery preparation and receipt contract for new UI, explicit AGUI and
 * executor proposals. Caller authority and frozen scope enter the same ledger. */
export const discoveryActionDomain:RuntimeActionDomain={capabilities:["find_materials"],async prepare(_db,c,a){
 if(a.capability!=="find_materials"||!workspaceDiscoveryQuery(a.query)||modelSafeText(a.query)!==a.query)throw new TaskConflict("资料问题无效。");
 assertPublicAnswerSafe(a.query);
 const now=Date.now(),expiresAt=now+180000;
 return {kind:"discover-materials",input:{actionId:c.actionId,query:a.query,researchRevision:c.frozen.researchRevision,...(c.frozen.scope!==undefined?{scope:c.frozen.scope}:{})},
 checkpoint:{stepId:c.stepId,phase:"discover",expiresAt},wait:{stepId:c.stepId,kind:"service",request:{capability:"discover-materials"},expiresAt},wakeAt:now};
 },receipt(op){
 if(!["complete","failed","cancelled"].includes(op.status))return;
 const result=readWorkspaceDiscoveryResult(op.result?.result);
 if(result&&(result.batchId!==op.operationId||result.query!==op.input.query))throw new TaskConflict("原资料回执身份不一致。");
 return {capability:"find_materials",operationId:op.operationId,stepId:String(op.input.runtimeActionStepId),status:op.status as "complete"|"failed"|"cancelled",...(result?{result}:{})};
 }};
