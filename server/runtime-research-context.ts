import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {Pool,PoolClient} from "pg";
import type {ResearchDelivery,ResearchDeliveryReceipt} from "../src/domain/research-delivery";
import type {DiscoveryResponse} from "../src/domain/types";
import type {ExecutorLoopAnswer} from "./executor-loop-contract";
import {assertModelContextSafe,modelSafeText} from "./model-context-safety";
import {branchResearchRevisions,supportsEvidenceContinuity,isResearchJudgment,supportsWorkPlanResearch,readResearchUpdate,type ResearchBranchContext,type ResearchContextItem,type ResearchContextVersion,type StoredResearchEvidenceUse} from "./research-summary";
import {matchDeliveredWorkPlan,matchesDeliveredPlanEvidence,type DeliveredResearchWorkPlan} from "./research-work-plan";
import {runtimeActionDigest} from "./runtime-action-admission";
import {bindResearchDeliveryReceipts} from "./runtime-research-delivery-receipts";
import {assertRuntimeActionPrivateInput} from "./runtime-action-privacy";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {TaskConflict} from "./task-store";

export const researchDeliverySchema=`
 CREATE TABLE IF NOT EXISTS runtime_research_deliveries (
  run_id uuid PRIMARY KEY REFERENCES runtime_agui_runs(id),
  turn_id uuid NOT NULL, version text NOT NULL, parent_run_id uuid, parent_version text,
  items jsonb NOT NULL, work_plan jsonb
 );
 ALTER TABLE runtime_research_deliveries ADD COLUMN IF NOT EXISTS work_plan jsonb;
 ALTER TABLE runtime_research_deliveries ADD COLUMN IF NOT EXISTS receipt_refs jsonb;
 ALTER TABLE runtime_research_deliveries ADD COLUMN IF NOT EXISTS delivery_seal text;`;

const digest=(value:string)=>createHash("sha256").update(value).digest("hex");
export const researchDeliveryVersion=(sourceRunId:string,sourceTurnId:string,message:string):ResearchContextVersion=>({
 version:digest(JSON.stringify([sourceRunId,sourceTurnId,message])),sourceRunId,sourceTurnId,
});

export function safeResearchValue(value:unknown,hashes:string[]){
 const text=JSON.stringify(value);
 if(hashes.some(hash=>text.includes(hash)))return false;
 try{
  assertModelContextSafe(text);
  assertRuntimeActionPrivateInput(value,hashes);
  return true;
 }catch{return false;}
}

type ObservationMarker={evidenceLevel?:string;observationEvidence?:unknown;id?:string};
function protectedReference(value:unknown){
 const ref=value as ObservationMarker|undefined;
 return ref?.evidenceLevel==="observation-file"||!!ref?.observationEvidence||
  typeof ref?.id==="string"&&ref.id.startsWith("observation:");
}

/** A terminal's observation-derived text shares the source's protection. */
export function researchObservationHistory(saved:unknown,terminal:unknown){
 const body=saved as (Partial<RuntimeTurnInput>&{observationCheck?:unknown})|undefined;
 const result=terminal as (Partial<DiscoveryResponse>&{observationCheck?:unknown;observationCheckResult?:unknown})|undefined;
 const selected=body?.serverExecutorInput?.selectedContext;
 const original=body?.serverRuntimeAction?.context;
 return !!(selected?.observationHistory?.length||original?.observationHistory?.length||
  Object.keys(original?.observationTargets??{}).length||body?.observationCheck||
  body?.context?.attachedScope?.some(item=>item?.kind==="observation")||result?.observationCheckResult||
  result?.observationCheck||
  result?.runtimeActionReceipts?.some(receipt=>receipt?.capability==="read_observation")||
  result?.answerNotes?.references?.some(protectedReference)||
  selected?.answerReferences?.some(fact=>protectedReference(fact.reference))||
  result?.answerReferenceFacts?.some(fact=>protectedReference(fact.reference)));
}

type StoredResearchItem=ResearchContextItem&{contentHash:string};
type ResearchDeliveryRow={
 version:string;turn_id:string;parent_run_id:string|null;parent_version:string|null;items:StoredResearchItem[];
 work_plan?:DeliveredResearchWorkPlan|null;receipt_refs?:ResearchDeliveryReceipt[]|null;delivery_seal?:string|null;
};

