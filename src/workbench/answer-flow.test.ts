import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {researchCandidates} from "./research-candidates";
import type {ResearchRecord} from "../domain/runtime-client";
function example(){
 const operationId=randomUUID(),stepId=randomUUID();
 const item={kind:"paper",id:"earthnano:"+"6".repeat(64),title:"Author article",source:"论文",catalogue:{
  level:"literature-index",datasetTitle:"Velocity sample",datasetDoi:"10.5281/zenodo.123",catalogueYears:[2020,2020],
  studyVariables:"relative velocity",reportedCoverage:"未核定数据覆盖范围",license:"CC BY 4.0"}};
 const item2={kind:"dataset",id:"haina:412",title:"Atmosphere",source:"海纳",catalogue:{level:"catalogue-metadata",access:"restricted"}};
 const result={batchId:operationId,receiptVersion:1,complete:true,query:"velocity",items:[item,item2]};
 const receipt={operationId,stepId,result,capability:"find_materials",status:"complete"};
 const batch={operationId,...structuredClone(result)};
 const record={id:randomUUID(),turnId:randomUUID(),conversationId:randomUUID(),result:{message:"原回答",workspaceDiscoveries:[batch],runtimeActionReceipts:[receipt]}} as unknown as ResearchRecord;
 return {record,batch,receipt,item};
}
import {answerFlow} from "./answer-flow";
import {projectLayout,verifiedLayout} from "../domain/answer-composition";
function present(){
 const {record}=example();
 record.question="比较两个产品";
 const body="优先核对 Velocity sample（10.5281/zenodo.123）。\n\nAtmosphere 的获取条件有待核对。";
 record.result.message=body;
 const plan=projectLayout(record,{view:"table",after:"优先核对 Velocity sample",highlights:["Velocity sample","Atmosphere"]});
 assert.ok(plan);
 record.result.answerComposition=plan;
 const groups=researchCandidates(record);
 return {record,groups,plan};
}
test("placed table and two unique current-batch anchors keep their original identities and order",()=>{
 const {record,groups}=present();
 const flow=answerFlow(record,groups);
 assert.equal(flow.source,"model");
 assert.ok("insert" in flow&&flow.insert);
 assert.equal(flow.insert.primary.count,2);
 assert.equal(flow.insert.after,"优先核对 Velocity sample".length);
 assert.deepEqual(flow.citations.map(t=>record.result.message.slice(t.start,t.end)),["Velocity sample","Atmosphere"]);
 assert.equal(flow.citations[0].object.ref.version,groups[0].table.ref.version);
});
test("scope, message, receipt or stored answer tampering drops model layout",()=>{
 const {record,groups}=present();
 for(const prop of ["conversationId","id","turnId"] as const){
  const bad={...record,[prop]:randomUUID()};
  assert.equal(verifiedLayout(bad),undefined);
  assert.equal(answerFlow(bad,groups).citations.length,0);
 }
 const changed=structuredClone(record);
 changed.result.message+="新增文字";
 assert.equal(verifiedLayout(changed),undefined);
 const bad=structuredClone(record);
 if(bad.result.answerComposition)bad.result.answerComposition.view="resources";
 assert.equal(verifiedLayout(bad),undefined);
 if(record.result.workspaceDiscoveries)record.result.workspaceDiscoveries=[];
 assert.equal(verifiedLayout(record),undefined);
});
test("no composition on withdrawn, cross-batch ambiguous, partial product identifiers or a bare concept",()=>{
 const {record,groups}=present();
 assert.equal(answerFlow(record,[...groups,...groups]).citations.length,0);
 delete record.result.answerComposition;
 record.result.message="10.5281/zenodo.12345 不是 Velocity samples 或 Atmospheric 数据。";
 assert.equal(answerFlow(record,groups).citations.length,0);
 record.question="什么是下地壳流？";
 assert.equal(answerFlow(record,groups).insert,undefined);
 record.result.observationView="restricted";record.result.message="Velocity sample";
 assert.equal(answerFlow(record,groups).citations.length,0);
});

