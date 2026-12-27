import {isDeepStrictEqual} from "node:util";
import {AgUiInputError} from "./ag-ui-input";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {CaseObservationBinding} from "./runtime-case-observation";
import type {LayerObservationBinding} from "./runtime-layer-observation";
import {readCaseObservation,readCaseObservationRef,type CaseObservation} from "../src/domain/case-observations";
import {readLayerObservation,readLayerObservationRef,type LayerObservation} from "../src/domain/layer-observations";
import {readResearchRangeScope,type ResearchRangeScope} from "../src/domain/research-range";
import type {RuntimeExecutorCapabilities,RuntimeExecutorInputKind} from "../src/domain/runtime-executor-capabilities";
import {coverageAllowsNewDirectoryAction} from "./coverage-freshness";
import {readWorkspaceResearchCoverage} from "./workspace-research-state";
import type {spatialCoverageClient} from "./spatial-coverage-client";
import {modelSafeValue} from "./model-context-safety";
import {readRuntimePaperTableCitation,runtimeDatasetInputs,type RuntimeDatasetFact} from "./runtime-dataset-input";
import type {AnswerReferenceFact} from "../src/domain/types";

/** Public model context. Coverage handles are internal authorization, never model input. */
export type RuntimeExecutorSelectedContext={
 presentation?:import("../src/domain/research-surface").ResearchSurface;
 composer?:ReturnType<typeof import("./composer-context").describeComposerContext>;
  hourlyRain?:ReturnType<typeof import("../src/domain/hourly-rain").describeHourlySelection>;
 selectedAnswer?:ReturnType<typeof import("./runtime-answer-selection").bindAnswerSelection>;
 selectedScope?:{source:"server-frozen-research"|"server-verified-explicit";selection:ResearchRangeScope["selection"];place:string;researchRevision:number;coverageRevision:string;summary:ResearchRangeScope["coverageScope"]["summary"]};
 answerReferences?:AnswerReferenceFact[];
 datasets?:RuntimeDatasetFact[];
 observationHistory?:Array<{sourceRunId:string;sourceTurnId:string;operationId?:string;stepId?:string;evidence:import("./observation-research-contract").ModelObservationEvidence}>;
 caseObservation?:CaseObservation;
 layerObservation?:LayerObservation;
 userTimeConstraint?:Extract<NonNullable<RuntimeTurnInput["context"]["attachedScope"]>[number],{kind:"time"}>;
};
function refused(message:string,code="EXECUTOR_INPUT_AUTHORITY_UNCONFIRMED"):never{throw new AgUiInputError(message,422,code);}

/** The bindings must be produced by the existing server resolvers. Browser
 * references alone can never produce observation values. Frozen scope must be
 * the state returned by workspaceResearch.bind/read, with its original revision. */
