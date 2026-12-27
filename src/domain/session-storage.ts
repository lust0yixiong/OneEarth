import { randomId } from "./id";
import { accountKey, accountLocal, accountSignal } from "./account-runtime";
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
const operationRunIndex=(session:string)=>["discovery-runs",session];
export const chatOperationRunsChanged="oneearth-chat-operation-runs-changed";
export type ChatOperationRun={runId:string;conversationId:string;turnId:string;query:string;created:number;accessVerified?:true;resumeParent?:{runId:string;turnId:string}};
export type ChatOperationRunHandle=ChatOperationRun&{accessKey:string};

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
 // The same run cannot replace a prior delivery, parent link or capability.
 store.add(metadata,operationRunKey(id));
 store.add(accessKey,operationArchiveKey(id));
 const index=store.get(operationRunIndex(session));
 index.onsuccess=()=>{
  const ids=Array.isArray(index.result)?index.result.filter((item:unknown)=>typeof item==="string"&&workspaceIdPattern.test(item)):[];
  if(!ids.includes(id))ids.push(id);
  store.put(ids,operationRunIndex(session));
 };
 await completed(tx);
 if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent(chatOperationRunsChanged,{detail:{conversationId:session}}));
}

export interface PreparedChatDelivery {
  begin(): void;
  discard(): Promise<void>;
}

// Keep the provisional envelope out of every historic [session, id] range.
// Only an opaque, account-scoped dispatch bit crosses the synchronous boundary
// between the caller's last check and invoking the transport.
type PendingChat = { nonce: string; metadata: ChatOperationRun; attempt: ChatDelivery["attempt"]; accessKey: string };
const pendingChatKey = (session: string, id: string) => [0, session, id];
const dispatchBit = (nonce: string) => "oneearth.chat.dispatched." + nonce;

async function settleChat(session: string, id: string, nonce: string, discard: boolean) {
  const db = await database(), tx = db.transaction("workspaces", "readwrite");
  const store = tx.objectStore("workspaces"), key = pendingChatKey(session, id);
  const request = store.get(key);
  let promoted = false;
  request.onsuccess = () => {
    const row: PendingChat | undefined = request.result;
    if (!row || row.nonce !== nonce || row.metadata.runId !== id || row.metadata.conversationId !== session) return;
    if (discard) {
      // This nonce belongs to a single in-memory handle, closed before this transaction.
      store.delete(key);
      return;
    }
    if (accountLocal().getItem(dispatchBit(nonce)) !== "1" || !validWorkspaceDiscoveryKey(row.accessKey) || !operationRun(row.metadata) ||
        row.metadata.turnId !== row.attempt.userMessageId) return;
    // add, never put: another tab or an old writer may have claimed this run.
    // Even a late collision rolls back the whole transfer, including the index.
    store.add(row.metadata, operationRunKey(id));
    store.add(row.accessKey, operationArchiveKey(id));
    store.add({id, attempt: row.attempt}, [session, id]);
    const index = store.get(operationRunIndex(session));
    index.onsuccess = () => {
      const ids: unknown = index.result ?? [];
      if (!Array.isArray(ids) || ids.includes(id)) { tx.abort(); return; }
      store.put([...ids, id], operationRunIndex(session));
      store.delete(key);
      promoted = true;
    };
  };
  await completed(tx);
  if (promoted) {
    accountLocal().removeItem(dispatchBit(nonce));
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(chatOperationRunsChanged, {detail:{conversationId:session}}));
  }
}

export async function prepareChatDelivery(session: string, delivery: ChatDelivery, accessKey: string): Promise<PreparedChatDelivery> {
  const {id, attempt} = delivery;
  const metadata = operationRun({runId:id, conversationId:session, turnId:attempt.userMessageId, created:Date.now(),
    query:protectedScope(attempt.context.attachedScope) ? observationRestrictedQuestion : attempt.query.slice(0,800)});
  if (!metadata || !validWorkspaceDiscoveryKey(accessKey) || attempt.workspaceKey !== session)
    throw Error("本轮请求与会话不符。");
  const nonce = randomId(), bit = dispatchBit(nonce);
  const db = await database(), tx = db.transaction("workspaces", "readwrite"), store = tx.objectStore("workspaces");
  const done = completed(tx);
  try {
    store.add({nonce, metadata, attempt, accessKey} satisfies PendingChat, pendingChatKey(session,id));
    for (const key of [operationRunKey(id),operationArchiveKey(id),[session,id]]) {
      const prior = store.get(key);
      prior.onsuccess = () => { if (prior.result !== undefined) tx.abort(); };
    }
    const index = store.get(operationRunIndex(session));
    index.onsuccess = () => {
      if (index.result !== undefined && (!Array.isArray(index.result) || index.result.includes(id))) tx.abort();
    };
  } catch (error) {
    tx.abort();
    await done.catch(() => {});
    throw error;
  }
  await done;
  let state: "ready" | "dispatched" | "discarded" = "ready";
  return {
    begin() {
      if (state !== "ready") throw Error("本次提交已处理。");
      accountSignal.throwIfAborted();
      const local = accountLocal();
      if (local.getItem(bit) !== null) throw Error("本次提交状态冲突。");
      local.setItem(bit,"1");
      state = "dispatched";
      // A crash or quota failure here leaves the original durable envelope
      // plus the bit for reconciliation. Never retry a POST from recovery.
      void settleChat(session,id,nonce,false).catch(() => {});
    },
    async discard() {
      if (state === "dispatched") return;
      state = "discarded";
      await settleChat(session,id,nonce,true);
    }
  };
}

