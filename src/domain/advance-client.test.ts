import {isRejectedChatPost} from "./native-chat-client";
import assert from "node:assert/strict";
import test from "node:test";
import {activateAccount} from "./account-runtime";
import {workspaceHeader} from "./account-session";
import {loadAdvanceHead,parseAdvanceHead} from "./advance-client";
import {ChatResponseError} from "./chat-response";
import {isBeforeChatPostFailure,isDefiniteAdvanceRefusal,submitNativeChat} from "./native-chat-client";
import {nativeAgUiPath,nativeAgUiProtocolVersion} from "./native-ag-ui";
import {workspaceCollectionSnapshotPath} from "./workspace-collection-action";
import {workspaceDiscoveryAccessHeader} from "./workspace-discovery";

const id=(i:number)=>i.toString(16).padStart(8,"0")+"-0000-4000-8000-000000000000";
const run={threadId:id(1),runId:id(2),turnId:id(3)};
const key="a".repeat(64),token="b".repeat(64);
const proof={version:"3",token};
const head={identityVersion:2,advanceProof:proof,effectiveParent:id(4),scopeRevision:1};
const submission={identityVersion:2,advanceProof:proof,previousTaskId:head.effectiveParent};
const progress={onAccepted(){},onStep(){},onLifecycle(){},onResearchProgress(){},onDraft(){},onSummary(){}};
const signal=()=>new AbortController().signal;

test("only a strict, immutable version 2 snapshot can be displayed",()=>{
  const calls=["workspace:"+id(5)];
  const parsed=parseAdvanceHead({...head,pendingWorkspaceToolCallIds:calls});
  assert.ok(parsed);
  calls.push("workspace:"+id(6));
  assert.deepEqual(parsed?.pendingWorkspaceToolCallIds,[calls[0]]);
  assert(Object.isFrozen(parsed)&&Object.isFrozen(parsed.advanceProof)&&Object.isFrozen(parsed.pendingWorkspaceToolCallIds));
  assert.equal(parseAdvanceHead({...head,effectiveParent:null})?.effectiveParent,null);
  for(const row of [
    null,[],{}, {...head,identityVersion:1},{...head,accountId:"unknown"},
    {...head,effectiveParent:"BAD"},{...head,effectiveParent:undefined},
    {...head,scopeRevision:Number.MAX_SAFE_INTEGER+1},{...head,scopeRevision:-1},{...head,scopeRevision:"0"},
    ...["","00","-1","1.2","9".repeat(20),4].map(version=>({...head,advanceProof:{...proof,version}})),
    {...head,advanceProof:{...proof,other:false}},{...head,advanceProof:{...proof,token:"A".repeat(64)}},
    {...head,advanceProof:{...proof,token:token.slice(1)}},
    ...[undefined,null,"",["workspace:"],[calls[0],calls[0]],Array.from({length:65},(_,i)=>"workspace:"+id(i))]
      .map(pendingWorkspaceToolCallIds=>({...head,pendingWorkspaceToolCallIds})),
  ])assert.equal(parseAdvanceHead(row),undefined);
});

