import {researchDecisionObject,researchDecisionText} from "./research-handoff-evidence";

const marker="ONEEARTH_INDEPENDENT_MECHANISM";
const textFields={
 OBSERVABLE:"observable",TARGET:"target",GRANULARITY:"granularity",CONDITION:"condition",FIXED:"fixed",
 LIMITS:"limits",FALSIFIER:"falsifier",WORK:"work",DELIVERABLE:"deliverable",
} as const;
const fields=["OBSERVABLE","TARGET","GRANULARITY","CONDITION","RELATION","FIXED","CASE_1","CASE_2","LIMITS","FALSIFIER","WORK","DELIVERABLE"] as const;
const relations={necessary:"必要性",sufficient:"充分性",comparison:"条件差异"} as const;
const conclusions={
 target:"按例设可区分所问目标",
 observable:"按例设能确定观测所代表的量，目标仍可有多种取值",
 unknown:"在例设下尚缺可区分目标的条件",
} as const;
type CaseCondition="present"|"absent";
type MechanismCase={condition:CaseCondition;outcome:keyof typeof conclusions;scenario:string};
export type IndependentMechanismCheck=Record<typeof textFields[keyof typeof textFields],string>&{
 relation:keyof typeof relations;
 cases:[MechanismCase,MechanismCase];
};

