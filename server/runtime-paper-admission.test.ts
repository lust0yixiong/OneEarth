import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test,{type TestContext} from "node:test";
import {scopedQuestionContext} from "../src/domain/question-scope";
import {defaultChatModel} from "../src/domain/chat-model";
import {AgUiInputError,readAgUiInput} from "./ag-ui-input";
import {paperResultKind,type PaperQuery} from "./discovery-materials-contract";
import {executorAccessHash} from "./executor-run-authority";
import {runtimeActionLoop} from "./runtime-action-loop";
import {bindRuntimeActionResume} from "./runtime-action-session";
import {currentPaperRecords,recheckPaperUse} from "./runtime-paper-publication";

const head={generation:"generation-A",revision:"revision-A"};
const id="earthnano:"+"1".repeat(64),dsKey="doi:10.1000/sample";
const attachment={kind:"dataset" as const,id,title:"sample",source:"文献资料",version:null};
const row={id,dsKey,assertionCatalogKind:"metadata-only",papers:0,paperTitle:"",studyContext:"",points:[],
 need:{product:attachment.title,source:attachment.source,datasetId:dsKey,detail:"sample",status:"",type:"unit",
  profile:{role:"data",coverage:""},tabs:[{kind:"table",label:"数据集时空元数据",rows:[]}]}};
const signal=new AbortController().signal;
function wire(){
 const submission:Record<string,unknown>={context:scopedQuestionContext([attachment],null),config:defaultChatModel};
 return {runId:randomUUID(),threadId:randomUUID(),messages:[{id:randomUUID(),role:"user",content:"核对这份元数据"}],
  tools:[],context:[],state:{},forwardedProps:{oneearth:{version:1,submission}}};
}

test("only a new explicit paper dataset may pin a head and both head fields participate in AG-UI identity",()=>{
 const request=wire(),submission=request.forwardedProps.oneearth.submission;
 const plain=readAgUiInput(request);
 submission.paperHead={...head};
 const pinned=readAgUiInput(request);
 assert.deepEqual(pinned.paperHead,head);
 assert.deepEqual(pinned.body,plain.body);
 assert.notEqual(pinned.fingerprint,plain.fingerprint);
 submission.paperHead={revision:head.revision,generation:head.generation};
 assert.equal(readAgUiInput(request).fingerprint,pinned.fingerprint);
 for(const changed of [{...head,generation:"B"},{...head,revision:"B"}]){
  submission.paperHead=changed;
  assert.notEqual(readAgUiInput(request).fingerprint,pinned.fingerprint);
 }
 for(const invalid of [null,{},[],{...head,revision:""},{...head,generation:" g"},{...head,revision:"x".repeat(201)},{...head,map:true}]){
  submission.paperHead=invalid;assert.throws(()=>readAgUiInput(request),AgUiInputError);
 }
 submission.paperHead=head;
 for(const status of ["resolved","cancelled"])
  assert.throws(()=>readAgUiInput({...request,resume:[{interruptId:randomUUID(),status,payload:{text:"x"}}]}),AgUiInputError);
 for(const item of [null,{...attachment,id:"haina:1"},{kind:"reference",reference:{kind:"asset",id}},{kind:"grid",id},{...attachment,id:[id]}]){
  submission.context={attachedScope:[item],candidateIds:[id],citation:{locator:{documentId:id,kind:"table"}}};
  assert.throws(()=>readAgUiInput(request),AgUiInputError);
 }
});

function service(t:TestContext){
 const calls:PaperQuery[]=[];
 const state={status:200,head,record:row};
 t.mock.method(globalThis,"fetch",async(url:URL,init:RequestInit)=>{
  assert.equal(url.pathname,"/message:send");
  const input=JSON.parse(String(init.body)).message.parts[0].data.input;
  calls.push(input);
  if(state.status!==200)return new Response(null,{status:state.status});
  return Response.json({message:{role:"ROLE_AGENT",messageId:"reply",contextId:"unit",
   parts:[{data:{kind:paperResultKind,operation:"current",value:{head:state.head,records:[state.record]}}}]}});
 });
 return {calls,state};
}

test("same-ID changes, denied reads and unavailable reads cannot silently retry or fall back to history",async t=>{
 const {calls,state}=service(t);
 for(const status of [401,403,404,409,410,503]){
  state.status=status;
  await assert.rejects(currentPaperRecords([id],signal,head),{status});
  assert.deepEqual(calls.splice(0),[{operation:"current",ids:[id],expectedHead:head}]);
 }
 state.status=200;
 for(const changed of [{...head,generation:"B"},{...head,revision:"B"}]){
  state.head=changed;
  await assert.rejects(currentPaperRecords([id],signal,head),{status:409});
 }
 state.head=head;
 for(const field of ["catalogSummary","coverageOnly","publicMap","queryHighlight"]){
  state.record={...row,[field]:true};
  await assert.rejects(currentPaperRecords([id],signal,head),{status:503});
 }
});

async function prepareFixture(){
 const adapter={capabilities:{identity:{id:"unit",revision:"test.v1"},actions:[],inputs:["query","attachments"]}};
 const registry={select:()=>adapter,requireResume:()=>adapter};
 const tasks={operations:{transaction:async(fn:()=>unknown)=>fn()}};
 const loop=await runtimeActionLoop(tasks as unknown as Parameters<typeof runtimeActionLoop>[0],[],async()=>({}),
  undefined,undefined,registry as unknown as Parameters<typeof runtimeActionLoop>[5]);
 const research={read:async(conversationId:string)=>({conversationId,revision:0})};
 return (decoded:ReturnType<typeof readAgUiInput>)=>loop.prepare(decoded.id,decoded.body,"a".repeat(64),
  research as Parameters<typeof loop.prepare>[3],{paperHead:decoded.paperHead});
}