async function reconcilePendingChats(session: string) {
  const db = await database(), store = db.transaction("workspaces").objectStore("workspaces");
  const rows: PendingChat[] = await result(store.getAll(IDBKeyRange.bound([0,session],[0,session,[]])));
  for (const row of rows) {
    if (row?.metadata?.conversationId !== session || !workspaceIdPattern.test(row.nonce) ||
        !workspaceIdPattern.test(row.metadata.runId)) continue;
    try {
      if (accountLocal().getItem(dispatchBit(row.nonce)) === "1")
        await settleChat(session,row.metadata.runId,row.nonce,false);
    } catch {
      // A blocked promotion must not hide unrelated history. Keep the receipt for the next read.
    }
  }
}

export async function saveChatDelivery(session:string,delivery:ChatDelivery,accessKey=delivery.discoveryAccessKey) {
  if(accessKey!==undefined && !validWorkspaceDiscoveryKey(accessKey))throw Error("本轮访问凭据无效。");
  const db=await database(),tx=db.transaction("workspaces","readwrite"),store=tx.objectStore("workspaces");
  // Keep archive access when the delivery is cleared, outside the saved transcript.
  if(accessKey)store.put(accessKey,operationArchiveKey(delivery.id));
  const metadata:ChatOperationRun={runId:delivery.id,conversationId:session,turnId:delivery.attempt.userMessageId,
    query:protectedScope(delivery.attempt.context.attachedScope)?observationRestrictedQuestion:delivery.attempt.query.slice(0,800),created:Date.now()};
  const old=store.get(operationRunKey(delivery.id));
  old.onsuccess=()=>store.put(operationRun(old.result)??metadata,operationRunKey(delivery.id));
  const index=store.get(operationRunIndex(session));
  index.onsuccess=()=>{
    const ids=Array.isArray(index.result)?index.result.filter((id:unknown)=>typeof id==="string"&&workspaceIdPattern.test(id)):[];
    if(!ids.includes(delivery.id))ids.push(delivery.id);
    store.put(ids,operationRunIndex(session));
  };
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

/** Navigation handles only: callers must still authorize each GET with the saved run key. */
export async function savedChatOperationRuns(session:string,knownRuns:string[]=[]):Promise<ChatOperationRunHandle[]>{
  await reconcilePendingChats(session);
  const db=await database();
  const tx=db.transaction(["workspaces","messages"]);
  const [saved,history]=await Promise.all([result<unknown>(tx.objectStore("workspaces").get(operationRunIndex(session))),messagesIn(tx,session)]);
  const protectedTurns=new Set(history.filter(message=>message.role==="user"&&hasProtectedObservation(message)).map(message=>message.id));
  const protectedRuns=new Set(history.filter(message=>message.role==="assistant"&&hasProtectedObservation(message)).map(message=>message.id));
  const ids=[...new Set([...(Array.isArray(saved)?saved:[]),...knownRuns])]
    .filter((id):id is string=>typeof id==="string"&&workspaceIdPattern.test(id));
  const handles=await Promise.all(ids.map(async runId=>{
    const [row,accessKey]=await Promise.all([readChatOperationRun(runId),readChatArchiveAccessKey(runId)]);
    if(!row||row.conversationId!==session||!accessKey)return;
    return {...row,accessKey,...(protectedRuns.has(runId)||protectedTurns.has(row.turnId)?{query:observationRestrictedQuestion}:{})};
  }));
  return handles.filter((row):row is ChatOperationRunHandle=>!!row).sort((a,b)=>b.created-a.created);
}

export async function readChatArchiveAccessKey(runId:string, requireKnownAbsence=false):Promise<string|undefined> {
  try {
    const db=await database();
    const accessKey=await result(db.transaction("workspaces").objectStore("workspaces").get(operationArchiveKey(runId)));
    if(validWorkspaceDiscoveryKey(accessKey))return accessKey;
    if(requireKnownAbsence && accessKey!==undefined)throw Error("原轮凭据格式无效。");
  }catch{
    if(requireKnownAbsence)throw Error("无法核对原轮凭据。");
    // Public and older records can still be read without a local key.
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
