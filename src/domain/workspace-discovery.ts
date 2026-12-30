import {workspaceIdPattern} from "./workspace-research-state";
import type {RemoteStop} from "./runtime-status";
import {readResearchReceiptChannels,readResearchReceiptDiagnostic,type ResearchReceiptChannel,type ResearchReceiptDiagnostic} from "./research-receipt";

export const workspaceDiscoveryAccessHeader="X-OneEarth-Operation-Key";
export const workspaceDiscoveryKeyPattern=/^[a-f0-9]{64}$/u;

export type WorkspaceDiscoveryAction={
  kind:"discover-materials";
  actionId:string;
  expectedRevision:number;
  query:string;
};
export type WorkspaceDiscoveryReference={operationId:string;batchId:string;accessKey:string};
export type WorkspaceDiscoveryRunReference={runId:string;accessKey:string};
export type WorkspaceDiscoveryAccepted={operationId:string;actionId:string;conversationId:string;status:"queued"};
export type WorkspaceDiscoveryCatalogue = {
  level: "catalogue-metadata" | "literature-index";
  access?: "public" | "restricted";
  description?: string;
  descriptionExcerpt?: true;
  version?: string;
  resourceType?: string;
  studyVariables?: string;
  reportedCoverage?: string;
  // A named data product used by a paper is distinct from the paper itself.
  datasetTitle?: string;
  datasetDoi?: string;
  publisher?: string;
  license?: string;
  fileSize?: string;
  reportedYears?: [number, number | null];
  catalogueYears?: [number, number | null];
  reportedUtcWindow?: [number, number];
};
export type WorkspaceDiscoveryChannel = ResearchReceiptChannel;
export type WorkspaceDiscoveryItem={kind:"paper"|"dataset";id:string;title:string;source:string;url?:string;excerpt?:string;catalogue?:WorkspaceDiscoveryCatalogue};
export type WorkspaceDiscoveryResult={batchId:string;query:string;items:WorkspaceDiscoveryItem[];complete:boolean;limitation?:string;
  receiptVersion?:1;channels?:WorkspaceDiscoveryChannel[];diagnostic?:ResearchReceiptDiagnostic;truncated?:true};
export type WorkspaceDiscoveryBatch=WorkspaceDiscoveryResult&{operationId:string};
export type WorkspaceDiscoveryCitation={operationId:string;batchId:string;itemId:string};
export type WorkspaceDiscoveryView=Omit<WorkspaceDiscoveryAccepted,"status">&{
  version:1;
  status:"queued"|"running"|"waiting-input"|"complete"|"failed"|"cancelled";
  query:string;
  revision:number;
  result?:WorkspaceDiscoveryResult;
  remoteStops?:RemoteStop[];
};
export type WorkspaceDiscoveryRunInventory={version:1;runId:string;conversationId:string;operations:WorkspaceDiscoveryView[]};

const object=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const id=(value:unknown):value is string=>typeof value==="string"&&workspaceIdPattern.test(value);
export const validWorkspaceDiscoveryKey=(value:unknown):value is string=>typeof value==="string"&&workspaceDiscoveryKeyPattern.test(value);
const revision=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
const text=(value:unknown,max:number):value is string=>typeof value==="string"&&value.length<=max&&!!value.trim()&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);

