import {identifyLinearTarget} from "./observable-target-check";
import {assertModelContextSafe,modelSafeText} from "./model-context-safety";
import {verifyCalculationRequests,type CalculationOperation} from "./verified-calculation";
import type {ResearchContextVersion} from "./research-summary";
import {readFactorTransform,runFactorTransform,type FactorTransform} from "./research-factor-check";

export type HistoricalResearchDelivery=ResearchContextVersion&{paragraphs:string[]};
export type ResearchCheck=
 | {kind:"read_research_history";version:string;paragraphs:number[]}
 | {kind:"calculate_example";operation:CalculationOperation;arguments:string}
 | {kind:"check_linear_target";coefficients:number[][];observed:number[];target:number[]}
 | FactorTransform;
const calculationOperations:CalculationOperation[]=["arithmetic","normalizeCompare","classify","rankReversalExample"];

export function parseResearchCheck(value:Record<string,unknown>,allowFactorTransform=false,allowFactorDelivery=false,allowLinearTarget=false):ResearchCheck|undefined{
 if(value.kind==="check_linear_target"){
  if(!allowLinearTarget||Object.keys(value).length!==4)return;
  const {coefficients,observed,target}=value;
  try{identifyLinearTarget(coefficients,observed,target);}catch{return;}
  return {kind:value.kind,coefficients,observed,target} as Extract<ResearchCheck,{kind:"check_linear_target"}>;
 }
 if(value.kind==="check_factor_transform")return allowFactorTransform?readFactorTransform(value,allowFactorDelivery):undefined;
 if(value.kind==="read_research_history"){
  const {version,paragraphs}=value;
  if(Object.keys(value).length!==3||typeof version!=="string"||!(/^[0-9a-f]{64}$/u).test(version)||
     !Array.isArray(paragraphs)||paragraphs.length<1||paragraphs.length>2||new Set(paragraphs).size!==paragraphs.length||
     !paragraphs.every(index=>Number.isSafeInteger(index)&&index>=1&&index<=48))return;
  return {kind:value.kind,version,paragraphs};
 }
 if(value.kind==="calculate_example"&&Object.keys(value).length===3&&
    calculationOperations.includes(value.operation as CalculationOperation)&&typeof value.arguments==="string"&&
    Buffer.byteLength(value.arguments)<=4000&&modelSafeText(value.arguments)===value.arguments)
  return {kind:value.kind,operation:value.operation as CalculationOperation,arguments:value.arguments};
}

export function isResearchCheck(input:{kind:string}):input is ResearchCheck{
 return input.kind==="read_research_history"||input.kind==="calculate_example"||input.kind==="check_factor_transform"||input.kind==="check_linear_target";
}

export function researchArchiveIndex(archive:HistoricalResearchDelivery[]|undefined){
 return archive?.map(({paragraphs,...source})=>({...source,paragraphs:paragraphs.map((paragraph,index)=>({
  number:index+1,preview:Array.from(paragraph).slice(0,36).join(""),
 }))}));
}

export function runResearchCheck(check:ResearchCheck,archive:HistoricalResearchDelivery[]|undefined){
 if(check.kind==="check_factor_transform")return runFactorTransform(check);
 if(check.kind==="check_linear_target")return {kind:check.kind,scope:"declared-exact-equations",
  coefficients:check.coefficients,observed:check.observed,target:check.target,
  result:identifyLinearTarget(check.coefficients,check.observed,check.target)};
 if(check.kind==="calculate_example"){
  assertModelContextSafe(check.arguments);
  const [report]=verifyCalculationRequests([{operation:check.operation,arguments:check.arguments,scope:"example",sourceRefs:[]}],0);
  return {kind:check.kind,...report};
 }
 const delivery=archive?.find(row=>row.version===check.version);
 if(!delivery||check.paragraphs.some(number=>!delivery.paragraphs[number-1]))
  return {kind:check.kind,status:"rejected",reason:"unavailable-reference"};
 const {paragraphs,...source}=delivery;
 return {kind:check.kind,status:"completed",source,paragraphs:check.paragraphs.map(number=>({number,text:paragraphs[number-1]}))};
}

export const researchCheckInstructions=`
需要查看已经交付的历史答复时，在 authorized.researchArchiveIndex 中按来源版本与段落编号选择，发 {"kind":"read_research_history","version":"索引给出的版本","paragraphs":[1]}。历史文字用于恢复上下文，不能单独证明当前判断。每次最多读取两个获准段落。
需要检查一个计算或构造反例时，可发 {"kind":"calculate_example","operation":"arithmetic","arguments":"{\\"expression\\":\\"(2+4+9)/3\\"}"}。arguments 是 JSON 字符串；另支持 normalizeCompare、classify、rankReversalExample。结果仅能用于说明示例，不能当作文件数据。
下一阶段 researchCheck 提供核对结果。读取失败时说明缺口，选择可执行的一步。`;

export const linearTargetCheckInstructions=`
当用户问“这些观测能否求出目标量”且已有可表达为精确线性等式的数值时，可核对一次。
{"kind":"check_linear_target","coefficients":[[1,1],[1,2]],"observed":[3,5],"target":[1,0]}
选择目标对应的向量，未知量顺序应与等式系数一致。至多 6 个未知量、10 条等式。每个数不超过 6 位小数。给出明确标记的构造示例时也可核算，显式区分它和实际输入。没有这类等式时解释观测粒度、混合条件与待验证假设。工具按提交的等式返回唯一可识别值、两组给出不同目标值的数学解或方程不相容；它不验证物理模型、原始数据、精度或额外约束。说明以不同观测粒度或额外假设改变结论的具体条件。
`;