test("same-row name and DOI share a strict anchor without resolving collisions across rows or batches",()=>{
 const build=(collision=false)=>{
  const {record,item,batch,receipt}=example();
  const doi=item.catalogue.datasetDoi;
  item.catalogue.datasetTitle=doi.toUpperCase();
  if(collision)receipt.result.items[1].title=doi;
  batch.items=structuredClone(receipt.result.items);
  record.question="说明";
  record.result.message=doi;
  const groups=researchCandidates(record);
  assert.equal(groups.length,1);
  assert.equal(groups[0].rows.length,2);
  return {record,groups,doi};
 };
 const {record,groups,doi}=build();
 const hits=answerFlow(record,groups).citations;
 assert.equal(hits.length,1);
 assert.equal(hits[0].object,groups[0].datasets.get(groups[0].rows[0].id));
 assert.deepEqual([hits[0].start,hits[0].end],[0,doi.length]);
 assert.equal(answerFlow(record,groups,hits).citations.length,0);
 assert.equal(answerFlow(record,[...groups,...groups]).citations.length,0);
 assert.equal(answerFlow(record,[...groups,...build().groups]).citations.length,0);
 const other=build(true);
 assert.equal(answerFlow(other.record,other.groups).citations.length,0);
 for(const suffix of ["/extra","-v2",".more"]){
  record.result.message=doi+suffix+" "+doi;
  const next=answerFlow(record,groups).citations;
  assert.deepEqual(next.map(hit=>hit.start),[doi.length+suffix.length+1]);
 }
});

test("untrusted layout instructions cannot create objects and citation positions remain authoritative",()=>{
 const {record,groups}=present();
 assert.equal(projectLayout(record,{view:"table",after:"x",highlights:[],url:"https://example.org"}),undefined);
 record.result.answerComposition=projectLayout(record,{view:"none",after:"",highlights:["Not available"]});
 const noCard=answerFlow(record,groups);
 assert.equal(noCard.insert,undefined);
 const reserved=noCard.citations;
 assert.equal(reserved.length,2);
 assert.equal(answerFlow(record,groups,reserved).citations.length,1);
 // Only the separate verified DOI can remain when a citation occupies the product name.
 assert.equal(answerFlow(record,groups,reserved).citations[0].object.title,groups[0].datasets.get(groups[0].rows[0].id)?.title);
});

test("explicit presentation constraints override a model table and plain text without breaking anchors",()=>{
 const {record,groups}=present();
 record.question="请推荐这些资料，不要比较表格";
 assert.equal(answerFlow(record,groups).insert?.display,"resources");
 record.question="仅用文字说明";
 assert.equal(answerFlow(record,groups).insert,undefined);
});
test("a single preferred source focuses the resource card, keeping the complete original batch",()=>{
 const {record,groups}=present();
 record.result.answerComposition=projectLayout(record,{view:"resources",after:"优先核对",highlights:["Velocity sample"]});
 const block=answerFlow(record,groups).insert;
 assert.equal(block?.primary.rows.length,1);
 assert.equal(block?.primary.rows[0].name,"Velocity sample");
 assert.equal(block?.full.rows.length,2);
});