function sealResearchDelivery(row:ResearchDeliveryRow){
 return runtimeActionDigest({schema:1,version:row.version,turnId:row.turn_id,parentRunId:row.parent_run_id,
  parentVersion:row.parent_version,items:row.items,workPlan:row.work_plan??null,receipts:row.receipt_refs});
}

function awaitingResearchInput(response:Partial<DiscoveryResponse>|undefined){
 return !!(response?.clarification||response?.clarificationPrompt||response?.questionCheck);
}

export function requiresUnifiedResearchDelivery(body:Partial<RuntimeTurnInput>|null|undefined,response:Partial<DiscoveryResponse>|undefined){
 return body?.serverRuntimeAction?.binding.researchDelivery==="unified-v1"&&!awaitingResearchInput(response);
}

export function validResearchDelivery(row:ResearchDeliveryRow|null|undefined,required=false){
 if(!row)return false;
 if(row.receipt_refs==null&&row.delivery_seal==null)return !required;
 return Array.isArray(row.receipt_refs)&&row.delivery_seal===sealResearchDelivery(row);
}

function researchDeliveryView(row:ResearchDeliveryRow):ResearchDelivery|undefined{
 if(!row.receipt_refs||!validResearchDelivery(row))return;
 const parent=row.parent_run_id&&row.parent_version?{runId:row.parent_run_id,version:row.parent_version}:undefined;
 return {schema:1,version:row.version,...(parent?{parent}:{}),receipts:row.receipt_refs};
}

export async function readResearchDelivery(db:Pool,id:string,archivedMessage?:string){
 const {rows:[row]}=await db.query<ResearchDeliveryRow&{published:ResearchDelivery;message:string}>(`
  SELECT delivery.*,ending.event#>'{result,oneearth,researchDelivery}' AS published,
   ending.event#>>'{result,oneearth,response,message}' AS message
  FROM runtime_research_deliveries delivery
  JOIN runtime_agui_runs agui ON agui.id=delivery.run_id AND agui.turn_id=delivery.turn_id AND agui.terminal
  JOIN runtime_agui_events ending ON ending.run_id=agui.id AND ending.event->>'type'='RUN_FINISHED'
   AND ending.event#>>'{result,oneearth,messageId}'=agui.id::text
  WHERE delivery.run_id=$1 AND delivery.receipt_refs IS NOT NULL
 `,[id]);
 if(!row||typeof row.message!=="string"||(archivedMessage!==undefined&&modelSafeText(archivedMessage)!==row.message)||
  researchDeliveryVersion(id,row.turn_id,row.message).version!==row.version)return;
 const view=researchDeliveryView(row);
 if(view&&isDeepStrictEqual(view,row.published))return view;
}

export function projectResearchContext(version:ResearchContextVersion,stored:ResearchDeliveryRow,safeOrigins:ReadonlyMap<string,string>,evidenceContinuity=false,verifiedUse?:(use:StoredResearchEvidenceUse)=>boolean):ResearchBranchContext{
 const items=stored.items.filter(item=>safeOrigins.get(item.source.sourceRunId)===item.source.version).map(({contentHash:_hash,evidenceUses,...item})=>{
  if(!evidenceContinuity)return item;
  const validUses=evidenceUses?.filter(use=>use.level!=="observed"||verifiedUse?.(use));
  const observed=evidenceUses?.filter(use=>use.level==="observed")??[];
  if(item.status==="active"&&isResearchJudgment(item)&&(!observed.length||observed.some(use=>!verifiedUse?.(use))))
   return withoutContent(item,"review");
  return {...item,...(validUses?.length?{evidenceUses:validUses}:{})};
 });
 const delivery=researchDeliveryView(stored);
 return {...version,items:reviewDependencies(items),...(delivery?{delivery}:{})};
}

function withoutContent<T extends ResearchContextItem>(item:T,status:"review"|"withdrawn"):T{
 const {text:_text,evidence:_evidence,evidenceUses:_uses,...rest}=item;
 return {...rest,status} as T;
}

