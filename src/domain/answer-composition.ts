import {workspaceCollectionRevision as digest} from "./workspace-collection-action";
import {readWorkspaceDiscoveryBatches} from "./workspace-discovery";
import type {DiscoveryResponse} from "./types";

export type AnswerLayout={view:"none"|"resources"|"table";after:string;highlights:string[]};
export type Span={start:number;end:number};
export type AnswerComposition={version:1;view:AnswerLayout["view"];placement?:Span;mentions:Span[];revision:string};
type Owner={id:string;conversationId:string;turnId:string;result:DiscoveryResponse};
type Plan=Omit<AnswerComposition,"revision">;

export function readLayout(value:unknown):AnswerLayout|undefined{
 if(!value||typeof value!=="object"||Array.isArray(value))return;
 const row=value as Partial<AnswerLayout>;
 const safe=(s:unknown,min:number,max:number):s is string=>typeof s==="string" && s.length>=min && s.length<=max &&
   !/[\u0000-\u001f\u007f<>]/u.test(s) && s.trim()===s;
 if(Object.keys(value).some(k=>!["view","after","highlights"].includes(k))||
    !(row.view==="table"||row.view==="resources"||row.view==="none")||!safe(row.after,0,120)||
    !Array.isArray(row.highlights)||row.highlights.length>6||!row.highlights.every(h=>safe(h,3,320)))return;
 return {view:row.view,after:row.after,highlights:[...new Set(row.highlights)]};
}
function uniqueSpan(text:string,part:string):Span|undefined{
 if(!part)return;
 const start=text.indexOf(part);
 if(start<0||text.indexOf(part,start+1)>=0)return;
 return {start,end:start+part.length};
}
function revision(owner:Owner,plan:Plan){
 const {conversationId,id,turnId,result}=owner;
 const batches=readWorkspaceDiscoveryBatches(result);
 return digest(["answer-layout/1",conversationId,id,turnId,result.message,batches,plan]);
}
// Persist offsets only. Text generated outside the final verified answer can
// never be a source, an object payload or a navigation target.
export function projectLayout(owner:Owner,input:unknown):AnswerComposition|undefined{
 const layout=readLayout(input),body=owner.result.message;
 if(!layout||!body||owner.result.observationView==="restricted"||owner.result.answerProjectionInvalid)return;
 const placement=layout.after.length>=4?uniqueSpan(body,layout.after):undefined;
 const mentions=layout.highlights.flatMap(label=>uniqueSpan(body,label)??[]);
 const plan:Plan={version:1,view:layout.view,...(placement?{placement}:{}),mentions};
 return {...plan,revision:revision(owner,plan)};
}

export function verifiedLayout(owner:Owner){
 const {result}=owner;
 const plan=result.answerComposition;
 if(!plan || plan.version!==1 || "invalid" in plan || result.observationView==="restricted"|| result.answerProjectionInvalid ||
    !Array.isArray(plan.mentions)||plan.mentions.length>6||!result.message)return;
 const text=(s:Span|undefined,max:number)=>{
  if(!s||!Number.isSafeInteger(s.start)||!Number.isSafeInteger(s.end)||s.start<0||s.start>=s.end||
   s.end>result.message.length||s.end-s.start>max)return "";
  return result.message.slice(s.start,s.end);
 };
 const normalized=projectLayout(owner,{view:plan.view,after:text(plan.placement,120),highlights:plan.mentions.map(s=>text(s,320))});
 // Re-projecting text can drop a repeated label or an ambiguous placement.
 // The stored offsets themselves must survive, even with a matching revision.
 if(!normalized||normalized.revision!==plan.revision)return;
 const same=(a:Span|undefined,b:Span|undefined)=>a===b||
   (!!a&&!!b&&a.start===b.start&&a.end===b.end);
 if(same(normalized.placement,plan.placement)&&normalized.mentions.length===plan.mentions.length&&
    normalized.mentions.every((span,i)=>same(span,plan.mentions[i])))return normalized;
}
