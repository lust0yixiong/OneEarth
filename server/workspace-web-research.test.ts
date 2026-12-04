import assert from "node:assert/strict";
import test from "node:test";
import {buildRuntimeWebTargets,confirmedWorkspaceWebFallback,verifyRuntimeWebProposal,workspaceCatalogueFallback,workspaceWebResearchDomain} from "./workspace-web-research";
import {readRuntimeWebResearchProposal} from "../src/domain/runtime-web-research";
import type {RuntimeOperation} from "./runtime-operations";
import {discoverySourceAuthority} from "./discovery-source-authority";
import type {RuntimeActionContext} from "./runtime-action-domain";
import {projectWebSearches,researchFailure} from "./research-receipt-projection";
import {publicRuntimeActionReceipt,runtimeReceiptSummary} from "./runtime-action-public-input";
import {discoveryActionDomain} from "./workspace-discovery-action-domain";
import {discoverySourceAuthorityRevision} from "./research-summary";

const url="https://example.org/field-report.pdf";
const body=(query:string)=>({query}) as NonNullable<RuntimeActionContext["body"]>;
const read={mode:"read" as const,sources:[{url}]};

test("approved public source keeps the original URL and rejects invented targets and excluded web",()=>{
 const question="请读取这个原始网页或PDF "+url;
 const targets=buildRuntimeWebTargets(body(question));
 const sourceOnly=buildRuntimeWebTargets(body("仅依据本报告，不另查："+url));
 assert.equal(sourceOnly?.search,false);
 assert.equal(sourceOnly?.sources[0]?.url,url);
 assert.deepEqual(targets?.sources,[{url,title:"用户给出的公开原站"}]);
 assert.ok(verifyRuntimeWebProposal(read,targets,question));
 assert.equal(verifyRuntimeWebProposal({mode:"read",sources:[{url:"https://example.org/unmentioned.pdf"}]},targets,question),false);
 assert.equal(verifyRuntimeWebProposal({mode:"read",sources:[{url:"http://127.0.0.1/internal"}]},targets,question),false);
 assert.equal(readRuntimeWebResearchProposal({mode:"read",sources:[{url,bearer:"invented"}]}),undefined);
 assert.equal(readRuntimeWebResearchProposal({mode:"read",sources:[{url,locators:[{kind:"page",page:-1}]}]}),undefined);
 assert.equal(buildRuntimeWebTargets(body("只用论文库，不用公开网页："+url)),undefined);
});

test("conditional web tools require a confirmed fallback while web-first and preferred remain available",()=>{
 const question="先查海纳，找不到再查网络。原发布地址 "+url;
 const search={mode:"search" as const,query:"example publication"};
 const legacyTargets={search:true,sources:[{url,title:"Previously offered"}]};
 assert.deepEqual(buildRuntimeWebTargets(body(question)),{search:false,sources:[]});
 assert.equal(verifyRuntimeWebProposal(search,legacyTargets,question),false);
 assert.equal(verifyRuntimeWebProposal(read,legacyTargets,question),false);
 const confirmed=buildRuntimeWebTargets(body(question),[],true);
 assert.equal(verifyRuntimeWebProposal(search,confirmed,question),true);
 assert.equal(verifyRuntimeWebProposal(read,confirmed,question),true);
 for(const open of ["先查网络，找不到再查海纳。","优先查海纳。","请查公开气候资料。"]){
  assert.equal(verifyRuntimeWebProposal(search,buildRuntimeWebTargets(body(open)),open),true);
 }
});

