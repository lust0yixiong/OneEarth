import type { AdvanceRecord } from "./advance-draft";
import { randomId } from "./id";
import { accountKey, accountLocal, accountPrefix, accountSignal } from "./account-runtime";
import {observationRestrictedMessage,observationRestrictedQuestion} from "./observation-delivery";
import {readOneEarthAgUiInterruptRecord} from "./native-ag-ui";
import {loadResearchRecord,readArchivedChatTrace} from "./runtime-client";
import {mergeTaskLifecycle} from "./task-lifecycle-client";
import {mergeNativeRunProcess} from "./native-summary-client";
import {workspaceReceiptAdvances} from "./published-raster-observation";
import type { AnswerReference,Message,RunTrace,WebHit } from "./types";
import type { WorkspaceSnapshot } from "./store";
import {readResearchRangeScope,type ResearchRange} from "./research-range";
import {mergeWorkspaceActionEffects} from "./workspace-action-effect";
import {mergeCataloguePresentation} from "./catalogue-presentation";
import {validWorkspaceDiscoveryKey} from "./workspace-discovery";
import {workspaceIdPattern} from "./workspace-research-state";

const databaseName = "oneearth.sessions.v1";
export const legacySession = "legacy-workspace-v1";

export interface SessionSummary {
  id: string;
  title: string;
  firstQuestion?: string;
  updatedAt: number;
}
export interface SessionRecord {
  workspace: WorkspaceSnapshot;
  messages: Message[];
  legacyResearchRange:ResearchRange|null;
}

let connection: Promise<IDBDatabase> | undefined;
function database() {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open(accountKey(databaseName), 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        db.createObjectStore("sessions", { keyPath: "id" });
        db.createObjectStore("workspaces");
        const messages = db.createObjectStore("messages", { keyPath: ["session", "id"] });
        messages.createIndex("session", "session");
        db.createObjectStore("favorites");
      };
      open.onsuccess = () => {
        open.result.onversionchange = () => { open.result.close(); connection = undefined; };
        if (accountSignal.aborted) { open.result.close(); reject(accountSignal.reason); return; }
        accountSignal.addEventListener("abort", () => open.result.close(), {once:true});
        resolve(open.result);
      };
      open.onerror = () => reject(open.error);
    }).catch((error) => { connection = undefined; throw error; });
  }
  return connection;
}
function completed(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || Error("会话存储写入中断"));
    tx.onerror = () => reject(tx.error);
  });
}
function result<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function matchingWorkspaceReceipt(message:Message) {
  const receipt=message.workspaceReceipt;
  return receipt?.turnId===message.replyTo && receipt?.effectId==="workspace:"+message.id ? receipt : undefined;
}

function mergeCancelledLifecycle(previous:Message|undefined, incoming:Message) {
  if(!previous || previous.role!=="assistant" || incoming.role!=="assistant" || previous.replyTo!==incoming.replyTo ||
    previous.taskLifecycle?.runtimePhase?.phase!=="cancelled" || incoming.taskLifecycle?.runtimePhase?.phase!=="cancelled")return;
  return mergeTaskLifecycle(previous.taskLifecycle,incoming.taskLifecycle);
}

function mergeInterrupt(previous:Message,incoming:Message):Message["nativeInterrupt"] {
  const next=incoming.nativeInterrupt, current=previous.nativeInterrupt;
  if(previous.role!=="assistant" || incoming.role!=="assistant" || previous.replyTo!==incoming.replyTo
    || !next || next.id!==previous.id)return current;
  if(!current || (current.status==="pending" && next.status!=="pending") ||
    (current.status==="unavailable" && next.status==="cancelled"))return next;
  // A repaired server projection may add the durable v2 origin marker to an
  // already cached card without changing its claim or terminal identity.
  if(next.runtimeAction&&!current.runtimeAction&&current.status===next.status&&current.resumedBy===next.resumedBy&&
    current.operation?.operationId===next.operation?.operationId&&current.operation?.stepId===next.operation?.stepId)
    return {...current,runtimeAction:true};
  return current;
}

function withArchivedTrace(message:Message,source:Message|undefined) {
  if(!source?.runTrace || !canAttachTrace(message,source) || source.failed || source.role!=="assistant")return message;
  const runTrace=mergeNativeRunProcess(message.id,message.runTrace,source.runTrace);
  return runTrace===message.runTrace ? message : {...message,runTrace};
}

function canAttachTrace(message:Message,source:{id:string;replyTo?:string;text:string}) {
  return message.role==="assistant" && !message.failed &&
    message.taskLifecycle?.runtimePhase?.phase==="complete" &&
    message.id===source.id && message.replyTo===source.replyTo && message.text===source.text;
}

function protectedReference(ref:AnswerReference){
  return ref.kind==="asset"&&(ref.evidenceLevel==="observation-file"||!!ref.observationEvidence||ref.id.startsWith("observation:"));
}

function protectedScope(scope:Message["attachedScope"]){
  return !!scope?.some(item=>item.kind==="observation"||item.kind==="reference"&&protectedReference(item.reference));
}
function hasProtectedObservation(message:Message){
  if(message.observationView)return true;
  if(message.role==="user")return protectedScope(message.attachedScope);
  const refs=[...(message.answerNotes?.references??[]),...(message.answerReferenceFacts??[]).map(fact=>fact.reference)];
  return refs.some(protectedReference);
}
function observationPlaceholder(message:Message):Message{
  const {id,role,time,replyTo,chatMessage,taskLifecycle,failed}=message;
  return {id,role,time,replyTo,chatMessage,taskLifecycle,failed,text:role==="user"?observationRestrictedQuestion:observationRestrictedMessage,
    observationView:"restricted"};
}

