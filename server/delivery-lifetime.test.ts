import assert from "node:assert/strict";
import test from "node:test";
import {observationRestrictedMessage} from "../src/domain/observation-delivery";
import {agUiObservationDelivery} from "./ag-ui-observation-delivery";
import type {Payload} from "./task-store";

const id="50000000-0000-4000-8000-000000000001";
const threadId="50000000-0000-4000-8000-000000000002";
const body={observationCheck:{skill:"oneearth.observation-check@1",artifactId:"synthetic-gauge",
  version:"v1",variable:"WSPD",unit:"m/s",start:"2026-01-01",end:"2026-01-02"}};
const message="SYNTHETIC_PROTECTED_PROSE";
const start={type:"TEXT_MESSAGE_START",messageId:id,role:"assistant"};
const content={type:"TEXT_MESSAGE_CONTENT",messageId:id,delta:message};
const end={type:"TEXT_MESSAGE_END",messageId:id};
const finished=(response:Payload)=>({type:"RUN_FINISHED",runId:id,threadId,result:{
  oneearth:{version:1,messageId:id,response}}});
const terminal=finished({message});
const restricted=finished({message:observationRestrictedMessage,observationView:"restricted"});
const stopped={type:"RUN_ERROR",code:"OBSERVATION_VIEW_RESTRICTED",message:observationRestrictedMessage};
const snapshot={type:"STATE_SNAPSHOT",snapshot:{oneearth:{topic:"SYNTHETIC_SNAPSHOT"}}};

type Authorize=NonNullable<Parameters<typeof agUiObservationDelivery>[4]>;
function capture(authorize:Authorize,afterWrite?:(frame:Payload)=>void){
  const frames:Payload[]=[];
  const project=agUiObservationDelivery(id,body,undefined,async frame=>{
    // Capture the exact payload at write time, including any unrecognized fields.
    frames.push(structuredClone(frame));
    afterWrite?.(frame);
  },authorize);
  return {project,frames};
}

test("an authorized observation emits exactly the final prose and authorized terminal",async()=>{
  const {project,frames}=capture(async()=>"authorized");
  await project(start);
  await project({...content,delta:"SYNTHETIC_DRAFT"});
  await project(end);
  assert.deepEqual(frames,[]);
  await project(terminal);
  assert.deepEqual(frames,[start,content,end,finished({message,observationView:"authorized"})]);
});

test("denial before delivery publishes only a restricted terminal without opening text",async()=>{
  const {project,frames}=capture(async()=>"restricted");
  await project(terminal);
  assert.deepEqual(frames,[restricted]);
});

test("a revoked snapshot grant cannot reopen protected text even if access later returns",async()=>{
  let allowed=true;
  const {project,frames}=capture(async()=>allowed?"authorized":"restricted");
  await project(snapshot);
  assert.deepEqual(frames,[snapshot]);
  allowed=false;
  await project({type:"STATE_SNAPSHOT",snapshot:{oneearth:{topic:"SYNTHETIC_LATE"}}});
  allowed=true;
  await project(terminal);
  assert.deepEqual(frames,[snapshot,restricted]);
});

test("revocation during text start permits a bodyless close but no replacement prose",async()=>{
  let allowed=true;
  const {project,frames}=capture(async()=>allowed?"authorized":"restricted",frame=>{
    if(frame.type==="TEXT_MESSAGE_START")allowed=false;
  });
  await project(terminal);
  assert.deepEqual(frames.slice(0,-1),[start,end]);
  assert.deepEqual(frames.at(-1),restricted);
});

test("revocation after the body suppresses buffered tools and ends without a repeated result",async()=>{
  let allowed=true;
  const {project,frames}=capture(async()=>allowed?"authorized":"restricted",frame=>{
    if(frame.type==="TEXT_MESSAGE_CONTENT")allowed=false;
  });
  await project({type:"TOOL_CALL_START",toolCallId:"item",toolCallName:"SYNTHETIC_TOOL"});
  await project({type:"TOOL_CALL_ARGS",toolCallId:"item",delta:"SYNTHETIC_ARGUMENT"});
  await project({type:"TOOL_CALL_END",toolCallId:"item"});
  assert.deepEqual(frames,[]);
  await project(terminal);
  assert.deepEqual(frames,[start,content,end,stopped]);
});

test("authorization failure before delivery propagates without synthesizing a denial",async()=>{
  const failure=Error("SYNTHETIC_AUTH_FAILURE");
  const {project,frames}=capture(async()=>{throw failure;});
  await assert.rejects(project(terminal),error=>error===failure);
  assert.deepEqual(frames,[]);
});

test("a failed authorization check cannot append text or expose the internal failure",async()=>{
  const failure=Error("SYNTHETIC_AUTH_FAILURE");
  let unavailable=false;
  const {project,frames}=capture(async()=>{
    if(unavailable)throw failure;
    return "authorized";
  },frame=>{if(frame.type==="TEXT_MESSAGE_START")unavailable=true;});
  await assert.rejects(project(terminal),error=>error===failure);
  // Only closing a previously opened frame is safe. The caller owns shutdown.
  assert.deepEqual(frames,frames.length===1?[start]:[start,end]);
});

test("a cancelled observation does not replay a buffered draft or synthesize text",async()=>{
  const {project,frames}=capture(async()=>"restricted");
  await project(start);
  await project(content);
  await project(end);
  assert.deepEqual(frames,[]);
  const cancelled={type:"RUN_FINISHED",runId:id,threadId,outcome:{type:"cancelled"}};
  await project({...cancelled,result:{oneearth:{response:{message:"SYNTHETIC_HIDDEN"}}},rawEvent:{detail:"SYNTHETIC_HIDDEN"}});
  assert.deepEqual(frames,[cancelled]);
});
test("a denied first snapshot stays closed for that stream, while a new authorized read can proceed",async()=>{
  for(const initial of ["restricted",undefined] as const){
    let allowed=false,calls=0;
    const authorize:Authorize=async()=>{calls++;return allowed?"authorized":initial;};
    const old=capture(authorize);
    await old.project(snapshot);
    allowed=true;
    await old.project(snapshot);
    await old.project(terminal);
    assert.deepEqual(old.frames,[restricted]);
    assert.equal(calls,1);
    const fresh=capture(authorize);
    await fresh.project(terminal);
    assert.deepEqual(fresh.frames,[start,content,end,finished({message,observationView:"authorized"})]);
  }
});
