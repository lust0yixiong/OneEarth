import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {agUiObservationDelivery} from "./ag-ui-observation-delivery";
import {nativeAgUiProtocolVersion} from "../src/domain/native-ag-ui";
import {recoverNativeChat,submitNativeChat} from "../src/domain/native-chat-client";
import {observationRestrictedQuestion,restrictedObservationResponse} from "../src/domain/observation-delivery";
import type {Payload} from "./task-store";

test("a restricted ending with no text recovers the original redacted archive without resubmitting",async t=>{
  const run={threadId:randomUUID(),runId:randomUUID(),turnId:randomUUID()};
  const {threadId,runId,turnId}=run;
  const body={observationCheck:{skill:"oneearth.observation-check@1",artifactId:"synthetic-gauge",
    version:"v1",variable:"WSPD",unit:"m/s",start:"2026-01-01",end:"2026-01-02"}};
  const frames:Payload[]=[];
  const projection=agUiObservationDelivery(runId,body,undefined,async frame=>{frames.push(frame);},async()=>"restricted");
  await projection({type:"RUN_STARTED",threadId,runId,protocolVersion:nativeAgUiProtocolVersion});
  await projection({type:"RUN_FINISHED",threadId,runId,result:{oneearth:{version:1,messageId:runId,response:{message:"SYNTHETIC_UNREADABLE"}}}});
  assert.deepEqual(frames.map(f=>f.type),["RUN_STARTED","RUN_FINISHED"]);
  assert.doesNotMatch(JSON.stringify(frames),/SYNTHETIC_UNREADABLE/);
  const before=Object.getOwnPropertyDescriptor(globalThis,"location");
  const origin="https://fixture.invalid";
  Object.defineProperty(globalThis,"location",{configurable:true,value:new URL(origin)});
  t.after(()=>{if(before)Object.defineProperty(globalThis,"location",before);else Reflect.deleteProperty(globalThis,"location");});
  const task={id:runId,conversationId:threadId,turnId,status:"complete"};
  const path="/api/tasks/"+runId,requests:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:string|URL,options:RequestInit={})=>{
    const p=new URL(String(url),origin).pathname;
    requests.push((options.method??"GET")+" "+p);
    if(p==="/api/ag-ui")return new Response(frames.map(f=>"data: "+JSON.stringify(f)+"\n\n").join(""),
      {headers:{"Content-Type":"text/event-stream"}});
    if(p===path)return Response.json(task);
    if(p===path+"/record")return Response.json({...task,question:observationRestrictedQuestion,result:restrictedObservationResponse()});
    return new Response(null,{status:404});
  });
  const text:string[]=[];
  let admitted=0;
  const progress={onAccepted(){admitted++;},onDraft(delta:string){text.push(delta);},onSummary(){},onResearchProgress(){},onStep(){},onLifecycle(){}};
  const reply=await submitNativeChat(run,"synthetic question",{},new AbortController(),progress,"a".repeat(64));
  assert.equal(reply,undefined);
  assert.equal(admitted,1);
  assert.deepEqual(text,[]);
  const original=await recoverNativeChat(run,AbortSignal.timeout(2000),progress);
  assert.deepEqual(original.response,restrictedObservationResponse());
  assert.deepEqual(requests,["POST /api/ag-ui","GET "+path,"GET "+path+"/record"]);
});
