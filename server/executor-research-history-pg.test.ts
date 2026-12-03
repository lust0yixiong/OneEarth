import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import {Pool} from "pg";
import {scopedQuestionContext} from "../src/domain/question-scope";
import {AgUiInputError} from "./ag-ui-input";
import {bindAgUiResume,type AgUiResume} from "./ag-ui-interrupt";
import {modelExecutionContext} from "./model-execution-context";
import {modelSafeText} from "./model-context-safety";
import {postgresTaskStore} from "./postgres-task-store";
import {readResearchSummary,type ResearchSummary} from "./research-summary";
import type {RuntimeActionAdapter} from "./runtime-action-adapter-contract";
import {runtimeActionLoop} from "./runtime-action-loop";
import {readRuntimeActionDecision} from "./runtime-action-executor";
import {buildRuntimeActionPublicInput,type RuntimeActionPublicInput} from "./runtime-action-public-input";
import {createRuntimeActionRegistry} from "./runtime-action-registry";
import {bindRuntimeActionResume} from "./runtime-action-session";
import {runtimeTaskLease} from "./runtime-task-lease";
import {TaskParked} from "./task-store";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {workspaceResearchStateStore} from "./workspace-research-state";

const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
const initial="研究河床沉积物通量，限定实地采样。Use grab samples, not modelled flux.\n单位 kg/m².";
const correction="Correction: keep the same target and restrict it to seasonal surveys.";
const followup="这个条件下缺哪些记录？";
const separate="Separate question: what are some ways to date historic postcards?";
const protectedText="OLDER OBSERVATION CONTENT";
const unrelated="UNSELECTED BRANCH";
const clientText="UNTRUSTED BROWSER HISTORY";
const clarifyingGoal="Compare street-tree growth observations by measured trunk diameter.";
const initialSummary:ResearchSummary={goal:"Compare river sediment flux.",constraints:["Use grab samples."],findings:[],openQuestions:["Which samples are available?"]};
const correctedSummary:ResearchSummary={...initialSummary,constraints:["Use seasonal grab samples."]};
const siblingSummary:ResearchSummary={...initialSummary,goal:"A result on the unselected branch."};
const resumedSummary:ResearchSummary={goal:clarifyingGoal,constraints:["Use dated field notes."],findings:[],openQuestions:[]};
const groundedQuestion="请复核目录记载的观测间隔。";
const unsupportedTimeClaim="目录明写仪器每 11 小时记录一次〔1〕。";
const groundedSummary:ResearchSummary={...initialSummary,findings:[unsupportedTimeClaim]};

test("research summary validation bounds model notes and excludes opaque authority and unsafe text",()=>{
 assert.deepEqual(readResearchSummary(initialSummary),initialSummary);
 assert.equal(readResearchSummary({...initialSummary,authority:{accessKey:"fixture"}}),undefined);
 assert.equal(readResearchSummary({...initialSummary,goal:"地".repeat(167)}),undefined);
 assert.equal(readResearchSummary({...initialSummary,goal:"  "}),undefined);
 assert.equal(readResearchSummary({...initialSummary,constraints:Array(7).fill("a limit")}),undefined);
 assert.equal(readResearchSummary({...initialSummary,constraints:[42]}),undefined);
 assert.equal(readResearchSummary({...initialSummary,findings:["https://example.org/document?token=private"]}),undefined);
 assert.equal(readResearchSummary({...initialSummary,constraints:Array(6).fill("x".repeat(500)),findings:Array(2).fill("y".repeat(500))}),undefined);
});

