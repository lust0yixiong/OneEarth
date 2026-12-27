import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {GridWatermark} from "../components/GridWatermark";
import test from "node:test";
import assert from "node:assert/strict";
import {setTimeout as delay} from "node:timers/promises";
import {derivePaperProjectionWatermark as derive, type PaperProjectionWatermarkInput} from "./paper-projection-watermark";
import {createCoverageClient} from "../globe/coverage-client";
import {CoverageUnavailable, coverageStatus, readCoverageBody, readCoverageRevision, refreshCoverageClients} from "./coverage-freshness";
import {attachCoverageScope, waitForBoundCoverage} from "./coverage-attachment";
import {prepareResearchRange} from "./research-range";
import {emptyFilters, gridSpec} from "./spatial";
import type {CandidateSet,Selection} from "./types";

const revision="a".repeat(64), next="b".repeat(64), at="2026-12-13T12:00:00Z";
const g0={generation:"G0",revision:"public-A",publishedCount:2,versionCount:2};
const g1={generation:"G1",revision:"public-B",publishedCount:252,versionCount:253};
const g2={...g1,generation:"G2",versionCount:254};
const common={local:{...g0,committedAt:at},upstream:{...g0,observedAt:at},coverageRevision:revision,
  upstreamReachable:true,inFlight:false,lastAttemptAt:at,lastVerifiedAt:at,lastSyncedAt:at,lastError:null};
function mark(overrides:Partial<PaperProjectionWatermarkInput>={}) {
  return derive({...common,...overrides});
}
const current=mark(), lag=mark({upstream:{...g1,observedAt:at},
  lastError:{code:"PROJECTION_PAGE_FAILED",stage:"page",at}});
const history=mark({coverageRevision:next,local:{...g1,committedAt:at},upstream:{...g2,observedAt:at}});
const offline=mark({local:{...g0,committedAt:null},upstream:null,upstreamReachable:false,
  lastError:{code:"DISCOVERY_UNREACHABLE",stage:"head",at}});
const selection:Selection={id:"82309ffffffffff",point:[121.47,31.23],grid:gridSpec("h3",2)};
const filters=emptyFilters(),signal=new AbortController().signal;
const scope={selection,filters,caseId:null,layer:"all",metric:"products",candidateCount:null,candidateIdentity:null};
const id="12345678-1234-4321-8765-123456789012";
const ok={id,revision,scope,ready:[selection.id],cells:[],pending:0,watermark:current};
const bind=(rev=revision,batch:CandidateSet|null=null)=>attachCoverageScope(filters,batch,selection,rev,signal);
async function respond(body:unknown,status=200) {
  return Response.json(body,{status});
}
async function until(done:()=>boolean) {
  for(let n=0;n<200&&!done();n++)await delay(5);
  assert.ok(done());
}

test("AC-01 no local generation or unavailable coverage never yields a count",async()=>{
  const cold=mark({local:null,upstream:null,upstreamReachable:false});
  const client=createCoverageClient(()=>{},async()=>respond({watermark:cold},503));
  const read=()=>client.read(selection.grid,[selection.id],filters,null,0);
  try {
    read();await until(()=>!!read().error);
    assert.match(read().error,/覆盖未知/);
    assert.equal(read().ready.size,0);
    assert.equal(read().cells.size,0);
  }finally{client.dispose();}
});

test("AC-02/03/05/07 unchanged revision is rechecked without refetching ready local counts",async()=>{
  let watermark=current,updates=0,cellReads=0,fail=false;
  const client=createCoverageClient(()=>updates++,async url=>{
    if(String(url).endsWith("/revision"))return fail?respond({watermark},503):respond({revision,watermark});
    if(String(url).endsWith("/scopes"))return respond({id,revision,watermark});
    cellReads++;
    return respond({revision,watermark,ready:["positive","zero"],cells:[["positive",2]],pending:0});
  });
  const read=()=>client.read(selection.grid,["positive","zero"],filters,null,0);
  async function refresh(){
    const previous=updates;
    refreshCoverageClients();await until(()=>updates>previous);
    return read();
  }
  try {
    read();await until(()=>updates>0);
    assert.equal(read().notice,"");
    assert.equal(read().canReportEmpty,true);
    watermark=lag;
    assert.match((await refresh()).notice,/尚未同步/);
    assert.equal(read().cells.get("positive"),2);
    assert.equal(read().ready.has("zero"),true);
    watermark=offline;
    assert.match((await refresh()).notice,/未知/);
    watermark=current;
    assert.equal((await refresh()).notice,"");
    assert.equal(cellReads,1);
    fail=true;
    assert.equal((await refresh()).ready.size,0);
    assert.equal(read().cells.size,0);
  }finally{client.dispose();}
});

