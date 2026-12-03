import {factorComparisonTargets,factorPlan,renderFactorResult,type FactorComparisonTarget,type FactorCheckResult} from "./research-factor-check";
import {researchDecisionObject,researchDecisionText} from "./research-handoff-evidence";

const factorMarker="ONEEARTH_FACTOR_AUDIT";
const mechanismMarker="ONEEARTH_MECHANISM_AUDIT";
type ActionPlan=ReturnType<typeof factorPlan>;
type MechanismCase={object:string;usableWhen:string;mechanism:string;failsWhen:string};
type FactorDelivery={kind:"factor_attribution";measure:string;report:FactorCheckResult;plan:ActionPlan;comparisonTarget?:FactorComparisonTarget};
type MechanismDelivery={kind:"mechanism_applicability";measure:string;cases:MechanismCase[];plan:ActionPlan;hypotheses?:true};
export type AdditionalAuditMethod=FactorDelivery|MechanismDelivery;

function text(value:unknown):value is string{
 return researchDecisionText(value,1000)&&!/[\x00-\x1f\x7f\u2028\u2029]/u.test(value);
}
function compactCase(value:unknown):value is MechanismCase{
 return researchDecisionObject(value)&&Object.keys(value).length===4&&
  text(value.object)&&text(value.usableWhen)&&text(value.mechanism)&&text(value.failsWhen);
}
export function isMechanismCaseSet(value:unknown):value is MechanismCase[]{
 return Array.isArray(value)&&(value.length===2||value.length===3)&&value.every(compactCase)&&
  new Set(value.map(row=>row.object)).size===value.length;
}
function actionPlan(value:unknown):value is ActionPlan{
 return researchDecisionObject(value)&&Object.keys(value).length===3&&text(value.work)&&text(value.deliverable)&&text(value.readyWhen);
}
export function isAdditionalAuditMethod(value:unknown):value is AdditionalAuditMethod{
 if(!researchDecisionObject(value)||!text(value.measure)||!actionPlan(value.plan))return false;
 if(value.kind==="mechanism_applicability")
  return Object.keys(value).length===(value.hypotheses===true?5:4)&&isMechanismCaseSet(value.cases);
 if(value.kind!=="factor_attribution"||!researchDecisionObject(value.report))return false;
 if(Object.hasOwn(value,"comparisonTarget")?!factorComparisonTargets.some(target=>target===value.comparisonTarget)||Object.keys(value).length!==5:
  Object.keys(value).length!==4)return false;
 const {factor,transform,from,to,status,algorithm,comparison,baseline,alternative}=value.report;
 const partition=(row:unknown)=>row===null||researchDecisionObject(row)&&[row.left,row.right].every(ids=>
  Array.isArray(ids)&&ids.length>0&&ids.length<=9&&ids.every(id=>Number.isSafeInteger(id)&&id>=1&&id<=10));
 return text(factor)&&(transform==="scale"||transform==="weight")&&Number.isFinite(from)&&Number.isFinite(to)&&from!==to&&
  (status==="plan_only"&&Object.keys(value.report).length===6||
   status==="example"&&Object.keys(value.report).length===10&&["same","different","ambiguous"].includes(String(comparison))&&
   (algorithm==="two_clusters"&&partition(baseline)&&partition(alternative)||
    algorithm==="weighted_rank"&&[baseline,alternative].every(rank=>rank===null||Array.isArray(rank)&&rank.length>=2&&rank.length<=10&&
     rank.every(id=>Number.isSafeInteger(id)&&id>=1&&id<=rank.length)&&new Set(rank).size===rank.length)));
}

function buildAudit(target:string,limits:string,method:AdditionalAuditMethod){
 return {kind:"record_research_audit" as const,brief:{target,method,
  evidence:{claims:"实测依据仅从当前已核回执装配。",limits},action:method.plan.work}};
}

