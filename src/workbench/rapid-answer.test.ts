import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {createElement,useState,type Dispatch,type SetStateAction} from "react";
import {createRoot} from "react-dom/client";
import {activateAccount} from "../domain/account-runtime";
import {nativeAgUiProtocolVersion,oneEarthAgUiVersion} from "../domain/native-ag-ui";
import {memoryIDB} from "../domain/memory-idb.fixture";
import {savedChatOperationRuns} from "../domain/session-storage";
import {consumeDraft,editDraft,snapshotDraft,type ComposerState} from "./composer";
import {useResearch} from "./use-research";
import {useVisibleAdvance} from "./use-visible-advance";

test("rapid AG-UI answer while the accepted history transaction is still open",async t=>{
  const db=memoryIDB(),origin="https://local.invalid";
  const doc={nodeType:9,addEventListener(){},removeEventListener(){},activeElement:null};
  let hold=false,waiting=false;
  // Only the first write AFTER the POST is delayed. Keep that memory-IDB
  // transaction open with a harmless read so the commit cannot win the race.
  const indexedDB={open(name:string){
    const request=db.factory.open(name);
    const connection=request.result as IDBDatabase;
    const open=connection.transaction.bind(connection);
    connection.transaction=(stores,mode,options)=>{
      const tx=open(stores,mode,options);
      if(mode==="readwrite"&&hold&&!waiting){
        waiting=true;
        const store=tx.objectStore("workspaces");
        const tick=()=>{if(hold)store.get(["fixture-commit-barrier"]).onsuccess=tick;};
        tick();
      }
      return tx;
    };
    return request;
  }};
  let serve:typeof fetch=async()=>{throw Error("unexpected request");};
  const fixture={window:globalThis,document:doc,location:new URL(origin),HTMLIFrameElement:class {},
    dispatchEvent:()=>true,indexedDB,IDBKeyRange:db.range,localStorage:{getItem:()=>null},
    fetch:((url,options)=>serve(url,options)) as typeof fetch};
  const cleanup=Object.entries(fixture).map(([name,value])=>{
    const old=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});
    return ()=>old?Object.defineProperty(globalThis,name,old):Reflect.deleteProperty(globalThis,name);
  });
  t.after(()=>{hold=false;db.reopen();for(const reset of cleanup.reverse())reset();});
  activateAccount({accountId:"synthetic",workspaceId:"fixture"},()=>{},()=>undefined);
  const immediate=()=>new Promise<void>(done=>setImmediate(done));
  async function wait(until:()=>boolean,step:string){
    for(let i=0;i<250;i++){if(until())return;await new Promise(resolve=>setTimeout(resolve,5));}
    assert.fail(step);
  }
  for(const edit of [false,true])await t.test(edit?"new revision stays intact":"original revision is consumed",async()=>{
    const conversation=randomUUID(),runId=randomUUID(),question="original",message="immediate answer";
    const initial:ComposerState={conversation,revision:randomUUID(),text:question,attachments:[]};
    const receipt=snapshotDraft(initial,runId,true,initial.attachments);
    const container={nodeType:1,tagName:"DIV",ownerDocument:doc,addEventListener(){},removeEventListener(){}};
    const root=createRoot(container as unknown as Element);
    let draft!:ComposerState,setDraft!:Dispatch<SetStateAction<ComposerState>>;
    let research!:ReturnType<typeof useResearch>,advance!:ReturnType<typeof useVisibleAdvance>;
    let parent:string|null=null,settled:string|undefined,turnId="",posts=0,reads=0,accepted=0,lookups=0;
    let guarded=false,refused="",badWire=false;
    const recover=()=>{lookups++;};
    function Editor(){
      [draft,setDraft]=useState(initial);
      research=useResearch(conversation,undefined,recover);
      const turns=[...research.turns].reverse();
      parent=turns.find(x=>!!x.answer&&x.threadId===conversation)?.runId??null;
      settled=turns.find(x=>!x.reading&&!x.unverified)?.runId;
      const visible=!!draft.text.trim();
      advance=useVisibleAdvance(conversation,draft,parent,research.state?.revision,
        visible&&!research.restoring&&!research.rangeBusy&&!research.sending,visible,settled);
      return null;
    }
    hold=false;waiting=false;
    serve=async(input,options={})=>{
      const path=new URL(String(input),origin).pathname;
      if(path.endsWith("/research-state"))return Response.json({conversationId:conversation,revision:0,actionId:null,range:null});
      if(path.endsWith("/executors"))return new Response(null,{status:503});
      if(path.endsWith("/advance"))return Response.json({identityVersion:2,
        advanceProof:{version:posts?"2":"0",token:"a".repeat(64)},effectiveParent:posts?runId:null,scopeRevision:0});
      if(path==="/api/ag-ui"){
        const wire=JSON.parse(String(options.body));
        const user=wire.messages.at(-1);
        turnId=user.id;
        if(options.method!=="POST"||wire.threadId!==conversation||wire.runId!==runId||user.content!==question||
          wire.forwardedProps.oneearth.submission.identityVersion!==2)badWire=true;
        posts++;
        hold=true;
        const identity={runId,threadId:conversation};
        const frames=[
          {type:"RUN_STARTED",...identity,protocolVersion:nativeAgUiProtocolVersion},
          {type:"TEXT_MESSAGE_START",messageId:runId,role:"assistant"},
          {type:"TEXT_MESSAGE_CONTENT",messageId:runId,delta:message},
          {type:"TEXT_MESSAGE_END",messageId:runId},
          {type:"RUN_FINISHED",...identity,result:{oneearth:{version:oneEarthAgUiVersion,messageId:runId,response:{message}}}},
        ];
        return new Response(frames.map(frame=>"data: "+JSON.stringify(frame)+"\n\n").join(""),
          {status:200,headers:{"Content-Type":"text/event-stream"}});
      }
      if(path==="/api/tasks/"+runId+"/record"){
        reads++;
        return Response.json({id:runId,conversationId:conversation,turnId,question,result:{message}});
      }
      if(path.startsWith("/api/tasks/"))lookups++;
      return new Response(null,{status:404});
    };
    root.render(createElement(Editor));
    try{
      await wait(()=>advance?.ready&&!research.restoring,"editor never acquired the initial head");
      const sending=research.send({question,runId,advance:advance.prepare,onAdvanceConflict:advance.invalidate,
        executor:{selection:{executorId:"oneearth",modelServiceId:"fixture",modelId:"unit"}} as never,
        validateAttachments:async()=>({items:[],recheck(){},onPaperRefusal(){}}),
        readHead:async()=>{throw Error("unexpected coverage");},onSubmitting(){},onNotSubmitted(reason){refused=reason;},
        onAccepted(operation,guard){
          accepted++;
          guarded=!!guard&&operation===runId;
          setDraft(previous=>guard&&!guard(previous)?previous:consumeDraft(previous,receipt,operation));
        }});
      const edited=editDraft(initial,"follow-up");
      try{
        await wait(()=>waiting&&research.turns.some(x=>x.runId===runId&&(x.draft===message||x.answer?.message===message)),
          "the answer did not arrive while local promotion was pending");
        assert.equal(accepted,0);
        assert.equal(draft.text,question);
        if(edit){
          setDraft(edited);
          await wait(()=>draft.revision===edited.revision,"edit was not committed");
        }
      }finally{hold=false;}
      await sending;
      await wait(()=>!research.sending&&parent===runId&&settled===runId,"answer did not become the visible parent");
      assert.deepEqual({posts,reads,accepted,lookups,guarded,refused,badWire},
        {posts:1,reads:1,accepted:1,lookups:0,guarded:true,refused:"",badWire:false});
      assert.equal(draft.text,edit?edited.text:"");
      if(edit)assert.deepEqual(draft,edited);
      else assert.notEqual(draft.revision,initial.revision);
      assert.deepEqual((await savedChatOperationRuns(conversation)).map(x=>[x.runId,x.turnId]),[[runId,turnId]]);
    }finally{hold=false;root.unmount();await immediate();await immediate();}
  });
});
