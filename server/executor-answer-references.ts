import {explicitDiscoverySourcePolicy,parseDiscoverySourcePolicy} from "../src/domain/discovery-source-policy";
import {isDeepStrictEqual} from "node:util";
import type {PoolClient} from "pg";
import type {ScopeItem} from "../src/domain/question-scope";
import {validConversationReferences} from "../src/domain/reference-memory";
import type {AnswerReference,AnswerReferenceFact,DiscoveryResponse,WebHit} from "../src/domain/types";
import {webEvidenceFromReceipt} from "./workspace-web-research";
import {hasReadWebExcerpt,webUrl} from "../src/domain/web-preview";
import type {WorkspaceDiscoveryRunReference} from "../src/domain/workspace-discovery";
import type {WorkspaceResearchReference} from "../src/domain/workspace-research-state";
import {AgUiInputError} from "./ag-ui-input";
import {equalExecutorKey,readExecutorAuthority} from "./executor-run-authority";
import {modelSafeValue} from "./model-context-safety";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {TaskConflict,taskIdPattern} from "./task-store";
import {isWorkspaceDiscoveryArchiveResult} from "./workspace-discovery-archive";
import {readDiscoverySourceAuthority} from "./discovery-source-authority";
import {runtimeOperationTransactions} from "./runtime-operations";
import {readCatalogueOperationSource} from "./workspace-catalogue-query-operation";

export type AnswerReferenceSource={runId:string;accessKey?:string};
export type AnswerReferenceBinding={fact:AnswerReferenceFact;sourceAccessHash?:string;sourceRestricted?:true};
export type PriorCatalogueSource={
 parentCitationNumber:number;
 origin:{sourceRunId:string;sourceTurnId:string;number:number};
 reference:Extract<AnswerReference,{kind:"asset"}>;
 publishedVersion?:string;
};
type QuotedReference=Extract<ScopeItem,{kind:"reference"}>;

async function originalAnswer(db:PoolClient,runId:string,conversationId:string){
 const message=(await db.query<{body:string;status:string;terminal:{result?:DiscoveryResponse}|null;handoff:{kind?:string}|null}>(
  "SELECT body,status,terminal,handoff FROM runtime_chat_messages WHERE id=$1 FOR SHARE",[runId])).rows[0];
 const task=(await db.query<{body:string;status:string}>(
  "SELECT body,status FROM runtime_tasks WHERE id=$1 FOR SHARE",[runId])).rows[0];
 const original=task??message;
 if(original?.status!=="complete")return;
 const body=JSON.parse(original.body) as RuntimeTurnInput;
 if(body.conversationId!==conversationId||typeof body.turnId!=="string"||!taskIdPattern.test(body.turnId))return;
 const native=(await db.query<{thread_id:string;turn_id:string}>(
  "SELECT thread_id,turn_id FROM runtime_agui_runs WHERE id=$1",[runId])).rows[0];
 if(native&&(native.thread_id!==conversationId||native.turn_id!==body.turnId))return;
 const stored=task?(await db.query<{payload:{result?:DiscoveryResponse}|null}>(
  `SELECT payload FROM runtime_events WHERE id=$1 AND NOT(payload ? 'cancellationReceipt')
    AND NOT(payload ? 'remoteStop' AND NOT(payload ? 'error' OR payload ? 'result')) ORDER BY seq DESC LIMIT 1`,[runId])).rows[0]?.payload:undefined;
 const result=(stored??message?.terminal)?.result;
 if(!result||typeof result.message!=="string")return;
 return {turnId:body.turnId,query:typeof body.query==="string"?body.query:"",body,result,discoveryHandoff:message?.handoff?.kind==="workspace-discovery"};
}