function text(value:unknown):value is string{
 return researchDecisionText(value,1000)&&value===value.trim()&&!/[\u0000-\u001f\u007f\u2028\u2029]|https?:\/\/|\[\[|〔\s*\d+\s*〕/iu.test(value);
}

function checkedCase(value:unknown):value is MechanismCase{
 return researchDecisionObject(value)&&Object.keys(value).length===3&&["condition","outcome","scenario"].every(key=>Object.hasOwn(value,key))&&
  (value.condition==="present"||value.condition==="absent")&&typeof value.outcome==="string"&&
  Object.hasOwn(conclusions,value.outcome)&&text(value.scenario);
}

export function isIndependentMechanismCheck(value:unknown):value is IndependentMechanismCheck{
 return researchDecisionObject(value)&&Object.keys(value).length===Object.keys(textFields).length+2&&
  Object.values(textFields).every(key=>Object.hasOwn(value,key)&&text(value[key]))&&Object.hasOwn(value,"relation")&&Object.hasOwn(value,"cases")&&
  typeof value.relation==="string"&&Object.hasOwn(relations,value.relation)&&Array.isArray(value.cases)&&
  value.cases.length===2&&value.cases.every(checkedCase)&&value.cases[0].condition!==value.cases[1].condition&&
  value.cases[0].scenario!==value.cases[1].scenario;
}

function parseCase(value:string){
 const match=/^(present|absent)[ \t]+(target|observable|unknown)[ \t]*[|｜][ \t]*(.+)$/u.exec(value);
 if(match)return {condition:match[1],outcome:match[2],scenario:match[3]};
}

export function readIndependentMechanismCheck(raw:string):IndependentMechanismCheck|undefined{
 if(Buffer.byteLength(raw)>12_000)return;
 const [heading,...lines]=raw.trim().split(/\r?\n/u);
 if(heading!==marker||lines.length!==fields.length)return;
 const values=Object.fromEntries(fields.map((key,index)=>{
  const line=new RegExp(`^${key}[:：][ \\t]*(.+)$`,"u").exec(lines[index]);
  return [key,line?.[1].trim()??""];
 }));
 const check={
  ...Object.fromEntries(Object.entries(textFields).map(([field,key])=>[key,values[field]])),
  relation:values.RELATION,cases:[parseCase(values.CASE_1),parseCase(values.CASE_2)],
 };
 if(isIndependentMechanismCheck(check))return check;
}

const literal=(value:string)=>value.replace(/[&<>`*_~|\\$!#{}\[\]()（）［］【】〔〕]/gu,
 char=>`&#${char.charCodeAt(0)};`);

function interpret(check:IndependentMechanismCheck){
 const [first,second]=check.cases;
 const [present,absent]=first.condition==="present"?[first,second]:[second,first];
 if(check.relation==="necessary")
  return absent.outcome==="target"?
   "若缺少该条件的例设成立，它就构成必要性的反例。结论限于所列的观测模型和目标粒度。":
   "这组例设尚未建立该条件的必要性。仍需查证缺少该条件时可用的观测或约束。";
 if(check.relation==="sufficient")
  return present.outcome==="observable"?
   "若具备该条件仍有多个可能目标值的例设成立，它就构成充分性的反例。":
   "这组例设尚未建立该条件的充分性。仍需验证在何种范围内可以唯一判定目标。";
 if(present.outcome==="unknown"||absent.outcome==="unknown")return "两组条件的区别有待所列核查。";
 return present.outcome===absent.outcome?
  "这组例设未区分目标的可识别性。":
  "两组例设给出的识别范围不同。核查时需确认其它条件确实固定，再判断该差异能否归于待检条件。";
}

/** The cases describe constructed scenarios. Recorded evidence is rendered
 * separately by the existing source contract. */
export function renderIndependentMechanismCheck(check:IndependentMechanismCheck):string{
 const cases=check.cases.map(row=>"- "+(row.condition==="present"?"具备":"缺少")+"待检条件时，"+
  conclusions[row.outcome]+"。"+literal(row.scenario));
 return [
  "**直接观测量**　"+literal(check.observable),
  "**待推断目标与粒度**　"+literal(check.target)+"。"+literal(check.granularity),
  "**待检条件**　"+literal(check.condition)+"。核查"+relations[check.relation]+"。",
  "**固定的例设前提**　"+literal(check.fixed),
  "**两组构造情形**　下列推演仅适用于所列假设。\n"+cases.join("\n"),
  "**判读**　"+interpret(check),
  "**适用边界**　"+literal(check.limits)+"。实际方法实现、适用范围与精度须由同一对象的原件和实证记录核验。",
  "**可证伪检查**　"+literal(check.falsifier),
 ].join("\n\n");
}

export const independentMechanismInstructions=`
从当前用户目标和获准来源独立形成一项可证伪检验。先分开直接观测量与要推断的目标量，说明目标的对象与粒度。选择最可能改变可用性判断的一条条件。在其余相关假设固定时比较有无该条件。检查是否有其它观测组合可识别目标，或是否存在相同观测对应不同目标的两种状态。不得把可识别的粗粒度量推广到未识别的细粒度量。
提交以下逐行表单。行不得重复，各字段单行最多 1000 UTF-8 字节。
${marker}
OBSERVABLE: 观测实际代表的对象、量或组合。
TARGET: 用户真正需要推断的量。
GRANULARITY: 目标与观测各自的对象、空间、时间或汇总粒度。
CONDITION: 一个会改变判断的候选条件。
RELATION: comparison
FIXED: 两组构造情形共同采用的观测关系、已知量和固定条件。
CASE_1: present unknown | 在上述例设下给出这一组输入与可识别范围。若只识别观测量，给出同一观测对应不同目标的情形。
CASE_2: absent unknown | 去掉待检条件并保持其余前提，说明如何识别目标、为何不唯一，或还缺什么。
LIMITS: 说明适用对象与范围，列出仍缺的产品、数据或验证依据。
FALSIFIER: 给出一项具体可实施且能证伪推断的观测、原件字段或比较结果。
WORK: 今天先做一项受现有授权和原件边界约束的取件或核对。
DELIVERABLE: 首步完成后应取得的原件、字段记录或核对表。
RELATION 只取 necessary、sufficient 或 comparison。两个 CASE 的条件各用 present 和 absent。结果只取 target（按所列假设可识别目标）、observable（同一观测可对应不同的目标值）或 unknown（缺少关键假设或证据）。所有例子是逻辑或说明性构造。真实产品能力、适用阈值、观测结果和误差精度使用另列的实际原件或实证回执核验。
`;
