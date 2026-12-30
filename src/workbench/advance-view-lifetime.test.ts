import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {act,createElement} from "react";
import {createRoot} from "react-dom/client";
import {activateAccount} from "../domain/account-runtime";
import {useVisibleAdvance} from "./use-visible-advance";
import {recoveredAdvanceGuard} from "./advance-binding";

test("returning to the same scope after a reload cannot revive an earlier draft callback",async t=>{
  const threadId=randomUUID();
  const draft={conversation:threadId,text:"same text",revision:randomUUID(),attachments:[]};
  const doc={nodeType:9,activeElement:null,addEventListener(){},removeEventListener(){}};
  const container={nodeType:1,tagName:"DIV",ownerDocument:doc,addEventListener(){},removeEventListener(){}};
  let reads=0;
  const setup={window:globalThis,document:doc,location:new URL("https://local.invalid"),HTMLIFrameElement:class {},
    IS_REACT_ACT_ENVIRONMENT:true,fetch:async()=>{
      reads++;
      return Response.json({identityVersion:2,advanceProof:{version:"0",token:"a".repeat(64)},effectiveParent:null,scopeRevision:0});
    }};
  const reset=Object.entries(setup).map(([key,value])=>{
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    return ()=>old?Object.defineProperty(globalThis,key,old):Reflect.deleteProperty(globalThis,key);
  });
  const root=createRoot(container as unknown as Element);
  t.after(async()=>{try{await act(async()=>root.unmount());}finally{for(const restore of reset.reverse())restore();}});
  activateAccount({accountId:"a",workspaceId:"w"},()=>{},()=>undefined);
  let view!:ReturnType<typeof useVisibleAdvance>;
  function Editor({scope}:{scope:number|undefined}){
    view=useVisibleAdvance(threadId,draft,null,scope,true,true,undefined);
    return null;
  }
  const render=async(scope:number|undefined)=>act(async()=>{root.render(createElement(Editor,{scope}));});
  const accepted=()=>{
    assert.ok(view.ready);
    const run={threadId,runId:randomUUID(),turnId:randomUUID()};
    const attempt=view.prepare!(run),editor=view.editor;
    attempt.dispatch([]);
    return [attempt.accepted("run-started"),recoveredAdvanceGuard(attempt.record,run,editor()!,editor)];
  };
  await render(0);
  const old=accepted();
  for(const clear of old)assert.equal(clear(draft),true);
  // The workspace clears its scope while restoring history. The same numeric
  // value can then be loaded again without the component being unmounted.
  await render(undefined);
  for(const clear of old)assert.equal(clear(draft),false);
  await render(0);
  for(const clear of old)assert.equal(clear(draft),false);
  assert.equal(reads,2);
  const fresh=accepted();
  for(const clear of fresh)assert.equal(clear(draft),true);
  await act(async()=>view.invalidate("reload required"));
  for(const clear of fresh)assert.equal(clear(draft),false);
});
