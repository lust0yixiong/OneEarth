import {isDeepStrictEqual} from "node:util";
import {invalidResearchEvidence,researchDecisionObject,researchDecisionText} from "./research-handoff-evidence";
import {isMechanismCaseSet,renderAdditionalMethod,type AdditionalAuditMethod} from "./research-applicability-audit";

const frameMarker="ONEEARTH_METHOD_AUDIT";
const fields=["TARGET","RELATION","CONDITION","OBJECT","MEASURE","FIXED","CASE_1","CASE_2","LIMITS","WORK","DELIVERABLE","READY_WHEN"] as const;
const limitedMarker="ONEEARTH_LIMITED_AUDIT";
const limitedFields=["TARGET","STATE","SCOPE","LIMITS","WORK","DELIVERABLE","READY_WHEN"] as const;
const relations=["necessary","sufficient","comparison"] as const;
const outcomes=["met","not_met","unknown"] as const;
type MethodCase={condition:"present"|"absent";outcome:typeof outcomes[number];description:string};
type ActionPlan={work:string;deliverable:string;readyWhen:string};
export type MethodIntervention={
 kind:"intervention";relation:typeof relations[number];condition:string;object:string;measure:string;fixed:string;
 cases:[MethodCase,MethodCase];plan:ActionPlan;
};
export type LimitedMethodDelivery={kind:"limited_delivery";state:"ready"|"limited";scope:string;plan:ActionPlan};

function methodText(value:unknown):value is string{
 return researchDecisionText(value,1000)&&!/[\u0000-\u001f\u007f\u2028\u2029]/u.test(value);
}

function methodCase(value:unknown):value is MethodCase{
 return researchDecisionObject(value)&&Object.keys(value).length===3&&
  (value.condition==="present"||value.condition==="absent")&&outcomes.some(outcome=>outcome===value.outcome)&&methodText(value.description);
}
function validPlan(value:unknown):value is ActionPlan{
 return researchDecisionObject(value)&&Object.keys(value).length===3&&methodText(value.work)&&methodText(value.deliverable)&&methodText(value.readyWhen);
}
export function isLimitedMethodDelivery(value:unknown):value is LimitedMethodDelivery{
 return researchDecisionObject(value)&&value.kind==="limited_delivery"&&Object.keys(value).length===4&&
  (value.state==="ready"||value.state==="limited")&&methodText(value.scope)&&validPlan(value.plan);
}

export function isMethodIntervention(value:unknown):value is MethodIntervention{
 if(!researchDecisionObject(value)||value.kind!=="intervention"||Object.keys(value).length!==8||
  !relations.some(relation=>relation===value.relation)||!methodText(value.condition)||!methodText(value.object)||
  !methodText(value.measure)||!methodText(value.fixed)||!Array.isArray(value.cases)||value.cases.length!==2||
  !value.cases.every(methodCase)||value.cases[0].condition===value.cases[1].condition||
  value.cases[0].description===value.cases[1].description)return false;
 return validPlan(value.plan);
}

function parseCase(text:string){
 const row=/^(present|absent)[ 	]+(met|not_met|unknown)[ 	]*[|｜][ 	]*(.+)$/u.exec(text);
 if(row)return {condition:row[1],outcome:row[2],description:row[3].trim()};
}

export function readMethodAuditFrame(raw:string){
 if(Buffer.byteLength(raw)>13_000)return;
 const [marker,...lines]=raw.split(/\r?\n/u).map(line=>line.trim()).filter(Boolean);
 const limited=marker===limitedMarker;
 const expected=limited?limitedFields:fields;
 if(!limited&&marker!==frameMarker||lines.length!==expected.length)return;
 const content=Object.fromEntries(expected.map((field,index)=>[field,new RegExp(`^${field}[:：][ \\t]*(.+)$`,"u").exec(lines[index])?.[1].trim()??""]));
 const plan={work:content.WORK,deliverable:content.DELIVERABLE,readyWhen:content.READY_WHEN};
 const method=limited?{kind:"limited_delivery",state:content.STATE,scope:content.SCOPE,plan}:
  {kind:"intervention",relation:content.RELATION,condition:content.CONDITION,object:content.OBJECT,measure:content.MEASURE,fixed:content.FIXED,
   cases:[parseCase(content.CASE_1),parseCase(content.CASE_2)],plan};
 if(!methodText(content.TARGET)||!methodText(content.LIMITS)||!isMethodIntervention(method)&&!isLimitedMethodDelivery(method))return;
 return {kind:"record_research_audit" as const,brief:{target:content.TARGET,method,
  evidence:{claims:"实测依据仅从当前已核回执装配。",limits:content.LIMITS},action:method.plan.work}};
}

