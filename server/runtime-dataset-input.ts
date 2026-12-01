import {createHash} from "node:crypto";
import {assets,type Asset} from "../src/domain/datasets";
import type {ScopeItem} from "../src/domain/question-scope";
import {paperId,validPaperRecord,type PaperRecord} from "../src/domain/paper-record";
import {literatureText} from "../src/domain/literature-label";
import type {WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import type {AnswerReference,DatasetMetadataFact,SourceProfile} from "../src/domain/types";
import {validHainaRecord} from "../src/domain/haina-record";
import {AgUiInputError} from "./ag-ui-input";
import {queryPapers} from "./discovery-a2a-client";
import {readGridHainaRecords} from "./runtime-turn-haina";
import {modelSafeValue} from "./model-context-safety";

type DatasetAttachment=Extract<ScopeItem,{kind:"dataset"}>;
/** A frozen published metadata receipt, not file-read or observation authority. */
export type RuntimeDatasetFact=DatasetMetadataFact;
type Candidate=Omit<RuntimeDatasetFact,"contentDigest"|"boundBatches">;
const text=(value:string|undefined,max=4000)=>(value??"").slice(0,max);
const limitation="仅核对已发布目录元数据；未读取原文件、在线原文或实际观测，也未授予下载、地图绘制或研究范围变更权限。";
function profileMetadata(profile:SourceProfile|undefined){
 return profile?{role:profile.role,spatial:profile.spatial,coverage:text(profile.coverage,2000),
  access:text(profile.access,1000),limitation:text(profile.limitation,2000),years:profile.years,catalogYears:profile.catalogYears}:undefined;
}
function localCandidate(asset:Asset):Candidate{
 return {id:asset.id,title:asset.title,source:asset.source,publishedVersion:asset.version??null,origin:"published-local",evidenceLevel:"catalogue-record",
  description:text(asset.description),metadata:{productId:asset.productId??asset.datasetId,type:asset.type,url:asset.url??null,
   status:asset.status,profile:profileMetadata(asset.profile),holding:asset.holding},limitation};
}
// Snapshot only the source-built public catalogue before workers register any
// turn-local papers, Haina records or observations in the shared UI registry.
const publishedLocal=new Map(assets.filter(asset=>asset.origins.includes("public")&&
 !asset.origins.some(origin=>["haina","paper","constellation"].includes(origin))&&asset.kind!=="requirement")
 .map(asset=>[asset.id,modelSafeValue(localCandidate(asset))]));
const fail=(status:404|409|422|503,code:string,message:string):never=>{throw new AgUiInputError(message,status,code);};
function missing():never{return fail(404,"EXECUTOR_DATASET_NOT_FOUND","无法核对所选数据集的已发布身份，请重新打开原资料后引用。");}
function stale():never{return fail(409,"EXECUTOR_DATASET_CHANGED","所选数据集的身份或显示版次已变化，请重新打开资料后引用。");}
function checkDisplay(item:DatasetAttachment,candidate:Candidate){
 // Browser text is only a stale-display hint. Never use it as material content.
 if(item.title!==candidate.title||item.source!==candidate.source||item.version!==candidate.publishedVersion)stale();
}
function paperCandidate(record:PaperRecord):Candidate{
 return {id:record.id,title:literatureText(record.need.product),source:literatureText(record.need.source),publishedVersion:null,
  origin:"published-paper",evidenceLevel:"catalogue-record",description:text(literatureText(record.need.detail)),
  metadata:{recordId:record.id,datasetId:record.dsKey,type:record.need.type,status:record.need.status,
   profile:profileMetadata(record.need.profile),assertionCatalogKind:record.assertionCatalogKind??"metadata-with-usage",papers:record.papers},limitation};
}
export function datasetFactReference(fact:RuntimeDatasetFact):Extract<AnswerReference,{kind:"asset"}>{
 return {kind:"asset",id:fact.id,title:fact.title,source:fact.source,sourceChannel:fact.origin==="published-paper"?"assertion":"local",evidenceLevel:"catalogue-record"};
}

export async function bindRuntimeDatasets(attachments:readonly DatasetAttachment[],options:{
 signal?:AbortSignal;authorizedMaterials?:WorkspaceDiscoveryResult[];restrictToAuthorizedBatch?:boolean;
 readHaina?:typeof readGridHainaRecords;readPapers?:(ids:string[],signal:AbortSignal)=>Promise<PaperRecord[]>;
}={}):Promise<RuntimeDatasetFact[]>{
 if(!attachments.length)return [];
 if(attachments.length>10||new Set(attachments.map(item=>item.id)).size!==attachments.length)
  fail(422,"EXECUTOR_DATASET_INPUT_INVALID","每轮最多引用十个不同数据集。");
 const signal=options.signal??AbortSignal.timeout(12000),facts:RuntimeDatasetFact[]=[];
 const allowed=options.authorizedMaterials??[];
 for(const item of attachments){
  signal.throwIfAborted();
  const matchingBatches=allowed.filter(batch=>batch.items.some(entry=>entry.id===item.id));
  // A content-addressed paper ID pins the full published record. Older batches
  // that carry a stable dataset ID alone do not attest any catalogue edition.
  const editionBatches=paperId(item.id)?matchingBatches.filter(batch=>batch.items.some(entry=>entry.kind==="paper"&&entry.id===item.id)):[];
  if(options.restrictToAuthorizedBatch){
   if(!matchingBatches.length)missing();
   if(!editionBatches.length)fail(409,"EXECUTOR_DATASET_BATCH_VERSION_UNCONFIRMED","原批次只保存了资料编号，无法确认该版次。请从发布目录重新引用。");
  }
  let candidate:Candidate|undefined=publishedLocal.get(item.id);
  try{
   if(/^haina:[1-9][0-9]*$/.test(item.id)){
    if(!item.version?.trim())fail(422,"EXECUTOR_DATASET_VERSION_UNCONFIRMED","原海纳显示版次尚未核对，请重新打开数据集后引用。");
    const material=await (options.readHaina??readGridHainaRecords)([item.id],signal,{requireComplete:true});
    const records=material.hainaRecords;
    if(!records||records.length!==1||!validHainaRecord(records[0])||"haina:"+records[0].id!==item.id||!material.hainaCatalog?.synced)missing();
    const record=records[0],catalog=material.hainaCatalog!;
    if(!record.version.trim())fail(422,"EXECUTOR_DATASET_VERSION_UNCONFIRMED","海纳发布记录未提供可核对版次。");
    candidate={id:item.id,title:record.name,source:record.source||record.provider||"海纳",publishedVersion:record.version,
     origin:"published-haina",evidenceLevel:"catalogue-record",description:text(record.description),
     metadata:{provider:text(record.provider,500),license:text(record.license,1000),access:text(record.access,200),labels:record.labels.slice(0,24).map(label=>({group:text(label.group,100),name:text(label.name,300)})),sourceIdentifier:text(record.sourceIdentifier,500),
      updateTime:record.updateTime,createTime:record.createTime},publication:{synced:catalog.synced,endpoint:catalog.endpoint},limitation};
   }else if(paperId(item.id)){
    const records=await (options.readPapers??((ids,s)=>queryPapers({operation:"records",ids},s)))([item.id],signal);
    if(records.length!==1||records[0].id!==item.id||!validPaperRecord(records[0])||records[0].catalogSummary)missing();
    candidate=paperCandidate(records[0]);
   }
  }catch(error){
   signal.throwIfAborted();
   if(error instanceof AgUiInputError)throw error;
   fail(503,"EXECUTOR_DATASET_UNAVAILABLE","数据集原发布记录暂时无法核对，本轮未读取其他来源。");
  }
  signal.throwIfAborted();
  if(!candidate)missing();
  checkDisplay(item,candidate);
  const frozen=modelSafeValue(candidate);
  facts.push({...frozen,contentDigest:createHash("sha256").update(JSON.stringify(frozen)).digest("hex"),...(editionBatches.length?{boundBatches:editionBatches.map(batch=>batch.batchId)}:{})});
 }
 return facts;
}