for(const revision of ["flash-structured.v6","flash-structured.v8"] as const)
test(revision+" projects the verified conversation branch into bounded research history",
 {skip:!fixture,timeout:30000},async t=>{
 assert.ok(fixture);
 const url=new URL(fixture);
 assert.equal(url.hostname,"127.0.0.1");
 assert.match(url.pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 const tasks=await postgresTaskStore("runtime");
 const research=await workspaceResearchStateStore(new Pool({connectionString:fixture}));
 t.after(async()=>{
  await Promise.all([tasks.close(),research.close()]);
  if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;
  else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;
 });
 const inputs:RuntimeActionPublicInput[]=[];
 const adapter:RuntimeActionAdapter={
  capabilities:{identity:{id:"research-history-fixture",revision},executor:"codex",transport:"flash-structured",
   actions:[],inputs:["query","authorized-history"],tools:"structured-decision",continuation:"full-current-receipts",
   recovery:"application-checkpoint-only",stop:"abort-http",usage:"provider-response",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},
  accepts:()=>true,available:()=>({available:true}),
  async decide(input){
   const current=buildRuntimeActionPublicInput(input);
   inputs.push(current);
   if(current.query===clarifyingGoal&&input.phase===0)return {decision:readRuntimeActionDecision(JSON.stringify({
    kind:"clarify",message:"Which measured records should I use?",options:["Dated field notes","Open inventories"],
   }))};
   const researchSummary=current.query===initial?initialSummary:current.query===correction?correctedSummary:
    current.query===unrelated?siblingSummary:current.query===groundedQuestion?groundedSummary:
    input.phase===1&&current.query===clarifyingGoal?resumedSummary:undefined;
   const message=current.query===separate?"New current topic acknowledged.":current.query===groundedQuestion?
    unsupportedTimeClaim+"\n\n建议每 5 小时运行复核。":"Saved reply " + inputs.length;
   return {decision:{kind:"answer",message,...(researchSummary?{researchSummary}:{})}};
  },
 };
 const registry=createRuntimeActionRegistry([adapter]);
 const loop=await runtimeActionLoop(tasks,[],async()=>({}),undefined,undefined,registry);
 await tasks.chat.acquire();
 type Ref={id:string;key:string};
 const thread=randomUUID(),otherThread=randomUUID();
 function request(query:string,conversationId:string,parent?:Ref,reference:Ref|null|undefined=parent){
  const id=randomUUID(),key=randomBytes(32).toString("hex");
  const body:RuntimeTurnInput={query,conversationId,turnId:randomUUID(),previousTaskId:parent?.id,
   config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},context:scopedQuestionContext([],null),history:[]};
  return {id,key,body,prepare:()=>loop.prepare(id,body,key,research,
   reference?{discoveryRunReference:{runId:reference.id,accessKey:reference.key}}:{})};
 }
 async function ask(query:string,parent?:Ref,conversationId:string=thread,source=parent,clientHistory=false){
  const run=request(query,conversationId,parent,source);
  if(clientHistory)run.body.history=[{role:"user",text:clientText}];
  const prepared=await run.prepare();
  assert.ok("kind" in prepared&&prepared.kind==="foreground","error" in prepared?prepared.error:undefined);
  const {id,key,body}=run;
  await tasks.chat.admit(id,body,20,{threadId:body.conversationId,turnId:body.turnId,fingerprint:id,previousTaskId:body.previousTaskId},
   undefined,undefined,prepared.executorAuthority);
  const outcome=await modelExecutionContext.run({role:"foreground",taskId:id,tasks},()=>prepared.run(id,new AbortController().signal,()=>{}));
  assert.equal(outcome.kind,"reply");
  assert.ok(!outcome.payload.error);
  await tasks.chat.finish(id,"complete",outcome.payload);
  assert.equal(Object.hasOwn(outcome.payload,"researchSummary"),false);
  assert.equal(Object.hasOwn(outcome.payload.result as object,"researchSummary"),false);
  const input=inputs.at(-1)!;
  assert.equal(input.query,modelSafeText(query));
  assert.equal(input.phase,0);
  assert.deepEqual(input.authorized?.materials,[]);
  assert.deepEqual(input.receipts,[]);
  assert.deepEqual(input.targets.ranges,{});
  return {id,key,input,history:input.authorized?.history,message:(outcome.payload.result as {message:string}).message};
 }
 const root=await ask(initial);
 const next=await ask(correction,root);
 const sibling=await ask(unrelated,root);
 const third=await ask(followup,next);
 const fourth=await ask("Now compare available records using those criteria.",third,thread,third,true);
 assert.deepEqual(next.input.authorized?.researchMemory,{
  sourceRunId:root.id,sourceTurnId:root.input.session.originTurnId,summary:initialSummary,
 });
 assert.deepEqual(third.input.authorized?.researchMemory,{
  sourceRunId:next.id,sourceTurnId:next.input.session.originTurnId,summary:correctedSummary,
 });
 assert.deepEqual(fourth.input.authorized?.researchMemory,third.input.authorized?.researchMemory);
 assert.ok(!JSON.stringify(fourth.input).includes(siblingSummary.goal));
 const decision=await tasks.operations.transaction(async db=>(await db.query<{summary:unknown}>(
  "SELECT decision->'researchSummary' AS summary FROM runtime_action_calls WHERE session_id=$1 AND phase=0",[next.id])).rows[0]);
 assert.deepEqual(decision.summary,correctedSummary);
 assert.deepEqual(fourth.history,[
  {role:"user",text:initial},{role:"user",text:correction},{role:"user",text:followup},{role:"assistant",text:third.message},
 ]);
 const serialized=JSON.stringify(fourth.input);
 for(const excluded of [clientText,unrelated,root.message,next.message,root.key,next.key,sibling.key])assert.ok(!serialized.includes(excluded));
 const newTopic=await ask(separate,fourth);
 assert.equal(newTopic.message,"New current topic acknowledged.");
 assert.deepEqual(newTopic.history?.filter(entry=>entry.role==="user").map(entry=>entry.text),[initial,correction,followup,fourth.input.query]);
 const onlySource=await ask("Describe this nominated report.",undefined,thread,third);
 assert.deepEqual(onlySource.history,[{role:"user",text:followup},{role:"assistant",text:third.message}]);
 assert.equal(onlySource.input.authorized?.researchMemory,undefined);
 const independent=await ask("Independent topic");
 assert.equal(independent.history,undefined);
 assert.equal(independent.input.authorized?.researchMemory,undefined);

 const other=await ask("OTHER CONVERSATION",undefined,otherThread);
 const count=inputs.length;
 const denied=(error:unknown)=>error instanceof AgUiInputError&&error.code==="EXECUTOR_SOURCE_NOT_AUTHORIZED";
 await assert.rejects(request("Wrong thread",otherThread,third).prepare(),denied);
 await assert.rejects(request("Wrong capability",thread,{id:third.id,key:other.key}).prepare(),denied);
 await assert.rejects(request("Missing original capability",thread,third,null).prepare(),denied);
 assert.equal(inputs.length,count);

 // A mismatching archived edge cannot change a genuine original predecessor.
 await tasks.operations.transaction(db=>db.query("UPDATE runtime_executor_run_authority SET parent_run_id=$2 WHERE run_id=$1",[third.id,sibling.id]));
 const disconnected=await ask("Check the disconnected ancestor.",third);
 assert.deepEqual(disconnected.history,onlySource.history);
 assert.equal(disconnected.input.authorized?.researchMemory,undefined);
 await tasks.operations.transaction(db=>db.query("UPDATE runtime_executor_run_authority SET parent_run_id=$2 WHERE run_id=$1",[third.id,next.id]));

 // The real delivery guard removes an unsupported time claim and renders a
 // source appendix. Its model note cannot enter the next round as delivered.
 const grounded=await ask(groundedQuestion,root);
 assert.match(grounded.message,/逐条目录时间依据/u);
 assert.match(grounded.message,/建议每 5 小时运行复核/u);
 assert.ok(!grounded.message.includes(unsupportedTimeClaim));
 const correctedDelivery=await ask("Follow up after the grounding correction.",grounded);
 assert.equal(correctedDelivery.history?.at(-1)?.text,grounded.message);
 assert.deepEqual(correctedDelivery.input.authorized?.researchMemory,next.input.authorized?.researchMemory);
 assert.ok(!JSON.stringify(correctedDelivery.input).includes(unsupportedTimeClaim));

 // Existing persisted observation markers also block traversal when the protected turn is older.
 await tasks.operations.transaction(db=>db.query(
  "UPDATE runtime_chat_messages SET terminal=terminal || jsonb_build_object('result',jsonb_build_object('message',$2::text,'observationCheckResult',true)) WHERE id=$1",
  [root.id,protectedText]));
 const nearProtected=await ask("Retain safe recent context only.",third);
 assert.deepEqual(nearProtected.history,[
  {role:"user",text:correction},{role:"user",text:followup},{role:"assistant",text:third.message},
 ]);
 assert.ok(!JSON.stringify(nearProtected.input).includes(protectedText));
 assert.deepEqual(nearProtected.input.authorized?.researchMemory,third.input.authorized?.researchMemory);
 await assert.rejects(request("Do not carry the protected direct predecessor.",thread,root).prepare(),
  (error:unknown)=>error instanceof AgUiInputError&&error.code==="EXECUTOR_OBSERVATION_HISTORY_UNSUPPORTED");

 // An actual AG-UI clarification child has its own delivery ID and an original executor binding.
 const clarifyThread=randomUUID(),clarify=await ask(clarifyingGoal,undefined,clarifyThread);
 const answer="Use only measurements with dated field notes.";
 const child=request(answer,clarifyThread,clarify);
 const resume:AgUiResume={interruptId:clarify.id,status:"resolved",payload:{text:answer}};
 const checked=await bindAgUiResume(tasks,child.body,resume);
 const bound=await tasks.operations.transaction(db=>bindRuntimeActionResume(db,checked,resume,clarify.key));
 assert.ok(bound?.serverRuntimeAction);
 const continued=await loop.prepare(child.id,bound,child.key,research);
 assert.ok("kind" in continued&&continued.kind==="foreground");
 await tasks.chat.admit(child.id,bound,20,{threadId:clarifyThread,turnId:bound.turnId,fingerprint:child.id,previousTaskId:clarify.id,resume},
  undefined,undefined,continued.executorAuthority);
 assert.equal((await continued.run(child.id,new AbortController().signal,()=>{})).kind,"handed-off");
 const claimed=await tasks.claim();
 assert.equal(claimed?.id,child.id);assert.ok(claimed?.lease);
 const delivered=await runtimeTaskLease.run(claimed.lease,()=>modelExecutionContext.run({role:"background",taskId:child.id,tasks},
  ()=>loop.run(child.id,bound,1,new AbortController().signal)));
 assert.ok(!(delivered instanceof TaskParked)&&!delivered.error);
 await runtimeTaskLease.run(claimed.lease,()=>tasks.finish(child.id,"complete",delivered));
 const afterReply=await ask("Can you list which parameters are still missing?",child,clarifyThread);
 assert.deepEqual(afterReply.history?.filter(entry=>entry.role==="user").map(entry=>entry.text),[clarifyingGoal,answer]);
 assert.deepEqual(afterReply.input.authorized?.researchMemory,{
  sourceRunId:child.id,sourceTurnId:bound.turnId,summary:resumedSummary,
 });
 assert.equal((await ask("Follow the original card branch.",clarify,clarifyThread)).input.authorized?.researchMemory,undefined);

 const longThread=randomUUID(),longRoot=await ask(initial,undefined,longThread);
 let longTail=longRoot,atTen=longRoot;
 const initialInput=inputs.length;
 for(let round=1;round<=25;round++){
  longTail=await ask("Short confirmation "+round+".",longTail,longThread);
  if(round===10)atTen=longTail;
  if(round===10||round===25){
   assert.deepEqual(longTail.input.authorized?.researchMemory,{
    sourceRunId:longRoot.id,sourceTurnId:longRoot.input.session.originTurnId,summary:initialSummary,
   });
   assert.equal(longTail.history?.filter(entry=>entry.role==="user").length,7);
   assert.ok(!longTail.history?.some(entry=>entry.text===initial),"older essay stays outside the ordinary history window");
  }
 }
 assert.equal(inputs.length-initialInput,25,"memory reuse adds no adapter call");
 const revised=await ask(correction,atTen,longThread);
 let revisedTail=revised;
 for(let round=12;round<=25;round++)revisedTail=await ask("Short revised confirmation "+round+".",revisedTail,longThread);
 assert.deepEqual(revisedTail.input.authorized?.researchMemory,{
  sourceRunId:revised.id,sourceTurnId:revised.input.session.originTurnId,summary:correctedSummary,
 });
 await tasks.operations.transaction(db=>db.query(
  "UPDATE runtime_chat_messages SET terminal=terminal || jsonb_build_object('result',jsonb_build_object('message',$2::text,'observationCheckResult',true)) WHERE id=$1",
  [atTen.id,protectedText]));
 const afterProtected=await ask("Only the recent safe branch survives.",longTail,longThread);
 assert.equal(afterProtected.input.authorized?.researchMemory,undefined);
 assert.ok(!JSON.stringify(afterProtected.input).includes(protectedText));

 const capThread=randomUUID();
 const safe="Public terms with a fixture token=proofonlysecret and post-redaction continuation.";
 let tail=await ask(safe,undefined,capThread);
 tail=await ask("Nouveau critère.",tail,capThread);
 const safeHistory=await ask("Continue.",tail,capThread);
 assert.equal(safeHistory.history?.[0]?.text,modelSafeText(safe));
 const entries=Array.from({length:5},(_,index)=>`Original constraint ${index+1} `+"x".repeat(3200));
 tail=await ask(entries[0],undefined,randomUUID());
 const cappedThread=tail.input.session.conversationId;
 for(const query of entries.slice(1))tail=await ask(query,tail,cappedThread);
 const capped=await ask("What remained applicable?",tail,cappedThread);
 assert.deepEqual(capped.history?.filter(entry=>entry.role==="user").map(entry=>entry.text),entries.slice(1));
});