export function readAdditionalAuditFrame(raw:string,report?:FactorCheckResult,bounded=false){
 if(Buffer.byteLength(raw)>13_000)return;
 const [marker,...lines]=raw.split(/\r?\n/u).map(line=>line.trim()).filter(Boolean);
 const factor=marker===factorMarker;
 if(marker!==(report?factorMarker:mechanismMarker))return;
 const contrasts=lines.length===9?["CHOICE_1","CHOICE_2","CHOICE_3"]:["CHOICE_1","CHOICE_2"];
 const keys=factor?["TARGET","MEASURE",...(bounded?["COMPARE"]:[]),"LIMITS"]:["TARGET","MEASURE",...contrasts,"LIMITS","WORK","DELIVERABLE","READY_WHEN"];
 if(lines.length!==keys.length)return;
 const content=Object.fromEntries(keys.map((key,index)=>[key,new RegExp(`^${key}[:：][ \\t]*(.+)$`,"u").exec(lines[index])?.[1].trim()??""]));
 if(!text(content.TARGET)||!text(content.LIMITS)||!text(content.MEASURE))return;
 if(factor&&report){
  const comparisonTarget=factorComparisonTargets.find(target=>target===content.COMPARE);
  if(bounded&&!comparisonTarget)return;
  return buildAudit(content.TARGET,content.LIMITS,{kind:"factor_attribution",measure:content.MEASURE,report,
   ...(comparisonTarget?{comparisonTarget}:{}),plan:factorPlan(report,comparisonTarget)});
 }
 const cases=contrasts.map(key=>{
  const [object,usableWhen,mechanism,failsWhen,...extra]=content[key].split(/\s*\|\|\s*/u);
  return extra.length?undefined:{object,usableWhen,mechanism,failsWhen};
 });
 const method={kind:"mechanism_applicability",measure:content.MEASURE,cases,...(bounded?{hypotheses:true}:{}),
  plan:{work:content.WORK,deliverable:content.DELIVERABLE,readyWhen:content.READY_WHEN}};
 if(isAdditionalAuditMethod(method))return buildAudit(content.TARGET,content.LIMITS,method);
}

export function renderAdditionalMethod(method:AdditionalAuditMethod,target:string,limits:string,evidence:string){
 const scope="**适用边界**　"+limits;
 if(method.kind==="factor_attribution"){
  const treatment=method.report.transform==="scale"?"数值比例或单位换算系数":"距离或计分权重";
  return [target,"**单因素对照**　只改「"+method.report.factor+"」的"+treatment+"（"+method.report.from+" → "+method.report.to+"）。",
   "**比较目标**　"+method.measure,renderFactorResult(method.report),scope,evidence].join("\n\n");
 }
 const cases=method.cases.map(row=>"- "+row.object+"。适用前提："+row.usableWhen+"。可检验机制："+row.mechanism+"。失效或需另核："+row.failsWhen+"。");
 if(method.hypotheses)return ["**研究目标**　"+target,"**目标量**　"+method.measure,
  "**待核机制假设**　以下是给定前提下的条件推断。产品名、阈值和偏差方向若出现在这里，仍只是待核条件或假设。\n"+cases.join("\n"),
  "**产品与版本**　只以另列的同版本原文或字段确认具体算法、阈值或偏差符号。不得把多个产品或版本当作同一份证据。",
  scope,evidence].join("\n\n");
 return [target,"**目标量**　"+method.measure,"**条件性机制判断**\n"+cases.join("\n"),
  "机制可以支持上述限定判断。具体产品版本的适用性与实测精度分别凭原件、同条件数据或校验记录核对。",scope,evidence].join("\n\n");
}

export const mechanismAuditInstructions=`
若问题要求区分不同方法或产品类别在什么条件下能支持指定目标量，按可检验机制给出条件判断。遇到缺实测数据仍可说明受物理或算法机制支撑的部分适用范围；不同目标量分别判断。不要给无依据的统一阈值，也不要用统一“待核”回避已能确定的条件。首步须能区分物理或算法上的可识别性、具体版本适用性和实测精度。
逐行填写：
${mechanismMarker}
TARGET: 用户的完整目标和各子任务。
MEASURE: 所问的具体目标量。
CHOICE_1: 方法或产品类别 || 可用前提 || 可检验机制及其怎样支持目标量 || 失效或不适用情形
CHOICE_2: 另一个类别或条件组合 || 可用前提 || 可检验机制及其怎样支持目标量 || 失效或不适用情形
LIMITS: 哪些目标或范围仍不可外推，以及具体版本和实测精度尚缺什么。
WORK: 要检查的原件、版本、变量或条件。
DELIVERABLE: 核对后实际交付的表或记录。
READY_WHEN: 可执行的核验与继续条件。
如另一个机制组合会改变结论，可在 CHOICE_2 和 LIMITS 间加一行同格式的 CHOICE_3。每个类别对应具体对象，避免只换名称。
`;
export const boundedMechanismAuditInstructions=mechanismAuditInstructions+`
CHOICE 中写一般物理或算法的假设情形，限于该条件下可识别的目标量、可检验机制和失效条件。对具体产品或版本的实现机制、阈值、启停条件和偏差方向，留到有同一记录的原文或字段见证时单独交付。不能把这些事实写成一类产品共有的已核机制。首步写去哪里查哪个产品版本的算法、附表、适用条件或偏差定义。
`;