function interpret(method:MethodIntervention){
 const [first,second]=method.cases;
 if(method.relation==="necessary"){
  if(method.cases.some(row=>row.condition==="absent"&&row.outcome==="met"))
   return "在上述例设范围内，条件不具备时目标仍可达到。该条件不能作为排除其他合格情形的必要门槛。";
  return "上述例设未建立必要性。逐条核定目标量及适用条件后，才可判定哪些情形具备继续条件。";
 }
 if(method.relation==="sufficient"){
  if(method.cases.some(row=>row.condition==="present"&&row.outcome==="not_met"))
   return "在上述例设范围内，具备条件仍可能达不到目标。该条件单独不足以放行。";
  return "上述例设未建立充分性。仍须核验目标量及其他会改变结果的适用条件。";
 }
 if(first.outcome==="unknown"||second.outcome==="unknown")return "目前没有可核结果判定该条件对目标量的独立影响。";
 if(first.outcome===second.outcome)return "这组对照没有区分目标是否达标。对照结果一致无法单独确定作用来源。";
 return "两个例设的结果不同。须先核对是否仅改变了待核条件，再以原对象、度量和适用尺度实测；目前不能据此归因。";
}

export function renderAuditedMethod(method:MethodIntervention|LimitedMethodDelivery|AdditionalAuditMethod,target:string,limits:string,hasWitness:boolean){
 const evidence=hasWitness?"实际核验仅限随附原回执所显示的对象、版本、日期、字段和单位。":"本轮无可验证的实测。下列首步用于取得或核对所需条件。";
 if(method.kind==="factor_attribution"||method.kind==="mechanism_applicability")return renderAdditionalMethod(method,target,limits,evidence);
 if(method.kind==="limited_delivery"){
  // An exact witness proves what a receipt says. Its relevance to the full
  // research task requires the scope and continuation checks below.
  const status=method.state==="ready"&&hasWitness?"可以整理下文实际列出的已核记录。其余任务仍须按适用范围和继续条件核对。":"现有依据支持按下列范围准备或补核。";
  return [target,status,"**已核或待核范围**　"+method.scope,"**适用边界**　"+limits,evidence].join("\n\n");
 }
 const cases=method.cases.map(row=>"- "+(row.condition==="present"?"具备":"不具备")+"所核条件，目标"+
  (row.outcome==="met"?"达到":row.outcome==="not_met"?"未达到":"结果待核")+"。"+row.description);
 return [target,"**待核条件**　"+method.condition,"**处理对象**　"+method.object,"**目标量与判据**　"+method.measure,
  "**固定条件**　"+method.fixed,"**检验推理的示例**　以下为逻辑或说明性对照。实测依据另列。\n"+cases.join("\n"),
  "**判读**　"+interpret(method),"**适用边界**　"+limits,evidence].join("\n\n");
}

