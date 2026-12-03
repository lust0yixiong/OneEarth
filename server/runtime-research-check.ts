import {assertModelContextSafe,modelSafeText} from "./model-context-safety";
import {verifyCalculationRequests,type CalculationOperation} from "./verified-calculation";
import type {ResearchContextVersion} from "./research-summary";
import {readFactorTransform,runFactorTransform,type FactorTransform} from "./research-factor-check";

export type HistoricalResearchDelivery=ResearchContextVersion&{paragraphs:string[]};
export type ResearchCheck=
 | {kind:"read_research_history";version:string;paragraphs:number[]}
 | {kind:"calculate_example";operation:CalculationOperation;arguments:string}
 | FactorTransform;
const calculationOperations:CalculationOperation[]=["arithmetic","normalizeCompare","classify","rankReversalExample"];

export function parseResearchCheck(value:Record<string,unknown>,allowFactorTransform=false,allowFactorDelivery=false):ResearchCheck|undefined{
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
 return input.kind==="read_research_history"||input.kind==="calculate_example"||input.kind==="check_factor_transform";
}

export function researchArchiveIndex(archive:HistoricalResearchDelivery[]|undefined){
 return archive?.map(({paragraphs,...source})=>({...source,paragraphs:paragraphs.map((paragraph,index)=>({
  number:index+1,preview:Array.from(paragraph).slice(0,36).join(""),
 }))}));
}

export function runResearchCheck(check:ResearchCheck,archive:HistoricalResearchDelivery[]|undefined){
 if(check.kind==="check_factor_transform")return runFactorTransform(check);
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