export async function refreshObservationMessages(sessionId:string,messages:Message[],read=loadResearchRecord):Promise<Message[]>{
  const protectedTurns=new Set(messages.filter(message=>message.role==="user"&&hasProtectedObservation(message)).map(message=>message.id));
  const paired=new Map<string,{question?:string;restricted:boolean}>();
  const checked=await Promise.all(messages.map(async message=>{
    if(message.role!=="assistant"||(!hasProtectedObservation(message)&&!protectedTurns.has(message.replyTo??"")))return message;
    const hidden=observationPlaceholder(message);
    const saved=await read(message.id).catch(()=>undefined);
    const authorized=saved?.id===message.id&&saved.conversationId===sessionId&&saved.turnId===message.replyTo&&saved.result.observationView==="authorized";
    if(message.replyTo&&!paired.get(message.replyTo)?.restricted)paired.set(message.replyTo,
      authorized?{question:saved.question,restricted:false}:{restricted:true});
    if(!authorized)return hidden;
    const reply=saved.result,nativeInterrupt=readOneEarthAgUiInterruptRecord(saved.interrupt,saved.id);
    return {...hidden,text:reply.message,observationView:"authorized" as const,answerNotes:reply.answerNotes,
      answerReferenceFacts:reply.answerReferenceFacts,runTrace:readArchivedChatTrace(saved,saved,reply.message),nativeInterrupt,
      clarification:reply.clarification,clarificationPrompt:reply.clarificationPrompt};
  }));
  return checked.map(message=>{
    if(message.role!=="user")return message;
    const view=paired.get(message.id);
    if(view?.restricted||!view&&protectedTurns.has(message.id))return observationPlaceholder(message);
    if(view?.question!==undefined)return {...message,text:view.question,observationView:"authorized"};
    return message;
  });
}

export function mergeMessages(existing: Message[], incoming: Message[]) {
  const messages = new Map(existing.map(message => [message.id, message]));
  let changed = false;
  for (const message of incoming) {
    const previous = messages.get(message.id);
    const receipt=matchingWorkspaceReceipt(message);
    const prior=previous && matchingWorkspaceReceipt(previous);
    if(previous&&message.observationView&&previous.role===message.role&&previous.replyTo===message.replyTo){
      messages.set(message.id,message);
      changed=true;
      continue;
    }
    const cataloguePresentation=mergeCataloguePresentation(previous?.cataloguePresentation,message.cataloguePresentation);
    const workspaceEffects=mergeWorkspaceActionEffects(previous?.workspaceEffects,message.workspaceEffects);
    if (!previous || (previous.failed && !message.failed) ||
      (previous.failed && previous.retry && message.failed && !message.retry && previous.replyTo===message.replyTo) ||
      (receipt && previous.replyTo===message.replyTo && (!prior || workspaceReceiptAdvances(prior,receipt)))) {
      const merged=withArchivedTrace(message,previous);
      messages.set(message.id,cataloguePresentation===merged.cataloguePresentation&&workspaceEffects===merged.workspaceEffects?merged:{...merged,cataloguePresentation,workspaceEffects});
      changed = true;
    }else if(previous){
      const taskLifecycle=mergeCancelledLifecycle(previous,message);
      const nativeInterrupt=mergeInterrupt(previous,message);
      const trace=withArchivedTrace(previous,message);
      const recoveredBatches=previous.role==="assistant"&&message.role==="assistant"&&previous.replyTo&&
        previous.replyTo===message.replyTo&&previous.text===message.text&&
        !previous.workspaceDiscoveries?.length&&message.workspaceDiscoveries?.length?message.workspaceDiscoveries:undefined;
      const enriched=recoveredBatches?{...trace,workspaceDiscoveries:recoveredBatches,
        answerNotes:message.answerNotes,answerReferenceFacts:message.answerReferenceFacts}:trace;
      if(enriched!==previous || (taskLifecycle && taskLifecycle!==previous.taskLifecycle) || nativeInterrupt!==previous.nativeInterrupt||
        cataloguePresentation!==previous.cataloguePresentation||workspaceEffects!==previous.workspaceEffects){
        messages.set(message.id,{...enriched,taskLifecycle:taskLifecycle??previous.taskLifecycle,cataloguePresentation,workspaceEffects,
          nativeInterrupt,clarificationPrompt:nativeInterrupt?.kind==="question-check" ? previous.clarificationPrompt : nativeInterrupt?.prompt??previous.clarificationPrompt});
        changed=true;
      }
    }
  }
  for(const message of messages.values()){
    if(message.role!=="assistant"||message.observationView!=="restricted"||!message.replyTo)continue;
    const question=messages.get(message.replyTo);
    if(question?.role!=="user")continue;
    const hidden=observationPlaceholder(question);
    if(question.observationView==="restricted"&&question.text===hidden.text&&Object.keys(question).every(key=>Object.hasOwn(hidden,key)))continue;
    messages.set(question.id,hidden);
    changed=true;
  }
  return changed ? [...messages.values()].sort((a, b) => a.time - b.time || a.id.localeCompare(b.id)) : existing;
}
export async function sessionSummaries(): Promise<SessionSummary[]> {
  const db = await database();
  const tx=db.transaction(["sessions","messages"]);
  const rows:SessionSummary[]=await result(tx.objectStore("sessions").getAll());
  const messages=tx.objectStore("messages").index("session");
  const summaries=await Promise.all(rows.map(async row=>{
    if(!row.firstQuestion||row.firstQuestion===observationRestrictedQuestion)return row;
    const stored=await result(messages.getAll(row.id));
    const history=stored.map(item=>item.message as Message);
    const protectedTurns=new Set(history.filter(item=>item.role==="assistant"&&hasProtectedObservation(item)).map(item=>item.replyTo));
    const protectedTitle=history.some(item=>item.role==="user"&&item.text.slice(0,100)===row.firstQuestion&&
      (hasProtectedObservation(item)||protectedTurns.has(item.id)));
    return protectedTitle?{...row,title:observationRestrictedQuestion,firstQuestion:observationRestrictedQuestion}:row;
  }));
  return summaries.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}
function messagesIn(tx: IDBTransaction, id: string): Promise<Message[]> {
  return result(tx.objectStore("messages").index("session").getAll(id)).then((rows) =>
    mergeMessages([], rows.map((row) => row.message)),
  );
}
export async function sessionMessages(id: string) {
  const db = await database();
  const messages=await messagesIn(db.transaction("messages"), id);
  return refreshObservationMessages(id,messages);
}
export async function readSessionMessage(sessionId: string, id: string): Promise<Message | null> {
  const db = await database();
  const row = await result(db.transaction("messages").objectStore("messages").get([sessionId, id]));
  const message:Message|undefined=row?.message;
  if(!message)return null;
  if(message.role==="user")return (await sessionMessages(sessionId)).find(item=>item.id===id)??null;
  const parent=message.replyTo&&!hasProtectedObservation(message)?
    await result(db.transaction("messages").objectStore("messages").get([sessionId,message.replyTo])):undefined;
  return (await refreshObservationMessages(sessionId,[message,...(parent?.message?[parent.message as Message]:[])]))[0]??null;
}
export async function readSession(id: string): Promise<SessionRecord | null> {
  const db = await database();
  const tx = db.transaction(["workspaces", "messages"]);
  const workspaces=tx.objectStore("workspaces");
  const [workspace, messages, researchRange] = await Promise.all([
    result(workspaces.get(id)), messagesIn(tx, id), result(workspaces.get(["research-range",id])),
  ]);
  const legacyResearchRange=researchRange && readResearchRangeScope(researchRange.scope) ? researchRange as ResearchRange : null;
  if(!workspace)return null;
  return {workspace,messages:await refreshObservationMessages(id,messages),legacyResearchRange};
}

