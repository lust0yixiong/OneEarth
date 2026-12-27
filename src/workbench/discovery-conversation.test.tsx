import { createHash } from "node:crypto";
import type { ResearchRecord } from "../domain/runtime-client";
import type { RuntimeRunOperationInventory } from "../domain/runtime-operation-client";
import { checkRecordedBatches, evidenceRows, publicText, serviceEvidence } from "./evidence-check";
import { EvidenceList, filterEvidenceRows } from "./discovery-conversation";

import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup as render } from "react-dom/server";
import { Activity, FoldMaterials, ActionReceipts } from "./discovery-conversation";

const progress = { version: 1, runId: "run", revision: 1, actions: [
  { id: "receipt-1", area: "haina", order: 1, status: "done", count: 6 },
  { id: "receipt-2", area: "reading", order: 2, status: "running" },
] };

test("only the matching public progress appears, never unbound live state or provider summaries", () => {
  const html = render(<Activity run="run" active snapshot={{ ...progress, providerReasoning: "unpublished" }} />);
  assert.match(html, /海纳数据枢纽/);
  assert.match(html, /6 项候选/);
  assert.match(html, /读取来源/);
  assert.doesNotMatch(html, /receipt-1|unpublished/);
  assert.equal(render(<Activity run="other" active snapshot={progress} />), "");
  assert.doesNotMatch(render(<Activity run="run" active={false} snapshot={progress} />), /读取来源/);
  const invalid = { ...progress, actions: [{ ...progress.actions[1], count: 24 }] };
  assert.equal(render(<Activity run="run" active snapshot={invalid} />), "");
});

test("long lists do not render until opened, small lists stay inline", () => {
  const folded = render(<FoldMaterials count={30} label="全部引用">长列表</FoldMaterials>);
  assert.match(folded, /全部引用/);
  assert.match(folded, /30 项/);
  assert.doesNotMatch(folded, /长列表/);
  assert.equal(render(<FoldMaterials count={1} label="本批资料">短列表</FoldMaterials>), "短列表");
  assert.equal(render(<FoldMaterials count={0} label="本批资料">空</FoldMaterials>), "");
});

test("operation receipt text discloses the outcome and does not leak internal IDs", () => {
  const html = render(<ActionReceipts items={[{ operationId: "raw-op", stepId: "raw-step", capability: "find_materials", status: "failed" }]} />);
  assert.match(html, /检索资料/);
  assert.match(html, /未完成/);
  assert.doesNotMatch(html, /raw-op|raw-step|find_materials/);
});

const runId = "00000001-1234-1234-1234-123456789012";
const turnId = "00000002-1234-1234-1234-123456789012";
const conversationId = "00000003-1234-1234-1234-123456789012";
const operationId = "00000004-1234-1234-1234-123456789012";
const stepId = "00000005-1234-1234-1234-123456789012";

function fixture() {
  const item = {id:"file-17",kind:"dataset",title:"杭州降水",source:"海纳",catalogue:{
    level:"catalogue-metadata",version:"2024",access:"restricted",catalogueYears:[2000,2018],description:"目录简介",
  }};
  const result = {batchId:operationId,complete:true,query:"降水",items:[item]};
  const receipt = {operationId,stepId,capability:"find_materials",status:"complete",result};
  const record = {id:runId,turnId,conversationId,question:"查找杭州降水",result:{
    workspaceDiscoveries:[{operationId,...result}],runtimeActionReceipts:[receipt],message:"见资料。",
    answerNotes:{references:[{id:item.id,kind:"asset",title:item.title,source:item.source}]},
  }} as unknown as ResearchRecord;
  const inventory = {runId,conversationId,operations:[{operationId,status:"complete",query:result.query,result}],
    runtimeOperations:[{runId,turnId,conversationId,operationId,accessRunId:runId,kind:"discover-materials",capability:"find_materials",status:"complete",receipt,
      steps:[{kind:"service",stepId,state:"received",receipt:{late:false,payload:{batchId:operationId}}}]}]} as unknown as RuntimeRunOperationInventory;
  return {record:structuredClone(record),inventory};
}

test("catalogue rows stay metadata even with an exact service receipt; inaccessible origins cannot be opened", () => {
  const {record, inventory} = fixture();
  assert.equal(checkRecordedBatches(record,inventory).matched,1);
  const rows = evidenceRows(record);
  assert.equal(rows.length,1);
  assert.equal(rows[0].status,"仅目录");
  assert.equal(rows[0].link,undefined);
  assert.equal(rows[0].key,undefined);
  const html = render(<EvidenceList rows={rows} open={()=>assert.fail()} />);
  assert.match(html,/〔1〕/u);
  assert.match(html,/杭州降水/);
  assert.match(html,/2000–2018/);
  assert.match(html,/需申请/);
  assert.doesNotMatch(html,/来源原页|已读摘录|已采用|查看原轮依据|file-17|123456789012|find_materials/);
  assert.equal(publicText("论文 " + runId),"论文");
});

