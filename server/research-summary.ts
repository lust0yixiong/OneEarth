import type {DeliveredResearchWorkPlan} from "./research-work-plan";
import {assertModelContextSafe} from "./model-context-safety";

export type ResearchSummary={
  goal:string;
  constraints:string[];
  findings:string[];
  openQuestions:string[];
};

export type ResearchMemory={
  sourceRunId:string;
  sourceTurnId:string;
  summary:ResearchSummary;
};

const fields=["goal","constraints","findings","openQuestions"];
const maximumTextBytes=500;
const maximumItems=6;
const maximumSummaryBytes=3600;

function readNote(value:unknown){
  if(typeof value!=="string"||Buffer.byteLength(value,"utf8")>maximumTextBytes||
     /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value))return;
  const note=value.trim();
  if(note)return note;
}

function readNotes(value:unknown){
  if(!Array.isArray(value)||value.length>maximumItems)return;
  const notes=Array.from(value,readNote);
  return notes.every((note):note is string=>note!==undefined)?notes:undefined;
}

export function readResearchSummary(value:unknown):ResearchSummary|undefined{
  if(!value||typeof value!=="object"||Array.isArray(value))return;
  const keys=Object.keys(value);
  if(keys.length!==fields.length||keys.some(key=>!fields.includes(key)))return;
  const raw=value as Record<string,unknown>;
  const goal=readNote(raw.goal),constraints=readNotes(raw.constraints),findings=readNotes(raw.findings),openQuestions=readNotes(raw.openQuestions);
  if(!goal||!constraints||!findings||!openQuestions)return;
  const summary={goal,constraints,findings,openQuestions};
  const serialized=JSON.stringify(summary);
  if(Buffer.byteLength(serialized,"utf8")>maximumSummaryBytes)return;
  try{assertModelContextSafe(serialized);}
  catch{return;}
  return summary;
}

export const branchResearchRevision="flash-structured.v10";
export const workPlanResearchRevision="flash-structured.v11";
export const evidenceContinuityRevision="flash-structured.v12";
export const researchReviewRevision="flash-structured.v13";
export const researchBlindAuditRevision="flash-structured.v14";
export const compactResearchHandoffRevision="flash-structured.v15";
export const auditedMethodRevision="flash-structured.v16";
export const factorCheckRevision="flash-structured.v17";
export const evidenceBoundsRevision="flash-structured.v18";
export const researchWorkflowRevision="flash-structured.v19";
export const documentEvidenceRevision="flash-structured.v20";
export const factorResultRevision="flash-structured.v21";
export const integratedEvidenceRevision="flash-structured.v22";
export const groundedFactorRevision="flash-structured.v23";
export const recoveredEvidenceRevision="flash-structured.v24";
export const candidateMaterialRevision="flash-structured.v25";
export const discoverySourceAuthorityRevision="flash-structured.v26";
export const scientificMethodRevision="flash-structured.v27";
export const independentMechanismRevision="flash-structured.v28";
export const branchResearchRevisions=[branchResearchRevision,workPlanResearchRevision,evidenceContinuityRevision,researchReviewRevision,researchBlindAuditRevision,compactResearchHandoffRevision,auditedMethodRevision,factorCheckRevision,evidenceBoundsRevision,researchWorkflowRevision,documentEvidenceRevision,factorResultRevision,integratedEvidenceRevision,groundedFactorRevision,recoveredEvidenceRevision,candidateMaterialRevision,discoverySourceAuthorityRevision,scientificMethodRevision,independentMechanismRevision] as const;
export function supportsIndependentMechanism(revision:unknown){
 return revision===independentMechanismRevision;
}
export function supportsScientificMethodChecks(revision:unknown){
 return revision===scientificMethodRevision||supportsIndependentMechanism(revision);
}
export function supportsDiscoverySourceAuthority(revision:unknown){
 return revision===discoverySourceAuthorityRevision||supportsScientificMethodChecks(revision);
}
export function supportsCandidateMaterialPlan(revision:unknown){
 return revision===candidateMaterialRevision||supportsDiscoverySourceAuthority(revision);
}
export function supportsDocumentEvidence(revision:unknown){
 return revision===documentEvidenceRevision||revision===integratedEvidenceRevision||revision===recoveredEvidenceRevision||supportsCandidateMaterialPlan(revision);
}
export function supportsGroundedFactor(revision:unknown){
 return revision===groundedFactorRevision||revision===recoveredEvidenceRevision||supportsCandidateMaterialPlan(revision);
}
export function supportsFactorResult(revision:unknown){
 return revision===factorResultRevision||revision===integratedEvidenceRevision||supportsGroundedFactor(revision);
}
export function supportsResearchWorkflowRoute(revision:unknown){
 return revision===researchWorkflowRevision||supportsDocumentEvidence(revision)||supportsFactorResult(revision);
}
export function supportsEvidenceBounds(revision:unknown){
 return revision===evidenceBoundsRevision||supportsResearchWorkflowRoute(revision);
}
export function supportsFactorCheck(revision:unknown){
 return revision===factorCheckRevision||supportsEvidenceBounds(revision);
}
export function supportsAuditedResearchMethod(revision:unknown){
 return revision===auditedMethodRevision||supportsFactorCheck(revision);
}
export function supportsCompactResearchHandoff(revision:unknown){
 return revision===compactResearchHandoffRevision||supportsAuditedResearchMethod(revision);
}
export function supportsBlindResearchAudit(revision:unknown){
 return revision===researchBlindAuditRevision||supportsCompactResearchHandoff(revision);
}
export function supportsResearchReview(revision:unknown){
 return revision===researchReviewRevision||supportsBlindResearchAudit(revision);
}
export function supportsEvidenceContinuity(revision:unknown){
 return revision===evidenceContinuityRevision||supportsResearchReview(revision);
}
export function supportsWorkPlanResearch(revision:unknown){
 return revision===workPlanResearchRevision||supportsEvidenceContinuity(revision);
}
export function supportsBranchResearch(revision:unknown):revision is typeof branchResearchRevisions[number]{
 return revision===branchResearchRevision||supportsWorkPlanResearch(revision);
}
const categories=["goal","constraint","finding","exclusion","open-question"] as const;
type ResearchCategory=typeof categories[number];
type ResearchAnchor={from:"answer"|"user";quote:string};
type ResearchChange=
 | {kind:"upsert";category:ResearchCategory;text:string;anchor:ResearchAnchor;replaces?:string;dependsOn?:string[]}
 | {kind:"retract";target:string;anchor:ResearchAnchor};
