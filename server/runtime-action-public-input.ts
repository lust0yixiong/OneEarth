import {researchArchiveIndex} from "./runtime-research-check";
import {branchResearchRevisions,supportsWorkPlanResearch,supportsEvidenceContinuity} from "./research-summary";
import {validObservationEvidence} from "./observation-check-contract";
import {modelObservationEvidence} from "./observation-research-contract";
import {publicObservationTargets} from "./workspace-observation-action";
import {modelSafeValue,assertModelContextSafe} from "./model-context-safety";
import {runtimeActionModelReceipt,runtimeActionPhaseLimits} from "./runtime-action-executor";
import type {RuntimeActionCapability,RuntimeActionReceipt} from "../src/domain/runtime-action";
import {readWorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import type {RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import {savedReceipts} from "./runtime-action-receipt-read";
import {projectCatalogueFacts,readBoundCataloguePriorInput,type CatalogueFacts} from "./runtime-catalogue-facts";

/** Remove authorization handles, while retaining source identities and revisions.
 * The original receipt remains durable for authorization and exact readback. */
function publicValue(value:unknown,key=""):unknown{
 if(key==="observationEvidence"&&validObservationEvidence(value))return modelObservationEvidence(value);
 if(Array.isArray(value))return value.map(item=>publicValue(item));
 if(!value||typeof value!=="object")return value;
 return Object.fromEntries(Object.entries(value).filter(([name])=>!["accessHash","accessKey","pageHash","claimParentHash","scopeId","coverageScopeId"].includes(name)&&!(key==="coverageScope"&&name==="id"))
  .map(([name,item])=>[name,publicValue(item,name)]));
}
export function publicRuntimeActionReceipt(receipt:RuntimeActionReceipt):RuntimeActionReceipt{
 const projected=receipt.capability==="read_observation"&&receipt.result?.evidence?{...receipt,result:{evidence:modelObservationEvidence(receipt.result.evidence)}}:runtimeActionModelReceipt(receipt);
 return modelSafeValue(publicValue(projected)) as RuntimeActionReceipt;
}
/** Count records within this original receipt. A recorded attempt can fail before reaching an engine. */
function decisionReceipt(receipt:RuntimeActionReceipt,includeCounts:boolean):RuntimeActionReceipt{
 const value=publicRuntimeActionReceipt(receipt);
 if(!includeCounts||value.capability!=="research_web"||value.result?.receiptVersion!==1||value.result.mode!=="search")return value;
 const attempts=value.result.searches.filter(run=>run.kind==="search");
 const byEngine=new Map<string,number>();
 for(const attempt of attempts)byEngine.set(attempt.engine,(byEngine.get(attempt.engine)??0)+1);
 return {...value,result:{...value.result,searchCounts:{recordedAttempts:attempts.length,distinctEngines:byEngine.size,
  engines:Array.from(byEngine,([engine,attempts])=>({engine,attempts}))}}};
}
type RuntimeReceiptSummary=Pick<RuntimeActionReceipt,"operationId"|"stepId"|"capability"|"status"|"humanResponse">&{
 facts?:Record<string,unknown>;originalReference?:{phase?:number;operationId:string;stepId:string};
};
export function runtimeReceiptSummary(receipt:RuntimeActionReceipt,savedPhase?:number,includeCounts=false):RuntimeReceiptSummary{
 const r=decisionReceipt(receipt,includeCounts),result=r.result as Record<string,unknown>|undefined;
 const discovery=receipt.capability==="find_materials"?readWorkspaceDiscoveryResult(receipt.result):undefined;
 const web=r.capability==="research_web"?r.result:undefined;
 const facts=discovery?modelSafeValue({batchId:discovery.batchId,savedCatalogueCandidateCount:discovery.items.length,
  complete:discovery.complete,...(discovery.channels?.length?{channels:discovery.channels}:{channelCoverage:"unknown"}),
  ...(discovery.truncated?{truncated:true}:{}),...(discovery.diagnostic?{diagnostic:discovery.diagnostic}:{})}):
  web?{mode:web.mode,complete:web.complete,...(web.searchCounts?{searchCounts:web.searchCounts}:{}),...(web.channels?.length?{channels:web.channels}:{channelCoverage:"unknown"}),
   ...(web.receiptVersion===1?{runs:web.searches.map(({kind,engine,status,resultCount,truncated,diagnostic})=>({kind,engine,status,resultCount,truncated,diagnostic}))}:
    {runCoverage:"unknown"}),...(web.truncated?{truncated:true}:{}),...(web.diagnostic?{diagnostic:web.diagnostic}:{})}:
  Object.fromEntries(Object.entries(result??{}).filter(([k])=>["revision","status","source","sourceRunId","sourceTurnId","sourceBatchId","coverageRevision","publishedRevision"].includes(k)));
 const missingFacts=!result&&(r.capability==="find_materials"||r.capability==="research_web")?{channelCoverage:"unknown",...(r.capability==="research_web"?{runCoverage:"unknown"}:{})}:undefined;
 return {operationId:r.operationId,stepId:r.stepId,capability:r.capability,status:r.status,
  ...(r.humanResponse?{humanResponse:r.humanResponse}:{}),
  ...(result?{facts,originalReference:{...(savedPhase===undefined?{}:{phase:savedPhase}),operationId:r.operationId,stepId:r.stepId}}:missingFacts?{facts:missingFacts}:{})};
}
export type RuntimeActionPublicInput={session:{originRunId:string;originTurnId:string;sessionId:string;conversationId:string;query?:string;adapter:{id:string;revision:string};model:string};query?:string;
 authorized?:(Omit<import("./executor-run-authority").ExecutorAuthorizedContext,"scope">&{researchState:{revision:number;scope?:unknown}});phase:number;capabilities:RuntimeActionCapability[];limits:typeof runtimeActionPhaseLimits;
 catalogueFacts?:CatalogueFacts;
 citationReferences?:import("./runtime-action-domain").RuntimeActionContext["citationReferences"];
 citationInstruction?:string;
 targets:{webResearch?:import("./workspace-web-research").RuntimeWebTargets;catalogueQueries:Record<string,unknown>;ranges:Record<string,unknown>;catalogues:Record<string,unknown>;navigation?:Record<string,unknown>;observations?:ReturnType<typeof publicObservationTargets>;collections?:{kinds:string[];candidates:{id:string;label:string}[]};mapControls?:import("../src/domain/workspace-view-context").WorkspaceViewContext["activeLayer"]};
 prior:Array<{phase:number;decisionSummary?:unknown;receiptSummaries:ReturnType<typeof runtimeReceiptSummary>[];humanAnswer?:unknown}>;
 receipts:RuntimeActionReceipt[];requestedReceipts?:RuntimeActionReceipt[];humanAnswer?:unknown};
export function buildRuntimeActionPublicInput(input:RuntimeActionAdapterInput,hideResearchDraft=false,independentMethod=false):RuntimeActionPublicInput{
 const {binding,context}=input,authorized=context.body?.serverExecutorInput;
 const originalResearch=authorized?.researchContext;
 const researchArchive=originalResearch?.archive;
 const publicResearch=originalResearch&&(({archive:_archive,delivery,...visible})=>
  binding.researchDelivery==="unified-v1"&&delivery?{...visible,delivery}:visible)(originalResearch);
 const researchContext=publicResearch&&!supportsWorkPlanResearch(binding.adapter.revision)?
  (({previousWorkPlan:_plan,latestDelivery:_excerpt,branchOpeningQuestion:_opening,...legacy})=>legacy)(publicResearch):publicResearch;
 const workspace=context.body?.context,collection=workspace?.workspaceCollection;
 const catalogueFacts=projectCatalogueFacts(input);
 const namedReceipts=["flash-structured.v9",...branchResearchRevisions].includes(binding.adapter.revision);
 const prior=(namedReceipts||binding.adapter.revision==="flash-structured.v8")
  ?input.prior.filter(row=>readBoundCataloguePriorInput(input,row))
  :input.prior;
 const projected=modelSafeValue(publicValue({session:{originRunId:binding.originRunId,originTurnId:binding.originTurnId,sessionId:binding.sessionId,conversationId:binding.conversationId,query:context.body?.query,
  adapter:{id:binding.adapter.id??"flash-structured",revision:binding.adapter.revision},model:binding.config.model},query:context.body?.query,
  authorized:authorized?{...authorized,...(researchArchive?{researchArchiveIndex:researchArchiveIndex(researchArchive)}:{}),scope:undefined,...(originalResearch?{researchContext}:{}),researchState:{revision:context.frozen.researchRevision,...(context.frozen.scope?{scope:context.frozen.scope}:{})}}:undefined,phase:input.phase,capabilities:binding.capabilities,limits:runtimeActionPhaseLimits,
  ...(catalogueFacts?{catalogueFacts}:{}),
  ...(context.citationReferences?{citationReferences:context.citationReferences,citationInstruction:"使用 citationReferences 的本轮 number 写出处标记〔编号〕。answerReferences 的 number 属于被引用的原答复，citationNumber 才是该出处在本轮的编号。已保存节选是原材料记录。datasets 的 metadata.citedTable 是用户所引的原目录表及行号，只能作为已发布目录记录，不能当作已读取论文全文或观测原文件。"}:{}),
  targets:{...(context.webTargets?{webResearch:context.webTargets}:{}),...(binding.capabilities.includes("workspace_collection")&&collection&&context.pageHash?{collections:{kinds:collection.targets.map(target=>target.kind),candidates:workspace?.workspaceView?.candidateItems??[]}}:{}),...(binding.capabilities.includes("set_map_control")&&context.body?.context.workspaceView?.surface==="earth"&&context.body.context.workspaceView.activeLayer?{mapControls:context.body.context.workspaceView.activeLayer}:{}),...(context.observationTargets?{observations:publicObservationTargets(context.observationTargets)}:{}),...(context.navigationTargets?{navigation:context.navigationTargets}:{}),catalogueQueries:context.catalogueQueryTargets??{},ranges:context.rangeTargets??{},catalogues:Object.fromEntries(Object.entries(context.catalogueTargets??{}).map(([ref,t])=>[ref,{sourceRunId:t.sourceRunId,sourceTurnId:t.sourceTurnId,sourceBatchId:t.sourceBatchId}]))},
  prior:prior.map((row,index)=>{const old=row.input as {receipts?:RuntimeActionReceipt[];humanAnswer?:unknown;researchCheck?:RuntimeActionAdapterInput["researchCheck"]};
   const originals=namedReceipts?savedReceipts(binding,row):old.receipts;
   return {phase:row.phase,
   ...(!independentMethod&&supportsEvidenceContinuity(binding.adapter.revision)&&index>=prior.length-2&&old.researchCheck?{researchCheck:old.researchCheck}:{}),
   ...(!independentMethod&&(!hideResearchDraft||row.decision?.kind!=="review_research_answer")?{
    decisionSummary:row.decision?.kind==="operations"?{kind:"operations",actions:row.decision.operations.map(op=>op.action)}:row.decision}:{}),
   receiptSummaries:(originals??[]).map(receipt=>runtimeReceiptSummary(receipt,["flash-structured.v5","flash-structured.v6","flash-structured.v7","flash-structured.v8","flash-structured.v9",...branchResearchRevisions].includes(binding.adapter.revision)?row.phase:undefined,supportsWorkPlanResearch(binding.adapter.revision))),...(old.humanAnswer!==undefined?{humanAnswer:old.humanAnswer}:{})};}),
  receipts:input.receipts.map(receipt=>decisionReceipt(receipt,supportsWorkPlanResearch(binding.adapter.revision))),...(input.requestedReceipts?{requestedReceipts:input.requestedReceipts.map(receipt=>decisionReceipt(receipt,supportsWorkPlanResearch(binding.adapter.revision)))}:{}),
  ...(!independentMethod&&input.researchCheck?{researchCheck:input.researchCheck}:{}),...(input.humanAnswer!==undefined?{humanAnswer:input.humanAnswer}:{})}));
 const text=JSON.stringify(projected);
 for(const value of [context.accessHash,context.pageHash])if(value&&value.length>=32&&text.includes(value))throw Error("Protected runtime identity cannot enter model context.");
 assertModelContextSafe(text);return projected as RuntimeActionPublicInput;
}

const researchRequestProse=new Set(["query","delegationQuery","requestedQuery","planningQuery","exactQuery"]);

/** Strip delegated prose at the wire boundary after server-side receipt and
 * evidence identities have been formed. The user's query and history stay. */
export function stringifyIndependentMechanismInput(input:RuntimeActionPublicInput, researchEvidence:unknown){
 const envelope={...input,researchEvidence};
 return JSON.stringify(envelope,function(this:{kind?:unknown},key,value:unknown){
  if(researchRequestProse.has(key)&&this!==envelope&&this!==input.session)return;
  if(key==="requestUrl"&&this.kind!=="source-read")return;
  return value;
 });
}