// Each message has its own primary key. Two tabs can commit to the same
// conversation without replacing either the other tab's log or its workspace.
export async function writeSession(
  id: string, title: string, workspace?: WorkspaceSnapshot, messages: Message[] = [], migrate = false,
) {
  const db = await database();
  const stores = ["sessions", ...(workspace ? ["workspaces"] : []), ...(messages.length ? ["messages"] : []), ...(migrate ? ["favorites"] : [])];
  const tx = db.transaction(stores, "readwrite");
  const summaries = tx.objectStore("sessions");
  const previous = summaries.get(id);
  let written = false;
  previous.onsuccess = () => {
    const old: SessionSummary | undefined = previous.result;
    if (migrate && old) return;
    written = true;
    if (workspace) tx.objectStore("workspaces").put(workspace, id);
    const protectedTurns=new Set(messages.filter(message=>message.role==="assistant"&&hasProtectedObservation(message)).map(message=>message.replyTo));
    const firstUser=messages.find(message=>message.role==="user");
    const firstQuestion=old?.firstQuestion||firstUser?.text.slice(0,100);
    const summary={id,firstQuestion,title:firstQuestion||title||old?.title||"新对话",updatedAt:Date.now()};
    const hideTitle=(message:Message)=>{
      const excerpt=message.text.slice(0,100);
      if(excerpt!==summary.firstQuestion&&excerpt!==summary.title)return;
      summary.title=observationRestrictedQuestion;
      summary.firstQuestion=observationRestrictedQuestion;
      summaries.put(summary);
    };
    summaries.put(summary);
    for (const message of messages) {
      const records=tx.objectStore("messages");
      const row={session:id,id:message.id,message};
      if(hasProtectedObservation(message)||message.role==="user"&&protectedTurns.has(message.id)){
        records.put({...row,message:observationPlaceholder(message)});
        if(message.role==="user")hideTitle(message);
        else if(message.replyTo){
          const question=records.get([id,message.replyTo]);
          question.onsuccess=()=>{
            const cached:Message|undefined=question.result?.message;
            if(cached?.role!=="user")return;
            records.put({session:id,id:cached.id,message:observationPlaceholder(cached)});
            hideTitle(cached);
          };
        }
        continue;
      }
      if(!message.nativeInterrupt && !message.workspaceEffect && !message.workspaceEffects &&
        message.taskLifecycle?.runtimePhase?.phase!=="cancelled" && message.taskLifecycle?.runtimePhase?.phase!=="complete"){
        records.put(row);
        continue;
      }
      const existing=records.get([id,message.id]);
      existing.onsuccess=()=>{
        const previous:Message|undefined=existing.result?.message;
        if(previous && !previous.failed && message.nativeInterrupt){
          const nativeInterrupt=mergeInterrupt(previous,message);
          if(nativeInterrupt!==previous.nativeInterrupt)
            records.put({...row,message:{...previous,nativeInterrupt,clarificationPrompt:nativeInterrupt?.kind==="question-check" ? previous.clarificationPrompt : nativeInterrupt?.prompt}});
          return;
        }
        const taskLifecycle=mergeCancelledLifecycle(previous,message);
        if(previous && taskLifecycle){
          if(taskLifecycle!==previous.taskLifecycle)records.put({...row,message:{...previous,taskLifecycle}});
          return;
        }
        const prior=previous&&matchingWorkspaceReceipt(previous),next=matchingWorkspaceReceipt(message);
        if(prior && (!next || !workspaceReceiptAdvances(prior,next)))return;
        records.put({...row,message:{...withArchivedTrace(message,previous),workspaceEffects:mergeWorkspaceActionEffects(previous?.workspaceEffects,message.workspaceEffects)}});
      };
    }
    if (migrate) for (const key of workspace?.saved || []) tx.objectStore("favorites").put(true, key);

  };
  await completed(tx);
  return written;
}

export async function attachArchivedRunTrace(session:string,id:string,turnId:string,text:string,trace:RunTrace,retainedReadings:WebHit[] = []) {
  const db=await database(),tx=db.transaction("messages","readwrite"),records=tx.objectStore("messages");
  const existing=records.get([session,id]);
  let updated:Message|undefined;
  existing.onsuccess=()=>{
    const previous:Message|undefined=existing.result?.message;
    if(!previous || !canAttachTrace(previous,{id,replyTo:turnId,text}))return;
    const runTrace=mergeNativeRunProcess(id,previous.runTrace,trace);
    const answerNotes=previous.answerDelivery&&previous.answerNotes&&retainedReadings.length
      ? {...previous.answerNotes,webSources:retainedReadings} : previous.answerNotes;
    if(runTrace===previous.runTrace && answerNotes===previous.answerNotes)return;
    updated={...previous,runTrace,answerNotes};
    records.put({session,id,message:updated});
  };
  await completed(tx);
  return updated;
}

export async function readFavorites(): Promise<string[]> {
  const db = await database();
  return (await result(db.transaction("favorites").objectStore("favorites").getAllKeys())).map(String);
}
export async function writeFavorite(id: string, selected: boolean) {
  const db = await database();
  const tx = db.transaction("favorites", "readwrite");
  const store = tx.objectStore("favorites");
  if (selected) store.put(true, id);
  else store.delete(id);
  await completed(tx);
}

// Record the run identity before its single POST. A later session only reads
// the task and archive for that identifier.
export interface ChatDelivery {
  id: string;
  attempt: import("./types").DiscoveryAttempt;
  discoveryAccessKey?: string;
}