function referenceAt(result:DiscoveryResponse,number:number){
 const notes=result.answerNotes;
 const ref=notes?.references?.[number-1];
 if(notes?.references!=null)return ref;
 const web=notes?.webSources?.[number-1];
 return web?{kind:"web" as const,title:web.title,url:web.url}:undefined;
}
export const savedWebExcerptLimit=4000;
function savedWebSource(result:DiscoveryResponse,reference:AnswerReference,exact?:{hit?:WebHit;verifiedRead:boolean}):WebHit|undefined{
 if(reference.kind!=="web")return;
 const url=webUrl(reference.url);
 if(!url)return;
 const matches=(candidate:string)=>webUrl(candidate)?.href===url.href;
 const hit=exact?exact.hit:result.answerNotes?.webSources?.find(item=>matches(item.url)&&hasReadWebExcerpt(item));
 const retained=hit||exact?undefined:result.conversationEvidence?.find(item=>matches(item.url)&&
  (item.stage==="abstract"||item.stage==="page-excerpt"||item.stage==="pdf-excerpt")&&
  hasReadWebExcerpt({title:item.title,url:item.url,snippet:"",pageExcerpt:item.excerpt,stage:item.stage}));
 const evidence=hit?{excerpt:hit.pageExcerpt,stage:hit.stage,readAt:hit.readAt,truncated:hit.previousExcerptTruncated}:
  retained?{excerpt:retained.excerpt,stage:retained.stage,readAt:retained.readAt,truncated:retained.excerptTruncated}:undefined;
 if(!evidence?.excerpt)return;
 const {excerpt,stage,readAt,truncated}=evidence;
 const maxExcerpt=savedWebExcerptLimit;
 const readBy=hit?.readBy??(exact?.verifiedRead?"platform":retained?.readBy);
 const version=hit?.version;
 return {title:reference.title,url:reference.url,snippet:"",pageExcerpt:excerpt.slice(0,maxExcerpt),previousRead:true,
  ...(readBy?{readBy}:{}),...(version?{version}:{}),...(stage?{stage}:{}),...(readAt?{readAt}:{}),...(exact?.hit?.locatorResults?{locatorResults:exact.hit.locatorResults}:{}),
  ...(truncated!==undefined||excerpt.length>maxExcerpt?{previousExcerptTruncated:truncated===true||excerpt.length>maxExcerpt}:{})};
}

function matchesInheritedSavedSource(original:WebHit|undefined,inherited:WebHit|undefined){
 if(!original||!inherited)return original===inherited;
 // Old answer snapshots predate these two fields. Compare every field they
 // actually saved and take the missing provenance only from the original run.
 const comparable={...original};
 if(!Object.hasOwn(inherited,"readBy"))delete comparable.readBy;
 if(!Object.hasOwn(inherited,"version"))delete comparable.version;
 return isDeepStrictEqual(comparable,inherited);
}

function isProtectedObservationReference(ref:AnswerReference|undefined){
 return ref?.kind==="asset"&&(ref.evidenceLevel==="observation-file"||!!ref.observationEvidence||typeof ref.id==="string"&&ref.id.startsWith("observation:"));
}

