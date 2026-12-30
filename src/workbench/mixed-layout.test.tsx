import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {renderToStaticMarkup} from "react-dom/server";
import type {ResearchRecord} from "../domain/runtime-client";
import type {WorkspaceDiscoveryResult} from "../domain/workspace-discovery";
import {projectAnswerPositions} from "../domain/answer-projection";
import {projectLayout,verifiedLayout} from "../domain/answer-composition";
import {researchCandidates} from "./research-candidates";
import {answerFlow} from "./answer-flow";
import {projectedObjects} from "./projected-objects";
import {ProjectedAnswer,mergeProjectedCitations} from "./ProjectedAnswer";

// A saved span lost during canonicalization is not a request for fallback.
// Keep projectLayout, archived citations and legacy absence unchanged.
const north="Atlas North",south="Atlas South",lead="本批记录";
function fixture():ResearchRecord {
  const id=randomUUID(),turnId=randomUUID(),conversationId=randomUUID(),operationId=randomUUID();
  const question="比较以下资料",message=lead+"〔1〕。"+north+" 与 "+south+"。再次提及 "+south+"。";
  const ref={kind:"web" as const,url:"https://example.invalid/original",title:"原始说明"};
  const hit={title:ref.title,url:ref.url,snippet:"",pageExcerpt:"合成原文节选",stage:"page-excerpt" as const};
  const discovery:WorkspaceDiscoveryResult={batchId:operationId,query:"Atlas",complete:true,receiptVersion:1,
    items:[north,south].map((title,i)=>({kind:"dataset",id:"synthetic-"+i,title,source:"合成目录",
      catalogue:{level:"catalogue-metadata"}}))};
  const record:ResearchRecord={id,turnId,conversationId,question,created:1,updated:1,result:{
    message,resultBatch:{batchId:randomUUID(),conversationId,turnId,taskId:id,kind:"research",status:"complete",
      query:question,itemIds:["web:"+ref.url],channels:[]},
    answerNotes:{references:[ref],webSources:[hit],sources:[],limitation:"",followUp:"",elapsedMs:1,reviewed:1,executor:"fixture",
      searches:[{engine:"原站读取",query:ref.url,status:"done",hits:[hit],kind:"source-read"}]},
    workspaceDiscoveries:[{operationId,...structuredClone(discovery)}],
    runtimeActionReceipts:[{operationId,stepId:randomUUID(),capability:"find_materials",status:"complete",result:discovery}],
  }};
  const start=message.indexOf("〔1〕");
  const projection=projectAnswerPositions(record,[{start,end:start+3,citationNumber:1}]);
  assert.equal(projection?.anchors.length,1);
  record.result.answerProjection=projection;
  return record;
}
function inspect(record:ResearchRecord){
  const archive=projectedObjects(record);
  assert.ok(archive);
  assert.equal(archive.citations.length,1);
  const [original]=archive.citations;
  assert.equal(archive.body.slice(original.start,original.end),"〔1〕");
  const groups=researchCandidates(record);
  assert.equal(groups.length,1);
  assert.equal(groups[0].count,2);
  const flow=answerFlow(record,groups,archive.citations);
  return {archive,original,flow};
}

test("a saved repeated mention cannot disappear and authorize inferred highlights or a fallback table",()=>{
  for(const highlights of [[],[north]]){
    const record=fixture();
    const valid=projectLayout(record,{view:"table",after:lead,highlights});
    assert.ok(valid?.placement);
    assert.equal(valid.mentions.length,highlights.length);
    record.result.answerComposition=valid;
    assert.deepEqual(verifiedLayout(record),valid);
    const base=inspect(record);
    assert.equal("insert" in base.flow&&base.flow.insert?.primary.count,highlights.length||2);

    // Keep the original answer, real receipts, original citation and revision.
    // The extra span names the SECOND occurrence. No canonical producer can
    // emit a unique highlight for a repeated string.
    const start=record.result.message.lastIndexOf(south);
    assert.ok(start>record.result.message.indexOf(south));
    record.result.answerComposition={...valid,mentions:[...valid.mentions,{start,end:start+south.length}]};
    const before=structuredClone(record);
    const {archive,original,flow}=inspect(record);
    assert.deepEqual(original,base.original);
    assert.equal(verifiedLayout(record),undefined);
    assert.equal("insert" in flow && !!flow.insert,false);
    assert.equal("layoutIssue" in flow && flow.layoutIssue,"saved-layout-mismatch");
    assert.deepEqual(flow.citations,[]);
    assert.deepEqual(mergeProjectedCitations(archive.body,archive.citations,flow.citations),[original]);
    const html=renderToStaticMarkup(<ProjectedAnswer model={archive} citations={flow.citations} url="https://example.invalid/"/>);
    assert.equal(html.match(/class="oe-ro-inline-host"/gu)?.length,1);
    assert.match(html,/〔1〕/u);
    assert.match(html,/Atlas North 与 Atlas South。再次提及 Atlas South。/u);
    assert.deepEqual(record,before);
  }
});

test("a damaged placement or explicit null is not a missing layout",()=>{
  const record=fixture();
  const valid=projectLayout(record,{view:"resources",after:"",highlights:[north]});
  assert.ok(valid);
  const start=record.result.message.lastIndexOf(south);
  for(const saved of [null,{...valid,placement:{start,end:start+south.length}}]){
    Object.assign(record.result,{answerComposition:saved});
    const {flow,original,archive}=inspect(record);
    assert.equal("insert" in flow&&!!flow.insert,false);
    assert.equal("layoutIssue" in flow&&flow.layoutIssue,"saved-layout-mismatch");
    assert.deepEqual(mergeProjectedCitations(archive.body,archive.citations,flow.citations),[original]);
  }
});

test("a genuinely absent layout preserves legacy fallback and the original citation",()=>{
  const record=fixture();
  assert(!Object.hasOwn(record.result,"answerComposition"));
  const {archive,original,flow}=inspect(record);
  assert.equal(flow.source,"fallback");
  assert.equal("layoutIssue" in flow,false);
  assert.equal("insert" in flow&&flow.insert?.primary.count,2);
  assert.deepEqual(flow.citations.map(c=>archive.body.slice(c.start,c.end)),[north,south]);
  const merged=mergeProjectedCitations(archive.body,archive.citations,flow.citations);
  assert.equal(merged.length,3);
  assert.equal(merged[0],original);
});
