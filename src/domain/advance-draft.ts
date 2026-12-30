import type { AccountPrincipal } from "./account-session";
import type { PaperHead } from "./current-paper";

/** One instance per authenticated editor. Change viewId on remount or auth change.
 * Persist the attempt, not this state, the proof or a callback handle. */
export type AdvanceOwner = Readonly<AccountPrincipal & {conversationId:string}>;
export type AdvanceView = Readonly<AdvanceOwner & {viewId:string}>;
export type AdvanceHead = Readonly<{
  identityVersion:2;
  advanceProof:Readonly<{version:string; token:string}>;
  effectiveParent:string|null;
  scopeRevision:number;
  pendingWorkspaceToolCallIds?:readonly string[];
}>;
type Attachment = Readonly<{
  instance:string;
  locator:{kind:"dataset"; id:string; dsKey?:string} | {kind:"reference";messageId:string;number:number};
  head?:PaperHead;
}>;
export type AdvanceEditor = Readonly<{
  view:AdvanceView;
  draft:{conversation:string; revision:string; attachments:readonly Attachment[]};
  effectiveParent:string|null;
  scopeRevision:number;
  pendingWorkspaceToolCallIds?:readonly string[];
  now:number;
}>;
type Stamp = Readonly<{revision:string; attachments:string; pending:string; effectiveParent:string|null; scopeRevision:number}>;
type Seen = Readonly<{head:AdvanceHead; stamp:Stamp; expiresAt?:number}>;
type Run = Readonly<{runId:string;turnId:string}>;
export type AdvanceRecord = Readonly<Run & {owner:AdvanceOwner; stamp:Stamp; version:string}>;
type Attempt = Readonly<{record:AdvanceRecord}>;
type Ticket = Readonly<{stamp:Stamp}>;
type Phase =
  | {kind:"idle"|"conflict"|"rejected"|"accepted"|"obsolete"}
  | {kind:"legacy"; original:Run}
  | {kind:"reading"; ticket:Ticket}
  | {kind:"seen"; seen:Seen}
  | {kind:"preparing"; attempt:Attempt; seen:Seen}
  | {kind:"sent"|"unknown"; attempt:Attempt};
export type AdvanceDraftState = Readonly<Phase & {
  view:AdvanceView;
  // Retain the high-water marks across invalidation, but never reuse the proof.
  version?:string;
  scope?:number;
  consumed?:string;
}>;
export type AdvanceEvent =
  | {type:"prefetch"|"read"|"invalidate"}
  | {type:"displayed";ticket:Ticket;head:AdvanceHead;expiresAt?:number}
  | ({type:"prepare"; seen:Seen} & Run)
  | {type:"dispatch";attempt:Attempt;durable:boolean}
  | {type:"conflict"|"rejected"|"unknown";attempt:Attempt}
  | ({type:"accepted";attempt:Attempt;conversationId:string;source:"run-started"|"original-lookup"} & Run);
export type AdvanceChange = Readonly<{
  state:AdvanceDraftState;
  dispatch?:AdvanceHead & Run;
  consume?:Readonly<{view:AdvanceView; record:AdvanceRecord}>;
}>;

