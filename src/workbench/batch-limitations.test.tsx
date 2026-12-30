import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {registerHooks} from "node:module";
import {renderToStaticMarkup} from "react-dom/server";
import type {ResearchRecord} from "../domain/runtime-client";
import {accountSignal} from "../domain/account-runtime";
import {serviceEvidence} from "./evidence-check";

// Render the same panel as the workbench, omitting styles in Node.
async function loadPanel() {
  const styles=registerHooks({load(url,context,next){
    if(url.endsWith("/service-receipts.css"))return {format:"module",source:"export default {};",shortCircuit:true};
    return next(url,context);
  }});
  try{return (await import("./service-receipts")).ServiceReceipts;}
  finally{styles.deregister();}
}
const early="仅检索题录，未检出不能说明相关观测不存在。";
const late="仅收录北区冬季观测，未核对原始文件。";
function sample(){
  const batches=[undefined,early,late].map((limitation,i)=>({
    operationId:randomUUID(),batchId:randomUUID(),query:"查找公开结果",receiptVersion:1 as const,
    items:i===2?[{id:"item",title:"冬季观测",source:"目录",kind:"dataset" as const}]:[],
    complete:i!==1,...(limitation?{limitation}:{})
  }));
  const {operationId,...result}=batches[2];
  return {id:randomUUID(),turnId:randomUUID(),conversationId:randomUUID(),question:"查询资料",created:1,updated:2,
    result:{message:"已整理目录条目。",workspaceDiscoveries:batches,runtimeActionReceipts:[
      {operationId,stepId:randomUUID(),capability:"find_materials",status:"complete",result}
    ]}} satisfies ResearchRecord;
}
test("a saved empty batch keeps its own limitation before the current batch without renumbering",async()=>{
  const Panel=await loadPanel(),record=sample(),before=structuredClone(record);
  for(const view of [record,JSON.parse(JSON.stringify(record))]){
    const html=renderToStaticMarkup(<Panel record={view} />);
    const notes=html.split("<details")[0].replace(/<[^>]*>/gu," ").replace(/\s+/gu," ");
    assert(notes.includes("已存批次 2 "+early));
    assert(notes.includes("本轮检索 3 "+late));
    assert(notes.indexOf(early)<notes.indexOf(late));
    assert(!notes.includes("已存批次 1 "));
    assert.match(html,/本批次结果不完整/u);
    assert.equal(serviceEvidence(view).expectedBatches,1);
  }
  assert.deepEqual(record,before);
});

test("batch limitations are plain text and cannot expose internal ids or add links",async()=>{
  const Panel=await loadPanel(),record=sample();
  const marker=randomUUID();
  record.result.workspaceDiscoveries[1].limitation="仅索引 "+marker+" <a>提示</a>";
  const html=renderToStaticMarkup(<Panel record={record} />);
  assert(!html.includes(marker));
  assert(html.includes("&lt;a&gt;提示&lt;/a&gt;"));
  assert(!html.includes("<a>提示"));
});

test("a restricted observation or ended account cannot expose the saved batch note",async t=>{
  const Panel=await loadPanel(),record=sample();
  const restricted:ResearchRecord={...record,result:{...record.result,observationView:"restricted"}};
  assert(!renderToStaticMarkup(<Panel record={restricted} />).includes(early));
  t.mock.getter(accountSignal,"aborted",()=>true);
  assert(!renderToStaticMarkup(<Panel record={record} />).includes(early));
});

test("an incomplete saved search stays with its own note, not the current receipt",async()=>{
  const Panel=await loadPanel(),record=sample();
  for(const view of [record,JSON.parse(JSON.stringify(record))]){
    const html=renderToStaticMarkup(<Panel record={view} />);
    const status=html.match(/role="status"[^>]*>(.*?)<\/div>/u)?.[1];
    assert(status&&status.includes("正在核对"));
    assert(!status.includes("资料部分返回"));
    const notes=html.split("<details")[0].replace(/<[^>]*>/gu," ").replace(/\s+/gu," ");
    assert(notes.includes("已存批次 2 "+early+" · 本批次结果不完整"));
    assert(notes.includes("本轮检索 3 "+late));
  }
});

test("a truncated saved batch without a note stays visible beside an independently partial current batch",async t=>{
  const Panel=await loadPanel(),record=sample();
  const [old,other,latest]=record.result.workspaceDiscoveries;
  Object.assign(old,{truncated:true});
  other.complete=true;
  latest.complete=false;
  record.result.runtimeActionReceipts[0].result.complete=false;
  const reopened=JSON.parse(JSON.stringify(record));
  const html=renderToStaticMarkup(<Panel record={reopened} />).split("<details")[0];
  assert(html.match(/role="status"[^>]*>(.*?)<\/div>/u)?.[1].includes("资料部分返回"));
  const notes=html.replace(/<[^>]*>/gu," ").replace(/\s+/gu," ");
  assert(notes.includes("已存批次 1 本批次结果不完整"));
  assert.equal(notes.match(/本批次结果不完整/gu)?.length,1);
  const restricted:ResearchRecord={...record,result:{...record.result,observationView:"restricted"}};
  assert(!renderToStaticMarkup(<Panel record={restricted} />).split("<details")[0].includes("已存批次 1"));
  t.mock.getter(accountSignal,"aborted",()=>true);
  assert(!renderToStaticMarkup(<Panel record={record} />).split("<details")[0].includes("已存批次 1"));
});

test("unmatched or unfinished operations cannot turn saved warnings into a verified current batch",async()=>{
  const Panel=await loadPanel();
  for(const mode of ["mismatched","unfinished"]){
    const record=sample();
    // The original action still describes a complete result. This saved copy does not.
    record.result.workspaceDiscoveries[2].complete=false;
    if(mode==="unfinished")Object.assign(record.result.runtimeActionReceipts[0],{status:"running"});
    const reopened=JSON.parse(JSON.stringify(record));
    const evidence=serviceEvidence(reopened);
    assert.equal(evidence.batches[2].current,false);
    assert.equal(evidence.expectedBatches,mode==="mismatched"?1:0);
    const html=renderToStaticMarkup(<Panel record={reopened} />).split("<details")[0];
    assert(!html.includes("服务回执已核对"));
    assert(!html.includes("本轮检索"));
    assert(!html.includes("资料部分返回"));
    assert(html.replace(/<[^>]*>/gu," ").replace(/\s+/gu," ").includes("已存批次 3 "+late+" · 本批次结果不完整"));
  }
});

test("hiding batch notes preserves the existing general warning without a batch identity",async t=>{
  const Panel=await loadPanel(),record=sample();
  const verify=(view:ResearchRecord)=>{
    const html=renderToStaticMarkup(<Panel record={view} />).split("<details")[0];
    assert(html.includes("有资料批次未完整返回。"));
    assert(!html.includes(early)&&!html.includes(late)&&!html.includes("已存批次"));
    assert(!html.includes("资料部分返回"));
  };
  verify({...record,result:{...record.result,observationView:"restricted"}});
  t.mock.getter(accountSignal,"aborted",()=>true);
  verify(record);
  record.result.workspaceDiscoveries[1].complete=true;
  assert(!renderToStaticMarkup(<Panel record={record} />).includes("有资料批次未完整返回。"));
});