test("AC-03/04/07/08 every current-catalogue response independently gates a new action",async t=>{
  let payload:unknown=ok;
  t.mock.method(globalThis,"fetch",async()=>respond(payload));
  const accepted=await bind();
  await waitForBoundCoverage(accepted.coverageScope,selection,signal);
  const changed=mark({upstream:null,upstreamReachable:false,lastError:{code:"CATALOG_GENERATION_CHANGED",stage:"page",at}});
  const mismatch=mark({lastError:{code:"GENERATION_HEAD_MISMATCH",stage:"validate",at}});
  for(const watermark of [lag,changed,mismatch,offline,undefined,null,{...current,version:2},
      {...current,coverageRevision:next},{...current,schema:"bad"},
      {...current,upstream:{...g1,observedAt:at}},{...current,syncState:{toString:0}}]) {
    payload={...ok,watermark};
    assert.equal(coverageStatus(payload).current,false);
    await assert.rejects(readCoverageRevision(signal,false),/本地目录/);
    await assert.rejects(bind(),/本地目录/);
    await assert.rejects(waitForBoundCoverage(accepted.coverageScope,selection,signal),/本地目录/);
  }
});

test("AC-05/06 newly published head and history-only lag allow current public actions",async t=>{
  const caughtUp=mark({local:{...g1,committedAt:at},upstream:{...g1,observedAt:at},coverageRevision:next});
  let payload={...ok,revision:next,watermark:caughtUp};
  t.mock.method(globalThis,"fetch",async()=>respond(payload));
  await assert.rejects(bind(),/已更新/);
  assert.equal(coverageStatus(payload).notice,"");
  payload={...payload,watermark:history};
  assert.match(coverageStatus(payload).notice,/历史版本/);
  const rev=await readCoverageRevision(signal,false);
  const bound=await bind(rev);
  await waitForBoundCoverage(bound.coverageScope,selection,signal);
  payload={...payload,watermark:{...history,upstream:{...g2,publishedCount:251,observedAt:at}}};
  await assert.rejects(bind(next));
});

test("AC-06/07 a verified historical batch survives public lag, missing sources stay unknown",async t=>{
  const batch:CandidateSet={ids:["old"],title:"archive",filters,selection,caseId:null,layer:"all",gridSystem:"h3",
    camera:{center:selection.point,zoom:1,reason:"history"}};
  const saved={...ok,watermark:offline,scope:{...scope,candidateCount:1,candidateIdentity:"d".repeat(64)}};
  t.mock.method(globalThis,"fetch",async()=>respond(saved));
  assert.equal((await bind(revision,batch)).coverageScope.summary.candidateCount,1);
  await assert.rejects(readCoverageBody(await respond({code:"coverage_inputs_unavailable",watermark:history,revision:next},503)),/原批次/);
});

test("AC-03/08 read-only admission and local ready zero remain available with a notice",async()=>{
  for(const watermark of [lag,offline,undefined,{...current,version:2},{...current,coverageRevision:next}]){
    const calls:string[]=[];
    let updates=0;
    const client=createCoverageClient(()=>updates++,async url=>{
      calls.push(String(url));
      return respond({...ok,watermark});
    });
    const read=()=>client.read(selection.grid,[selection.id],filters,null,0);
    try{
      read();
      await until(()=>updates>0);
      const frame=read();
      assert.deepEqual(calls,["/api/coverage/scopes","/api/coverage/cells"]);
      assert.equal(frame.error,"");
      assert.equal(frame.canReportEmpty,false);
      assert.match(frame.notice,/本地目录/);
      assert.ok(frame.ready.has(selection.id));
      assert.ok(!frame.cells.has(selection.id));
    }finally{client.dispose();}
  }
});

test("same-revision stale flight recheck fails after an initially ready cell",async t=>{
  let payload:unknown=ok;
  t.mock.method(globalThis,"fetch",async()=>respond(payload));
  const original=await bind();
  const retry=()=>waitForBoundCoverage(original.coverageScope,original.selection,signal);
  await retry();
  payload={...ok,watermark:lag};
  await assert.rejects(retry(),/尚未同步/);
  payload={...ok,scope:{...scope,selection:{...selection,point:[121.48,31.23]}}};
  await assert.rejects(retry(),/未确认/);
});

test("a poll during an in-flight read is not lost when its revision stays fixed",async()=>{
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  let reads=0,updates=0;
  const client=createCoverageClient(()=>updates++,async url=>{
    if(String(url).endsWith("/cells")){reads++;await pending;}
    return respond({...ok,watermark:String(url).endsWith("/revision")?lag:current});
  });
  const read=()=>client.read(selection.grid,[selection.id],filters,null,0);
  try{
    read();await until(()=>reads===1);
    refreshCoverageClients();release();
    await until(()=>updates===2);
    assert.match(read().notice,/尚未同步/);
    assert.equal(reads,1);
  }finally{release();client.dispose();}
});

