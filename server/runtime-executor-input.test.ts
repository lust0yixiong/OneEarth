import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import test from "node:test";
import {verifyRuntimeExecutorSelectedContext,validateRuntimeExecutorInputs,runtimeExecutorInputKinds} from "./runtime-executor-input";
import {buildCatalogueQueryTargets} from "./runtime-action-factory";
import {AgUiInputError} from "./ag-ui-input";
import {emptyFilters,cellAt,gridSpec} from "../src/domain/spatial";
import {localLayerObservationRevisions,layerObservationSources} from "../src/domain/layer-observations";
import {caseObservationUrl} from "../src/domain/case-observations";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {ResearchRangeScope} from "../src/domain/research-range";
import type {spatialCoverageClient} from "./spatial-coverage-client";
function body():RuntimeTurnInput{return {query:"说明原观测",conversationId:randomUUID(),turnId:randomUUID(),history:[],config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},context:{filters:emptyFilters(),selection:null,citation:null,gridSystem:"h3",caseId:null,layer:"all",camera:{center:[0,0],zoom:1,reason:"测试"}}};}
function range():ResearchRangeScope{
 const grid=gridSpec("h3",2),point:[number,number]=[120,30],selection={grid,id:cellAt(point,grid),point};
 return {kind:"grid",selection,place:"测试网格",conditionRevision:3,coverageScope:{id:randomUUID(),revision:"a".repeat(64),summary:{selection,filters:emptyFilters(),caseId:null,layer:"all",candidateCount:null,candidateIdentity:null,metric:"products"}}};
}
const errorCode=(code:string)=>(error:unknown)=>error instanceof AgUiInputError&&error.status===422&&error.code===code;
test("only server-resolved observations enter executor input; unavailable claims fail before dispatch",async()=>{
 const b=body(),id="us7000test",snapshotId=randomUUID(),observedAt=1700000000000;
 b.context.caseObservationRef={kind:"usgs-earthquake",id,snapshotId,observedAt};
 await assert.rejects(verifyRuntimeExecutorSelectedContext(b,{researchRevision:0}),errorCode("EXECUTOR_INPUT_AUTHORITY_UNCONFIRMED"));
 await assert.rejects(verifyRuntimeExecutorSelectedContext(b,{researchRevision:0,caseObservation:{kind:"usgs-earthquake",status:"unavailable"}}),errorCode("EXECUTOR_CASE_OBSERVATION_UNAVAILABLE"));
 const observation={kind:"usgs-earthquake" as const,id,snapshotId,observedAt,point:[120,30] as [number,number],sourceUrl:caseObservationUrl("usgs-earthquake",id),place:"原地点",magnitude:0,depthKm:null};
 const selected=await verifyRuntimeExecutorSelectedContext(b,{researchRevision:0,caseObservation:{kind:"usgs-earthquake",status:"ready",observation}});
 await assert.rejects(verifyRuntimeExecutorSelectedContext(b,{researchRevision:0,caseObservation:{kind:"usgs-earthquake",status:"ready",observation:{...observation,snapshotId:randomUUID()}}}),errorCode("EXECUTOR_INPUT_AUTHORITY_UNCONFIRMED"));
 assert.deepEqual(selected.caseObservation,observation);assert.equal(selected.caseObservation?.kind,"usgs-earthquake");
 const layer=body(),ref={kind:"ctd" as const,datasetId:"pangaea:891386" as const,revision:localLayerObservationRevisions.ctd,stationId:"station-1",sampledAt:"1997-07-22T17:45",variable:"temperature" as const,depthM:2};
 layer.context.layerObservationRef=ref;
 const value={...ref,sourceUrl:layerObservationSources.ctd,point:[0,0] as [number,number],value:0,unit:"°C" as const};
 assert.deepEqual((await verifyRuntimeExecutorSelectedContext(layer,{researchRevision:0,layerObservation:{kind:"ctd",status:"ready",observation:value}})).layerObservation,value);
});
test("explicit selection requires original service authority and strips its internal handle",async()=>{
 const b=body(),scope=range();b.context.selection=scope.selection;b.context.attachedScope=[scope];let reads=0;
 const coverage:ReturnType<typeof spatialCoverageClient>=async query=>{reads++;assert.equal(query.scope.id,scope.coverageScope.id);return {cellId:scope.selection.id,gridKey:scope.selection.grid.key,status:"ready",scopeId:scope.coverageScope.id,revision:scope.coverageScope.revision,count:0,members:[],sourceIds:[],summary:scope.coverageScope.summary};};
 const selected=await verifyRuntimeExecutorSelectedContext(b,{researchRevision:3,coverage});
 assert.equal(reads,1);assert.equal(selected.selectedScope?.source,"server-verified-explicit");assert.ok(!JSON.stringify(selected).includes(scope.coverageScope.id));
 const poisoned=async(query:Parameters<typeof coverage>[0],signal:AbortSignal)=>{const result=await coverage(query,signal);return {...result,scopeId:randomUUID()};};
 await assert.rejects(verifyRuntimeExecutorSelectedContext(b,{researchRevision:3,coverage:poisoned}),errorCode("EXECUTOR_INPUT_AUTHORITY_UNCONFIRMED"));
 const expired:typeof coverage=async()=>({cellId:scope.selection.id,gridKey:scope.selection.grid.key,status:"unknown",reason:"expired"});
 await assert.rejects(verifyRuntimeExecutorSelectedContext(b,{researchRevision:3,coverage:expired}),errorCode("EXECUTOR_INPUT_AUTHORITY_UNCONFIRMED"));
});
test("a recovered candidate scope needs current service evidence before a new executor turn",async()=>{
 const b=body(),scope=range();
 const {id,revision,summary}=scope.coverageScope;
 Object.assign(summary,{candidateCount:1,candidateIdentity:"b".repeat(64)});
 let reads=0;
 for(const state of ["current","lagging_published","unknown","expired"] as const){
  const coverage:ReturnType<typeof spatialCoverageClient>=async({scope:binding})=>{
   reads++;
   assert.equal(binding.id,id);
   const cell={cellId:scope.selection.id,gridKey:scope.selection.grid.key};
   if(state==="expired")return {...cell,status:"unknown",reason:"expired"};
   return {...cell,status:"ready",scopeId:id,revision,summary,count:0,members:[],sourceIds:[],
    watermark:coverageWatermarkFixture(revision,state)};
  };
  coverage.rebind=async()=>assert.fail("never broaden an expired candidate batch");
  const check=verifyRuntimeExecutorSelectedContext(b,{researchRevision:3,frozenScope:scope,coverage});
  if(state==="current")assert.equal((await check).selectedScope?.source,"server-frozen-research");
  else await assert.rejects(check,errorCode("EXECUTOR_INPUT_AUTHORITY_UNCONFIRMED"));
 }
 assert.equal(reads,4);
});
test("frozen server range is not reread from browser; unauthorized file claims fail closed",async()=>{
 const b=body(),scope=range();const selected=await verifyRuntimeExecutorSelectedContext(b,{researchRevision:3,frozenScope:scope});
 assert.equal(selected.selectedScope?.source,"server-frozen-research");
 b.context.selection=scope.selection;
 b.context.attachedScope=[{kind:"dataset",id:"foreign",version:"v1",title:"浏览器断言",source:"任意"}];
 await assert.rejects(verifyRuntimeExecutorSelectedContext(b,{researchRevision:3}),errorCode("EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED"));
});
test("input capabilities distinguish authorized history from current facts and reject missing kinds",()=>{
 const b=body();b.serverExecutorInput={researchRevision:3,materials:[],history:[{role:"assistant",text:"旧答复"}],selectedContext:{userTimeConstraint:{kind:"time",period:[2020,2021],utcWindow:null}}};
 b.context.attachedScope=[{kind:"time",period:[2020,2021],utcWindow:null}];
 assert.deepEqual(runtimeExecutorInputKinds(b),["query","authorized-history","attachments"]);
 assert.throws(()=>validateRuntimeExecutorInputs(b,{inputs:["query"]}),errorCode("EXECUTOR_INPUT_CAPABILITY_UNSUPPORTED"));
 validateRuntimeExecutorInputs(b,{inputs:["query","authorized-history","attachments"]});
});

test("passive browser selection stays outside executor authority and grants no catalogue target",async()=>{
 const b=body(),scope=range();b.context.selection=scope.selection;
 const selected=await verifyRuntimeExecutorSelectedContext(b,{researchRevision:0});
 assert.deepEqual(selected,{});
 b.serverExecutorInput={researchRevision:0,materials:[],selectedContext:selected};
 assert.deepEqual(runtimeExecutorInputKinds(b),["query"]);
 validateRuntimeExecutorInputs(b,{inputs:["query"]});
 assert.equal(b.serverExecutorInput.scope,undefined);
 assert.deepEqual(buildCatalogueQueryTargets({conversationId:b.conversationId,body:b,frozen:{researchRevision:0}}),{});
 // Explicitly attaching a grid still requests authority and must be verified.
 b.context.attachedScope=[{kind:"grid",selection:scope.selection,place:"unverified grid"}];
 await assert.rejects(verifyRuntimeExecutorSelectedContext(b,{researchRevision:0}),errorCode("EXECUTOR_INPUT_AUTHORITY_UNCONFIRMED"));
});
