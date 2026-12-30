import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ResearchRecord } from "../domain/runtime-client";
import type { WorkspaceDiscoveryItem } from "../domain/workspace-discovery";
import { focusCandidates } from "./candidate-presentations";
import { researchCandidates, selectedCandidateDraft } from "./research-candidates";
import { ResearchObjectView } from "./objects/ResearchObjectView";
import { researchObjectKey } from "./objects/types";
import { tableRows } from "./objects/DataTable";

function discovery() {
  const operationId = randomUUID(), stepId = randomUUID(), batchId = randomUUID();
  const longDoi = "10.12345/Velocity." + "dataset-".repeat(15) + "v1/A";
  const items: WorkspaceDiscoveryItem[] = [
    {kind:"paper",id:"article",title:"Article alone",source:"论文",url:"https://doi.org/10.12345/paper",
      catalogue:{level:"literature-index"}},
    {kind:"paper",id:"first",title:"Article B",source:"论文",url:"https://doi.org/10.12345/article-b",
      catalogue:{level:"literature-index",datasetTitle:"Regional velocity",datasetDoi:longDoi,version:"v1",
        publisher:"Velocities",license:"CC BY",catalogueYears:[2024,2024],studyVariables:"horizontal component"}},
    {kind:"dataset",id:"haina:11",title:"High rate raw observations",source:"海纳",url:"https://example.org/records/11",
      catalogue:{level:"catalogue-metadata",access:"restricted",reportedYears:[2001,2010],reportedCoverage:"全球"}},
    {kind:"paper",id:"last",title:"Article C",source:"论文",url:"https://doi.org/10.12345/article-c",
      catalogue:{level:"literature-index",datasetTitle:"Regional velocity",datasetDoi:"10.12345/Velocity.v2",version:"v2"}},
  ];
  const result = {batchId,receiptVersion:1,complete:false,query:"Velocity",items,limitation:"部分来源超时"};
  const receipt = {operationId,stepId,result,capability:"find_materials",status:"complete"};
  const record = {id:randomUUID(),turnId:randomUUID(),conversationId:randomUUID(),result:{
    message:"原文",workspaceDiscoveries:[{operationId,...structuredClone(result)}],runtimeActionReceipts:[receipt],
  }} as unknown as ResearchRecord;
  return {record,operationId,batchId,longDoi};
}

test("product preview binds the exact receipt and DOI, keeping observation and access limits",()=>{
  const {record,operationId,batchId,longDoi}=discovery();
  const [group]=researchCandidates(record);
  assert.equal(group.count,3);
  assert.equal(group.datasets.size,3);
  assert.equal(group.datasets.has("paper:article"),false);
  const first=group.datasets.get("paper:first")!;
  assert.equal(first.ref.version,group.table.ref.version);
  assert.deepEqual(first.origin,{operationId,batchId,itemId:"first"});
  assert.equal(first.title,"Regional velocity");
  assert.equal(first.source,"Velocities");
  assert.equal(first.actions?.length,1);
  assert.equal(first.actions?.[0].target,"https://doi.org/10.12345/"+encodeURIComponent(longDoi.slice(longDoi.indexOf("/")+1).toLowerCase()));
  assert.equal(first.actions?.[0].kind,"source");
  assert.equal(group.rows[0].doi,longDoi);
  assert.ok(first.content.status==="ready");
  const meta=first.content.payload.metadata!;
  assert.deepEqual(meta.find(x=>x.label==="关联 DOI"),{label:"关联 DOI",value:longDoi});
  assert.equal(meta.find(x=>x.label==="版本")?.value,"v1");
  assert.match(first.content.payload.summary!,/论文使用线索/);
  assert.match(JSON.stringify(meta),/观测时段未核验/);
  assert.doesNotMatch(JSON.stringify(first.content),/2024|article-b|已下载|可下载/);
  const last=group.datasets.get("paper:last")!;
  assert.notEqual(researchObjectKey(first),researchObjectKey(last));
  const other=researchCandidates({...record,conversationId:randomUUID()})[0].datasets.get("paper:first")!;
  assert.notEqual(researchObjectKey(first),researchObjectKey(other));
  const restricted=group.datasets.get("dataset:haina:11")!;
  assert.match(JSON.stringify(restricted.content),/访问受限/);
  assert.match(JSON.stringify(restricted.content),/报告年份 2001 至 2010/);
  assert.equal(restricted.actions,undefined);
  assert.doesNotMatch(JSON.stringify(restricted.content),/https:/);
});

test("a named product without its own DOI cannot use the paper URL as a product action",()=>{
  const {record}=discovery();
  const b=record.result.workspaceDiscoveries![0],op=record.result.runtimeActionReceipts![0];
  if(op.capability!=="find_materials"||!op.result)assert.fail();
  delete b.items[1].catalogue!.datasetDoi;
  delete op.result.items[1].catalogue!.datasetDoi;
  const [group]=researchCandidates(record);
  const product=group.datasets.get("paper:first")!;
  assert.equal(product.actions,undefined);
  assert.doesNotMatch(JSON.stringify(product.content),/article-b/);
  assert.equal(researchCandidates({...record,result:{...record.result,answerProjectionInvalid:true}}).length,0);
  assert.equal(researchCandidates({...record,result:{...record.result,observationView:"restricted"}}).length,0);
});

