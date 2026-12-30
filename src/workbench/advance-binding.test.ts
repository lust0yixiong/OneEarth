import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {observeAdvance,prepareAdvance,recoveredAdvanceGuard} from "./advance-binding";
import {submitPreparedTurn} from "./chat-submission";
import type {AdvanceEditor,AdvanceHead} from "../domain/advance-draft";

function fixture(){
  const threadId=randomUUID(),run={threadId,runId:randomUUID(),turnId:randomUUID()};
  const draft={conversation:threadId,text:"test",revision:randomUUID(),attachments:[]};
  const view={accountId:"user",workspaceId:"work",viewId:"one",conversationId:threadId};
  const tool="workspace:"+randomUUID();
  const editor:AdvanceEditor={draft,view,scopeRevision:0,effectiveParent:null,pendingWorkspaceToolCallIds:[tool],now:1};
  const head:AdvanceHead={identityVersion:2,advanceProof:{version:"0",token:"a".repeat(64)},effectiveParent:null,
    pendingWorkspaceToolCallIds:[tool],scopeRevision:0};
  const seen=observeAdvance(editor,head,200);
  assert(seen);
  return {run,tool,editor,draft,seen};
}

test("the displayed tool set is checked before preparation and again before dispatch",async()=>{
  const {run,tool,editor,seen}=fixture();
  const send=prepareAdvance(seen,()=>editor,run);
  let writes=0;
  for(const ids of [[],[tool,tool],["workspace:"+randomUUID()]]) {
    await assert.rejects(submitPreparedTurn(async()=>{writes++;throw Error("prepared");},
      new AbortController().signal,()=>send.checkTools(ids),async()=>{}),/变化/);
  }
  assert.equal(writes,0);
  assert.throws(()=>send.dispatch([]));
  assert.equal(send.dispatch([tool]).identityVersion,2);
  assert.throws(()=>send.dispatch([tool]));
});

test("an edit or cancellation during durable begin revokes the original marker before POST",async()=>{
  for(const which of ["edit","abort","expiry"]){
    const {run,tool,editor,seen,draft}=fixture(),controller=new AbortController();
    let current=editor,revoked=0,posts=0;
    const send=prepareAdvance(seen,()=>current,run);
    await assert.rejects(submitPreparedTurn(async()=>({
      async begin(){
        await Promise.resolve();
        if(which==="abort")controller.abort();
        if(which==="edit")current={...editor,draft:{...draft,revision:randomUUID()}};
        if(which==="expiry")current={...editor,now:201};
      },
      async discard(){},async abandonBeforePost(){revoked++;},
    }),controller.signal,send.check,async()=>{posts++;},()=>{send.dispatch([tool]);}));
    assert.deepEqual([revoked,posts],[1,0]);
  }
});

test("only the original editor and verified run may consume a matching draft",()=>{
  const {run,editor,seen,draft,tool}=fixture();
  const send=prepareAdvance(seen,()=>editor,run);
  send.dispatch([tool]);
  const guard=send.accepted("run-started");
  assert(guard(draft));
  assert(!guard({...draft,revision:randomUUID()}));
  assert(!guard({...draft,attachments:[{instance:randomUUID(),locator:{kind:"dataset",id:"new"}}]}));
  assert(!send.accepted("run-started")(draft));
  assert(recoveredAdvanceGuard(send.record,run,editor)(draft));
  for(const view of [{...editor.view,accountId:"another"},{...editor.view,conversationId:randomUUID()},
    {...editor.view,workspaceId:"other"}]){
    assert(!recoveredAdvanceGuard(send.record,run,{...editor,view})(draft));
  }
  assert(!recoveredAdvanceGuard(send.record,run,editor)({...draft,attachments:[
    {instance:randomUUID(),locator:{kind:"dataset",id:"new"}}]}));
  for(const state of [{...editor,scopeRevision:3},{...editor,effectiveParent:randomUUID()},
    {...editor,pendingWorkspaceToolCallIds:[]}]){
    assert(!recoveredAdvanceGuard(send.record,run,state)(draft));
  }
  assert(!recoveredAdvanceGuard(send.record,{...run,turnId:randomUUID()},editor)(draft));
});
