import type {DataSearchResult} from "./data-search";
import {discoverySourceNames} from "../src/domain/discovery-source-policy";
import {literatureDisplay} from "../src/domain/literature-label";
import {asksForCitedPaperCounts,projectAnswerPositions,readAnswerProjection,type AnswerOrigin,type AnswerPosition} from "../src/domain/answer-projection";
import {workspaceCollectionRevision as digest} from "../src/domain/workspace-collection-action";
import {readWorkspaceDiscoveryBatches,readWorkspaceDiscoveryView,type WorkspaceDiscoveryView} from "../src/domain/workspace-discovery";
import {catalogueReadVersion,readAnswerSource,type CatalogueRead} from "../src/domain/answer-projection";
import type {AnswerReference,DiscoveryResponse} from "../src/domain/types";

type Draft={message:string;references:AnswerReference[]};
type Owner={taskId:string;turnId:string;conversationId:string};
type Captured={message:string;references:string;positions:AnswerPosition[];compare:boolean};
// Keep drafts out of model prompts, checkpoints, logs and serialized replies.
const drafts=new WeakMap<object,Captured>();
export function captureSynthesis<T extends Draft>(answer:T,positions:AnswerPosition[],compare=false):T {
 if(positions.length)drafts.set(answer,{message:answer.message,references:digest(literatureDisplay(answer.references)),positions,compare});
 return answer;
}
export function carrySynthesis<T extends DiscoveryResponse>(answer:Draft,reply:T):T{
 const captured=drafts.get(answer);
 if(captured&&reply.message===captured.message)drafts.set(reply,captured);
 return reply;
}

export function finishSynthesis(source:object,result:DiscoveryResponse,owner:Owner,signal?:AbortSignal,material?:Pick<DataSearchResult,"papers"|"sourceStatus">,question?:string):DiscoveryResponse {
 signal?.throwIfAborted();
 const {answerProjection:_,...clean}=result;
 const draft=drafts.get(source);
 if(!draft||draft.message!==clean.message||!clean.answerNotes?.references||
    draft.references!==digest(literatureDisplay(clean.answerNotes.references)))return clean;
 const {taskId:id,conversationId,turnId}=owner;
 const channels=material?.sourceStatus.filter(c=>c.source===discoverySourceNames.paper);
 const complete=result.answerProjection===undefined&&draft.compare&&asksForCitedPaperCounts(question)&&!!material&&channels?.length===1&&channels[0].status==="done"&&!channels[0].truncated&&
  channels[0].count===material.papers.length&&material.papers.length>=2&&!!clean.paperRecords&&
  digest(material.papers.map(p=>p.id))===digest(clean.resultBatch?.itemIds.filter(item=>item.startsWith("earthnano:"))??[])&&
  digest(literatureDisplay(material.papers))===digest(clean.paperRecords);
 const answerProjection=projectAnswerPositions({id,turnId,conversationId,question,result:clean},draft.positions,complete);
 return answerProjection?{...clean,answerProjection}:clean;
}

/** A sanitized public terminal can lose source data or differ from the stored text. */
export function checkedProjectionResult(record:AnswerOrigin,complete:boolean):DiscoveryResponse{
 const {result}=record;
 if(result.answerProjection===undefined||complete&&readAnswerProjection(record))return result;
 const {answerProjection:_,...rest}=result;
 return {...rest,answerProjectionInvalid:true};
}

/** Only consult the original operation after task authorization. The caller must
 * recheck the task after this asynchronous read. No proof is written to history. */
export async function legacyCatalogueRead(record:AnswerOrigin,read:(id:string)=>Promise<WorkspaceDiscoveryView|undefined>):Promise<CatalogueRead|undefined>{
 const {result,researchDelivery,conversationId}=record;
 try{
  if(Object.hasOwn(result,"answerProjection")||Object.hasOwn(result,"answerProjectionInvalid")||
    researchDelivery!==undefined||result.answerReferenceFacts!==undefined||result.runtimeActionReceipts!==undefined||
    result.resultBatch!==undefined||result.catalogueResults!==undefined||result.catalogueSource!==undefined||
    result.workspaceDiscovery&&result.workspaceDiscoveries||!result.answerNotes?.references?.length||
    result.answerNotes.references.some(r=>r.kind==="web"&&(Object.hasOwn(r,"catalogueOrigin")||r.sourceChannel==="web")))return;
  const batches=readWorkspaceDiscoveryBatches(result);
  if(batches.length!==1)return;
  const [{operationId,...batch}]=batches;
  if(!batch.complete||batch.truncated)return;
  const view=readWorkspaceDiscoveryView(await read(operationId));
  if(!view||view.status!=="complete"||view.operationId!==operationId||view.conversationId!==conversationId||
    !view.result||digest(view.result)!==digest(batch))return;
  const receiptVersion=digest([view.version,view.operationId,view.actionId,view.conversationId,view.status,view.query,view.revision,view.result]);
  const catalogueRead={operationId,batchId:batch.batchId,receiptVersion,version:catalogueReadVersion(record,receiptVersion)};
  if(result.answerNotes.references.some((_,i)=>readAnswerSource({...record,catalogueRead},i+1)?.kind==="catalogue"))return catalogueRead;
 }catch{return;}
}

/** Fresh structured decisions only. Store offsets in the existing private call
 * checkpoint so a retry can reuse them but never scan a historical response. */
export type DecisionPositions={version:string;positions:AnswerPosition[]};
const decisions=new WeakMap<object,DecisionPositions>();
type CitationInput={number:number;reference:AnswerReference};
export function captureDecision(decision:{message:string},refs?:CitationInput[]){
 if(!refs?.length||refs.some((ref,i)=>ref.number!==i+1))return;
 const positions:AnswerPosition[]=[];
 const tokens=/[\p{Script=Han}A-Za-z]{1,30}〔(?:19|20)\d{2}〕\s*\d{1,6}\s*号|`{3}[\s\S]*?(?:`{3}|$)|`[^`\n]*(?:`|$)|\[[^\]\n]*\]\([^\n)]*\)|\\〔|〔([1-9]\d*)〕/gu;
 for(const match of decision.message.matchAll(tokens)){
  if(!match[1])continue;
  const citationNumber=Number(match[1]),start=match.index;
  if(!refs[citationNumber-1]||positions.length>=4096)return;
  positions.push({start,end:start+match[0].length,citationNumber});
 }
 if(!positions.length)return;
 const captured={version:digest([decision.message,refs]),positions};
 decisions.set(decision,captured);
 return captured;
}
export function restoreDecision(decision:object,checkpoint?:DecisionPositions){
 if(checkpoint)decisions.set(decision,checkpoint);
}
export function finishDecision(decision:{message:string},refs:CitationInput[]|undefined,result:DiscoveryResponse,owner:Owner){
 const witness=decisions.get(decision);
 if(!witness||!refs||witness.version!==digest([decision.message,refs])||result.message!==decision.message||
    !result.answerNotes?.references||digest(refs.map(r=>r.reference))!==digest(result.answerNotes.references))return;
 const {taskId:id,turnId,conversationId}=owner;
 const projection=projectAnswerPositions({id,turnId,conversationId,result},witness.positions);
 if(projection)result.answerProjection=projection;
}