async function originalFact(db:PoolClient,conversationId:string,sourceRunId:string,sourceTurnId:string,result:DiscoveryResponse,number:number,citationNumber:number):Promise<AnswerReferenceFact|undefined>{
 const reference=referenceAt(result,number);
 if(!reference||!validConversationReferences([reference]))return;
 const itemId=reference.kind==="asset"?reference.id:reference.url;
 const batch=result.resultBatch;
 const linked=result.catalogueSource;
 let ownsBatch=batch?.taskId===sourceRunId&&batch?.turnId===sourceTurnId&&batch?.conversationId===conversationId;
 if(linked&&batch?.itemIds.includes(itemId)){
  const saved=await readCatalogueOperationSource(db,linked.operationId,conversationId);
  if(!saved||saved.accessRunId!==linked.accessRunId||!isDeepStrictEqual(saved.target.result.resultBatch,batch)||
   !isDeepStrictEqual(saved.target.result.gridCoverage,result.gridCoverage)||
   !isDeepStrictEqual(saved.target.result.hainaRecords,result.hainaRecords))return;
  ownsBatch=true;
 }
 const datasetMetadata=reference.kind==="asset"?result.datasetMetadata?.find(item=>item.id===reference.id):undefined;
 const version=datasetMetadata?.publishedVersion??(reference.kind==="asset"?result.hainaRecords?.find(item=>"haina:"+item.id===reference.id)?.version:undefined);
 const fresh=result.answerReferenceFacts?.find(fact=>fact.citationNumber===number&&!fact.origin&&fact.workspaceWebReceipt);
 const originReceipt=fresh?.workspaceWebReceipt;
 const original=originReceipt&&result.runtimeActionReceipts?.find(receipt=>receipt.operationId===originReceipt.operationId&&receipt.stepId===originReceipt.stepId);
 const web=webEvidenceFromReceipt(original);
 if(fresh&&(!original||!web||!isDeepStrictEqual(reference,fresh.reference)||
   !web.searches.some(run=>run.hits.some(hit=>fresh.savedSource?isDeepStrictEqual(hit,fresh.savedSource):
     reference.kind==="web"&&hit.url===reference.url&&hit.title===reference.title&&!hasReadWebExcerpt(hit)))))return;
 const verifiedRead=!!original&&original.status!=="cancelled"&&!!web?.searches.some(run=>
   (original.capability==="find_materials"?run.kind==="source-read":web.mode==="read")&&
   (run.status==="done"||run.status==="partial")&&run.hits.some(hit=>isDeepStrictEqual(hit,fresh?.savedSource)));
 const savedSource=savedWebSource(result,reference,fresh?{hit:fresh.savedSource,verifiedRead}:undefined);
 return modelSafeValue({sourceRunId,sourceTurnId,number,citationNumber,reference,...(savedSource?{savedSource}:{}),...(originReceipt?{workspaceWebReceipt:originReceipt}:{}),...(version?{publishedVersion:version}:{}),
  ...(datasetMetadata?{datasetMetadata}:{}),
  ...(ownsBatch&&batch?.itemIds.includes(itemId)?{batch:{batchId:batch.batchId,
   ...(result.gridCoverage?.status==="ready"?{coverageRevision:result.gridCoverage.revision}:{})}}:{})});
}

async function answerAuthority(db:PoolClient,runId:string,conversationId:string,original:NonNullable<Awaited<ReturnType<typeof originalAnswer>>>){
 const authority=await readExecutorAuthority(db,runId);
 if(authority){
  if(authority.conversation_id!==conversationId||authority.turn_id!==original.turnId)return null;
  return {accessHash:authority.access_hash};
 }
 const discovered=await runtimeOperationTransactions.listForRunInTransaction(db,runId);
 const operations=discovered.filter(op=>op.kind==="discover-materials");
 const {result}=original;
 const recorded=[...(result.workspaceDiscovery?[result.workspaceDiscovery]:[]),...(result.workspaceDiscoveries??[])];
 if(operations.length){
  if(recorded.some(ref=>!operations.some(op=>op.operationId===ref.operationId)))return null;
 }else if(result.workspaceDiscovery&&!result.workspaceDiscoveries&&!original.discoveryHandoff){
  const operation=await runtimeOperationTransactions.readInTransaction(db,result.workspaceDiscovery.operationId);
  if(!operation||operation.kind!=="discover-materials")return null;
  operations.push(operation);
 }else if(isWorkspaceDiscoveryArchiveResult(result)||original.discoveryHandoff)return null;
 if(!operations.length)return {};
 const accessHash=operations[0].input.accessHash;
 if(typeof accessHash!=="string"||operations.some(op=>op.conversationId!==conversationId||op.input.accessHash!==accessHash))return null;
 return {accessHash};
}

