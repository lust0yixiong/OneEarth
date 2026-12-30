import test, {type TestContext} from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {randomUUID} from "node:crypto";
import type {Request,Response,Router} from "express";
import {accountRequest} from "./account-ownership";
import {streamAgUiEvents} from "./ag-ui-reader-stream";
import {taskStatusRoutes,type TaskStore,type Payload} from "./task-store";
import {restrictedObservationResponse,observationRestrictedQuestion} from "../src/domain/observation-delivery";

const owner={accountId:randomUUID(),workspaceId:randomUUID()};
const id=randomUUID(),threadId=randomUUID(),turnId=randomUUID();
const started={type:"RUN_STARTED",runId:id,threadId};
const terminal={type:"RUN_FINISHED",runId:id,threadId,result:{oneearth:{response:{message:"SYNTHETIC_ANSWER"}}}};
const accessError={type:"RUN_ERROR",code:"ACCESS_EXPIRED",message:"当前会话不可读。"};
function account(t:TestContext){
 const old=process.env.ONEEARTH_ACCOUNTS_ENABLED;
 process.env.ONEEARTH_ACCOUNTS_ENABLED="1";
 t.after(()=>{if(old===undefined)delete process.env.ONEEARTH_ACCOUNTS_ENABLED;else process.env.ONEEARTH_ACCOUNTS_ENABLED=old;});
}
function sink(){
 const bus=new EventEmitter(),frames:Payload[]=[];
 const record=(chunk:string)=>{if(chunk.startsWith("data: "))frames.push(JSON.parse(chunk.slice(6)));};
 const stream=Object.assign(bus,{
  status(){return this;},set(){return this;},flushHeaders(){},writableEnded:false,destroyed:false,
  write(chunk:string):boolean{record(chunk);return true;},
  end(chunk?:string){if(chunk)record(chunk);stream.writableEnded=true;bus.emit("finish");},
  destroy(){stream.destroyed=true;bus.emit("close");},
 });
 return {frames,stream};
}
function playback(events:Payload[],out:ReturnType<typeof sink>,verify:()=>Promise<typeof owner|null>){
 const rows=events.map((event,i)=>({seq:i+1,event}));
 const original=structuredClone(rows);
 const chat={agUiEvents:async()=>rows};
 return accountRequest.run({principal:owner,sessionHash:"fixture",chatHomeSession:{
  isActive:()=>!out.stream.writableEnded&&!out.stream.destroyed,
  verifyCurrentSession:verify,sessionRef:"fixture",
 }},async()=>{
  await streamAgUiEvents(chat,id,out.stream as unknown as Response,{});
  assert.deepEqual(rows,original);
  for(const signal of ["close","finish","drain"])assert.equal(out.stream.listenerCount(signal),0);
 });
}
test("each visible AG-UI frame checks the same reader, including progress, text, tool events and error recovery",async t=>{
 account(t);
 for(const withheld of [
  {type:"TEXT_MESSAGE_CONTENT",messageId:id,delta:"SYNTHETIC_TEXT"},
  {type:"STATE_SNAPSHOT",snapshot:{researchProgress:"SYNTHETIC_PROGRESS"}},
  {type:"TOOL_CALL_ARGS",delta:"SYNTHETIC_ARGUMENT"},
  {type:"RUN_ERROR",message:"SYNTHETIC_ERROR",rawEvent:{oneearth:{recovery:"SYNTHETIC_RECOVERY"}}},
  terminal]){
   for(const next of ["gone","changed","unavailable"]){
    const out=sink();let checks=0;
    await playback([started,withheld,terminal],out,async()=>{
      if(++checks===1)return owner;
      if(next==="unavailable")throw Error("SYNTHETIC_DEPENDENCY");
      return next==="changed"?{...owner,workspaceId:randomUUID()}:null;
    });
    assert.deepEqual(out.frames,[started,accessError]);assert.equal(checks,2);
   }
 }
});
test("the session is rechecked after drain and a closed response cannot receive a late frame",async t=>{
 account(t);
 for(const blocked of [false,true]){
  const out=sink(),base=out.stream.write;
  let valid=true;
  out.stream.write=chunk=>{
    base(chunk);
    queueMicrotask(()=>{valid=false;if(blocked)out.stream.destroy();else out.stream.emit("drain");});
    return false;
  };
  await playback([started,terminal],out,async()=>valid?owner:null);
  assert.deepEqual(out.frames,blocked?[started]:[started,accessError]);
 }
 const late=sink();
 await playback([started,terminal],late,async()=>{late.stream.destroy();return owner;});
 assert.deepEqual(late.frames,[]);
});
test("a current reader gets the original AG-UI sequence without reordering or duplicate endings",async t=>{
 account(t);const out=sink();
 const list=[started,{type:"TEXT_MESSAGE_START",messageId:id},terminal];
 let checks=0;
 await playback(list,out,async()=>{checks++;return owner;});
 assert.deepEqual(out.frames,list);assert.equal(checks,list.length);
});

