import {mergeTaskLifecycle} from "./task-lifecycle-client";
import {mergeNativeRunProcess} from "./native-summary-client";
import {workspaceReceiptAdvances} from "./published-raster-observation";
import type { Message,RunTrace,WebHit } from "./types";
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
      const open = indexedDB.open(databaseName, 1);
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

export function mergeMessages(existing: Message[], incoming: Message[]) {
  const messages = new Map(existing.map(message => [message.id, message]));
  let changed = false;
  for (const message of incoming) {
    const previous = messages.get(message.id);
    const receipt=matchingWorkspaceReceipt(message);
    const prior=previous && matchingWorkspaceReceipt(previous);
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
      const enriched=withArchivedTrace(previous,message);
      if(enriched!==previous || (taskLifecycle && taskLifecycle!==previous.taskLifecycle) || nativeInterrupt!==previous.nativeInterrupt||
        cataloguePresentation!==previous.cataloguePresentation||workspaceEffects!==previous.workspaceEffects){
        messages.set(message.id,{...enriched,taskLifecycle:taskLifecycle??previous.taskLifecycle,cataloguePresentation,workspaceEffects,
          nativeInterrupt,clarificationPrompt:nativeInterrupt?.kind==="question-check" ? previous.clarificationPrompt : nativeInterrupt?.prompt??previous.clarificationPrompt});
        changed=true;
      }
    }
  }
  return changed ? [...messages.values()].sort((a, b) => a.time - b.time || a.id.localeCompare(b.id)) : existing;
}
export async function sessionSummaries(): Promise<SessionSummary[]> {
  const db = await database();
  const rows: SessionSummary[] = await result(db.transaction("sessions").objectStore("sessions").getAll());
  return rows.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}
function messagesIn(tx: IDBTransaction, id: string): Promise<Message[]> {
  return result(tx.objectStore("messages").index("session").getAll(id)).then((rows) =>
    mergeMessages([], rows.map((row) => row.message)),
  );
}
export async function sessionMessages(id: string) {
  const db = await database();
  return messagesIn(db.transaction("messages"), id);
}
export async function readSessionMessage(sessionId: string, id: string): Promise<Message | null> {
  const db = await database();
  const row = await result(db.transaction("messages").objectStore("messages").get([sessionId, id]));
  return row?.message || null;
}
export async function readSession(id: string): Promise<SessionRecord | null> {
  const db = await database();
  const tx = db.transaction(["workspaces", "messages"]);
  const workspaces=tx.objectStore("workspaces");
  const [workspace, messages, researchRange] = await Promise.all([
    result(workspaces.get(id)), messagesIn(tx, id), result(workspaces.get(["research-range",id])),
  ]);
  const legacyResearchRange=researchRange && readResearchRangeScope(researchRange.scope) ? researchRange as ResearchRange : null;
  return workspace ? {workspace,messages,legacyResearchRange} : null;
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
    for (const message of messages) {
      const records=tx.objectStore("messages");
      const row={session:id,id:message.id,message};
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
    const firstQuestion = old?.firstQuestion || messages.find((m) => m.role === "user")?.text.slice(0, 100);
    summaries.put({ id, firstQuestion, title: firstQuestion || title || old?.title || "新对话", updatedAt: Date.now() });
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
export type ChatOperationRun={runId:string;conversationId:string;turnId:string;query:string;created:number;accessVerified?:true};
export type ChatOperationRunHandle=ChatOperationRun&{accessKey:string};

function operationRun(value:unknown):ChatOperationRun|undefined{
  if(!value||typeof value!=="object")return;
  const row=value as ChatOperationRun;
  if(![row.runId,row.conversationId,row.turnId].every(id=>typeof id==="string"&&workspaceIdPattern.test(id))||
    typeof row.query!=="string"||!Number.isFinite(row.created))return;
  return {runId:row.runId,conversationId:row.conversationId,turnId:row.turnId,query:row.query,created:row.created,
    ...(row.accessVerified===true?{accessVerified:true as const}:{})};
}

export async function saveChatDelivery(session:string,delivery:ChatDelivery,accessKey=delivery.discoveryAccessKey) {
  if(accessKey!==undefined && !validWorkspaceDiscoveryKey(accessKey))throw Error("本轮访问凭据无效。");
  const db=await database(),tx=db.transaction("workspaces","readwrite"),store=tx.objectStore("workspaces");
  // Keep archive access when the delivery is cleared, outside the saved transcript.
  if(accessKey)store.put(accessKey,operationArchiveKey(delivery.id));
  const metadata:ChatOperationRun={runId:delivery.id,conversationId:session,turnId:delivery.attempt.userMessageId,
    query:delivery.attempt.query.slice(0,800),created:Date.now()};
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
  const db=await database();
  const saved=await result<unknown>(db.transaction("workspaces").objectStore("workspaces").get(operationRunIndex(session)));
  const ids=[...new Set([...(Array.isArray(saved)?saved:[]),...knownRuns])]
    .filter((id):id is string=>typeof id==="string"&&workspaceIdPattern.test(id));
  const handles=await Promise.all(ids.map(async runId=>{
    const [row,accessKey]=await Promise.all([readChatOperationRun(runId),readChatArchiveAccessKey(runId)]);
    if(!row||row.conversationId!==session||!accessKey)return;
    return {...row,accessKey};
  }));
  return handles.filter((row):row is ChatOperationRunHandle=>!!row).sort((a,b)=>b.created-a.created);
}

export async function readChatArchiveAccessKey(runId:string):Promise<string|undefined> {
  try {
    const db=await database();
    const accessKey=await result(db.transaction("workspaces").objectStore("workspaces").get(operationArchiveKey(runId)));
    if(validWorkspaceDiscoveryKey(accessKey))return accessKey;
  }catch{/* Public and older records can still be read without a local key. */}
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