function ten(order:number[],highlights:number[],format:(s:string,n:number)=>string=s=>s){
 const {record,batch,receipt}=example();
 const label=(n:number)=>"Sample layer "+String(n).padStart(2,"0");
 const items=Array.from({length:10},(_,i)=>({...receipt.result.items[1],id:"sample-"+(i+1),title:label(i+1)}));
 receipt.result.items=items;
 batch.items=structuredClone(items);
 record.question="请比较重点资料";
 record.result.message="🌏 "+order.map(n=>format(label(n),n)).join("；");
 record.result.answerComposition=projectLayout(record,{view:"table",after:"",highlights:highlights.map(label)});
 assert.ok(record.result.answerComposition);
 const groups=researchCandidates(record);
 assert.equal(groups[0].rows.length,10);
 return {record,groups,flow:answerFlow(record,groups)};
}
test("two distinct verified aliases of one item select the item only once",()=>{
 const {record,groups}=present();
 record.result.answerComposition=projectLayout(record,{view:"table",after:"",
   highlights:["Velocity sample","10.5281/zenodo.123","Atmosphere"]});
 const flow=answerFlow(record,groups);
 assert.equal(flow.insert?.primary.count,2);
 assert.equal(flow.citations.length,2);
});
test("the inline cap alone does not truncate the comparison table without explicit highlights",()=>{
 const {flow}=ten(Array.from({length:10},(_,i)=>i+1),[]);
 assert.equal(flow.citations.length,8);
 assert.equal(flow.insert?.primary.count,10);
});
test("a later verified casing takes precedence over a different earlier spelling",()=>{
 const {record,groups}=ten([9,10],[]);
 record.result.message="sample layer 09。"+record.result.message;
 record.result.answerComposition=projectLayout(record,{view:"table",after:"",highlights:["Sample layer 09","Sample layer 10"]});
 const flow=answerFlow(record,groups);
 assert.equal(flow.citations[0].start,record.result.message.indexOf("Sample layer 09"));
 assert.deepEqual(flow.insert?.primary.rows.map(row=>row.id),tail);
});
const tenIds=Array.from({length:10},(_,i)=>i+1);
const tail=["dataset:sample-9","dataset:sample-10"];
test("table selection uses every verified highlight before applying the inline cap",()=>{
 for(const order of [tenIds,tenIds.slice().reverse(),[10,9]]){
  const {flow}=ten(order,[10,9]);
  assert.equal(flow.citations.length,Math.min(8,order.length));
  assert.deepEqual(flow.insert?.primary.rows.map(r=>r.id),tail);
  assert.equal(flow.insert?.full.count,10);
 }
 const cross=ten(tenIds,[8,9]).flow;
 assert.deepEqual(cross.insert?.primary.rows.map(r=>r.id),["dataset:sample-8","dataset:sample-9"]);
});
test("an ineligible first occurrence cannot hide a later ordinary-text anchor",()=>{
 const {record,groups}=ten(tenIds,[]);
 delete record.result.answerComposition;
 for(const prefix of ["[Sample layer 09](https://example.org)","\u0060Sample layer 09\u0060","    Sample layer 09\n"]){
  record.result.message=prefix+"\n\n🌏 **Sample layer 09**";
  const hits=answerFlow(record,groups).citations;
  assert.deepEqual(hits.map(hit=>hit.start),[record.result.message.lastIndexOf("Sample layer 09")]);
 }
});
test("code and linked highlights cannot displace verified ordinary text, reserved spans stay reserved",()=>{
 const {flow}=ten(tenIds,[9,10],(s,n)=>n===9?"["+s+"](https://example.org)":n===10?"\u0060"+s+"\u0060":s);
 assert.equal(flow.citations.length,8);
 assert.equal(flow.insert,undefined);
 const eligible=ten([9,10],[9,10]);
 const reserved=eligible.flow.citations;
 const second=answerFlow(eligible.record,eligible.groups,reserved);
 assert.equal(second.citations.length,0);
 assert.equal(second.insert,undefined);
});

test("footnote relocation cannot hide subsequent body highlights",()=>{
 const {record,groups}=ten([9,10],[]);
 record.result.message="前言[^note]。\n\n[^note]: 前置补充。\n\n"+record.result.message;
 record.result.answerComposition=projectLayout(record,{view:"table",after:"",highlights:["Sample layer 09","Sample layer 10"]});
 const flow=answerFlow(record,groups);
 assert.deepEqual(flow.insert?.primary.rows.map(r=>r.id),tail);
 assert.equal(flow.citations.length,2);
});