test("AC-06 history lag keeps the ready public zero and archive rechecks its exact handle",async t=>{
  const client=createCoverageClient(()=>{},async()=>respond({...ok,revision:next,watermark:history}));
  const read=()=>client.read(selection.grid,[selection.id],filters,null,0);
  try {
    read();await until(()=>read().ready.has(selection.id));
    assert.equal(read().canReportEmpty,true);
    assert.match(read().notice,/历史版本/);
  }finally{client.dispose();}
  const archived={...scope,layer:"all" as const,metric:"products" as const,
    candidateCount:1,candidateIdentity:"d".repeat(64)};
  const range={kind:"grid" as const,place:"上海",conditionRevision:1,selection,coverageScope:{id,revision,summary:archived}};
  const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
    calls.push(url);
    assert.equal(JSON.parse(String(init.body)).id,id);
    return respond({...ok,scope:archived,watermark:offline});
  });
  assert.equal(await prepareResearchRange({scope:range},signal),range);
  assert.deepEqual(calls,["/api/coverage/cells"]);
});

function renderWatermark(watermark: Parameters<typeof GridWatermark>[0]["watermark"], historical=false) {
  return renderToStaticMarkup(createElement(GridWatermark,{watermark,historical}));
}

test("grid details expose both generations and the validated catalogue state, including current",()=>{
  for (const watermark of [current,lag,history,offline]) {
    const html=renderWatermark(coverageStatus({revision:watermark.coverageRevision,watermark}).watermark);
    assert.ok(html.includes("<summary>目录水位"));
    for (const field of ["syncState","lagKind","freshness"] as const)
      assert.ok(html.includes(field+" "+watermark[field]));
    assert.ok(html.includes("本地代 "+watermark.local!.generation));
    assert.ok(html.includes("上游代 "+(watermark.upstream?.generation??"未知")));
    assert.ok(html.includes("lastError "+(watermark.lastError?.code??"无")));
  }
  assert.match(renderWatermark(current,true),/历史批次 · 读取时水位/);
});

test("grid details distinguish loading from missing, incompatible or misbound watermarks",()=>{
  assert.match(renderWatermark(undefined),/核对中/);
  for (const body of [{revision},{revision,watermark:{...current,version:2}},
    {revision:next,watermark:current},{revision,watermark:{...lag,lastError:{...lag.lastError,code:"raw-message"}}}]) {
    const html=renderWatermark(coverageStatus(body).watermark);
    assert.match(html,/本地代 未知 · 上游代 未知/);
    assert.match(html,/lastError 未知/);
    assert.doesNotMatch(html,/raw-message|G0|已同步|核对中|0 种/);
  }
});

test("grid details retain only a validated error category on cold 503",async()=>{
  const cold=mark({local:null,upstream:null,upstreamReachable:false,lastError:offline.lastError});
  await assert.rejects(readCoverageBody(await respond({watermark:cold,error:"private-message"},503)),error=>{
    assert.ok(error instanceof CoverageUnavailable);
    const html=renderWatermark(error.watermark);
    assert.match(html,/syncState unavailable/);
    assert.match(html,/lastError DISCOVERY_UNREACHABLE/);
    assert.doesNotMatch(html,/private-message|0 种/);
    return true;
  });
});

test("11 archived zero retains its handle, rejects a null retry and mismatched same-revision summaries", async t => {
  const batch: CandidateSet = { ids: [], title: "empty", filters, selection, caseId: null, layer: "all", gridSystem: "h3",
    camera: { center: selection.point, zoom: 1, reason: "restored" } };
  const empty = { ...scope, layer: "all" as const, metric: "products" as const, candidateCount: 0, candidateIdentity: "d".repeat(64) };
  const range = { kind: "grid" as const, place: "上海", conditionRevision: 1, selection,
    coverageScope: { id, revision, summary: empty } };
  let returned: unknown = empty;
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls.push(url);
    const input = JSON.parse(String(init.body));
    if (url.endsWith("/scopes")) assert.deepEqual(input.batch.ids, []);
    else assert.deepEqual([input.id, input.revision, input.cells], [id, revision, [selection.id]]);
    return respond({ ...ok, scope: returned });
  });
  await assert.rejects(prepareResearchRange({ scope: range, batch: null }, signal));
  assert.equal(calls.length, 0);
  const restored = await prepareResearchRange({ scope: range, batch }, signal);
  await waitForBoundCoverage(restored.coverageScope, selection, signal);
  assert.equal(await prepareResearchRange({ scope: range }, signal), range);
  assert.deepEqual(calls, ["/api/coverage/scopes", "/api/coverage/cells", "/api/coverage/cells"]);
  for (returned of [scope, { ...empty, candidateIdentity: next }, { ...empty, candidateCount: 1 }, { ...empty, metric: "scenes" }]) {
    await assert.rejects(prepareResearchRange({ scope: range }, signal));
    await assert.rejects(waitForBoundCoverage(restored.coverageScope, selection, signal));
  }
});
