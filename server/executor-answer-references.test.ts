import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import type {PoolClient} from "pg";
import type {AnswerNotes,AnswerReference,DiscoveryResponse,WebHit} from "../src/domain/types";
import {AgUiInputError} from "./ag-ui-input";
import {bindAnswerReferences,type AnswerReferenceBinding} from "./executor-answer-references";
import {executorAccessHash} from "./executor-run-authority";
import {postgresTaskStore} from "./postgres-task-store";
import {scopedQuestionContext} from "../src/domain/question-scope";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";

const runId=randomUUID(),turnId=randomUUID(),conversationId=randomUUID();
const web={kind:"web",title:"原出处",url:"https://example.org/archived"} as const;
const notes:AnswerNotes={sources:[],references:[web],limitation:"",followUp:"",reviewed:1,elapsedMs:0,executor:"fixture"};

function archive(result:DiscoveryResponse){
 const db={async query(sql:string){
  if(sql.includes("FROM runtime_chat_messages"))return {rows:[{
   body:JSON.stringify({conversationId,turnId}),status:"complete",terminal:{result},
  }]};
  if(/runtime_tasks|runtime_agui_runs|runtime_executor_run_authority|runtime_operation_runs/.test(sql))return {rows:[]};
  assert.fail("Unexpected source query");
 }};
 return db as unknown as PoolClient;
}

test("saved excerpts use the selected original reading's own timing and stage",async()=>{
 const [binding]=await bindAnswerReferences(archive({message:"原答复",answerNotes:{...notes,webSources:[
  {...web,snippet:"",pageExcerpt:"这段原节选没有记录时间与阶段。"},
 ]},conversationEvidence:[
  {...web,stage:"pdf-excerpt",readAt:"2020-01-01T00:00:00Z",excerpt:"同一个链接的另一次原文读取。",excerptTruncated:true},
 ]}),conversationId,[{kind:"reference",messageId:runId,number:1,reference:web}]);
 assert.deepEqual(binding.fact.savedSource,{title:web.title,url:web.url,snippet:"",
  pageExcerpt:"这段原节选没有记录时间与阶段。",previousRead:true});
});

test("a saved search snippet is still link-only",async()=>{
 const [binding]=await bindAnswerReferences(archive({message:"原答复",answerNotes:{...notes,webSources:[
  {...web,snippet:"检索摘要",pageExcerpt:"检索摘要",stage:"search-snippet"},
 ]}}),conversationId,[{kind:"reference",messageId:runId,number:1,reference:web}]);
 assert.equal(binding.fact.savedSource,undefined);
});

test("a numbered archive reference cannot bypass observation authorization",async()=>{
 const asset={kind:"asset",id:"stored",title:"原观测",source:"观测登记"} as const;
 const protectedReferences:AnswerReference[]=[
  {...asset,id:"observation:protected"},
  {...asset,evidenceLevel:"observation-file"},
 ];
 // Old archives may include the artifact evidence but omit the evidence level.
 const oldReference={...asset,observationEvidence:{artifactId:"fixture"}} as unknown as AnswerReference;
 for(const reference of [...protectedReferences,oldReference]){
  const db=archive({message:"原答复",answerNotes:{...notes,references:[reference]}});
  await assert.rejects(bindAnswerReferences(db,conversationId,[{kind:"reference",messageId:runId,number:1,reference}]),
   (error:unknown)=>error instanceof AgUiInputError&&error.code==="EXECUTOR_ATTACHMENT_AUTHORITY_UNSUPPORTED");
 }
});


test("saved excerpt matching uses the browser's canonical URL without changing the original address",async()=>{
 const quoted={...web,url:"https://example.org"};
 const db=archive({message:"原答复",answerNotes:{...notes,references:[quoted],webSources:[
  {...quoted,url:"https://example.org/",snippet:"",pageExcerpt:"原节选。",stage:"page-excerpt"},
 ]}});
 const [binding]=await bindAnswerReferences(db,conversationId,[{kind:"reference",messageId:runId,number:1,reference:quoted}]);
 assert.deepEqual(binding.fact.reference,quoted);
 assert.equal(binding.fact.savedSource?.url,quoted.url);
 assert.equal(binding.fact.savedSource?.pageExcerpt,"原节选。");
});

