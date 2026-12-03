import {publicPage} from "./fetch-pages";
import {executorAnswer} from "./product-executor";
import {researchDecisionObject,researchDecisionText} from "./research-handoff-evidence";
import {workPlanHeading,type ResearchWorkPlan} from "./research-work-plan";
import {RuntimeActionDecisionInvalid,type ResearchContinuityAnswer} from "./runtime-action-executor";
import type {CatalogueFactEntry,CatalogueFactSnapshot,CatalogueFacts} from "./runtime-catalogue-facts";

const roles={
 "original-input-candidate":"原分析输入候选，待与原输入清单逐项核对",
 "grouping-boundary":"分组或边界候选，待核分组规则和覆盖对象",
 "derived-alternative":"估算替代候选，仅用于核过适用范围后的替代对照",
 "independent-comparison":"独立对照候选，待核样本和上游来源的独立性",
 "background":"背景材料候选，用于理解定义或追溯出处",
} as const;
const checks={
 "version-and-origin":"发布方、文件版本和原分析输入清单中的原件身份",
 "coverage":"原件报告的空间范围、时段、粒度及缺测范围",
 "variables-and-units":"变量定义、单位、换算和缺测编码",
 "processing-and-lineage":"原始输入、估算或派生方法、处理顺序和误差说明",
 "matching-keys":"样本标识、关联键和重复记录处理规则",
 "group-membership":"分组成员、边界规则及其版本",
 "upstream-independence":"上游来源、重复取样和分析样本的重叠",
} as const;
const artifacts={
 "original-matrix":{name:"本次分析使用的样本 × 变量矩阵",fields:"样本标识、列定义、单位、纳入范围和原文件版本"},
 "original-settings":{name:"本次分析的原始设置和运行记录",fields:"预处理顺序、缺测规则、尺度、权重、算法及参数，以及适用的随机种子"},
 "sample-and-boundary":{name:"原始样本清单与分组或边界说明",fields:"样本标识、纳入规则、分组或边界版本，以及时空范围"},
 "alignment-specification":{name:"两侧可比性的对齐说明",fields:"对象、范围、时间窗、粒度、单位和关联键"},
 "comparison-records":{name:"用于对照的原始记录",fields:"实际观测对象、测量定义、样本版本、时间窗和单位，可沿用本任务的原测量"},
 "derivation-record":{name:"估算或派生的处理记录",fields:"上游输入、变换过程、估算假设、误差及适用范围"},
} as const;
const holdoutUnits={
 "entity":"完整对象",
 "spatial-block":"空间块",
 "time-window":"完整时间窗",
 "source":"来源批次",
} as const;
const holdoutChecks={
 "sample-overlap":"核对训练和留出对象或覆盖是否重叠，防止样本泄漏",
 "definition-alignment":"核对目标量、单位和粒度是否一致",
 "missing-inputs":"记录留出对象中缺失或无法应用的输入及比例",
} as const;
const holdoutCriteria={
 "group-agreement":"有可比的既定分组时，先对齐标签再给交叉表和一致率，同时报告无法归属的比例。没有既定分组时，报告可归属比例和各组在留出范围的分布，保留分组真值未知的边界",
 "rank-stability":"按原任务的同一度量计算留出样本的名次及反转对，报告有效样本和并列的处理",
 "prediction-error":"用留出对象的同口径目标量计算预先选定的误差指标，同时报告样本数和缺失比例",
} as const;
type Role=keyof typeof roles;
type Check=keyof typeof checks;
type Artifact=keyof typeof artifacts;
type HoldoutCheck=keyof typeof holdoutChecks;
const catalogueAnchorFields={title:"题名",resourceType:"资源类型",source:"发布方",catalogueVersion:"目录版本"} as const;
type ItemAssessment={field:keyof typeof catalogueAnchorFields;quote:string;variant?:number;use:string;scope:string;excludeWhen:string};
type Candidate={entry:CatalogueFactEntry;role:Role;checks:Check[];assessment?:ItemAssessment};
type FirstAction={kind:"verify-candidate";item:Candidate;check:Check}|{kind:"request-original";artifact:Artifact};
type Holdout={item?:Candidate;unit:keyof typeof holdoutUnits;criterion:keyof typeof holdoutCriteria;checks:HoldoutCheck[]};
type DeliveryPurpose="material-selection"|"readiness-preparation";
type CandidatePlanOptions={contextualItems?:boolean};
const itemLimit=12;

