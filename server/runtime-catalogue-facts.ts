import {branchResearchRevisions,supportsBranchResearch} from "./research-summary";
import {paperId,validPaperRecord} from "../src/domain/paper-record";
import {isDeepStrictEqual} from "node:util";
import {validHainaRecord} from "../src/domain/haina-record";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import {readWorkspaceDiscoveryResult,type WorkspaceDiscoveryItem,type WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {workspaceIdPattern} from "../src/domain/workspace-research-state";
import {publicPage} from "./fetch-pages";
import {modelSafeText,modelUrlLocator} from "./model-context-safety";
import type {RuntimeActionAdapterInput,RuntimeActionPriorCall} from "./runtime-action-adapter-contract";

type SourceSystem="haina"|"assertion";
const entryLimit=64;
const entryByteLimit=28_000;
const variantLimit=3;

type SourceReceipt={operationId:string;batchId:string};
export type CatalogueFactSnapshot={
 sourceReceipt?:SourceReceipt;
 title?:string;
 source?:string;
 sourceUrl?:string;
 catalogueVersion?:string;
 resourceType?:string;
 reportedYears?:[number,number|null];
 catalogueYears?:[number,number|null];
 reportedUtcWindow?:[number,number];
};
export type CatalogueFactEntry=CatalogueFactSnapshot&{
 ref:number;
 sourceSystem:SourceSystem;
 entryId:string;
 versionStatus:"recorded"|"missing"|"incomplete"|"conflict";
 variants?:CatalogueFactSnapshot[];
 omittedVariants?:number;
};
export type CatalogueFacts={
 counts:{batches:number;occurrences:number;distinctEntries:number;entriesWithMissingVersion:number;
  entriesWithVersionConflict:number;unverifiedOccurrences:number;literatureOccurrences:number};
 entries:CatalogueFactEntry[];
 omittedEntries:number;
};

type CatalogueIdentity={sourceSystem:SourceSystem;entryId:string};
type Occurrence={kind:"verified";identity:CatalogueIdentity;snapshot:CatalogueFactSnapshot}|
 {kind:"unverified"|"literature"};
type BatchItem={key:string;occurrence:Occurrence};
const snapshotFields=["title","source","sourceUrl","catalogueVersion","resourceType","reportedYears","catalogueYears","reportedUtcWindow"] as const;
const hainaId=/^haina:[1-9][0-9]{0,15}$/u;
const validId=(value:unknown):value is string=>typeof value==="string"&&workspaceIdPattern.test(value);
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
function boundedText(value:unknown,limit:number){
 if(typeof value!=="string")return;
 const text=value.trim();
 if(text&&text.length<=limit&&!/[\x00-\x1f\x7f]/u.test(text)&&modelSafeText(text)===text)return text;
}
function version(value:unknown){
 const text=boundedText(value,64);
 if(text&&!/^(?:未提供|未知|未注明|无|unknown|unspecified|unversioned|n\/?a|[-—])$/iu.test(text))return text;
}
function years(value:readonly [number,number|null]|undefined):[number,number|null]|undefined{
 if(value&&Number.isSafeInteger(value[0])&&(value[1]===null||Number.isSafeInteger(value[1])&&value[0]<=value[1]))
  return [value[0],value[1]];
}
function utcWindow(value:readonly [number,number]|undefined):[number,number]|undefined{
 if(value&&value.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=8.64e15)&&value[0]<value[1])return [value[0],value[1]];
}
function identity(id:string):CatalogueIdentity|undefined{
 if(hainaId.test(id)&&Number.isSafeInteger(Number(id.slice(6))))return {sourceSystem:"haina",entryId:id};
 if(paperId(id))return {sourceSystem:"assertion",entryId:id};
}
function hainaEntryUrl(id:string){
 // The public, per-record locator used by the Haina catalogue. ID is checked before use.
 return "https://cn.zero2x.org/data-hub/portal/dataset?id="+id.slice(6)+"&lang=zh";
}
function sourceUrl(id:CatalogueIdentity,value:unknown){
 if(typeof value!=="string"||value.length>800||modelUrlLocator(value)!==value)return;
 const url=publicPage(value);
 if(!url)return;
 if(id.sourceSystem==="haina"){
  const parsed=new URL(url),expected=new URL(hainaEntryUrl(id.entryId));
  if(parsed.origin!==expected.origin||parsed.pathname!==expected.pathname||
   parsed.searchParams.getAll("id").length!==1||parsed.searchParams.get("id")!==expected.searchParams.get("id"))return;
 }
 return url;
}