test("verified original web receipt separates an actual excerpt from a bare search snippet",()=>{
 const receipt=workspaceWebResearchDomain().receipt({
  kind:"research-web",operationId:"fixture-op",currentStepId:"fixture-step",status:"complete",
  input:{webResearch:{proposal:read}},
  result:{webResearch:{mode:"read",complete:true,searches:[{engine:"PDF 原文",query:url,requestUrl:url,status:"done",hits:[
   {url,title:"PDF fixture",snippet:"metadata",stage:"pdf-excerpt",pageExcerpt:"Content from the original physical page."},
   {url:"https://example.org/only-link",title:"Bare link",snippet:"indexed",stage:"pdf-excerpt"},
   {url:"http://127.0.0.1/invalid",title:"No public source",snippet:"never expose"},
  ]}]}},
 } as never);
 assert.equal(receipt?.capability,"research_web");
 if(receipt?.capability!=="research_web")throw Error("wrong receipt capability");
 assert.deepEqual(receipt.result?.searches[0].hits.map(({stage,pageExcerpt})=>[stage,pageExcerpt]),[
  ["pdf-excerpt","Content from the original physical page."],["search-snippet",undefined],
 ]);
});

test("web receipts preserve zero and failed runs beyond the display hit budget without disclosing transport errors",()=>{
 const {searches,truncated}=projectWebSearches([
  {engine:"DataCite",query:"weather archive",status:"done",hits:Array.from({length:25},(_,index)=>({url:`https://example.org/source-${index}`,title:"Public entry",snippet:"Indexed result"}))},
  {engine:"DuckDuckGo",query:"weather archive",status:"done",hits:[]},
  {engine:"Bing",query:"weather archive",status:"failed",hits:[],error:"ISOLATED_EGRESS_DENIED device path and upstream response are not public"},
 ]);
 assert.equal(truncated,true);
 assert.deepEqual(searches.map(({kind,status,resultCount,hits,truncated})=>[kind,status,resultCount,hits.length,truncated]),[
  ["search","done",25,24,true],["search","done",0,0,undefined],["search","failed",0,0,undefined],
 ]);
 const receipt=publicRuntimeActionReceipt({capability:"research_web",operationId:"original-op",stepId:"original-step",status:"failed",
  result:{mode:"search",receiptVersion:1,searches,complete:false,truncated:true}});
 assert.doesNotMatch(JSON.stringify(receipt),/device path|upstream response/);
 assert.deepEqual(runtimeReceiptSummary(receipt,1).facts?.runs,[...searches.map(({kind,engine,status,resultCount,truncated,diagnostic})=>({kind,engine,status,resultCount,truncated,diagnostic}))]);
 assert.deepEqual(searches[2].diagnostic,{stage:"search",reason:"egress-denied"});
 assert.deepEqual(researchFailure("source-read",Object.assign(Error("private HTTP failure"),{status:429})),{stage:"source-read",reason:"rate-limited",httpStatus:429});
 assert.equal(runtimeReceiptSummary({...receipt,capability:"research_web",result:{mode:"search",searches:[],complete:false}}).facts?.runCoverage,"unknown");
});

test("read receipts preserve verified section locators and mark candidate-only or clipped evidence",()=>{
 const {searches}=projectWebSearches([{engine:"PDF 原文",query:url,status:"partial",hits:[
  {url,title:"Field methods",snippet:"Metadata",stage:"pdf-excerpt",pageExcerpt:"A".repeat(8500),locatorResults:[
   {kind:"table",value:"4",status:"found",excerpt:"Field flag values."},
   {kind:"section",value:"Time system",status:"not_found"},
  ]},
  {url:"https://example.org/snippet",title:"Indexed summary",snippet:"Search candidate",stage:"search-snippet",
   pageExcerpt:"Unverified text",locatorResults:[{kind:"table",value:"7",status:"found",excerpt:"Unverified field"}]},
 ]}]);
 assert.deepEqual(searches[0].diagnostic,{stage:"source-read",reason:"locations-incomplete"});
 assert.equal(searches[0].resultCount,1);
 assert.equal(searches[0].hits[0].locatorResults?.[0].excerpt,"Field flag values.");
 assert.equal(searches[0].hits[0].previousSourceExcerptLength,8500);
 assert.equal(searches[0].hits[1].locatorResults,undefined);
 assert.equal(searches[0].hits[1].pageExcerpt,undefined);
 const repeat=projectWebSearches(searches);
 assert.deepEqual(repeat.searches,searches,"the saved projection can be read again without losing the original crop fact");
});