function snapshotEvidence(uses:NonNullable<ExecutorLoopAnswer["researchEvidence"]>,hashes:string[]):StoredResearchEvidenceUse[]{
 return uses.filter(use=>use.origin.kind!=="observation")
  .map(({use,level,origin})=>({use,level,origin}))
  .filter(use=>safeResearchValue(use,hashes));
}

function reviewDependencies<T extends ResearchContextItem>(items:T[]):T[]{
 const invalid=new Set(items.filter(item=>item.status!=="active").map(item=>item.id));
 const ids=new Set(items.map(item=>item.id));
 let previous=-1;
 while(previous!==invalid.size){
  previous=invalid.size;
  for(const item of items)if(item.dependsOn?.some(id=>!ids.has(id)||invalid.has(id)))invalid.add(item.id);
 }
 return items.map(item=>item.status==="active"&&invalid.has(item.id)?withoutContent(item,"review"):item);
}

// Preserve the whole assertion, including its qualifications and negation.
function exactOnce(text:string,quote:string){
 const index=text.indexOf(quote);
 if(index<0||text.indexOf(quote,index+1)>=0)return false;
 const before=text.slice(0,index).trimEnd(),after=text.slice(index+quote.length).trimStart();
 const linePrefix=text.slice(text.lastIndexOf("\n",index-1)+1,index);
 const begins=!before||/[。！？.!?]$/u.test(before)||/^\s*(?:[-*+] |\d+[.)] )?$/u.test(linePrefix);
 const ends=!after||/[。！？.!?]$/u.test(quote)||/^[。！？.!?](?:\s|$)/u.test(after);
 return begins&&ends;
}
const inheritedItemLimit=32;

function applyResearchUpdate(parent:StoredResearchItem[],version:ResearchContextVersion,query:string,decision:ExecutorLoopAnswer|undefined,
 message:string,hashes:string[],evidenceContinuity:boolean):StoredResearchItem[]{
 const items=new Map(parent.map(item=>[item.id,item]));
 const changes=readResearchUpdate(decision?.researchUpdate)?.changes??[];
 // Retractions and replacements below still address the original IDs.
 const retained=new Set(decision?.retainedFindings??[]);
 const inheritedIds=new Set(items.keys());
 for(const [index,change] of changes.entries()){
  if(!safeResearchValue(change,hashes))continue;
  const {from,quote}=change.anchor;
  const draft=from==="user"?query:decision!.message,delivered=from==="user"?query:message;
  if(!exactOnce(draft,quote))continue;
  const accepted=exactOnce(delivered,quote);
  if(change.kind==="retract"){
   const target=items.get(change.target);
   if(target&&accepted)items.set(target.id,withoutContent(target,"withdrawn"));
   // A withdrawal that did not reach the user leaves the relation unresolved.
   else if(target?.status==="active"&&from==="answer")items.set(target.id,withoutContent(target,"review"));
   continue;
  }
  const previous=change.replaces?items.get(change.replaces):undefined;
  if(change.replaces&&(!previous||previous.category!==change.category))continue;
  const contentHash=digest(change.text);
  const declaredUses=evidenceContinuity&&accepted&&isResearchJudgment(change)?
   decision?.researchEvidence?.filter(entry=>entry.claim===quote):undefined;
  const supportedUses=declaredUses&&snapshotEvidence(declaredUses,hashes);
  const observedCount=declaredUses?.filter(use=>use.level==="observed").length??0;
  const sufficient=observedCount>0&&supportedUses?.filter(use=>use.level==="observed").length===observedCount;
  if(sufficient){
   const same=[...items.values()].find(item=>item.status!=="withdrawn"&&item.category===change.category&&item.contentHash===contentHash&&
    (!change.replaces||change.replaces===item.id));
   if(same){
    items.set(same.id,{...same,source:version,text:change.text,status:"active",dependsOn:change.dependsOn??same.dependsOn,
     evidenceUses:supportedUses});
    retained.add(same.id);
    continue;
   }
  }
  const confirmedReplacement=accepted&&from==="user"&&previous?.status==="active";
  if([...items.values()].some(item=>item.category===change.category&&item.contentHash===contentHash&&
    item.id!==previous?.id&&(item.status==="active"||!confirmedReplacement)))continue;
  if(!accepted&&previous?.status==="withdrawn")continue;
  const duplicate=previous?.contentHash===contentHash&&previous.status==="active";
  if(accepted&&duplicate)continue;
  const id=digest(version.sourceRunId+":"+index).slice(0,24);
  if(accepted&&change.category==="goal"&&[...items.values()].some(item=>item.category==="goal"&&item.status==="active"&&item.id!==previous?.id))continue;
  if(previous)items.set(previous.id,withoutContent(previous,accepted?"withdrawn":"review"));
  const evidence=accepted&&!evidenceContinuity?decision?.researchEvidence?.flatMap(entry=>{
   // A verified evidence use must refer to this same delivered statement.
   return entry.origin.kind!=="observation"&&quote.includes(entry.use)&&safeResearchValue(entry.origin,hashes)?[entry.origin]:[];
  }).slice(0,6):undefined;
  const eligible=accepted&&(!evidenceContinuity||!isResearchJudgment(change)||sufficient);
  items.set(id,{id,category:change.category,status:eligible?"active":"review",source:version,contentHash,
   ...(accepted?{text:change.text}:{}),...(previous?{replaces:previous.id}:{}),
   ...(change.dependsOn?{dependsOn:change.dependsOn}:{}),...(evidence?.length?{evidence}:{}),
   ...(supportedUses?.length?{evidenceUses:supportedUses}:{})});
 }
 const remaining=[...items.values()].map(item=>
  evidenceContinuity&&inheritedIds.has(item.id)&&item.category!=="open-question"&&item.status==="active"&&!retained.has(item.id)?
   (isResearchJudgment(item)?withoutContent(item,"review"):{...item,status:"review" as const}):item);
 const priority=(item:StoredResearchItem)=>item.status==="active"&&(item.category==="goal"||item.category==="constraint")?2:
  item.status==="active"?1:0;
 return reviewDependencies(remaining.sort((a,b)=>priority(a)-priority(b)).slice(-inheritedItemLimit));
}

