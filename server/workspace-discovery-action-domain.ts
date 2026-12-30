import {readWorkspaceDiscoveryResult,workspaceDiscoveryQuery} from "../src/domain/workspace-discovery";
import {explicitDiscoverySourcePolicy} from "../src/domain/discovery-source-policy";
import {isDeepStrictEqual} from "node:util";
import type {RuntimeActionDomain} from "./runtime-action-domain";
import {modelSafeText} from "./model-context-safety";
import {assertPublicAnswerSafe} from "./public-answer-stream";
import {TaskConflict} from "./task-store";
import {researchEvidenceAuthority} from "./research-evidence";
import {discoveryFallbackQuestion,discoveryWebFirstQuestion,readDiscoverySourceAuthority} from "./discovery-source-authority";
import {supportsDiscoverySourceAuthority} from "./research-summary";
import {discoveryRecoveryPolicy} from "./discovery-delegation-recovery";
import {toolsOff} from "../src/domain/deepseek-tools";
import {readManagedDiscoveryWeb} from "./workspace-web-research";

/** Keep a refined proposal if its explicit channel authority is unchanged. Otherwise
 * use the exact original question, so the discovery service can enforce its own policy. */
export function authorizedDiscoveryDelegationQuery(original:unknown,proposal:string):string{
 if(typeof original!=="string"||!original.trim()||!researchEvidenceAuthority(original,{action:"read",targets:[]}).allowDiscovery)
  throw new TaskConflict("原问题未授权独立查找。");
 const policy=explicitDiscoverySourcePolicy(original);
 if(!policy||original===proposal)return proposal;
 // Zero matches for a narrower query cannot establish a fallback for the original goal.
 if(!(policy.mode==="restricted"&&policy.fallback==="no_match")&&isDeepStrictEqual(policy,explicitDiscoverySourcePolicy(proposal)))return proposal;
 const safe=modelSafeText(original).trim();
 if(!safe||safe.length>4000||!isDeepStrictEqual(policy,explicitDiscoverySourcePolicy(safe)))
  throw new TaskConflict("原问题的发现渠道授权无法安全委托。");
 try{assertPublicAnswerSafe(safe);}catch{throw new TaskConflict("原问题的发现渠道授权无法安全委托。");}
 return safe;
}
/** One discovery preparation and receipt contract for new UI, explicit AGUI and
 * executor proposals. Caller authority and frozen scope enter the same ledger. */
export const discoveryActionDomain:RuntimeActionDomain={capabilities:["find_materials"],async prepare(_db,c,a){
 if(a.capability!=="find_materials"||!workspaceDiscoveryQuery(a.query)||modelSafeText(a.query)!==a.query)throw new TaskConflict("资料问题无效。");
 assertPublicAnswerSafe(a.query);
 const refinedQuery=c.body&&authorizedDiscoveryDelegationQuery(c.body.query,a.query);
 const managedWeb=c.executorBinding?.discoveryManagedWeb===true;
 const freezesSource=managedWeb||supportsDiscoverySourceAuthority(c.executorBinding?.adapter.revision);
 const sourceAuthority=freezesSource?readDiscoverySourceAuthority(c.executorBinding?.discoverySourceAuthority):undefined;
 if(freezesSource&&(!sourceAuthority||sourceAuthority.question!==c.body?.query))throw new TaskConflict("原问题的发现渠道授权无法冻结。");
 const delegationQuery=discoveryFallbackQuestion(sourceAuthority)??
  (c.catalogueFallbackAfterWeb&&c.body?discoveryWebFirstQuestion(sourceAuthority,c.body.query):refinedQuery);
 const recovery=managedWeb?"lookup-only":discoveryRecoveryPolicy(c.executorBinding?.adapter.revision);
 const scope=sourceAuthority?.policy??(c.body?explicitDiscoverySourcePolicy(c.body.query):undefined);
 const catalogueOnly=scope?.mode==="restricted"&&!scope.sources.includes("web");
 const searchScope=managedWeb?"discovery-managed":!catalogueOnly&&c.executorBinding?.capabilities?.includes("research_web")?"catalogue-handoff":"catalogue";
 const researchQuestion=c.executorBinding&&c.body?.query;
 const now=Date.now(),expiresAt=now+180000;
 return {kind:"discover-materials",input:{actionId:c.actionId,query:a.query,researchRevision:c.frozen.researchRevision,
  ...(researchQuestion?{researchQuestion,...(c.previousResearchIntent?{previousResearchIntent:c.previousResearchIntent}:{})}:{}),...(c.frozen.scope!==undefined?{scope:c.frozen.scope}:{}),
  ...(delegationQuery&&delegationQuery!==a.query?{delegationQuery}:{}),...(sourceAuthority?{sourceAuthority}:{}),...(recovery?{discoveryRecovery:recovery}:{}),
  searchScope,...(managedWeb?{managedWebTools:c.body?.deepseekTools??toolsOff}:{}),...(c.catalogueFallbackAfterWeb?{catalogueFallbackAfterWeb:c.catalogueFallbackAfterWeb}:{})},
 checkpoint:{stepId:c.stepId,phase:"discover",expiresAt},wait:{stepId:c.stepId,kind:"service",request:{capability:"discover-materials"},expiresAt},wakeAt:now};
 },receipt(op){
 if(!["complete","failed","cancelled"].includes(op.status))return;
 const result=readWorkspaceDiscoveryResult(op.result?.result);
 if(result&&(result.batchId!==op.operationId||result.query!==op.input.query))throw new TaskConflict("原资料回执身份不一致。");
  const webResearch=result?readManagedDiscoveryWeb(op):undefined;
  return {capability:"find_materials",operationId:op.operationId,stepId:String(op.input.runtimeActionStepId),status:op.status as "complete"|"failed"|"cancelled",
   ...(result?{result:webResearch?{...result,webResearch}:result}:{})};
 }};
