import {decisionLayout,restoreLayout,invalidSavedLayout} from "./answer-layout";
import {projectLayout,type AnswerLayout} from "../src/domain/answer-composition";
import {captureDecision,finishDecision,restoreDecision,type DecisionPositions} from "./synthesis-projection";
import {describeComposerContext} from "./composer-context";
import {bindAnswerSelection} from "./runtime-answer-selection";
import {discoverySourceAuthority} from "./discovery-source-authority";
import {canPrepareReadinessFromCatalogue,candidatePlanCanAcquire,candidatePlanCatalogueFacts,isReadinessPreparation,permittedCandidatePlanAcquisition,readinessPlanCatalogueFacts,requestsCandidateMaterialPlan,validateCandidatePlanRequest} from "./research-candidate-route";
import {readCandidateMaterialPlan,readReadinessPreparationPlan} from "./research-candidate-materials";
import {resolveStandaloneFactorCheck,runtimeFactorDelivery} from "./research-factor-delivery";
import {boundFactorCheck,canAcquireAfterFactorCheck,canCheckLinearTarget,isResearchAuditRead,isResearchReviewCheckpoint,ordinaryResearchAuditReadsRemaining,readResearchAudit,researchAuditReadsRemaining,researchReviewStage,type ResearchReviewCheckpoint} from "./research-answer-review";
import {branchResearchRevisions,supportsAuditedResearchMethod,supportsCandidateMaterialPlan,supportsDiscoverySourceAuthority,supportsBlindResearchAudit,supportsBranchResearch,supportsEvidenceContinuity,supportsFactorCheck,supportsFactorResult,supportsGroundedFactor,supportsResearchWorkflowRoute,supportsScientificMethodChecks,supportsWorkPlanResearch} from "./research-summary";
import {classifyResearchWorkflow,factorClarificationQuestion,groundedFactorName,permittedFactorRouteOperations} from "./research-workflow-route";
import type {ChatExecutorSelection} from "../src/domain/chat-executor-selection";
import {explicitDiscoverySourcePolicy,releasesDiscoverySourcePolicy} from "../src/domain/discovery-source-policy";
import {buildRuntimeWebTargets,pendingWorkspaceWebHandoff,webEvidenceFromReceipt} from "./workspace-web-research";
import {hasWorkspaceCollectionGrant} from "./workspace-collection-operation";
import {hasMapControlGrant} from "./workspace-control-action";
import {RuntimeActionExecutionStopped,runtimeActionDecisionIssueMessage,isDecisionRepair} from "./runtime-action-adapter-contract";
import {webReadRecovery,webRecoveryMessage,repeatedWebSearch} from "./runtime-web-recovery";
import {isResearchCheck,runResearchCheck,type ResearchCheck} from "./runtime-research-check";
import {AgUiInputError} from "./ag-ui-input";
import {readOriginalRuntimeReceipts} from "./runtime-action-receipt-read";
import {discoveryActionDomain} from "./workspace-discovery-action-domain";
import {readWorkspaceResearchObservation} from "../src/domain/workspace-research-state";
import {modelObservationEvidence} from "./observation-research-contract";
import {ModelHttpResponseRejected,ModelRequestNotSent,ModelResponsesTerminalFailure,modelHttpRejectionCode,modelHttpRejectionMessage,
 modelResponsesTerminalCode,modelResponsesTerminalMessage,readModelDirectTerminal} from "./model-request-delivery";
