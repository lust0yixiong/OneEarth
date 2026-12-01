import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import type {PoolClient} from "pg";
import type {AnswerNotes,AnswerReference,DiscoveryResponse} from "../src/domain/types";
import {AgUiInputError} from "./ag-ui-input";
import {bindAnswerReferences} from "./executor-answer-references";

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
