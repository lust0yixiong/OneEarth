import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import type {AdvanceEditor,AdvanceHead} from "../domain/advance-draft";
import {observeAdvance,prepareAdvance,recoveredAdvanceGuard} from "./advance-binding";

function pending() {
  const threadId=randomUUID(),tool="workspace:"+randomUUID();
  const run={threadId,runId:randomUUID(),turnId:randomUUID()};
  const draft={conversation:threadId,text:"synthetic",revision:randomUUID(),attachments:[]};
  const view={accountId:"a",workspaceId:"w",conversationId:threadId,viewId:randomUUID()};
  const editor:AdvanceEditor={draft,view,now:1,effectiveParent:null,scopeRevision:1,pendingWorkspaceToolCallIds:[tool]};
  const head:AdvanceHead={identityVersion:2,advanceProof:{version:"1",token:"1".repeat(64)},
    effectiveParent:null,scopeRevision:1,pendingWorkspaceToolCallIds:[tool]};
  const seen=observeAdvance(editor,head,200);
  assert.ok(seen);
  let current:AdvanceEditor|undefined=editor;
  const read=()=>{if(!current)throw Error("editor left");return current;};
  const attempt=prepareAdvance(seen,read,run);
  attempt.dispatch([tool]);
  const live=attempt.accepted("run-started");
  const recovered=recoveredAdvanceGuard(attempt.record,run,editor,()=>current);
  return {live,recovered,editor,draft,change:(next?:AdvanceEditor)=>{current=next;}};
}

test("between acceptance and draft update a new view, parent, scope or pending tool preserves the draft",()=>{
  const {live,recovered,editor,draft,change}=pending();
  for(const next of [
    {...editor,view:{...editor.view,viewId:randomUUID()}},
    {...editor,view:{...editor.view,accountId:"other"}},
    {...editor,view:{...editor.view,workspaceId:"other"}},
    {...editor,effectiveParent:randomUUID()}, {...editor,scopeRevision:2},
    {...editor,pendingWorkspaceToolCallIds:[]},
    {...editor,draft:{...draft,revision:randomUUID()}},
  ]){
    change(next);
    assert.equal(live(draft),false);
    assert.equal(recovered(draft),false);
  }
});

test("a missing editor during delayed local promotion leaves the original revision untouched",()=>{
  const {live,recovered,draft,change}=pending();
  change();
  assert.equal(live(draft),false);
  assert.equal(recovered(draft),false);
});

test("an unchanged original revision may be consumed, never an edit queued in the same update",()=>{
  const {live,recovered,editor,draft,change}=pending();
  change({...editor,now:5});
  for(const consume of [live,recovered]){
    assert.equal(consume(draft),true);
    assert.equal(consume({...draft,revision:randomUUID()}),false);
    assert.equal(consume({...draft,attachments:[{instance:randomUUID(),locator:{kind:"dataset",id:"new"}}]}),false);
  }
});
