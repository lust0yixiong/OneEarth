import type {ResearchRecord} from "../domain/runtime-client";
import {verifiedLayout,type Span} from "../domain/answer-composition";
import type {researchCandidates} from "./research-candidates";
import {focusCandidates} from "./candidate-presentations";
import type {ProjectedCitation} from "./projected-objects";

import {unified} from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import type {Root,ElementContent,RootContent} from "hast";

// Match the same GFM text nodes and UTF-16 offsets as ProjectedAnswer.
// Offsets only constrain placement. They never create an authorized object.
const processor=unified().use(remarkParse).use(remarkGfm).use(remarkRehype).freeze();
const ignore=new Set(["a","code","pre","button","script","style","textarea"]);
function readableRanges(body:string){
 const ranges:{start:number;end:number}[]=[];
 function visit(node:RootContent|ElementContent){
  if(node.type==="element"){
   if(!ignore.has(node.tagName))node.children.forEach(visit);
   return;
  }
  if(node.type!=="text")return;
  const start=node.position?.start.offset,end=node.position?.end.offset;
  if(start!==undefined&&end!==undefined&&body.slice(start,end)===node.value)ranges.push({start,end});
 }
 const tree:Root=processor.runSync(processor.parse(body));
 tree.children.forEach(visit);
 // Rendered footnotes may follow text that appears later in the source.
 ranges.sort((a,b)=>a.start-b.start || a.end-b.end);
 return (start:number,end:number)=>{
  let lo=0,hi=ranges.length;
  while(lo<hi){
   const i=(lo+hi)>>>1;
   if(ranges[i].end<=start)lo=i+1;
   else hi=i;
  }
  return lo<ranges.length&&ranges[lo].start<=start&&end<=ranges[lo].end;
 };
}

export type CandidateGroup=ReturnType<typeof researchCandidates>[number];
type Match=Span & {group:CandidateGroup;id:string;preferred:boolean;doi:boolean};
const wantsComparison=/比较|对比|对照|列出|表格|清单|各自|分别列|一览|哪些|\b(?:compare|list|table|versus)\b/iu;
const wantsResources=/查找|推荐|检索|资料|数据集|有吗|数据源|哪里|下载|datasets?|find\b/iu;
const overlap=(a:Span,b:Span)=>a.start<b.end&&b.start<a.end;

// Exact public product labels or product DOIs in the bound batch only. A
// title collision across records cannot choose a version for the user.
function matchRows(text:string,groups:CandidateGroup[],selected:Span[],reserved:ProjectedCitation[]){
 const possible:Match[]=[];
 const keys=new Map<string,{group:CandidateGroup;id:string;doi:boolean}|null>();
 for(const group of groups) for(const row of group.rows){
  if(!group.datasets.has(row.id))continue;
  for(const [name,doi] of [[row.name,false],[row.doi,true]] as const){
   if(!name||name.length<4||name.length>330||(!doi&&/^(?:数据集|资料|unknown|dataset|data|GNSS|InSAR|GPS|降水量|全球数据)$/iu.test(name)))continue;
   const key=name.toLowerCase();
   // Only merge aliases from this row. Keep the DOI's stricter suffix
   // checks. Another row or a repeated group still makes this key ambiguous.
   if(!doi&&row.doi?.toLowerCase()===key)continue;
   keys.set(key,keys.has(key)?null:{group,id:row.id,doi});
  }
 }
 if(!keys.size)return {hits:[],covered:!selected.length};
 const readable=readableRanges(text);
 for(const [key,owner] of keys){
  if(!owner)continue;
  const re=new RegExp(key.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"giu");
  // A later exact highlight may follow a differently cased occurrence.
  let first:Match|undefined;
  for(const hit of text.matchAll(re)){
   const start=hit.index!,end=start+hit[0].length;
   const next=text.slice(end,end+2);
   if(start&&/[\w]/u.test(text[start-1])&&/^\w/u.test(key)||
     /\w$/u.test(key)&&/^\w/u.test(next)||
     owner.doi&&(/^[\/-]/.test(next)||/^\.[\w]/.test(next))||
     /(?:https?:\/\/|www\.)[^\s]*$/i.test(text.slice(Math.max(0,start-320),start)))continue;
   if(!readable(start,end)||reserved.some(a=>overlap(a,{start,end})))continue;
   const preferred=selected.some(a=>a.start===start&&a.end===end);
   if(!first||preferred)first={...owner,start,end,preferred};
   if(preferred||!selected.some(span=>span.start>start))break;
  }
  if(first)possible.push(first);
 }
 const accepted:Match[]=[];
 for(const match of possible.sort((a,b)=>Number(b.preferred)-Number(a.preferred)||Number(a.doi)-Number(b.doi)||
      b.end-b.start-(a.end-a.start)||a.start-b.start)){
  if(accepted.some(m=>overlap(m,match)||(m.group===match.group&&m.id===match.id)))continue;
  accepted.push(match);
 }
 const covered=selected.every(span=>possible.some(hit=>hit.preferred&&hit.start===span.start&&hit.end===span.end&&
  accepted.some(chosen=>chosen.preferred&&chosen.group===hit.group&&chosen.id===hit.id)));
 return {hits:accepted.sort((a,b)=>a.start-b.start),covered};
}

