import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {act,createElement,useState} from "react";
import {createRoot} from "react-dom/client";
import {activateAccount} from "../domain/account-runtime";
import {memoryIDB} from "../domain/memory-idb.fixture";
import {savedChatOperationRuns,savedChatRecovery} from "../domain/session-storage";
import {consumeDraft,snapshotDraft,type ComposerState} from "./composer";
import {useResearch} from "./use-research";
import {useVisibleAdvance} from "./use-visible-advance";

test("v2 treats a legacy-only refresh code like a lost response and looks up only the original run",async t=>{
  const db=memoryIDB(),origin="https://local.invalid",clock=Date.now;
  const doc={nodeType:9,activeElement:null,addEventListener(){},removeEventListener(){}};
  let serve:typeof fetch=async()=>{throw Error("unexpected request");};
  const globals={window:globalThis,document:doc,location:new URL(origin),HTMLIFrameElement:class {},
    dispatchEvent:()=>true,IS_REACT_ACT_ENVIRONMENT:true,indexedDB:db.factory,IDBKeyRange:db.range,
    fetch:((input,init)=>serve(input,init)) as typeof fetch};
  const reset=Object.entries(globals).map(([key,value])=>{
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
    return ()=>old?Object.defineProperty(globalThis,key,old):Reflect.deleteProperty(globalThis,key);
  });
  t.after(()=>{Date.now=clock;db.reopen();for(const undo of reset.reverse())undo();});
  activateAccount({accountId:randomUUID(),workspaceId:randomUUID()},()=>{},()=>undefined);
  for(const mode of ["ADVANCE_REFRESH_REQUIRED","lost"] as const){
    const conversation=randomUUID(),runId=randomUUID();
    const initial:ComposerState={conversation,text:"original question",revision:randomUUID(),attachments:[]};
    const original=structuredClone(initial),receipt=snapshotDraft(initial,runId,true,[]);
    let posts=0,heads=0,lookups=0,accepted=0,refused=0,turnId="",bound=false,originalOnly=true;
    const originalKey:{value:string|null}={value:null};
    serve=async(input,init={})=>{
      const path=new URL(String(input),origin).pathname;
      if(path.endsWith("/research-state"))return Response.json({conversationId:conversation,revision:0,actionId:null,range:null});
      if(path.endsWith("/advance")){
        heads++;
        return Response.json({identityVersion:2,advanceProof:{version:"0",token:"a".repeat(64)},effectiveParent:null,scopeRevision:0});
      }
      const key=new Headers(init.headers).get("X-OneEarth-Operation-Key");
      if(init.method==="POST"){
        posts++;
        const wire=JSON.parse(String(init.body)),sub=wire.forwardedProps.oneearth.submission;
        turnId=wire.messages.at(-1).id;
        originalKey.value=key;
        bound=path==="/api/ag-ui"&&wire.runId===runId&&wire.threadId===conversation&&
          sub.identityVersion===2&&sub.advanceProof.version==="0"&&sub.advanceProof.token==="a".repeat(64);
        if(mode==="lost")throw Error("synthetic disconnect");
        return Response.json({code:mode,error:"fixture"},{status:409});
      }
      if(path.startsWith("/api/tasks/")){
        lookups++;
        originalOnly&&=(init.method??"GET")==="GET"&&path==="/api/tasks/"+runId&&!!originalKey.value&&key===originalKey.value;
        // Cross the recovery deadline only after observing the original GET.
        Date.now=()=>clock()+65000;
        return new Response(null,{status:404});
      }
      return new Response(null,{status:503});
    };
    const root=createRoot({nodeType:1,tagName:"DIV",ownerDocument:doc,addEventListener(){},removeEventListener(){}} as unknown as Element);
    let research!:ReturnType<typeof useResearch>,view!:ReturnType<typeof useVisibleAdvance>,draft!:ComposerState;
    let send!:()=>Promise<void>;
    const recovered=()=>{accepted++;};
    function Editor(){
      const [value,setDraft]=useState(initial);
      draft=value;
      research=useResearch(conversation,undefined,recovered);
      view=useVisibleAdvance(conversation,value,null,research.state?.revision,!research.restoring&&!research.sending,true,undefined);
      send=()=>research.send({question:value.text,runId,advance:view.prepare,onAdvanceConflict:view.invalidate,
        executor:{selection:{executorId:"oneearth",modelServiceId:"fixture",modelId:"unit"}} as never,
        validateAttachments:async()=>({items:[],recheck(){},onPaperRefusal(){}}),readHead:async()=>assert.fail(),
        onSubmitting(){},onNotSubmitted(){refused++;},onAccepted(id,guard){
          accepted++;setDraft(previous=>guard&&!guard(previous)?previous:consumeDraft(previous,receipt,id));
        }});
      return null;
    }
    try{
      await act(async()=>{root.render(createElement(Editor));});
      for(let n=0;n<100&&!view.ready;n++)await act(async()=>{await new Promise<void>(resolve=>setImmediate(resolve));});
      assert(view.ready,mode);
      try{await act(async()=>{await send();});}finally{Date.now=clock;}
      const {handles}=await savedChatRecovery(conversation);
      assert.deepEqual({posts,heads,lookups,accepted,refused,bound,originalOnly},
        {posts:1,heads:1,lookups:1,accepted:0,refused:0,bound:true,originalOnly:true},mode);
      assert.deepEqual(handles.map(h=>[h.runId,h.turnId,h.pending]),[[runId,turnId,true]],mode);
      assert(handles[0].accessKey===originalKey.value,mode);
      assert.equal((await savedChatOperationRuns(conversation)).length,0,mode);
      assert.deepEqual(research.turns.map(row=>[row.runId,row.unverified]),[[runId,true]],mode);
      assert.deepEqual(draft,original,mode);
    }finally{Date.now=clock;await act(async()=>root.unmount());}
  }
});
