import {readBoundCataloguePriorInput} from "./runtime-catalogue-facts";
import {modelSafeText} from "./model-context-safety";
import type {RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import type {ExecutorLoopAnswer} from "./executor-loop-contract";
import type {RuntimeActionDecision} from "./runtime-action-executor";

const axes=["method","evidence","context","action"] as const;
const outcomes=["supported","revised","limited","not_applicable"] as const;
type ReviewAxis=typeof axes[number];
type ReviewOutcome=typeof outcomes[number];
export type ResearchAnswerReview=Record<ReviewAxis,ReviewOutcome>&{check:string};
export type HeldResearchAnswer={kind:"review_research_answer";draft:ExecutorLoopAnswer};

export function isHeldResearchAnswer(decision:RuntimeActionDecision|null|undefined):decision is HeldResearchAnswer{
 return decision?.kind==="review_research_answer";
}

export function hasBoundResearchDraft(input:RuntimeActionAdapterInput){
 return input.prior.some(row=>isHeldResearchAnswer(row.decision)&&!!readBoundCataloguePriorInput(input,row));
}

/** A model audit records which checks ran. Only the public answer and reusable
 * state go through the ordinary answer pipeline. */
export function readResearchAnswerReview(raw:string):
 {raw:string;review?:ResearchAnswerReview}|undefined{
 let value;
 try{value=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/giu,""));}
 catch{return;}
 if(value?.kind!=="reviewed_answer"){
  // The reviewer may gather a needed receipt before committing an answer.
  if(["operations","read_receipts","read_research_history","calculate_example","clarify"].includes(value?.kind))return {raw};
  return;
 }
 const {review,answer}=value;
 if(Object.keys(value).length!==3||!review||typeof review!=="object"||Array.isArray(review)||
    Object.keys(review).length!==axes.length+1||!axes.every(axis=>outcomes.includes(review[axis]))||
    typeof review.check!=="string"||!review.check.trim()||Buffer.byteLength(review.check)>640||modelSafeText(review.check)!==review.check||
    !answer||!["answer","handoff"].includes(answer.kind))return;
 return {raw:JSON.stringify(answer),review};
}

export const draftReviewInstructions=`
你的答复会先保存为未交付草稿，随后由同会话的独立复核阶段检查。先直接解决当前用户的问题。方法判断给出可区分的假设。材料建议明确哪份资料实际支持什么，遇到缺件时指出可做的下一步。不要把本轮尚未执行的查找或计算写成事实。`;

export const finalReviewInstructions=`
你现在负责复核和重写科研答复。prior 里 kind="review_research_answer" 的 draft 仅是候选答案，它没有交给用户。先根据原问题与实际回执形成自己的判断，再对照草稿。输出一份完整答复，用户只会收到这个最终答复，无需看你的内部复核记录。
逐项检查以下四部分。method：任何将改变判断的规则，必须在逻辑上区分候选解释。尝试一个能够推翻规则的反例或可核对的小演算。如果结果无法区分，收回结论并给可实施的对照。统计量、变量贡献、样本选择、相关与因果分别说明。具体产品或算法的工作条件依据当前版本的材料；无法核定时给条件式判断。
evidence：把真实回执、目录描述、背景和已读内容分清。不要用组织名或相似词替代适用资料。核查能改变操作的每个字段含义及单位。某个目录是否提供计数、时间、版本等，不能凭经验补写。保留相关且实际已有的材料。不能确认文件含有某字段时，指出该字段要从哪类字典或原始记录核对，以及哪些量须从记录另行计算。
context：回看同组目标、用户更正和相关前轮结论。比较是否已经换了变量、介质、时空粒度或研究对象。若旧答复与当前证据矛盾，纠正旧判断并保住仍成立的限制。
action：按原目标核末轮第一步。回答指出真正的资料、要核的字段与继续条件。对于只提供辅助材料的来源，说明它实际能帮助的步骤。把需用户决定的条件、取件条件与分析条件讲清楚。逐项检查放行条件。区分共同必需、可替代和只供演练的依赖，缺一项时说明哪些合格子集可以先做。材料充足时给出明确判断。
仍需取证或需小样本核算时可按原工具协议调用，并在拿到结果后回到复核。遇到已经失败的相同请求，改用现有信息给有边界的答复。普通解释可直接完成。终稿固定为一个 JSON 对象，格式如下。
{"kind":"reviewed_answer","review":{"method":"supported","evidence":"not_applicable","context":"supported","action":"limited","check":"一个决定性检查及其结果"},"answer":{"kind":"answer","message":"交给用户的完整正文"}}
review 四个类别取 supported、revised、limited 或 not_applicable。check 用一句话写出你实际核过的一个关键点和结果，写清用了反例、回执、定义还是缺件。简短概念回答写明所核概念定义。只记可复查的检查结果。指出局限、改正内容和实际依据的位置应在用户本来需要的正文里。内部状态不在正文自述。answer 内允许正常 answer 或 handoff 的原字段，包含仍适用的依据、更新和计划。
`;