export function answerFlow(record:ResearchRecord|undefined,groups:CandidateGroup[],existing:ProjectedCitation[]=[]){
 const empty={citations:[] as ProjectedCitation[],source:"fallback" as const};
 if(!record||!record.result.message||record.result.answerProjectionInvalid||record.result.observationView==="restricted")return empty;
 const intent=verifiedLayout(record);
 // Only genuinely absent legacy layouts may infer new placements.
 if(Object.hasOwn(record.result,"answerComposition")&&!intent)
  return {...empty,layoutIssue:"saved-layout-mismatch" as const};
 const body=record.result.message;
 const {hits:matches,covered}=matchRows(body,groups,intent?.mentions??[],existing);
 const hits=matches.slice(0,8);
 const citations:ProjectedCitation[]=hits.map(h=>({start:h.start,end:h.end,object:h.group.datasets.get(h.id)!}));
 const source=intent?"model" as const:"fallback" as const;
 const question=record.question.trim();
 const avoidTable=/(?:不要|不用|无需|不需要|不做|不列|禁止)(?:给出|生成|展示|使用|列出|做|用|任何)?(?:对照|对比|比较)?表|no tables?/iu.test(question);
 const textOnly=/(?:只用文字|仅用文字|纯文字|不要(?:任何)?图表和卡片|text only)/iu.test(question);
 const requested=intent?.view??(wantsComparison.test(question)?"table":wantsResources.test(question)?"resources":"none");
 const view=textOnly?"none":avoidTable&&requested==="table"?"resources":requested;
 if(view==="none"||!groups.length)return {citations,source};
 const preferred=matches.filter(h=>h.preferred);
 const explicit=!!intent?.mentions.length;
 // A failed or ambiguous selection does not grant a fallback selection.
 if(explicit&&(!covered||preferred.some(h=>h.group!==preferred[0].group)))
  return {citations,source};
 const best=preferred[0]?.group??hits[0]?.group??(groups.length===1?groups[0]:undefined);
 if(!best)return {citations,source};
 const mentioned=matches.filter(h=>h.group===best);
 const selected=preferred;
 const minimum=view==="table"?2:1;
 const focused=selected.length ? selected.map(h=>h.id) :
   mentioned.length>=minimum ? mentioned.map(h=>h.id) : best.rows.map(r=>r.id);
 // The model chooses the subset. Preserve the source order and original row numbers.
 const chosen=new Set(focused);
 const primary=focusCandidates(best,best.rows.filter(row=>chosen.has(row.id)).map(row=>row.id));
 const display=view==="table"&&primary.count>1?"table" as const:"resources" as const;
 // A missing or ambiguous model anchor does not justify moving a card to
 // an unrelated passage. Use the first verified product or the end.
 const after=intent?.placement?.end??preferred[0]?.end??mentioned[0]?.end??body.length;
 return {citations,source,insert:{after,primary,full:best,display}};
}