test("unversioned web receipts retain the exact legacy phase projection on reread",()=>{
 const hit={url,title:"Pinned original PDF",snippet:"metadata",stage:"pdf-excerpt",pageExcerpt:"Confirmed text.",
  readBy:"platform",discoveredBy:"assistant",previousRead:true,version:"v3",
  locatorResults:[{kind:"table",value:"3",status:"not_found"}]};
 const oldResult={mode:"read",searches:[{engine:"PDF 原文",query:url,status:"done",hits:[hit],requestUrl:url}],complete:true};
 const operation={kind:"research-web",operationId:"old",checkpoint:{stepId:"original-step"},status:"complete",
  input:{webResearch:{proposal:read}},result:{webResearch:JSON.parse(JSON.stringify(oldResult))}};
 const receipt=workspaceWebResearchDomain().receipt(operation as never);
 assert.deepEqual(receipt,{capability:"research_web",operationId:"old",stepId:"original-step",status:"complete",result:oldResult});
});

test("reported search attempts and distinct engines have different receipt-level counts",()=>{
 const searches=(["Bing","DataCite","DuckDuckGo","Bing","DataCite","DuckDuckGo"] as const).map(engine=>({
  engine,query:"station metadata",status:"failed" as const,kind:"search" as const,hits:[],resultCount:0,
  diagnostic:{stage:"search" as const,reason:"egress-denied" as const}}));
 const receipt={operationId:"op",stepId:"step",capability:"research_web" as const,status:"complete" as const,
  result:{receiptVersion:1 as const,mode:"search" as const,searches,complete:false}};
 assert.deepEqual(runtimeReceiptSummary(receipt,1,true).facts?.searchCounts,{recordedAttempts:6,distinctEngines:3,
  engines:[{engine:"Bing",attempts:2},{engine:"DataCite",attempts:2},{engine:"DuckDuckGo",attempts:2}]});
 assert.equal(runtimeReceiptSummary(receipt,1).facts?.searchCounts,undefined);
});


test("inherited channel scope applies to both direct web admission and refreshed targets",()=>{
 const question="继续核对已发现的资料。";
 const onlyCatalogue={mode:"restricted",sources:["haina"]} as const;
 const excluded={mode:onlyCatalogue.mode,sources:[...onlyCatalogue.sources]};
 const search={mode:"search",query:"温度记录"} as const;
 assert.ok(buildRuntimeWebTargets(body(question))?.search);
 assert.equal(buildRuntimeWebTargets(body(question),[],false,excluded),undefined);
 assert.equal(verifyRuntimeWebProposal(search,buildRuntimeWebTargets(body(question)),question,excluded),false);
 const fallback={mode:"restricted",sources:["haina","web"],fallback:"no_match"} as const;
 const gated={mode:fallback.mode,sources:[...fallback.sources],fallback:fallback.fallback};
 assert.deepEqual(buildRuntimeWebTargets(body(question),[],false,gated),{search:false,sources:[]});
 assert.equal(verifyRuntimeWebProposal(search,buildRuntimeWebTargets(body(question),[],true,gated),question,gated),true);
});


