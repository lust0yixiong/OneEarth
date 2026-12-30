import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createElement} from "react";
import {createRoot} from "react-dom/client";
import {activateAccount} from "../domain/account-runtime";
import {savedChatRecovery,savedChatOperationRuns} from "../domain/session-storage";
import {useVisibleAdvance} from "./use-visible-advance";
import {listResearchHistory} from "../domain/research-history";
import {useResearch} from "./use-research";
import type {ComposerState} from "./composer";
import {memoryIDB} from "../domain/memory-idb.fixture";

test("React research and visible proof hooks submit once, defer ambiguity and restore by exact ID",async t=>{
  // No browser or network. React mounts a null-rendering component. Only
  // the container, IndexedDB and API are test doubles.
  const conversationId=randomUUID(),db=memoryIDB();
  const doc={nodeType:9,addEventListener(){},removeEventListener(){},activeElement:null};
  const origin="https://local.invalid";
  const container={nodeType:1,tagName:"DIV",ownerDocument:doc,addEventListener(){},removeEventListener(){}};
  let posts=0,heads=0,reads=0,received=0,lookups=0;
  let mode:"conflict"|"busy"|"stale"|"lost"|"verify"="busy";
  let attempt:{threadId:string;runId:string;turnId:string}|undefined;
  let malformed=false;
  const api:typeof fetch=async(input,options={})=>{
    const path=new URL(String(input),origin).pathname;
    if(path.endsWith("/research-state"))return Response.json({conversationId,revision:0,actionId:null,range:null});
    if(path.endsWith("/executors"))return new Response(null,{status:503});
    if(path.endsWith("/advance")){
      heads++;
      return Response.json({identityVersion:2,advanceProof:{version:"0",token:"a".repeat(64)},effectiveParent:null,scopeRevision:0});
    }
    if(path==="/api/ag-ui"){
      posts++;
      const wire=JSON.parse(String(options.body)),sub=wire.forwardedProps.oneearth.submission;
      if(options.method!=="POST"||sub.identityVersion!==2||sub.advanceProof.token!=="a".repeat(64)||sub.previousTaskId!==undefined)malformed=true;
      attempt={threadId:wire.threadId,runId:wire.runId,turnId:wire.messages.at(-1).id};
      if(mode==="conflict")return Response.json({code:"RUN_ID_CONFLICT"},{status:409});
      if(mode==="busy")return Response.json({error:"capacity"},{status:429});
      if(mode==="stale")return Response.json({code:"ADVANCE_STALE"},{status:409});
      throw Error("transport disconnected");
    }
    if(path.startsWith("/api/tasks/")){
      reads++;
      if(path!=="/api/tasks/"+attempt?.runId||!new Headers(options.headers).has("X-OneEarth-Operation-Key"))malformed=true;
      if(mode==="verify")return Response.json({id:attempt?.runId,conversationId,turnId:attempt?.turnId,status:"failed"});
      return new Response(null,{status:404});
    }
    return new Response(null,{status:404});
  };
  const fixture={window:globalThis,document:doc,location:new URL(origin),HTMLIFrameElement:class {},dispatchEvent:()=>true,
    indexedDB:db.factory,IDBKeyRange:db.range,localStorage:{getItem:()=>null,setItem(){throw Error("full");}},fetch:api};
  const cleanup=Object.entries(fixture).map(([name,value])=>{
    const old=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});
    return ()=>old?Object.defineProperty(globalThis,name,old):Reflect.deleteProperty(globalThis,name);
  });
  activateAccount({accountId:"A",workspaceId:"W"},()=>{},()=>undefined);
  const draft:ComposerState={conversation:conversationId,revision:randomUUID(),text:"synthetic",attachments:[]};
  let research!:ReturnType<typeof useResearch>,progress!:ReturnType<typeof useVisibleAdvance>;
  let savedRun="";
  const recover=(id:string,binding?:{turnId:string})=>{
    if(binding?.turnId===attempt?.turnId && id===savedRun)lookups++;
  };
  function Editor(){
    research=useResearch(conversationId,undefined,recover);
    progress=useVisibleAdvance(conversationId,draft,null,research.state?.revision,
      !research.restoring&&!research.sending,true,research.turns.find(x=>!x.reading&&!x.unverified)?.runId);
    return null;
  }
  let root=createRoot(container as unknown as Element);
  t.after(async()=>{root.unmount();db.reopen();await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));for(const reset of cleanup.reverse())reset();});
  const wait=async(ok:()=>boolean,stage:string)=>{
    for(let n=0;n<180;n++){if(ok())return;await new Promise(done=>setTimeout(done,8));}
    assert.fail(stage+" "+JSON.stringify([research.chatError,research.rangeError,progress.problem,heads,posts,reads,lookups]));
  };
  root.render(createElement(Editor));
  await wait(()=>progress?.ready&&!research.restoring,"first render");
  const submit=()=>research.send({question:draft.text,advance:progress.prepare,onAdvanceConflict:progress.invalidate,
    runId:savedRun=randomUUID(),executor:{selection:{executorId:"oneearth",modelServiceId:"fixture",modelId:"unit"}} as never,
    validateAttachments:async()=>({items:[],recheck(){},onPaperRefusal(){}}),readHead:async()=>{throw Error("unexpected coverage");},
    onSubmitting(){},onNotSubmitted(){},onAccepted(){received++;}});
  const clock=Date.now;
  try {
    Date.now=()=>clock()+310000;
    assert.throws(()=>progress.prepare!({threadId:conversationId,runId:randomUUID(),turnId:randomUUID()}),/过期/);
  } finally {Date.now=clock;}
  await wait(()=>!!progress.problem&&!progress.ready,"throttled timer");
  assert.equal(posts,0);
  progress.refresh();
  await wait(()=>progress.ready,"refresh expired proof");
  for(const variant of ["busy","stale","conflict"] as const){
    mode=variant;
    const seen=heads;
    await submit();
    await wait(()=>!!progress.problem&&!research.sending,"explicit refusal "+variant);
    assert.equal(heads,seen);
    assert.equal((await savedChatRecovery(conversationId)).handles.length,0);
    assert.equal(research.turns.length,0);
    assert.equal(received,0);
    progress.refresh();
    await wait(()=>progress.ready&&heads===seen+1,"explicit reread");
  }
  mode="lost";
  const pending=submit();
  await wait(()=>reads>0,"unknown receipt");
  const rows=await savedChatRecovery(conversationId);
  assert.equal(rows.handles.length,1);
  assert.equal(rows.handles[0].runId,savedRun);
  assert.equal((await savedChatOperationRuns(conversationId)).length,0);
  const navigation=await listResearchHistory();
  assert.equal(navigation.length,1);
  assert.equal(navigation[0].turns,0);
  assert.match(navigation[0].title,/待核对/);
  assert(!JSON.stringify(navigation).includes(draft.text));
  const original=savedRun;
  try {
    Date.now=()=>clock()+65000;
    await pending;
  } finally { Date.now=clock; }
  await wait(()=>!!research.turns[0]?.canDefer,"unconfirmed attempt");
  assert(research.restoring);
  research.defer(research.turns[0]);progress.refresh();
  await wait(()=>progress.ready&&!research.restoring,"explicit deferral");
  await submit();
  assert.equal(posts,4);
  assert.equal((await savedChatRecovery(conversationId)).handles[0].runId,original);
  savedRun=original;
  root.unmount();
  db.reopen();
  mode="verify";
  root=createRoot(container as unknown as Element);
  root.render(createElement(Editor));
  await wait(()=>lookups===1,"recover by original ID");
  assert.equal((await savedChatOperationRuns(conversationId)).length,1);
  assert.equal(posts,4);
  assert.equal(received,0);
  assert.equal(malformed,false);
});
