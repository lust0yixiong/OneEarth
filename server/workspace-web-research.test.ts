import assert from "node:assert/strict";
import test from "node:test";
import {buildRuntimeWebTargets,verifyRuntimeWebProposal,workspaceWebResearchDomain} from "./workspace-web-research";
import {readRuntimeWebResearchProposal} from "../src/domain/runtime-web-research";
import type {RuntimeActionContext} from "./runtime-action-domain";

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