test("ordered subset keeps full DOI values and original row numbers when sorted or selected",()=>{
  const {record,longDoi}=discovery();
  const [full]=researchCandidates(record);
  const order=["paper:last","paper:first"];
  const group=focusCandidates(full,order);
  assert.notEqual(group,full);
  assert.equal(group.count,2);
  assert.equal(group.limitation,full.limitation);
  assert.notEqual(researchObjectKey(full.table),researchObjectKey(group.table));
  assert.notEqual(researchObjectKey(focusCandidates(full,[...order].reverse()).table),researchObjectKey(group.table));
  assert.equal(researchObjectKey(focusCandidates(full,order).table),researchObjectKey(group.table));
  assert.equal(group.table.ref.version,full.table.ref.version);
  assert.deepEqual(group.table.origin,full.table.origin);
  assert.deepEqual(group.rows.map(r=>r.id),order);
  assert.deepEqual(group.resources.actions?.map(a=>a.target).sort(),[...order].sort());
  assert.deepEqual([...group.datasets.keys()],order);
  assert.equal(group.entries.has("dataset:haina:11"),false);
  assert.ok(group.table.content.status==="ready");
  const {rows,columns}=group.table.content.payload;
  assert.equal(columns.length,4);
  const candidateIndex = ({id}:{id:string}) => full.rows.findIndex(row=>row.id===id)+1;
  assert.deepEqual(rows.map(candidateIndex),[3,1]);
  assert.deepEqual(rows.map(row=>row.number),[4,2]);
  assert.equal(rows[1].cells.doi,longDoi);
  const sorted=tableRows(group.table.content.payload,{kind:"table",sort:{columnId:"doi",direction:"ascending"}});
  assert.deepEqual(sorted.map(candidateIndex),[1,3]);
  assert.deepEqual(sorted.map(row=>row.number),[2,4]);
  assert.ok(selectedCandidateDraft(group.labels,[sorted[0].id])?.includes(longDoi));
  assert.equal(selectedCandidateDraft(group.labels,["dataset:haina:11"]),undefined);
  const html=renderToStaticMarkup(<ResearchObjectView object={group.table} mode="canvas" onEvent={()=>{}} />);
  assert.match(html,/选择原行 4/);
  assert.match(html,/选择原行 2/);
  assert.doesNotMatch(html,/选择原行 3/);
  assert.ok(html.includes(longDoi));
  assert.doesNotMatch(html,/High rate raw observations|article-b|已下载|可下载/);
  assert.equal(full.datasets.size,3);
});

test("a legacy batch cannot become a numbered table and a reordered receipt cannot supply row numbers",()=>{
 const {record}=discovery();
 const batch=record.result.workspaceDiscoveries![0],receipt=record.result.runtimeActionReceipts![0];
 const before=structuredClone(batch);
 batch.items.reverse();
 assert.deepEqual(researchCandidates(record),[]);
 batch.items.reverse();
 Reflect.deleteProperty(batch,"receiptVersion");
 Reflect.deleteProperty(receipt.result!,"receiptVersion");
 assert.deepEqual(researchCandidates(record),[]);
 assert.deepEqual(batch.items,before.items);
});

test("a filtered ten-item receipt keeps positions 2 and 10 independently of focus order",()=>{
  const {record}=discovery();
  const batch=record.result.workspaceDiscoveries![0], action=record.result.runtimeActionReceipts![0];
  if(action.capability!=="find_materials"||!action.result)assert.fail();
  for(let n=5;n<=10;n++){
    const item:WorkspaceDiscoveryItem={...batch.items[2],id:"entry-"+n,title:"Synthetic "+n};
    batch.items.push(item);
    action.result.items.push(structuredClone(item));
  }
  const [full]=researchCandidates(record);
  assert.equal(full.rows.length,9);
  assert.ok(full.table.content.status==="ready");
  assert.deepEqual(full.table.content.payload.rows.map(r=>r.number),[2,3,4,5,6,7,8,9,10]);
  const ids=["paper:first","dataset:entry-10"];
  const focused=focusCandidates(full,ids);
  assert.notEqual(focused,full);
  assert.ok(focused.table.content.status==="ready");
  assert.deepEqual(focused.table.content.payload.rows.map(r=>[r.id,r.number]),[[ids[0],2],[ids[1],10]]);
  const sorted=tableRows(focused.table.content.payload,{kind:"table",sort:{columnId:"name",direction:"descending"}});
  assert.deepEqual(sorted.map(r=>[r.id,r.number]),[[ids[1],10],[ids[0],2]]);
  const unknown=focusCandidates({...full,receiptOrder:{...full.receiptOrder,version:"other"}},ids);
  assert.ok(unknown.table.content.status==="ready");
  assert(unknown.table.content.payload.rows.every(row=>row.number===undefined));
});

test("unknown, empty, duplicate and cross-version selections leave the original result untouched",()=>{
  const [group]=researchCandidates(discovery().record);
  for(const ids of [[],["missing"],["paper:first","missing"],["paper:last","paper:last"]])
    assert.equal(focusCandidates(group,ids),group);
  const [another]=researchCandidates(discovery().record);
  const mixed={...group,datasets:another.datasets};
  assert.equal(focusCandidates(mixed,["paper:last"]),mixed);
});
