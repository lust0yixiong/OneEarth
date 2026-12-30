import assert from "node:assert/strict";
import test from "node:test";
import {setTimeout as delay} from "node:timers/promises";
import {searchSources} from "./web-search";
import type {DiscoveryWebTools} from "./discovery-web-tools";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import type {RuntimeOperation} from "./runtime-operations";
import {readRuntimeActionDecision} from "./runtime-action-executor";
import {decisionRepairHint} from "./runtime-action-adapter-contract";
import {finishAgUi} from "./ag-ui-persistence";
import type {PoolClient} from "pg";
import {repeatedWebSearch,webReadRecovery,webRecoveryMessage} from "./runtime-web-recovery";

const hit={title:"Test source",url:"https://public.example/report",snippet:"Index only"};
const query={web:"ERA5 daily",dataset:"ERA5"};
const never=()=>new Promise<never>(()=>{});
function options(search:DiscoveryWebTools["search"]){
 return {readPages:false,keywordOnly:true,deepseekTools:{search:true,fetch:false},
  tools:{search,fetchPage:never,archiveRead:never,originRead:never,pdfRead:never}};
}
test("fast keyword hit stops slow lanes, deduplicates and ignores late delivery",async()=>{
 const calls:string[]=[],states:string[]=[];
 const controller=new AbortController();
 const stop=setTimeout(()=>controller.abort(),2200);
 let late!:(v:{hits:typeof hit[]})=>void;
 const opts=options(async engine=>{
  calls.push(engine);
  if(engine==="Bing")return {hits:[hit]};
  if(engine==="DataCite")return new Promise(resolve=>{late=resolve;});
  return never();
 });
 try{
  const rows=await searchSources([query,{...query,web:"ERA5  daily"}],controller.signal,
   runs=>states.push(JSON.stringify(runs)),opts);
  assert.deepEqual(calls.sort(),["Bing","DataCite","DeepSeek Search"]);
  assert.deepEqual(rows.find(r=>r.engine==="Bing")?.hits,[hit]);
  assert.equal(rows.filter(r=>r.status==="failed"&&r.diagnostic?.reason==="timeout").length,2);
  const count=states.length;
  late({hits:[hit]});await delay(1);
  assert.equal(states.length,count);
  assert.deepEqual(rows.find(r=>r.engine==="DataCite")?.hits,[]);
  await searchSources([query],controller.signal,()=>{},{...opts,initialRuns:rows});
  assert.equal(calls.length,3);
 }finally{clearTimeout(stop);}
});

test("fallback starts before hanging primaries finish, and parent cancellation is never a partial success",async()=>{
 const calls:string[]=[];
 const opts=options(async engine=>{
  calls.push(engine);
  return engine==="DuckDuckGo"?{hits:[hit]}:never();
 });
 const controller=new AbortController(),stop=setTimeout(()=>controller.abort(),3000);
 try{
  const rows=await searchSources([query],controller.signal,()=>{},opts);
  assert.deepEqual(rows.find(r=>r.engine==="DuckDuckGo")?.hits,[hit]);
  assert.equal(calls.length,4);
  const pending=searchSources([query],controller.signal,()=>{},opts);
  controller.abort();
  await assert.rejects(pending,{name:"AbortError"});
 }finally{clearTimeout(stop);}
});

const receipt:Extract<RuntimeActionReceipt,{capability:"research_web"}>={capability:"research_web",operationId:"op",stepId:"s",status:"complete",
 result:{mode:"read",complete:true,receiptVersion:1,searches:[{kind:"source-read",engine:"原站读取",query:hit.url,
  status:"done",hits:[{...hit,stage:"page-excerpt",readBy:"platform",pageExcerpt:"A saved passage."}]}]}};
test("recovery counts distinct verified reads only and exposes no supplied strings",()=>{
 const recovery=webReadRecovery([receipt,receipt]);
 assert.deepEqual(recovery,{kind:"review-sources",readCount:1});
 assert.match(webRecoveryMessage(recovery)!,/最终答复未通过核验/);
 assert.equal(webRecoveryMessage({kind:"review-sources",readCount:"untrusted"}),undefined);
 assert.equal(decisionRepairHint("__proto__"),"");
 for(const field of ["cancelled","query","status","mode","stage","user","missing"]){
  const r=structuredClone(receipt),run=r.result!.searches[0],h=run.hits[0];
  if(field==="cancelled")r.status="cancelled";
  if(field==="query")run.query="https://public.example/other";
  if(field==="status")run.status="failed";
  if(field==="mode")r.result!.mode="search";
  if(field==="stage")h.stage="search-snippet";
  if(field==="user")h.readBy="user";
  if(field==="missing")delete h.pageExcerpt;
  assert.equal(webReadRecovery([r]),undefined,field);
 }
});

test("AG-UI keeps the failed terminal and carries only a bounded recovery instruction",async()=>{
 const events:unknown[]=[];
 const db={async query(sql:string,args:unknown[]){
  if(sql.includes("INSERT INTO runtime_agui_events"))events.push(args[1]);
  return {rows:sql.startsWith("SELECT thread_id")?[{thread_id:"thread",turn_id:"turn",message_open:false}]:[]};
 }} as unknown as PoolClient;
 const recovery=webReadRecovery([receipt])!;
 await finishAgUi(db,"id","failed",{code:"EXECUTOR_DECISION_INVALID",decisionDiagnostic:{reason:"invalid-shape"},
  runtimeActionOperationHistory:"recorded",runtimeActionRecovery:{...recovery,arbitrary:"not public"},result:{message:"not a success"}});
 assert.deepEqual(events,[{type:"RUN_ERROR",code:"EXECUTOR_DECISION_INVALID",message:webRecoveryMessage(recovery),
  rawEvent:{oneearth:{recovery}}}]);
});

test("only repeated same-session successful searches are suppressed, never reads or retries after failure",()=>{
 const proposal={mode:"search",query:"ERA5 daily"};
 const op={kind:"research-web",status:"complete",input:{researchRevision:2,webResearch:{question:"original",proposal}}} as unknown as RuntimeOperation;
 const prior=structuredClone(receipt);
 prior.result!.mode="search";
 const check=(p:unknown)=>repeatedWebSearch(readRuntimeActionDecision(JSON.stringify({kind:"operations",
  operations:[{action:{capability:"research_web",proposal:p}}]}),true,true),[op],()=>prior,"original",2);
 assert.equal(check(proposal),true);
 assert.equal(check({...proposal,query:"ERA5 monthly"}),false);
 assert.equal(check({mode:"read",sources:[{url:hit.url}]}),false);
 prior.status="failed";assert.equal(check(proposal),false);
});
