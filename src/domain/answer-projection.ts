import type {ResearchObjectRef} from "./research-object";
import type {AnswerReference,WebHit} from "./types";
import type {WorkspaceDiscoveryItem} from "./workspace-discovery";
import type {ResearchRecord} from "./runtime-client";
import {discoverySourceNames} from "./discovery-source-policy";
import {validPaperRecord,type PaperRecord} from "./paper-record";
import {workspaceCollectionRevision as digest} from "./workspace-collection-action";
import {workspaceIdPattern} from "./workspace-research-state";
import {readWorkspaceDiscoveryBatches,readWorkspaceDiscoveryCitation,readWorkspaceDiscoveryResult} from "./workspace-discovery";
import {savedDiscoveryCatalogue} from "./answer-discovery-source";
import {hasReadWebExcerpt,webUrl} from "./web-preview";

export type CatalogueRead={operationId:string;batchId:string;receiptVersion:string;version:string};
export type AnswerOrigin=Pick<ResearchRecord,"catalogueRead"|"id"|"conversationId"|"turnId"|"result"|"researchDelivery">&{question?:string};
export type AnswerPosition={start:number;end:number;citationNumber:number};
export type AnswerAnchor=AnswerPosition&{target:ResearchObjectRef};
export type PaperCountPoint={label:string;value:number;sourceVersion:string;citationNumber:number;target:ResearchObjectRef};
export type PaperCountChart={
 kind:"cited-paper-counts";version:string;questionVersion:string;batchId:string;unit:"篇";title:"本轮引用资料各自关联论文数";points:PaperCountPoint[];
};
export type AnswerProjection={schema:1;runId:string;turnId:string;version:string;anchors:AnswerAnchor[];charts?:PaperCountChart[]};
const id=(value:unknown):value is string=>typeof value==="string"&&workspaceIdPattern.test(value);

/** Whole-request templates only. In particular a word in a larger question is not a request. */
export function asksForCitedPaperCounts(question:string|undefined){
 if(!question)return false;
 return /^(?:请)?(?:检索“[^“”\r\n]{1,100}”相关资料，(?:并)?)?(?:逐项)?(?:对比|比较|对照)本轮引用(?:的)?资料各自关联的论文数[。？?]?$/u.test(question.trim());
}

/** The counts describe individual published records, not a deduplicated total. */
function paperCounts(record:AnswerOrigin,anchors:AnswerAnchor[],papers:Map<number,PaperRecord>,questionVersion:string):PaperCountChart|undefined{
 if(!asksForCitedPaperCounts(record.question)||questionVersion!==digest(record.question))return;
 const batch=record.result.resultBatch;
 if(batch?.kind!=="research"||batch.status!=="complete"||papers.size<2||new Set(batch.itemIds).size!==batch.itemIds.length)return;
 const channel=batch.channels.filter(c=>c.source===discoverySourceNames.paper);
 if(channel.length!==1||channel[0].status!=="done"||channel[0].count!==batch.itemIds.filter(item=>item.startsWith("earthnano:")).length)return;
 const keys=new Set<string>(),labels=new Set<string>(),byId=new Map<string,PaperCountPoint>();
 for(const {citationNumber,target} of anchors){
  const paper=papers.get(citationNumber);
  if(!paper)return;
  const {id:sourceVersion,dsKey,papers:value,need:{product:label,datasetId}}=paper;
  if(byId.get(sourceVersion)?.citationNumber===citationNumber)continue;
  if(datasetId!==dsKey||!dsKey.trim()||dsKey!==dsKey.trim()||keys.has(dsKey.toLowerCase())||
     !label.trim()||labels.has(label.trim())||!Number.isSafeInteger(value)||value<1||
     paper.need.source!=="文献资料"||byId.has(sourceVersion))return;
  keys.add(dsKey.toLowerCase());labels.add(label.trim());
  byId.set(sourceVersion,{label,value,sourceVersion,citationNumber,target});
 }
 const points=batch.itemIds.flatMap(item=>byId.get(item)??[]);
 if(points.length!==papers.size)return;
 return {kind:"cited-paper-counts",version:digest(["cited-paper-counts",questionVersion,batch.batchId,points]),questionVersion,batchId:batch.batchId,
   title:"本轮引用资料各自关联论文数",unit:"篇",points};
}