const uuid = (s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(s);
const text = (s:unknown):s is string=>typeof s==="string"&&s.length>0&&s===s.trim();
const version = (s:unknown):s is string=>typeof s==="string"&&/^(?:0|[1-9][0-9]{0,18})$/u.test(s);
const older = (a:string,b:string)=>a.length!==b.length?a.length<b.length:a<b;
const revision = (n:number)=>Number.isSafeInteger(n)&&n>=0;
const sameOwner = (a:AdvanceOwner,b:AdvanceOwner)=>a.accountId===b.accountId&&a.workspaceId===b.workspaceId&&a.conversationId===b.conversationId;
const sameView = (a:AdvanceView,b:AdvanceView)=>sameOwner(a,b)&&a.viewId===b.viewId;
function toolStamp(ids:readonly string[]|undefined){
  if(ids===undefined)return "[]";
  if(!Array.isArray(ids)||ids.length>64||new Set(ids).size!==ids.length||
    ids.some(id=>typeof id!=="string"||!id.startsWith("workspace:")||!uuid(id.slice(10))))return;
  return JSON.stringify([...ids].sort());
}
function capture(editor:AdvanceEditor):Stamp|undefined {
  const {view,draft,effectiveParent,scopeRevision}=editor;
  if(view.conversationId!==draft.conversation||!text(draft.revision)||!revision(scopeRevision)||
    (effectiveParent!==null&&!uuid(effectiveParent)))return;
  // Adding/removing a composer attachment need not bump the text revision.
  const seen=new Set<string>(),rows=[];
  for(const {instance,locator,head} of draft.attachments){
    if(!text(instance)||seen.has(instance)||head&&(!text(head.generation)||!text(head.revision)))return;
    seen.add(instance);
    if(locator.kind==="dataset"){
      if(!text(locator.id)||locator.dsKey!==undefined&&!text(locator.dsKey))return;
      rows.push([instance,locator.kind,locator.id,locator.dsKey??null,head?.generation??null,head?.revision??null]);
    }else{
      if(locator.kind!=="reference"||!uuid(locator.messageId)||!Number.isSafeInteger(locator.number)||locator.number<=0||head)return;
      rows.push([instance,locator.kind,locator.messageId,locator.number]);
    }
  }
  const pending=toolStamp(editor.pendingWorkspaceToolCallIds);
  if(!pending)return;
  return Object.freeze({revision:draft.revision,pending,attachments:JSON.stringify(rows),effectiveParent,scopeRevision});
}
function matches(stamp:Stamp,editor:AdvanceEditor){
  const live=capture(editor);
  return !!live&&stamp.revision===live.revision&&stamp.attachments===live.attachments&&stamp.pending===live.pending&&
    stamp.effectiveParent===live.effectiveParent&&stamp.scopeRevision===live.scopeRevision;
}
export function matchesAdvanceRecord(editor:AdvanceEditor,record:AdvanceRecord){
  return sameOwner(record.owner,editor.view)&&matches(record.stamp,editor);
}
function fresh(seen:Seen,editor:AdvanceEditor){
  return matches(seen.stamp,editor)&&Number.isFinite(editor.now)&&
    (seen.expiresAt===undefined||editor.now<seen.expiresAt);
}

export function openAdvanceDraft(view:AdvanceView):AdvanceDraftState{
  if(!text(view.accountId)||!text(view.workspaceId)||!uuid(view.conversationId)||!text(view.viewId))
    throw Error("缺少当前账号、工作区、会话或视图身份。");
  return {kind:"idle",view:Object.freeze({...view})};
}

/** Only for an already decoded owner-scoped row. An old pending row without a
 * dispatch marker stays quarantined. A marker never authorizes another POST. */
export function restoreAdvanceDraft(view:AdvanceView,row:Run & {
  owner:AdvanceOwner; dispatched?:boolean; record?:AdvanceRecord;
}):AdvanceDraftState{
  const state=openAdvanceDraft(view);
  if(!sameOwner(view,row.owner)||!uuid(row.runId)||!uuid(row.turnId))throw Error("原尝试身份不符。");
  const r=row.record;
  if(row.dispatched!==true||!r||!sameOwner(view,r.owner)||r.runId!==row.runId||r.turnId!==row.turnId||
    !version(r.version)||!r.stamp||!revision(r.stamp.scopeRevision)||!text(r.stamp.revision)||!text(r.stamp.attachments)||!text(r.stamp.pending)||
    r.stamp.effectiveParent!==null&&!uuid(r.stamp.effectiveParent))
    return {...state,kind:"legacy",original:{runId:row.runId,turnId:row.turnId}};
  const record=Object.freeze({...r,stamp:Object.freeze({...r.stamp}),owner:Object.freeze({...r.owner})});
  return {...state,kind:"unknown",version:r.version,scope:r.stamp.scopeRevision,attempt:Object.freeze({record})};
}

/** Apply to the latest editor state. A ticket or attempt is an in-memory
 * callback identity, never a server capability. Only a confirmed render may
 * supply "displayed"; transport success, a snapshot or a 409 is not acceptance.
 * Commit the resulting state before exposing the single dispatch effect. */
export function advanceDraft(state:AdvanceDraftState,editor:AdvanceEditor,event:AdvanceEvent):AdvanceChange{
  const unchanged={state};
  if(!sameView(state.view,editor.view)||event.type==="prefetch")return unchanged;
  const {view,version:floor,scope,consumed}=state;
  const base={view,version:floor,scope,consumed};
  const obsolete:AdvanceChange={state:{...base,kind:"obsolete"}};
  if(state.kind==="legacy")return unchanged;
  if(state.kind==="sent"||state.kind==="unknown"){
    if(event.type==="invalidate")return {state:{...state,kind:"unknown",attempt:Object.freeze({...state.attempt})}};
    if(!("attempt" in event)||state.attempt!==event.attempt)return unchanged;
    if(event.type==="unknown")return {state:{...state,kind:"unknown",attempt:Object.freeze({...state.attempt})}};
    if(event.type==="conflict"||event.type==="rejected"){
      if(state.kind!=="sent")return unchanged;
      return {state:{...base,kind:event.type}};
    }
    if(event.type!=="accepted")return unchanged;
    const {record}=state.attempt;
    if(event.conversationId!==view.conversationId||record.runId!==event.runId||record.turnId!==event.turnId||
      !(event.source==="original-lookup"||event.source==="run-started"&&state.kind==="sent"))return unchanged;
    return {state:{...base,kind:"accepted",consumed:record.version},...(matches(record.stamp,editor)?{consume:{view,record}}:{})};
  }
  if(event.type==="invalidate")return obsolete;
  if(event.type==="read"){
    if(state.kind==="preparing")return unchanged;
    const stamp=capture(editor);
    return stamp?{state:{...base,kind:"reading",ticket:Object.freeze({stamp})}}:obsolete;
  }
  if(event.type==="displayed"&&state.kind==="reading"&&event.ticket===state.ticket){
    const {head,expiresAt}=event,{stamp}=state.ticket,p=head?.advanceProof;
    if(head?.identityVersion!==2||!p||!version(p.version)||typeof p.token!=="string"||!/^[a-f0-9]{64}$/u.test(p.token)||
      head.effectiveParent!==stamp.effectiveParent||head.scopeRevision!==stamp.scopeRevision||toolStamp(head.pendingWorkspaceToolCallIds)!==stamp.pending||
      floor!==undefined&&older(p.version,floor)||scope!==undefined&&head.scopeRevision<scope||
      consumed!==undefined&&!older(consumed,p.version)||expiresAt!==undefined&&!Number.isFinite(expiresAt))return obsolete;
    const frozen=Object.freeze({identityVersion:2 as const,advanceProof:Object.freeze({version:p.version,token:p.token}),
      effectiveParent:head.effectiveParent,scopeRevision:head.scopeRevision,
      ...(head.pendingWorkspaceToolCallIds?.length?{pendingWorkspaceToolCallIds:Object.freeze([...head.pendingWorkspaceToolCallIds])}:{})});
    const seen=Object.freeze({head:frozen,stamp,expiresAt});
    return fresh(seen,editor)?{state:{...base,version:p.version,scope:head.scopeRevision,kind:"seen",seen}}:obsolete;
  }
  if(event.type==="prepare"&&state.kind==="seen"&&event.seen===state.seen){
    if(!uuid(event.runId)||!uuid(event.turnId)||!fresh(state.seen,editor))return obsolete;
    const {accountId,workspaceId,conversationId}=view;
    const record=Object.freeze({owner:Object.freeze({accountId,workspaceId,conversationId}),runId:event.runId,
      turnId:event.turnId,stamp:state.seen.stamp,version:state.seen.head.advanceProof.version});
    return {state:{...base,kind:"preparing",attempt:Object.freeze({record}),seen:state.seen}};
  }
  if(event.type==="dispatch"&&state.kind==="preparing"&&event.attempt===state.attempt){
    if(event.durable!==true||!fresh(state.seen,editor))return obsolete;
    const {runId,turnId}=state.attempt.record;
    return {state:{...base,kind:"sent",attempt:state.attempt},dispatch:{...state.seen.head,runId,turnId}};
  }
  return unchanged;
}

/** Recheck again inside the editor's atomic update. Do not call the legacy
 * attachment filter on a newer revision, even if instance ids still match. */
export function mayConsumeAdvance(editor:AdvanceEditor,change:AdvanceChange):boolean{
  return !!change.consume&&sameView(change.consume.view,editor.view)&&
    sameOwner(change.consume.record.owner,editor.view)&&matches(change.consume.record.stamp,editor);
}
