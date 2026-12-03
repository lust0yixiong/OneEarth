import {boundFactorTransform} from "./research-answer-review";
import {factorPlan,renderFactorResult,runFactorTransform,type FactorTransform} from "./research-factor-check";
import {readCompactResearchHandoff} from "./research-handoff-skill";
import {groundedFactorRevision,supportsFactorResult} from "./research-summary";
import {groundedFactorName,groundedStandaloneFactorComparison,methodOnlyFactorComparison,readStandaloneFactorQuestion} from "./research-workflow-route";
import type {RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";

const comparisonNames={
 partition:"同一批对象的分组",
 ranking:"同一批对象的名次",
 other:"原任务预先定义的输出",
};
const noOriginal="尚需原始对象与指标表、单位、进入决策前的变换顺序，以及可复跑的基线设置。";
const factorLimit="单因素对照衡量指定改幅下的敏感性，不能从一次输出变化或不变推出相对主导。";

function standaloneFactorBody(input:RuntimeActionAdapterInput,hasOperations:boolean){
 if(!supportsFactorResult(input.binding.adapter.revision)||
    input.binding.researchWorkflow!=="factor-transform-required"||input.humanAnswer!==undefined||hasOperations)return;
 const body=input.context.body,authorized=body?.serverExecutorInput;
 if(!body||body.context.citation||body.context.attachedScope?.length||input.context.webTargets?.sources.length||
    Object.keys(authorized?.selectedContext??{}).length||input.context.observationHistory?.length||
    authorized?.materials?.length||authorized?.priorCatalogueSources?.length||authorized?.researchContext)return;
 return body;
}

export function resolveStandaloneFactorCheck(input:RuntimeActionAdapterInput,hasOperations:boolean):FactorTransform|undefined{
 if(input.binding.adapter.revision!==groundedFactorRevision||boundFactorTransform(input))return;
 const body=standaloneFactorBody(input,hasOperations);
 const authorized=body?.serverExecutorInput;
 if(!body||body.previousTaskId||authorized?.history?.length||authorized?.workspaceHistory?.length)return;
 const request=readStandaloneFactorQuestion(body.query);
 if(request)return {kind:"check_factor_transform",factor:request.factor,transform:request.transform,
  from:1,to:0.5,delivery:{kind:"method-only",comparison:request.comparison}};
}

export function runtimeFactorDelivery(input:RuntimeActionAdapterInput,hasOperations:boolean){
 if(input.decisionCorrection)return;
 const body=standaloneFactorBody(input,hasOperations);
 if(!body)return;
 const source=boundFactorTransform(input);
 const {request,phase}=source??{};
 if(phase!==input.phase-1||!request||request.delivery?.kind!=="method-only"||
    !groundedFactorName(request.factor,body.query,input.humanAnswer))return;
 const verifyComparison=input.binding.adapter.revision===groundedFactorRevision?groundedStandaloneFactorComparison:methodOnlyFactorComparison;
 const comparison=verifyComparison(body.query,request.factor,request.transform);
 if(!comparison||request.delivery.comparison!==comparison)return;
 const report=runFactorTransform(request);
 const plan=factorPlan(report,comparison);
 const scaleBoundary=comparison==="partition"?
  "如果原流程先按列从同批样本重算 z 分数，正比例换单位可能在这一步抵消。先核对实际进入距离函数的数值；若要测分组对该列有效权重的敏感性，就固定原预处理，并在它之后单独调整该列。":
  "先核对变换前后实际进入原决策函数的数值或系数。若原流程把所选变化抵消，输出相同只说明此流程对此变换不变。";
 const message=["可以用一次只动一个因素的配对对照，判断「"+request.factor+"」是否影响"+comparisonNames[comparison]+"。",
  ...(report.transform==="scale"?["先区分原流程里的单位换算和有意改变决策权重。"+scaleBoundary]:[]),
  "下文的两档系数仅为对照示意。正式运行须先复现原设置，再选择有依据的改幅。",renderFactorResult(report),factorLimit].join("\n\n");
 const decision=readCompactResearchHandoff({
  kind:"handoff",message,firstAction:{
   purpose:"核对「"+request.factor+"」变化对"+comparisonNames[comparison]+"的影响",
   work:plan.work,deliverable:plan.deliverable,readyWhen:plan.readyWhen,gaps:[noOriginal],sources:[],
  },
  researchUpdate:{changes:[
   {kind:"upsert",category:"constraint",anchor:{from:"answer",quote:factorLimit}},
   {kind:"upsert",category:"open-question",anchor:{from:"answer",quote:noOriginal}},
  ]},
 },new Map(),new Set(),undefined);
 return {phase,decision};
}