test("attachment metadata and final admission share one head and resume uses only the saved executor binding",async t=>{
 const {calls,state}=service(t),prepare=await prepareFixture(),request=wire();
 request.forwardedProps.oneearth.submission.paperHead=head;
 const decoded=readAgUiInput(request);
 const prepared=await prepare(decoded);
 assert.ok(!("error" in prepared));
 const action=decoded.body.serverRuntimeAction;
 assert.ok(action);
 const expected={operation:"current",ids:[id],expectedHead:head};
 assert.deepEqual(calls.splice(0),[expected,expected]);
 assert.deepEqual(action.context.paperUse,{head,items:[{id,dsKey}]});
 const persisted=JSON.parse(JSON.stringify(action)),key="b".repeat(64);
 const db={async query(sql:string){
  if(sql.includes("to_regclass"))return {rows:[{relation:true}]};
  if(sql.includes("runtime_action_sessions"))return {rows:[{session_id:decoded.id,...persisted}]};
  if(sql.includes("runtime_executor_run_authority"))return {rows:[{access_hash:executorAccessHash(key)}]};
  if(sql.includes("runtime_action_calls"))return {rows:[{phase:0,decision:{kind:"clarify"}}]};
  if(sql.includes("runtime_chat_messages"))return {rows:[{body:JSON.stringify(decoded.body)}]};
  assert.fail("unexpected store access");
 }};
 const fresh=wire();fresh.threadId=request.threadId;
 fresh.forwardedProps.oneearth.submission={previousTaskId:decoded.id};
 const reply=readAgUiInput({...fresh,resume:[{interruptId:decoded.id,status:"resolved",payload:{text:"继续"}}]});
 const resumed=await bindRuntimeActionResume(db as unknown as Parameters<typeof bindRuntimeActionResume>[0],reply.body,reply.resume,key);
 assert.ok(resumed);
 assert.deepEqual(resumed.serverRuntimeAction.context.paperUse,action.context.paperUse);
 assert.ok(!("error" in await prepare({...reply,body:resumed})));
 assert.deepEqual(calls.splice(0),[expected]);
 state.head={...head,generation:"regrant"};
 await assert.rejects(prepare({...reply,body:resumed}),{status:409});
 assert.deepEqual(calls.splice(0),[expected]);
 state.head=head;
 for(const paperUse of [undefined,{items:action.context.paperUse.items},{...action.context.paperUse,items:[]}]){
  await assert.rejects(recheckPaperUse({...action.context,paperUse} as typeof action.context,signal),{status:409});
 }
 assert.equal(calls.length,0);
});

test("an unpinned legacy request acquires the first current head once and cannot renew it during admission",async t=>{
 const {calls,state}=service(t),prepare=await prepareFixture();
 const request=wire(),decoded=readAgUiInput(request);
 assert.ok(!("error" in await prepare(decoded)));
 assert.deepEqual(calls.splice(0),[{operation:"current",ids:[id]},{operation:"current",ids:[id],expectedHead:head}]);
 state.head={...head,revision:"B"};
 request.forwardedProps.oneearth.submission.paperHead=head;
 await assert.rejects(prepare(readAgUiInput(request)),{status:409});
 assert.deepEqual(calls,[{operation:"current",ids:[id],expectedHead:head}]);
});

test("native submissions distinguish a denied dataset from an ambiguous transport or a competing resume",async t=>{
 const {submitNativeChat}=await import("../src/domain/native-chat-client");
 t.mock.method(console,"error",()=>{}); // HttpAgent logs expected fixture refusals.
 const before=Object.getOwnPropertyDescriptor(globalThis,"location");
 Object.defineProperty(globalThis,"location",{configurable:true,value:new URL("https://unit.invalid")});
 t.after(()=>{if(before)Object.defineProperty(globalThis,"location",before);else Reflect.deleteProperty(globalThis,"location");});
 const run={runId:randomUUID(),threadId:randomUUID(),turnId:randomUUID()};
 const progress={onAccepted(){assert.fail("rejected before admission");},onDraft(){},onSummary(){},onResearchProgress(){},onStep(){},onLifecycle(){}};
 const resume={interruptId:randomUUID(),status:"resolved" as const,payload:{text:"继续"}};
 const sent:unknown[]=[];
 let code="EXECUTOR_DATASET_FORBIDDEN",status=410;
 t.mock.method(globalThis,"fetch",async(_url:URL,init:RequestInit)=>{
  sent.push(JSON.parse(String(init.body)));
  return Response.json({code},{status});
 });
 const submit=(continued:boolean)=>submitNativeChat(run,"核对资料",continued?{previousTaskId:resume.interruptId}:
  {...wire().forwardedProps.oneearth.submission,paperHead:head},new AbortController(),progress,"a".repeat(64),continued?resume:undefined);
 await assert.rejects(submit(false),{name:"ChatResponseError",code});
 assert.deepEqual(readAgUiInput(sent[0]).paperHead,head);
 for([status,code] of [[409,"EXECUTOR_DATASET_CHANGED"],[503,"EXECUTOR_DATASET_UNAVAILABLE"],[404,"EXECUTOR_DATASET_NOT_FOUND"]] as const){
  await assert.rejects(submit(true),{name:"ChatResponseError",code});
  assert.equal(readAgUiInput(sent.at(-1)).paperHead,undefined);
 }
 assert.equal(sent.length,4);
});