function receiptFor(record:AnswerOrigin,operationId:string,building:boolean){
 const matches=record.result.runtimeActionReceipts?.filter(r=>r.operationId===operationId);
 if(matches?.length!==1||!id(operationId)||!id(matches[0].stepId)||matches[0].status!=="complete"||matches[0].humanResponse)return;
 const receipt=matches[0];
 if(!building||record.researchDelivery){
  const refs=record.researchDelivery?.receipts.filter(r=>r.operationId===operationId);
  if(refs?.length!==1||refs[0].stepId!==receipt.stepId||refs[0].capability!==receipt.capability||refs[0].status!==receipt.status)return;
 }
 return receipt;
}

// Standalone catalogue operations are recorded directly. In an executor answer the
// original operation must also be among the sealed delivery receipts.
function originalWebSource(record:AnswerOrigin,n:number,building:boolean){
 const {result,id:runId,turnId}=record,ref=result.answerNotes?.references?.[n-1];
 if(ref?.kind!=="web"||!webUrl(ref.url)||!ref.title)return;
 const facts=result.answerReferenceFacts?.filter(f=>f.citationNumber===n)??[];
 if(ref.catalogueOrigin!==undefined){
  if(facts.length||ref.sourceChannel==="web")return;
  const origin=readWorkspaceDiscoveryCitation(ref.catalogueOrigin);
  if(!origin)return;
  const batches=readWorkspaceDiscoveryBatches(result).filter(b=>b.operationId===origin.operationId);
  if(batches.length!==1)return;
  const {operationId,...batch}=batches[0];
  if(batch.batchId!==origin.batchId||!batch.complete||batch.truncated)return;
  const items=batch.items.filter(i=>i.id===origin.itemId);
  if(items.length!==1||items[0].title!==ref.title||items[0].url!==ref.url||!items[0].catalogue||
    items[0].catalogue.access==="restricted")return;
  if(result.runtimeActionReceipts!==undefined||result.workspaceDiscoveries!==undefined){
   const receipt=receiptFor(record,operationId,building);
   if(receipt?.capability!=="find_materials"||!receipt.result||digest(readWorkspaceDiscoveryResult(receipt.result)??null)!==digest(batch))return;
   return {kind:"catalogue" as const,binding:[ref,operationId,receipt.stepId,batch],item:items[0],operationId,stepId:receipt.stepId,batchId:batch.batchId};
  }
  if(result.workspaceDiscovery?.operationId!==operationId||record.researchDelivery)return;
  return {kind:"catalogue" as const,binding:[ref,operationId,batch],item:items[0],operationId,batchId:batch.batchId};
 }
 if(facts.length!==1)return;
 const [fact]=facts,origin=fact.workspaceWebReceipt;
 if(!origin||fact.origin||fact.batch||fact.datasetMetadata||fact.publishedVersion!==undefined||fact.sourceRunId!==runId||fact.sourceTurnId!==turnId||
    fact.number!==n||ref.sourceChannel!=="web"||digest(fact.reference)!==digest(ref))return;
 const receipt=receiptFor(record,origin.operationId,building);
 if(!receipt||receipt.stepId!==origin.stepId)return;
 const web=receipt.capability==="research_web"?receipt.result:receipt.capability==="find_materials"?receipt.result?.webResearch:undefined;
 if(!web)return;
 const matches=web.searches.flatMap(run=>(run.status==="done"||run.status==="partial")?
    run.hits.filter(hit=>hit.url===ref.url&&hit.title===ref.title).map(hit=>({hit,run})):[]);
 if(matches.length!==1)return;
 const [{hit,run}]=matches;
 if(fact.savedSource!==undefined){
  if(!(receipt.capability==="find_materials"?run.kind==="source-read":web.mode==="read")||
     !hasReadWebExcerpt(hit)||!hit.stage||hit.previousRead||digest(fact.savedSource)!==digest(hit))return;
 }else if(hasReadWebExcerpt(hit))return;
 const identity={binding:[ref,fact,receipt.capability,web.mode,run.kind,hit],operationId:origin.operationId,stepId:origin.stepId};
 return fact.savedSource?{...identity,kind:"web" as const,savedSource:fact.savedSource}:{...identity,kind:"search" as const};
}

