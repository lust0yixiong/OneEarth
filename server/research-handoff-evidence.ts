import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {parseSourceReadLocator,type SourceReadLocator} from "../src/domain/source-read-locator";
import type {WebHit} from "../src/domain/types";
import {hasReadWebExcerpt} from "../src/domain/web-preview";
import {publicPage} from "./fetch-pages";
import {modelSafeText} from "./model-context-safety";
import {validModelObservationEvidence,type ModelObservationEvidence} from "./observation-research-contract";
import {RuntimeActionDecisionInvalid} from "./runtime-action-executor";
import type {RuntimeActionPublicInput} from "./runtime-action-public-input";

type SourceIdentity={sourceRunId?:string;sourceTurnId?:string;operationId?:string;stepId?:string};
type EvidenceOrigin=SourceIdentity&{kind:"catalogue"|"web"|"observation";materialId:string;batchId?:string;sourceSystem?:string;version?:string;contentDigest?:string};
type Scalar=string|number|boolean;
type TextWitness={quote:string;locator?:SourceReadLocator};
type FieldWitness={field:string;value:Scalar};
export type ResearchEvidenceUse={use:string;level:"locator"|"context"|"observed";origin:EvidenceOrigin;witness?:TextWitness|FieldWitness};

type EvidencePromptEntry={ref:string;kind:"catalogue"|"web-lead"|"web-excerpt"|"observation";title:string;
 catalogueRef?:number;operationId?:string;citationNumber?:number;url?:string;version?:string;variable?:string;
 locators?:SourceReadLocator[];fields?:string[]};
type EvidenceRecord={prompt:EvidencePromptEntry;origin:EvidenceOrigin;
 evidence?:{kind:"text";excerpt:string;located:{locator:SourceReadLocator;excerpt:string}[]}|{kind:"fields";fields:Record<string,Scalar>}};
const nonCatalogueLimit=24;
const useLimit=6;
const redactedText=/\[(?:redacted(?: [^\]]+)?|private file)\]/u;
const digest=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const researchDecisionObject=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
export const researchDecisionText=(value:unknown,maxBytes:number):value is string=>typeof value==="string"&&!!value.trim()&&
 Buffer.byteLength(value)<=maxBytes&&modelSafeText(value)===value;
export function invalidResearchEvidence():never{
 throw new RuntimeActionDecisionInvalid("研究交接的步骤、证据用途或原件定位无法核对。","invalid-shape","answer-fields");
}

export function projectResearchEvidence(input:RuntimeActionPublicInput){
 const records=new Map<string,EvidenceRecord>();
 for(const entry of input.catalogueFacts?.entries??[]){
  const ref="C"+entry.ref;
  const version=entry.versionStatus==="recorded"?entry.catalogueVersion:undefined;
  records.set(ref,{prompt:{ref,kind:"catalogue",title:entry.title??entry.entryId,catalogueRef:entry.ref,...(version?{version}:{})},
   origin:{kind:"catalogue",materialId:entry.entryId,sourceSystem:entry.sourceSystem,...entry.sourceReceipt,...(version?{version}:{})}});
 }
 const receiptOrigin:SourceIdentity={sourceRunId:input.session.originRunId,sourceTurnId:input.session.originTurnId};
 const seen=new Set<string>();
 let webCount=0,observationCount=0;
 function addWeb(hit:WebHit,origin:SourceIdentity,canUseExcerpt:boolean,citationNumber?:number){
  const url=publicPage(hit.url);
  if(!url||webCount>=nonCatalogueLimit)return;
  const original=canUseExcerpt&&hit.readBy!=="user"&&(hit.stage==="page-excerpt"||hit.stage==="pdf-excerpt")&&hasReadWebExcerpt(hit);
  const located=original?(hit.locatorResults??[]).flatMap(row=>{
   const locator=parseSourceReadLocator({kind:row.kind,value:row.value});
   return locator&&(row.status==="found"||row.status==="partial")&&row.excerpt?.trim()?[{locator,excerpt:row.excerpt}]:[];
  }):[];
  const contentDigest=original?digest([hit.pageExcerpt,located]):undefined;
  const identity={kind:"web" as const,materialId:url,...origin,...(hit.version?{version:hit.version}:{}),...(contentDigest?{contentDigest}:{})};
  const key=JSON.stringify(identity);
  if(seen.has(key))return;
  seen.add(key);
  const ref="W"+(++webCount);
  records.set(ref,{origin:identity,prompt:{ref,kind:original?"web-excerpt":"web-lead",title:hit.title,url,
   ...(hit.version?{version:hit.version}:{}),...(origin.operationId?{operationId:origin.operationId}:{}),
   ...(citationNumber?{citationNumber}:{}),...(located.length?{locators:located.map(row=>row.locator)}:{})},
   ...(original?{evidence:{kind:"text",excerpt:hit.pageExcerpt,located}}:{})});
 }
 function addObservation(value:unknown,origin:SourceIdentity){
  if(observationCount>=nonCatalogueLimit||!validModelObservationEvidence(value))return;
  const {artifactId,version,variable}=value;
  const fields=observationFields(value);
  const identity={kind:"observation" as const,materialId:artifactId,version,contentDigest:digest([variable,Object.entries(fields).sort()]),...origin};
  const key=JSON.stringify(identity);
  if(seen.has(key))return;
  seen.add(key);
  const title=Object.values(input.targets.observations??{}).find(row=>row.artifactId===artifactId&&row.version===version&&row.variable===variable)?.title??artifactId;
  const ref="O"+(++observationCount);
  records.set(ref,{origin:identity,prompt:{ref,kind:"observation",title,version,variable,fields:Object.keys(fields),
   ...(origin.operationId?{operationId:origin.operationId}:{})},evidence:{kind:"fields",fields}});
 }
 // A partially successful web operation can contain a successfully read document.
 // Search-mode hits and unsuccessful runs never upgrade to original excerpts.
 const web=[] as Array<{hit:WebHit;origin:SourceIdentity;canUseExcerpt:boolean;citationNumber?:number}>;
 for(const receipt of [...input.receipts,...(input.requestedReceipts??[])]){
  const {operationId,stepId}=receipt,origin={...receiptOrigin,operationId,stepId};
  if(receipt.capability==="research_web"&&receipt.status!=="cancelled"&&receipt.result){
   for(const run of receipt.result.searches){
    if(run.status!=="done"&&run.status!=="partial")continue;
    for(const hit of run.hits){
     const citations=input.citationReferences?.filter(row=>row.reference.kind==="web"&&row.reference.url===hit.url&&
      row.reference.title===hit.title&&row.webEvidence?.operationId===operationId&&row.webEvidence?.stepId===stepId&&
      (row.webEvidence.stage===hit.stage||row.webEvidence.stage===undefined&&receipt.result?.mode==="search"));
     web.push({hit,origin,canUseExcerpt:receipt.result.mode==="read",citationNumber:citations?.length===1?citations[0].number:undefined});
    }
   }
  }
  if(receipt.capability==="read_observation"&&receipt.status==="complete")addObservation(receipt.result?.evidence,origin);
 }
 const selected=input.authorized?.selectedContext;
 for(const {reference,savedSource,sourceRunId,sourceTurnId,origin,workspaceWebReceipt,citationNumber} of selected?.answerReferences??[]){
  if(reference.kind!=="web")continue;
  const original=savedSource?.url===reference.url&&savedSource.title===reference.title?savedSource:undefined;
  web.push({hit:original??{title:reference.title,url:reference.url,snippet:""},
   origin:{sourceRunId:origin?.sourceRunId??sourceRunId,sourceTurnId:origin?.sourceTurnId??sourceTurnId,...workspaceWebReceipt},
   canUseExcerpt:original?.readBy==="platform",citationNumber});
 }
 for(const {evidence,sourceRunId,sourceTurnId,operationId,stepId} of selected?.observationHistory??[])
  addObservation(evidence,{sourceRunId,sourceTurnId,operationId,stepId});
 for(const {hit,origin,canUseExcerpt,citationNumber} of web.sort((a,b)=>Number(b.canUseExcerpt)-Number(a.canUseExcerpt)))
  addWeb(hit,origin,canUseExcerpt,citationNumber);
 return {records,prompt:[...records.values()].map(record=>record.prompt)};
}