const operationArchiveKey=(runId:string)=>["discovery-archive-access",runId];
const operationRunKey=(runId:string)=>["discovery-run",runId];
const runIndexPrefix="discovery-runs";
const operationRunIndex=(session:string)=>[runIndexPrefix,session];
export const chatOperationRunsChanged="oneearth-chat-operation-runs-changed";
export type ChatOperationRun={runId:string;conversationId:string;turnId:string;query:string;created:number;accessVerified?:true;resumeParent?:{runId:string;turnId:string}};
export type ChatOperationRunHandle=ChatOperationRun&{accessKey:string;pending?:true};

function operationRun(value:unknown):ChatOperationRun|undefined{
  if(!value||typeof value!=="object")return;
  const row=value as ChatOperationRun;
  if(![row.runId,row.conversationId,row.turnId].every(id=>typeof id==="string"&&workspaceIdPattern.test(id))||
    typeof row.query!=="string"||!Number.isFinite(row.created))return;
  if(row.resumeParent!==undefined&&(!row.resumeParent||![row.resumeParent.runId,row.resumeParent.turnId].every(id=>typeof id==="string"&&workspaceIdPattern.test(id))||
    row.resumeParent.runId===row.runId||row.resumeParent.turnId===row.turnId))return;
  return {runId:row.runId,conversationId:row.conversationId,turnId:row.turnId,query:row.query,created:row.created,
    ...(row.resumeParent?{resumeParent:{runId:row.resumeParent.runId,turnId:row.resumeParent.turnId}}:{}),
    ...(row.accessVerified===true?{accessVerified:true as const}:{})};
}

/** A resume handle is for read-only reconciliation, never a replayable
 * submission. Only the newly generated child key is stored. */
export async function saveNativeResumeDelivery(session:string,
 delivery:{id:string;userMessageId:string;parentRunId:string;parentTurnId:string},accessKey:string):Promise<void>{
 const {id,userMessageId,parentRunId,parentTurnId}=delivery;
 const metadata=operationRun({runId:id,conversationId:session,turnId:userMessageId,query:"",created:Date.now(),
  resumeParent:{runId:parentRunId,turnId:parentTurnId}});
 if(!metadata||!validWorkspaceDiscoveryKey(accessKey))throw Error("原确认与本次续接身份无效。");
 const db=await database(),tx=db.transaction("workspaces","readwrite"),store=tx.objectStore("workspaces");
 guardReservedWrite(tx,id);
 // The same run cannot replace a prior delivery, parent link or capability.
 store.add(metadata,operationRunKey(id));
 store.add(accessKey,operationArchiveKey(id));
 appendRunIndex(tx,store,session,id);
 await completed(tx);
 if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(chatOperationRunsChanged,{detail:{conversationId:session}}));
}

export interface PreparedChatDelivery {
  begin(): void | Promise<void>;
  discard(): Promise<void>;
  abandonBeforePost?(): Promise<void>;
}

// Keep uncertain submissions separate from both the accepted index and the
// legacy [session,id] range. Only the original envelope contains a capability.
type PendingChat={nonce:string;metadata:ChatOperationRun;attempt:ChatDelivery["attempt"];accessKey:string;
  stage?:"prepared"|"dispatched";advance?:AdvanceRecord};
const pendingChatKey=(session:string,id:string)=>[0,session,id];
const pendingRange=(session?:string)=>IDBKeyRange.bound(session?[0,session]:[0],session?[0,session,[]]:[0,[]]);
const dispatchBit=(nonce:string)=>"oneearth.chat.dispatched."+nonce;
const reservationKey=(id:string)=>["chat-reservation",id];
const draftBindingKey=(id:string)=>["chat-advance",id];
const dispatchHead=(session:string)=>["chat-dispatch-head",session];
// A rejection from another page, a lookup failure or an old callback cannot
// retract a newer envelope. Recovery may only confirm original acceptance.
const issued=new Map<string,string>();
const issuedKey=(session:string,id:string)=>session+":"+id;
// A legacy direct save must not replace a pending run's capability.
function guardReservedWrite(tx:IDBTransaction,id:string){
  const request=tx.objectStore("workspaces").get(reservationKey(id));
  request.onsuccess=()=>{if(request.result!==undefined)tx.abort();};
}
const changedChat=(session:string)=>{
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(chatOperationRunsChanged,{detail:{conversationId:session}}));
};
function chatConflict():never{throw Error("提交身份或研究记录已变化，请重新核对原任务。");}
function currentDatabase(db:IDBDatabase){
  accountSignal.throwIfAborted();
  if(db.name!==accountKey(databaseName))chatConflict();
}

// No network, timers or other asynchronous work inside a write transaction.
async function chatWrite<T>(work:(store:IDBObjectStore)=>Promise<T>):Promise<T>{
  const db=await database();
  currentDatabase(db);
  const tx=db.transaction("workspaces","readwrite",{durability:"strict"}),done=completed(tx);
  const abort=()=>{try{tx.abort();}catch{/* already closed */}};
  accountSignal.addEventListener("abort",abort,{once:true});
  try{
    const [value]=await Promise.all([work(tx.objectStore("workspaces")),done]);
    currentDatabase(db);
    return value;
  }catch(error){
    abort();
    await done.catch(()=>{});
    throw error;
  }finally{accountSignal.removeEventListener("abort",abort);}
}

