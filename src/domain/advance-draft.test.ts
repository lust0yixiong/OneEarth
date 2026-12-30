import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceDraft,mayConsumeAdvance,openAdvanceDraft,restoreAdvanceDraft,
  type AdvanceEditor,type AdvanceHead,type AdvanceDraftState,
} from "./advance-draft";

const id=(i:number)=>"10000000-0000-4000-8000-"+String(i).padStart(12,"0");
const view={accountId:"user",workspaceId:"private",conversationId:id(1),viewId:"visit-1"};
const run={runId:id(2),turnId:id(3)};
const attachment={instance:id(4),locator:{kind:"dataset" as const,id:"p1",dsKey:"d1"},head:{generation:"publication",revision:"1"}};
const draft={conversation:view.conversationId,revision:id(5),attachments:[attachment]};
const editor:AdvanceEditor={view,draft,effectiveParent:null,scopeRevision:0,now:100};
const head:AdvanceHead={identityVersion:2,advanceProof:{version:"0",token:"a".repeat(64)},effectiveParent:null,scopeRevision:0};
function read(state=openAdvanceDraft(view),e=editor){
  const next=advanceDraft(state,e,{type:"read"}).state;
  if(next.kind!=="reading")throw Error("expected reading");
  return next;
}
function display(state=read(),value=head,e=editor){
  return advanceDraft(state,e,{type:"displayed",ticket:state.ticket,head:value,expiresAt:200}).state;
}
function prepare(state=display()){
  if(state.kind!=="seen")throw Error("expected observed version");
  const next=advanceDraft(state,editor,{type:"prepare",seen:state.seen,...run}).state;
  if(next.kind!=="preparing")throw Error("expected preparation");
  return next;
}
function start(){
  const ready=prepare();
  const event={type:"dispatch" as const,attempt:ready.attempt,durable:true};
  const {state,dispatch}=advanceDraft(ready,editor,event);
  if(state.kind!=="sent")throw Error("expected dispatch");
  return {state,dispatch,event};
}
function receipt(state:AdvanceDraftState){
  if(state.kind!=="sent"&&state.kind!=="unknown")throw Error("no attempt");
  return {type:"accepted" as const,attempt:state.attempt,source:"original-lookup" as const,
    conversationId:view.conversationId,...run};
}

test("only the current user-visible read can bind a proof",()=>{
  const a=read(),b=read(a);
  assert.equal(advanceDraft(b,editor,{type:"prefetch"}).state,b);
  assert.equal(advanceDraft(b,editor,{type:"displayed",ticket:a.ticket,head}).state,b);
  const visible=display(b);
  assert.equal(advanceDraft(visible,editor,{type:"prefetch"}).state,visible);
  assert.equal(advanceDraft(visible,editor,{type:"displayed",ticket:b.ticket,head}).state,visible);
  assert.equal(display(read(),head,{...editor,draft:{...draft,revision:id(8)}}).kind,"obsolete");
  assert.equal(display(read(),head,{...editor,now:200}).kind,"obsolete");
  if(visible.kind!=="seen")throw Error();
  const newer=display(read(visible));
  assert.equal(advanceDraft(newer,editor,{type:"prepare",seen:visible.seen,...run}).state,newer);
});

test("proof version is decimal without coercion, parent and scope must be the ones displayed",()=>{
  const withVersion=(version:string)=>({...head,advanceProof:{...head.advanceProof,version}});
  for(const version of ["","01","-1","12345678901234567890"," 1"])
    assert.equal(display(read(),withVersion(version)).kind,"obsolete");
  for(const malformed of [{...head,effectiveParent:id(7)},{...head,scopeRevision:1},
    {...head,advanceProof:{version:"0",token:"A".repeat(64)}}])
    assert.equal(display(read(),malformed).kind,"obsolete");
  const current=display(read(),withVersion("9007199254740993"));
  assert.equal(display(read(current),withVersion("9007199254740992")).kind,"obsolete");
  assert.equal(display(read(current),withVersion("10000000000000000")).kind,"seen");
});

test("no dispatch before durable preparation; expired or edited snapshots require a new read",()=>{
  const ready=prepare(),attempt=ready.attempt;
  const event={type:"dispatch" as const,attempt,durable:true};
  const failed=advanceDraft(ready,editor,{...event,durable:false});
  assert(!failed.dispatch&&!failed.consume);
  assert(!advanceDraft(failed.state,editor,event).dispatch);
  for(const live of [{...editor,now:200},{...editor,effectiveParent:id(7)},{...editor,scopeRevision:1},
    {...editor,draft:{...draft,revision:id(8)}},{...editor,draft:{...draft,conversation:id(9)}}]){
    assert(!advanceDraft(ready,live,event).dispatch);
  }
  const changed=[{...attachment,instance:id(6)},{...attachment,locator:{...attachment.locator,dsKey:"d2"}},
    {...attachment,head:{...attachment.head,revision:"2"}},{...attachment,head:undefined}];
  for(const row of changed){
    const live={...editor,draft:{...draft,attachments:[row]}};
    assert(!advanceDraft(ready,live,event).dispatch);
  }
  assert(!JSON.stringify(attempt.record).includes(head.advanceProof.token));
  const {state,dispatch,event:issued}=start();
  assert.deepEqual(dispatch,{...head,...run});
  assert(!advanceDraft(state,editor,issued).dispatch);
});