function discoveryItem(item:WorkspaceDiscoveryItem):BatchItem{
 const key=item.kind+":"+item.id;
 if(item.kind==="paper"||item.catalogue?.level==="literature-index")return {key,occurrence:{kind:"literature"}};
 const subject=identity(item.id);
 if(!subject)return {key,occurrence:{kind:"unverified"}};
 const catalogue=item.catalogue;
 return {key,occurrence:{kind:"verified",identity:subject,snapshot:{
  title:boundedText(item.title,300),source:boundedText(item.source,160),sourceUrl:sourceUrl(subject,item.url),
  catalogueVersion:version(catalogue?.version),resourceType:boundedText(catalogue?.resourceType,72),
  reportedYears:years(catalogue?.reportedYears),catalogueYears:years(catalogue?.catalogueYears),
  reportedUtcWindow:utcWindow(catalogue?.reportedUtcWindow),
 }}};
}

/** Query-catalogue returns original rows and an exact batch membership list.
 * Ignore adjacent cached Haina records and never lift terms out of its prose. */
function queryBatch(receipt:Extract<RuntimeActionReceipt,{capability:"query_catalogue"}>,conversationId:string){
 const result=receipt.result?.catalogue,batch=result?.resultBatch;
 if(!batch||batch.kind!=="catalogue"||batch.taskId!==receipt.operationId||batch.conversationId!==conversationId||
  !validId(batch.batchId)||!Array.isArray(batch.itemIds)||batch.itemIds.length>20)return;
 const haina=new Map((Array.isArray(result.hainaRecords)?result.hainaRecords:[]).filter(validHainaRecord).map(record=>["haina:"+record.id,record]));
 const papers=new Map((Array.isArray(result.paperRecords)?result.paperRecords:[]).filter(validPaperRecord)
  .filter(paper=>!paper.catalogSummary).map(paper=>[paper.id,paper]));
 const savedReferences=result.answerNotes?.references;
 const references=new Map((Array.isArray(savedReferences)?savedReferences:[]).flatMap(ref=>
  ref?.kind==="asset"&&ref.evidenceLevel==="catalogue-record"?[[ref.id,ref] as const]:[]));
 const items=[...new Set(batch.itemIds)].flatMap((id):BatchItem[]=>{
  if(typeof id!=="string")return [];
  const subject=identity(id);
  const key="dataset:"+id;
  if(!subject)return [{key,occurrence:{kind:"unverified"}}];
  if(subject.sourceSystem==="haina"){
   const record=haina.get(id),reference=references.get(id);
   if(!record&&!reference)return [{key,occurrence:{kind:"unverified"}}];
   const snapshot:CatalogueFactSnapshot=record?{title:boundedText(record.name,300),source:boundedText(record.source||record.provider,160),
    sourceUrl:hainaEntryUrl(id),catalogueVersion:version(record.version)}:
    {title:boundedText(reference?.title,300),source:boundedText(reference?.source,160),sourceUrl:hainaEntryUrl(id)};
   return [{key,occurrence:{kind:"verified",identity:subject,snapshot}}];
  }
  const paper=papers.get(id);
  if(!paper)return [{key,occurrence:{kind:"unverified"}}];
  if(paper.assertionCatalogKind!=="metadata-only")return [{key,occurrence:{kind:"literature"}}];
  const {need}=paper,tab=need.tabs.find(tab=>tab.kind==="table"&&tab.label==="数据集时空元数据");
  const row=tab?.rows?.filter(row=>Array.isArray(row)&&row[0]==="数据集版次");
  const snapshot:CatalogueFactSnapshot={title:boundedText(need.product,300),source:boundedText(need.source,160),sourceUrl:sourceUrl(subject,need.url),
   catalogueVersion:row?.length===1?version(row[0][1]):undefined,resourceType:boundedText(need.type,72),
   reportedYears:years(need.profile?.years),catalogueYears:years(need.profile?.catalogYears),reportedUtcWindow:utcWindow(need.profile?.utcWindow)};
  return [{key,occurrence:{kind:"verified",identity:subject,snapshot}}];
 });
 return {batchId:batch.batchId,items};
}

export function readBoundCataloguePriorInput(input:RuntimeActionAdapterInput,row:RuntimeActionPriorCall){
 if(Number.isSafeInteger(row.phase)&&row.phase>=0&&row.phase<input.phase&&object(row.input)&&
  row.input.phase===row.phase&&isDeepStrictEqual(row.input.binding,input.binding))return row.input;
}