export function workspaceDiscoveryQuery(value:unknown){
  if(!text(value,1200))return;
  const normal=value.trim().replace(/\s+/gu," ");
  if(normal.length<=800)return normal;
}
export function hasWorkspaceDiscoveryIntent(value:unknown){
  return typeof value==="string"&&/^发现资料\s*[：:]/u.test(value.trim());
}
export function workspaceDiscoveryIntent(value:unknown){
  if(typeof value!=="string")return;
  const match=/^发现资料\s*[：:]\s*([\s\S]*)$/u.exec(value.trim());
  return match?workspaceDiscoveryQuery(match[1]):undefined;
}
export function readWorkspaceDiscoveryAction(value:unknown):WorkspaceDiscoveryAction|undefined{
  if(!object(value)||Object.keys(value).length!==4||value.kind!=="discover-materials"||!id(value.actionId)||
    !revision(value.expectedRevision))return;
  const query=workspaceDiscoveryQuery(value.query);
  if(query)return {kind:"discover-materials",actionId:value.actionId,expectedRevision:value.expectedRevision,query};
}
export function readWorkspaceDiscoveryReference(value:unknown):WorkspaceDiscoveryReference|undefined{
  if(!object(value)||Object.keys(value).length!==3||!id(value.operationId)||!id(value.batchId)||!validWorkspaceDiscoveryKey(value.accessKey))return;
  return {operationId:value.operationId,batchId:value.batchId,accessKey:value.accessKey};
}
export function readWorkspaceDiscoveryRunReference(value:unknown):WorkspaceDiscoveryRunReference|undefined{
  if(!object(value)||Object.keys(value).length!==2||!id(value.runId)||!validWorkspaceDiscoveryKey(value.accessKey))return;
  return {runId:value.runId,accessKey:value.accessKey};
}
export function readWorkspaceDiscoveryAccepted(value:unknown):WorkspaceDiscoveryAccepted|undefined{
  if(!object(value)||!id(value.operationId)||!id(value.actionId)||!id(value.conversationId)||value.status!=="queued")return;
  return {operationId:value.operationId,actionId:value.actionId,conversationId:value.conversationId,status:value.status};
}
function publicUrl(value:unknown):value is string{
  if(!text(value,1600))return false;
  try{
    const url=new URL(value);
    return (url.protocol==="https:"||url.protocol==="http:")&&!url.username&&!url.password;
  }catch{return false;}
}
export const workspaceCatalogueTextLimits = {description:320,version:64,resourceType:72,studyVariables:120,reportedCoverage:160,datasetTitle:240,datasetDoi:240,publisher:140,license:200,fileSize:48} as const;
function readCatalogue(value:unknown):WorkspaceDiscoveryCatalogue|undefined{
  if(!object(value)||(value.level!=="catalogue-metadata"&&value.level!=="literature-index"))return;
  const catalogue:WorkspaceDiscoveryCatalogue={level:value.level};
  if(value.access!==undefined){
    if(value.access!=="public"&&value.access!=="restricted")return;
    catalogue.access=value.access;
  }
  for(const key of Object.keys(workspaceCatalogueTextLimits) as (keyof typeof workspaceCatalogueTextLimits)[]){
    const field=value[key];
    if(field!==undefined){
      if(!text(field,workspaceCatalogueTextLimits[key]))return;
      catalogue[key]=field;
    }
  }
  if (catalogue.datasetDoi!==undefined &&
    (!catalogue.datasetTitle || !/^10\.\d{4,9}\/[^\s?#\p{C}]+$/u.test(catalogue.datasetDoi)))return;
  if(value.descriptionExcerpt!==undefined){
    if(value.descriptionExcerpt!==true||!catalogue.description)return;
    catalogue.descriptionExcerpt=true;
  }
  for(const key of ["reportedYears","catalogueYears"] as const){
    const field=value[key];
    if(field!==undefined){
      if(!Array.isArray(field)||field.length!==2||!Number.isSafeInteger(field[0])||
        (field[1]!==null&&(!Number.isSafeInteger(field[1])||field[0]>field[1])))return;
      catalogue[key]=[field[0],field[1]];
    }
  }
  const window=value.reportedUtcWindow;
  if(window!==undefined){
    if(!Array.isArray(window)||window.length!==2||!window.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=8.64e15)||window[0]>=window[1])return;
    catalogue.reportedUtcWindow=[window[0],window[1]];
  }
  return catalogue;
}
export function readWorkspaceDiscoveryResult(value:unknown):WorkspaceDiscoveryResult|undefined{
  if(!object(value)||!id(value.batchId)||!text(value.query,800)||typeof value.complete!=="boolean"||
    !Array.isArray(value.items)||value.items.length>24||value.limitation!==undefined&&!text(value.limitation,800))return;
  const items:WorkspaceDiscoveryItem[]=[],seen=new Set<string>();
  for(const item of value.items){
    if(!object(item)||(item.kind!=="paper"&&item.kind!=="dataset")||!text(item.id,450)||!text(item.title,300)||
      !text(item.source,160)||item.url!==undefined&&!publicUrl(item.url)||item.excerpt!==undefined&&!text(item.excerpt,800))return;
    const catalogue = item.catalogue===undefined ? undefined : readCatalogue(item.catalogue);
    if(item.catalogue!==undefined&&!catalogue)return;
    const identity=item.kind+":"+item.id;
    if(seen.has(identity))return;
    seen.add(identity);items.push({kind:item.kind,id:item.id,title:item.title,source:item.source,
      ...(typeof item.url==="string"?{url:item.url}:{}),...(typeof item.excerpt==="string"?{excerpt:item.excerpt}:{}),...(catalogue?{catalogue}:{})});
  }
  const channels=readResearchReceiptChannels(value.channels),diagnostic=readResearchReceiptDiagnostic(value.diagnostic);
  if(value.channels!==undefined&&!channels||value.diagnostic!==undefined&&!diagnostic||
    value.receiptVersion!==undefined&&value.receiptVersion!==1||value.truncated!==undefined&&value.truncated!==true)return;
  return {batchId:value.batchId,query:value.query,items,complete:value.complete,...(channels?{channels}:{}),
    ...(value.receiptVersion===1?{receiptVersion:1}:{}),...(diagnostic?{diagnostic}:{}),...(value.truncated===true?{truncated:true}:{}),
    ...(typeof value.limitation==="string"?{limitation:value.limitation}:{})};
}
export function readWorkspaceDiscoveryView(value:unknown):WorkspaceDiscoveryView|undefined{
  if(!object(value)||value.version!==1||!id(value.operationId)||!id(value.actionId)||!id(value.conversationId)||
    !revision(value.revision)||!text(value.query,800))return;
  const status=value.status;
  if(status!=="queued"&&status!=="running"&&status!=="waiting-input"&&status!=="complete"&&status!=="failed"&&status!=="cancelled")return;
  const result=readWorkspaceDiscoveryResult(value.result);
  if(value.result!==undefined&&!result||result&&result.query!==value.query)return;
  const remoteStops=status==="cancelled"&&Array.isArray(value.remoteStops)?value.remoteStops.flatMap((stop:unknown):RemoteStop[]=>{
    if(!object(stop)||typeof stop.discoveryTaskId!=="string"||!stop.discoveryTaskId||
      (stop.state!=="pending"&&stop.state!=="confirmed"&&stop.state!=="unconfirmed"))return [];
    return [{discoveryTaskId:stop.discoveryTaskId,state:stop.state,
      ...(typeof stop.remoteState==="string"?{remoteState:stop.remoteState}:{})}];
  }):[];
  return {version:1,operationId:value.operationId,actionId:value.actionId,conversationId:value.conversationId,
    status,query:value.query,revision:value.revision,...(result?{result}:{}),...(remoteStops.length?{remoteStops}:{})};
}

/** A delivered answer owns a frozen source snapshot. Operation and saved batch identities
 * are independent; neither the snapshot nor either ID confers an operation credential. */
export function readWorkspaceDiscoveryBatches(value:unknown):WorkspaceDiscoveryBatch[]{
  if(!object(value))return [];
  const raw=value.workspaceDiscoveries===undefined
    ? value.workspaceDiscovery===undefined?[]:[value.workspaceDiscovery]
    : value.workspaceDiscoveries;
  if(!Array.isArray(raw))return [];
  const batches:WorkspaceDiscoveryBatch[]=[],seen=new Set<string>();
  for(const entry of raw){
    if(!object(entry)||!id(entry.operationId)||seen.has(entry.operationId))return [];
    const result=readWorkspaceDiscoveryResult(entry);
    if(!result)return [];
    seen.add(entry.operationId);batches.push({...result,operationId:entry.operationId});
  }
  return batches;
}

export function readWorkspaceDiscoveryCitation(value:unknown):WorkspaceDiscoveryCitation|undefined{
  if(!object(value)||!id(value.operationId)||!id(value.batchId)||!text(value.itemId,450))return;
  return {operationId:value.operationId,batchId:value.batchId,itemId:value.itemId};
}

export function readWorkspaceDiscoveryRunInventory(value:unknown):WorkspaceDiscoveryRunInventory|undefined{
  if(!object(value)||value.version!==1||!id(value.runId)||!id(value.conversationId)||!Array.isArray(value.operations))return;
  const operations:WorkspaceDiscoveryView[]=[],seen=new Set<string>();
  for(const entry of value.operations){
    const view=readWorkspaceDiscoveryView(entry);
    if(!view||view.conversationId!==value.conversationId||seen.has(view.operationId))return;
    seen.add(view.operationId);operations.push(view);
  }
  return {version:1,runId:value.runId,conversationId:value.conversationId,operations};
}
