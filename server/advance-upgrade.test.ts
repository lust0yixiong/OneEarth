import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import express from "express";
import {advanceSession} from "./advance-session.fixture";
import {postgresChatMessages} from "./postgres-chat-messages";
import {request} from "./advance-request.fixture";
import {agUiWorkbench} from "./ag-ui-workbench";
import {researchAdvanceRoutes} from "./research-advance";
import {currentArchiveReader} from "./account-ownership";
import {emptyFilters} from "../src/domain/spatial";
import {activateAccount} from "../src/domain/account-runtime";
import {loadAdvanceHead} from "../src/domain/advance-client";
import {submitNativeChat,isRejectedChatPost} from "../src/domain/native-chat-client";
import {ChatResponseError} from "../src/domain/chat-response";

// One engine, independent login sessions. No sockets, real worker or provider.
test("legacy replay survives proof enforcement while only a refreshed reader can advance",{timeout:20000},async t=>{
  const {pool,db,chat:compat,operations,asReader,newThread,principal}=await advanceSession(t);
  const threadId=await newThread(),origin="https://fixture.invalid";
  let app=express();
  const prepared:string[]=[],executed:string[]=[],accepted:string[]=[];
  async function start(chat:typeof compat){
    app=express();
    const tasks={chat,operations,get:chat.get,terminal:chat.terminal} as unknown as Parameters<typeof agUiWorkbench>[1];
    app.use(express.json());
    researchAdvanceRoutes(app,pool,()=>currentArchiveReader());
    return agUiWorkbench(app,tasks,async id=>{
      prepared.push(id);
      return {kind:"foreground",async run(){
        executed.push(id);
        return {kind:"reply",payload:{result:{message:"固定答复。"}}};
      }};
    });
  }
  const originalChannel=await start(compat);
  let side:0|1=0;
  const responses:Array<{status:number;code?:string}>=[];
  const transport:typeof fetch=async(input,init={})=>{
    const url=new URL(String(input),origin);
    assert.equal(url.origin,origin);
    const method=init.method==="POST"?"POST":"GET";
    const reply=await asReader(side,()=>request(app,method,url.pathname+url.search,init.body,Object.fromEntries(new Headers(init.headers))));
    if(method==="POST")responses.push({status:reply.status,...(reply.status===409?{code:JSON.parse(reply.body).code}:{})});
    return new Response(reply.body,{status:reply.status,headers:reply.headers});
  };
  for(const [k,value] of Object.entries({location:new URL(origin),window:globalThis,fetch:transport})){
    const original=Object.getOwnPropertyDescriptor(globalThis,k);
    Object.defineProperty(globalThis,k,{configurable:true,writable:true,value});
    t.after(()=>{if(original)Object.defineProperty(globalThis,k,original);else Reflect.deleteProperty(globalThis,k);});
  }
  activateAccount(principal,()=>{},()=>undefined);
  const run=()=>({threadId,runId:randomUUID(),turnId:randomUUID(),key:randomBytes(32).toString("hex")});
  const submit=(r:ReturnType<typeof run>,fields:object={},text="合成问题")=>submitNativeChat(r,text,{
    context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",
      camera:{center:[0,0],zoom:1,reason:"test"}},
    config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},...fields,
  },new AbortController(),{onAccepted(){accepted.push(r.runId);},onStep(){},onSummary(){},onLifecycle(){},
    onResearchProgress(){},onDraft(){}},r.key);
  const first=run(),second=run(),denied=run(),next=run();
  await submit(first);
  assert.equal((await compat.get(first.runId))?.status,"complete");
  // Keep the compatibility control and the upgrade in the same session history.
  side=1;
  await submit(second,{previousTaskId:first.runId});
  assert.equal((await compat.get(second.runId))?.status,"complete");
  assert.deepEqual(responses,[{status:200},{status:200}]);
  const old=await compat.terminal(first.runId);
  await originalChannel.close();
  compat.release();
  const chat=postgresChatMessages(pool,operations.transaction,async()=>{throw Error("unexpected queue");},"enforce");
  const channel=await start(chat);
  t.after(async()=>{await channel.close();chat.release();});
  const parent={previousTaskId:second.runId};
  side=0;
  await assert.rejects(submit(denied,parent),error=>error instanceof ChatResponseError&&
    isRejectedChatPost(error)&&error.code==="ADVANCE_REFRESH_REQUIRED"&&error.message.includes("刷新"));
  assert.deepEqual(prepared,[first.runId,second.runId]);
  assert.equal(await chat.get(denied.runId),undefined);
  const read=()=>loadAdvanceHead(threadId,new AbortController().signal,second.key,second.runId);
  const seen=await read();
  assert.equal(seen.effectiveParent,second.runId);
  assert.equal(seen.advanceProof.version,"4");
  await submit(next,{...parent,identityVersion:2,advanceProof:seen.advanceProof});
  assert.equal((await chat.get(next.runId))?.status,"complete");
  side=0;
  assert.equal(await submit(first),undefined);
  await assert.rejects(submit(first,{},"另一问题"),e=>e instanceof ChatResponseError&&e.code==="RUN_ID_CONFLICT");
  assert.deepEqual(responses,[{status:200},{status:200},{status:409,code:"ADVANCE_REFRESH_REQUIRED"},{status:200},
    {status:409,code:"RUN_ALREADY_ACCEPTED"},{status:409,code:"RUN_ID_CONFLICT"}]);
  for(const list of [prepared,executed,accepted])assert.deepEqual(list,[first.runId,second.runId,next.runId]);
  assert.deepEqual(await chat.terminal(first.runId),old);
  const history=await db.query("SELECT run_id,fingerprint_version FROM runtime_advance_acceptances WHERE thread_id=$1 ORDER BY fingerprint_version,run_id",[threadId]);
  assert.deepEqual(history.rows,[...[first.runId,second.runId].sort().map(run_id=>({run_id,fingerprint_version:1})),{run_id:next.runId,fingerprint_version:2}]);
});