function boundRecord(record:AdvanceRecord,session:string,id:string,turnId:string):AdvanceRecord{
  const {owner,stamp,version}=record;
  if(!owner||!stamp||typeof owner.accountId!=="string"||!owner.accountId||typeof owner.workspaceId!=="string"||!owner.workspaceId||
    accountPrefix(owner)!==accountKey("")||owner.conversationId!==session||record.runId!==id||record.turnId!==turnId||
    typeof version!=="string"||!/^(?:0|[1-9][0-9]{0,18})$/u.test(version)||
    typeof stamp.revision!=="string"||!stamp.revision||typeof stamp.attachments!=="string"||!stamp.attachments||
    typeof stamp.pending!=="string"||!stamp.pending||!Number.isSafeInteger(stamp.scopeRevision)||stamp.scopeRevision<0||
    stamp.effectiveParent!==null&&(typeof stamp.effectiveParent!=="string"||!workspaceIdPattern.test(stamp.effectiveParent)))chatConflict();
  // Project explicitly. A caller's live head/token is never persisted.
  return {owner:{accountId:owner.accountId,workspaceId:owner.workspaceId,conversationId:session},runId:id,turnId,version,
    stamp:{revision:stamp.revision,attachments:stamp.attachments,pending:stamp.pending,
      effectiveParent:stamp.effectiveParent,scopeRevision:stamp.scopeRevision}};
}
function marked(row:PendingChat){
  if(row.stage==="dispatched")return true;
  if(row.stage==="prepared")return false;
  if(Object.hasOwn(row,"stage")||Object.hasOwn(row,"advance")||!workspaceIdPattern.test(row.nonce))chatConflict();
  // Compatibility read only. An absent bit proves neither dispatch nor acceptance.
  return accountLocal().getItem(dispatchBit(row.nonce))==="1";
}
function pendingMetadata(row:PendingChat,session:string,id:string):ChatOperationRun{
  const meta=operationRun(row.metadata);
  if(!meta||meta.conversationId!==session||meta.runId!==id||meta.resumeParent||!workspaceIdPattern.test(row.nonce)||
    !validWorkspaceDiscoveryKey(row.accessKey)||row.attempt?.workspaceKey!==session||row.attempt.userMessageId!==meta.turnId||
    typeof row.attempt.query!=="string"||!row.attempt.context)chatConflict();
  if(row.advance!==undefined)boundRecord(row.advance,session,id,meta.turnId);
  return {...meta,query:protectedScope(row.attempt.context.attachedScope)?observationRestrictedQuestion:row.attempt.query.slice(0,800)};
}
function assertReservation(row:PendingChat,ref:unknown,session:string){
  if(row.stage===undefined){if(ref!==undefined)chatConflict();return;}
  if(!ref||typeof ref!=="object"||!("session" in ref)||!("nonce" in ref)||ref.session!==session||ref.nonce!==row.nonce)chatConflict();
}
function indexIds(saved:unknown):string[]{
  if(saved===undefined)return [];
  if(!Array.isArray(saved)||saved.some(id=>typeof id!=="string"||!workspaceIdPattern.test(id))||new Set(saved).size!==saved.length)chatConflict();
  return saved;
}
// A different version may own this index. Never replace an unrecognized
// representation with an empty list or a filtered subset.
function appendRunIndex(tx:IDBTransaction,store:IDBObjectStore,session:string,id:string){
  const key=operationRunIndex(session),index=store.get(key);
  index.onsuccess=()=>{
    try{
      const ids=indexIds(index.result);
      if(!ids.includes(id))store.put([...ids,id],key);
    }catch{tx.abort();}
  };
}

async function assertUnused(store:IDBObjectStore,session:string,id:string){
  const keys=[operationRunKey(id),operationArchiveKey(id),[session,id],draftBindingKey(id)];
  if((await Promise.all(keys.map(key=>result(store.get(key))))).some(value=>value!==undefined))chatConflict();
}
async function removePrepared(session:string,id:string,nonce:string,stage:"prepared"|"dispatched"){
  await chatWrite(async store=>{
    const key=pendingChatKey(session,id);
    const [row,ref]=await Promise.all([result<PendingChat|undefined>(store.get(key)),result(store.get(reservationKey(id)))]);
    if(!row||row.nonce!==nonce||row.stage!==stage)return;
    assertReservation(row,ref,session);
    if(row.metadata.conversationId!==session||row.metadata.runId!==id)chatConflict();
    store.delete(key);
    // A run that could have left this page may never be reassigned to a new
    // handle. Keep only its spent id, without a capability or draft contents.
    if(stage==="dispatched")store.put({session,closed:true},reservationKey(id));
    else store.delete(reservationKey(id));
  });
  if(issued.get(issuedKey(session,id))===nonce)issued.delete(issuedKey(session,id));
}

export async function prepareChatDelivery(session:string,delivery:ChatDelivery,accessKey:string,advance?:AdvanceRecord,
  deferred:readonly {runId:string;turnId:string}[]=[]):Promise<PreparedChatDelivery>{
  const {id}=delivery,attempt=structuredClone(delivery.attempt);
  const metadata=operationRun({runId:id,conversationId:session,turnId:attempt.userMessageId,created:Date.now(),query:""});
  if(!metadata||!validWorkspaceDiscoveryKey(accessKey)||attempt.workspaceKey!==session||typeof attempt.query!=="string"||
    !attempt.context||Object.hasOwn(attempt,"advanceProof")||Object.hasOwn(attempt,"identityVersion"))chatConflict();
  const nonce=randomId(),key=pendingChatKey(session,id),head=dispatchHead(session);
  const record=advance===undefined?undefined:boundRecord(advance,session,id,metadata.turnId);
  const row:PendingChat={nonce,metadata,attempt,accessKey,stage:"prepared",...(record?{advance:record}:{})};
  // Capture only identities. The UI may replace its turns while the
  // browser commits the new attempt, so validate them again in begin().
  const held=new Map(deferred.map(item=>[item.runId,item.turnId]));
  if(held.size!==deferred.length||held.has(id)||held.size&&!record)chatConflict();
  const initial=await chatWrite(async store=>{
    const [index,prior]=await Promise.all([result(store.get(operationRunIndex(session))),result(store.get(head)),assertUnused(store,session,id)]);
    const ids=indexIds(index);
    if(ids.includes(id))chatConflict();
    store.add({session,nonce},reservationKey(id));
    store.add(row,key);
    return {prior,ids};
  });
  let state:"ready"|"starting"|"dispatched"|"closed"="ready";
  return {
    async begin(){
      if(state!=="ready")chatConflict();
      state="starting";
      try{
        await chatWrite(async store=>{
          const range=pendingRange(session);
          const [current,ref,index,prior,pending,keys]=await Promise.all([
            result<PendingChat|undefined>(store.get(key)),result(store.get(reservationKey(id))),result(store.get(operationRunIndex(session))),
            result(store.get(head)),result<PendingChat[]>(store.getAll(range)),result(store.getAllKeys(range)),assertUnused(store,session,id)]);
          if(!current||current.nonce!==nonce||current.stage!=="prepared"||current.accessKey!==accessKey||
            pendingMetadata(current,session,id).turnId!==metadata.turnId||
            JSON.stringify(current.advance)!==JSON.stringify(record))chatConflict();
          assertReservation(current,ref,session);
          const ids=indexIds(index);
          if(prior!==initial.prior||ids.length!==initial.ids.length||ids.some((x,i)=>x!==initial.ids[i])||
             pending.length!==keys.length)chatConflict();
          // A missing deferred row is not proof of rejection. Require an
          // exact one-to-one match with the original, still dispatched rows.
          const remaining=new Map(held);
          await Promise.all(pending.map(async(other,i)=>{
            const k=keys[i];
            if(!Array.isArray(k)||k.length!==3||k[0]!==0||k[1]!==session||
               typeof k[2]!=="string"||!workspaceIdPattern.test(k[2])||!other)chatConflict();
            const oldId=k[2];
            if(oldId===id||!marked(other))return;
            if(!record||!other.advance||other.stage!=="dispatched"||other.nonce===nonce||ids.includes(oldId))chatConflict();
            const meta=pendingMetadata(other,session,oldId);
            if(remaining.get(oldId)!==meta.turnId||!remaining.delete(oldId)||
               other.advance.stamp.revision===record.stamp.revision||
               other.attempt.query.trim()===attempt.query.trim())chatConflict();
            const [reserved]=await Promise.all([result(store.get(reservationKey(oldId))),assertUnused(store,session,oldId)]);
            assertReservation(other,reserved,session);
          }));
          if(remaining.size)chatConflict();
          store.put({...current,stage:"dispatched"},key);
          store.put(nonce,head);
        });
        state="dispatched";
        issued.set(issuedKey(session,id),nonce);
      }catch(error){state="ready";throw error;}
    },
    async discard(){
      if(state!=="ready")return;
      state="closed";
      await removePrepared(session,id,nonce,"prepared");
    },
    async abandonBeforePost(){
      if(state!=="dispatched")return;
      state="closed";
      await removePrepared(session,id,nonce,"dispatched");
    },
  };
}