export type ResearchUpdate={changes:ResearchChange[]};
const itemId=/^[a-f0-9]{24}$/u;
const maximumChanges=16;

function object(value:unknown):Record<string,unknown>|undefined{
 return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
}

function onlyFields(value:Record<string,unknown>,fields:string[]){
 return Object.keys(value).every(key=>fields.includes(key));
}

function validId(value:unknown):value is string{
 return typeof value==="string"&&itemId.test(value);
}

function readAnchor(value:unknown):ResearchAnchor|undefined{
 const raw=object(value);
 if(!raw||!onlyFields(raw,["from","quote"])||raw.from!=="answer"&&raw.from!=="user")return;
 const quote=readNote(raw.quote);
 if(quote&&Buffer.byteLength(quote,"utf8")>=12)return {from:raw.from,quote};
}

function readChange(value:unknown,allowAnchorOnly:boolean):ResearchChange|undefined{
 const raw=object(value),anchor=readAnchor(raw?.anchor);
 if(!raw||!anchor)return;
 if(raw.kind==="retract"){
  if(onlyFields(raw,["kind","target","anchor"])&&validId(raw.target))return {kind:"retract",target:raw.target,anchor};
  return;
 }
 if(raw.kind!=="upsert"||!onlyFields(raw,["kind","category","text","anchor","replaces","dependsOn"]))return;
 const category=categories.find(value=>value===raw.category),note=allowAnchorOnly&&!Object.hasOwn(raw,"text")?anchor.quote:readNote(raw.text);
 if(!category||!note||anchor.quote!==note||anchor.from==="user"&&category!=="goal"&&category!=="constraint")return;
 const {replaces,dependsOn}=raw;
 if(replaces!==undefined&&!validId(replaces))return;
 if(dependsOn!==undefined&&(!Array.isArray(dependsOn)||dependsOn.length>6||!dependsOn.every(validId)||new Set(dependsOn).size!==dependsOn.length))return;
 return {kind:"upsert",category,text:note,anchor,...(replaces?{replaces}:{}),...(dependsOn?.length?{dependsOn}:{})};
}

/** A malformed optional change cannot discard independently usable changes. */
export function readResearchUpdate(value:unknown,allowAnchorOnly=false):ResearchUpdate|undefined{
 const raw=object(value);
 if(!raw||!onlyFields(raw,["changes"])||!Array.isArray(raw.changes)||raw.changes.length>maximumChanges)return;
 const changes=raw.changes.flatMap(item=>{
  const change=readChange(item,allowAnchorOnly);
  if(!change)return [];
  try{assertModelContextSafe(JSON.stringify(change));return [change];}
  catch{return [];}
 });
 if(Buffer.byteLength(JSON.stringify(changes),"utf8")<=12_000)return {changes};
}

export type ResearchContextVersion={version:string;sourceRunId:string;sourceTurnId:string};
export type ResearchContextItem={
 id:string;category:ResearchCategory;status:"active"|"review"|"withdrawn";
 source:ResearchContextVersion;
 text?:string;
 replaces?:string;
 dependsOn?:string[];
 evidence?:import("./research-handoff-evidence").ResearchEvidenceUse["origin"][];
 evidenceUses?:StoredResearchEvidenceUse[];
};
export type StoredResearchEvidenceUse=Pick<import("./research-handoff-evidence").ResearchEvidenceUse,"origin"|"level"|"use">;
export function isResearchJudgment(item:{category:ResearchCategory}){
 return item.category==="finding"||item.category==="exclusion";
}
export type ResearchBranchContext=ResearchContextVersion&{
 items:ResearchContextItem[];
 delivery?:import("../src/domain/research-delivery").ResearchDelivery;
 /** Present when the older turn has a readable ending but no V10 state. */
 recoveredDelivery?:string;
 previousWorkPlan?:DeliveredResearchWorkPlan;
 archive?:import("./runtime-research-check").HistoricalResearchDelivery[];
 latestDelivery?:string;
 branchOpeningQuestion?:{text:string;sourceRunId:string;sourceTurnId:string};
};