async function referenceWithOrigin(db:PoolClient,conversationId:string,sourceRunId:string,
 answer:NonNullable<Awaited<ReturnType<typeof originalAnswer>>>,number:number,citationNumber:number){
 const direct=await originalFact(db,conversationId,sourceRunId,answer.turnId,answer.result,number,citationNumber);
 if(!direct)return;
 const inherited=answer.result.answerReferenceFacts?.find(fact=>fact.citationNumber===number);
 if(!inherited)return direct;
 if(inherited.workspaceWebReceipt&&!inherited.origin)
  return {...direct,origin:{sourceRunId,sourceTurnId:answer.turnId,number}};
 const origin=inherited.origin??{sourceRunId:inherited.sourceRunId,sourceTurnId:inherited.sourceTurnId,number:inherited.number};
 if(origin.sourceRunId===sourceRunId||!taskIdPattern.test(origin.sourceRunId))return;
 const original=await originalAnswer(db,origin.sourceRunId,conversationId);
 if(!original||original.turnId!==origin.sourceTurnId||!await answerAuthority(db,origin.sourceRunId,conversationId,original)||
  isProtectedObservationReference(referenceAt(original.result,origin.number)))return;
 const fact=await originalFact(db,conversationId,origin.sourceRunId,original.turnId,original.result,origin.number,citationNumber);
 if(!fact||!isDeepStrictEqual(fact.reference,direct.reference)||!isDeepStrictEqual(fact.reference,inherited.reference)||
  !isDeepStrictEqual(fact.batch,inherited.batch)||fact.publishedVersion!==inherited.publishedVersion||
  !matchesInheritedSavedSource(fact.savedSource,inherited.savedSource)||!isDeepStrictEqual(fact.datasetMetadata,inherited.datasetMetadata))return;
 return {...fact,sourceRunId,sourceTurnId:answer.turnId,number,origin};
}

/** History includes only catalogue facts that the completed parent itself
 * received and delivered. It creates neither a citation nor an action grant. */
export async function readPriorCatalogueSources(db:PoolClient,conversationId:string,parent:WorkspaceDiscoveryRunReference,
 range:WorkspaceResearchReference,coverageRevision:string):Promise<PriorCatalogueSource[]>{
 if(!taskIdPattern.test(parent.runId))return [];
 const authority=await readExecutorAuthority(db,parent.runId);
 if(authority?.conversation_id!==conversationId||!equalExecutorKey(authority.access_hash,parent.accessKey))return [];
 const answer=await originalAnswer(db,parent.runId,conversationId);
 const input=answer?.body.serverExecutorInput;
 if(!answer||authority.turn_id!==answer.turnId||!isDeepStrictEqual(answer.body.serverWorkspaceResearch,range)||
  input?.researchRevision!==range.revision||input.selectedContext?.selectedScope?.source!=="server-frozen-research"||
  input.selectedContext.selectedScope.coverageRevision!==coverageRevision)return [];
 const selected=input.selectedContext.answerReferences??[];
 if(!selected.length||selected.length>8)return [];
 const sources:PriorCatalogueSource[]=[];
 for(const prior of selected){
  const number=prior.citationNumber;
  if(prior.reference.kind!=="asset"||prior.reference.evidenceLevel!=="catalogue-record"||
   isProtectedObservationReference(prior.reference)||prior.batch?.coverageRevision!==coverageRevision)continue;
  const delivered=answer.result.answerReferenceFacts?.filter(fact=>fact.citationNumber===number);
  if(delivered?.length!==1||!isDeepStrictEqual(delivered[0],prior))continue;
  const fact=await referenceWithOrigin(db,conversationId,parent.runId,answer,number,number);
  if(fact?.origin&&fact.reference.kind==="asset"){
   sources.push({parentCitationNumber:number,origin:fact.origin,reference:fact.reference,
    ...(fact.publishedVersion?{publishedVersion:fact.publishedVersion}:{})});
  }
 }
 return modelSafeValue(sources);
}