function snapshots(input:RuntimeActionAdapterInput){
 const batches=new Map<string,Map<string,Occurrence[]>>();
 function add(operationId:string,batchId:string,items:BatchItem[]){
  // Operation identity and batch identity are independent. A reread of an
  // original batch is not a new acquisition.
  const key=JSON.stringify([operationId,batchId]);
  const found=batches.get(key)??new Map<string,Occurrence[]>();
  for(const {key,occurrence} of items){
   const represented=found.get(key)??[];
   if(!represented.some(value=>JSON.stringify(value)===JSON.stringify(occurrence)))represented.push(occurrence);
   found.set(key,represented);
  }
  batches.set(key,found);
 }
 function addDiscovery(operationId:string,result:WorkspaceDiscoveryResult){
  add(operationId,result.batchId,result.items.map(discoveryItem));
 }
 function read(receipts:unknown){
  if(!Array.isArray(receipts))return;
  for(const receipt of receipts as RuntimeActionReceipt[]){
   if(!receipt||!validId(receipt.operationId)||!validId(receipt.stepId)||!["complete","failed","cancelled"].includes(receipt.status))continue;
   if(receipt.capability==="find_materials"){
    const result=readWorkspaceDiscoveryResult(receipt.result);
    if(result)addDiscovery(receipt.operationId,result);
   }else if(receipt.capability==="query_catalogue"){
    const result=queryBatch(receipt,input.binding.conversationId);
    if(result)add(receipt.operationId,result.batchId,result.items);
   }
  }
 }
 read(input.receipts);
 read(input.requestedReceipts);
 read(input.catalogueReceipts);
 const authorized=input.context.body?.serverExecutorInput;
 authorized?.materials?.forEach((material,index)=>{
  const binding=authorized.materialContexts?.[index],result=readWorkspaceDiscoveryResult(material);
  if(result&&validId(binding?.operationId)&&(!binding.batchId||binding.batchId===result.batchId))addDiscovery(binding.operationId,result);
 });
 for(const row of input.prior.slice().reverse()){
  const saved=readBoundCataloguePriorInput(input,row);
  if(!saved)continue;
  read(saved.receipts);
  read(saved.requestedReceipts);
  read(saved.catalogueReceipts);
 }
 return batches;
}

/** V8's counts describe the authority available to this decision. The
 * bounded displayed rows are a projection of all counted entries. */
export function projectCatalogueFacts(input:RuntimeActionAdapterInput):CatalogueFacts|undefined{
 if(!["flash-structured.v8","flash-structured.v9",...branchResearchRevisions].includes(input.binding.adapter.revision))return;
 const batches=snapshots(input);
 if(!batches.size)return;
 const subjects=new Map<string,{identity:CatalogueIdentity;sourceReceipt:{operationId:string;batchId:string};snapshots:Map<string,CatalogueFactSnapshot>}>();
 const counts:CatalogueFacts["counts"]={batches:batches.size,occurrences:0,distinctEntries:0,entriesWithMissingVersion:0,
  entriesWithVersionConflict:0,unverifiedOccurrences:0,literatureOccurrences:0};
 for(const [batchKey,batch] of batches)for(const occurrences of batch.values()){
  if(occurrences.every(item=>item.kind==="literature")){counts.literatureOccurrences++;continue;}
  counts.occurrences++;
  const verified=occurrences.filter(item=>item.kind==="verified");
  if(verified.length===0||occurrences.some(item=>item.kind==="literature")){counts.unverifiedOccurrences++;continue;}
  for(const item of verified){
   const key=JSON.stringify([item.identity.sourceSystem,item.identity.entryId]);
   const [operationId,batchId]=JSON.parse(batchKey) as [string,string];
   const subject=subjects.get(key)??{identity:item.identity,sourceReceipt:{operationId,batchId},snapshots:new Map<string,CatalogueFactSnapshot>()};
   const snapshotKey=JSON.stringify(item.snapshot);
   if(!subject.snapshots.has(snapshotKey))subject.snapshots.set(snapshotKey,supportsBranchResearch(input.binding.adapter.revision)?
    {...item.snapshot,sourceReceipt:{operationId,batchId}}:item.snapshot);
   subjects.set(key,subject);
  }
 }
 counts.distinctEntries=subjects.size;
 const entries:CatalogueFactEntry[]=[];
 let bytes=0;
 for(const {identity,sourceReceipt,snapshots} of subjects.values()){
  const variants=[...snapshots.values()];
  const versions=new Set(variants.flatMap(value=>value.catalogueVersion?[value.catalogueVersion]:[]));
  const missing=variants.some(value=>!value.catalogueVersion);
  if(missing)counts.entriesWithMissingVersion++;
  if(versions.size>1)counts.entriesWithVersionConflict++;
  const versionStatus=versions.size>1?"conflict":versions.size===0?"missing":missing?"incomplete":"recorded";
  const common=Object.fromEntries(snapshotFields.flatMap(field=>{
   const value=variants[0][field];
   return value!==undefined&&variants.every(item=>JSON.stringify(item[field])===JSON.stringify(value))?[[field,value]]:[];
  })) as CatalogueFactSnapshot;
  const entry:CatalogueFactEntry={ref:entries.length+1,...identity,versionStatus,...common,
   ...(supportsBranchResearch(input.binding.adapter.revision)&&variants.length===1?{sourceReceipt}:{}),
   ...(variants.length>1?{variants:variants.slice(0,variantLimit)}:{}),
   ...(variants.length>variantLimit?{omittedVariants:variants.length-variantLimit}:{})};
  const size=Buffer.byteLength(JSON.stringify(entry),"utf8")+1;
  if(entries.length<entryLimit&&bytes+size<=entryByteLimit){entries.push(entry);bytes+=size;}
 }
 return {counts,entries,omittedEntries:subjects.size-entries.length};
}
