import type {ExecutorLoopAnswer} from "./executor-loop-contract";
import type {CatalogueFactEntry,CatalogueFacts} from "./runtime-catalogue-facts";
import {readResearchSummary} from "./research-summary";
import {executorAnswer} from "./product-executor";
import {RuntimeActionDecisionInvalid,type ResearchContinuityAnswer} from "./runtime-action-executor";
import {projectHandoffReferences} from "./research-handoff-reference";

export const researchHandoffInstructions=`
catalogueFacts 是运行时从本轮可使用的原回执核出的目录事实。本次输入没有 catalogueFacts 时，直接说明没有可核的目录批次，勿用目录标记。批次数、出现条次、按来源系统和原条目 ID 去重的数量，是三个不同的量。条目多少不能说明有多少满足研究条件。用户问数量或交接前面找到的材料时，在正文写一次 [[目录统计]]，运行时将填入核定口径和数量。若只需要一个数，可写 [[目录批次数]]、[[目录条目数]] 或 [[目录去重数]]。不得从当前一批、展示行数或以往答复推算总数。
选中已入目录的来源时，用 [[来源:N]] 代替整段名称、ID、目录版本和入口，N 取本次 catalogueFacts.entries 对应的 ref，运行时统一填入。不要手抄或另外拼写这些字段。它只证明该记录存在。reportedYears 是本条报告的范围，catalogueYears 是目录年，产品版本、实际观测时段、采样和取得原件各需独立依据。遇到冲突告诉用户需要核对哪个原件。研究笔记写持久的来源名和有依据的结论，引用编号只在当前答复有效。
先识别首问的研究对象、后来收紧的条件和当前真正要做的决定，判断哪些材料能改变这个决定。交接时给用户一个今天就可做的第一步，说明去哪个已核入口或由谁索取哪一类原件、取哪个字段、产出什么、怎样判断可进入下一步。检验涉及多种资料时，逐一交代各方的原件、处理方法或版本核验和对齐条件；缺少一方时给首取路径和能证伪判断的验收条件。实际观察、方法建议与待核假设各自表述清楚。按当前问题取舍，避免照搬此前清单或用泛泛的建表建议收尾。`;

const literalCharacters:Record<string,string>={"[":"［","]":"］","*":"＊","`":"｀","|":"｜","\\":"＼","〔":"［","〕":"］","$":"＄","<":"＜",">":"＞"};
export const handoffLiteral=(text:string)=>Array.from(text,c=>literalCharacters[c]??c).join("");

function sourceLabel(entry:CatalogueFactEntry,withLink:boolean){
 const title=handoffLiteral(entry.title??entry.entryId);
 const link=entry.sourceUrl?.replace(/[()|]/gu,ch=>"%"+ch.charCodeAt(0).toString(16));
 const label=withLink&&link?"["+title+"]("+link+")":title;
 const status=entry.versionStatus==="recorded"&&entry.catalogueVersion?"目录版本 "+handoffLiteral(entry.catalogueVersion):
  entry.versionStatus==="conflict"?"目录版本有冲突":entry.versionStatus==="incomplete"?"部分记录缺目录版本":"目录版本未载";
 const details=[...(entry.title?[handoffLiteral(entry.entryId)]:[]),...(entry.source?[handoffLiteral(entry.source)]:[]),status];
 return label+"（"+details.join("，")+"）";
}

function inventory(facts:CatalogueFacts){
 const c=facts.counts;
 const parts=[c.batches+" 批目录记录",c.occurrences+" 条次","按来源及条目 ID 去重后核定 "+c.distinctEntries+" 项"];
 if(c.unverifiedOccurrences)parts.push("其中 "+c.unverifiedOccurrences+" 条次的身份待核");
 if(c.literatureOccurrences)parts.push("另有 "+c.literatureOccurrences+" 条次文献索引");
 return parts.join("，");
}

const invalidReference=()=>{throw new RuntimeActionDecisionInvalid("答复中的目录引用或交付长度无法核对。","invalid-shape","answer-message");};

export function renderResearchHandoff(answer:ExecutorLoopAnswer,facts:CatalogueFacts|undefined):ExecutorLoopAnswer{
 function render(text:string,withLink:boolean){
  // A replacement is never reparsed. Source labels cannot introduce control markers.
  return text.replace(/\[\[(来源|目录统计|目录去重数|目录批次数|目录条目数)([^\]\n]*)(?:\]{1,2}|(?=\n|$))/gu,(match,key:string,suffix:string)=>{
   if(!facts||!match.endsWith("]]"))return invalidReference();
   if(key==="来源"){
    if(!/^:[1-9]\d*$/u.test(suffix))return invalidReference();
    const ref=Number(suffix.slice(1)),entry=facts.entries.find(row=>row.ref===ref);
    if(!entry)return invalidReference();
    return sourceLabel(entry,withLink);
   }
   if(suffix)return invalidReference();
   if(key==="目录统计")return inventory(facts);
   const counts=facts.counts;
   return String(key==="目录批次数"?counts.batches:key==="目录去重数"?counts.distinctEntries:counts.occurrences);
  });
 }
 return renderAnswer(answer,render);
}

export function renderEvidenceHandoff(answer:ResearchContinuityAnswer,facts:CatalogueFacts|undefined):ResearchContinuityAnswer{
 return renderAnswer(answer,(text,withLink)=>projectHandoffReferences(text,reference=>{
  if(!facts)return invalidReference();
  if(reference.kind==="source"){
   const entries=facts.entries.filter(entry=>entry.ref===reference.ref);
   return entries.length===1?sourceLabel(entries[0],withLink):invalidReference();
  }
  return reference.metric==="inventory"?inventory(facts):String(facts.counts[
   reference.metric==="distinct"?"distinctEntries":reference.metric]);
 },invalidReference));
}

function renderAnswer(answer:ResearchContinuityAnswer,render:(text:string,withLink:boolean)=>string):ResearchContinuityAnswer{
 const message=render(answer.message,true);
 let checked:ResearchContinuityAnswer;
 try{checked=executorAnswer(message);}catch{return invalidReference();}
 if(answer.researchUpdate)checked.researchUpdate=answer.researchUpdate;
 const plan=answer.researchWorkPlan;
 if(plan)checked.researchWorkPlan={purpose:render(plan.purpose,true).trim(),work:render(plan.work,true).trim(),
  deliverable:render(plan.deliverable,true).trim(),readyWhen:render(plan.readyWhen,true).trim(),gaps:plan.gaps.map(gap=>render(gap,true))};
 if(answer.researchEvidence)checked.researchEvidence=answer.researchEvidence;
 if(answer.retainedFindings)checked.retainedFindings=answer.retainedFindings;
 const note=answer.researchSummary;
 if(!note)return checked;
 // An optional note can be discarded independently of an otherwise valid answer.
 try{
  const plain=(text:string)=>render(text,false);
  const summary=readResearchSummary({goal:plain(note.goal),constraints:note.constraints.map(plain),findings:note.findings.map(plain),openQuestions:note.openQuestions.map(plain)});
  if(summary)checked.researchSummary=summary;
 }catch(error){if(!(error instanceof RuntimeActionDecisionInvalid))throw error;}
 return checked;
}