import {assertRuntimeActionPrivateInput} from "./runtime-action-privacy";
import {lockWorkspaceResearchState,WorkspaceResearchConflict,WorkspaceResearchCoverageStale} from "./workspace-research-state";
import {randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {validResearchIntent} from "../src/domain/research-intent";
import {readResearchFocus} from "../src/domain/research-region";
import {changesTopic} from "./plan-adaptation";
import {researchThread} from "./runtime-action-thread";
import {catalogueOnly,catalogueAssessment} from "./runtime-action-materials";
import {modelSafeValue} from "./model-context-safety";
import type {RuntimeAction,RuntimeActionReceipt} from "../src/domain/runtime-action";
import {validWorkspaceDiscoveryKey,readWorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {createRuntimeActionRegistry,flashRuntimeActionAdapters,type RuntimeActionRegistry} from "./runtime-action-registry";
import type {RuntimeActionStopResult,FactorClarificationOrigin,RuntimeActionAdapterInput,RuntimeActionAdapterResult,RuntimeActionPriorCall,RuntimeDecisionCorrection} from "./runtime-action-adapter-contract";
import {verifyRuntimeExecutorSelectedContext,validateRuntimeExecutorInputs} from "./runtime-executor-input";
import {spatialCoverageClient} from "./spatial-coverage-client";
import {bindPaperUse,currentPaperRecords,recheckPaperUse} from "./runtime-paper-publication";
import {bindCurrentRuntimeDatasets,datasetFactReference,readRuntimePaperTableCitation,runtimeDatasetInputs} from "./runtime-dataset-input";
import {buildObservationTargets,workspaceObservationReference,assertObservationContextGranted,ObservationAuthorizationChanged,bindObservationHistory,workspaceObservationHistoryReference} from "./workspace-observation-action";
import {bindAnswerReferences,readPriorCatalogueSources} from "./executor-answer-references";
import {hasReadWebExcerpt} from "../src/domain/web-preview";
import type {AnswerNotes,AnswerReference,AnswerReferenceFact,DiscoveryResponse} from "../src/domain/types";
import type {CaseObservationBinding} from "./runtime-case-observation";
import type {LayerObservationBinding} from "./runtime-layer-observation";
import type {RuntimeActionContext,RuntimeActionDomains,ExecutorBinding} from "./runtime-action-domain";
import {accountsEnabled,lockWorkspaceAdmissionAccount} from "./account-ownership";
import {runtimeActionAdmission,resolveRuntimeAction,lockActionRun,runtimeActionDigest} from "./runtime-action-admission";
import {runtimeActionAdapterRevision,RuntimeActionDecisionInvalid,RuntimeActionPhaseUnsupported,assertRuntimeActionPhase,type RuntimeActionDecision} from "./runtime-action-executor";
import {runtimeActionCheckpointKind,actionSessionForRun,executorWaitEvent} from "./runtime-action-session";
import {executorAuthorizedSources,executorAccessHash,readExecutorAuthority,type ExecutorSourceRequest} from "./executor-run-authority";
import {modelExecutionContext} from "./model-execution-context";
import type {PostgresChatMessages} from "./postgres-chat-messages";
import type {RuntimeOperationsStore,RuntimeOperation} from "./runtime-operations";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {WorkspaceResearchStateStore} from "./workspace-research-state";
import {TaskParked,TaskConflict,type TaskStore,type Payload} from "./task-store";
import {validateTurnStructure} from "./runtime-input";
import type {ChatPreparation} from "./runtime-chat-channel";
import {workspaceDiscoveryReply} from "./ag-ui-persistence";
import {assertPublicAnswerSafe} from "./public-answer-stream";
import {groundCatalogueTimeDelivery,type CatalogueDeliveryIdentity} from "./runtime-catalogue-delivery";
import {claudeGlmAdapterId} from "./runtime-model-catalog";
import {ModelCapacityUnavailable} from "./runtime-model-capacity";

type Tasks=TaskStore&{operations:RuntimeOperationsStore;chat:PostgresChatMessages};
type Call={input:unknown;decision:RuntimeActionDecision|null;ready:boolean;error?:Payload|null;
 metadata?:Omit<RuntimeActionAdapterResult,"decision">&{answerLayout?:AnswerLayout;answerPositions?:DecisionPositions;decisionCorrection?:unknown;factorResultPhase?:unknown;webHandoffOperation?:string;factorResolution?:{schema:"standalone-factor.v1";origin:FactorClarificationOrigin}};state:string;admission_recovery_deadline:string|null};
function assertCandidateMaterialAnswer(input:RuntimeActionAdapterInput,decision:RuntimeActionDecision,plan:unknown){
 const readiness=isReadinessPreparation(input);
 const facts=readiness?readinessPlanCatalogueFacts(input):candidatePlanCatalogueFacts(input);
 if((!readiness&&!facts)||decision.kind!=="answer")throw new TaskConflict("已保存的取件计划缺少当前授权目录依据。");
 try{
  validateCandidatePlanRequest(input.context.body?.query??"",plan);
  const options={contextualItems:supportsScientificMethodChecks(input.binding.adapter.revision)};
  const expected=readiness?readReadinessPreparationPlan(plan,facts,options):readCandidateMaterialPlan(plan,facts,options);
  if(isDeepStrictEqual(expected,decision))return;
 }catch(error){
  if(!(error instanceof RuntimeActionDecisionInvalid))throw error;
 }
 throw new TaskConflict("已保存的取件计划与原目录依据不一致。");
}
function assertFactorResolution(input:RuntimeActionAdapterInput,hasOperations:boolean,decision:RuntimeActionDecision,resolution:unknown){
 if(resolution===undefined)return;
 if(!resolution||typeof resolution!=="object"||!("schema" in resolution)||resolution.schema!=="standalone-factor.v1"||
    !("origin" in resolution)||resolution.origin!=="requested"&&resolution.origin!=="unbound-factor"||
    !isDeepStrictEqual(resolveStandaloneFactorCheck(input,hasOperations),decision))
  throw new TaskConflict("已保存的因素识别无法按原问题复现。");
}
const acceptsDecisionCorrection=(binding:ExecutorBinding)=>["flash-structured.v7","flash-structured.v8","flash-structured.v9",...branchResearchRevisions].includes(binding.adapter.revision);

function scheduledDecisionCorrection(call:Call|undefined,phase:number):RuntimeDecisionCorrection|undefined{
 if(call?.state!=="complete"||call.decision!==null||call.ready||call.error?.code!=="EXECUTOR_DECISION_INVALID")return;
 const diagnostic=call.error.decisionDiagnostic as {reason?:unknown;phase?:unknown;repair?:unknown}|undefined;
 const reason=diagnostic?.reason;
 if(diagnostic?.phase!==phase||reason!=="invalid-json"&&reason!=="invalid-shape")return;
 const correction:RuntimeDecisionCorrection={previousPhase:phase,reason,
  ...(isDecisionRepair(diagnostic.repair)?{repair:diagnostic.repair}:{})};
 if(isDeepStrictEqual(call.metadata?.decisionCorrection,correction))return correction;
}
const admissionRecoveryWindow=120_000;
const admissionRetryInterval=1_000;
const unknownOutcomeWindow=120_000;
const missingOriginalOutcome={error:"原阶段缺少模型调用记录，无法核对是否发送。",code:"PRODUCT_EXECUTOR_OUTCOME_UNKNOWN",modelDelivery:{state:"unconfirmed"}};
class AdmissionRecoveryExpired extends Error{
 readonly code="EXECUTOR_ADMISSION_RECOVERY_UNCONFIRMED";
 constructor(){super("原持久决策的操作受理恢复未完成。");}
}
function admissionRefusal(error:unknown){
 if(error instanceof AgUiInputError||error instanceof WorkspaceResearchConflict||error instanceof WorkspaceResearchCoverageStale||error instanceof RuntimeActionPhaseUnsupported||error instanceof AdmissionRecoveryExpired)
  return {error:error.message,code:error.code};
 if(error instanceof TaskConflict)return {error:error.message,code:"EXECUTOR_ADMISSION_REJECTED"};
}
export {discoveryActionDomain} from "./workspace-discovery-action-domain";
export type ActionTargetBuilder=(db:import("pg").PoolClient,body:RuntimeTurnInput,accessHash:string)=>Promise<Partial<Pick<RuntimeActionContext,"rangeTargets"|"catalogueTargets"|"catalogueQueryTargets">>>;
export async function runtimeActionLoop(tasks:Tasks,domains:RuntimeActionDomains,targetBuilder:ActionTargetBuilder,phaseContext?:(context:RuntimeActionContext,all:RuntimeOperation[],phase:number)=>Promise<RuntimeActionContext>,transport?:typeof import("node:https").request,registry:RuntimeActionRegistry=createRuntimeActionRegistry(flashRuntimeActionAdapters(transport))){
 const operations=tasks.operations,admission=runtimeActionAdmission(operations,[discoveryActionDomain,...domains]);
 const inFlight=new Set<{binding:ExecutorBinding;phase:number}>();
 // postgresTaskStore completes runtime migrations under the shared startup lock.
 // Loop assembly must not reacquire schema locks after that transaction commits.
 const acceptingNewRuns=()=>process.env.ONEEARTH_EXECUTOR_LOOP_ENABLED==="true"&&process.env.ONEEARTH_ACTION_ADMISSION_ENABLED!=="false";
 const enabled=(body:RuntimeTurnInput)=>!!body.serverRuntimeAction||acceptingNewRuns()&&!body.serverProductClarification;
 const readCall=(session:string,phase:number)=>operations.transaction(async db=>(await db.query<Call>("SELECT input,decision,ready,error,metadata,admission_recovery_deadline,state FROM runtime_action_calls WHERE session_id=$1 AND phase=$2",[session,phase])).rows[0]);
 async function sessionOps(session:string){
  return operations.transaction(async db=>{
   const rows=await db.query<{operation_id:string}>("SELECT operation_id FROM runtime_action_admissions WHERE context#>>'{executorBinding,sessionId}'=$1 ORDER BY context->>'actionId'",[session]);
   const all:RuntimeOperation[]=[];for(const row of rows.rows){const op=await operations.readInTransaction(db,row.operation_id);if(op)all.push(op);}
   return all.sort((a,b)=>Number(a.input.executorCycle)-Number(b.input.executorCycle)||Number(a.input.executorCallOrder)-Number(b.input.executorCallOrder));
  });
 }
 function finalPayload(context:RuntimeActionContext,all:RuntimeOperation[],message:string,extra:Payload={},groundTime=false):Payload{
  assertPublicAnswerSafe(message);
  const materials=[...(context.body?.serverExecutorInput?.materials??[]).map((r,i)=>workspaceDiscoveryReply(context.body!.serverExecutorInput!.materialContexts?.[i]?.operationId??r.batchId,r)),...all.filter(op=>op.kind==="discover-materials").flatMap(op=>{
   const result=readWorkspaceDiscoveryResult(op.result?.result);return result?[workspaceDiscoveryReply(op.operationId,result)]:[];
  })].filter((m,i,list)=>list.findIndex(v=>v.workspaceDiscovery.operationId===m.workspaceDiscovery.operationId)===i),latest=materials.at(-1);
  const catalogueResults=all.flatMap(op=>{const receipt=admission.receipt(op);return receipt?.capability==="query_catalogue"&&receipt.result?.catalogue?[{source:{operationId:op.operationId,accessRunId:op.runId??op.operationId},result:receipt.result.catalogue}]:[];});
  const catalogueSource=all.filter(op=>admission.receipt(op)?.capability==="query_catalogue"&&(admission.receipt(op) as Extract<RuntimeActionReceipt,{capability:"query_catalogue"}>).result?.catalogue).at(-1);
  const catalogue=catalogueSource?(admission.receipt(catalogueSource) as Extract<RuntimeActionReceipt,{capability:"query_catalogue"}>).result?.catalogue:undefined;
  const quoted=context.body?.serverExecutorInput?.selectedContext?.answerReferences??[];
  const datasets=context.body?.serverExecutorInput?.selectedContext?.datasets??[];
  const catalogueNotes=catalogue?.answerNotes;
  const observations=[...all.flatMap(op=>{const ref=workspaceObservationReference(op);return ref?[ref]:[];}),...(context.observationHistory??[]).map(workspaceObservationHistoryReference)].filter((ref,index,all)=>all.findIndex(other=>other.id===ref.id)===index);
  let answerNotes:AnswerNotes|undefined=latest?{...latest.answerNotes,
   references:[...(catalogueNotes?.references??[]),...materials.flatMap(m=>m.answerNotes.references)],
   webSources:[...(catalogueNotes?.webSources??[]),...materials.flatMap(m=>m.answerNotes.webSources)]}:catalogueNotes;
  if(observations.length){
   const base=answerNotes??{sources:[],limitation:"观测依据来自已核原文件读据。",followUp:"",reviewed:observations.length,elapsedMs:0,executor:"运行时受权执行器"};
   answerNotes={...base,references:[...(base.references??[]),...observations]};
  }
  let naturalReferences=answerNotes?.references??[];
  if(quoted.length||datasets.length){
   const identity=(ref:AnswerReference)=>ref.kind==="web"?ref.url:ref.id;
   const archiveNotes:AnswerNotes={sources:[],limitation:datasets.length?"出处来自本轮核对的目录元数据或本会话原答复；未读取原文件。":"出处来自本会话原答复的已保存记录。",followUp:"",reviewed:quoted.length+datasets.length,elapsedMs:0,executor:"原出处记录"};
   const base=answerNotes??archiveNotes;
   const originalReferences=quoted.map(item=>item.reference);
   const datasetReferences=datasets.filter(fact=>!quoted.some(item=>item.datasetMetadata?.id===fact.id&&
    item.datasetMetadata.contentDigest===fact.contentDigest)).map(datasetFactReference);
   const references=[...originalReferences,...datasetReferences];
   const savedWeb=quoted.flatMap(item=>item.savedSource?[item.savedSource]:[]);
   naturalReferences=[...references,...(base.references??[]).filter(ref=>!references.some(selected=>identity(selected)===identity(ref)))];
   const deliveryReferences=context.citationReferences?.map(item=>item.reference)??naturalReferences;
   answerNotes={...base,
    references:deliveryReferences,
    webSources:[...savedWeb,...(base.webSources??[]).filter(hit=>!savedWeb.some(saved=>saved.url===hit.url))]};
  }
  const freshWeb=context.citationReferences?context.webCitationFacts??[]:workspaceWebCitations(context,all,answerNotes?.references?.length??0);
  if(freshWeb.length){
   const base=answerNotes??{sources:[],limitation:"网页出处按原回执标明读取程度。",followUp:"",reviewed:freshWeb.length,elapsedMs:0,executor:"运行时受权执行器"};
   const references=context.citationReferences?.map(item=>item.reference)??[...(base.references??[]),...freshWeb.map(fact=>fact.reference)];
   answerNotes={...base,references,webSources:[...(base.webSources??[]),...freshWeb.flatMap(fact=>fact.savedSource?[fact.savedSource]:[])]};
  }
  const answerReferenceFacts=[...quoted,...freshWeb];
  const researchFocus=all.filter(op=>op.kind==="discover-materials"&&(op.status==="complete"||op.status==="failed")).map(op=>
   readResearchFocus(op.result?.researchFocus)).find(Boolean);
  const result:DiscoveryResponse={...catalogue,...latest,...researchFocus,message,...(catalogueResults.length?{catalogueResults}:{}),...(catalogueSource?{catalogueSource:{operationId:catalogueSource.operationId,accessRunId:catalogueSource.runId??catalogueSource.operationId}}:{}),workspaceDiscoveries:materials.map(m=>m.workspaceDiscovery),runtimeActionReceipts:all.flatMap(op=>{const r=admission.receipt(op);return r?[r]:[];}),
   ...(answerNotes?{answerNotes}:{}),...(answerReferenceFacts.length?{answerReferenceFacts}:{}),...(datasets.length?{datasetMetadata:datasets}:{}),...extra};
  if(groundTime){
   const origins=new Map<AnswerReference,CatalogueDeliveryIdentity>();
   for(const {workspaceDiscovery,answerNotes} of materials){
    for(const ref of answerNotes.references){
     if(ref.kind==="web"&&ref.catalogueOrigin){origins.set(ref,ref.catalogueOrigin);continue;}
     const matches=workspaceDiscovery.items.filter(item=>ref.kind==="web"&&item.url===ref.url&&item.title===ref.title);
     const item=matches.length===1?matches[0]:undefined;
     if(item?.title===ref.title)origins.set(ref,{operationId:workspaceDiscovery.operationId,batchId:workspaceDiscovery.batchId,itemId:item.id});
    }
   }
   const numbered=new Map<number,CatalogueDeliveryIdentity>();
   for(const [index,ref] of (result.answerNotes?.references??[]).entries()){
    const natural=naturalReferences[index];
    const origin=origins.get(ref)??(isDeepStrictEqual(ref,natural)?origins.get(natural):undefined);
    if(origin)numbered.set(index+1,origin);
   }
   result.message=groundCatalogueTimeDelivery(result,numbered);
   assertPublicAnswerSafe(result.message);
  }
  return {runtimeActionSession:true,result};
 }
 function workspaceWebCitations(context:RuntimeActionContext,all:RuntimeOperation[],offset:number):AnswerReferenceFact[]{
  const binding=context.executorBinding;
  if(!binding)return [];
  const acquired=all.flatMap(op=>{
   if(op.input.searchScope==="discovery-managed"&&op.status==="cancelled")return [];
   const receipt=admission.receipt(op);
   return receipt?webEvidenceFromReceipt(receipt)?.searches.flatMap(run=>run.hits.map(hit=>({
    hit,workspaceWebReceipt:{operationId:receipt.operationId,stepId:receipt.stepId},
   })))??[]:[];
  });
  const alreadyRead=new Set(acquired.filter(({hit})=>hasReadWebExcerpt(hit)).map(({hit})=>hit.url));
  const distinct=new Map(acquired.filter(({hit})=>hasReadWebExcerpt(hit)||!alreadyRead.has(hit.url)).map(entry=>{
   const {hit}=entry;
   return [JSON.stringify([hit.url,hit.stage,hit.pageExcerpt,hit.locatorResults]),entry];
  }));
  return [...distinct.values()].slice(0,24).map(({hit,workspaceWebReceipt},index)=>{
   const number=offset+index+1,reference:AnswerReference={kind:"web",url:hit.url,title:hit.title,sourceChannel:"web",referenceType:hit.referenceType??"web"};
   return {sourceRunId:binding.originRunId,sourceTurnId:binding.originTurnId,number,citationNumber:number,reference,workspaceWebReceipt,
    ...(hasReadWebExcerpt(hit)?{savedSource:hit}:{})};
  });
 }
 function observationRefusal(all:RuntimeOperation[],error:ObservationAuthorizationChanged):Payload{
  const message="原观测模型权限已变化，本轮未再次发布受限内容。";
  return {runtimeActionSession:true,error:error.message,code:error.code,result:{message:all.length?message+"原操作记录已保留。":message,retainedOperationIds:all.map(op=>op.operationId)}};
 }
 async function deliver(context:RuntimeActionContext,all:RuntimeOperation[],message:string,extra:Payload={}):Promise<Payload>{
  try{
   await assertObservationContextGranted(context);
   await recheckPaperUse(context,AbortSignal.timeout(12000));
  }catch(error){
   if(error instanceof ObservationAuthorizationChanged)return observationRefusal(all,error);
   if(error instanceof AgUiInputError)return {error:error.message,code:error.code};
   throw error;
  }
  return Object.hasOwn(extra,"error")?{...finalPayload(context,all,message),...extra}:finalPayload(context,all,message,extra,!extra.clarification);
 }
 async function recordReplyStage(id:string,phase:"preparing-model"|"finalizing-answer"){
  const source=modelExecutionContext.getStore()?.role==="background"?tasks:tasks.chat;
  try{await source.append(id,{runtimePhase:{phase}});}
  catch{console.error("OneEarth could not persist a public Chat progress step.");}
 }
 async function deliverDecision(id:string,context:RuntimeActionContext,all:RuntimeOperation[],decision:Extract<RuntimeActionDecision,{kind:"answer"|"clarify"}>){
  if(decision.kind==="answer")await recordReplyStage(id,"finalizing-answer");
  const payload=await deliver(context,all,decision.message,decision.kind==="clarify"?{clarification:true,clarificationPrompt:decision.prompt}:{});
  const binding=context.executorBinding;
  if(decision.kind==="answer"&&!payload.error&&payload.result&&binding?.originRunId===id&&binding.conversationId===context.conversationId&&
     binding.originTurnId===context.body?.turnId){
   const result=payload.result as DiscoveryResponse;
   const composition=invalidSavedLayout(decision)?{version:1,view:"none",invalid:true} as const:
    projectLayout({id,turnId:binding.originTurnId,conversationId:context.conversationId,result},decisionLayout(decision));
   if(composition)result.answerComposition=composition;
   // Layout is bound to this delivered turn. The separate, unified citation protocol remains opt-in.
   if(binding.researchDelivery==="unified-v1")finishDecision(decision,context.citationReferences,payload.result as DiscoveryResponse,
    {taskId:id,turnId:binding.originTurnId,conversationId:context.conversationId});
  }
  return payload;
 }
 function deliverFailure(context:RuntimeActionContext,all:RuntimeOperation[],failure:Payload){
  const runtimeActionOperationHistory=all.length?"recorded":"none";
  if(failure.code==="EXECUTOR_DECISION_INVALID"){
   const recovery=webReadRecovery(all.map(op=>admission.receipt(op)));
   const message=webRecoveryMessage(recovery);
   if(message)return deliver(context,all,message,{...failure,runtimeActionOperationHistory,runtimeActionRecovery:recovery});
  }
  return deliver(context,all,all.length?"可查看原执行器会话的操作记录及已有结果。":"本轮未受理资料或工作台操作。",{...failure,runtimeActionOperationHistory});
 }
 function withCitationReferences(context:RuntimeActionContext,all:RuntimeOperation[],originalCall?:Call):RuntimeActionContext{
  const saved=(originalCall?.input as {context?:RuntimeActionContext}|undefined)?.context;
  if(saved?.webTargets)context={...context,webTargets:saved.webTargets};
  if(!context.body?.serverExecutorInput?.selectedContext?.answerReferences?.length&&!context.body?.serverExecutorInput?.selectedContext?.datasets?.length&&!context.observationHistory?.length&&
     !all.some(op=>workspaceObservationReference(op)||op.kind==="research-web"&&op.result?.webResearch||
       op.kind==="discover-materials"&&op.input.searchScope==="discovery-managed"&&webEvidenceFromReceipt(admission.receipt(op))?.searches.some(run=>run.hits.length)))return context;
  if(originalCall){
   return saved?.citationReferences?{...context,citationReferences:saved.citationReferences,...(saved.webCitationFacts?{webCitationFacts:saved.webCitationFacts}:{})}:context;
  }
  const result=finalPayload(context,all,"原出处。").result as DiscoveryResponse;
  const citationReferences=(result.answerNotes?.references??[]).map((reference,index)=>{
   const number=index+1,quoted=result.answerReferenceFacts?.find(item=>item.citationNumber===number);
   const metadata=quoted?quoted.datasetMetadata:reference.kind==="asset"?result.datasetMetadata?.find(item=>item.id===reference.id):undefined;
   return {number,reference,...(metadata?{dataset:{publishedVersion:metadata.publishedVersion,contentDigest:metadata.contentDigest}}:{}),
    ...(quoted?.workspaceWebReceipt||quoted?.savedSource?{webEvidence:{stage:quoted.savedSource?.stage,...quoted.workspaceWebReceipt}}:{})};
  });
  const webCitationFacts=result.answerReferenceFacts?.filter(fact=>fact.workspaceWebReceipt&&!fact.origin&&fact.sourceRunId===context.executorBinding?.originRunId&&fact.sourceTurnId===context.executorBinding?.originTurnId)??[];
  return {...context,citationReferences,...(webCitationFacts.length?{webCitationFacts}:{})};
 }
 async function queue(db:import("pg").PoolClient,id:string,phase:number){return tasks.chat.handoffRuntimeActionInTransaction(db,id,{kind:runtimeActionCheckpointKind,phase},Date.now());}
 async function handoffUnknownOutcome(id:string,phase:number,started=Date.now()){
  const checkpoint={kind:runtimeActionCheckpointKind,phase,executorWaitStarted:started};
  // promote only transfers a live planning row. A concurrent cancellation
  // or an existing worker checkpoint keeps its original state and deadline.
  await tasks.chat.promote(id,{kind:runtimeActionCheckpointKind,phase},checkpoint);
 }
 async function deferAdmission(id:string,body:RuntimeTurnInput,phase:number,decision:RuntimeActionDecision,handoff:boolean,recovering=false){
  const binding=body.serverRuntimeAction!.binding;
  return operations.transaction(async db=>{
   await lockActionRun(db,id,body.conversationId,body.turnId,recovering);
   const active=await actionSessionForRun(db,id);
   if(active?.session_id!==binding.sessionId||!isDeepStrictEqual(active.binding,binding))throw new TaskConflict("原执行器会话所有权已改变。");
   const {rows:[pending]}=await db.query<{admission_recovery_deadline:string}>(`UPDATE runtime_action_calls
    SET admission_recovery_deadline=COALESCE(admission_recovery_deadline,$4)
    WHERE session_id=$1 AND phase=$2 AND decision=$3::jsonb AND error IS NULL AND NOT ready
    RETURNING admission_recovery_deadline`,[binding.sessionId,phase,decision,Date.now()+admissionRecoveryWindow]);
   if(!pending)throw new TaskConflict("原操作受理决策已改变。");
   if(handoff)await queue(db,id,phase);
   return Number(pending.admission_recovery_deadline);
  });
 }
 async function settle(id:string,body:RuntimeTurnInput,phase:number,context:RuntimeActionContext,decision:RuntimeActionDecision,recovering=false){
  const binding=body.serverRuntimeAction!.binding;
  if(decision.kind!=="operations")return;
  assertRuntimeActionPhase(decision);
  const adapter=registry.resolve(binding);if(!adapter)throw new TaskConflict("原执行器版本不可用。");
  if(decision.operations.length>adapter.capabilities.maxOperationsPerPhase||decision.operations.filter(op=>op.action.capability==="present_catalogue").length>adapter.capabilities.maxPresentCataloguePerPhase||decision.operations.some(op=>!binding.capabilities.includes(op.action.capability)||!adapter.capabilities.actions.includes(op.action.capability)))throw new TaskConflict("所选执行器未授权这份动作决策的能力。");
  const savedCall=await readCall(binding.sessionId,phase);
  for(let index=0;index<decision.operations.length;index++){
   const spec=decision.operations[index],callId=(binding.adapter.revision===runtimeActionAdapterRevision?"flash":"phase")+"."+phase+"."+index;
   if(!binding.capabilities.includes(spec.action.capability))throw new TaskConflict("原执行器能力快照未授权此动作。");
   const action=resolveRuntimeAction(spec.action,context),target=spec.action.capability==="find_materials"||spec.action.capability==="set_map_control"||spec.action.capability==="workspace_collection"||spec.action.capability==="research_web"?undefined:spec.action.capability==="navigate_map"?context.navigationTargets?.[spec.action.targetRef]:context.rangeTargets?.[(spec.action as {targetRef:string}).targetRef];
   const hash=runtimeActionDigest({sessionId:binding.sessionId,phase,callId});
   const actionId=hash.slice(0,8)+"-"+hash.slice(8,12)+"-5"+hash.slice(13,16)+"-a"+hash.slice(17,20)+"-"+hash.slice(20,32);
   const opContext={...context,operationId:randomUUID(),stepId:randomUUID(),actionId,request:spec.action,
    confirmed:spec.action.capability==="find_materials"||spec.action.capability==="query_catalogue"||spec.action.capability==="read_observation"||spec.action.capability==="research_web"||spec.action.capability==="set_map_control"&&hasMapControlGrant(body.query,spec.action.action,context.body?.context.workspaceView)||action.capability==="workspace_collection"&&hasWorkspaceCollectionGrant(body.query,action.target,context.body?.context.workspaceCollection?.batch?.visibleIds)||target?.explicitlyAuthorized===true,originRunId:binding.originRunId,turnId:binding.originTurnId};
   const identity="executor:"+binding.sessionId+":"+phase+":"+callId;
   const old=await operations.transaction(db=>admission.lookup(db,identity,opContext,action));
   if(old)continue;
   if(Date.now()>=Number(savedCall?.admission_recovery_deadline??Infinity))throw new AdmissionRecoveryExpired();
   // Recovery can replay a saved decision without a fresh model call.
   await recheckPaperUse(opContext,AbortSignal.timeout(12000));
   await domains.find(d=>d.capabilities.includes(action.capability))?.preflight?.(opContext,action);
   await operations.transaction(async db=>{
    await lockActionRun(db,id,body.conversationId,body.turnId,recovering);
    // Preserve the existing run/lease fence before account and domain locks.
    await lockWorkspaceAdmissionAccount(db,body.conversationId);
    const active=await actionSessionForRun(db,id);
    if(phase===0&&!(await db.query("SELECT 1 FROM runtime_action_admissions WHERE context#>>'{executorBinding,sessionId}'=$1 LIMIT 1",[binding.sessionId])).rowCount){
     const current=await lockWorkspaceResearchState(db,body.conversationId);
     if(current.revision!==context.frozen.researchRevision||context.frozen.scope!==undefined&&!isDeepStrictEqual(current.range?.scope,context.frozen.scope))throw new WorkspaceResearchConflict(current);
    }
    if(active?.session_id!==binding.sessionId||!isDeepStrictEqual(active.binding,binding))throw new TaskConflict("原执行器会话所有权已改变。");
    const {rows:[current]}=await db.query<Pick<Call,"admission_recovery_deadline">>(`SELECT admission_recovery_deadline FROM runtime_action_calls
     WHERE session_id=$1 AND phase=$2 AND decision=$3::jsonb AND error IS NULL`,[binding.sessionId,phase,decision]);
    if(!current)throw new TaskConflict("原操作受理决策已改变。");
    if(Date.now()>=Number(current.admission_recovery_deadline??Infinity)&&!await admission.lookup(db,identity,opContext,action))throw new AdmissionRecoveryExpired();
    const op=await admission.admit(db,identity,opContext,action,{executorCycle:phase,executorCallOrder:index,executorCallId:callId,executorCompletion:spec.completion,executorCancelScope:spec.cancelScope,
     executorSessionId:binding.sessionId,runtimeActionStepId:opContext.stepId,...(savedCall?.metadata?.native?{nativeExecutorCall:savedCall.metadata.native.toolCalls.find(call=>call.operationIndex===index),nativeSessionId:savedCall.metadata.native.sessionId,nativeTurnId:savedCall.metadata.native.turnId}:{})});
    if(id!==binding.originRunId)await operations.linkRunInTransaction(db,op.operationId,{runId:id,conversationId:body.conversationId,turnId:body.turnId});
    // Waiting on the account or range may outlive a background lease.
    // Reject the whole transaction before handing the operation to the queue.
    if(accountsEnabled()&&modelExecutionContext.getStore()?.role==="background")
      await lockActionRun(db,id,body.conversationId,body.turnId,recovering);
    await queue(db,id,phase);
   });
  }
  await operations.transaction(async db=>{await lockActionRun(db,id,body.conversationId,body.turnId,recovering);await db.query("UPDATE runtime_action_calls SET ready=true WHERE session_id=$1 AND phase=$2",[binding.sessionId,phase]);await queue(db,id,phase);});
 }
 const phaseContextFor=(context:RuntimeActionContext,all:RuntimeOperation[],phase:number)=>phaseContext?phaseContext(context,all,phase):Promise.resolve(context);
 type AdditionalCallInput=Pick<RuntimeActionAdapterInput,"requestedReceipts"|"catalogueReceipts"|"decisionCorrection"|"researchCheck">;
 const callInput=(binding:ExecutorBinding,phase:number,context:RuntimeActionContext,receipts:RuntimeActionReceipt[],humanAnswer:unknown,additional:AdditionalCallInput)=>
  JSON.parse(JSON.stringify({binding,phase,receipts,humanAnswer:humanAnswer??null,context,...additional}));

 function catalogueReceiptsFor(binding:ExecutorBinding,context:RuntimeActionContext,phase:number,all:RuntimeOperation[],saved?:Call){
  if(!["flash-structured.v8","flash-structured.v9",...branchResearchRevisions].includes(binding.adapter.revision))return;
  // Absence on an existing call is the original empty snapshot. Check only its
  // members on replay, so late independent operations cannot change the input.
  const frozen=(saved?.input as AdditionalCallInput|undefined)?.catalogueReceipts;
  if(saved&&frozen===undefined)return;
  if(frozen!==undefined&&!Array.isArray(frozen))throw new TaskConflict("原模型调用的独立目录回执无法核对。");
  const receipts=all.flatMap(op=>{
   const cycle=op.input.executorCycle;
   if(op.kind!=="discover-materials"||op.status!=="complete"||op.runId!==binding.originRunId||op.turnId!==binding.originTurnId||
    op.conversationId!==binding.conversationId||op.input.executorSessionId!==binding.sessionId||op.input.accessHash!==context.accessHash||
    op.input.executorCompletion!=="independent"||typeof cycle!=="number"||!Number.isSafeInteger(cycle)||cycle<0||cycle>=phase||
    frozen&&!frozen.some(receipt=>receipt.operationId===op.operationId))return [];
   const receipt=admission.receipt(op);
   return receipt?.capability==="find_materials"&&receipt.status==="complete"&&receipt.result?[receipt]:[];
  });
  if(!saved)return receipts.length?receipts:undefined;
  if(!isDeepStrictEqual(frozen,JSON.parse(JSON.stringify(receipts))))throw new TaskConflict("原模型调用的独立目录回执无法核对。");
  return frozen;
 }
 async function priorCalls(sessionId:string,phase:number){return operations.transaction(async db=>(await db.query<RuntimeActionPriorCall>("SELECT phase,input,decision,ready,metadata FROM runtime_action_calls WHERE session_id=$1 AND phase<$2 ORDER BY phase",[sessionId,phase])).rows);}

 async function requestedReceipts(binding:ExecutorBinding,phase:number,all:RuntimeOperation[],prior?:RuntimeActionPriorCall[]){
  const rows=prior??await priorCalls(binding.sessionId,phase),last=rows.at(-1);
  return last?.decision?.kind==="read_receipts"?readOriginalRuntimeReceipts(binding,rows,last.decision.references,last.phase,{operations:all,receipt:admission.receipt}):undefined;
 }
 async function advanceRead(id:string,body:RuntimeTurnInput,phase:number,decision:Extract<RuntimeActionDecision,{kind:"read_receipts"}>|ResearchCheck|ResearchReviewCheckpoint,all:RuntimeOperation[],recovering=false){
  const binding=body.serverRuntimeAction!.binding,prior=await priorCalls(binding.sessionId,phase);
  if(binding.adapter.revision===runtimeActionAdapterRevision)throw new TaskConflict("原执行器版本未注册内部回执读取。");
  if(decision.kind==="read_receipts"){
   readOriginalRuntimeReceipts(binding,prior,decision.references,phase,{operations:all,receipt:admission.receipt});
  }else if(!supportsEvidenceContinuity(binding.adapter.revision)){
   throw new TaskConflict("原执行器版本未注册科研核对。");
  }
  await operations.transaction(async db=>{
   await lockActionRun(db,id,body.conversationId,body.turnId,recovering);
   const active=await actionSessionForRun(db,id);
   if(active?.session_id!==binding.sessionId||!isDeepStrictEqual(active.binding,binding))
    throw new TaskConflict("原执行器会话所有权已改变。");
   const input={binding,context:active.context,phase,callId:"phase."+phase,receipts:[],prior,humanAnswer:body.serverRuntimeAction?.humanAnswer};
   const revision=binding.adapter.revision;
   if(isResearchReviewCheckpoint(decision)){
    const stage=researchReviewStage(input);
    const route=binding.researchWorkflow==="factor-transform-required";
    if(decision.kind==="review_research_answer"?stage!=="draft":stage!=="audit"||
       !readResearchAudit(decision,supportsAuditedResearchMethod(revision),supportsFactorCheck(revision))||
       route&&(decision.brief.method.kind!=="factor_attribution"||!isDeepStrictEqual(boundFactorCheck(input),decision.brief.method.report)))
     throw new TaskConflict("原科研核对决定与已确认阶段不符。");
   }
   if(decision.kind==="check_linear_target"&&!canCheckLinearTarget(input))
    throw new TaskConflict("目标量核算不属于当前已确认的研究核查阶段。");
   if(decision.kind==="check_factor_transform"&&(!supportsFactorCheck(revision)||researchReviewStage(input)!=="audit"||boundFactorCheck(input)))
    throw new TaskConflict("单因素检验与原核查阶段不符。");
   if(decision.kind==="check_factor_transform"&&supportsGroundedFactor(revision)){
    const {rows:[row]}=await db.query<{resolution:unknown}>(
     "SELECT metadata->'factorResolution' AS resolution FROM runtime_action_calls WHERE session_id=$1 AND phase=$2 AND metadata ? 'factorResolution'",
     [binding.sessionId,phase]);
    assertFactorResolution(input,all.length>0,decision,row?.resolution);
   }
   if(binding.researchWorkflow==="factor-transform-required"&&isResearchAuditRead(decision.kind)&&decision.kind!=="check_factor_transform"&&
      ordinaryResearchAuditReadsRemaining(input)===0)
    throw new TaskConflict("单因素必需的核对额度须保留。");
   const saved=await db.query(`UPDATE runtime_action_calls SET ready=true
    WHERE session_id=$1 AND phase=$2 AND state='complete' AND error IS NULL AND decision=$3::jsonb`,
    [binding.sessionId,phase,JSON.stringify(decision)]);
   if(!saved.rowCount)throw new TaskConflict("原科研核对决定无法确认。");
   await queue(db,id,phase+1);
  });
 }
 function requestedResearchCheck(prior:RuntimeActionPriorCall[],context:RuntimeActionContext){
  const last=prior.at(-1)?.decision;
  return last&&isResearchCheck(last)?runResearchCheck(last,context.body?.serverExecutorInput?.researchContext?.archive):undefined;
 }
 function phaseReceipts(all:RuntimeOperation[],phase:number){
  const receipts:RuntimeActionReceipt[]=[];
  const previous=Math.max(-1,...all.filter(op=>Number(op.input.executorCycle)<phase).map(op=>Number(op.input.executorCycle)));
  for(const op of all.filter(op=>op.input.executorCycle===previous&&op.input.executorCompletion!=="independent")){const r=admission.receipt(op);if(!r)return;receipts.push(r);}
  return receipts;
 }
 async function decide(id:string,body:RuntimeTurnInput,phase:number,context:RuntimeActionContext,receipts:RuntimeActionReceipt[],signal:AbortSignal,allowDispatch:boolean,all:RuntimeOperation[]=[],correction?:{marker:RuntimeDecisionCorrection;original:Call}){
  const binding=body.serverRuntimeAction!.binding,prior=await priorCalls(binding.sessionId,phase);
  const existing=await readCall(binding.sessionId,phase),receiptPhase=correction?.marker.previousPhase??phase;
  const requested=await requestedReceipts(binding,receiptPhase,all,correction?prior.filter(row=>row.phase<receiptPhase):prior);
  const catalogueReceipts=catalogueReceiptsFor(binding,context,receiptPhase,all,correction?.original??existing);
  const researchCheck=requestedResearchCheck(correction?prior.filter(row=>row.phase<receiptPhase):prior,context);
  const originalReceipts={...(researchCheck?{researchCheck}:{}),...(requested?{requestedReceipts:requested}:{}),...(catalogueReceipts?{catalogueReceipts}:{})};
  const humanAnswer=body.serverRuntimeAction?.humanAnswer;
  if(correction&&!isDeepStrictEqual(correction.original.input,callInput(binding,receiptPhase,context,receipts,humanAnswer,originalReceipts)))
   throw new TaskConflict("原格式纠正的冻结输入已改变。");
  const input=callInput(binding,phase,context,receipts,humanAnswer,{...originalReceipts,...(correction?{decisionCorrection:correction.marker}:{})});
  const adapter=registry.resolve(binding);if(!adapter)throw new TaskConflict("原执行器版本不可用。");
  await assertObservationContextGranted(context);
  if(existing)await recheckPaperUse(context,signal);
  const adapterInput:RuntimeActionAdapterInput={binding,context,phase,callId:"phase."+phase,receipts,prior,
   ...originalReceipts,...(humanAnswer!==undefined?{humanAnswer}:{}),
   ...(correction?{decisionCorrection:correction.marker}:{})};
  const reviewStage=researchReviewStage(adapterInput);
  const blind=supportsBlindResearchAudit(binding.adapter.revision);
  const revision=binding.adapter.revision;
  const auditedMethod=supportsAuditedResearchMethod(revision);
  const factor=boundFactorCheck(adapterInput);
  const methodPlanning=auditedMethod&&reviewStage==="audit"&&!factor;
  const routedFactor=binding.researchWorkflow==="factor-transform-required";
  const originalQuestion=context.body?.query??"";
  function bindResearchReview(decision:RuntimeActionDecision,candidateMaterialPlan?:unknown):RuntimeActionDecision{
   if(candidateMaterialPlan!==undefined){
    if(reviewStage!=="audit")throw new TaskConflict("原取件计划阶段已改变。");
    assertCandidateMaterialAnswer(adapterInput,decision,candidateMaterialPlan);
    return decision;
   }
   if(reviewStage==="audit"&&isReadinessPreparation(adapterInput))
    throw new RuntimeActionDecisionInvalid("当前开工判断须由原回执生成取件计划。","invalid-shape","decision-kind");
   if(reviewStage==="audit"&&candidatePlanCatalogueFacts(adapterInput)){
    if(decision.kind==="operations"&&candidatePlanCanAcquire(adapterInput)&&permittedCandidatePlanAcquisition(decision))return decision;
    if(supportsScientificMethodChecks(revision)||decision.kind==="operations")
     throw new RuntimeActionDecisionInvalid("本轮候选资料须提交取件计划，或追加一次须等待回执的目录检索。","invalid-shape","operation-entry");
   }
   if(decision.kind==="review_research_answer"){
    if(reviewStage==="draft")return decision;
   }else if(decision.kind==="record_research_audit"){
    const audit=readResearchAudit(decision,auditedMethod,supportsFactorCheck(revision));
    if(reviewStage==="audit"&&audit&&(!routedFactor||factor)&&
       (!factor||audit.brief.method.kind==="factor_attribution"&&isDeepStrictEqual(audit.brief.method.report,factor)))return decision;
   }else if(decision.kind==="answer"){
    if(reviewStage==="draft")return {kind:"review_research_answer",draft:decision};
    if(!reviewStage||reviewStage==="review"&&decision.researchReview)return decision;
   }else if(decision.kind==="check_linear_target"){
    if(canCheckLinearTarget(adapterInput))return decision;
   }else if(decision.kind==="check_factor_transform"){
    if(supportsFactorCheck(revision)&&methodPlanning&&researchAuditReadsRemaining(adapterInput)>0&&
       (!routedFactor||groundedFactorName(decision.factor,originalQuestion,humanAnswer)&&
        (!supportsFactorResult(revision)||decision.delivery)))return decision;
   }else if(decision.kind==="operations"&&canAcquireAfterFactorCheck(adapterInput)&&permittedFactorRouteOperations(decision)){
    return decision;
   }else if(methodPlanning&&routedFactor){
    if(decision.kind==="operations"&&permittedFactorRouteOperations(decision)||
       decision.kind==="clarify"&&decision.message===factorClarificationQuestion(originalQuestion)||
       isResearchAuditRead(decision.kind)&&ordinaryResearchAuditReadsRemaining(adapterInput)>0)return decision;
   }else if(!blind||reviewStage==="draft"||methodPlanning&&(decision.kind==="operations"||decision.kind==="clarify")||
     isResearchAuditRead(decision.kind)&&researchAuditReadsRemaining(adapterInput)>0)return decision;
   throw new RuntimeActionDecisionInvalid("科研复核决定不符合当前阶段或可用核对次数。","invalid-shape","decision-kind");
  }
  function adaptedDecision(result:RuntimeActionAdapterResult){
   const plan=result.candidateMaterialPlan;
   const decision=bindResearchReview(result.decision,plan);
   const origin=result.factorClarification;
   const replacement=decision.kind==="clarify"&&(origin==="requested"||origin==="unbound-factor")?
    resolveStandaloneFactorCheck(adapterInput,all.length>0):undefined;
   const answerPositions=decision.kind==="answer"?captureDecision(decision,context.citationReferences):undefined;
   return {
    decision:replacement?bindResearchReview(replacement):decision,
    metadata:{...(decisionLayout(decision)?{answerLayout:decisionLayout(decision)}:{}),...(answerPositions?{answerPositions}:{}),native:result.native,usage:result.usage,...(plan!==undefined?{candidateMaterialPlan:plan}:{}),...(replacement?{factorResolution:{schema:"standalone-factor.v1",origin}}:{})},
   };
  }
  // Only the runtime's typed capability refusal is a known phase outcome.
  // Keep the exact original input and native facts; an ordinary adapter error
  // still leaves an unconfirmed call and must never trigger another dispatch.
  const savePhaseRefusal=async(error:RuntimeActionPhaseUnsupported)=>operations.transaction(async db=>{
   await lockActionRun(db,id,body.conversationId,body.turnId,!allowDispatch);
   const active=await actionSessionForRun(db,id);
   if(active?.session_id!==binding.sessionId||!isDeepStrictEqual(active.binding,binding))throw new TaskConflict("原执行器会话所有权已改变。");
   await db.query("UPDATE runtime_action_calls SET state='complete',error=$3 WHERE session_id=$1 AND phase=$2 AND decision IS NULL AND error IS NULL AND input=$4::jsonb",[binding.sessionId,phase,{error:error.message,code:error.code},input]);
  });
  // Claim a decision repair only against an authenticated receipt from this
  // exact adapter and phase. Native MCP sessions never enter this branch.
  const decisionTransport=adapter.capabilities.transport==="flash-structured"?"responses-api":
    adapter.capabilities.identity.id===claudeGlmAdapterId&&adapter.capabilities.tools==="structured-decision"?"claude-messages":undefined;
  const saveDirectFailure=async(expected?:Pick<NonNullable<ReturnType<typeof readModelDirectTerminal>>,"status"|"outcome">)=>{
   if(signal.aborted||!decisionTransport)return;
   return operations.transaction(async db=>{
    const {rows:[receipt]}=await db.query<{http_delivery:unknown}>(`
     SELECT http_delivery FROM runtime_model_request_receipts WHERE action_session_id=$1 AND action_phase=$2
      AND execution_task_id=$3 AND task_id=$4 AND transport=$5`,[binding.sessionId,phase,id,binding.budgetOwnerId,decisionTransport]);
    // Only recovery may consume a local, pre-transport witness. The original
    // transport-filtered lookup above cannot establish phase uniqueness.
    if(!expected&&isDeepStrictEqual(receipt?.http_delivery,{state:"not-sent"})){
     if(signal.aborted||!existing||existing.state!=="started"||existing.ready!==false||
       existing.decision!==null||existing.error!=null||binding.version!==2||
       binding.sessionId!==binding.originRunId||binding.budgetOwnerId!==binding.originRunId||
       binding.conversationId!==body.conversationId||!isDeepStrictEqual(binding.config,body.config)||
       binding.adapter.revision===runtimeActionAdapterRevision||adapter.capabilities.tools!=="structured-decision"||
       binding.adapter.id!==adapter.capabilities.identity.id||binding.adapter.kind!==adapter.capabilities.executor||
       binding.config.executor!==binding.adapter.kind||
       (decisionTransport==="responses-api"?binding.adapter.id!=="flash-structured"||binding.adapter.kind!=="codex":
        binding.adapter.id!==claudeGlmAdapterId||binding.adapter.kind!=="claude"||
        adapter.capabilities.transport!=="claude-stream-json"||!adapter.accepts(binding.config)))return;
     await lockActionRun(db,id,body.conversationId,body.turnId,!allowDispatch);
     const evidence=await db.query<{exact:boolean}>(`
      SELECT (execution_task_id=$3 AND task_id=$4 AND transport=$5
        AND http_delivery='{"state":"not-sent"}'::jsonb
        AND provider_input_tokens IS NULL AND provider_output_tokens IS NULL) AS exact
      FROM runtime_model_request_receipts WHERE action_session_id=$1 AND action_phase=$2 FOR SHARE`,
      [binding.sessionId,phase,id,binding.budgetOwnerId,decisionTransport]);
     if(evidence.rows.length!==1||evidence.rows[0].exact!==true||signal.aborted)return;
     const active=await actionSessionForRun(db,id);
     if(active?.session_id!==binding.sessionId||!isDeepStrictEqual(active.binding,binding))
      throw new TaskConflict("原执行器会话所有权已改变。");
     if(signal.aborted)return;
     const failure={error:"原阶段已确认未发送模型请求。",code:"EXECUTOR_REQUEST_NOT_SENT",modelDelivery:{state:"not-sent"}};
     const saved=await db.query(`UPDATE runtime_action_calls SET state='complete',error=$3
      WHERE session_id=$1 AND phase=$2 AND state='started' AND NOT ready
        AND decision IS NULL AND error IS NULL AND input=$4::jsonb
        AND admission_recovery_deadline IS NULL
        AND (metadata IS NULL OR metadata='{}'::jsonb OR
          (jsonb_typeof(metadata->'localStop')='object' AND metadata=jsonb_build_object('localStop',metadata->'localStop')))
        AND EXISTS(SELECT 1 FROM runtime_action_sessions s
          JOIN runtime_model_budget_owners b ON b.execution_task_id=s.active_run_id
          WHERE s.session_id=$1 AND s.active_run_id=$5 AND s.active_turn_id=$6
            AND s.binding=$7::jsonb AND s.context=$8::jsonb AND b.owner_id=$9 FOR SHARE OF s,b)
        AND NOT EXISTS(SELECT 1 FROM runtime_action_calls later WHERE later.session_id=$1 AND later.phase>$2)
        AND NOT EXISTS(SELECT 1 FROM runtime_action_admissions WHERE starts_with(identity,'executor:'||$1::uuid::text||':'||$2::integer::text||':'))`,
      [binding.sessionId,phase,failure,input,id,body.turnId,binding,body.serverRuntimeAction!.context,binding.budgetOwnerId]);
     return saved.rowCount===1?failure.error:null;
    }
    const modelDelivery=readModelDirectTerminal(receipt?.http_delivery);
    if(!modelDelivery||expected&&(modelDelivery.status!==expected.status||modelDelivery.outcome!==expected.outcome)||signal.aborted)return;
    await lockActionRun(db,id,body.conversationId,body.turnId,!allowDispatch);
    const active=await actionSessionForRun(db,id);
    if(active?.session_id!==binding.sessionId||!isDeepStrictEqual(active.binding,binding))throw new TaskConflict("原执行器会话所有权已改变。");
    const failure=modelDelivery.outcome==="rejected"?{error:modelHttpRejectionMessage(modelDelivery.status),code:modelHttpRejectionCode,modelDelivery}:
     modelDelivery.outcome==="completed-empty"?{error:runtimeActionDecisionIssueMessage("invalid-json")!,code:"EXECUTOR_DECISION_INVALID",
      decisionDiagnostic:{stage:"structured-decision",phase,reason:"invalid-json"},modelDelivery}:
      {error:modelResponsesTerminalMessage(modelDelivery.outcome),code:modelResponsesTerminalCode,modelDelivery};
    const saved=await db.query(`UPDATE runtime_action_calls SET state='complete',error=$3
     WHERE session_id=$1 AND phase=$2 AND state='started' AND decision IS NULL AND error IS NULL AND input=$4::jsonb`,
     [binding.sessionId,phase,failure,input]);
    return saved.rowCount?failure.error:undefined;
   });
  };
  const protectedHashes=await operations.transaction(async db=>{
   const origin=await readExecutorAuthority(db,binding.originRunId),active=await readExecutorAuthority(db,id);
   return [context.accessHash,origin?.access_hash,active?.access_hash,...(origin?.source_bindings??[]).map(source=>source.accessHash)].filter((v):v is string=>typeof v==="string");
  });
  assertRuntimeActionPrivateInput(input,protectedHashes);
  assertRuntimeActionPrivateInput(adapterInput,protectedHashes);
  const runtimeDelivery=runtimeFactorDelivery(adapterInput,all.length>0);
  if(runtimeDelivery){
   signal.throwIfAborted();
   if(existing){
    if(existing.state!=="complete"||!existing.ready||existing.error||
       existing.metadata?.factorResultPhase!==runtimeDelivery.phase||
       !isDeepStrictEqual(existing.input,input)||!isDeepStrictEqual(existing.decision,runtimeDelivery.decision))
     throw new TaskConflict("已保存的单因素答复无法按原核对复现。");
    return existing.decision!;
   }
   return operations.transaction(async db=>{
    await lockActionRun(db,id,body.conversationId,body.turnId,!allowDispatch);
    const active=await actionSessionForRun(db,id);
    if(active?.session_id!==binding.sessionId||!isDeepStrictEqual(active.binding,binding))
     throw new TaskConflict("原执行器会话所有权已改变。");
    signal.throwIfAborted();
    const saved=await db.query(`INSERT INTO runtime_action_calls(session_id,phase,input,state,ready,decision,metadata)
     VALUES($1,$2,$3,'complete',true,$4,$5) ON CONFLICT DO NOTHING`,
     [binding.sessionId,phase,input,runtimeDelivery.decision,{factorResultPhase:runtimeDelivery.phase}]);
    return saved.rowCount?runtimeDelivery.decision:undefined;
   });
  }
  const catalogueReady=revision==="flash-structured.v12"&&catalogueAssessment(context.body?.query??"")&&
   all.some(op=>{
    if(op.kind!=="discover-materials" || op.status!=="complete" || op.runId!==binding.originRunId ||
       op.input.executorCycle!==phase-1 || op.input.researchRevision!==context.frozen.researchRevision)return false;
    const r=admission.receipt(op);
    return r?.capability==="find_materials" && r.status==="complete" && !!r.result?.items.length;
   });
  const handoff=!catalogueReady&&!reviewStage&&!routedFactor&&!correction&&adapter.capabilities.actions.includes("research_web")&&
   !(revision==="flash-structured.v12"&&catalogueOnly(context.body?.query??""))?
   pendingWorkspaceWebHandoff(context,all.filter(op=>Number(op.input.executorCycle)<phase),phase):undefined;
  const handoffDecision:RuntimeActionDecision|undefined=handoff?
   {kind:"operations",operations:[{action:{capability:"research_web",proposal:handoff.proposal},completion:"await-result",cancelScope:"run"}]}:undefined;
  if(existing){
   if(Object.hasOwn(existing.metadata??{},"factorResultPhase"))throw new TaskConflict("原单因素答复的来源阶段已改变。");
   if(!isDeepStrictEqual(existing.input,input))throw new TaskConflict("原模型调用输入已改变。");if(existing.decision){
    if(existing.metadata?.webHandoffOperation&&(!handoff||existing.metadata.webHandoffOperation!==handoff.operationId||
       !isDeepStrictEqual(existing.decision,handoffDecision)))throw new TaskConflict("已保存的网页接续无法按原目录回执复现。");
    assertFactorResolution(adapterInput,all.length>0,existing.decision,existing.metadata?.factorResolution);
    if(!isDeepStrictEqual(bindResearchReview(existing.decision,existing.metadata?.candidateMaterialPlan),existing.decision))
     throw new TaskConflict("已保存的科研答复未通过复核阶段。");
    restoreLayout(existing.decision,existing.metadata);
    restoreDecision(existing.decision,existing.metadata?.answerPositions);
    return existing.decision;
   }
   const failure=await saveDirectFailure();
   if(failure===null)return; // A lost CAS is not a recovered outcome.
   if(failure)throw new TaskConflict(failure);
   let recovered:RuntimeActionAdapterResult|undefined;
   try{recovered=await adapter.recover?.(adapterInput);}catch(error){
    if(error instanceof RuntimeActionPhaseUnsupported)await savePhaseRefusal(error);
    if(error instanceof RuntimeActionExecutionStopped)await operations.transaction(async db=>{await lockActionRun(db,id,body.conversationId,body.turnId,!allowDispatch);await db.query("UPDATE runtime_action_calls SET state='stopped',error=$3,metadata=COALESCE(metadata,'{}'::jsonb)||jsonb_build_object('executionStop',$4::jsonb) WHERE session_id=$1 AND phase=$2 AND decision IS NULL",[binding.sessionId,phase,{error:error.message,code:error.code,executionStop:error.facts},JSON.stringify(error.facts)]);});
    throw error;
   }
   if(!recovered)return;
   const {decision,metadata}=adaptedDecision(recovered);
   await operations.transaction(async db=>{await lockActionRun(db,id,body.conversationId,body.turnId,!allowDispatch);await db.query("UPDATE runtime_action_calls SET state='complete',decision=$3,metadata=COALESCE(metadata,'{}'::jsonb)||$4::jsonb WHERE session_id=$1 AND phase=$2 AND decision IS NULL",[binding.sessionId,phase,decision,metadata]);});return decision;
  }
  if(!allowDispatch)return;
  if(handoff&&handoffDecision){
   signal.throwIfAborted();
   return operations.transaction(async db=>{
    await lockActionRun(db,id,body.conversationId,body.turnId);
    const session=await actionSessionForRun(db,id);
    if(session?.session_id!==binding.sessionId||!isDeepStrictEqual(session.binding,binding))throw new TaskConflict("原执行器会话所有权已改变。");
    const saved=await db.query(`INSERT INTO runtime_action_calls(session_id,phase,input,state,decision,metadata)
     VALUES($1,$2,$3,'complete',$4,$5) ON CONFLICT DO NOTHING`,
     [binding.sessionId,phase,input,handoffDecision,{webHandoffOperation:handoff.operationId}]);
    return saved.rowCount?handoffDecision:undefined;
   });
  }
  const reserved=await operations.transaction(async db=>{await lockActionRun(db,id,body.conversationId,body.turnId);const session=await actionSessionForRun(db,id);if(session?.session_id!==binding.sessionId)throw new TaskConflict("原模型会话已被领取。");return !!(await db.query("INSERT INTO runtime_action_calls(session_id,phase,input) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",[binding.sessionId,phase,input])).rowCount;});
  if(!reserved)return;
  const activeCall={binding,phase};
  inFlight.add(activeCall);
  try{
   await recordReplyStage(id,reviewStage&&reviewStage!=="draft"&&!methodPlanning?"finalizing-answer":"preparing-model");
   signal.throwIfAborted();
   await recheckPaperUse(context,signal);
   const result=await adapter.decide(adapterInput,signal);signal.throwIfAborted();
   await recheckPaperUse(context,signal);
   if(decisionTransport&&humanAnswer===undefined&&
      repeatedWebSearch(result.decision,all,op=>admission.receipt(op),context.body?.query,context.frozen.researchRevision))
    throw new RuntimeActionDecisionInvalid("本轮同一检索已有回执，请核对原记录。","invalid-shape","operation-entry","duplicate-search");
   const {decision,metadata}=adaptedDecision(result);
   await operations.transaction(async db=>{await lockActionRun(db,id,body.conversationId,body.turnId);await db.query("UPDATE runtime_action_calls SET state='complete',decision=$3,metadata=COALESCE(metadata,'{}'::jsonb)||$4::jsonb WHERE session_id=$1 AND phase=$2 AND decision IS NULL",[binding.sessionId,phase,decision,metadata]);});
   await assertObservationContextGranted(context);
   return decision;
  }catch(error){
   if(error instanceof AgUiInputError){
    await operations.transaction(async db=>{
     await lockActionRun(db,id,body.conversationId,body.turnId);
     await db.query("UPDATE runtime_action_calls SET state='complete',error=$3 WHERE session_id=$1 AND phase=$2 AND state='started' AND decision IS NULL",
      [binding.sessionId,phase,{error:error.message,code:error.code}]);
    });
   }
   if(error instanceof ModelHttpResponseRejected)await saveDirectFailure({status:error.status,outcome:"rejected"});
   if(error instanceof ModelResponsesTerminalFailure)await saveDirectFailure({status:200,outcome:error.outcome});
   if(error instanceof RuntimeActionPhaseUnsupported)await savePhaseRefusal(error);
   if(error instanceof RuntimeActionExecutionStopped)await operations.transaction(async db=>{await lockActionRun(db,id,body.conversationId,body.turnId);await db.query("UPDATE runtime_action_calls SET state='stopped',error=$3,metadata=COALESCE(metadata,'{}'::jsonb)||jsonb_build_object('executionStop',$4::jsonb) WHERE session_id=$1 AND phase=$2 AND decision IS NULL",[binding.sessionId,phase,{error:error.message,code:error.code,executionStop:error.facts},JSON.stringify(error.facts)]);});
   if(error instanceof RuntimeActionDecisionInvalid||error instanceof ModelRequestNotSent){
    // A transport-confirmed empty response still follows JSON parsing, but
    // cannot release the repair reserved for a malformed nonempty response.
    if(error instanceof RuntimeActionDecisionInvalid&&error.issue==="invalid-json"&&await saveDirectFailure({status:200,outcome:"completed-empty"}))throw error;
    const repair=error instanceof RuntimeActionDecisionInvalid&&isDecisionRepair(error.repair)?{repair:error.repair}:{};
    const failure={error:error.message,code:error.code,...(error instanceof ModelRequestNotSent
     ?{modelDelivery:{state:"not-sent",reason:error.reason,stage:error.stage}}
     :error.issue?{decisionDiagnostic:{stage:"structured-decision",phase,reason:error.issue,...repair}}:{})};
    await operations.transaction(async db=>{
     await lockActionRun(db,id,body.conversationId,body.turnId);
     // This is a local schema category. Never retain supplier keys, values or output text.
     const shapeIssue=error instanceof RuntimeActionDecisionInvalid?error.shapeIssue:undefined;
     const reason=error instanceof RuntimeActionDecisionInvalid?error.issue:undefined;
     let next:RuntimeDecisionCorrection|undefined;
     if(!signal.aborted&&!correction&&acceptsDecisionCorrection(binding)&&decisionTransport&&
      (reason==="invalid-json"||reason==="invalid-shape")){
      const active=await actionSessionForRun(db,id);
      if(active?.session_id!==binding.sessionId||!isDeepStrictEqual(active.binding,binding))throw new TaskConflict("原执行器会话所有权已改变。");
      const {rows:[proof]}=await db.query<{allowed:boolean}>(`SELECT EXISTS(
       SELECT 1 FROM runtime_model_request_receipts
       WHERE action_session_id=$1 AND action_phase=$2 AND execution_task_id=$3 AND task_id=$4 AND transport=$5
        AND http_delivery='{"state":"http-response","status":200,"outcome":"completed"}'::jsonb
      ) AND NOT EXISTS(
       SELECT 1 FROM runtime_action_admissions WHERE starts_with(identity,'executor:'||$1::uuid::text||':'||$2::integer::text||':')
      ) AND NOT EXISTS(
       SELECT 1 FROM runtime_action_calls WHERE session_id=$1 AND (phase>$2 OR metadata ? 'decisionCorrection')
      ) AS allowed`,[binding.sessionId,phase,id,binding.budgetOwnerId,decisionTransport]);
      if(proof?.allowed)next={previousPhase:phase,reason,...repair};
     }
     const saved=await db.query(`UPDATE runtime_action_calls SET state='complete',error=$3,
      metadata=CASE WHEN $4::text IS NULL AND $5::jsonb IS NULL THEN metadata ELSE COALESCE(metadata,'{}'::jsonb)
       ||jsonb_strip_nulls(jsonb_build_object('decisionShapeIssue',$4::text,'decisionCorrection',$5::jsonb)) END
      WHERE session_id=$1 AND phase=$2 AND state='started' AND decision IS NULL AND error IS NULL AND input=$6::jsonb`,
      [binding.sessionId,phase,failure,shapeIssue??null,next??null,input]);
     if(next&&saved.rowCount)await queue(db,id,phase+1);
    });
   }
   if(error instanceof ModelCapacityUnavailable)await operations.transaction(db=>db.query("DELETE FROM runtime_action_calls WHERE session_id=$1 AND phase=$2 AND decision IS NULL",[binding.sessionId,phase]));
   throw error;
  }finally{inFlight.delete(activeCall);}
 }
 async function run(id:string,body:RuntimeTurnInput,phase:number,signal:AbortSignal,allowDispatch=true):Promise<Payload|TaskParked>{
  const data=body.serverRuntimeAction!;if(!data||!registry.resolve(data.binding))return {error:"原执行器版本不可用。",code:"EXECUTOR_RESUME_ADAPTER_UNAVAILABLE"};
  const session=await operations.transaction(db=>actionSessionForRun(db,id));if(!session||!isDeepStrictEqual(session.binding,data.binding))return {error:"原执行器会话无法核对。",code:"EXECUTOR_RESUME_BINDING_INVALID"};
  const all=await sessionOps(data.binding.sessionId);
  const original=acceptsDecisionCorrection(data.binding)&&phase>0?await readCall(data.binding.sessionId,phase-1):undefined;
  const marker=scheduledDecisionCorrection(original,phase-1);
  const correction=marker&&original?{marker,original}:undefined;
  const inputPhase=correction?.marker.previousPhase??phase;
  // Phase zero was prepared in the foreground from the saved origin itself.
  const baseContext=correction&&inputPhase===0&&id===data.binding.originRunId?session.context:await phaseContextFor(session.context,all,inputPhase);
  const durable=await readCall(data.binding.sessionId,phase),context=withCitationReferences(baseContext,all,correction?.original??durable);
  const park=async(wakeAt=Date.now()+1_000,event?:Payload,retainedOps=all,wait:Payload={})=>{
   const retained=finalPayload(context,retainedOps,retainedOps.length?"本轮已停止，保留原操作记录及已有资料。":"本轮已停止。").result;
   await tasks.park?.(id,{kind:runtimeActionCheckpointKind,phase,cancelledResult:retained,failedResult:retained,
    ...wait},wakeAt,event);
   return new TaskParked();
  };
  async function waitForOriginalOutcome(){
   const checkpoint=await tasks.step?.(id),now=Date.now();
   const prior=checkpoint?.kind===runtimeActionCheckpointKind&&checkpoint.phase===phase?checkpoint.executorWaitStarted:undefined;
   const started=typeof prior==="number"&&Number.isSafeInteger(prior)?prior:now;
   const elapsed=Math.max(0,now-started);
   if(elapsed>=unknownOutcomeWindow)return deliverFailure(context,all,{error:"恢复期限内未能确认原模型请求的结果。",code:"PRODUCT_EXECUTOR_OUTCOME_UNKNOWN",modelDelivery:{state:"unconfirmed"}});
   const delay=Math.min(30_000,Math.max(2_000,elapsed));
   return park(Math.min(now+delay,started+unknownOutcomeWindow),prior===started?undefined:executorWaitEvent,all,{executorWaitStarted:started});
  }
  const receipts=phaseReceipts(all,inputPhase);if(!receipts)return park();
  // A missing original first call after handoff must never start the model again.
  if(id===data.binding.originRunId&&phase===data.phase&&!durable)return deliverFailure(context,all,missingOriginalOutcome);
  async function settleCallFailure(call:Call,failure:Payload){
   if(acceptsDecisionCorrection(data.binding)&&scheduledDecisionCorrection(call,phase)){
    if(!allowDispatch||signal.aborted||!await tasks.saveStep?.(id,{kind:runtimeActionCheckpointKind,phase:phase+1}))return new TaskParked();
    return run(id,body,phase+1,signal,allowDispatch);
   }
   return deliverFailure(context,all,failure);
  }
  if(durable?.error)return settleCallFailure(durable,durable.error);
  let decision:RuntimeActionDecision|undefined;
  try{decision=await decide(id,body,phase,context,receipts,signal,allowDispatch,all,correction);}
  catch(error){
   if(error instanceof AgUiInputError)return {error:error.message,code:error.code};
   if(error instanceof ModelCapacityUnavailable)return park();
   const saved=await readCall(data.binding.sessionId,phase);
   if(saved?.error)return settleCallFailure(saved,saved.error);
   if(error instanceof ObservationAuthorizationChanged)return observationRefusal(all,error);
   if(error instanceof TaskConflict)return deliverFailure(context,all,{error:error.message,code:"EXECUTOR_RESUME_BINDING_INVALID"});
   if(saved&&!saved.decision)return waitForOriginalOutcome();
   throw error;
  }
  if(!decision)return waitForOriginalOutcome();
  if(decision.kind==="read_receipts"||isResearchCheck(decision)||isResearchReviewCheckpoint(decision)){
   try{await advanceRead(id,body,phase,decision,all,!allowDispatch);}catch(error){if(error instanceof TaskConflict)return deliverFailure(context,all,{error:error.message,code:"EXECUTOR_RECEIPT_REFERENCE_REJECTED"});throw error;}
   if(!await tasks.saveStep?.(id,{kind:runtimeActionCheckpointKind,phase:phase+1}))return new TaskParked();
   return run(id,body,phase+1,signal,true);
  }
  if(decision.kind!=="operations")return deliverDecision(id,context,all,decision);
  try{await settle(id,body,phase,context,decision,!allowDispatch);}
  catch(error){
   const refused=admissionRefusal(error);
   if(refused){
    await operations.transaction(async db=>{await lockActionRun(db,id,body.conversationId,body.turnId,!allowDispatch);await db.query("UPDATE runtime_action_calls SET error=$3 WHERE session_id=$1 AND phase=$2",[data.binding.sessionId,phase,refused]);});
    return deliverFailure(context,await sessionOps(data.binding.sessionId),refused);
   }
   const deadline=await deferAdmission(id,body,phase,decision,false,!allowDispatch);
   return park(Math.min(Date.now()+admissionRetryInterval,deadline),{runtimePhase:{phase:"waiting-executor"}},await sessionOps(data.binding.sessionId));
  }
  const accepted=await sessionOps(data.binding.sessionId),current=accepted.filter(op=>op.input.executorCycle===phase),saved=await readCall(data.binding.sessionId,phase);
  if(!saved?.ready||current.length!==decision.operations.length)return park();
  // A complete phase is sealed before the first human card can be delivered.
  for(const op of current){
   if(!op.currentStepId)continue;
   const step=await operations.readStep(op.operationId,op.currentStepId);
   if(step?.kind==="human"&&step.state==="waiting"){
    const payload=await deliver(context,accepted,(step.request.prompt as {question:string}).question,{clarification:true,clarificationPrompt:step.request.prompt});
    return payload.error?payload:{...payload,runtimeActionInterrupt:{operationId:op.operationId,stepId:step.stepId}};
   }
  }
  const dependent=current.filter(op=>op.input.executorCompletion!=="independent");
  if(!dependent.length)return deliver(context,accepted,"已受理"+current.length+"项独立资料查找，可在本会话资料记录查看进展和结果。");
  const pending=dependent.filter(op=>op.status==="queued"||op.status==="running");
  if(pending.length){
   const waitingOnDiscovery=pending.some(op=>op.kind==="discover-materials"||op.kind==="research-web");
   return park(Date.now()+5_000,undefined,accepted,{waitingOperationIds:pending.map(op=>op.operationId),...(waitingOnDiscovery?{waitingOnDiscovery:true}:{})});
  }
  if(dependent.some(op=>op.status==="cancelled"))return deliver(context,accepted,"操作已取消，保留已经取得的资料。",{error:"本轮依赖的操作已取消。",code:"EXECUTOR_DEPENDENCY_CANCELLED"});
  // Save the next phase before dispatch. Restart reads the original ledger.
  if(!await tasks.saveStep?.(id,{kind:runtimeActionCheckpointKind,phase:phase+1}))return new TaskParked();
  return run(id,body,phase+1,signal,true);
 }
 return {enabled,admission,executors:registry.executors,models:registry.models,configForSelection(selection:ChatExecutorSelection,profileOwner?:string){
  if(!acceptingNewRuns())throw new AgUiInputError("当前运行时暂停新执行器轮受理。",503,"EXECUTOR_NEW_RUNS_DISABLED");
  return registry.configForSelection(selection,profileOwner);
 },profiles:()=>registry.profiles().map(profile=>acceptingNewRuns()?profile:{...profile,availability:{state:"unavailable" as const,reason:"当前运行时暂停新执行器轮受理；已受理原轮继续使用原版本。"}}),
 async stopRun(id:string,reason:"cancelled"|"lease-lost"|"shutdown"){
  const task=await tasks.get(id),body=task?JSON.parse(task.body) as RuntimeTurnInput:undefined,binding=body?.serverRuntimeAction?.binding;if(!binding)return;
  const adapter=registry.resolve(binding);if(!adapter?.stop)return;
  let fact;try{fact=await adapter.stop(binding,reason);}catch{fact={state:"unconfirmed",mode:adapter.capabilities.stop,supplierCancellation:"unconfirmed"};}
  await operations.transaction(db=>db.query("UPDATE runtime_action_calls SET metadata=COALESCE(metadata,'{}'::jsonb)||jsonb_build_object('localStop',$2::jsonb) WHERE session_id=$1",[binding.sessionId,JSON.stringify({...fact,reason})]));return fact;
 },async stopActive(){
  const active=[...inFlight];
  await Promise.all(active.map(async({binding,phase})=>{
   const adapter=registry.resolve(binding);
   if(!adapter)return;
   const unconfirmed={state:"unconfirmed",mode:adapter.capabilities.stop,supplierCancellation:"unconfirmed"} as const;
   let timer:ReturnType<typeof setTimeout>|undefined;
   let fact:RuntimeActionStopResult=unconfirmed;
   try{
    if(adapter.stop)fact=await Promise.race([adapter.stop(binding,"shutdown"),
     new Promise<typeof unconfirmed>(resolve=>{timer=setTimeout(()=>resolve(unconfirmed),4000);})]);
   }catch{fact=unconfirmed;}finally{clearTimeout(timer);}
   await operations.transaction(db=>db.query("UPDATE runtime_action_calls SET metadata=COALESCE(metadata,'{}'::jsonb)||jsonb_build_object('localStop',$3::jsonb) WHERE session_id=$1 AND phase=$2",
    [binding.sessionId,phase,JSON.stringify({...fact,reason:"shutdown"})]));
  }));
 },
 async prepare(id:string,body:RuntimeTurnInput,key:unknown,research:Pick<WorkspaceResearchStateStore,"read">,sources?:ExecutorSourceRequest,pageHash?:string,selected?:{caseObservation?:CaseObservationBinding;layerObservation?:LayerObservationBinding}):Promise<ChatPreparation>{
  const issue=await validateTurnStructure(tasks,body);if(issue)return {error:issue};
  if(!validWorkspaceDiscoveryKey(key))return {error:"本轮需要原工作台操作凭据。"};
  if(body.serverRuntimeAction){
   assertRuntimeActionPrivateInput({query:body.query,humanAnswer:body.serverRuntimeAction.humanAnswer},[body.serverRuntimeAction.context.accessHash], [key]);
   const original=body.serverRuntimeAction;
   registry.requireResume(original.binding);
   await assertObservationContextGranted(original.context);
   await recheckPaperUse(original.context,AbortSignal.timeout(12000));
   return {kind:"foreground",executorAuthority:{accessHash:executorAccessHash(key),sources:[],parentRunId:body.previousTaskId},async run(){await tasks.chat.promote(id,{kind:runtimeActionCheckpointKind},{kind:runtimeActionCheckpointKind,phase:original.phase});return {kind:"handed-off"};}};
  }
  if(Object.hasOwn(body,"observationCheck")||body.questionDecision!==undefined||body.clarificationReply!==undefined||body.clarificationAnswer!==undefined)throw new AgUiInputError("此补答没有可核对的原执行器会话。",422,"EXECUTOR_CONTINUATION_CAPABILITY_UNSUPPORTED");
  const adapter=registry.select(body.config);
  const state=await research.read(body.conversationId);
  const actionObservation=readWorkspaceResearchObservation(body.serverWorkspaceResearchAction);
  if(state.range&&!body.serverWorkspaceResearch&&(!actionObservation||actionObservation.expectedRevision!==state.revision))return {error:"请按原动作与修订明确采用会话研究范围。"};
  const quotes=(body.context.attachedScope??[]).filter(item=>item.kind==="reference");
  const answerReferences=quotes.length||sources?.answerReferenceSources
   ?await operations.transaction(db=>bindAnswerReferences(db,body.conversationId,quotes,sources?.answerReferenceSources,sources?.discoveryRunReference)):[];
  const revision=adapter.capabilities.identity.revision;
  const attachments=(body.context.attachedScope??[]).filter(item=>item.kind==="dataset");
  const paperCitation=readRuntimePaperTableCitation(body.context.citation);
  const authorized=await executorAuthorizedSources(operations,tasks,body.conversationId,body.previousTaskId,sources,admission.receipt,
   supportsBranchResearch(revision)?revision:["flash-structured.v6","flash-structured.v7","flash-structured.v8","flash-structured.v9"].includes(revision),
   {materialIds:runtimeDatasetInputs(attachments,paperCitation).map(item=>item.id),references:answerReferences});
  let selectedHead=sources?.paperHead;
  const datasets=await bindCurrentRuntimeDatasets(attachments,{authorizedMaterials:authorized.materials,restrictToAuthorizedBatch:!!sources?.discoveryReference,
   paperCitation,readPapers:async(ids,signal)=>{
    const page=await currentPaperRecords(ids,signal,selectedHead);
    selectedHead=page.head;
    return page.records;
   }});
  body.serverExecutorInput={researchRevision:state.revision,...(state.range&&body.serverWorkspaceResearch?{scope:state.range.scope}:{}),materials:authorized.materials,materialContexts:authorized.materialContexts,...(authorized.history.length?{history:authorized.history}:{}),
   ...(authorized.workspaceHistory.length?{workspaceHistory:authorized.workspaceHistory}:{}),...(authorized.researchMemory?{researchMemory:authorized.researchMemory}:{}),
   ...(authorized.researchContext?{researchContext:authorized.researchContext}:{})};
  if(authorized.protectedObservationParent&&sources?.discoveryRunReference&&!adapter.capabilities.actions.includes("read_observation"))throw new AgUiInputError("当前执行器版本未注册受保护观测读据复用能力。",422,"EXECUTOR_OBSERVATION_HISTORY_UNSUPPORTED");
  const observationTargets=adapter.capabilities.actions.includes("read_observation")?await buildObservationTargets(body):{};
  const observationAuthorized=Object.keys(observationTargets).length>0;
  const requestsOriginalObservation=/此前|先前|之前|上次|刚才|原来|原观测|原文件|沿用|继续依据|\b(?:previous|prior|earlier|original)\b/iu.test(body.query)&&
   /观测|读据|原件|文件|NetCDF|\b(?:observation|measurement|evidence|artifact)\b/iu.test(body.query);
  if(authorized.protectedObservationParent&&!sources?.discoveryRunReference&&!observationAuthorized&&requestsOriginalObservation)
   throw new AgUiInputError("此浏览器无法核验原观测轮的模型读取授权。原档仍可查看，请重新附加原观测文件和版本后提问。",422,"EXECUTOR_OBSERVATION_REATTACH_REQUIRED");
  const observationHistory=adapter.capabilities.actions.includes("read_observation")?await bindObservationHistory(operations,tasks,body,sources?.discoveryRunReference):[];
  body.serverExecutorInput.selectedContext=await verifyRuntimeExecutorSelectedContext(body,{...selected,observationAuthorized,datasets,answerReferences:answerReferences.map(binding=>binding.fact),researchRevision:state.revision,frozenScope:body.serverWorkspaceResearch?state.range?.scope:undefined,coverage:spatialCoverageClient()});
  const parent=sources?.discoveryRunReference,range=body.serverWorkspaceResearch;
  // Presentation only resolves positional language. It does not extend the
  // authorized history, allow document reads or authorize a calculation.
  const presentation=body.context.browserTurnFrame?.presentation;
  if(presentation)body.serverExecutorInput.selectedContext.presentation=presentation;
  const composer=body.context.browserTurnFrame?.composer;
  if(composer)body.serverExecutorInput.selectedContext.composer=describeComposerContext(composer);
  const rain=body.context.browserTurnFrame?.hourly;
  if(rain){
    if(state.range||body.context.attachedScope?.length||body.context.citation||actionObservation)
      throw new AgUiInputError("请只保留一个研究范围，移除其他引用后再提交。",422,"CONFLICTING_RAIN_SCOPE");
    const {describeHourlySelection}=await import("../src/domain/hourly-rain");
    body.serverExecutorInput.selectedContext.hourlyRain=describeHourlySelection(rain);
  }
  const ref=body.context.browserTurnFrame?.answerSelection;
  if(ref){
   const selected=bindAnswerSelection(ref,authorized,body.previousTaskId,parent?.runId);
   if(!selected)throw new AgUiInputError("此选区无法在本轮可读的回答中核对，请移除选区后粘贴所需行。",422,"ANSWER_SELECTION_UNAVAILABLE");
   body.serverExecutorInput.selectedContext.selectedAnswer=selected;
  }
  const scope=body.serverExecutorInput.selectedContext.selectedScope;
  if(parent&&parent.runId===body.previousTaskId&&range&&scope?.source==="server-frozen-research"&&
   !authorized.protectedObservationParent&&!sources?.discoveryReference&&!body.context.citation&&
   (body.context.attachedScope??[]).every(item=>item.kind==="grid")&&
   await tasks.chat.latestCompleted(body.conversationId)===parent.runId){
   const prior=await operations.transaction(db=>readPriorCatalogueSources(db,body.conversationId,parent,range,scope.coverageRevision));
   if(prior.length)body.serverExecutorInput.priorCatalogueSources=prior;
  }
  if(observationHistory.length)body.serverExecutorInput.selectedContext.observationHistory=observationHistory.map(({sourceRunId,sourceTurnId,operationId,stepId,evidence})=>({sourceRunId,sourceTurnId,...(operationId?{operationId}:{}),...(stepId?{stepId}:{}),evidence:modelObservationEvidence(evidence)}));
  validateRuntimeExecutorInputs(body,adapter.capabilities);
  const factorWorkflow=supportsResearchWorkflowRoute(revision)?classifyResearchWorkflow(body.query):undefined;
  const workflow=factorWorkflow??(supportsScientificMethodChecks(revision)&&canPrepareReadinessFromCatalogue(body)?"readiness-preparation":undefined)??(supportsCandidateMaterialPlan(revision)&&requestsCandidateMaterialPlan(body.query)?"candidate-material-plan":undefined);
  const discoveryManagedWeb=adapter.capabilities.tools==="native-mcp"&&!adapter.capabilities.actions.includes("research_web");
  const freezesDiscoveryScope=discoveryManagedWeb||supportsDiscoverySourceAuthority(revision);
  const parentDiscoveryScope=freezesDiscoveryScope&&authorized.parentRunId?
   await operations.transaction(async db=>{
    const parent=await actionSessionForRun(db,authorized.parentRunId!);
    return parent?.binding.conversationId===body.conversationId?parent.binding.discoverySourceAuthority:undefined;
   }):undefined;
  const discoveryScope=freezesDiscoveryScope?discoverySourceAuthority(body.query,authorized.history,parentDiscoveryScope):undefined;
  const binding:ExecutorBinding={version:2,originRunId:id,originTurnId:body.turnId,sessionId:id,conversationId:body.conversationId,adapter:{kind:body.config.executor,...adapter.capabilities.identity,...(adapter.bindingMetadata?{metadata:adapter.bindingMetadata(body.config)}:{})},config:body.config,budgetOwnerId:id,
   ...(discoveryManagedWeb&&discoveryScope?{discoveryManagedWeb:true as const}:{}),
   ...(supportsWorkPlanResearch(revision)&&process.env.ONEEARTH_R2_UNIFIED_DELIVERY_ENABLED==="true"?{researchDelivery:"unified-v1"}:{}),
   ...(workflow?{researchWorkflow:workflow}:{}),...(discoveryScope?{discoverySourceAuthority:discoveryScope}:{}),capabilities:["find_materials",...domains.flatMap(d=>d.capabilities)].filter(capability=>adapter.capabilities.actions.includes(capability as import("../src/domain/runtime-action").RuntimeActionCapability)) as ExecutorBinding["capabilities"]};
  const inheritedRestriction=answerReferences.some(reference=>reference.sourceRestricted)&&
   !explicitDiscoverySourcePolicy(body.query)&&!releasesDiscoverySourcePolicy(body.query);
  const offeredWeb=binding.capabilities.includes("research_web")?buildRuntimeWebTargets(body,[],false,binding.discoverySourceAuthority?.policy):undefined;
  const webTargets=offeredWeb&&inheritedRestriction?{...offeredWeb,search:false}:offeredWeb;
  const parentArchive=authorized.parentRunId&&!authorized.protectedObservationParent&&!changesTopic(body.query)
   ?(await tasks.terminal(authorized.parentRunId))?.result as DiscoveryResponse|undefined:undefined;
  const previousResearchIntent=parentArchive&&!parentArchive.clarification&&!parentArchive.questionCheck&&
   validResearchIntent(parentArchive.researchIntent)?modelSafeValue(parentArchive.researchIntent):undefined;
  const targets=await operations.transaction(db=>targetBuilder(db,body,sources?.discoveryRunReference?executorAccessHash(sources.discoveryRunReference.accessKey):executorAccessHash(key))),context:RuntimeActionContext={operationId:id,stepId:id,actionId:"session",conversationId:body.conversationId,accessHash:executorAccessHash(key),confirmed:false,body:JSON.parse(JSON.stringify(body)),pageHash,executorBinding:binding,
   frozen:{researchRevision:state.revision,...(body.serverExecutorInput.scope?{scope:body.serverExecutorInput.scope}:{})},
   ...(previousResearchIntent?{previousResearchIntent}:{}),...targets,...(inheritedRestriction?{independentDiscoveryBlocked:true as const}:{}),...(webTargets?{webTargets}:{}),...(observationAuthorized?{observationTargets}:{}),...(observationHistory.length?{observationHistory}:{})};
  if(revision==="flash-structured.v12"&&!authorized.protectedObservationParent){
   const linked=parent&&parent.runId===body.previousTaskId&&parent.runId===authorized.parentRunId?parent.runId:undefined;
   const previous=linked?await operations.transaction(db=>actionSessionForRun(db,linked)):undefined;
   context.researchThread=researchThread(body.query,authorized,body.conversationId,linked,previous);
  }
  if(revision==="flash-structured.v12"&&sources?.discoveryReference){
   const {operationId,batchId}=sources.discoveryReference;
   context.selectedDiscovery={operationId,batchId};
  }
  const paperUse=await bindPaperUse(body.serverExecutorInput,AbortSignal.timeout(12000),undefined,undefined,selectedHead);
  if(paperUse)context.paperUse=paperUse;
  const keys=[key,sources?.discoveryReference?.accessKey,sources?.discoveryRunReference?.accessKey,...(sources?.answerReferenceSources??[]).map(source=>source.accessKey)].filter((v):v is string=>typeof v==="string");
  assertRuntimeActionPrivateInput({query:body.query,authorized:body.serverExecutorInput,targets,researchThread:context.researchThread},keys.map(executorAccessHash),keys);
  body.serverRuntimeAction={binding,context,phase:0};
  return {kind:"foreground",executorAuthority:{accessHash:executorAccessHash(key),sources:authorized.sources,...(answerReferences.length?{answerReferences}:{}),...(authorized.parentRunId?{parentRunId:authorized.parentRunId}:{})},async run(_id,signal){
   const executionContext=withCitationReferences(context,[]);
   let decision:RuntimeActionDecision|undefined;
   try{decision=await decide(id,body,0,executionContext,[],signal,true);}catch(error){
    if(error instanceof AgUiInputError)return {kind:"reply",payload:{error:error.message,code:error.code}};
    if(error instanceof ObservationAuthorizationChanged)return {kind:"reply",payload:observationRefusal(await sessionOps(binding.sessionId),error)};
    const failed=await readCall(binding.sessionId,0);
    if(acceptsDecisionCorrection(binding)&&scheduledDecisionCorrection(failed,0))return {kind:"handed-off"};
    if(failed?.error)return {kind:"reply",payload:await deliverFailure(executionContext,await sessionOps(binding.sessionId),failed.error)};
    if(failed&&!failed.decision){await handoffUnknownOutcome(id,0);return {kind:"handed-off"};}
    throw error;
   }
   if(!decision){await handoffUnknownOutcome(id,0);return {kind:"handed-off"};}
   if(decision.kind==="read_receipts"||isResearchCheck(decision)||isResearchReviewCheckpoint(decision)){
    try{await advanceRead(id,body,0,decision,[]);}catch(error){
     if(error instanceof TaskConflict)return {kind:"reply",payload:await deliverFailure(executionContext,[],{error:error.message,code:"EXECUTOR_RECEIPT_REFERENCE_REJECTED"})};
     throw error;
    }
    return {kind:"handed-off"};
   }
   if(decision.kind==="operations"){try{await settle(id,body,0,executionContext,decision);}catch(error){
    const refused=admissionRefusal(error);
    if(refused){
     await operations.transaction(async db=>{await lockActionRun(db,id,body.conversationId,body.turnId);await db.query("UPDATE runtime_action_calls SET error=$2 WHERE session_id=$1 AND phase=0",[binding.sessionId,refused]);});
     return {kind:"reply",payload:await deliverFailure(executionContext,await sessionOps(binding.sessionId),refused)};
    }
    if(error instanceof Error&&"code" in error&&error.code==="WORKSPACE_COVERAGE_UNAVAILABLE")await deferAdmission(id,body,0,decision,true);
    else if(!(await sessionOps(binding.sessionId)).length)throw error;
   }return {kind:"handed-off"};}
   return {kind:"reply",payload:await deliverDecision(id,executionContext,[],decision)};
  }};
 },run,
 async recoverPlanning(id:string,body:RuntimeTurnInput){
  if(!body.serverRuntimeAction)return false;
  if(!tasks.chat.ownsPlanningRecovery(id))throw new TaskConflict("原轮恢复不属于当前API。");
  return modelExecutionContext.run({role:"foreground",taskId:id,tasks},async()=>{
   const data=body.serverRuntimeAction!;let call=await readCall(data.binding.sessionId,data.phase);
   const original=await operations.transaction(db=>actionSessionForRun(db,id));
   if(!original||!isDeepStrictEqual(original.binding,data.binding)||!isDeepStrictEqual(original.context,data.context)||data.binding.config.model!==body.config.model){
    await tasks.chat.finish(id,"failed",{error:"原执行器绑定或冻结上下文无法核对。",code:"EXECUTOR_RESUME_BINDING_INVALID"});return true;
   }
   if(id!==data.binding.originRunId&&!call){await tasks.chat.promote(id,{kind:runtimeActionCheckpointKind},{kind:runtimeActionCheckpointKind,phase:data.phase});return true;}
   const all=await sessionOps(data.binding.sessionId);
   if(!call){await tasks.chat.finish(id,"failed",await deliverFailure(original.context,all,missingOriginalOutcome));return true;}
   let context:RuntimeActionContext;
   try{
    context=withCitationReferences(await phaseContextFor(original.context,all,data.phase),all,call);
    const receipts=phaseReceipts(all,data.phase);
    if(!receipts)throw new TaskConflict("原持久决策调用输入无法核对。");
    if(call){
     const requestedReceiptsForCall=await requestedReceipts(data.binding,data.phase,all);
     const catalogueReceipts=catalogueReceiptsFor(data.binding,context,data.phase,all,call);
     const prior=await priorCalls(data.binding.sessionId,data.phase);
     const researchCheck=requestedResearchCheck(prior,context);
     if(!isDeepStrictEqual(call.input,callInput(data.binding,data.phase,context,receipts,data.humanAnswer,{requestedReceipts:requestedReceiptsForCall,catalogueReceipts,researchCheck})))
      throw new TaskConflict("原持久决策调用输入无法核对。");
     const adapterInput={binding:data.binding,context,phase:data.phase,callId:"phase."+data.phase,receipts,prior,
      humanAnswer:data.humanAnswer,requestedReceipts:requestedReceiptsForCall,catalogueReceipts,researchCheck};
     const plan=call.metadata?.candidateMaterialPlan;
     const requiresPlan=call.decision?.kind==="answer"&&supportsScientificMethodChecks(data.binding.adapter.revision)&&
      researchReviewStage(adapterInput)==="audit"&&(isReadinessPreparation(adapterInput)||!!candidatePlanCatalogueFacts(adapterInput));
     if(requiresPlan&&plan===undefined)throw new TaskConflict("已保存的开工或取件终稿缺少可核对的计划。");
     if(plan!==undefined){
      if(!call.decision)throw new TaskConflict("已保存的取件计划没有终稿。");
      assertCandidateMaterialAnswer(adapterInput,call.decision,plan);
     }
    }
   }catch{
    await tasks.chat.finish(id,"failed",await deliverFailure(original.context,all,{error:"原持久决策的阶段上下文或回执无法核对。",code:"EXECUTOR_RESUME_BINDING_INVALID"}));return true;
   }
   if(call&&!call.decision&&!call.error){
    try{await decide(id,body,data.phase,context,phaseReceipts(all,data.phase)!,AbortSignal.timeout(5000),false,all);}catch(error){
     const saved=await readCall(data.binding.sessionId,data.phase);
     if(!saved?.error){
      if(error instanceof AgUiInputError){await tasks.chat.finish(id,"failed",{error:error.message,code:error.code});return true;}
      if(error instanceof TaskConflict){await tasks.chat.finish(id,"failed",error instanceof ObservationAuthorizationChanged?observationRefusal(all,error):await deliverFailure(context,all,{error:error.message,code:"EXECUTOR_RESUME_BINDING_INVALID"}));return true;}
      // A transient read failure is still unknown. The same bounded worker wait owns subsequent checks.
     }
    }
    call=await readCall(data.binding.sessionId,data.phase);
   }
   if(!call?.decision&&!call?.error){
    const message=await tasks.chat.get(id);
    if(message)await handoffUnknownOutcome(id,data.phase,Math.min(message.updated,Date.now()));
    return true;
   }
   if(call!.error){await tasks.chat.finish(id,"failed",await deliverFailure(context,all,call!.error));return true;}
   if(!call?.decision)return true;
   if(call.decision.kind==="read_receipts"||isResearchCheck(call.decision)||isResearchReviewCheckpoint(call.decision)){
    try{await advanceRead(id,body,data.phase,call.decision,all,true);}catch(error){if(error instanceof TaskConflict)await tasks.chat.finish(id,"failed",await deliverFailure(context,all,{error:error.message,code:"EXECUTOR_RECEIPT_REFERENCE_REJECTED"}));else throw error;}return true;
   }
   if(call.decision.kind==="operations"){
    try{await settle(id,body,data.phase,context,call.decision,true);}catch(error){
     const refused=admissionRefusal(error);
     if(refused)await tasks.chat.finish(id,"failed",await deliverFailure(context,await sessionOps(data.binding.sessionId),refused));
     else {
      try{await deferAdmission(id,body,data.phase,call.decision,true,true);}
      catch(error){if(!(error instanceof TaskConflict)||(await tasks.chat.get(id))?.status!=="cancelled")throw error;}
     }
    }
   }
   else {
    restoreLayout(call.decision,call.metadata);
    restoreDecision(call.decision,call.metadata?.answerPositions);
    const payload=await deliverDecision(id,context,await sessionOps(data.binding.sessionId),call.decision);
    await tasks.chat.finish(id,payload.error?"failed":"complete",payload);
   }
   return true;
  });
 },
 };
}
export type RuntimeActionLoop=Awaited<ReturnType<typeof runtimeActionLoop>>;