/** The final can select verified records. It cannot supply new method or plan text. */
export function readAuditedMethodSources(value:unknown,ref:"M1"|"L1",matchesProduct?:(ref:string,product:unknown)=>boolean,requireBoundWitness=false,allowDocuments=false){
 if(!researchDecisionObject(value)||Object.keys(value).length!==3||value.kind!=="audited_method"||value.ref!==ref||
  !Array.isArray(value.sources)||value.sources.length>6)invalidResearchEvidence("method-selection");
 return value.sources.map(row=>{
  if(allowDocuments&&researchDecisionObject(row)&&Object.hasOwn(row,"sentenceId")){
   if(Object.keys(row).length!==2||typeof row.ref!=="string"||typeof row.sentenceId!=="string")invalidResearchEvidence("source-witness");
   return {ref:row.ref,sentenceId:row.sentenceId,use:"核对原件原句。"};
  }
  if(!researchDecisionObject(row)||Object.keys(row).some(key=>key!=="ref"&&key!=="witness"&&!(matchesProduct&&key==="product")&&!(allowDocuments&&key==="document"))||
    typeof row.ref!=="string")invalidResearchEvidence("method-selection");
  const product=Object.hasOwn(row,"product"),document=Object.hasOwn(row,"document"),hasWitness=Object.hasOwn(row,"witness");
  if(product&&(!hasWitness||!matchesProduct?.(row.ref,row.product)))invalidResearchEvidence();
  if(document&&(!hasWitness||product)||requireBoundWitness&&hasWitness&&!product&&!document)invalidResearchEvidence(allowDocuments?"document-binding":"source-witness");
  return {ref:row.ref,use:product?"仅核本产品、本版本的原文或字段；不得合并为其他产品版本的判断。":
   hasWitness?"核对原记录中实际可核的字段或节选。":"定位原件并核对争议条件。",
   ...(hasWitness?{witness:row.witness}:{}),...(document?{document:row.document}:{})};
 });
}

export function readMechanismReview(value:unknown,method:Extract<AdditionalAuditMethod,{kind:"mechanism_applicability"}>,revised:boolean){
 if(!researchDecisionObject(value))invalidResearchEvidence();
 const {mechanismCases,...sourceSelection}=value;
 if(!revised&&!Object.hasOwn(value,"mechanismCases"))return {sourceSelection,method};
 if(!revised||!method.hypotheses||!isMechanismCaseSet(mechanismCases)||isDeepStrictEqual(mechanismCases,method.cases))invalidResearchEvidence();
 // Only the conditional hypotheses may be revised. The target, source
 // authority and workflow prerequisites remain bound to their original records.
 return {sourceSelection,method:{...method,cases:mechanismCases}};
}

export const methodAuditInstructions=`
直接核当前用户最可能据以归因、排除资料或放行实测的一个具体判据。泛泛的统计规则或提醒不能代替这个判据。区分处理实际改变的对象和问题真正需要的目标量。固定其余相关条件后单独改变待核条件；如果有人主张它是必要或充分条件，先寻找适用范围内仍能达标的缺条件例，或具备条件仍不达标的例。保留实际合格子集、对照范围与日期，不能把子集经验扩展到未测项。没有根据时结果写 unknown，不补数。
直接逐行填写普通文本。第一行照写标记，各字段保持顺序，单行最多 1000 UTF-8 字节，无代码围栏：
${frameMarker}
TARGET: 用户本轮的完整目标和各个子任务范围。
RELATION: comparison
CONDITION: 本次真正检查的单个待核条件或干预。
OBJECT: 这个干预实际更改的对象。
MEASURE: 用户关心的量及达到目标的可观察条件。
FIXED: 两个例子或比较共同固定的其余条件。
CASE_1: present unknown | 假设具备条件时的具体范围与结果是否可核。
CASE_2: absent unknown | 假设不具备条件时的具体范围与结果是否可核。
LIMITS: 当前可判定的范围，仍缺的事实和待独立核查的子任务，以及合格子集与范围外对象的区别。
WORK: 今天可执行的首步，说明找谁或在哪取得什么及要核的字段。
DELIVERABLE: 应实际取得的文件、记录或清单。
READY_WHEN: 可以继续的明确字段、单位、时间、适用范围或容差条件。
RELATION 只取 necessary、sufficient 或 comparison。两个案例的条件状态分别用 present 和 absent，各自结果用 met、not_met 或 unknown。案例是检验逻辑的示例；实测只从已核回执装配。仅在本轮没有方法或适用性判据时，可写下述简报，照样给实际行动：
${limitedMarker}
TARGET: 完整目标及各子任务。
STATE: limited
SCOPE: 可核的对象、范围，或可立即处理的合格子集。
LIMITS: 原件或字段缺口，仍待独立核查的子任务。
WORK: 明确可执行的取件、核算或整理操作。
DELIVERABLE: 实际应取得的文件或清单。
READY_WHEN: 能核对的进下一步条件。
STATE 取 ready 或 limited；只有原回执已经支持指定范围的当前任务才用 ready。
`;
