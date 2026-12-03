import {RuntimeActionDecisionInvalid,type RuntimeActionDecision} from "./runtime-action-executor";
import type {RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import {projectCatalogueFacts,readBoundCataloguePriorInput} from "./runtime-catalogue-facts";
import {supportsCandidateMaterialPlan,supportsDiscoverySourceAuthority} from "./research-summary";

/** The material shortlist can prepare a study from directory facts. It
 * cannot answer a request to analyze original data or execute the study. */
const materialObjects=/材料|资料|来源|数据|目录|入口|文件|留出区域|\b(?:data|record|source|dataset|material|catalogue|entrance|file|hold[- ]?out region)s?\b/iu;
const selectionRequest=/清单|交接|(?:哪些|挑|筛|选|确定|找|替代|另一|换一个|值得取).{0,36}(?:材料|资料|来源|数据|区域|入口)|\b(?:inventory|checklist|shortlist|handoff)\b|\b(?:which|select|alternative|independent|holdout|need|obtain)\b.{0,36}\b(?:sources?|datasets?|materials?|regions?)\b/iu;
const catalogueDetails=/^(?:(?:请|并|再|也|或|或者|逐项|分别|一并)\s*)*(?:(?:逐项|分别)\s*)?(?:注明|列明|列出|列|标注|指出|说明|核对|写清|把).{0,45}(?:版本|入口|范围|字段|单位|可比|待补|缺件|能看到|能用到|为何无法确认|无法确认的原因)|^(?:版本|入口|链接|范围|可比|字段|单位|口径|需补|最先该补|先补|缺件|缺测)|^(?:tell|include|show|list|state|note|identify|describe|with)\b.{0,45}\b(?:versions?|coverage|scope|fields?|units?|availability|links?|gaps?|conditions?|entry|entries)\b|^(?:versions?|coverage|scope|fields?|units?|availability|links?|gaps?|entry|entries)\b/iu;
const catalogueContext=/^(?:现有|目前|手头|现在)?(?:的)?(?:材料|资料|数据)(?:还|尚)?(?:不够|不足|有限)(?:(?:做|执行|完成)(?:前面|刚才|上一步)(?:那一步|的计划|的工作)?)?$|^我(?:想|打算|准备|要).{0,24}(?:交|分享|发给).{0,14}(?:同事|团队|组里)$|\bfor (?:my|our) (?:team|colleague)s?$/iu;
const holdoutDesign=/留出(?:检验|设计|计划|区域)|(?:设计|给出|说明).{0,14}留出|\bhold[- ]?out (?:design|plan|region)\b/iu;
const needsFullWorkflow=/https?:\/\/|逐字|显著(?:性|差异|吗)|差异是否显著|公式推导|(?:已经|已)(?:拿到|取得|上传)原(?:数据|表|脚本)|(?:请|先|再|并|然后|顺便|最后|直接|现在|用.{0,14})(?:从.{0,18})?(?:读取|阅读|查阅|翻阅|摘引|引用|提取|复现|算出|测算|计算|运行|复跑|重跑|重新聚类|绘制|作图|估计误差)|\b(?:calculate|compute|run|execute|reproduce|regress|plot|verify by computing|read the original|extract|quote|transcribe|download|statistically significant|manual actually said)\b/iu;

export function requestsCandidateMaterialPlan(question:string){
 const text=question.normalize("NFKC").trim();
 if(needsFullWorkflow.test(text)||
    /(?:上一(?:轮|次)|此前|原课题).{0,24}(?:这次|现在|改为|换成).{0,24}(?:另|找|查|检索)|(?:从未|未曾|之前未)(?:返回|找到|列出)|\b(?:absent from|not found in|not in|outside)\b.{0,24}\b(?:saved|previous|prior|earlier|existing)\b/iu.test(text))return false;
 const clauses=text.split(/[。！？!?；;，,]+|\.(?=\s|$)|\s+(?:and|then|also)\s+|(?<!合|归)(?:并且|并|以及|且|然后|另外|同时)|(?:再|和)(?=(?:请|给|说|说明|列|注明|指出|查|判|计算|核实))/iu)
  .map(clause=>clause.trim()).filter(Boolean);
 const selects=(clause:string)=>selectionRequest.test(clause)&&materialObjects.test(clause);
 return clauses.some(selects)&&clauses.every(clause=>selects(clause)||catalogueDetails.test(clause)||catalogueContext.test(clause)||holdoutDesign.test(clause));
}

export function candidatePlanCatalogueFacts(input:RuntimeActionAdapterInput){
 if(!supportsCandidateMaterialPlan(input.binding.adapter.revision)||
    input.binding.researchWorkflow!=="candidate-material-plan"||input.humanAnswer!==undefined)return;
 const body=input.context.body;
 const authorized=body?.serverExecutorInput,selected=authorized?.selectedContext;
 if(!body||body.context.citation||body.context.attachedScope?.length||Object.keys(selected??{}).length||
    input.context.webTargets?.sources.length||input.context.observationHistory?.length||
    input.context.webCitationFacts?.some(fact=>fact.savedSource)||
    authorized?.researchContext?.items.some(item=>item.evidenceUses?.some(use=>use.level==="observed"))||
    authorized?.researchContext?.previousWorkPlan?.evidenceUses?.some(use=>use.level==="observed"))return;
 const potentiallyReadsOriginal=(kind:string)=>kind==="research_web"||kind==="read_observation";
 if([...input.receipts,...(input.requestedReceipts??[])].some(receipt=>potentiallyReadsOriginal(receipt.capability))||
    input.prior.some(row=>row.ready===true&&row.decision?.kind==="operations"&&readBoundCataloguePriorInput(input,row)&&
     row.decision.operations.some(operation=>potentiallyReadsOriginal(operation.action.capability))))return;
 const facts=projectCatalogueFacts(input);
 if(facts&&(facts.entries.length||supportsDiscoverySourceAuthority(input.binding.adapter.revision)&&facts.counts.batches))return facts;
}


function materialOperation(capability:string){
 return capability==="find_materials"||capability==="query_catalogue";
}

export const candidatePlanAcquisitionCapabilities=["find_materials","query_catalogue"] as const;

export function candidatePlanCanAcquire(input:RuntimeActionAdapterInput){
 return !input.prior.some(row=>row.ready===true&&row.decision?.kind==="operations"&&readBoundCataloguePriorInput(input,row)&&
  row.decision.operations.some(operation=>materialOperation(operation.action.capability)));
}

export function permittedCandidatePlanAcquisition(decision:Extract<RuntimeActionDecision,{kind:"operations"}>){
 return decision.operations.length===1&&decision.operations.every(operation=>
  materialOperation(operation.action.capability)&&operation.completion==="await-result"&&operation.cancelScope==="run");
}


function holdoutRequirement(question:string){
 if(!/留出|\bhold[- ]?out\b/iu.test(question)||/(?:无需|不用|不要)(?:做|设计)?留出|\bno (?:need for a )?hold[- ]?out\b/iu.test(question))return;
 const unit=/(?:时间|时段|年份).{0,6}留出|留出.{0,8}(?:时段|年份)|\b(?:temporal|time[- ]window) hold[- ]?out\b/iu.test(question)?"time-window":
  /(?:空间|区域|地区).{0,6}留出|留出.{0,8}(?:区域|地区|空间块)|\b(?:spatial|regional) hold[- ]?out\b/iu.test(question)?"spatial-block":undefined;
 const criterion=/预测误差|\bprediction error\b/iu.test(question)?"prediction-error":
  /(?:名次|排名)稳定|\brank(?:ing)? stability\b/iu.test(question)?"rank-stability":
  /(?:分组|划分|分类)一致|\bgroup(?:ing)? agreement\b/iu.test(question)?"group-agreement":undefined;
 return {unit,criterion};
}

export function candidatePlanRequestInstructions(question:string){
 const holdout=holdoutRequirement(question);
 if(!holdout)return "";
 return "\n原问题明确要求留出检验，最终方案须有 holdout。"+(holdout.unit?"切分单位须使用 "+holdout.unit+"。":"")+
  (holdout.criterion?"评价口径须使用 "+holdout.criterion+"。":"");
}

export function validateCandidatePlanRequest(question:string,plan:unknown){
 const requirement=holdoutRequirement(question);
 if(!requirement)return;
 const holdout=plan&&typeof plan==="object"&&"holdout" in plan?plan.holdout:undefined;
 if(!holdout||typeof holdout!=="object"||
    requirement.unit&&(!("unit" in holdout)||holdout.unit!==requirement.unit)||
    requirement.criterion&&(!("criterion" in holdout)||holdout.criterion!==requirement.criterion))
  throw new RuntimeActionDecisionInvalid("取件计划缺少原要求的留出设计或评价口径。","invalid-shape","answer-fields");
}