const roleChecks:Record<Role,readonly Check[]>={
 "original-input-candidate":["version-and-origin"],
 "grouping-boundary":["group-membership"],
 "derived-alternative":["processing-and-lineage"],
 "independent-comparison":["upstream-independence"],
 "background":[],
};
const literal=(text:string)=>text.replace(/[&<>`*_~|\\$!#{}\[\]()（）［］【】〔〕]/gu,
 char=>`&#${char.charCodeAt(0)};`);

function invalid():never{
 throw new RuntimeActionDecisionInvalid("候选材料、核对步骤或分析前提无法核对。","invalid-shape","answer-fields");
}

function hasOnly(row:Record<string,unknown>,keys:readonly string[]){
 return Object.keys(row).every(key=>keys.includes(key));
}

function keyOf<T extends Record<string,unknown>>(value:unknown,vocabulary:T):value is Extract<keyof T,string>{
 return typeof value==="string"&&Object.hasOwn(vocabulary,value);
}

function keysOf<T extends Record<string,unknown>>(value:unknown,vocabulary:T,min:number,max:number):Extract<keyof T,string>[]{
 if(!Array.isArray(value)||value.length<min||value.length>max||new Set(value).size!==value.length||
  !value.every(item=>keyOf(item,vocabulary)))invalid();
 return value;
}

const estimatedMaterial=/(?:估算|推算|反演|降尺度|插值|模拟|派生|合成数据|\b(?:estimates?|estimated|model(?:ed|led)|simulated|synthetic|imputed|interpolated|downscaled|derived|reanalysis)\b)/iu;

function indicatesEstimate(entry:CatalogueFactEntry){
 return [entry,...(entry.variants??[])].some(row=>
  [row.title,row.resourceType].some(value=>value&&estimatedMaterial.test(value)));
}

function contextualText(value:unknown,max:number):value is string{
 return researchDecisionText(value,max)&&value.trim()===value&&
  !/[\u0000-\u001f\u007f\u2028\u2029]|https?:\/\/|\[\[|(?:目录|条目|来源)\s*C[0-9]+/iu.test(value);
}

function readItemAssessment(value:unknown,entry:CatalogueFactEntry):ItemAssessment|undefined{
 const snapshots=[entry,...(entry.variants??[])];
 if(value===undefined&&!snapshots.some(snapshot=>Object.keys(catalogueAnchorFields).some(field=>
  snapshot[field as keyof typeof catalogueAnchorFields])))return;
 if(!researchDecisionObject(value)||!hasOnly(value,["anchor","use","scope","excludeWhen"])||
  !contextualText(value.use,220)||!contextualText(value.scope,340)||!contextualText(value.excludeWhen,240))invalid();
 const anchor=value.anchor;
 if(!researchDecisionObject(anchor)||!hasOnly(anchor,["field","quote","variant"])||
  !keyOf(anchor.field,catalogueAnchorFields)||!researchDecisionText(anchor.quote,220)||anchor.quote.trim()!==anchor.quote||
  /[\u0000-\u001f\u007f\u2028\u2029]/u.test(anchor.quote))invalid();
 const variant=anchor.variant;
 let snapshot:CatalogueFactSnapshot=entry;
 if(Object.hasOwn(anchor,"variant")){
  if(typeof variant!=="number"||!Number.isSafeInteger(variant)||variant<1||!entry.variants?.[variant-1])invalid();
  snapshot=entry.variants[variant-1];
 }
 if(!snapshot[anchor.field]?.includes(anchor.quote))invalid();
 return {field:anchor.field,quote:anchor.quote,...(typeof variant==="number"?{variant}:{}),
  use:value.use,scope:value.scope,excludeWhen:value.excludeWhen};
}

function readItems(value:unknown,facts:CatalogueFacts|undefined,contextualItems:boolean){
 if(!Array.isArray(value)||value.length>itemLimit)invalid();
 const fields=contextualItems?["ref","role","checks","assessment"]:["ref","role","checks"];
 const result=new Map<number,Candidate>();
 for(const row of value){
  if(!researchDecisionObject(row)||!hasOnly(row,fields)||
   typeof row.ref!=="number"||!Number.isSafeInteger(row.ref)||row.ref<1||
   result.has(row.ref)||!keyOf(row.role,roles))invalid();
  const matches=facts?.entries.filter(entry=>entry.ref===row.ref);
  if(matches?.length!==1)invalid();
  const [entry]=matches;
  if(row.role==="original-input-candidate"&&indicatesEstimate(entry))invalid();
  const requested=keysOf(row.checks,checks,1,4);
  const assessment=contextualItems?readItemAssessment(row.assessment,entry):undefined;
  result.set(row.ref,{entry,role:row.role,checks:[...new Set([...requested,...roleChecks[row.role]])],assessment});
 }
 return result;
}

function readFirstAction(value:unknown,items:Map<number,Candidate>):FirstAction{
 if(!researchDecisionObject(value))invalid();
 if(value.kind==="request-original"&&hasOnly(value,["kind","artifact"])&&keyOf(value.artifact,artifacts))
  return {kind:"request-original",artifact:value.artifact};
 if(value.kind==="verify-candidate"&&hasOnly(value,["kind","ref","check"])&&
  typeof value.ref==="number"&&keyOf(value.check,checks)){
  const item=items.get(value.ref);
  if(item?.checks.includes(value.check))return {kind:"verify-candidate",item,check:value.check};
 }
 return invalid();
}

function readAnalysis(value:unknown,action:FirstAction){
 if(!researchDecisionObject(value)||!hasOnly(value,["kind","prerequisites"])||
    value.kind!=="replay"&&value.kind!=="comparison")invalid();
 const requested=keysOf(value.prerequisites,artifacts,0,6);
 const required:Artifact[]=value.kind==="replay"?["original-matrix","original-settings"]:["comparison-records","alignment-specification"];
 const prerequisites=[...new Set([...(action.kind==="request-original"?[action.artifact]:[]),...required,...requested])];
 return {kind:value.kind,prerequisites};
}

function readHoldout(value:unknown,items:Map<number,Candidate>):Holdout{
 if(!researchDecisionObject(value)||!hasOnly(value,["ref","unit","criterion","checks"])||
    !keyOf(value.unit,holdoutUnits)||!keyOf(value.criterion,holdoutCriteria))invalid();
 const item=typeof value.ref==="number"?items.get(value.ref):undefined;
 if(Object.hasOwn(value,"ref")&&item?.role!=="independent-comparison")invalid();
 const requested=keysOf(value.checks,holdoutChecks,0,3);
 const mandatory:HoldoutCheck[]=["sample-overlap","definition-alignment"];
 return {item,unit:value.unit,criterion:value.criterion,checks:[...new Set([...requested,...mandatory])]};
}

function namedLink(title:string,url:string|undefined){
 const label=literal(title);
 if(!url||!publicPage(url))return label;
 return `[${label}](${url.replace(/[()\[\]|]/gu,char=>"%"+char.charCodeAt(0).toString(16))})`;
}

function timeRange(range:[number,number|null]){
 const [start,end]=range;
 if(end===null)return `${start} 年起，末年未载`;
 return start===end?`${start} 年`:`${start}–${end} 年`;
}

function coverage(snapshot:CatalogueFactSnapshot){
 const lines=[
  ...(snapshot.reportedYears?["目录转录的报告时段 "+timeRange(snapshot.reportedYears)]:[]),
  ...(snapshot.catalogueYears?["目录标注的年份 "+timeRange(snapshot.catalogueYears)]:[]),
  ...(snapshot.reportedUtcWindow?["目录转录的 UTC 时间窗 "+
   snapshot.reportedUtcWindow.map(time=>new Date(time).toISOString()).join(" 至 ")]:[]),
 ];
 return lines.length?lines.join("；"):"目录未提供时段";
}

function entryName(entry:CatalogueFactEntry){
 return entry.title??entry.entryId;
}

const versionStatus:Record<CatalogueFactEntry["versionStatus"],string>={
 recorded:"目录已登记版本",
 missing:"目录未载版本",
 incomplete:"部分目录记录未载版本",
 conflict:"目录版本互有冲突，按各条记录分列",
};

function formatCandidate(item:Candidate,contextualItems:boolean){
 const {entry}=item;
 const variantLines=entry.variants?.map(variant=>{
  const name=variant.title??entryName(entry);
  return "  - 目录记录 "+namedLink(name,variant.sourceUrl)+
   `。目录版本 ${variant.catalogueVersion?literal(variant.catalogueVersion):"未载"}。${coverage(variant)}。`+
   (variant.sourceUrl?"":"这条记录未载入口。");
 })??[];
 const identity=namedLink(entryName(entry),entry.sourceUrl);
 const version=entry.versionStatus==="recorded"&&entry.catalogueVersion?"目录版本 "+literal(entry.catalogueVersion):versionStatus[entry.versionStatus];
 const source=entry.source?"目录所载发布方 "+literal(entry.source)+"。":"";
 return [`- ${identity}（${roles[item.role]}）。${source}${version}。${coverage(entry)}。`+
  (entry.sourceUrl?"":variantLines.length?"无共同入口，见下列目录记录。":"目录未载入口。")+
  (item.role!=="derived-alternative"&&indicatesEstimate(entry)?" 目录名称或类型提示估算或派生，需核对上游及适用范围。":"")+
  " 待核 "+item.checks.map(check=>checks[check]).join("；")+"。",
 ...variantLines,
 ...(item.assessment?[
  "  - 目录摘录　"+(item.assessment.variant?`第 ${item.assessment.variant} 条目录记录的`:"")+
   catalogueAnchorFields[item.assessment.field]+"「"+literal(item.assessment.quote)+"」。",
  "  - 候选用途与核验（待验证）　"+literal(item.assessment.use)+"。比较前核对 "+literal(item.assessment.scope)+
   "。排除条件　"+literal(item.assessment.excludeWhen)+"。",
 ]:contextualItems?["  - 暂无可绑定的目录字段。先核原件身份和覆盖范围。"]:[]),
 ...(entry.omittedVariants?[`  - 另有 ${entry.omittedVariants} 条目录记录本轮未展开。`]:[])].join("\n");
}

function workPlan(action:FirstAction,analysis:ReturnType<typeof readAnalysis>,purpose:DeliveryPurpose):ResearchWorkPlan{
 const gaps=analysis.prerequisites.map(key=>{
  if(purpose==="readiness-preparation"&&key==="comparison-records")
   return "各比较对象的实际记录或样本。涉及配对时须分别取得两侧原始记录和标识、时间、位置、相关层位、值、单位及质控。";
  if(purpose==="readiness-preparation"&&key==="alignment-specification")
   return "与目标量和粒度相符的对齐规则及实际核对结果，包括标识映射、适用的时空或层位容差和可比性检查。";
  return `${artifacts[key].name}，需另核${artifacts[key].fields}。`;
 });
 const analysisGate=analysis.kind==="replay"?
  "按同一分析的原矩阵和原设置逐项核实分析前提后，才开始复算。":
  purpose==="readiness-preparation"?
   "实际开始比较或配对前，逐项核实所有所需原始记录及对齐规则。尚缺的内容可先登记为缺件。":
   "先核实对照原记录和对齐说明，再开展比较。如需复算原分析，仍须核对原矩阵和原设置。";
 if(action.kind==="request-original"){
  const artifact=artifacts[action.artifact];
  return {purpose:"先确认第一项待取原件。",
   work:`向原分析维护人或原发布方索取「${artifact.name}」，并要求保留${artifact.fields}。`,
   deliverable:`「${artifact.name}」及对应的版本或交付说明。`,
   readyWhen:"先登记实际收到的原件和本步核对结果。"+analysisGate,gaps};
 }
 const {item,check}=action;
 const identity=namedLink(entryName(item.entry),item.entry.sourceUrl);
 return {purpose:"先查第一条候选能否满足所选用途。",
  work:item.entry.sourceUrl?`从${identity}的目录入口核对${checks[check]}，必要时向该条目所载发布方索取原件或字典。`:
   `按目录条目「${identity}」定位发布方或材料维护人，索取对应原件或字典，核对${checks[check]}。`,
  deliverable:"一条取件记录，含实际取得的原件或字典、版本、本步所核字段和仍缺的内容。",
  readyWhen:"先记录该候选的核对结果。"+analysisGate,gaps};
}

const pairedGroupAgreement="对相同的留出对象 ID，分别应用预先限定的基线和扰动方案产生归属。按两套结果作交叉表或计算 ARI，报告未能配对或归属的比例，判断配对分组的稳定性。有适用且同尺度的独立参考标签时，另评外部准确性。";

function formatHoldout({item,unit,criterion,checks:toCheck}:Holdout,contextualItems:boolean){
 const auxiliary=item?"可另以「"+literal(entryName(item.entry))+
  "」作辅助的跨来源核对，先查两侧是否共用上游输入。留出检验可先使用原测量来源中的留出样本。":"同一测量来源的留出样本可用于检验。";
 const evaluation=contextualItems&&criterion==="group-agreement"?pairedGroupAgreement:holdoutCriteria[criterion]+"。";
 return "**留出检验计划**　先按"+holdoutUnits[unit]+"切分并冻结留出范围。只用训练样本拟合预处理和方法设置，再将固定后的规则应用到留出样本的同口径测量。"+
  toCheck.map(check=>holdoutChecks[check]).join("；")+"。预先写明评价口径。"+evaluation+auxiliary;
}

function contextualDeliverable(items:number,analysis:ReturnType<typeof readAnalysis>,firstDelivery:string){
 const ledger=items?
  `一份逐项来源台账，覆盖所选 ${items} 项候选，逐条登记来源、版本、入口、可比范围和实际取得或仍缺的材料。`:
  "一份来源与缺件台账，逐条登记已经定位的来源、仍缺的入口及索取对象。";
 const originals=analysis.kind==="replay"?
  "另交同次分析的样本 × 变量矩阵、原始设置和运行记录。":
  "另交比较各侧实际记录和对齐核验说明。需要复算原分析时，还须交付同次分析的样本 × 变量矩阵、原始设置和运行记录。";
 return ledger+originals+"首项交付为"+firstDelivery;
}

function compileCandidateMaterialPlan(value:unknown,facts:CatalogueFacts|undefined,purpose:DeliveryPurpose,{contextualItems=false}:CandidatePlanOptions):ResearchContinuityAnswer{
 if(!researchDecisionObject(value)||value.kind!=="candidate_material_plan"||
    !hasOnly(value,["kind","items","firstAction","analysis","holdout"]))invalid();
 const items=readItems(value.items,facts,contextualItems);
 const first=readFirstAction(value.firstAction,items);
 const analysis=readAnalysis(value.analysis,first);
 const plan=workPlan(first,analysis,purpose);
 if(contextualItems)plan.deliverable=contextualDeliverable(items.size,analysis,plan.deliverable);
 const holdout=Object.hasOwn(value,"holdout")?readHoldout(value.holdout,items):undefined;
 const parts=[
  ...(purpose==="readiness-preparation"?["**当前可做**　可以核对候选入口或登记缺件。实证开工条件仍待逐项核实。"]:[]),
  items.size?"所列材料目前均为目录候选。原件可用性、实际覆盖和任务适用性仍待逐项核对。":"本轮目录尚未定位到可选材料。可以先索取下面列出的原件。",
  ...(holdout?[formatHoldout(holdout,contextualItems)]:[]),
  workPlanHeading.purpose+plan.purpose,
  workPlanHeading.work+plan.work,
  ...(items.size?[workPlanHeading.evidence+[...items.values()].map(item=>formatCandidate(item,contextualItems)).join("\n")]:[]),
  workPlanHeading.gaps+plan.gaps.map(gap=>"- "+gap).join("\n"),
  workPlanHeading.deliverable+plan.deliverable,
  workPlanHeading.readyWhen+plan.readyWhen,
 ];
 const selected=[...items.values()].map(({entry,role})=>({
  use:roles[role],level:"locator" as const,origin:{kind:"catalogue" as const,materialId:entry.entryId,
   sourceSystem:entry.sourceSystem,...entry.sourceReceipt,
   ...(entry.versionStatus==="recorded"&&entry.catalogueVersion?{version:entry.catalogueVersion}:{})},
 }));
 return {...executorAnswer(parts.join("\n\n")),researchWorkPlan:plan,...(selected.length?{researchEvidence:selected}:{})};
}

/** Translate a catalogue-only plan into a normal answer plus a recoverable handoff. */
export function readCandidateMaterialPlan(value:unknown,facts:CatalogueFacts|undefined,options:CandidatePlanOptions={}):ResearchContinuityAnswer{
 return compileCandidateMaterialPlan(value,facts,"material-selection",options);
}

/** This route is only for evidence preparation. Analysis authorization
 * requires a domain receipt for every prerequisite outside this compiler. */
export function readReadinessPreparationPlan(value:unknown,facts:CatalogueFacts|undefined,options:CandidatePlanOptions={}):ResearchContinuityAnswer{
 return compileCandidateMaterialPlan(value,facts,"readiness-preparation",options);
}

const candidatePlanExample='{"kind":"candidate_material_plan","items":[{"ref":1,"role":"derived-alternative","checks":["coverage"]}],"firstAction":{"kind":"verify-candidate","ref":1,"check":"coverage"},"analysis":{"kind":"replay","prerequisites":[]}}';

export const candidateMaterialPlanInstructions=`
这一交接只引用本阶段 catalogueFacts.entries 中的候选。提交单个 answer 内层对象，例如
${candidatePlanExample}
items 可为空，最多 ${itemLimit} 条不同的目录 ref 整数；按用户当前优先级排列。role 只取 ${Object.keys(roles).join("、")}。checks 每项从 ${Object.keys(checks).join("、")} 中选一至四个，按核对优先级排列。估算与派生材料用于替代对照时选 derived-alternative，使用前查上游、估算方法和适用范围。
firstAction 只选一个。先查具体候选用 {kind:"verify-candidate",ref,check}，ref 与 check 取所选条目。先取得实际原件用 {kind:"request-original",artifact}，artifact 从 ${Object.keys(artifacts).join("、")} 选一个。未定位候选时用空 items，再选具体原件。
analysis.kind 取 replay 或 comparison。prerequisites 可空，也可从上述 artifact 中选择仍需核对的前提。应用对复算固定要求原矩阵及原设置，对实证比较固定要求对照原记录及对齐说明。
适合留出检验时可附 {unit,criterion,checks} 作为 holdout。unit 取 ${Object.keys(holdoutUnits).join("、")}，criterion 取 ${Object.keys(holdoutCriteria).join("、")}，checks 可空或从 ${Object.keys(holdoutChecks).join("、")} 中选择。可使用同一测量来源的留出样本。仅当还有辅助的跨来源核对时，才增加 ref，取已选 independent-comparison 条目。
所有键按此表单填写。标题、版本、链接和覆盖字段只由运行时从目录填入。所有候选均保留待核状态，先取件与实际分析前提分别交付。
`;

export const readinessPreparationInstructions=candidateMaterialPlanInstructions+`
本阶段请给当前可做的取件或缺件登记，并选择实际分析的前提。要比较或配对实测记录用 comparison，要复算原分析用 replay。用 prerequisites 补充缺的必要原件，firstAction 聚焦影响开工的第一项。可用材料只从真实目录引用中选择。“查无原件”或“没有字段定义”只记录为缺件。分析继续条件由运行时生成。
`;

export const contextualCandidateMaterialInstructions=`
每条可绑定目录字段的已选条目增加 assessment。格式为 {"anchor":{"field":"title","quote":"本条题名中的连续原字"},"use":"针对当前研究目标的一项拟用用途","scope":"逐项核对对象、地区、时段和分析粒度","excludeWhen":"一项能排除该用途的可观察结果"}。field 取 ${Object.keys(catalogueAnchorFields).join("、")}，quote 逐字摘自本条该字段。有 variants 时可以在 anchor 加 variant，取该条目录记录的顺序，从 1 开始。若该条所有记录均缺少这些字段，省略 assessment。
use、scope 和 excludeWhen 都写简短单行。只说明拟用判断、怎样验证及何时失败。逐条按本任务需要说明地理、时段、样本和粒度匹配，避免各条复制同一提醒。代理和派生候选须说清它能比较哪个量、核对哪些尺度或上游，以及偏离哪一条件就应剔除。目录摘录本身只证实所列文字，未载事实标为待核。
`;

export function candidateMaterialPrompt(readiness:boolean,{contextualItems=false}:CandidatePlanOptions){
 const instructions=readiness?readinessPreparationInstructions:candidateMaterialPlanInstructions;
 if(!contextualItems)return instructions;
 const example=candidatePlanExample.replace('"checks":["coverage"]','"checks":["coverage"],"assessment":{"anchor":{"field":"title","quote":"港区货运网格推算"},"use":"对照货运分布的空间形态","scope":"核对两个货运时段及网格和行政区的映射","excludeWhen":"原样本和网格的空间匹配无法核对"}');
 return instructions.replace(candidatePlanExample,example)+contextualCandidateMaterialInstructions;
}