test("advance reads and single-dispatch classification use distinct evidence",async t=>{
  const origin="https://fixture.invalid";
  const prior=Object.getOwnPropertyDescriptor(globalThis,"location");
  const priorWindow=Object.getOwnPropertyDescriptor(globalThis,"window");
  const original=globalThis.fetch;
  const requests:{url:string;options:RequestInit}[]=[];
  let reply:()=>Response|Promise<Response>=()=>Response.json(head);
  const mock:typeof fetch=async(input,options={})=>{
    requests.push({url:new URL(String(input),origin).href,options});
    return reply();
  };
  const restore=(name:string,descriptor:PropertyDescriptor|undefined)=>{
    if(descriptor)Object.defineProperty(globalThis,name,descriptor);
    else Reflect.deleteProperty(globalThis,name);
  };
  t.after(()=>{globalThis.fetch=original;restore("window",priorWindow);restore("location",prior);});
  Object.defineProperty(globalThis,"location",{configurable:true,value:new URL(origin)});
  Object.defineProperty(globalThis,"window",{configurable:true,value:{fetch:mock}});
  globalThis.fetch=mock;
  await assert.rejects(loadAdvanceHead(run.threadId,signal()));
  assert.equal(requests.length,0);
  let checking: Promise<void> | undefined;
  activateAccount({accountId:id(7),workspaceId:id(8)},()=>{},()=>checking);
  globalThis.fetch=window.fetch;

  await t.test("GET is scoped, uncached and has no fallback, even on a hidden parent",async()=>{
    assert.deepEqual(await loadAdvanceHead(run.threadId,signal(),key,head.effectiveParent),head);
    const {url,options}=requests[0];
    assert.equal(url,origin+"/api/workspaces/"+run.threadId+"/advance?previousTaskId="+head.effectiveParent);
    const headers=new Headers(options.headers);
    assert.equal(headers.get(workspaceHeader),id(8));
    assert.equal(headers.get(workspaceDiscoveryAccessHeader),key);
    assert.equal(options.method,"GET");assert.equal(options.redirect,"error");assert.equal(options.cache,"no-store");
    assert.equal(options.credentials,"same-origin");assert.equal(options.mode,"same-origin");
    await assert.rejects(loadAdvanceHead(run.threadId,signal(),"invalid"));
    await assert.rejects(loadAdvanceHead(run.threadId,signal(),key,"invalid"));
    assert.equal(requests.length,1);
    for(const status of [404,409,503]){
      reply=()=>Response.json({code:"ADVANCE_READ_ONLY"},{status});
      await assert.rejects(loadAdvanceHead(run.threadId,signal()),error=>error instanceof ChatResponseError&&
        !isDefiniteAdvanceRefusal(error)&&!isBeforeChatPostFailure(error));
    }
    assert.equal(requests.length,4);
    assert(requests.slice(1).every(r=>r.url.endsWith("/advance")&&!new Headers(r.options.headers).has(workspaceDiscoveryAccessHeader)));
    const cut=new AbortController();
    reply=()=>{cut.abort();return Response.json(head);};
    await assert.rejects(loadAdvanceHead(run.threadId,cut.signal));
  });

  let accepted=0;
  const post=(body:object=submission,before?:()=>void,controller=new AbortController())=>
    submitNativeChat(run,"测试问题",body,controller,{...progress,onAccepted(){accepted++;}},key,undefined,[],token,before);
  await t.test("only exact v2 HTTP 409 advance refusals carry the definitive marker",async()=>{
    for(const code of ["ADVANCE_READ_ONLY","ADVANCE_ACTIVE","ADVANCE_PENDING","ADVANCE_STALE","ADVANCE_PARENT_CONFLICT"]){
      const n=requests.length;
      reply=()=>Response.json({error:"server text",code},{status:409});
      await assert.rejects(post(),error=>error instanceof ChatResponseError&&error.code===code&&
        isDefiniteAdvanceRefusal(error)&&!isBeforeChatPostFailure(error));
      assert.equal(requests.length,n+1);
      assert.equal(requests[n].url,origin+nativeAgUiPath);
      const wire=JSON.parse(String(requests[n].options.body));
      assert.deepEqual(wire.forwardedProps.oneearth.submission.advanceProof,proof);
      assert(!isDefiniteAdvanceRefusal(new ChatResponseError("",code)));
    }
    assert.equal(accepted,0);
  });
  await t.test("duplicate, unrelated conflict, unconfirmed response and disconnect never consume a draft",async()=>{
    for(const response of [
      ()=>Response.json({code:"RUN_ALREADY_ACCEPTED"},{status:409,headers:{Location:"/api/tasks/"+id(9)}}),
      ()=>Response.json({code:"ADVANCE_UNRECOGNIZED"},{status:409}),
      ()=>Response.json({code:"ADVANCE_STALE"},{status:503}),
      ()=>Response.json({code:"ADVANCE_STALE"},{status:500}),
      ()=>new Response("not json",{status:409}),
      ()=>{throw new Error("transport lost");},
    ]){
      const n=requests.length;reply=response;
      assert.equal(await post(),undefined);
      assert.equal(requests.length,n+1);
    }
    for(const [status,code] of [[409,"RUN_ID_CONFLICT"],[404,"ADVANCE_STALE"]] as const){
      reply=()=>Response.json({code},{status});
      await assert.rejects(post(),error=>error instanceof ChatResponseError&&!isBeforeChatPostFailure(error)&&
        !isDefiniteAdvanceRefusal(error)&&(status!==409||error.code===code));
    }
    reply=()=>Response.json({code:"ADVANCE_STALE"},{status:409});
    assert.equal(await post({}),undefined);
    assert.equal(accepted,0);
  });
  await t.test("a failed snapshot or changed editor stops before Chat POST",async()=>{
    const n=requests.length;
    const large={...submission,context:{workspaceCollection:{revision:key,items:"x".repeat(300000)}}};
    reply=()=>{throw Error("snapshot unavailable")};
    await assert.rejects(post(large),error=>isBeforeChatPostFailure(error)&&!isDefiniteAdvanceRefusal(error)&&
      error instanceof ChatResponseError&&error.code==="workspace_collection_snapshot_unconfirmed");
    reply=()=>Response.json({runId:run.runId,conversationId:run.threadId,turnId:run.turnId,revision:key});
    let checked=false;
    await assert.rejects(post(large,()=>{checked=true;throw Error("draft changed")}),isBeforeChatPostFailure);
    assert(checked);
    assert.equal(requests.length,n+2);
    assert(requests.slice(n).every(r=>r.url===origin+workspaceCollectionSnapshotPath(run.threadId,run.runId)));
    const abort=new AbortController();
    await assert.rejects(post(submission,()=>abort.abort(),abort),isBeforeChatPostFailure);
    assert.equal(requests.length,n+2);assert.equal(accepted,0);
  });
  await t.test("a changed editor during account revalidation cancels the final send",async()=>{
    const n=requests.length;
    let changed=false, release!:()=>void;
    checking=new Promise<void>(resolve=>{release=resolve;});
    const attempt=post(submission,()=>{if(changed)throw Error("edited");});
    await new Promise(resolve=>setImmediate(resolve));
    changed=true;release();checking=undefined;
    await assert.rejects(attempt,isBeforeChatPostFailure);
    assert.equal(requests.length,n);
  });
  await t.test("a confirmed snapshot followed by a capacity refusal never accepts chat",async()=>{
    const n=requests.length;
    const large={...submission,context:{workspaceCollection:{revision:key,items:"x".repeat(300000)}}};
    reply=()=>requests.length===n+1?Response.json({runId:run.runId,conversationId:run.threadId,turnId:run.turnId,revision:key})
      :Response.json({error:"busy"},{status:429});
    await assert.rejects(post(large),e=>isRejectedChatPost(e)&&!isBeforeChatPostFailure(e));
    assert.equal(requests.length,n+2);
    assert.equal(accepted,0);
    for (const status of [404,503]) {
      reply=()=>Response.json({error:"unknown"},{status});
      try { await post(); } catch(error) { assert(!isRejectedChatPost(error)); }
    }
  });
  await t.test("an accepted stream reporting the same conflict code is a runtime failure",async()=>{
    reply=()=>new Response([
      {type:"RUN_STARTED",threadId:run.threadId,runId:run.runId,protocolVersion:nativeAgUiProtocolVersion},
      {type:"RUN_ERROR",message:"runtime failure",code:"ADVANCE_STALE"},
    ].map(event=>"data: "+JSON.stringify(event)+"\n\n").join(""),{headers:{"Content-Type":"text/event-stream"}});
    await assert.rejects(post(),error=>error instanceof ChatResponseError&&error.code==="ADVANCE_STALE"&&
      !isBeforeChatPostFailure(error)&&!isDefiniteAdvanceRefusal(error));
    assert.equal(accepted,1);
  });
});
