import {type AdvanceChange,type AdvanceDraftState,type AdvanceEditor,type AdvanceHead,type AdvanceRecord,advanceDraft,
  matchesAdvanceRecord,mayConsumeAdvance,openAdvanceDraft,restoreAdvanceDraft} from "../domain/advance-draft";
import type {ChatRun} from "../domain/native-chat-client";
import type {ComposerState} from "./composer";

type Seen = Extract<AdvanceDraftState,{kind:"seen"}>;
export type GuardDraft = (draft:ComposerState)=>boolean;
export type PrepareAdvance = (run:ChatRun)=>ReturnType<typeof prepareAdvance>;
const changed = () => Error("问题、附件或研究状态已变化，请核对后重新发送。");

// Acceptance may precede the local history commit. Both the current view
// and the draft passed by the editor update must still match that attempt.
function consumptionGuard(read:()=>AdvanceEditor|undefined,change:AdvanceChange):GuardDraft{
  return draft=>{
    let current:AdvanceEditor|undefined;
    try{current=read();}catch{return false;}
    return !!current&&mayConsumeAdvance(current,change)&&mayConsumeAdvance({...current,draft},change);
  };
}

// Only called for a committed render. Edits can bind to the same visible
// snapshot, but a send must never fetch a newer one.
export function observeAdvance(editor:AdvanceEditor,head:AdvanceHead,expiresAt:number):Seen|undefined {
  const reading=advanceDraft(openAdvanceDraft(editor.view),editor,{type:"read"}).state;
  if(reading.kind!=="reading")return;
  const seen=advanceDraft(reading,editor,{type:"displayed",ticket:reading.ticket,head,expiresAt}).state;
  return seen.kind==="seen"?seen:undefined;
}

export function prepareAdvance(seen:Seen,read:()=>AdvanceEditor,run:ChatRun){
  const editor=read();
  if(run.threadId!==editor.view.conversationId)throw changed();
  const prepared=advanceDraft(seen,editor,{type:"prepare",seen:seen.seen,runId:run.runId,turnId:run.turnId}).state;
  if(prepared.kind!=="preparing")throw changed();
  const {attempt}=prepared;
  let phase:AdvanceDraftState=prepared;
  function check(){
    const live=read();
    if(live.view.viewId!==editor.view.viewId || !matchesAdvanceRecord(live,attempt.record) ||
      !Number.isFinite(live.now) || (seen.seen.expiresAt!==undefined && live.now>=seen.seen.expiresAt))throw changed();
  }
  function checkTools(ids:readonly string[]){
    const expected=seen.seen.head.pendingWorkspaceToolCallIds??[];
    if(ids.length!==expected.length||new Set(ids).size!==ids.length||ids.some(id=>!expected.includes(id)))throw changed();
  }
  return {
    checkTools,
    record:attempt.record,
    check,
    dispatch(ids:string[]){
      check();
      checkTools(ids);
      const effect=advanceDraft(phase,read(),{type:"dispatch",attempt,durable:true});
      if(!effect.dispatch)throw changed();
      phase=effect.state;
      const {identityVersion,advanceProof}=effect.dispatch;
      return {identityVersion,advanceProof};
    },
    accepted(source:"run-started"|"original-lookup"):GuardDraft{
      const live=read();
      const effect=advanceDraft(phase,live,{type:"accepted",attempt,source,conversationId:run.threadId,runId:run.runId,turnId:run.turnId});
      phase=effect.state;
      return consumptionGuard(read,effect);
    },
  };
}

// An old pending envelope without a durable dispatch marker never reaches this
// path. Only a verified GET of this exact run can supply this callback.
export function recoveredAdvanceGuard(record:AdvanceRecord,run:ChatRun,editor:AdvanceEditor,
  read:()=>AdvanceEditor|undefined=()=>editor):GuardDraft{
  // Refuse a stale or foreign callback before asking the strict decoder to restore it.
  if (record.runId!==run.runId || record.turnId!==run.turnId || run.threadId!==editor.view.conversationId ||
      !matchesAdvanceRecord(editor,record)) return ()=>false;
  const state=restoreAdvanceDraft(editor.view,{owner:record.owner,runId:run.runId,turnId:run.turnId,record,dispatched:true});
  if(state.kind!=="unknown")return ()=>false;
  const effect=advanceDraft(state,editor,{type:"accepted",attempt:state.attempt,conversationId:run.threadId,
    runId:run.runId,turnId:run.turnId,source:"original-lookup"});
  return consumptionGuard(read,effect);
}
