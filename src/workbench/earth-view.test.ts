import {test} from "node:test";
import assert from "node:assert/strict";
import {arrivedCamera,earthCommand} from "./earth-view";
import type {RuntimeActionReceipt} from "../domain/runtime-action";
test("standalone globe commands never absorb a research question",()=>{
  assert.equal(earthCommand("请在地图上看看。"),"split");
  assert.equal(earthCommand("收起地球"),"edge");
  assert.equal(earthCommand("全屏地图"),"wide");
  assert.equal(earthCommand("请在地图上看看青藏高原的观测站"),undefined);
});
test("lost, expired and untrusted map positions cannot navigate",()=>{
  const receipt={operationId:"op",stepId:"step",status:"complete",capability:"navigate_map",result:{status:"arrived",resolution:{camera:{center:[91,30],zoom:4}}}} as RuntimeActionReceipt;
  assert.deepEqual(arrivedCamera([receipt])?.center,[91,30]);
  assert.equal(arrivedCamera([receipt,{...receipt,status:"failed"}]),undefined);
  assert.equal(arrivedCamera([{...receipt,result:{status:"expired"}} as RuntimeActionReceipt]),undefined);
});

import {recordedWebEntry} from "./evidence-check";
import type {ResearchRecord} from "../domain/runtime-client";
import {randomUUID} from "node:crypto";
test("only matching archived web excerpts are visible after a partially successful operation",()=>{
  const id=randomUUID(),turnId=randomUUID(),operationId=randomUUID(),stepId=randomUUID();
  const url="https://example.org/earth",title="Reading",reference={kind:"web",sourceChannel:"web",url,title};
  const hit={title,url,readBy:"platform",stage:"page-excerpt",pageExcerpt:"A measurement of total water storage."};
  const fact={number:1,citationNumber:1,reference,sourceRunId:id,sourceTurnId:turnId,savedSource:{...hit},workspaceWebReceipt:{operationId,stepId}};
  const result={answerNotes:{references:[reference]},answerReferenceFacts:[fact],runtimeActionReceipts:[{capability:"research_web",status:"failed",operationId,stepId,
    result:{mode:"read",receiptVersion:1,searches:[{kind:"source-read",query:url,hits:[hit],status:"done"}]}}]};
  const record={id,turnId,conversationId:randomUUID(),result} as unknown as ResearchRecord;
  assert.equal(recordedWebEntry(record,1)?.excerpt,hit.pageExcerpt);
  fact.workspaceWebReceipt.stepId=randomUUID();
  assert.equal(recordedWebEntry(record,1),undefined);
  fact.workspaceWebReceipt.stepId=stepId;fact.savedSource.pageExcerpt="Different text";
  assert.equal(recordedWebEntry(record,1),undefined);
});