type Scenario="valid"|"session"|"task"|"material"|"mutate";
async function read(scenario:Scenario,record:boolean){
 const handlers=new Map<string,(req:Request,res:Response)=>Promise<void>>();
 const router={param(){},get(path:string,fn:(req:Request,res:Response)=>Promise<void>){handlers.set(path,fn);},delete(){}};
 const item={id,body:JSON.stringify({query:"SYNTHETIC_QUESTION",turnId,conversationId:threadId}),
  fingerprint:"original",status:"complete",created:1,updated:2};
 let status=200,result:Payload|undefined,active=true,inspected=0;
 const store={get:async()=>item,terminal:async()=>({result:{message:"SYNTHETIC_ANSWER"}}),
   runtimeStatus:async()=>({runtimePhase:{phase:"complete",detail:"SYNTHETIC_DETAIL"},diagnostic:"SYNTHETIC_STATUS"}),
   researchProgress:async()=>{active=false;if(scenario==="mutate")item.updated++;return {phase:"SYNTHETIC_PROGRESS"};}};
 taskStatusRoutes(router as unknown as Router,"/api/tasks",store as unknown as TaskStore,{
  researchRecords:true,chatIdentity:true,
  authorizeTask:async()=>scenario!=="task"||active,
  currentReader:async()=>scenario!=="session"||active,
  observationView:async()=>{inspected++;return scenario==="material"&&(!record||inspected>1)?"restricted":"authorized";},
 });
 const req={params:{taskId:id}},res={set(){return this;},status(n:number){status=n;return this;},json(x:Payload){result=x;}};
 await handlers.get("/api/tasks/:taskId"+(record?"/record":""))!(req as unknown as Request,res as unknown as Response);
 return {result,status};
}
test("status and archive do not release data after the reader or original task permission changes",async()=>{
 for(const record of [true,false]){
  const ok=await read("valid",record);
  assert.equal(ok.status,200);
  assert.match(JSON.stringify(ok.result),record?/SYNTHETIC_ANSWER/:/SYNTHETIC_STATUS/);
  for(const mode of ["task","session"] as const){
   const refused=await read(mode,record);assert.equal(refused.status,404);
   assert.deepEqual(Object.keys(refused.result!),["error"]);
  }
 }
});
test("a material change during archive aggregation hides the answer without fabricating a new stored outcome",async()=>{
 const reply=await read("material",true);
 assert.equal(reply.result?.question,observationRestrictedQuestion);
 assert.deepEqual(reply.result?.result,restrictedObservationResponse());
 assert.doesNotMatch(JSON.stringify(reply.result),/SYNTHETIC/);
 const status=await read("material",false);
 assert.doesNotMatch(JSON.stringify(status.result),/SYNTHETIC/);
 assert.deepEqual(status.result?.runtimePhase,{phase:"complete"});
 assert.equal((await read("mutate",true)).status,404);
});