function observationFields(evidence:ModelObservationEvidence){
 const {variable,unit,count,first,last,netcdf}=evidence;
 const fields:Record<string,Scalar>={variable,unit,count};
 if(first)fields.first=first;
 if(last)fields.last=last;
 if(netcdf){
  for(const [key,value] of Object.entries(netcdf)){
   if(typeof value==="string"||typeof value==="number"||typeof value==="boolean")fields["netcdf."+key]=value;
  }
  for(const [key,value] of Object.entries(netcdf.excluded))fields["netcdf.excluded."+key]=value;
 }
 return fields;
}

function textWitness(value:unknown,evidence:Extract<NonNullable<EvidenceRecord["evidence"]>,{kind:"text"}>):TextWitness|undefined{
 if(!researchDecisionObject(value)||Object.keys(value).some(key=>key!=="quote"&&key!=="locator")||!researchDecisionText(value.quote,900))return;
 const quote=value.quote;
 if(redactedText.test(quote))return;
 if(!Object.hasOwn(value,"locator"))return evidence.excerpt.includes(quote)?{quote}:undefined;
 const locator=parseSourceReadLocator(value.locator);
 if(!locator||!researchDecisionObject(value.locator)||value.locator.value!==locator.value)return;
 const exact=evidence.located.filter(row=>isDeepStrictEqual(row.locator,locator));
 if(exact.length===1&&exact[0].excerpt.includes(quote))return {quote,locator};
}
function fieldWitness(value:unknown,evidence:Extract<NonNullable<EvidenceRecord["evidence"]>,{kind:"fields"}>):FieldWitness|undefined{
 if(!researchDecisionObject(value)||Object.keys(value).length!==2||typeof value.field!=="string"||!Object.hasOwn(evidence.fields,value.field))return;
 const measured=evidence.fields[value.field];
 if(measured===value.value&&!(typeof measured==="string"&&redactedText.test(measured)))return {field:value.field,value:measured};
}

export function readResearchEvidence(value:unknown,records:Map<string,EvidenceRecord>){
 if(!Array.isArray(value)||value.length>useLimit)invalidResearchEvidence();
 return value.map(row=>{
  if(!researchDecisionObject(row)||Object.keys(row).some(key=>!["ref","use","level","witness"].includes(key))||
   typeof row.ref!=="string"||!researchDecisionText(row.use,600)||!(row.level==="locator"||row.level==="context"||row.level==="observed"))invalidResearchEvidence();
  const record=records.get(row.ref);
  if(!record||row.level==="context"&&record.prompt.kind==="web-lead")invalidResearchEvidence();
  const proof=record.evidence;
  const witness=proof?.kind==="text"?textWitness(row.witness,proof):proof?.kind==="fields"?fieldWitness(row.witness,proof):undefined;
  if(row.level==="observed"&&!witness||Object.hasOwn(row,"witness")&&!witness)invalidResearchEvidence();
  const use:ResearchEvidenceUse={use:row.use.trim(),level:row.level,origin:record.origin,...(witness?{witness}:{})};
  return {use,entry:record.prompt};
 });
}
