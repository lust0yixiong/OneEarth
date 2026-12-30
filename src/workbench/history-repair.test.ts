import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {act,createElement,useState,type Dispatch,type SetStateAction} from "react";
import {createRoot} from "react-dom/client";
import {activateAccount} from "../domain/account-runtime";
import {nativeAgUiProtocolVersion,oneEarthAgUiVersion} from "../domain/native-ag-ui";
import {memoryIDB} from "../domain/memory-idb.fixture";
import {acceptPreparedChat,savedChatOperationRuns,savedChatRecovery} from "../domain/session-storage";
import {workspaceDiscoveryAccessHeader} from "../domain/workspace-discovery";
import {recoveredAdvanceGuard} from "./advance-binding";
import type {AdvanceRecord} from "../domain/advance-draft";
import {consumeDraft,editDraft,snapshotDraft,type ComposerState} from "./composer";
import {useResearch} from "./use-research";
import {useVisibleAdvance} from "./use-visible-advance";

test("an acknowledged answer can repair local history without another submission",async t=>{
  const db=memoryIDB(),origin="https://local.invalid";
  const doc={nodeType:9,activeElement:null,addEventListener(){},removeEventListener(){}};
  let serve:typeof fetch=async()=>{throw Error("unexpected request");};
  const values={window:globalThis,document:doc,location:new URL(origin),HTMLIFrameElement:class {},
    dispatchEvent:()=>true,IS_REACT_ACT_ENVIRONMENT:true,indexedDB:db.factory,IDBKeyRange:db.range,
    fetch:((input,init)=>serve(input,init)) as typeof fetch};
  const reset=Object.entries(values).map(([k,value])=>{
    const old=Object.getOwnPropertyDescriptor(globalThis,k);
    Object.defineProperty(globalThis,k,{value,writable:true,configurable:true});
    return ()=>old?Object.defineProperty(globalThis,k,old):Reflect.deleteProperty(globalThis,k);
  });
  t.after(()=>{db.reopen();for(const undo of reset.reverse())undo();});
  activateAccount({accountId:randomUUID(),workspaceId:randomUUID()},()=>{},()=>undefined);
  for(const scenario of ["retry","other tab","unmount during lookup","pending confirmation","unchanged draft"] as const)await t.test(scenario,async()=>{
    const conversation=randomUUID(),runId=randomUUID(),question="original",message="verified answer";
    const initial:ComposerState={conversation,revision:randomUUID(),text:question,attachments:[]};
    const root=createRoot({nodeType:1,tagName:"DIV",ownerDocument:doc,addEventListener(){},removeEventListener(){}} as unknown as Element);
    let draft!:ComposerState,setDraft!:Dispatch<SetStateAction<ComposerState>>;
    let research!:ReturnType<typeof useResearch>,view!:ReturnType<typeof useVisibleAdvance>;
    let posts=0,reads=0,accepted=0,restored=0,checks=0,refused=0,turnId="",key="",originalOnly=true;
    let mode="complete";
    function latch(){
      let resolve!:()=>void;
      const promise=new Promise<void>(done=>{resolve=done;});
      return {promise,resolve};
    }
    const started=latch(),resume=latch();
    const receipt=snapshotDraft(initial,runId,true,[]);
    const onRecovered=(id:string,binding?:AdvanceRecord)=>{
      restored++;
      const read=view.editor,editor=read();
      if(!editor||!binding)return;
      const guard=recoveredAdvanceGuard(binding,{runId:id,turnId,threadId:conversation},editor,read);
      setDraft(previous=>guard(previous)?consumeDraft(previous,receipt,id):previous);
    };
    function Editor(){
      [draft,setDraft]=useState(initial);
      research=useResearch(conversation,undefined,onRecovered);
      const last=research.turns.at(-1);
      view=useVisibleAdvance(conversation,draft,last?.answer?runId:null,research.state?.revision,
        !research.restoring&&!research.sending,true,last?.answer?runId:undefined);
      return null;
    }
    serve=async(input,options={})=>{
      const path=new URL(String(input),origin).pathname;
      const access=new Headers(options.headers).get(workspaceDiscoveryAccessHeader);
      if(options.method==="POST"){
        posts++;
        const wire=JSON.parse(String(options.body));
        turnId=wire.messages.at(-1).id;
        key=access??"";
        originalOnly&&=path==="/api/ag-ui"&&wire.threadId===conversation&&wire.runId===runId&&!!key;
        // Preparation and durable dispatch already committed before this POST.
        db.failCommit();
        const identity={runId,threadId:conversation};
        const frames=[{type:"RUN_STARTED",...identity,protocolVersion:nativeAgUiProtocolVersion},
          {type:"TEXT_MESSAGE_START",messageId:runId,role:"assistant"},
          {type:"TEXT_MESSAGE_CONTENT",messageId:runId,delta:message},{type:"TEXT_MESSAGE_END",messageId:runId},
          {type:"RUN_FINISHED",...identity,result:{oneearth:{version:oneEarthAgUiVersion,messageId:runId,response:{message}}}}];
        return new Response(frames.map(frame=>"data: "+JSON.stringify(frame)+"\n\n").join(""),{headers:{"Content-Type":"text/event-stream"}});
      }
      if(path.endsWith("/research-state"))return Response.json({conversationId:conversation,revision:0,actionId:null,range:null});
      if(path.endsWith("/advance"))return Response.json({identityVersion:2,advanceProof:{version:posts?"2":"0",token:"a".repeat(64)},
        effectiveParent:posts?runId:null,scopeRevision:0});
      if(path==="/api/tasks/"+runId+"/record"){
        reads++;
        const interrupt=scenario==="pending confirmation"?{id:runId,kind:"question-check",status:"pending",
          questionCheck:{originalQuestion:question,proposedQuestion:"updated"}}:undefined;
        return Response.json({id:runId,conversationId:conversation,turnId,question,result:{message},interrupt});
      }
      if(path.startsWith("/api/tasks/")){
        checks++;
        originalOnly&&=path==="/api/tasks/"+runId&&(options.method??"GET")==="GET"&&access===key;
        if(mode==="delay"){started.resolve();await resume.promise;}
        if(mode==="missing"||mode==="revoked")return new Response(null,{status:mode==="missing"?404:403});
        return Response.json({id:runId,conversationId:conversation,turnId:mode==="mismatch"?randomUUID():turnId,status:"complete"});
      }
      return new Response(null,{status:503});
    };
    const send=(reply=false)=>research.send({question,runId:reply?randomUUID():runId,
      ...(reply?{parent:research.pendingCard,reply:{choice:"original" as const}}:{advance:view.prepare}),onAdvanceConflict:view.invalidate,
      executor:{selection:{executorId:"oneearth",modelServiceId:"fixture",modelId:"unit"}} as never,
      validateAttachments:async()=>({items:[],recheck(){},onPaperRefusal(){}}),readHead:async()=>assert.fail(),
      onSubmitting(){},onNotSubmitted(){refused++;},onAccepted(){accepted++;}});
    const failed=async()=>{
      assert.equal(research.turns[0]?.answer?.message,message);
      assert(research.restoring);
      assert.equal((await savedChatOperationRuns(conversation)).length,0);
      const pending=(await savedChatRecovery(conversation)).handles;
      assert.equal(pending.length,1);
      assert(pending[0].pending&&pending[0].runId===runId&&pending[0].turnId===turnId);
      assert.equal(accepted+restored,0);
      assert.equal(posts,1);
    };
    const repair=()=>research.retryHistorySave(research.turns[0]);
    let mounted=true;
    try{
      await act(async()=>{root.render(createElement(Editor));});
      for(let i=0;i<140&&!view.ready;i++)await act(async()=>{await new Promise<void>(done=>setImmediate(done));});
      assert(view.ready);
      await act(async()=>{await send();});
      assert.equal(research.turns[0].historySave,"unsaved");
      assert.deepEqual(draft,initial);
      if(scenario==="pending confirmation"){
        assert.equal(research.pendingCard?.runId,runId);
        assert(research.restoring,"unsaved confirmation must wait for the original history entry");
        await act(async()=>{await send(true);});
        assert.equal(checks,0);
        assert.equal(refused,1);
      }
      await failed();
      await act(async()=>{await send();});
      assert.equal(refused,scenario==="pending confirmation"?2:1);
      const edited=scenario==="unchanged draft"?initial:editDraft(initial,"new question");
      await act(async()=>setDraft(edited));
      if(scenario==="retry"){
        for(mode of ["missing","revoked","mismatch"]){
          await act(async()=>{await repair();});
          assert.equal(research.turns[0].historySave,"unconfirmed");await failed();
        }
        mode="complete";
        db.failCommit();
        await act(async()=>{await repair();});
        assert.equal(research.turns[0].historySave,"unsaved");await failed();
        await assert.rejects(acceptPreparedChat(conversation,runId,randomUUID()));
        await failed();
      }else if(scenario==="other tab"){
        assert(await acceptPreparedChat(conversation,runId,turnId));
      }
      const before=checks;
      mode="delay";
      let saving!:Promise<void>;
      await act(async()=>{saving=repair();await started.promise;});
      assert.equal(research.turns[0].historySave,"saving");
      await act(async()=>{await repair();});
      if(scenario==="pending confirmation"){
        await act(async()=>{await send(true);});
        assert.equal(checks,before+1);
        assert.equal(posts,1);
      }
      if(scenario==="unmount during lookup"){await act(async()=>root.unmount());mounted=false;}
      await act(async()=>{resume.resolve();await saving;});
      assert.deepEqual({posts,reads,checks,originalOnly,accepted,restored},
        {posts:1,reads:1,checks:before+1,originalOnly:true,accepted:0,restored:scenario==="other tab"||!mounted?0:1});
      assert.deepEqual(draft,edited);
      if(!mounted){await failed();return;}
      assert.equal(research.turns[0].historySave,undefined);
      assert.equal(research.turns[0].answer?.message,message);
      assert(!research.restoring);
      if(scenario==="pending confirmation")assert.equal(research.pendingCard?.runId,runId);
      for(let i=0;i<140&&!view.ready;i++)await act(async()=>{await new Promise<void>(done=>setImmediate(done));});
      assert(view.ready);
      assert.deepEqual((await savedChatOperationRuns(conversation)).map(row=>[row.runId,row.turnId]),[[runId,turnId]]);
      assert.equal((await savedChatRecovery(conversation)).handles.some(row=>row.pending),false);
    }finally{resume.resolve();if(mounted)await act(async()=>root.unmount());}
  });
});
