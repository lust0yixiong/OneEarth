import {executorAnswer} from "./product-executor";
import {readResearchSummary} from "./research-summary";
import type {CatalogueFacts} from "./runtime-catalogue-facts";
import {RuntimeActionDecisionInvalid} from "./runtime-action-executor";

/** An optional, read-only decision. The same adapter revision owns the skill
 * instructions, the accepted schema and its translation into an ordinary answer. */
export const researchHandoffSkill=`
按研究任务选择处理方式。核原件时先明确本轮需证实的字段和适用范围，用原出处核该字段。比较方法时，先固定样本、度量和处理，再用一个可手算的小例子复核数值、分母及比较方向。区分总量与组间差异、相关与必要性。写明改动一项后结果变化和不变各自支持什么、还有哪些解释；若两项材料有共同上游，复核其独立性。只把经得起这个核查的判断写给用户。
用户要求收尾、交接或决定如何开工时，使用 handoff 决定：顶层字段为 kind="handoff"、message、firstAction，另可附 researchSummary。message 给当前研究判断、优先材料的用途和缺口，按问题取舍。firstAction 是对象，必须有 sources（本阶段实际首取的 0 至 6 个不同目录 ref 整数）、work（第一步具体操作）、deliverable（应拿到的文件、表或核验记录）、readyWhen（取得什么证据后才可进下一步）。已有原件后再写实证步骤。缺少可用入口时 sources 传空数组，在 work 中说明向哪个机构或角色索取什么原件。正文和 work 直接写人能执行的内容，应用会将所选来源渲染在第一步旁，并从本阶段回执填入目录统计。不要另写目录总数或用裸编号指代来源。平常的简短回答继续用 answer，动作和回查沿用原契约。`;

const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const textField=(value:unknown,maxBytes:number):value is string=>typeof value==="string"&&!!value.trim()&&Buffer.byteLength(value)<=maxBytes;
function invalid():never{throw new RuntimeActionDecisionInvalid("开工交接的步骤或证据引用无法核对。","invalid-shape","answer-fields");}

export function readResearchHandoff(value:Record<string,unknown>,facts:CatalogueFacts|undefined){
 const step=value.firstAction;
 if(Object.keys(value).some(key=>!["kind","message","researchSummary","firstAction"].includes(key))||
    !textField(value.message,48_000)||!object(step)||
    Object.keys(step).some(key=>!["sources","work","deliverable","readyWhen"].includes(key))||
    !textField(step.work,2400)||!textField(step.deliverable,1600)||!textField(step.readyWhen,2400))invalid();
 const refs=step.sources;
 if(!Array.isArray(refs)||refs.length>6||new Set(refs).size!==refs.length||
    !refs.every(ref=>Number.isSafeInteger(ref)&&facts?.entries.some(entry=>entry.ref===ref)))invalid();
 const components=[value.message.trim(),"**先做什么**　"+step.work.trim()];
 if(refs.length)components.push("先取材料\n"+refs.map(ref=>"- [[来源:"+ref+"]]").join("\n"));
 components.push("**应交付**　"+step.deliverable.trim(),"**继续条件**　"+step.readyWhen.trim());
 if(facts&&!components.some(part=>part.includes("[[目录统计]]")))components.push("本轮可核目录：[[目录统计]]。");
 let answer;
 try{answer=executorAnswer(components.join("\n\n"));}catch{invalid();}
 const summary=readResearchSummary(value.researchSummary);
 if(summary)answer.researchSummary=summary;
 return answer;
}