type DeliveryInput={
 body:RuntimeTurnInput;access_hash:string;parent_run_id:string|null;parent_version:string|null;decision:ExecutorLoopAnswer|null;
 parent_turn_id:string|null;parent_body:RuntimeTurnInput|null;parent_terminal:{result?:DiscoveryResponse}|null;parent_delivery:ResearchDeliveryRow|null;
};

async function readDeliveredBaseline(db:PoolClient,context:ResearchBranchContext,conversationId:string){
 const {rows:[stored]}=await db.query<{body:RuntimeTurnInput;terminal:{result?:DiscoveryResponse}|null;delivery:ResearchDeliveryRow}>(`
  SELECT COALESCE(worker.body,chat.body)::jsonb AS body,COALESCE(ending.payload,chat.terminal) AS terminal,to_jsonb(delivery) AS delivery
  FROM runtime_research_deliveries delivery
  JOIN runtime_agui_runs agui ON agui.id=delivery.run_id AND agui.turn_id=delivery.turn_id AND agui.terminal
  JOIN runtime_executor_run_authority authority ON authority.run_id=agui.id AND authority.conversation_id=agui.thread_id AND authority.turn_id=agui.turn_id
  JOIN runtime_chat_messages chat ON chat.id=agui.id
  LEFT JOIN runtime_tasks worker ON worker.id=agui.id
  LEFT JOIN LATERAL (
   SELECT payload FROM runtime_events WHERE id=worker.id AND NOT(payload ? 'cancellationReceipt')
    AND NOT(payload ? 'remoteStop' AND NOT(payload ? 'error' OR payload ? 'result'))
   ORDER BY seq DESC LIMIT 1
  ) ending ON true
  WHERE delivery.run_id=$1 AND delivery.turn_id=$2 AND delivery.version=$3 AND agui.thread_id=$4
   AND COALESCE(worker.status,chat.status)='complete'
 `,[context.sourceRunId,context.sourceTurnId,context.version,conversationId]);
 const message=stored?.terminal?.result?.message;
 if(!stored||typeof message!=="string"||researchObservationHistory(stored.body,stored.terminal?.result)||
  !validResearchDelivery(stored.delivery,requiresUnifiedResearchDelivery(stored.body,stored.terminal?.result))||
  researchDeliveryVersion(context.sourceRunId,context.sourceTurnId,modelSafeText(message)).version!==context.version)
  throw new TaskConflict("已核对的分支研究状态已改变。");
 return stored.delivery.items;
}