/** Batch evidence is already in this authorized result. A reference alone never grants a read. */
export type AnswerSource={target:ResearchObjectRef;sourceVersion:string;reference:AnswerReference;
 operationId?:string;stepId?:string;batchId?:string}&(
 |{kind:"catalogue";item:WorkspaceDiscoveryItem}
 |{kind:"web";savedSource:WebHit}
 |{kind:"search"}
 |{kind:"paper";paper:PaperRecord}
);
function source(record:AnswerOrigin,n:number,building:boolean){
 const {id:runId,turnId,conversationId,result}=record,batch=result.resultBatch,ref=result.answerNotes?.references?.[n-1];
 if(ref?.kind==="web"&&(ref.catalogueOrigin!==undefined||result.answerReferenceFacts?.some(f=>f.citationNumber===n)))
  return originalWebSource(record,n,building);
 if(!batch||batch.taskId!==runId||batch.turnId!==turnId||batch.conversationId!==conversationId||!id(batch.batchId)||
    batch.status!=="complete"||!["research","catalogue"].includes(batch.kind)||!Array.isArray(batch.itemIds)||
    !ref?.title||result.answerReferenceFacts?.some(f=>f.citationNumber===n))return;
 if(ref.kind==="asset"){
  if(ref.observationEvidence||ref.evidenceLevel==="observation-file"||batch.itemIds.filter(item=>item===ref.id).length!==1)return;
  const papers=result.paperRecords?.filter(p=>p.id===ref.id);
  if(papers?.length!==1)return;
  const paper=papers[0];
  if(!validPaperRecord(paper)||paper.catalogSummary||paper.assertionCatalogKind==="metadata-only"||
     paper.need.datasetId!==undefined&&paper.need.datasetId!==paper.dsKey||ref.source!==paper.need.source||
     (ref.title!==paper.need.product&&ref.title!==paper.paperTitle))return;
  return {kind:"paper" as const,binding:[batch,ref,paper],paper,batchId:batch.batchId};
 }
 if(ref.kind!=="web"||ref.catalogueOrigin||!webUrl(ref.url)||batch.kind!=="research"||
    batch.itemIds.filter(item=>item==="web:"+ref.url).length!==1)return;
 const hits=result.answerNotes?.webSources?.filter(h=>h.url===ref.url);
 if(hits?.length!==1||hits[0].title!==ref.title||hits[0].previousRead||!hits[0].stage||!hasReadWebExcerpt(hits[0]))return;
 const reads=result.answerNotes?.searches?.flatMap(run=>run.kind==="source-read"&&run.status==="done"?
   run.hits.filter(hit=>hit.url===ref.url&&hit.title===ref.title&&hit.pageExcerpt===hits[0].pageExcerpt&&hit.stage===hits[0].stage&&hit.readAt===hits[0].readAt&&hit.version===hits[0].version&&hit.doi===hits[0].doi):[]);
 if(reads?.length!==1)return;
 return {kind:"web" as const,binding:[batch,ref,hits[0],reads[0]],savedSource:hits[0],batchId:batch.batchId};
}