export async function verifyRuntimeExecutorSelectedContext(body:RuntimeTurnInput,options:{
 caseObservation?:CaseObservationBinding;layerObservation?:LayerObservationBinding;
 frozenScope?:ResearchRangeScope;researchRevision:number;observationAuthorized?:boolean;answerReferences?:AnswerReferenceFact[];datasets?:RuntimeDatasetFact[];
 coverage?:ReturnType<typeof spatialCoverageClient>;signal?:AbortSignal;
}):Promise<RuntimeExecutorSelectedContext>{
 const result:RuntimeExecutorSelectedContext={};
 const caseBinding=options.caseObservation,layerBinding=options.layerObservation;
 if(caseBinding){
  if(caseBinding.status!=="ready")refused(caseBinding.status==="not-selected"?"请先选择当前案例的一条观测，再发问。":"案例原观测当前无法核对，请重新选择。","EXECUTOR_CASE_OBSERVATION_UNAVAILABLE");
  const observation=readCaseObservation(caseBinding.observation),ref=readCaseObservationRef(body.context.caseObservationRef);
  if(!observation||!ref||!Object.entries(ref).every(([key,value])=>isDeepStrictEqual(observation[key as keyof CaseObservation],value)))refused("案例原观测与本轮引用无法核对。");
  result.caseObservation=observation;
 }else if(body.context.caseObservationRef!==undefined)refused("本轮案例引用没有服务端核验结果。");
 if(layerBinding){
  if(layerBinding.status!=="ready")refused(layerBinding.status==="not-selected"?"请先选择当前图层的一条观测，再发问。":"图层原观测当前无法核对，请重新选择。","EXECUTOR_LAYER_OBSERVATION_UNAVAILABLE");
  const observation=readLayerObservation(layerBinding.observation),ref=readLayerObservationRef(body.context.layerObservationRef);
  if(!observation||!ref||!Object.entries(ref).every(([key,value])=>isDeepStrictEqual(observation[key as keyof LayerObservation],value)))refused("图层原观测与本轮引用无法核对。");
  result.layerObservation=observation;
 }else if(body.context.layerObservationRef!==undefined)refused("本轮图层引用没有服务端核验结果。");
 const attachments=body.context.attachedScope??[];
 if(attachments.some(item=>!["grid","time","reference","dataset"].includes(item.kind)&&(item.kind!=="observation"||!options.observationAuthorized)))
  refused("当前组合尚未获准读取这类附件；请使用已授权的原资料批次引用。","EXECUTOR_ATTACHMENT_AUTHORITY_UNSUPPORTED");
 const datasets=runtimeDatasetInputs(attachments.filter(item=>item.kind==="dataset"),readRuntimePaperTableCitation(body.context.citation)),verifiedDatasets=options.datasets??[];
 if(datasets.length!==verifiedDatasets.length||datasets.some((item,index)=>item.id!==verifiedDatasets[index]?.id||item.version!==verifiedDatasets[index]?.publishedVersion))
  refused("所选数据集没有原发布记录的核验结果。","EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED");
 if(verifiedDatasets.length)result.datasets=verifiedDatasets;
 const quotes=attachments.filter(item=>item.kind==="reference");
 const references=options.answerReferences??[];
 if(quotes.length!==references.length||quotes.some((quote,i)=>quote.messageId!==references[i]?.sourceRunId||quote.number!==references[i]?.number))
  refused("所选出处没有原答复的授权记录。");
 if(references.length)result.answerReferences=references;
 const grids=attachments.filter(item=>item.kind==="grid");
 if(grids.length>1)refused("每轮只能核验一个明确的选区。");
 let scope=options.frozenScope,source:"server-frozen-research"|"server-verified-explicit"="server-frozen-research";
 if(grids.length){
  const grid=grids[0];const explicit=readResearchRangeScope({...grid,conditionRevision:grid.conditionRevision??1});
  if(!explicit)refused("所选网格缺少可核对的原覆盖范围，请重新选择。");
  if(scope&&!isDeepStrictEqual(scope,explicit)){
   // An explicit user constraint takes priority but must be verified independently.
   scope=undefined;
  }
  if(!scope){scope=explicit;source="server-verified-explicit";}
 }
 // A passive browser selection is descriptive UI state, not scope authority.
 // Omit it rather than blocking ordinary Chat or promoting it into a target.
 if(scope){
  const valid=readResearchRangeScope(scope);if(!valid)refused("原研究范围快照无效。");
  if(options.coverage||source==="server-verified-explicit"||valid.coverageScope.summary.candidateCount!==null){
   if(!options.coverage)refused("选区核验服务当前不可用。");
   const checked=await readWorkspaceResearchCoverage(valid,options.coverage,options.signal??AbortSignal.timeout(4500),source==="server-frozen-research");
   if(checked.status!=="ready"||checked.watermark!==undefined&&!coverageAllowsNewDirectoryAction(checked))refused("原选区覆盖已过期或当前无法核验，请重新选择。");
  }
  result.selectedScope={source,selection:valid.selection,place:valid.place,researchRevision:options.researchRevision,
   coverageRevision:valid.coverageScope.revision,summary:valid.coverageScope.summary};
 }
 const times=attachments.filter(item=>item.kind==="time");
 if(times.length>1)refused("每轮只能提供一个明确的时间条件。");
 if(times.length){
  const filters=result.selectedScope?.summary.filters;
  if(filters&&(!isDeepStrictEqual(filters.period,times[0].period)||!isDeepStrictEqual(filters.utcWindow??null,times[0].utcWindow)))
   refused("已登记选格与所附时间不一致，请重新确认。");
  result.userTimeConstraint=times[0];
 }
 return modelSafeValue(result);
}

export function runtimeExecutorInputKinds(body:RuntimeTurnInput):RuntimeExecutorInputKind[]{
 const kinds=new Set<RuntimeExecutorInputKind>(["query"]),input=body.serverExecutorInput,selected=input?.selectedContext;
 if(selected?.selectedAnswer||input?.history?.length||input?.workspaceHistory?.length||input?.priorCatalogueSources?.length||input?.materials.length||selected?.answerReferences?.length||selected?.observationHistory?.length)kinds.add("authorized-history");
 if(body.serverRuntimeAction?.humanAnswer!==undefined||body.clarificationAnswer!==undefined)kinds.add("human-answer");
 if(selected?.selectedScope||input?.scope)kinds.add("selected-scope");
 if(selected?.caseObservation||body.context.caseObservationRef!==undefined)kinds.add("case-observation");
 if(selected?.layerObservation||body.context.layerObservationRef!==undefined)kinds.add("layer-observation");
 if(selected?.composer||selected?.hourlyRain||selected?.datasets?.length||body.context.attachedScope?.some(item=>item.kind!=="grid"&&item.kind!=="reference"))kinds.add("attachments");
 return [...kinds];
}
export function validateRuntimeExecutorInputs(body:RuntimeTurnInput,capabilities:Pick<RuntimeExecutorCapabilities,"inputs">):void{
 const required=runtimeExecutorInputKinds(body),missing=required.filter(kind=>!capabilities.inputs.includes(kind));
 if(missing.length)refused("所选执行器组合不支持本轮输入："+missing.join("、")+"。","EXECUTOR_INPUT_CAPABILITY_UNSUPPORTED");
}