/** Invoke only on a verified original admission or a matching authorized lookup. */
export async function acceptPreparedChat(session:string,id:string,expectedTurn?:string):Promise<boolean>{
  const promoted=await chatWrite(async store=>{
    const key=pendingChatKey(session,id);
    const [row,ref,index]=await Promise.all([result<PendingChat|undefined>(store.get(key)),
      result(store.get(reservationKey(id))),result(store.get(operationRunIndex(session)))]);
    if(!row||!marked(row))return;
    const meta=pendingMetadata(row,session,id);
    if(expectedTurn!==undefined && meta.turnId!==expectedTurn)chatConflict();
    assertReservation(row,ref,session);
    const ids=indexIds(index);
    if(ids.includes(id))chatConflict();
    await assertUnused(store,session,id);
    store.add(meta,operationRunKey(id));
    store.add(row.accessKey,operationArchiveKey(id));
    store.add({id,attempt:row.attempt},[session,id]);
    if(row.advance)store.add(boundRecord(row.advance,session,id,meta.turnId),draftBindingKey(id));
    store.put([...ids,id],operationRunIndex(session));
    store.delete(key);
    store.delete(reservationKey(id));
    return {nonce:row.nonce,legacy:row.stage===undefined};
  });
  if(!promoted)return false;
  if(issued.get(issuedKey(session,id))===promoted.nonce)issued.delete(issuedKey(session,id));
  if(promoted.legacy)try{accountLocal().removeItem(dispatchBit(promoted.nonce));}catch{/* committed; old bit alone cannot promote */}
  changedChat(session);
  return true;
}

/** Never use for a timeout, an ambiguous conflict, a missing GET or a duplicate. */
export async function rejectPreparedChat(session:string,id:string):Promise<void>{
  const nonce=issued.get(issuedKey(session,id));
  if(nonce)await removePrepared(session,id,nonce,"dispatched");
}

export async function readPreparedAdvance(session:string,id:string):Promise<AdvanceRecord|undefined>{
  const db=await database();
  currentDatabase(db);
  const store=db.transaction("workspaces").objectStore("workspaces");
  const [accepted,binding,row,ref]=await Promise.all([result(store.get(operationRunKey(id))),
    result<AdvanceRecord|undefined>(store.get(draftBindingKey(id))),
    result<PendingChat|undefined>(store.get(pendingChatKey(session,id))),result(store.get(reservationKey(id)))]);
  currentDatabase(db);
  if(accepted!==undefined){
    const meta=operationRun(accepted);
    if(!meta||meta.runId!==id||meta.conversationId!==session||!binding)return;
    return boundRecord(binding,session,id,meta.turnId);
  }
  if(!row?.advance||!marked(row))return;
  assertReservation(row,ref,session);
  return boundRecord(row.advance,session,id,pendingMetadata(row,session,id).turnId);
}

export async function saveChatDelivery(session:string,delivery:ChatDelivery,accessKey=delivery.discoveryAccessKey) {
  if(accessKey!==undefined && !validWorkspaceDiscoveryKey(accessKey))throw Error("本轮访问凭据无效。");
  const db=await database(),tx=db.transaction("workspaces","readwrite"),store=tx.objectStore("workspaces");
  guardReservedWrite(tx,delivery.id);
  // Keep archive access when the delivery is cleared, outside the saved transcript.
  if(accessKey)store.put(accessKey,operationArchiveKey(delivery.id));
  const metadata:ChatOperationRun={runId:delivery.id,conversationId:session,turnId:delivery.attempt.userMessageId,
    query:protectedScope(delivery.attempt.context.attachedScope)?observationRestrictedQuestion:delivery.attempt.query.slice(0,800),created:Date.now()};
  const old=store.get(operationRunKey(delivery.id));
  old.onsuccess=()=>store.put(operationRun(old.result)??metadata,operationRunKey(delivery.id));
  appendRunIndex(tx,store,session,delivery.id);
  store.put({id:delivery.id,attempt:delivery.attempt},[session,delivery.id]);
  await completed(tx);
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(chatOperationRunsChanged,{detail:{conversationId:session}}));
}

export async function readChatOperationRun(runId:string):Promise<ChatOperationRun|undefined>{
  try{
    const db=await database();
    return operationRun(await result(db.transaction("workspaces").objectStore("workspaces").get(operationRunKey(runId))));
  }catch{return;}
}

