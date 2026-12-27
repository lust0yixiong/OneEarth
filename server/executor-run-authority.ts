import {verifiedWebEvidenceOrigin} from "./research-handoff-evidence";
import {accountAccessHash} from "./account-ownership";
import type {StoredResearchEvidenceUse} from "./research-summary";
import {latestDeliveredExcerpt,matchDeliveredWorkPlan} from "./research-work-plan";
import {AgUiInputError} from "./ag-ui-input";
import {createHash,timingSafeEqual} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {Pool,PoolClient} from "pg";
import {readWorkspaceDiscoveryResult,validWorkspaceDiscoveryKey,type WorkspaceDiscoveryReference,type WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import type {DiscoveryResponse} from "../src/domain/types";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import type {TaskStore,Task,Payload} from "./task-store";
import {TaskConflict,taskIdPattern} from "./task-store";
import {modelSafeText,modelSafeValue} from "./model-context-safety";
import {assertRuntimeActionPrivateInput} from "./runtime-action-privacy";
import {branchResearchRevisions,branchResearchRevision,supportsBranchResearch,supportsWorkPlanResearch,supportsEvidenceContinuity,readResearchSummary,type ResearchBranchContext,type ResearchMemory} from "./research-summary";
import {projectResearchContext,validResearchDelivery,requiresUnifiedResearchDelivery,researchDeliveryVersion,researchObservationHistory,safeResearchValue} from "./runtime-research-context";
import {verifyAnswerReferenceBindings,type AnswerReferenceBinding,type AnswerReferenceSource,type PriorCatalogueSource} from "./executor-answer-references";

export type ExecutorSourceBinding={operationId:string;batchId:string;accessHash:string;researchRevision:number;scope?:unknown;result:WorkspaceDiscoveryResult};
export type ExecutorRunAuthority={accessHash:string;sources:ExecutorSourceBinding[];parentRunId?:string;answerReferences?:AnswerReferenceBinding[]};
export type ExecutorSourceRequest={paperHead?:import("./discovery-materials-contract").PaperCurrentHead;discoveryReference?:WorkspaceDiscoveryReference;discoveryRunReference?:{runId:string;accessKey:string};answerReferenceSources?:AnswerReferenceSource[]};
type WorkspaceHistoryReceipt=Extract<RuntimeActionReceipt,{capability:"workspace_collection"|"set_map_control"}>;
type WorkspaceHistoryItem={sourceRunId:string;sourceTurnId:string;receipt:WorkspaceHistoryReceipt};
type ExecutorHistoryEntry={role:"user"|"assistant";text:string};
type HistoryTurn=Pick<import("./runtime-turn-handoff").RuntimeTurnInput,"conversationId"|"turnId"|"query"|"previousTaskId"|"serverExecutorInput"|"serverRuntimeAction">;
export type ExecutorAuthorizedContext={workspaceHistory?:WorkspaceHistoryItem[];priorCatalogueSources?:PriorCatalogueSource[];selectedContext?:import("./runtime-executor-input").RuntimeExecutorSelectedContext;researchRevision:number;scope?:unknown;materials:WorkspaceDiscoveryResult[];materialContexts?:{operationId:string;batchId?:string;researchRevision:number;scope?:unknown}[];history?:ExecutorHistoryEntry[];researchMemory?:ResearchMemory;researchContext?:ResearchBranchContext};
const sourceSnapshotLimit=16;
export const executorAuthoritySchema=`
 CREATE TABLE IF NOT EXISTS runtime_executor_run_authority (
  run_id uuid PRIMARY KEY,conversation_id uuid NOT NULL,turn_id uuid NOT NULL,
  access_hash text NOT NULL,source_bindings jsonb NOT NULL,parent_run_id uuid
 );`;
export const executorAccessHash=accountAccessHash;
export function equalExecutorKey(hash:unknown,key:unknown){
 return typeof hash==="string"&&validWorkspaceDiscoveryKey(hash)&&validWorkspaceDiscoveryKey(key)&&
  timingSafeEqual(Buffer.from(hash,"hex"),Buffer.from(executorAccessHash(key),"hex"));
}
type Reader=Pool|PoolClient;
export async function readExecutorAuthority(db:Reader,runId:string){
 if(!taskIdPattern.test(runId))return;
 return (await db.query<{conversation_id:string;turn_id:string;access_hash:string;source_bindings:ExecutorSourceBinding[];parent_run_id:string|null}>(
  "SELECT * FROM runtime_executor_run_authority WHERE run_id=$1",[runId])).rows[0];
}
export async function authorizeExecutorAuthority(db:Reader,runId:string,conversationId:string,key:unknown){
 const binding=await readExecutorAuthority(db,runId);
 return !!binding&&binding.conversation_id===conversationId&&equalExecutorKey(binding.access_hash,key);
}
export async function admitExecutorAuthority(db:PoolClient,runId:string,conversationId:string,turnId:string,authority:ExecutorRunAuthority){
 if(!validWorkspaceDiscoveryKey(authority.accessHash)||authority.sources.length>sourceSnapshotLimit)throw new TaskConflict("原执行器资料授权无效。");
 if(authority.answerReferences?.length)await verifyAnswerReferenceBindings(db,conversationId,authority.answerReferences);
 for(const source of authority.sources){
  const {rows:[op]}=await db.query<{body:{conversationId:string;input:Payload};result:{result?:unknown}|null}>(
   "SELECT body,result FROM runtime_operations WHERE operation_id=$1 FOR SHARE",[source.operationId]);
  const current=readWorkspaceDiscoveryResult(op?.result?.result);
  if(!op||op.body.conversationId!==conversationId||op.body.input.accessHash!==source.accessHash||!current||
   current.batchId!==source.batchId||!isDeepStrictEqual(current,source.result)||
   op.body.input.researchRevision!==source.researchRevision||!isDeepStrictEqual(op.body.input.scope,source.scope))
   throw new TaskConflict("原资料授权或快照在受理前已改变。");
 }
 await db.query(`INSERT INTO runtime_executor_run_authority(run_id,conversation_id,turn_id,access_hash,source_bindings,parent_run_id)
  VALUES($1,$2,$3,$4,$5,$6)`,[runId,conversationId,turnId,authority.accessHash,JSON.stringify(authority.sources),authority.parentRunId??null]);
}

export function executorSourceBinding(op:RuntimeOperation|undefined,conversationId:string,expectedBatchId?:string,hash?:string):ExecutorSourceBinding|undefined{
 const result=readWorkspaceDiscoveryResult(op?.result?.result);
 if(!op||op.kind!=="discover-materials"||!["complete","failed","cancelled"].includes(op.status)||op.conversationId!==conversationId||!result||
  expectedBatchId&&result.batchId!==expectedBatchId||hash&&op.input.accessHash!==hash||typeof op.input.accessHash!=="string"||
  result.query!==op.input.query||!Number.isSafeInteger(op.input.researchRevision)||Number(op.input.researchRevision)<0)return;
 return {operationId:op.operationId,batchId:result.batchId,accessHash:op.input.accessHash,researchRevision:Number(op.input.researchRevision),
  ...(op.input.scope!==undefined?{scope:op.input.scope}:{}),result};
}

/** A normal parent link is not a fresh grant to expose protected file facts. */
export const protectedObservationHistory=researchObservationHistory;

function sourceNotAuthorized():never{
 throw new AgUiInputError("不能核对所选原轮或资料的读取权限。请从同一会话的原档重新引用。",404,"EXECUTOR_SOURCE_NOT_AUTHORIZED");
}

function safeHistoryValue(value:unknown,hashes:string[]):boolean{
 const text=JSON.stringify(value);
 if(hashes.some(hash=>text.includes(hash)))return false;
 try{assertRuntimeActionPrivateInput(value,hashes);return true;}
 catch(error){if(error instanceof TaskConflict)return false;throw error;}
}

/** Only a recorded, terminal chain can supply additional user questions.
 * Earlier source bindings and model replies do not enter this projection. */
async function earlierUserQuestions(operations:RuntimeOperationsStore,tasks:TaskStore,conversationId:string,
 child:Task,body:HistoryTurn,parentRunId:string,childAccessHash:string):Promise<ExecutorHistoryEntry[]>{
 const history:ExecutorHistoryEntry[]=[],seen=new Set([child.id]);
 const accessHashes=[childAccessHash];
 let remaining=12_000;
 while(history.length<6&&parentRunId&&parentRunId===body.previousTaskId&&taskIdPattern.test(parentRunId)&&!seen.has(parentRunId)){
  const priorId=parentRunId;
  const link=await operations.transaction(async db=>(await db.query<{turn_id:string;parent_run_id:string|null;access_hash:string}>(`
   SELECT e.turn_id,e.parent_run_id,e.access_hash FROM runtime_executor_run_authority e
   JOIN runtime_agui_runs a ON a.id=e.run_id AND a.thread_id=e.conversation_id AND a.turn_id=e.turn_id
   WHERE e.run_id=$1 AND e.conversation_id=$2 AND a.terminal`,[priorId,conversationId])).rows[0]);
  if(!link||!validWorkspaceDiscoveryKey(link.access_hash))break;
  const parent=await tasks.get(priorId);
  if(!parent||parent.id!==priorId||!["complete","failed","cancelled"].includes(parent.status)||parent.created>child.created)break;
  const original=JSON.parse(parent.body) as HistoryTurn;
  if(original?.conversationId!==conversationId||original.turnId!==link.turn_id||typeof original.query!=="string"||!original.query.trim())break;
  const terminal=await tasks.terminal(priorId);
  if(!terminal||protectedObservationHistory(original,terminal.result))break;
  const text=modelSafeText(original.query);
  if(text.length>remaining)break;
  history.push({role:"user",text});
  accessHashes.push(link.access_hash);
  remaining-=text.length;
  seen.add(priorId);
  if(!link.parent_run_id)break;
  child=parent;body=original;parentRunId=link.parent_run_id;
 }
 const privateAt=history.findIndex(entry=>!safeHistoryValue(entry,accessHashes));
 return (privateAt<0?history:history.slice(0,privateAt)).reverse();
}

type ResearchHistoryRow={id:string;turn_id:string;access_hash:string;parent_run_id:string|null;depth:number;
 body:HistoryTurn;status:Task["status"];terminal:Payload|null;summary:unknown;rendered_v10_answer:string|null;delivery:Parameters<typeof projectResearchContext>[1]|null};

async function verifiedResearchHistory(operations:RuntimeOperationsStore,parent:Task,body:HistoryTurn,parentRunId:string|null,hashes:string[],revision:boolean|typeof branchResearchRevisions[number],projectWorkspace?:(op:RuntimeOperation)=>RuntimeActionReceipt|undefined){
 const useBranchContext=supportsBranchResearch(revision),useWorkPlan=supportsWorkPlanResearch(revision),evidenceContinuity=supportsEvidenceContinuity(revision);
 // Match each recorded edge against the stored submission and terminal AG-UI
 // identity. Resume tasks may store their terminal payload in the worker log.
 const rows=await operations.transaction(async db=>(await db.query<ResearchHistoryRow>(`
  WITH RECURSIVE ancestry(id,next_id,expected,created,seen,depth) AS (
   SELECT $1::uuid,$2::uuid,$3::text,$4::bigint,ARRAY[$1::uuid],0
   UNION ALL
   SELECT source.run_id,source.parent_run_id,saved.body->>'previousTaskId',COALESCE(worker.created,chat.created),
    current.seen||source.run_id,current.depth+1
   FROM ancestry current
   JOIN runtime_executor_run_authority source ON source.run_id=current.next_id AND source.conversation_id=$5::uuid
   JOIN runtime_agui_runs agui ON agui.id=source.run_id AND agui.thread_id=source.conversation_id AND agui.turn_id=source.turn_id AND agui.terminal
   JOIN runtime_chat_messages chat ON chat.id=source.run_id
   LEFT JOIN runtime_tasks worker ON worker.id=source.run_id
   CROSS JOIN LATERAL (SELECT COALESCE(worker.body,chat.body)::jsonb AS body) saved
   WHERE current.depth<31 AND current.next_id::text=current.expected AND NOT(source.run_id=ANY(current.seen))
    AND COALESCE(worker.created,chat.created)<=current.created
    AND COALESCE(worker.status,chat.status) IN ('complete','failed','cancelled')
    AND saved.body->>'conversationId'=source.conversation_id::text AND saved.body->>'turnId'=source.turn_id::text
  )
  SELECT link.id,source.turn_id,source.access_hash,source.parent_run_id,link.depth,saved.body,COALESCE(worker.status,chat.status) AS status,ending.terminal,memory.summary,memory.rendered_v10_answer,
   to_jsonb(delivery) AS delivery
  FROM ancestry link
  JOIN runtime_executor_run_authority source ON source.run_id=link.id AND source.conversation_id=$5::uuid
  JOIN runtime_agui_runs agui ON agui.id=source.run_id AND agui.thread_id=source.conversation_id AND agui.turn_id=source.turn_id AND agui.terminal
  JOIN runtime_chat_messages chat ON chat.id=link.id
  LEFT JOIN runtime_tasks worker ON worker.id=link.id
  LEFT JOIN runtime_research_deliveries delivery ON delivery.run_id=link.id AND delivery.turn_id=source.turn_id
  CROSS JOIN LATERAL (SELECT COALESCE(worker.body,chat.body)::jsonb AS body) saved
  LEFT JOIN LATERAL (
   SELECT payload FROM runtime_events WHERE id=worker.id AND NOT(payload ? 'cancellationReceipt')
    AND NOT(payload ? 'remoteStop' AND NOT(payload ? 'error' OR payload ? 'result'))
   ORDER BY seq DESC LIMIT 1
  ) worker_end ON true
  CROSS JOIN LATERAL (SELECT COALESCE(worker_end.payload,chat.terminal) AS terminal) ending
  LEFT JOIN LATERAL (
   SELECT CASE WHEN latest.decision->>'message'=ending.terminal#>>'{result,message}'
    AND saved.body#>>'{serverRuntimeAction,binding,adapter,revision}' IN ('flash-structured.v6','flash-structured.v7','flash-structured.v8','flash-structured.v9')
    THEN latest.decision->'researchSummary' END AS summary,
    CASE WHEN $6 AND saved.body#>>'{serverRuntimeAction,binding,adapter,revision}'=$7
    THEN latest.decision->>'message' END AS rendered_v10_answer
   FROM runtime_action_sessions session
   CROSS JOIN LATERAL (
    SELECT input,state,error,decision FROM runtime_action_calls WHERE session_id=session.session_id ORDER BY phase DESC LIMIT 1
   ) latest
   WHERE session.active_run_id=link.id AND session.active_turn_id=source.turn_id
    AND session.session_id::text=saved.body#>>'{serverRuntimeAction,binding,sessionId}'
    AND session.binding=saved.body#>'{serverRuntimeAction,binding}'
    AND latest.input->'binding'=session.binding AND latest.state='complete' AND latest.error IS NULL
    AND latest.decision->>'kind'='answer'
  ) memory ON COALESCE(worker.status,chat.status)='complete'
   AND ending.terminal->'runtimeActionSession'='true'::jsonb AND NOT(ending.terminal ? 'error')
   AND ending.terminal#>'{result,clarification}' IS DISTINCT FROM 'true'::jsonb
  WHERE saved.body->>'conversationId'=source.conversation_id::text AND saved.body->>'turnId'=source.turn_id::text
  ORDER BY link.depth`,[parent.id,parentRunId,body.previousTaskId??null,parent.created,body.conversationId,useWorkPlan,branchResearchRevision])).rows);

 const branch:{row:ResearchHistoryRow;text:string}[]=[];
 for(const row of rows){
  if(row.depth!==branch.length||!row.terminal||!validWorkspaceDiscoveryKey(row.access_hash)||
   protectedObservationHistory(row.body,row.terminal.result)||typeof row.body.query!=="string"||!row.body.query.trim())break;
  branch.push({row,text:modelSafeText(row.body.query)});
 }
 const accessHashes=[...hashes,...branch.map(({row})=>row.access_hash)];
 const history:ExecutorHistoryEntry[]=[];
 let remaining=12_000,researchMemory:ResearchMemory|undefined,includeText=true;
 const privateAt=branch.findIndex(entry=>!safeHistoryValue(entry.text,accessHashes));
 const safeBranch=privateAt<0?branch:branch.slice(0,privateAt);
 for(const {row,text} of safeBranch){
  if(!useBranchContext&&!researchMemory){
   const summary=readResearchSummary(row.summary);
   if(summary&&safeHistoryValue(summary,accessHashes))researchMemory={sourceRunId:row.id,sourceTurnId:row.turn_id,summary};
  }
  if(!row.depth)continue;
  includeText&&=history.length<6&&text.length<=remaining;
  if(includeText){history.push({role:"user",text});remaining-=text.length;}
 }
 let researchContext:ResearchBranchContext|undefined;
 const nearest=safeBranch.find(({row})=>row.status==="complete"&&!row.terminal?.error&&
  typeof (row.terminal?.result as {message?:unknown}|undefined)?.message==="string")?.row;
 const message=(nearest?.terminal?.result as {message?:unknown}|undefined)?.message;
 const checkedEvidence=new Set<StoredResearchEvidenceUse>();
 const verifiedUse=(use:StoredResearchEvidenceUse)=>checkedEvidence.has(use);
 if(useBranchContext&&nearest&&typeof message==="string"&&!nearest.terminal?.error){
  const delivered=modelSafeText(message),version=researchDeliveryVersion(nearest.id,nearest.turn_id,delivered);
  const stored=nearest.delivery;
  const requiresSeal=requiresUnifiedResearchDelivery(nearest.body,nearest.terminal?.result as Partial<DiscoveryResponse>|undefined);
  const storedMatches=stored?.version===version.version&&validResearchDelivery(stored,requiresSeal)&&stored.parent_run_id===(nearest.body.previousTaskId===nearest.parent_run_id?nearest.parent_run_id:null);
  if(requiresSeal&&!storedMatches)return {history:history.reverse(),researchMemory};
  if(storedMatches){
   const verifiedOrigins=new Map(safeBranch.flatMap(({row})=>{
    const original=(row.terminal?.result as {message?:unknown}|undefined)?.message;
    const requiresSourceSeal=requiresUnifiedResearchDelivery(row.body,row.terminal?.result as Partial<DiscoveryResponse>|undefined);
    return row.status==="complete"&&typeof original==="string"&&(!requiresSourceSeal||validResearchDelivery(row.delivery,true))?
     [[row.id,researchDeliveryVersion(row.id,row.turn_id,modelSafeText(original)).version] as const]:[];
   }));
   if(evidenceContinuity&&projectWorkspace){
    const originalRuns=new Map(safeBranch.map(({row})=>[row.id,row]));
    const uses=[...stored.items.flatMap(item=>item.evidenceUses??[]),...(stored.work_plan?.evidenceUses??[])];
    const reads=new Map<string,ReturnType<RuntimeOperationsStore["read"]>>();
    for(const use of uses){
     const {origin}=use;
     if(use.level!=="observed"||origin.kind!=="web"||!origin.operationId||!origin.sourceRunId)continue;
     const owner=originalRuns.get(origin.sourceRunId);
     if(!owner||owner.turn_id!==origin.sourceTurnId||!verifiedOrigins.has(owner.id))continue;
     if(!reads.has(origin.operationId))reads.set(origin.operationId,operations.read(origin.operationId));
     const operation=await reads.get(origin.operationId);
     if(operation?.runId!==owner.id||operation.turnId!==owner.turn_id||operation.conversationId!==body.conversationId||
        operation.input.accessHash!==owner.access_hash)continue;
     const receipt=projectWorkspace(operation);
     if(receipt&&verifiedWebEvidenceOrigin(origin,receipt))checkedEvidence.add(use);
    }
   }
   researchContext=projectResearchContext(version,stored,verifiedOrigins,evidenceContinuity,verifiedUse);
  }else{
   // Legacy archives can supply the actual adjacent ending. A rejected draft
   // summary or an older summary cannot stand in for that ending.
   const excerpt=!useWorkPlan&&Array.from(delivered).slice(0,1800).join("");
   researchContext={...version,items:[],...(excerpt?{recoveredDelivery:excerpt}:{})};
  }
  const ending=nearest.terminal?.result as {clarification?:boolean;clarificationPrompt?:unknown}|undefined;
  if(useWorkPlan&&nearest.depth===0&&!ending?.clarification&&!ending?.clarificationPrompt){
   const recorded=storedMatches?stored.work_plan:undefined;
   const {evidenceUses,...recordedFields}=recorded??{};
   const safeUses=evidenceUses?.filter(use=>use.level!=="observed"||verifiedUse(use));
   const plan=recorded&&isDeepStrictEqual(recordedFields,matchDeliveredWorkPlan(delivered,delivered,version))?
    {...recordedFields,...(evidenceContinuity&&safeUses?.length?{evidenceUses:safeUses}:{}),
     ...(evidenceContinuity&&safeUses?.length!==evidenceUses?.length?{evidenceRequiresReview:true as const}:{})} as typeof recorded:
    storedMatches&&nearest.rendered_v10_answer?matchDeliveredWorkPlan(modelSafeText(nearest.rendered_v10_answer),delivered,version):undefined;
   if(plan&&safeResearchValue(plan,accessHashes))researchContext.previousWorkPlan=plan;
   else {
    const excerpt=latestDeliveredExcerpt(delivered);
    if(excerpt&&safeResearchValue(excerpt,accessHashes))researchContext.latestDelivery=excerpt;
   }
  }
  if(evidenceContinuity){
   const archive=safeBranch.slice(0,4).flatMap(({row})=>{
    const response=row.terminal?.result as Partial<DiscoveryResponse>|undefined;
    const requiresSourceSeal=requiresUnifiedResearchDelivery(row.body,response);
    if(row.status!=="complete"||row.terminal?.error||response?.clarification||response?.clarificationPrompt||typeof response?.message!=="string"||
     requiresSourceSeal&&!validResearchDelivery(row.delivery,true))return [];
    const original=modelSafeText(response.message);
    if(!safeResearchValue(original,accessHashes))return [];
    const paragraphs=original.split(/\n[ \t]*\n+/u).filter(block=>block.trim()&&Buffer.byteLength(block)<=2400).slice(0,32);
    return paragraphs.length?[{...researchDeliveryVersion(row.id,row.turn_id,original),paragraphs}]:[];
   });
   if(archive.length)researchContext.archive=archive;
  }
  const opening=safeBranch.at(-1);
  if(useWorkPlan&&opening&&opening.row.parent_run_id===null&&!opening.row.body.previousTaskId&&
   opening.text===opening.row.body.query&&Buffer.byteLength(opening.text,"utf8")<=2_400&&
   !researchContext.items.some(item=>item.category==="goal"&&item.status==="active"))
   researchContext.branchOpeningQuestion={text:opening.text,sourceRunId:opening.row.id,sourceTurnId:opening.row.turn_id};
  if(!safeResearchValue(researchContext,accessHashes))researchContext=undefined;
 }
 return {history:history.reverse(),researchMemory,researchContext};
}

type SelectedSourceInputs={materialIds?:string[];references?:AnswerReferenceBinding[]};

/** Keep the newest authorized operations in their original order. Explicit
 * citations and active research evidence keep their original source identities. */
function boundedSourceSnapshot(sources:ExecutorSourceBinding[],explicitOperation:string|undefined,
 selected:SelectedSourceInputs,research?:ResearchBranchContext){
 if(sources.length<=sourceSnapshotLimit)return sources;
 const operations=new Set<string>(),batches=new Set<string>(),materials=new Set(selected.materialIds);
 if(explicitOperation)operations.add(explicitOperation);
 for(const {fact} of selected.references??[]){
  const original=fact.reference.kind==="web"?fact.reference.catalogueOrigin:undefined;
  if(original)operations.add(original.operationId);
  if(fact.batch)batches.add(fact.batch.batchId);
  for(const batch of fact.datasetMetadata?.boundBatches??[])batches.add(batch);
  if(fact.reference.kind==="asset"&&!fact.batch)materials.add(fact.reference.id);
 }
 const evidence=research?.items.filter(item=>item.status!=="withdrawn").flatMap(item=>[
  ...(item.evidence??[]),...(item.evidenceUses??[]).map(use=>use.origin),
 ])??[];
 for(const origin of [...evidence,...(research?.previousWorkPlan?.evidenceUses??[]).map(use=>use.origin)]){
  if(origin.operationId)operations.add(origin.operationId);
  else if(origin.batchId)batches.add(origin.batchId);
  else if(origin.kind==="catalogue")materials.add(origin.materialId);
 }
 const keep=new Set(sources.filter(source=>operations.has(source.operationId)||batches.has(source.batchId)||
  source.result.items.some(item=>materials.has(item.id))));
 if(keep.size>sourceSnapshotLimit)
  throw new AgUiInputError("本轮引用及研究依据涉及超过 16 个资料批次。请减少引用，或从所需原资料单独发起研究。",422,"EXECUTOR_SOURCE_SNAPSHOT_LIMIT");
 for(let i=sources.length-1;i>=0&&keep.size<sourceSnapshotLimit;i--)keep.add(sources[i]);
 return sources.filter(source=>keep.has(source));
}

/** Source capabilities are consumed before any model dispatch. The resulting
 * snapshot contains no raw key, and never rebinds old operations to this run. */
export async function executorAuthorizedSources(operations:RuntimeOperationsStore,tasks:TaskStore,
 conversationId:string,previousTaskId:string|undefined,request:ExecutorSourceRequest={},projectWorkspace?:(op:RuntimeOperation)=>RuntimeActionReceipt|undefined,includeResearchMemory:boolean|typeof branchResearchRevisions[number]=false,selected:SelectedSourceInputs={}){
 const sources:ExecutorSourceBinding[]=[],history:ExecutorHistoryEntry[]=[],workspaceHistory:WorkspaceHistoryItem[]=[];
 let protectedObservationParent=false,researchMemory:ResearchMemory|undefined,researchContext:ResearchBranchContext|undefined;
 const add=async(operationId:string,expectedBatchId?:string,hash?:string)=>{
  const binding=executorSourceBinding(await operations.read(operationId),conversationId,expectedBatchId,hash);
  if(!binding)sourceNotAuthorized();
  if(!sources.some(source=>source.operationId===operationId))sources.push(binding);
 };
 if(request.discoveryReference){
  const ref=request.discoveryReference;await add(ref.operationId,ref.batchId,executorAccessHash(ref.accessKey));
 }
 const run=request.discoveryRunReference;
 if(previousTaskId&&!run){
  const parent=await tasks.get(previousTaskId);
  if(!parent||!["complete","failed","cancelled"].includes(parent.status))sourceNotAuthorized();
  const body=JSON.parse(parent.body);
  if(body.conversationId!==conversationId||await tasks.workspaceDiscoveryArchive?.(previousTaskId))sourceNotAuthorized();
  const result=(await tasks.terminal(previousTaskId))?.result as import("../src/domain/types").DiscoveryResponse|undefined;
  if(protectedObservationHistory(body,result))protectedObservationParent=true;
  else {
   if(typeof body.query==="string")history.push({role:"user",text:modelSafeText(body.query)});
   if(typeof result?.message==="string"){
    const message=modelSafeText(result.message);
    const text=supportsWorkPlanResearch(includeResearchMemory)?
     (parent.status==="complete"&&!result.clarification&&!result.clarificationPrompt?latestDeliveredExcerpt(message):undefined):message;
    if(text)history.push({role:"assistant",text});
   }
  }
 }
 if(run){
  if(previousTaskId&&previousTaskId!==run.runId)sourceNotAuthorized();
  const parent=await tasks.get(run.runId);
  if(!parent||!["complete","failed","cancelled"].includes(parent.status))sourceNotAuthorized();
  const body=JSON.parse(parent.body);
  if(body.conversationId!==conversationId)sourceNotAuthorized();
  const authority=await operations.transaction(db=>readExecutorAuthority(db,run.runId));
  if(authority){
   if(authority.conversation_id!==conversationId||authority.turn_id!==body.turnId||!equalExecutorKey(authority.access_hash,run.accessKey))sourceNotAuthorized();
   for(const source of authority.source_bindings)await add(source.operationId,source.batchId,source.accessHash);
  }else{
   const archive=await tasks.workspaceDiscoveryArchive?.(run.runId);
   const ids=archive?.operationIds??(archive?.operationId?[archive.operationId]:[]);
   if(!ids.length)sourceNotAuthorized();
   for(const operationId of ids)await add(operationId,undefined,executorAccessHash(run.accessKey));
  }
  let ownHash=authority?.access_hash??executorAccessHash(run.accessKey);
  let owned=await operations.listForRun(run.runId);
  const binding=(body as import("./runtime-turn-handoff").RuntimeTurnInput).serverRuntimeAction?.binding;
  if(binding){
   const session=await operations.transaction(async db=>(await db.query<{binding:unknown;context:{accessHash:string}}>("SELECT binding,context FROM runtime_action_sessions WHERE session_id=$1",[binding.sessionId])).rows[0]);
   if(!authority||!session||!isDeepStrictEqual(session.binding,binding)||!validWorkspaceDiscoveryKey(session.context.accessHash))sourceNotAuthorized();
   ownHash=session.context.accessHash;
   const origin=await operations.transaction(db=>readExecutorAuthority(db,binding.originRunId));
   if(origin?.access_hash!==ownHash||origin.conversation_id!==conversationId)sourceNotAuthorized();
   for(const source of origin.source_bindings)await add(source.operationId,source.batchId,source.accessHash);
   owned=await operations.transaction(async db=>{
    const rows=await db.query<{operation_id:string}>("SELECT operation_id FROM runtime_action_admissions WHERE context#>>'{executorBinding,sessionId}'=$1",[binding.sessionId]);
    const all:RuntimeOperation[]=[];for(const row of rows.rows){const op=await operations.readInTransaction(db,row.operation_id);if(op)all.push(op);}
    return all;
   });
   if(owned.some(op=>op.conversationId!==conversationId||op.input.executorSessionId!==binding.sessionId||op.input.accessHash!==ownHash))sourceNotAuthorized();
  }
  owned.sort((a,b)=>Number(a.input.executorCycle??0)-Number(b.input.executorCycle??0)||
   Number(a.input.executorCallOrder??0)-Number(b.input.executorCallOrder??0)||a.operationId.localeCompare(b.operationId));
  for(const op of owned){
   if(op.kind==="discover-materials"&&["complete","failed","cancelled"].includes(op.status)&&readWorkspaceDiscoveryResult(op.result?.result))
    await add(op.operationId,undefined,ownHash);
   if(op.kind!=="workspace-map"||op.status!=="complete"||!op.runId||!op.turnId)continue;
   const receipt=projectWorkspace?.(op);
   if((receipt?.capability==="workspace_collection"||receipt?.capability==="set_map_control")&&receipt.result)
    workspaceHistory.push({sourceRunId:op.runId,sourceTurnId:op.turnId,receipt});
  }
  const terminal=await tasks.terminal(run.runId),result=terminal?.result as import("../src/domain/types").DiscoveryResponse|undefined;
  if(protectedObservationHistory(body,result))protectedObservationParent=true;
  else {
   if(authority&&previousTaskId===run.runId){
    if(includeResearchMemory){
     const research=await verifiedResearchHistory(operations,parent,body,authority.parent_run_id,[authority.access_hash,ownHash,...sources.map(source=>source.accessHash)],
      includeResearchMemory,projectWorkspace);
     history.push(...research.history);
     researchMemory=research.researchMemory;
     researchContext=research.researchContext;
    }else if(authority.parent_run_id){
     history.push(...await earlierUserQuestions(operations,tasks,conversationId,parent,body,authority.parent_run_id,authority.access_hash));
    }
   }
   if(typeof body.query==="string")history.push({role:"user",text:modelSafeText(body.query)});
   if(typeof result?.message==="string"){
    const message=modelSafeText(result.message);
    const text=!supportsWorkPlanResearch(includeResearchMemory)?message:
     !previousTaskId&&parent.status==="complete"&&!terminal?.error&&!result.clarification&&!result.clarificationPrompt?latestDeliveredExcerpt(message):undefined;
    if(text)history.push({role:"assistant",text});
   }
  }
 }
 const retained=boundedSourceSnapshot(sources,request.discoveryReference?.operationId,selected,researchContext);
 return {sources:retained,protectedObservationParent,workspaceHistory:workspaceHistory.slice(-8),history:modelSafeValue(history),...(researchMemory?{researchMemory}:{}),...(researchContext?{researchContext}:{}),materialContexts:modelSafeValue(retained.map(({operationId,batchId,researchRevision,scope})=>({operationId,batchId,researchRevision,...(scope!==undefined?{scope}:{})}))),materials:modelSafeValue(retained.map(source=>source.result)),...(run?{parentRunId:run.runId}:{})};
}
