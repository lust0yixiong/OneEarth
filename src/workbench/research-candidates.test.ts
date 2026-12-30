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
test("one bound candidate batch, publication date and rights do not imply coverage or download",()=>{
 const {record}=example(),groups=researchCandidates(record);
 assert.equal(groups.length,1);
 const group=groups[0];assert.equal(group.count,2);assert.equal(group.table.ref.version,group.resources.ref.version);
 const text=JSON.stringify(group.table.content);
 assert.match(text,/Velocity sample/);assert.match(text,/需核对申请/);assert.match(text,/CC BY/);
 assert.doesNotMatch(text,/2020|已下载|可直接下载|Author article/);
 assert.equal([...group.entries.values()][0],"https://doi.org/10.5281/zenodo.123");
});
test("altered licence, changed batch, missing receipts and failed sources do not create verified candidates",()=>{
 for(const change of ["license","batch","missing","failed"]){
  const {record,batch,item,receipt}=example();
  if(change==="license")item.catalogue.license="made up";
  if(change==="batch")batch.batchId=randomUUID();
  if(change==="missing")record.result.runtimeActionReceipts=[];
  if(change==="failed")receipt.status="failed";
  assert.deepEqual(researchCandidates(record),[]);
 }
});

import {selectedCandidateDraft} from "./research-candidates";
test("selection drafts stay attached to the chosen product and its data DOI",()=>{
 const [batch]=researchCandidates(example().record);
 const [a,b]=batch.labels.keys();
 assert.equal(selectedCandidateDraft(batch.labels,[]),undefined);
 assert.equal(selectedCandidateDraft(batch.labels,[a,"unrelated"]),undefined);
 assert.equal(selectedCandidateDraft(batch.labels,[b,b]),undefined);
 const draft=selectedCandidateDraft(batch.labels,[a])!;
 assert.match(draft,/Velocity sample · DOI 10.5281\/zenodo.123/);assert.doesNotMatch(draft,/Atmosphere/);
});
