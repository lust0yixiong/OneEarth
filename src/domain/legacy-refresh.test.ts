import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {activateAccount} from "./account-runtime";
import {nativeAgUiProtocolVersion} from "./native-ag-ui";
import {ChatResponseError} from "./chat-response";
import {isRejectedChatPost,isDefiniteAdvanceRefusal,submitNativeChat} from "./native-chat-client";

test("only an exact legacy account new-write refusal requests refresh without resubmission",async t=>{
  const run={threadId:randomUUID(),runId:randomUUID(),turnId:randomUUID()};
  const code="ADVANCE_REFRESH_REQUIRED";
  const origin="https://fixture.invalid";
  let accepted=0,posts=0;
  const progress={onAccepted(){accepted++;},onStep(){},onLifecycle(){},onResearchProgress(){},onDraft(){},onSummary(){}};
  const refusal=()=>Response.json({code,error:"ignored upstream text"},{status:409});
  let reply=refusal;
  const api:typeof fetch=async(url,init)=>{
    assert.equal(String(url),origin+"/api/ag-ui");assert.equal(init?.method,"POST");
    assert.equal(JSON.parse(String(init.body)).runId,run.runId);
    posts++;
    return reply();
  };
  const original=Object.getOwnPropertyDescriptors(globalThis);
  for(const [k,value] of Object.entries({location:new URL(origin),window:globalThis,fetch:api})){
    Object.defineProperty(globalThis,k,{configurable:true,writable:true,value});
    t.after(()=>{if(original[k])Object.defineProperty(globalThis,k,original[k]);else Reflect.deleteProperty(globalThis,k);});
  }
  const post=(submission:object={},resume=false)=>submitNativeChat(run,"合成问题",submission,new AbortController(),progress,
    "a".repeat(64),resume?{interruptId:randomUUID(),status:"resolved",payload:{}}:undefined);
  assert.equal(await post(),undefined);
  activateAccount({accountId:randomUUID(),workspaceId:randomUUID()},()=>{},()=>undefined);
  for(const make of [refusal,()=>Response.json({code},{status:409})]){
    reply=make;
    const before=posts;
    await assert.rejects(post(),e=>e instanceof ChatResponseError&&e.code===code&&isRejectedChatPost(e)&&
      !isDefiniteAdvanceRefusal(e)&&e.message.includes("刷新")&&!e.message.includes("ignored"));
    assert.equal(posts,before+1);
  }
  assert(!isRejectedChatPost(new ChatResponseError("",code)));
  const ambiguous=[
    ()=>Response.json({code},{status:503}),
    ()=>Response.json({code},{status:409,headers:{Location:"/api/tasks/"+run.runId}}),
    ()=>Response.json({code,extra:true},{status:409}),
    ()=>Response.json({code,error:{}},{status:409}),
    ()=>Response.json({code:"ADVANCE_STALE"},{status:409}),
    ()=>Response.json({code:"RUN_ALREADY_ACCEPTED"},{status:409}),
  ];
  for(const make of ambiguous){reply=make;assert.equal(await post(),undefined);}
  reply=refusal;
  const resumed=await post({},true);
  assert(resumed&&"conflict" in resumed);
  assert.equal(await post({identityVersion:2,advanceProof:{version:"0",token:"a".repeat(64)}}),undefined);
  assert.equal(posts,5+ambiguous.length);
  await assert.rejects(post({discoveryReference:{runId:randomUUID(),accessKey:"b".repeat(64)}}),isRejectedChatPost);
  const before=posts;
  await assert.rejects(post({identityVersion:2,advanceProof:{version:"0",token:"c".repeat(64)}},true),
    e=>e instanceof ChatResponseError&&e.code==="ADVANCE_INPUT_INVALID");
  assert.equal(posts,before);
  const stream=(status:number)=>new Response([
    {type:"RUN_STARTED",threadId:run.threadId,runId:run.runId,protocolVersion:nativeAgUiProtocolVersion},
    {type:"RUN_ERROR",message:"synthetic failure",code},
  ].map(event=>"data: "+JSON.stringify(event)+"\n\n").join(""),{status,headers:{"Content-Type":"text/event-stream"}});
  reply=()=>stream(409);
  assert.equal(await post(),undefined);
  const card=await post({},true);
  assert(card&&"conflict" in card);
  assert.equal(accepted,0);
  reply=()=>stream(200);
  await assert.rejects(post(),e=>e instanceof ChatResponseError&&e.code===code&&
    !isRejectedChatPost(e)&&!isDefiniteAdvanceRefusal(e));
  assert.equal(accepted,1);
  assert.equal(posts,before+3);
});