export async function saveResearchDelivery(db:PoolClient,runId:string,turnId:string,conversationId:string,response:DiscoveryResponse){
 const {rows:[current]}=await db.query<DeliveryInput>(`
  SELECT saved.body,authority.access_hash,authority.parent_run_id,prior.version AS parent_version,
   prior_agui.turn_id AS parent_turn_id,prior_body.body AS parent_body,
   COALESCE(prior_ending.payload,prior_chat.terminal) AS parent_terminal,to_jsonb(prior) AS parent_delivery,call.decision
  FROM runtime_executor_run_authority authority
  JOIN runtime_chat_messages chat ON chat.id=authority.run_id
  LEFT JOIN runtime_tasks worker ON worker.id=authority.run_id
  CROSS JOIN LATERAL (SELECT COALESCE(worker.body,chat.body)::jsonb AS body) saved
  JOIN runtime_action_sessions session ON session.active_run_id=authority.run_id AND session.active_turn_id=authority.turn_id
   AND session.binding=saved.body#>'{serverRuntimeAction,binding}'
  LEFT JOIN LATERAL (
   SELECT CASE WHEN c.state='complete' AND c.error IS NULL AND c.decision->>'kind'='answer'
    AND c.input->'binding'=session.binding THEN c.decision END AS decision
   FROM runtime_action_calls c WHERE c.session_id=session.session_id ORDER BY c.phase DESC LIMIT 1
  ) call ON true
  LEFT JOIN runtime_executor_run_authority prior_authority ON prior_authority.run_id=authority.parent_run_id
   AND prior_authority.conversation_id=authority.conversation_id AND prior_authority.run_id::text=saved.body->>'previousTaskId'
  LEFT JOIN runtime_agui_runs prior_agui ON prior_agui.id=prior_authority.run_id AND prior_agui.terminal
   AND prior_agui.turn_id=prior_authority.turn_id AND prior_agui.thread_id=prior_authority.conversation_id
  LEFT JOIN runtime_research_deliveries prior ON prior.run_id=prior_agui.id AND prior.turn_id=prior_agui.turn_id
  LEFT JOIN runtime_chat_messages prior_chat ON prior_chat.id=prior_agui.id
  LEFT JOIN runtime_tasks prior_worker ON prior_worker.id=prior_agui.id
  LEFT JOIN LATERAL (
   SELECT payload FROM runtime_events WHERE id=prior_worker.id AND NOT(payload ? 'cancellationReceipt')
    AND NOT(payload ? 'remoteStop' AND NOT(payload ? 'error' OR payload ? 'result'))
   ORDER BY seq DESC LIMIT 1
  ) prior_ending ON true
  CROSS JOIN LATERAL (SELECT COALESCE(prior_worker.body,prior_chat.body)::jsonb AS body) prior_body
  WHERE authority.run_id=$1 AND authority.turn_id=$2 AND authority.conversation_id=$3
   AND saved.body#>>'{serverRuntimeAction,binding,adapter,revision}'=ANY($4::text[])
 `,[runId,turnId,conversationId,branchResearchRevisions]);
 if(!current||researchObservationHistory(current.body,response)||current.decision?.researchEvidence?.some(use=>use.origin.kind==="observation"))return;
 const version=researchDeliveryVersion(runId,turnId,response.message);
 const originalParent=current.body.previousTaskId===current.parent_run_id?current.parent_run_id:null;
 const priorMessage=current.parent_terminal?.result?.message;
 const priorVersion=originalParent&&current.parent_turn_id&&typeof priorMessage==="string"&&
  !researchObservationHistory(current.parent_body??undefined,current.parent_terminal?.result)?
  researchDeliveryVersion(originalParent,current.parent_turn_id,modelSafeText(priorMessage)).version:null;
 const expected=current.body.serverExecutorInput?.researchContext;
 const isContinuation=!!current.body.serverRuntimeAction?.claimParentHash;
 if(expected?.sourceRunId===originalParent&&current.parent_version&&current.parent_version!==priorVersion)
  throw new TaskConflict("原分支研究终稿版本已改变。");
 if(expected?.sourceRunId===originalParent&&current.parent_version&&expected.version!==current.parent_version)
  throw new TaskConflict("原分支研究版本无法核对。");
 // The parent snapshot exposed to this phase is an upper bound. A clarification
 // resume has the original session's input and can carry only its delivered parent.
 const directBaseline=priorVersion&&current.parent_version===priorVersion&&(isContinuation||expected?.version===priorVersion);
 if(directBaseline&&!validResearchDelivery(current.parent_delivery,
  requiresUnifiedResearchDelivery(current.parent_body,current.parent_terminal?.result)))
  throw new TaskConflict("原分支研究交付内容无法核对。");
 const baseline=directBaseline?current.parent_delivery?.items??[]:
  expected?.items.length&&originalParent&&expected.sourceRunId!==originalParent?await readDeliveredBaseline(db,expected,conversationId):[];
 const binding=current.body.serverRuntimeAction?.binding;
 const revision=binding?.adapter.revision;
 const evidenceContinuity=supportsEvidenceContinuity(revision);
 const inherited=baseline.flatMap(item=>{
  if(isContinuation&&!evidenceContinuity)return [item];
  const exposed=expected?.items.find(value=>value.id===item.id);
  if(exposed){
   if(!evidenceContinuity)return [exposed.status==="review"?withoutContent(item,"review"):item];
   const {evidenceUses:_oldUses,evidence:_oldOrigins,...remaining}=item;
   return [{...remaining,status:exposed.status,text:exposed.text,...(exposed.evidenceUses?.length?{evidenceUses:exposed.evidenceUses}:{})}];
  }
  return [];
 });
 const items=applyResearchUpdate(inherited,version,modelSafeText(current.body.query),
  response.clarification?undefined:current.decision??undefined,response.message,[current.access_hash],evidenceContinuity);
 const decision=current.decision;
 const workPlan:DeliveredResearchWorkPlan|undefined=supportsWorkPlanResearch(revision)&&
  !response.clarification&&!response.clarificationPrompt&&decision?.researchWorkPlan?
  matchDeliveredWorkPlan(decision.message,response.message,version,decision.researchWorkPlan):undefined;
 if(workPlan&&evidenceContinuity&&decision?.researchEvidence&&matchesDeliveredPlanEvidence(decision.message,response.message)){
  workPlan.evidenceUses=snapshotEvidence(decision.researchEvidence,[current.access_hash]);
 }
 const workPlanToStore=workPlan&&safeResearchValue(workPlan,[current.access_hash])?workPlan:null;
 const unified=requiresUnifiedResearchDelivery(current.body,response);
 if(unified&&!decision)throw new TaskConflict("本轮科研终稿缺少已确认的模型决定。");
 const receiptRefs=unified&&binding?
  await bindResearchDeliveryReceipts(db,runId,turnId,binding,response.runtimeActionReceipts??[]):null;
 const row:ResearchDeliveryRow={version:version.version,turn_id:turnId,parent_run_id:originalParent,parent_version:priorVersion,
  items,work_plan:workPlanToStore,receipt_refs:receiptRefs};
 // The existing version binds the run and delivered text. The seal checks the
 // immutable state associated with that version without changing legacy IDs.
 row.delivery_seal=receiptRefs?sealResearchDelivery(row):null;
 await db.query(`INSERT INTO runtime_research_deliveries(run_id,turn_id,version,parent_run_id,parent_version,items,work_plan,receipt_refs,delivery_seal)
  VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[runId,turnId,row.version,row.parent_run_id,row.parent_version,JSON.stringify(row.items),
  row.work_plan?JSON.stringify(row.work_plan):null,receiptRefs?JSON.stringify(receiptRefs):null,row.delivery_seal]);
 return researchDeliveryView(row);
}