/** Inputs are producer positions, never a scan of saved Markdown. */
function project(record:AnswerOrigin,positions:readonly AnswerPosition[],building:boolean,allowCounts:boolean):AnswerProjection|undefined {
 const {id:runId,turnId,conversationId,result,researchDelivery}=record;
 if(result?.answerProjectionInvalid||typeof result?.message!=="string"||!id(runId)||!id(turnId)||!id(conversationId)||!result?.message||result.answerDelivery||result.clarification||
    result.questionCheck||result.clarificationPrompt||!Array.isArray(positions)||!positions.length||positions.length>4096)return;
 const version=digest([runId,turnId,result.message]);
 if(researchDelivery&&(researchDelivery.schema!==1||researchDelivery.version!==version))return;
 const anchors:AnswerAnchor[]=[],papers=new Map<number,PaperRecord>(),targets=new Map<number,ResearchObjectRef|null>();
 const occurrences=new Map<number,[number,number][]>();
 for(const {start,end,citationNumber} of positions){
  const spans=occurrences.get(citationNumber)??[];spans.push([start,end]);occurrences.set(citationNumber,spans);
 }
 let previous=0;
 for(const {start,end,citationNumber} of positions){
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||!Number.isSafeInteger(citationNumber)||
     citationNumber<1||start<previous||end<=start||end>result.message.length||
     result.message.slice(start,end)!=="〔"+citationNumber+"〕")return;
  previous=end;
  if(!targets.has(citationNumber)){
   const evidence=source(record,citationNumber,building);
   const target:ResearchObjectRef|null=evidence?{kind:"citation",objectId:runId+"/"+citationNumber,
    version:digest([conversationId,version,citationNumber,occurrences.get(citationNumber),evidence.binding])}:null;
   targets.set(citationNumber,target);
   if(target&&evidence?.kind==="paper")papers.set(citationNumber,evidence.paper);
  }
  const target=targets.get(citationNumber);
  if(target)anchors.push({start,end,citationNumber,target});
 }
 const questionVersion=building?(asksForCitedPaperCounts(record.question)?digest(record.question):undefined):result.answerProjection?.charts?.[0].questionVersion;
 const chart=allowCounts&&questionVersion&&anchors.length===positions.length?paperCounts(record,anchors,papers,questionVersion):undefined;
 if(anchors.length)return {schema:1,runId,turnId,version,anchors,...(chart?{charts:[chart]}:{})};
}

export function projectAnswerPositions(record:AnswerOrigin,positions:readonly AnswerPosition[],allowCounts=false){
 if(record.result.answerProjection!==undefined)return;
 try{return project(record,positions,true,allowCounts);}catch{return undefined;}
}

/** Revalidate a saved projection. No fallback generation on missing or stale records. */
export function readAnswerProjection(record:AnswerOrigin):AnswerProjection|undefined {
 try{
  const saved=record.result.answerProjection;
  if(saved?.schema!==1)return;
  const checked=project(record,saved.anchors,false,saved.charts!==undefined);
  if(checked&&digest(checked)===digest(saved))return checked;
 }catch{/* Malformed optional content never invalidates the original answer. */}
}

/** A legacy grant is reconstructed only by the authorized record route. Its
 * digest covers the whole saved batch, not just a possibly shared URL. */
