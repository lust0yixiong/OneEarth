import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { workspaceCollectionRevision } from "../domain/workspace-collection-action";
import { candidateResources, candidateTable, type CandidateBatch, type CandidateRow } from "./candidate-table";
import { tableRows } from "./objects/DataTable";
import { resourcePage } from "./objects/ResourceList";
import { ResearchObjectView } from "./objects/ResearchObjectView";
import { researchObjectKey, type ObjectAction } from "./objects/types";

const runId = "44d0ce50-6323-489f-a51c-b06390634c39";
const turnId = "7f95e104-5ec2-4d34-ac58-e252c7178f00";
const batchId = "b284d56a-d094-4ca0-b125-6a5afdfe840a";
const version = workspaceCollectionRevision({ runId, turnId, batchId, revision: 1 });
const one: CandidateRow = {
  batchId, version, id: "dataset:1", name: "观测资料 B", type: "观测", source: "机构目录", citationNumber: 8,
  region: "登记范围含研究区", period: "2017–2020", access: "需申请", reason: "有速度分量", gap: "缺 2019 年",
};
const two: CandidateRow = { batchId, version, id: "paper:2", name: "观测资料 A", source: "论文索引" };
const batch: CandidateBatch = { runId, turnId, batchId, version, rows: [one, two] };

test("candidate projections preserve batch, version, source and row identity across sorting", () => {
  const table = candidateTable(batch);
  const resources = candidateResources(batch);
  assert.ok(table && resources && table.content.status === "ready" && resources.content.status === "ready");
  assert.deepEqual(table.origin, {runId,turnId});
  assert.deepEqual(resources.origin, table.origin);
  assert.deepEqual(table.ref, {kind:"table",objectId:batchId,version});
  assert.deepEqual(resources.ref, {kind:"resources",objectId:batchId,version});
  assert.notEqual(researchObjectKey(table),researchObjectKey(resources));
  const payload = table.content.payload;
  assert.deepEqual(payload.rows.map(r=>r.id), [one.id,two.id]);
  assert.deepEqual(resources.content.payload.items.map(item=>item.id), [one.id,two.id]);
  assert.deepEqual(payload.rows[0].cells, {
    name:one.name, type:one.type, region:one.region, period:one.period, access:one.access, reason:one.reason, gap:one.gap,
  });
  const sorted = tableRows(payload, {kind:"table",sort:{columnId:"name",direction:"ascending"}});
  assert.deepEqual(sorted.map(r=>r.id), [two.id,one.id]);
  assert.deepEqual(sorted[0].references,[{label:two.source}]);
  assert.deepEqual(sorted[1].references,[{label:one.source,citationNumber:8}]);
  assert.deepEqual(payload.rows.map(r=>r.id), [one.id,two.id]);
  assert.deepEqual(resourcePage(resources.content.payload,{kind:"resources",query:"速度分量"}).items.map(r=>r.id),[one.id]);
  assert.equal(payload.locatedRowId,undefined);
  assert.equal(resources.content.payload.locatedItemId,undefined);
});

test("catalogue metadata and publication year do not establish an observation period or file access", () => {
  const input = { ...batch, rows: [{...two, catalogueYears:[2010,2020], publishedYear:2019, url:"https://example.org", public:true}] };
  const table = candidateTable(input);
  const resources = candidateResources(input);
  assert.ok(table && resources && table.content.status==="ready");
  assert.equal(table.content.payload.rows[0].cells.period,"未核实");
  assert.equal(table.content.payload.rows[0].cells.access,"未核实");
  assert.equal(table.content.payload.rows[0].cells.reason,"证据不足");
  assert.equal(table.actions,undefined);
  assert.equal(resources.actions,undefined);
  for(const object of [table,resources]){
    const html=renderToStaticMarkup(<ResearchObjectView object={object} mode="expanded" onEvent={()=>{}}/>);
    assert.match(html,/论文索引/);
    assert.doesNotMatch(html,/2019|2020|example\.org|可下载|\[1\]|原行/);
    for(const id of [batchId,runId,turnId,version])assert.ok(!html.includes(id));
  }
});

test("empty, malformed, mixed-version, duplicated and unbound candidates cannot form a projection", () => {
  for (const value of [
    undefined, { ...batch,rows:[] }, { ...batch,runId:"" }, { ...batch,turnId:"unbound" },
    { ...batch,version:"product-1" }, { ...batch,rows:[one,one] }, { ...batch,rows:[one,{...two,batchId:runId}] },
    { ...batch,rows:[one,{...two,version:workspaceCollectionRevision("another")} ]},
    ...[{name:" "},{source:""},{source:runId},{name:version},{id:""},{citationNumber:0},{citationNumber:NaN},
      {citationNumber:1.25}].map(invalid=>({...batch,rows:[{...one,...invalid}]})),
  ]){
    assert.equal(candidateTable(value), undefined);
    assert.equal(candidateResources(value), undefined);
  }
});

test("V2.1 ResourceList only offers explicit per-item read actions, never bulk or download access", () => {
  const open: ObjectAction = {kind:"open",target:one.id,id:"show-1",label:"查看详情"};
  const list = candidateResources(batch, [
    open, {...open,id:"unrelated",target:"unseen"}, {...open,id:"download",kind:"download",label:"下载"},
    {...open,id:"bulk",target:undefined}, {...open,id:"cite",kind:"cite",label:"带入追问"},
  ]);
  assert.ok(list);
  assert.deepEqual(list.actions,[open]);
  for (const mode of ["compact","expanded","canvas"] as const) {
    const html=renderToStaticMarkup(<ResearchObjectView object={list} mode={mode} onEvent={()=>{}}/>);
    assert.equal(html.includes("查看详情"),mode!=="compact");
    assert.equal(html.includes('type="checkbox"'),mode==="canvas");
    assert.doesNotMatch(html,/下载|带入追问/);
  }
});