test("wrong step, stale title, changed edition and changed source invalidate a service match", () => {
  const {record,inventory} = fixture();
  const wrong = structuredClone(inventory);
  const operation = wrong.runtimeOperations[0];
  operation.receipt!.stepId = runId;
  operation.steps[0].stepId = runId;
  assert.equal(checkRecordedBatches(record,wrong).matched,0);
  for (const change of [{title:"other"},{source:"other"},{catalogue:{level:"catalogue-metadata",version:"2026"}}]) {
    const copy = structuredClone(inventory);
    Object.assign(copy.operations[0].result!.items[0],change);
    assert.equal(checkRecordedBatches(record,copy).matched,0);
  }
  const previous = structuredClone(record);
  previous.result.runtimeActionReceipts=[];
  assert.equal(checkRecordedBatches(previous,inventory).matched,0);
  assert.equal(serviceEvidence(previous).batches[0].current,false);
});

test("archived material rows keep original citation numbers when filtered or sorted and never invent citations", () => {
  const {record}=fixture();
  record.result.answerNotes!.references!.unshift({kind:"web",url:"https://example.invalid/private",title:"未知网页"});
  const rows = evidenceRows(record);
  assert.equal(rows[0].status,"待核对");
  assert.equal(rows[0].link,undefined);
  assert.equal(filterEvidenceRows(rows,"海纳","数据",true)[0].row.citation,2);
  assert.equal(filterEvidenceRows(rows,"2","全部类型",false)[0].row.citation,2);
  assert.equal(filterEvidenceRows(rows,"降水","网页",false).length,0);
  assert.deepEqual(rows.map(r=>r.citation),[1,2]);
  record.result.answerNotes!.references=[];
  assert.equal(evidenceRows(record)[0].citation,undefined);
  record.result.workspaceDiscoveries=[];
  assert.deepEqual(evidenceRows(record),[]);
});

test("only a validated historical web reading supplies a link and excerpt",()=>{
  const message="已保存摘录。";
  const version=createHash("sha256").update(JSON.stringify([runId,turnId,message])).digest("hex");
  const receipt={operationId,stepId,capability:"research_web" as const,status:"complete" as const};
  const reference={kind:"web" as const,title:"降水记录",url:"https://example.invalid/archive",sourceChannel:"web" as const};
  const savedSource={title:reference.title,url:reference.url,version:"archived-v1",snippet:"",pageExcerpt:"降水发生在夏季。",stage:"page-excerpt" as const};
  const record={id:runId,turnId,conversationId,question:"原文怎么说",updated:1,created:1,
    researchDelivery:{schema:1,version,receipts:[receipt]},result:{message,
      answerNotes:{references:[reference]},answerReferenceFacts:[{sourceRunId:runId,sourceTurnId:turnId,number:1,citationNumber:1,reference,
        savedSource,workspaceWebReceipt:{operationId,stepId}}],
      runtimeActionReceipts:[{...receipt,result:{mode:"read",complete:true,searches:[{engine:"原站读取",query:reference.url,status:"done",kind:"source-read",hits:[savedSource]}]}}],
    }} as unknown as ResearchRecord;
  const [row]=evidenceRows(record);
  assert.equal(row.status,"已读摘录");
  assert.equal(row.detail,savedSource.pageExcerpt);
  assert.equal(row.link,reference.url);
  assert.ok(row.key);
  const changed=structuredClone(record);
  changed.result.answerReferenceFacts![0].workspaceWebReceipt!.stepId=turnId;
  const [unverified]=evidenceRows(changed);
  assert.equal(unverified.status,"待核对");
  assert.equal(unverified.detail,"");
  assert.equal(unverified.link,undefined);
  assert.equal(unverified.key,undefined);
});

test("legacy Haina web envelopes resolve by original item, title and canonical portal URL without granting reads",()=>{
  const {record}=fixture();
  const item=record.result.workspaceDiscoveries![0].items[0];
  item.id="haina:1824995";
  item.source="WXL";
  item.url="https://cn.zero2x.org/data-hub/portal/dataset?id=1824995";
  record.result.answerNotes!.references=[{kind:"web",title:item.title,url:item.url,referenceType:"data"}];
  const rows=evidenceRows(record);
  assert.equal(rows.length,1);
  const row=rows[0];
  assert.equal(row.kind,"数据");
  assert.equal(row.source,"海纳数据枢纽 · WXL");
  assert.equal(row.status,"仅目录");
  assert.match(row.edition!,/需申请/);
  assert.equal(row.key,undefined);
  assert.equal(row.link,undefined);
  assert.equal(row.paper,undefined);
  const mirrored=structuredClone(record);
  mirrored.result.answerNotes!.searches=[{engine:"DataCite",query:"杭州",status:"done",
    hits:[{url:item.url,title:item.title,snippet:"目录检索"}]}];
  const [listing]=evidenceRows(mirrored);
  assert.equal(listing.source,"海纳数据枢纽 · WXL");
  assert.equal(listing.status,"仅目录");
  assert.equal(listing.key,undefined);
  assert.equal(listing.link,undefined);
  const forged=structuredClone(record);
  forged.result.workspaceDiscoveries![0].items[0].id="haina:2";
  assert.equal(evidenceRows(forged)[0].status,"待核对");
  const independent=structuredClone(record);
  independent.result.answerNotes!.references![0].sourceChannel="web";
  assert.equal(evidenceRows(independent)[0].status,"待核对");
});
