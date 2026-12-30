import test from "node:test";
import assert from "node:assert/strict";
import {AsyncLocalStorage} from "node:async_hooks";
import {randomBytes,randomUUID} from "node:crypto";
import {EventEmitter} from "node:events";
import {Readable} from "node:stream";
import type https from "node:https";
import type {IncomingMessage} from "node:http";
import express from "express";
import {advanceSession} from "./advance-session.fixture";
import {request} from "./advance-request.fixture";
import {agUiWorkbench} from "./ag-ui-workbench";
import {researchAdvanceRoutes} from "./research-advance";
import {readExecutorAuthority,equalExecutorKey} from "./executor-run-authority";
import {workspaceDiscoveryOperations} from "./workspace-discovery-operations";
import {createRuntimeModelCatalog} from "./runtime-model-catalog";
import {createRuntimeActionRegistry,flashRuntimeActionAdapters} from "./runtime-action-registry";
import {runtimeActionLoop} from "./runtime-action-loop";
import {Pool} from "pg";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {currentArchiveReader} from "./account-ownership";
import {modelExecutionContext} from "./model-execution-context";
import {closeRuntimeModelCapacity} from "./runtime-model-capacity";
import {consumeDraft,snapshotDraft,type ComposerState} from "../src/workbench/composer";
import {emptyFilters} from "../src/domain/spatial";
import {activateAccount} from "../src/domain/account-runtime";
import {loadAdvanceHead} from "../src/domain/advance-client";
import {submitNativeChat,isDefiniteAdvanceRefusal} from "../src/domain/native-chat-client";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";

type Side=0|1;
const answer="地球的赤道将南北半球分开。";
const client=new AsyncLocalStorage<Side>();
const key=()=>randomBytes(32).toString("hex");

function fixedProvider(onSend:()=>void){
  return ((_options:unknown,receive:(response:IncomingMessage)=>void)=>{
    const stream=Object.assign(new EventEmitter(),{
      destroy(){},
      end(){
        onSend();
        const frame={type:"response.completed",sequence_number:1,response:{status:"completed",
          output:[{type:"message",content:[{type:"output_text",text:JSON.stringify({kind:"answer",message:answer})}]}],
          usage:{input_tokens:17,output_tokens:4,total_tokens:21}}};
        const reply=Object.assign(Readable.from([Buffer.from("data: "+JSON.stringify(frame)+"\n\n")]),
          {statusCode:200,headers:{"content-type":"text/event-stream"}});
        queueMicrotask(()=>receive(reply as unknown as IncomingMessage));
      },
    });
    return stream;
  }) as unknown as typeof https.request;
}

