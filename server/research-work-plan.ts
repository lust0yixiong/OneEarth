import {isDeepStrictEqual} from "node:util";
import type {ResearchContextVersion,StoredResearchEvidenceUse} from "./research-summary";

export type ResearchWorkPlan={purpose:string;work:string;gaps:string[];deliverable:string;readyWhen:string};
export type DeliveredResearchWorkPlan=ResearchWorkPlan&{
 kind:"previous-work-plan";
 source:ResearchContextVersion;
 evidenceUses?:StoredResearchEvidenceUse[];
 evidenceRequiresReview?:true;
};

export const workPlanHeading={purpose:"**首步目的**　",work:"**先做什么**　",evidence:"**证据和用途**\n",
 gaps:"**尚待取得或核对**\n",deliverable:"**应交付**　",readyWhen:"**继续条件**　"} as const;

type Section=keyof typeof workPlanHeading;
const sectionOrder:Section[]=["purpose","work","evidence","gaps","deliverable","readyWhen"];
const compactPlanBytes=4_800;

/** The entire labelled suffix must agree, including the continuation rule.
 * A correction to one part leaves the old plan unsuitable for continuation. */
function labelledPlan(message:string){
 const found=sectionOrder.flatMap(section=>{
  const heading="\n\n"+workPlanHeading[section];
  const start=message.indexOf(heading);
  if(start<0)return [];
  return [{section,start,valueStart:start+heading.length,duplicate:message.lastIndexOf(heading)!==start}];
 });
 const order=found.map(({section})=>section).filter(section=>section!=="evidence"&&section!=="gaps");
 if(!isDeepStrictEqual(order,["purpose","work","deliverable","readyWhen"])||
  found.some(({duplicate,start},index)=>duplicate||index>0&&start<=found[index-1].start))return;
 const blocks=Object.fromEntries(found.map(({section,valueStart},index)=>[section,message.slice(valueStart,found[index+1]?.start).trim()]));
 const gapLines=blocks.gaps?.split("\n")??[];
 if(gapLines.length>6||gapLines.some(line=>!line.startsWith("- ")||!line.slice(2).trim()))return;
 const {purpose,work,deliverable,readyWhen}=blocks;
 if(!purpose||!work||!deliverable||!readyWhen)return;
 const plan={purpose,work,deliverable,readyWhen,gaps:gapLines.map(line=>line.slice(2))};
 if(Buffer.byteLength(JSON.stringify(plan),"utf8")<=compactPlanBytes)return {plan,evidence:blocks.evidence};
}

export function matchDeliveredWorkPlan(draft:string,delivered:string,source:ResearchContextVersion,typed?:ResearchWorkPlan){
 const published=labelledPlan(delivered),proposed=labelledPlan(draft);
 if(!published||!isDeepStrictEqual(proposed?.plan,published.plan)||typed&&!isDeepStrictEqual(typed,published.plan))return;
 return {...published.plan,kind:"previous-work-plan",source} satisfies DeliveredResearchWorkPlan;
}

export function matchesDeliveredPlanEvidence(draft:string,delivered:string){
 const evidence=labelledPlan(draft)?.evidence;
 return typeof evidence==="string"&&evidence===labelledPlan(delivered)?.evidence;
}

/** Whole paragraphs only. Never clip qualifiers from the end of an assertion. */
export function latestDeliveredExcerpt(message:string){
 const boundaries=[...message.matchAll(/\n[ \t]*\n+/gu)].map(match=>match.index);
 boundaries.push(message.length);
 let end=0;
 for(const boundary of boundaries){
  if(Buffer.byteLength(message.slice(0,boundary),"utf8")>1600)break;
  end=boundary;
 }
 return message.slice(0,end).trimEnd()||undefined;
}