async function referenceRestricted(db:PoolClient,conversationId:string,original:NonNullable<Awaited<ReturnType<typeof originalAnswer>>>,fact:AnswerReferenceFact){
 if(fact.reference.kind!=="web")return false;
 const root=fact.origin&&fact.origin.sourceRunId!==fact.sourceRunId
  ?await originalAnswer(db,fact.origin.sourceRunId,conversationId):original;
 if(!root)return false;
 const binding=root.body.serverRuntimeAction?.binding;
 const managed=binding?.discoveryManagedWeb?readDiscoverySourceAuthority(binding.discoverySourceAuthority):undefined;
 if(managed?.policy?.mode==="restricted")return true;
 const call=root.result.runTrace?.calls.find(item=>item.id==="data-question"&&item.status==="done");
 if(call?.output){
  try{if(parseDiscoverySourcePolicy(JSON.parse(call.output).sourcePolicy)?.mode==="restricted")return true;}catch{ /* Older output had no source policy. */ }
 }
 return explicitDiscoverySourcePolicy(root.query)?.mode==="restricted";
}

const unavailable=()=>new AgUiInputError("无法核对所选原出处，请从同一会话的原答复重新引用。",404,"EXECUTOR_ANSWER_REFERENCE_NOT_FOUND");
const stale=()=>new AgUiInputError("所选序号或出处与原答复不一致，请重新引用。",409,"EXECUTOR_ANSWER_REFERENCE_CHANGED");

export async function bindAnswerReferences(db:PoolClient,conversationId:string,quotes:QuotedReference[],
 sources:AnswerReferenceSource[]=[],parent?:WorkspaceDiscoveryRunReference):Promise<AnswerReferenceBinding[]>{
 const sourceKeys=new Map(sources.map(source=>[source.runId,source.accessKey]));
 if(sources.some(source=>!quotes.some(quote=>quote.messageId===source.runId)))throw unavailable();
 if(parent&&sourceKeys.get(parent.runId)===undefined)sourceKeys.set(parent.runId,parent.accessKey);
 const bindings:AnswerReferenceBinding[]=[];
 for(const quote of quotes){
  const {messageId,number,reference}=quote;
  if(!taskIdPattern.test(messageId)||messageId!==messageId.toLowerCase())throw unavailable();
  const original=await originalAnswer(db,messageId,conversationId);
  if(!original)throw unavailable();
  const authority=await answerAuthority(db,messageId,conversationId,original);
  if(!authority||authority.accessHash!==undefined&&!equalExecutorKey(authority.accessHash,sourceKeys.get(messageId)))throw unavailable();
  const saved=referenceAt(original.result,number);
  if(isProtectedObservationReference(saved))throw new AgUiInputError(
   "此出处指向观测资料，需从原观测记录核对文件与授权。",422,"EXECUTOR_ATTACHMENT_AUTHORITY_UNSUPPORTED");
  const fact=await referenceWithOrigin(db,conversationId,messageId,original,number,bindings.length+1);
  if(!fact||!isDeepStrictEqual(reference,fact.reference)&&!isDeepStrictEqual(reference,saved))throw stale();
  const restricted=await referenceRestricted(db,conversationId,original,fact);
  bindings.push({fact,...(authority.accessHash?{sourceAccessHash:authority.accessHash}:{}),...(restricted?{sourceRestricted:true as const}:{})});
 }
 return bindings;
}

export async function verifyAnswerReferenceBindings(db:PoolClient,conversationId:string,bindings:AnswerReferenceBinding[]){
 for(const {fact,sourceAccessHash,sourceRestricted} of bindings){
  const {sourceRunId,sourceTurnId,number,citationNumber}=fact;
  const original=await originalAnswer(db,sourceRunId,conversationId);
  const authority=original&&await answerAuthority(db,sourceRunId,conversationId,original);
  if(!original||!authority||original.turnId!==sourceTurnId||authority.accessHash!==sourceAccessHash||
   isProtectedObservationReference(referenceAt(original.result,number))||
   (sourceRestricted===true)!==await referenceRestricted(db,conversationId,original,fact)||
   !isDeepStrictEqual(fact,await referenceWithOrigin(db,conversationId,sourceRunId,original,number,citationNumber)))throw new TaskConflict("原出处在受理前已改变。");
 }
}
