import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {createElement} from "react";
import {createRoot} from "react-dom/client";
import {activateAccount} from "../domain/account-runtime";
import {useVisibleAdvance} from "./use-visible-advance";
import {useResearch} from "./use-research";
import type {ComposerState} from "./composer";
import {memoryIDB} from "../domain/memory-idb.fixture";

import {nativeAgUiProtocolVersion} from "../domain/native-ag-ui";
import {registerHooks} from "node:module";
import {renderToStaticMarkup} from "react-dom/server";

async function loadTurn(){
  const styles=registerHooks({load(url,context,next){
    if(url.endsWith(".css"))return {format:"module",source:"export default {};",shortCircuit:true};
    return next(url,context);
  }});
  try{return (await import("./Reading")).TurnReading;}
  finally{styles.deregister();}
}

for(const operation of ["discover","read"] as const)
test("workbench "+operation+" keeps the original task through stream handoff and clears pending on receipt",async t=>{
  const TurnReading=await loadTurn();
  const conversationId=randomUUID(),db=memoryIDB();
  const doc={nodeType:9,addEventListener(){},removeEventListener(){},activeElement:null};
  const origin="https://local.invalid";
  const container={nodeType:1,tagName:"DIV",ownerDocument:doc,addEventListener(){},removeEventListener(){}};
  let posts=0,reads=0,stops=0,received=0;
  let turnId="",cancelled=false;
  let stream!:ReadableStreamDefaultController<Uint8Array>;
  const emit=(data:object)=>stream.enqueue(new TextEncoder().encode("data: "+JSON.stringify(data)+"\n\n"));
  const stepName=operation==="read"?"source-read-unconfirmed":"discovery-unconfirmed";
  const pending=()=>{emit({type:"STEP_STARTED",stepName});emit({type:"STEP_FINISHED",stepName});};
  const api:typeof fetch=async(input,options={})=>{
    const path=new URL(String(input),origin).pathname;
    if(path.endsWith("/research-state"))return Response.json({conversationId,revision:0,actionId:null,range:null});
    if(path.endsWith("/executors"))return new Response(null,{status:503});
    if(path.endsWith("/advance")){
      return Response.json({identityVersion:2,advanceProof:{version:"0",token:"a".repeat(64)},effectiveParent:null,scopeRevision:0});
    }
    if(path==="/api/ag-ui"){
      posts++;
      const wire=JSON.parse(String(options.body));
      assert.equal(options.method,"POST");
      assert.equal(wire.runId,savedRun);
      turnId=wire.messages.at(-1).id;
      const body=new ReadableStream<Uint8Array>({start(controller){
        stream=controller;
        emit({type:"RUN_STARTED",threadId:conversationId,runId:savedRun,protocolVersion:nativeAgUiProtocolVersion});
        pending();
      }});
      return new Response(body,{headers:{"Content-Type":"text/event-stream"}});
    }
    if(path==="/api/tasks/"+savedRun){
      if(options.method==="DELETE"){stops++;return new Response(null,{status:409});}
      reads++;
      const task={id:savedRun,conversationId,turnId};
      if(cancelled)return Response.json({...task,status:"cancelled",runtimePhase:{phase:"cancelled"}});
      const unconfirmed=operation==="discover"&&reads===1;
      return Response.json({...task,status:"running",runtimePhase:{phase:"waiting-discovery",operation,
        ...(unconfirmed?{acceptance:"unconfirmed"}:{})}});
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
  if(operation==="discover")activateAccount({accountId:"A",workspaceId:"W"},()=>{},()=>undefined);
  const draft:ComposerState={conversation:conversationId,revision:randomUUID(),text:"synthetic",attachments:[]};
  let research!:ReturnType<typeof useResearch>,progress!:ReturnType<typeof useVisibleAdvance>;
  let savedRun="";
  const recovered=()=>{};
  function Editor(){
    research=useResearch(conversationId,undefined,recovered);
    progress=useVisibleAdvance(conversationId,draft,null,research.state?.revision,
      !research.restoring&&!research.sending,true,research.turns.find(x=>!x.reading&&!x.unverified)?.runId);
    return null;
  }
  const root=createRoot(container as unknown as Element);
  t.after(async()=>{root.unmount();db.reopen();await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));for(const reset of cleanup.reverse())reset();});
  const wait=async(ok:()=>boolean,stage:string)=>{
    for(let n=0;n<180;n++){if(ok())return;await new Promise(done=>setTimeout(done,8));}
    assert.fail(stage+" "+JSON.stringify([research.chatError,research.rangeError,progress.problem,posts,reads,stops]));
  };
  root.render(createElement(Editor));
  await wait(()=>progress?.ready&&!research.restoring,"first render");
  const submit=()=>research.send({question:draft.text,advance:progress.prepare,onAdvanceConflict:progress.invalidate,
    runId:savedRun=randomUUID(),executor:{selection:{executorId:"oneearth",modelServiceId:"fixture",modelId:"unit"}} as never,
    validateAttachments:async()=>({items:[],recheck(){},onPaperRefusal(){}}),readHead:async()=>{throw Error("unexpected coverage");},
    onSubmitting(){},onNotSubmitted(){},onAccepted(){received++;}});
  const sent=submit();
  const current=()=>research.turns.find(turn=>turn.runId===savedRun);
  await wait(()=>!!current()?.pendingDiscovery,"live status");
  assert.equal(reads,0);
  const render=()=>{
    const turn=current()!,noop=()=>{};
    const progress={version:1 as const,runId:savedRun,revision:1,
      actions:[{id:"old-progress",area:"reading" as const,status:"running" as const,order:1}]};
    return renderToStaticMarkup(createElement(TurnReading,{turn:{...turn,progress},sending:false,
      evidence:noop,stop:noop,lookup:noop,reply:noop}));
  };
  const html=render();
  assert.match(html,/role="status"[^]*受理待核实[^]*不会自动重发[^]*远端状态仍需核实[^]*停止任务/);
  assert.doesNotMatch(html,/读取来源中…/);
  let stop:Promise<void>|undefined;
  if(operation==="discover"){
    stream.close();
    await wait(()=>reads===1&&!!current()?.pendingDiscovery,"restored pending");
  }else{
    // An inconclusive stop starts a GET while the earlier stream is open.
    stop=research.stop(current()!);
  }
  await wait(()=>current()?.status===(operation==="discover"?"正在等待发现服务":"正在等待读取来源"),"receipt");
  if(stop){
    pending();
    await new Promise(done=>setTimeout(done,35));
    assert.equal(current()?.status,"正在等待读取来源");
    stream.close();
  }
  assert.equal(current()?.pendingDiscovery,false);
  assert.doesNotMatch(render(),/受理待核实/);
  assert.match(render(),/读取来源中…/);
  cancelled=true;
  await Promise.all([sent,stop]);
  await wait(()=>!current()?.reading,"terminal");
  assert.match(current()?.problem??"",/本地任务已取消/);
  assert.equal(current()?.turnId,turnId);
  assert.equal(posts,1);
  assert.equal(stops,operation==="read"?1:0);
  assert.equal(received,1);
});