export async function confirmChatOperationRunAccess(runId:string){
  const db=await database(),tx=db.transaction("workspaces","readwrite"),store=tx.objectStore("workspaces");
  const request=store.get(operationRunKey(runId));
  request.onsuccess=()=>{
    const row=operationRun(request.result);
    if(row&&!row.accessVerified)store.put({...row,accessVerified:true},operationRunKey(runId));
  };
  await completed(tx);
}

// Read the index, ownership and local capabilities from a single account-scoped
// snapshot. A malformed entry may not attach another conversation's run.
async function readNavigation(tx:IDBTransaction,session:string,knownRuns:string[]=[],includePending=false) {
  const store=tx.objectStore("workspaces");
  const [saved,history]=await Promise.all([result<unknown>(store.get(operationRunIndex(session))),messagesIn(tx,session)]);
  const protectedTurns=new Set(history.filter(message=>message.role==="user"&&hasProtectedObservation(message)).map(message=>message.id));
  const protectedRuns=new Set(history.filter(message=>message.role==="assistant"&&hasProtectedObservation(message)).map(message=>message.id));
  const indexed:unknown[]=Array.isArray(saved)?saved:[];
  const ids=[...new Set([...indexed,...knownRuns])]
    .filter((id):id is string=>typeof id==="string"&&workspaceIdPattern.test(id));
  const entries=await Promise.all(ids.map(async runId=>{
    const [metadata,key]=await Promise.all([result(store.get(operationRunKey(runId))),result(store.get(operationArchiveKey(runId)))]);
    const row=operationRun(metadata);
    if(!row||row.runId!==runId||row.conversationId!==session)return;
    const handle:ChatOperationRunHandle|undefined=validWorkspaceDiscoveryKey(key)
      ? {...row,accessKey:key,...(protectedRuns.has(runId)||protectedTurns.has(row.turnId)?{query:observationRestrictedQuestion}:{})}
      : undefined;
    return {created:row.created,handle};
  }));
  const handles=entries.flatMap(row=>row?.handle?[row.handle]:[]).sort((a,b)=>b.created-a.created);
  // Do not let a missing last capability make an older answer the next parent.
  const missingLatest=(saved!==undefined&&!Array.isArray(saved)) ||
    indexed.some(id=>typeof id!=="string"||!workspaceIdPattern.test(id))||new Set(indexed).size!==indexed.length||
    (indexed.length>0&&!handles.some(row=>row.runId===indexed.at(-1))) ||
    entries.some(row=>row&&!row.handle&&(!handles.length||row.created>=handles[0].created));
  if(!includePending)return {handles,missingLatest};
  const keys=await result(store.getAllKeys(pendingRange(session)));
  let uncertain=false;
  const pending=await Promise.all(keys.map(async key=>{
    if(!Array.isArray(key)||key.length!==3||key[0]!==0||key[1]!==session||typeof key[2]!=="string"||!workspaceIdPattern.test(key[2])){
      uncertain=true;return;
    }
    const id=key[2];
    const [row,ref,formal,archive]=await Promise.all([
      result<PendingChat|undefined>(store.get(key)),result(store.get(reservationKey(id))),
      result(store.get(operationRunKey(id))),result(store.get(operationArchiveKey(id)))]);
    if(!row){uncertain=true;return;}
    try{
      if(!marked(row))return;
      const meta=pendingMetadata(row,session,id);
      assertReservation(row,ref,session);
      if(indexed.includes(id)||formal!==undefined||archive!==undefined)chatConflict();
      return {...meta,accessKey:row.accessKey,pending:true as const,
        ...(protectedRuns.has(id)||protectedTurns.has(meta.turnId)?{query:observationRestrictedQuestion}:{})};
    }catch{uncertain=true;return;}
  }));
  for(const handle of pending)if(handle)handles.push(handle);
  handles.sort((a,b)=>b.created-a.created);
  // A verified original card may still be answered when only a separate
  // pending envelope is unreadable. Keep the conservative flag for old callers.
  return {handles,missingLatest:missingLatest||uncertain,...(uncertain&&!missingLatest?{pendingOnly:true as const}:{})};
}

export async function savedChatRecovery(session:string,knownRuns:string[]=[]) {
  const db=await database();
  currentDatabase(db);
  const info=await readNavigation(db.transaction(["workspaces","messages"]),session,knownRuns,true);
  currentDatabase(db);
  return info;
}

/** Accepted navigation handles only. Pending attempts can only be looked up by original id. */
export async function savedChatOperationRuns(session:string,knownRuns:string[]=[]):Promise<ChatOperationRunHandle[]>{
  const db=await database();
  currentDatabase(db);
  const info=await readNavigation(db.transaction(["workspaces","messages"]),session,knownRuns);
  currentDatabase(db);
  return info.handles;
}

// Only the user's display preferences are durable. No transcript, query,
// access key or inferred title is copied into a second persistent index.
const historyPreferenceKey=(id:string)=>["research-history",id];
type HistoryPreference={title?:string;archived:boolean};
function preference(value:unknown):HistoryPreference {
  const input=value as Partial<HistoryPreference>|null;
  const title=typeof input?.title==="string"?input.title.trim():undefined;
  return {archived:input?.archived===true,...(title&&title.length<=80?{title}:{})};
}

export async function researchDisplayName(id: string) {
  if (!workspaceIdPattern.test(id)) return;
  const db = await database();
  const entry = await result(db.transaction("workspaces").objectStore("workspaces").get(historyPreferenceKey(id)));
  accountSignal.throwIfAborted();
  return preference(entry).title;
}

/** Pending navigation is separate from accepted history. Never list a draft question. */
export async function pendingResearchEntries(){
  const db=await database();
  currentDatabase(db);
  const tx=db.transaction(["workspaces","messages"]);
  const keys=await result(tx.objectStore("workspaces").getAllKeys(pendingRange()));
  const ids=new Set(keys.flatMap(k=>Array.isArray(k)&&k.length===3&&k[0]===0&&typeof k[1]==="string"&&
    workspaceIdPattern.test(k[1])?[k[1]]:[]));
  const rows=await Promise.all([...ids].map(async id=>{
    const {handles}=await readNavigation(tx,id,[],true);
    const latest=handles.find(h=>h.pending);
    return latest?{id,updatedAt:latest.created}:undefined;
  }));
  currentDatabase(db);
  return rows.filter(row=>row!==undefined);
}