// Both distinct readers pass preflight before either can admit. The actual SQL
// transactions run sequentially on one local engine. This does not test lock waits.
test("empty and same-parent contenders settle one original answer and one provider usage receipt", {timeout:30000},async t=>{
  const {pool,db,chat,operations,asReader,newThread,principal}=await advanceSession(t);
  const app=express();
  app.use(express.json());
  const tasks={chat,operations,get:chat.get,terminal:chat.terminal,workspaceDiscoveryArchive:chat.workspaceDiscoveryArchive} as unknown as Parameters<typeof runtimeActionLoop>[0];
  const discovery=workspaceDiscoveryOperations(operations,undefined,undefined,chat);
  const dispatches:string[]=[],decisions:string[]=[];
  const catalog=createRuntimeModelCatalog([]);
  // Keep the real adapter, executor and capacity wiring. Only the pool's
  // I/O and the final supplier transport are replaced in this test process.
  const saved=new Map<string,string|undefined>();
  t.mock.method(Pool.prototype,"connect",pool.connect);
  t.mock.method(Pool.prototype,"query",pool.query);
  for(const [name,value] of Object.entries({ONEEARTH_RUNTIME_DATABASE_URL:"postgresql://memory.invalid/synthetic",
      DEEPSEEK_API_KEY:"SYNTHETIC_ONLY",ONEEARTH_EXECUTOR_LOOP_ENABLED:"true"})){
    saved.set(name,process.env[name]);process.env[name]=value;
  }
  t.after(async()=>{
    await closeRuntimeModelCapacity();
    for(const [name,value] of saved)if(value===undefined)delete process.env[name];else process.env[name]=value;
  });
  const supplier=fixedProvider(()=>{
    const run=modelExecutionContext.getStore()?.taskId;
    assert.ok(run);
    dispatches.push(run);
  });
  const adapters=flashRuntimeActionAdapters(supplier,catalog);
  for(const adapter of adapters){
    const decide=adapter.decide.bind(adapter);
    t.mock.method(adapter,"decide",(...args:Parameters<typeof decide>)=>{
      decisions.push(args[0].binding.originRunId);
      return decide(...args);
    });
  }
  const loop=await runtimeActionLoop(tasks,[],async()=>({}),undefined,supplier,createRuntimeActionRegistry(adapters,catalog));
  researchAdvanceRoutes(app,pool,async(id,thread,req)=>{
    if(!await currentArchiveReader())return false;
    const a=await readExecutorAuthority(pool,id);
    if(a&&(a.conversation_id!==thread||!equalExecutorKey(a.access_hash,req.get(workspaceDiscoveryAccessHeader))))return false;
    const archive=await chat.workspaceDiscoveryArchive(id);
    return !archive||discovery.authorizeArchive(archive,thread,req.get(workspaceDiscoveryAccessHeader));
  });
  let arrivals=0,open!:()=>void,ready:Promise<void>;
  const channel=await agUiWorkbench(app,tasks,async(id,body,_obs,_layer,access,sources,page)=>{
    const prepared=await loop.prepare(id,body as RuntimeTurnInput,access,{
      read:async conversationId=>({conversationId,revision:0,range:null,actionId:null}),
    },sources,page);
    if(++arrivals===2)open();
    await ready;
    return prepared;
  },undefined,undefined,undefined,false,undefined,discovery,()=>true,operations);
  t.after(()=>channel.close());
  const origin="https://local.invalid",threadId=await newThread();
  const sent=new Map<Side,{wire:string;headers:Record<string,string>;status:number;code?:string}>();
  const transport:typeof fetch=async(input,options={})=>{
    const which=client.getStore();assert.notEqual(which,undefined);
    const url=new URL(String(input),origin);
    assert.equal(url.origin,origin);
    const headers=Object.fromEntries(new Headers(options.headers));
    const method=options.method==="POST"?"POST":"GET",wire=options.body as string|undefined;
    const reply=await asReader(which!,()=>request(app,method,url.pathname+url.search,wire,headers));
    if(method==="POST"){
      assert.equal(sent.has(which!),false);
      sent.set(which!,{wire:wire!,headers,status:reply.status,...(reply.status!==200?{code:JSON.parse(reply.body).code}:{})});
    }
    return new Response(reply.body,{status:reply.status,headers:{"Content-Type":reply.headers["content-type"]}});
  };
  const restore=Object.entries({location:new URL(origin),window:globalThis,fetch:transport}).map(([name,value])=>{
    const old=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});
    return ()=>old?Object.defineProperty(globalThis,name,old):Reflect.deleteProperty(globalThis,name);
  });
  t.after(()=>{for(const reset of restore.reverse())reset();});
  activateAccount(principal,()=>{},()=>undefined);
  let parent:{runId:string;accessKey:string}|undefined;
  for(const position of [0,1]){
    arrivals=0;sent.clear();
    ready=new Promise(resolve=>{open=resolve;});
    const sides=[0,1] as const;
    const heads=await Promise.all(sides.map(side=>client.run(side,()=>loadAdvanceHead(threadId,
      new AbortController().signal,parent?.accessKey,parent?.runId))));
    assert.ok(heads[0].advanceProof.token!==heads[1].advanceProof.token);
    assert.ok(heads.every(h=>h.effectiveParent===(parent?.runId??null)&&h.advanceProof.version===String(position*2)));
    const runs=sides.map(()=>({runId:randomUUID(),turnId:randomUUID(),threadId,accessKey:key()}));
    const drafts:ComposerState[]=sides.map(side=>({text:side===0?"请说明赤道的意义。":"请说明南北半球的分界。",
      revision:randomUUID(),conversation:threadId,attachments:[]}));
    const originalDrafts=structuredClone(drafts);
    const receipts=sides.map(side=>snapshotDraft(drafts[side],runs[side].runId,true,[]));
    const accepted:number[]=[];
    const outcomes=await Promise.allSettled(sides.map(side=>client.run(side,()=>submitNativeChat(runs[side],
      drafts[side].text,{
        context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",
          camera:{center:[0,0],zoom:1,reason:"test"}},
        config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},identityVersion:2,advanceProof:heads[side].advanceProof,
        ...(parent?{previousTaskId:parent.runId,discoveryRunReference:parent}:{}),
      },new AbortController(),{onAccepted(){
        accepted.push(side);
        const draft=consumeDraft(drafts[side],receipts[side],runs[side].runId);
        drafts[side]=draft;
      },onStep(){},onSummary(){},onLifecycle(){},onResearchProgress(){},onDraft(){}},
      runs[side].accessKey))));
    assert.equal(arrivals,2);
    assert.equal(sent.size,2);
    assert.deepEqual([...sent.values()].map(r=>r.status).sort(),[200,409]);
    const winner:Side=sent.get(0)?.status===200?0:1,loser:Side=winner===1?0:1;
    assert.deepEqual(accepted,[winner]);
    assert.equal(drafts[winner].text,"");
    assert.deepEqual(drafts[loser],originalDrafts[loser]);
    assert.equal(sent.get(loser)!.code,"ADVANCE_STALE");
    const rejected=outcomes[loser],done=outcomes[winner];
    assert.ok(rejected.status==="rejected"&&isDefiniteAdvanceRefusal(rejected.reason));
    assert.ok(done.status==="fulfilled"&&done.value&&"response" in done.value&&done.value.response.message===answer);
    const win=runs[winner],lost=runs[loser];
    const accounting=async()=>(await db.query(`SELECT r.id,r.task_id,r.execution_task_id,r.action_session_id,r.action_phase,
      r.ordinal,b.requests,(r.input_bytes=b.input_bytes) AS bytes,r.http_delivery,
      r.provider_input_tokens::int AS input,r.provider_output_tokens::int AS output
      FROM runtime_model_request_receipts r JOIN runtime_model_budgets b ON b.task_id=r.task_id ORDER BY r.id`)).rows;
    const entries=await accounting();
    assert.equal(entries.length,position+1);
    const row=entries.find(r=>r.task_id===win.runId);
    assert.ok(row);
    assert.deepEqual(row,{id:row.id,task_id:win.runId,execution_task_id:win.runId,action_session_id:win.runId,action_phase:0,
      ordinal:1,requests:1,bytes:true,http_delivery:{state:"http-response",status:200,outcome:"completed"},input:17,output:4});
    assert.equal(decisions.length,position+1);assert.deepEqual(dispatches,decisions);
    assert.equal(decisions[position],win.runId);
    assert.equal((await chat.get(win.runId))?.status,"complete");
    assert.equal(await chat.get(lost.runId),undefined);
    const events=(await chat.agUiEvents(win.runId)).map(row=>row.event.type);
    for(const type of ["RUN_STARTED","RUN_FINISHED"])assert.equal(events.filter(x=>x===type).length,1);
    const empty=await db.query(`SELECT 1 FROM runtime_advance_acceptances WHERE run_id=$1
      UNION ALL SELECT 1 FROM account_resource_owners WHERE kind='task' AND id=$1
      UNION ALL SELECT 1 FROM runtime_action_sessions WHERE session_id=$1
      UNION ALL SELECT 1 FROM runtime_agui_runs WHERE id=$1
      UNION ALL SELECT 1 FROM runtime_model_budget_owners WHERE execution_task_id=$1
      UNION ALL SELECT 1 FROM runtime_model_budgets WHERE task_id=$1
      UNION ALL SELECT 1 FROM runtime_model_request_receipts WHERE execution_task_id=$1 OR task_id=$1
      UNION ALL SELECT 1 FROM runtime_tasks WHERE id=$1
      UNION ALL SELECT 1 FROM runtime_executor_run_authority WHERE run_id=$1
      UNION ALL SELECT 1 FROM runtime_action_admissions WHERE context->>'originRunId'=$1::uuid::text`,[lost.runId]);
    assert.equal(empty.rows.length,0);
    const count=async()=> (await db.query(`SELECT
      (SELECT count(*)::int FROM runtime_advance_acceptances WHERE thread_id=$1) AS admissions,
      (SELECT count(*)::int FROM runtime_action_calls WHERE state='complete' AND decision IS NOT NULL AND error IS NULL) AS decisions,
      (SELECT count(*)::int FROM runtime_model_budgets WHERE requests=1) AS budgets,
      (SELECT count(*)::int FROM runtime_model_request_receipts) AS receipts,
      (SELECT count(*)::int FROM runtime_model_slots WHERE owner IS NOT NULL) AS busy`,[threadId])).rows[0];
    const counters=await count();
    assert.deepEqual(counters,{admissions:position+1,decisions:position+1,budgets:position+1,receipts:position+1,busy:0});
    const original=sent.get(winner)!;
    const replay=async(wire:string)=>asReader(winner,()=>request(app,"POST","/api/ag-ui",wire,original.headers));
    const same=await replay(original.wire);
    assert.equal(same.status,409);assert.equal(JSON.parse(same.body).code,"RUN_ALREADY_ACCEPTED");
    const changed=JSON.parse(original.wire);
    changed.messages.at(-1).content="different input";
    const conflict=await replay(JSON.stringify(changed));
    assert.equal(conflict.status,409);assert.equal(JSON.parse(conflict.body).code,"RUN_ID_CONFLICT");
    assert.deepEqual(await accounting(),entries);
    assert.deepEqual(await count(),counters);
    assert.equal(decisions.length,position+1);
    assert.equal((await chat.agUiEvents(win.runId)).length,events.length);
    assert.equal(dispatches.length,position+1);
    parent={runId:win.runId,accessKey:win.accessKey};
    const next=await client.run(winner,()=>loadAdvanceHead(threadId,new AbortController().signal,win.accessKey,win.runId));
    assert.equal(next.effectiveParent,win.runId);
    assert.equal(next.advanceProof.version,String(2*(position+1)));
    t.diagnostic(JSON.stringify({scenario:position?"same-parent":"initial",preflights:arrivals,accepted:accepted.length,
      loser:sent.get(loser)!.code,loserRows:empty.rows.length,usage:[row.input,row.output],
      countsAfterReplay:counters,dispatchesToDate:dispatches.length,headVersion:next.advanceProof.version}));
  }
});