test("an inherited no-match fallback requires zero hits for the exact original delegated question",()=>{
 const original="先查海纳的全国湿度记录，找不到再查公开网络。";
 const question="继续核对各地湿度记录。";
 const authority=discoverySourceAuthority(question,[],discoverySourceAuthority(original));
 const runId="11111111-1111-4111-8111-111111111111",turnId="22222222-2222-4222-8222-222222222222";
 const operationId="33333333-3333-4333-8333-333333333333",conversationId="44444444-4444-4444-8444-444444444444";
 const context={body:body(question),conversationId,frozen:{researchRevision:0},
  executorBinding:{originRunId:runId,originTurnId:turnId,sessionId:runId,discoverySourceAuthority:authority}} as RuntimeActionContext;
 const narrower="只核甲站的一份数据说明。";
 const operation:RuntimeOperation={type:"workspace-operation",kind:"discover-materials",status:"complete",operationId,runId,turnId,conversationId,
  input:{query:narrower,delegationQuery:narrower,sourceAuthority:authority,executorSessionId:runId,executorCycle:0,researchRevision:0},
  result:{result:{batchId:operationId,query:narrower,items:[],complete:false,receiptVersion:1,
   channels:[{source:"海纳专区检索",status:"done",count:0},{source:"网络检索",status:"failed",count:0}]}}};
 assert.equal(confirmedWorkspaceWebFallback(context,[operation],1),false);
 const verified={...operation,input:{...operation.input,delegationQuery:original}};
 assert.equal(confirmedWorkspaceWebFallback(context,[verified],1),true);
 const hitId="55555555-5555-4555-8555-555555555555";
 const hit={...verified,operationId:hitId,result:{result:{...verified.result?.result as object,batchId:hitId,
  channels:[{source:"海纳专区检索",status:"partial",count:1}]}}};
 for(const order of [[verified,hit],[hit,verified]])
  assert.equal(confirmedWorkspaceWebFallback(context,order,1),false);
});

test("a later zero cannot open a directory fallback after the same web scope already returned a candidate",()=>{
 const question="先查网络，找不到再查海纳。";
 const runId="11111111-1111-4111-8111-111111111111",turnId="22222222-2222-4222-8222-222222222222";
 const conversationId="44444444-4444-4444-8444-444444444444";
 const context={body:body(question),conversationId,accessHash:"fixture",frozen:{researchRevision:0},
  executorBinding:{originRunId:runId,originTurnId:turnId,sessionId:runId}} as RuntimeActionContext;
 const make=(operationId:string,count:number):RuntimeOperation=>({
  type:"workspace-operation",kind:"research-web",status:"complete",operationId,runId,turnId,conversationId,
  input:{accessHash:context.accessHash,researchRevision:0,executorSessionId:runId,executorCycle:0,
   webResearch:{searchScope:"web",question,proposal:{mode:"search",query:"temperature data"}}},
  result:{webResearch:{mode:"search",complete:true,receiptVersion:1,channels:[{source:"网络检索",status:"done",count}],
   searches:[{engine:"Bing",kind:"search",status:"done",resultCount:count,query:"temperature data",
    hits:count?[{title:"Data",url:"https://example.org/record",snippet:"Catalogue entry"}]:[]}]}}
 });
 const zero=make("33333333-3333-4333-8333-333333333333",0);
 const hit=make("55555555-5555-4555-8555-555555555555",1);
 assert.equal(workspaceCatalogueFallback(context,[zero],1),zero.operationId);
 for(const order of [[zero,hit],[hit,zero]])assert.equal(workspaceCatalogueFallback(context,order,1),undefined);
});

test("directory fallback carries the original inherited web-first question",async()=>{
 const original="优先查公开网络的湿度观测数据。",question="继续查各地湿度记录。";
 const authority=discoverySourceAuthority(question,[],discoverySourceAuthority(original));
 const context={body:body(question),frozen:{researchRevision:0},catalogueFallbackAfterWeb:"original-web-operation",
  executorBinding:{adapter:{revision:discoverySourceAuthorityRevision},capabilities:["find_materials","research_web"],discoverySourceAuthority:authority}} as RuntimeActionContext;
 const prepared=await discoveryActionDomain.prepare(null as never,context,{capability:"find_materials",query:"补查湿度观测目录。"});
 assert.equal(prepared.input.delegationQuery,original);
 assert.equal(prepared.input.catalogueFallbackAfterWeb,context.catalogueFallbackAfterWeb);
});