test("cross-account, cross-workspace, cross-conversation and previous mount callbacks do nothing",()=>{
  const {state,event}=start(),accepted=receipt(state);
  for(const changed of [{accountId:"other"},{workspaceId:"other"},{conversationId:id(8)},{viewId:"visit-2"}]){
    const live={...editor,view:{...view,...changed}};
    assert.equal(advanceDraft(state,live,accepted).state,state);
    assert(!advanceDraft(state,live,event).dispatch);
    assert(!mayConsumeAdvance(live,advanceDraft(state,editor,accepted)));
  }
  const replacement=start().state;
  assert.equal(advanceDraft(replacement,editor,accepted).state,replacement);
});

test("conflicts and refusals retain the draft, stale acknowledgements cannot consume it",()=>{
  for(const type of ["conflict","rejected"] as const){
    const {state,event}=start();
    const result=advanceDraft(state,editor,{type,attempt:state.attempt});
    assert.equal(result.state.kind,type);
    assert(!result.consume&&!result.dispatch);
    assert(!advanceDraft(result.state,editor,receipt(state)).consume);
    assert(!advanceDraft(result.state,editor,event).dispatch);
  }
});

test("only the matching accepted run may consume the original draft once",()=>{
  const {state}=start(),original=receipt(state);
  for(const wrong of [{runId:id(6)},{turnId:id(6)},{conversationId:id(6)}]){
    assert.equal(advanceDraft(state,editor,{...original,...wrong}).state,state);
  }
  const accepted=advanceDraft(state,editor,{...original,source:"run-started"});
  assert(mayConsumeAdvance(editor,accepted));
  assert(!advanceDraft(accepted.state,editor,original).consume);
  assert.equal(display(read(accepted.state)).kind,"obsolete");
  for(const updated of [{...draft,revision:id(8)},{...draft,attachments:[]},
    {...draft,attachments:[{...attachment,instance:id(8)}]}]){
    const live={...editor,draft:updated};
    assert(!mayConsumeAdvance(live,accepted));
    const late=advanceDraft(state,live,original);
    assert.equal(late.state.kind,"accepted");
    assert(!late.consume);
  }
});

test("unknown attempts allow only an original lookup, never replay or promotion by a stale callback",()=>{
  const {state,event}=start();
  for(const type of ["unknown","invalidate"] as const){
    const later=advanceDraft(state,editor,{type,attempt:state.attempt}).state;
    assert.equal(later.kind,"unknown");
    assert(!advanceDraft(later,editor,event).dispatch);
    assert.equal(advanceDraft(later,editor,{type:"read"}).state,later);
    assert(!advanceDraft(later,editor,receipt(state)).consume);
    assert(!advanceDraft(later,editor,{...receipt(later),source:"run-started"}).consume);
    assert(mayConsumeAdvance(editor,advanceDraft(later,editor,receipt(later))));
  }
});

test("restore keeps unmarked legacy rows isolated and confirmed dispatches lookup-only",()=>{
  const {state,event}=start(),record=state.attempt.record;
  const row={...run,owner:record.owner,record};
  for(const old of [row,{...row,dispatched:false},{...row,dispatched:true,record:undefined}]){
    const restored=restoreAdvanceDraft(view,old);
    assert.equal(restored.kind,"legacy");
    assert.equal(advanceDraft(restored,editor,{type:"read"}).state,restored);
    assert(!advanceDraft(restored,editor,event).dispatch);
    assert(!advanceDraft(restored,editor,receipt(state)).consume);
  }
  assert.throws(()=>restoreAdvanceDraft({...view,accountId:"other"},row));
  const restored=restoreAdvanceDraft(view,{...row,dispatched:true});
  assert.equal(restored.kind,"unknown");
  assert(!advanceDraft(restored,editor,event).dispatch);
  assert(!advanceDraft(restored,editor,receipt(state)).consume);
  assert(mayConsumeAdvance(editor,advanceDraft(restored,editor,receipt(restored))));
});

test("pending workspace calls bind the displayed proof and must survive preparation",()=>{
  const ids=["workspace:"+id(90),"workspace:"+id(91)];
  const live={...editor,pendingWorkspaceToolCallIds:ids};
  const ticket=read(openAdvanceDraft(view),live);
  const shown=display(ticket,{...head,pendingWorkspaceToolCallIds:[...ids].reverse()},live);
  assert.equal(shown.kind,"seen");
  if(shown.kind!=="seen")throw Error("expected visible snapshot");
  const ready=advanceDraft(shown,live,{type:"prepare",seen:shown.seen,...run}).state;
  if(ready.kind!=="preparing")throw Error("expected preparation");
  const changed={...editor,pendingWorkspaceToolCallIds:ids.slice(1)};
  assert.equal(advanceDraft(ready,changed,{type:"dispatch",attempt:ready.attempt,durable:true}).dispatch,undefined);
  assert.equal(display(ticket,{...head,pendingWorkspaceToolCallIds:[ids[0],ids[0]]},live).kind,"obsolete");
  assert.equal(display(ticket,head,live).kind,"obsolete");
});