const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
test("old inherited web excerpts keep their original read and edition across three persisted rounds",{
 skip:!fixture,timeout:15000,
},async t=>{
 assert.ok(fixture);
 const url=new URL(fixture);
 assert.equal(url.hostname,"127.0.0.1");
 assert.match(url.pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 const tasks=await postgresTaskStore("runtime");
 t.after(async()=>{
  await tasks.close();
  if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;
  else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;
 });
 await tasks.chat.acquire();
 const thread=randomUUID();
 type Run={id:string;key:string;body:RuntimeTurnInput};
 function turn(query:string,parent?:Run):Run{
  return {id:randomUUID(),key:randomBytes(32).toString("hex"),body:{
   query,conversationId:thread,turnId:randomUUID(),previousTaskId:parent?.id,history:[],
   config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},context:scopedQuestionContext([],null),
  }};
 }
 async function save(run:Run,result:DiscoveryResponse,answerReferences?:AnswerReferenceBinding[]){
  const {id,key,body}=run;
  const admitted=await tasks.chat.admit(id,body,4,{threadId:thread,turnId:body.turnId,fingerprint:id,previousTaskId:body.previousTaskId},
   undefined,undefined,{accessHash:executorAccessHash(key),sources:[],parentRunId:body.previousTaskId,answerReferences});
  assert.ok(admitted?.started);
  assert.equal(await tasks.chat.finish(id,"complete",{result}),true);
 }
 const bind=(source:Run,key=source.key)=>tasks.operations.transaction(db=>bindAnswerReferences(db,thread,
  [{kind:"reference",messageId:source.id,number:1,reference:web}],[{runId:source.id,accessKey:key}]));
 const root=turn("Read the original archived PDF.");
 const workspaceWebReceipt={operationId:randomUUID(),stepId:randomUUID()};
 const hit:WebHit={title:web.title,url:web.url,snippet:"Search lead.",pageExcerpt:"Two versions were compared in the results table.",
  stage:"pdf-excerpt",readAt:"2026-11-18T00:00:00Z",version:"2026.2"};
 await save(root,{message:"The original report was read.〔1〕",answerNotes:{...notes,webSources:[hit]},
  answerReferenceFacts:[{sourceRunId:root.id,sourceTurnId:root.body.turnId,number:1,citationNumber:1,reference:web,savedSource:hit,workspaceWebReceipt}],
  runtimeActionReceipts:[{...workspaceWebReceipt,capability:"research_web",status:"complete",result:{mode:"read",complete:true,
   searches:[{engine:"PDF 原文",query:"Archived report",kind:"source-read",status:"done",hits:[hit]}]}}]});
 const [direct]=await bind(root);
 assert.ok(direct.fact.savedSource);
 assert.equal(direct.fact.savedSource.readBy,"platform");
 assert.equal(direct.fact.savedSource.version,"2026.2");
 const {readBy,version,...legacy}=direct.fact.savedSource;
 const intermediate=turn("Compare the published versions.",root);
 const inherited={...direct.fact,savedSource:legacy};
 const olderAnswer={message:"The same report supports the comparison.〔1〕",answerNotes:{...notes,webSources:[legacy]},
  answerReferenceFacts:[inherited]};
 await save(intermediate,olderAnswer);
 await assert.rejects(bind(intermediate,root.key),(error:unknown)=>
  error instanceof AgUiInputError&&error.code==="EXECUTOR_ANSWER_REFERENCE_NOT_FOUND");
 const [continued]=await bind(intermediate);
 assert.equal(continued.fact.sourceRunId,intermediate.id);
 assert.equal(continued.fact.sourceTurnId,intermediate.body.turnId);
 assert.deepEqual(continued.fact.origin,{sourceRunId:root.id,sourceTurnId:root.body.turnId,number:1});
 assert.deepEqual(continued.fact.workspaceWebReceipt,workspaceWebReceipt);
 assert.deepEqual(continued.fact.savedSource,direct.fact.savedSource);
 const followup=turn("Which edition backed that comparison?",intermediate);
 await save(followup,{message:"The original report's archived edition is 2026.2."},[continued]);
 assert.deepEqual((await tasks.terminal(intermediate.id))?.result,olderAnswer);
 for(const [label,savedSource] of [
  ["known read authority",{...legacy,readBy}],
  ["known edition",{...legacy,version}],
  ["known provenance",{...legacy,readBy,version}],
  ["changed read authority",{...legacy,readBy:"user"}],
  ["changed edition",{...legacy,version:"different"}],
  ["different excerpt",{...legacy,pageExcerpt:"Unrelated text."}],
  ["unsaved excerpt",undefined],
 ] satisfies Array<[string,WebHit|undefined]>){
  const other=turn(label,root);
  await save(other,{...olderAnswer,answerReferenceFacts:[{...inherited,savedSource}]});
  if(label.startsWith("known")){
   assert.deepEqual((await bind(other))[0].fact.savedSource,direct.fact.savedSource);
  }else{
   await assert.rejects(bind(other),(error:unknown)=>
    error instanceof AgUiInputError&&error.code==="EXECUTOR_ANSWER_REFERENCE_CHANGED",label);
  }
 }
});
