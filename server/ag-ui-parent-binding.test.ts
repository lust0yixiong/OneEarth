import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import type {PoolClient} from "pg";
import {readAgUiInput} from "./ag-ui-input";
import {bindAgUiResume,type AgUiResumeStore} from "./ag-ui-interrupt";
import {readResumeParent} from "./postgres-ag-ui-interrupt";
import {scopedQuestionContext} from "../src/domain/question-scope";
import {createClarificationPrompt} from "../src/domain/clarification";
import {createRuntimeActionRegistry} from "./runtime-action-registry";
import type {RuntimeActionAdapter} from "./runtime-action-adapter-contract";
import type {ExecutorBinding} from "./runtime-action-domain";

function parent(){
 const threadId=randomUUID(),id=randomUUID(),turnId=randomUUID();
 const original={conversationId:threadId,turnId,query:"unit",config:{executor:"codex",model:"original"},
  context:scopedQuestionContext([],null),deepseekTools:{fetch:false,search:false},
  serverWorkspaceResearch:{revision:1,actionId:randomUUID()}};
 const record={id,status:"complete",body:JSON.stringify(original)};
 const check={originalQuestion:"unit",proposedQuestion:"second"};
 const card={id,status:"pending",kind:"question-check",questionCheck:check};
 const store={get:async()=>record,terminal:async()=>({result:{runtimeQuestionCheck:true,questionCheck:check}}),
  chat:{agUiPending:async()=>card,agUiInterrupt:async()=>card}} as unknown as AgUiResumeStore;
 const input=(payload:object,content="unit",more={})=>readAgUiInput({protocolVersion:"1.0",runId:randomUUID(),threadId,
  messages:[{id:randomUUID(),role:"user",content}],context:[],tools:[],state:{},
  forwardedProps:{oneearth:{version:1,submission:{previousTaskId:id,...more}}},resume:[{interruptId:id,status:"resolved",payload}]});
 return {original,record,card,store,input};
}
test("non-operation question choices bind original input without a browser context, including changed defaults",async()=>{
 for(const choice of ["original","proposed","edited"]){
  const {original,store,input}=parent();
  const decision={choice,...(choice==="edited"?{dataQuestion:"edited question"}:{})};
  const request=input(decision);
  const bound=await bindAgUiResume(store,request.body,request.resume);
  assert.deepEqual(bound.config,original.config);assert.deepEqual(bound.context,original.context);
  assert.deepEqual(bound.deepseekTools,original.deepseekTools);assert.deepEqual(bound.serverWorkspaceResearch,original.serverWorkspaceResearch);
  assert.equal(bound.query,original.query);
  assert.equal(bound.questionDecision?.dataQuestion,choice==="original"?"unit":choice==="proposed"?"second":"edited question");
  const other=input(decision,"second");
  await assert.rejects(bindAgUiResume(store,other.body,other.resume),{status:409});
  const mirror=input(decision,"unit",{config:{executor:"claude",model:"other"},context:{selection:"new"}});
  assert.deepEqual((await bindAgUiResume(store,mirror.body,mirror.resume)).config,original.config);
 }
});
test("a same-text answer cannot switch thread, replace incomplete originals, or claim twice",async()=>{
 const {original,record,store,input,card}=parent();
 const wire=input({choice:"original"});
 const bind=()=>bindAgUiResume(store,wire.body,wire.resume);
 for(const change of [{config:undefined},{context:undefined},{turnId:undefined},{conversationId:randomUUID()}]){
  record.body=JSON.stringify({...original,...change});
  await assert.rejects(bind(),{status:409});
 }
 record.body=JSON.stringify(original);
 Object.assign(card,{resumedBy:randomUUID(),status:"resolved"});
 await assert.rejects(bind(),{status:409});
});
test("restored plain clarification inherits its saved model and inputs",async()=>{
 const {original,store,card,input}=parent();
 Object.assign(card,{kind:"clarification",prompt:createClarificationPrompt("chat","unit")});
 const wire=input({text:"user answer"},"user answer");
 const bound=await bindAgUiResume(store,wire.body,wire.resume);
 assert.deepEqual(bound.config,original.config);assert.deepEqual(bound.context,original.context);
 assert.equal(bound.clarificationAnswer?.parentTaskId,card.id);
});
test("an unavailable pinned executor is not replaced by another available adapter",()=>{
 const config={executor:"codex",model:"old"} as const;
 let available=true;
 const adapter={capabilities:{identity:{id:"original",revision:"v1"},executor:"codex"},
  available:()=>({available}),accepts:()=>true} as unknown as RuntimeActionAdapter;
 const registry=createRuntimeActionRegistry([adapter]);
 const binding={config,adapter:{kind:"codex",id:"original",revision:"v1"}} as ExecutorBinding;
 registry.requireResume(binding);available=false;
 assert.throws(()=>registry.requireResume(binding),{status:409});
 assert.throws(()=>registry.requireResume({...binding,adapter:{...binding.adapter,revision:"v2"}}),{status:409});
});
test("a persisted interrupt and its matching claim are both required for reverse parent lookup",async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const sql={query:(q:string,values:unknown[])=>db.query(q,values).then(r=>({...r,rowCount:r.affectedRows||r.rows.length}))} as unknown as PoolClient;
 await db.exec(`CREATE TABLE runtime_agui_runs(id uuid PRIMARY KEY,thread_id uuid,turn_id uuid);
 CREATE TABLE runtime_agui_interrupts(id uuid PRIMARY KEY,thread_id uuid,consumed_by uuid,resolution text);
 CREATE TABLE runtime_clarification_answers(parent_task_id uuid PRIMARY KEY,answer_id uuid);`);
 const thread=randomUUID(),id=randomUUID(),child=randomUUID(),other=randomUUID();
 for(const run of [id,child,other])await db.query("INSERT INTO runtime_agui_runs VALUES($1,$2,$3)",[run,thread,randomUUID()]);
 await db.query("INSERT INTO runtime_agui_interrupts VALUES($1,$2,$3,'resolved')",[id,thread,child]);
 assert.equal(await readResumeParent(sql,child),undefined);
 await db.query("INSERT INTO runtime_clarification_answers VALUES($1,$2)",[id,child]);
 assert.equal(await readResumeParent(sql,child),id);
 assert.equal(await readResumeParent(sql,other),undefined);
 await db.query("UPDATE runtime_agui_runs SET thread_id=$1 WHERE id=$2",[randomUUID(),child]);
 assert.equal(await readResumeParent(sql,child),undefined);
});