export function catalogueReadVersion(record:AnswerOrigin,receiptVersion:string){
 const {id,turnId,conversationId,result}=record;
 return digest(["catalogue-read-v1",id,turnId,conversationId,record.question,result.message,receiptVersion,
   result.answerNotes?.references,readWorkspaceDiscoveryBatches(result)]);
}
function legacyCatalogue(record:AnswerOrigin,n:number,reference:AnswerReference):AnswerSource|undefined{
 const {catalogueRead:proof,result,researchDelivery,id:runId,turnId}=record;
 if(!proof||!id(proof.operationId)||!id(proof.batchId)||!/^[a-f0-9]{64}$/u.test(proof.receiptVersion)||
    !record.question||proof.version!==catalogueReadVersion(record,proof.receiptVersion)||researchDelivery!==undefined||
    Object.hasOwn(result,"answerProjection")||Object.hasOwn(result,"answerProjectionInvalid")||reference.kind!=="web"||
    Object.hasOwn(reference,"catalogueOrigin")||reference.sourceChannel==="web"||result.resultBatch!==undefined||
    result.runtimeActionReceipts!==undefined||result.answerReferenceFacts!==undefined||result.catalogueSource!==undefined||
    result.catalogueResults!==undefined||result.workspaceDiscovery&&result.workspaceDiscoveries)return;
 const url=webUrl(reference.url)?.href;
 const same=(hit:{url:string})=>webUrl(hit.url)?.href===url;
 if(!url||result.answerNotes?.references?.filter(r=>r.kind==="web"&&same(r)).length!==1||
    result.answerNotes?.references?.some(r=>r.kind==="web"&&Object.hasOwn(r,"catalogueOrigin"))||
    result.answerNotes?.searches?.some(r=>r.hits.some(same))||result.runTrace?.searches?.some(r=>r.hits.some(same))||
    result.conversationEvidence?.some(same))return;
 const workspaceDiscoveries=readWorkspaceDiscoveryBatches(result);
 if(workspaceDiscoveries.length!==1)return;
 const saved=savedDiscoveryCatalogue(reference,{role:"assistant",id:runId,replyTo:turnId,text:result.message,time:0,
  workspaceDiscoveries,answerNotes:result.answerNotes},n);
 if(!saved)return;
 const {item,batch}=saved,edition=item.catalogue.version;
 if(!batch.complete||batch.truncated||batch.operationId!==proof.operationId||batch.batchId!==proof.batchId||
    batch.items.filter(row=>row.id===item.id||row.url&&webUrl(row.url)?.href===url).length!==1||
    item.catalogue.access==="restricted"||!edition||edition.trim()!==edition||
    /^(?:unknown|unverified|unspecified|none|null|n\/a|未知|未核|未提供|版本未知|[-—]+)$/iu.test(edition))return;
 // A standalone discovery reply may carry the item's own catalogue snippet.
 // Do not borrow a search or read from another operation at the same address.
 const hits=result.answerNotes?.webSources?.filter(same)??[];
 if(hits.length>1||hits.some(hit=>hit.title!==item.title||hit.pageExcerpt!==undefined||hit.previousRead||
   hit.readAt!==undefined||hit.snippet!==(item.excerpt??"")||hit.stage!==undefined&&hit.stage!=="search-snippet"))return;
 const sourceVersion=digest([proof.version,n,reference,item]);
 return {kind:"catalogue",reference,item,operationId:proof.operationId,batchId:proof.batchId,sourceVersion,
   target:{kind:"citation",objectId:runId+"/"+n,version:sourceVersion}};
}

/** Resolve one currently readable original. Never join an unrelated excerpt by URL. */
export function readAnswerSource(record:AnswerOrigin,n:number):AnswerSource|undefined{
 try{
  const {id:runId,turnId,conversationId,result,researchDelivery}=record;
  if(!id(runId)||!id(turnId)||!id(conversationId)||!Number.isSafeInteger(n)||n<1||!result?.message)return;
  const reference=result.answerNotes?.references?.[n-1];
  if(!reference||result.answerProjectionInvalid)return;
  if(record.catalogueRead!==undefined)return legacyCatalogue(record,n,reference);
  const version=digest([runId,turnId,result.message]);
  const projection=readAnswerProjection(record);
  if(result.answerProjection!==undefined&&!projection)return;
  const anchor=projection?.anchors.find(a=>a.citationNumber===n);
  const evidence=source(record,n,false);
  if(!evidence||!anchor&&(!("operationId" in evidence)||researchDelivery?.schema!==1||researchDelivery.version!==version))return;
  const {binding,...detail}=evidence;
  const sourceVersion=evidence.kind==="paper"?evidence.paper.id:digest([runId,turnId,conversationId,version,n,binding]);
  const target:ResearchObjectRef=anchor?.target??{kind:"citation",objectId:runId+"/"+n,version:sourceVersion};
  return {reference,target,sourceVersion,...detail};
 }catch{return undefined;}
}