export async function researchHistorySources() {
  accountSignal.throwIfAborted();
  const db=await database();
  currentDatabase(db);
  const tx=db.transaction(["workspaces","messages"]);
  const store=tx.objectStore("workspaces");
  const keys=await result(store.getAllKeys(IDBKeyRange.bound([runIndexPrefix],[runIndexPrefix,[]])));
  const ids=keys.flatMap(key=>Array.isArray(key)&&key.length===2&&typeof key[1]==="string"&&
    workspaceIdPattern.test(key[1])?[key[1]]:[]);
  const rows=await Promise.all(ids.map(async id=>{
    const [{handles},settings]=await Promise.all([readNavigation(tx,id),result(store.get(historyPreferenceKey(id)))]);
    return {id,...preference(settings),runs:handles.map(({created,query})=>({created,query}))};
  }));
  accountSignal.throwIfAborted();
  return rows;
}

export async function changeResearchPreference(id:string,change:{title:string}|{archived:boolean}) {
  accountSignal.throwIfAborted();
  if(!workspaceIdPattern.test(id))throw Error("研究编号无效。");
  const db=await database();
  const tx=db.transaction(["workspaces","messages"],"readwrite");
  const store=tx.objectStore("workspaces"),key=historyPreferenceKey(id);
  const [{handles},settings]=await Promise.all([readNavigation(tx,id),result(store.get(key))]);
  accountSignal.throwIfAborted();
  if(!handles.some(item=>item.query.trim()))throw Error("本浏览器无法恢复这项研究。");
  store.put(preference({...preference(settings),...change}),key);
  await completed(tx);
}

export async function readChatArchiveAccessKey(runId:string,requireKnownAbsence=false):Promise<string|undefined>{
  try{
    if(typeof runId!=="string"||!workspaceIdPattern.test(runId))chatConflict();
    const db=await database();
    currentDatabase(db);
    const store=db.transaction("workspaces").objectStore("workspaces");
    const [accessKey,formal,ref]=await Promise.all([result(store.get(operationArchiveKey(runId))),
      result(store.get(operationRunKey(runId))),result(store.get(reservationKey(runId)))]);
    currentDatabase(db);
    if(validWorkspaceDiscoveryKey(accessKey))return accessKey;
    if(accessKey!==undefined)chatConflict();
    if(formal!==undefined)return;
    // Older pending rows have no per-run reservation. Never guess if the id
    // occurs under different conversations in this account.
    let session:string;
    if(ref!==undefined){
      if(!ref||typeof ref.session!=="string"||!workspaceIdPattern.test(ref.session))chatConflict();
      session=ref.session;
    }else{
      const legacy=(await result(store.getAllKeys(pendingRange()))).filter(key=>Array.isArray(key)&&key.length===3&&key[2]===runId);
      if(!legacy.length)return;
      const key=legacy[0];
      if(legacy.length!==1||!Array.isArray(key)||typeof key[1]!=="string"||!workspaceIdPattern.test(key[1]))chatConflict();
      session=key[1];
    }
    const row=await result<PendingChat|undefined>(store.get(pendingChatKey(session,runId)));
    currentDatabase(db);
    if(!row||!marked(row))return;
    pendingMetadata(row,session,runId);
    assertReservation(row,ref,session);
    return row.accessKey;
  }catch{
    if(requireKnownAbsence)throw Error("无法核对原轮凭据。");
  }
}

export async function unfinishedChatDeliveries(session: string): Promise<ChatDelivery[]> {
  const db = await database();
  const keys = IDBKeyRange.bound([session], [session, []]);
  return result(db.transaction("workspaces").objectStore("workspaces").getAll(keys));
}
export async function removeChatDelivery(session: string, id: string) {
  const db = await database();
  const tx = db.transaction("workspaces", "readwrite");
  tx.objectStore("workspaces").delete([session, id]);
  await completed(tx);
}

export async function readResearchPdf(id:string):Promise<Blob|undefined> {
  const db=await database();
  return result(db.transaction("workspaces").objectStore("workspaces").get(["research-pdf",id]));
}
export async function saveResearchPdf(id:string,pdf:Blob) {
  const db=await database(), tx=db.transaction("workspaces","readwrite");
  tx.objectStore("workspaces").put(pdf,["research-pdf",id]);
  await completed(tx);
}

export async function claimWorkspaceEffect(session:string,id:string) {
  const db=await database(),tx=db.transaction("workspaces","readwrite");
  const done=completed(tx),store=tx.objectStore("workspaces"),key=["workspace-effect",session,id];
  const claimed=await result(store.get(key))===undefined;
  if(claimed)store.put(true,key);
  await done;
  return claimed;
}

/** Durable request navigation, written before the single POST. The in-memory page
 * token is intentionally excluded: reopening a page reads facts, never inherits
 * permission to execute an unconfirmed browser effect. */
export const workspaceActionsChanged="oneearth-workspace-actions-changed";
export type WorkspaceActionHandle={conversationId:string;actionId:string;accessKey:string;capability:string;request:unknown;created:number;
  status:"submitted"|"accepted"|"applied"|"rejected";operationId?:string;stepId?:string};
export async function saveWorkspaceActionHandle(handle:WorkspaceActionHandle){
  if(!workspaceIdPattern.test(handle.conversationId)||!workspaceIdPattern.test(handle.actionId)||!validWorkspaceDiscoveryKey(handle.accessKey))
    throw Error("工作台操作身份无效。");
  const db=await database(),tx=db.transaction("workspaces","readwrite"),store=tx.objectStore("workspaces");
  const key=["workspace-action",handle.conversationId,handle.actionId],existing=store.get(key);
  existing.onsuccess=()=>{
    const prior=existing.result as WorkspaceActionHandle|undefined;
    if(prior&&(prior.accessKey!==handle.accessKey||JSON.stringify(prior.request)!==JSON.stringify(handle.request))){tx.abort();return;}
    store.put({...prior,...handle},key);
  };
  await completed(tx);
  if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(workspaceActionsChanged,{detail:{conversationId:handle.conversationId}}));
}
export async function savedWorkspaceActionHandles(conversationId:string):Promise<WorkspaceActionHandle[]>{
  const db=await database();
  return result(db.transaction("workspaces").objectStore("workspaces").getAll(
    IDBKeyRange.bound(["workspace-action",conversationId],["workspace-action",conversationId,[]])));
}
