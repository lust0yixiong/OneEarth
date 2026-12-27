import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import type {GridCoverageEvidence} from "../src/domain/grid-coverage";
import type {WorkspaceResearchAction} from "../src/domain/workspace-research-state";
import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {prepareTurn,type TurnInput} from "./turn-planning";
import {coverageAllowsNewDirectoryAction,coverageForNewDirectoryAction,coverageResponseAllowsNewDirectoryAction} from "./coverage-freshness";
import {spatialCoverageClient} from "./spatial-coverage-client";
import {gridCatalogueAnswer,gridCataloguePaperIds} from "./grid-catalogue-answer";
import {gridCoverageSummary} from "./question-grid";
import {applyWorkspaceResearchActionInTransaction,readWorkspaceResearchCoverage,workspaceResearchActionDigest} from "./workspace-research-state";
import {preflightWorkspaceRangeAction} from "./workspace-research-operation";

const revision="a".repeat(64);
const watermark=(kind:"current"|"lagging_history"|"lagging_published"|"unknown"="current")=>coverageWatermarkFixture(revision,kind);
function fixture(){
 const grid=gridSpec("h3",2),point:[number,number]=[105,25],selection={id:cellAt(point,grid),point,grid};
 const summary={selection,filters:emptyFilters(),caseId:null,layer:"all" as const,metric:"products" as const,candidateCount:null,candidateIdentity:null};
 const attachment={id:randomUUID(),revision,summary};
 const scope={kind:"grid" as const,selection,place:"原范围",coverageScope:attachment};
 const evidence:GridCoverageEvidence={status:"ready",cellId:selection.id,gridKey:grid.key,scopeId:attachment.id,revision,
  count:0,members:[],sourceIds:[],summary,watermark:watermark()};
 const action:WorkspaceResearchAction={kind:"adopt-research-range",actionId:randomUUID(),expectedRevision:0,range:{scope}};
 return {selection,summary,attachment,scope,evidence,action};
}
test("actual cells and scopes recheck freshness at the same coverage revision; readonly bindings remain available",async t=>{
 const f=fixture(),client=spatialCoverageClient("https://fixture.invalid");
 let value:unknown=watermark();
 t.mock.method(globalThis,"fetch",async(url:URL)=>Response.json(url.pathname.endsWith("/scopes")?
  {id:f.attachment.id,revision,scope:f.summary,watermark:value}:
  {revision,scope:f.summary,watermark:value,ready:[f.selection.id],cells:[[f.selection.id,0]],members:[[f.selection.id,[]]],sourceIds:[]}));
 for(const kind of ["current","lagging_history","lagging_published","unknown"] as const){
  value=watermark(kind);
  const result=await client({cell:f.selection,scope:f.attachment},new AbortController().signal);
  assert.equal(result.status,"ready");assert.equal(result.revision,revision);
  assert.equal(coverageAllowsNewDirectoryAction(result),kind==="current"||kind==="lagging_history");
  const scope=await client.registerSelection!(f.summary.filters,f.selection,new AbortController().signal);
  assert.notEqual(typeof scope,"string");assert.ok(scope&&typeof scope==="object");
  assert.equal(coverageResponseAllowsNewDirectoryAction(scope.watermark,scope.revision),kind==="current"||kind==="lagging_history");
  assert.equal((await readWorkspaceResearchCoverage(f.scope,client,new AbortController().signal)).status,"ready");
 }
 for(value of [undefined,{...watermark(),version:2},{...watermark(),freshness:"invented"}]){
  const result=await client({cell:f.selection,scope:f.attachment},new AbortController().signal);
  assert.equal(result.status,"ready");assert.equal(coverageAllowsNewDirectoryAction(result),false);
 }
 value={...watermark(),coverageRevision:"b".repeat(64)};
 assert.equal((await client({cell:f.selection,scope:f.attachment},new AbortController().signal)).status,"unknown");
 assert.equal(await client.registerSelection!(f.summary.filters,f.selection,new AbortController().signal),"unavailable");
});
test("public counts and saved batch identities both require a verified published head",()=>{
 const {evidence}=fixture();
 for(const kind of ["current","lagging_history","lagging_published","unknown"] as const){
  const checked={...evidence,watermark:watermark(kind)};
  const allowed=kind==="current"||kind==="lagging_history";
  const answer=gridCatalogueAnswer(checked,"count",[]);
  assert.equal(answer.clarification===true,!allowed);
  assert.equal(answer.gridCoverage?.status,allowed?"ready":"unknown");
  if(!allowed){
   assert.deepEqual(gridCataloguePaperIds(checked),[]);
   assert.doesNotMatch(answer.message,/匹配 0|范围内没有|没有匹配/u);
   assert.match(answer.message,/水位状态/u);
   assert.doesNotMatch(gridCoverageSummary(checked),/匹配 0/u);
  }
 }
 const missing={...evidence,watermark:undefined};
 assert.equal(coverageForNewDirectoryAction(missing).status,"unknown");
 const historical={...missing,summary:{...missing.summary!,candidateCount:0,candidateIdentity:"f".repeat(64)}};
 assert.equal(coverageAllowsNewDirectoryAction(historical),false);
 assert.equal(coverageForNewDirectoryAction(historical).status,"unknown");
 assert.equal(gridCatalogueAnswer(historical,"count",[]).clarification,true);
 for(const kind of ["current","lagging_history","lagging_published","unknown"] as const){
  const checked={...historical,watermark:watermark(kind)};
  assert.equal(coverageAllowsNewDirectoryAction(checked),kind==="current"||kind==="lagging_history");
 }
 assert.equal(coverageAllowsNewDirectoryAction({...historical,watermark:{...watermark(),coverageRevision:"b".repeat(64)}}),false);
});
test("both planning transports omit stale public counts and preserve readonly scope context",async()=>{
 const f=fixture();
 for(const semanticDecision of [false,true]){
  let called=0;
  const input:TurnInput={question:"解释研究范围的作用",history:[],...(semanticDecision?{semanticDecision:true}:{}),
   context:{filters:emptyFilters(),caseId:null,citation:null,selection:f.selection,gridSystem:"h3",layer:"all",camera:{center:[105,25],zoom:1,reason:"fixture"},
    attachedScope:[f.scope]},gridCoverage:{...f.evidence,count:678901,watermark:watermark("lagging_published")}};
  const plan={action:"respond",goal:input.question,evidenceNeed:"none",targets:[],reason:"fixture",clarification:null,evidenceGap:null,
   gridIntent:"none",researchIntent:{purpose:input.question,task:input.question,region:null,time:null,months:[]},conversationContext:"原范围"};
  const result=await prepareTurn(input,new AbortController().signal,{stage:()=>{},report:()=>{},search:async()=>assert.fail("no discovery"),
   run:async prompt=>{called++;assert.doesNotMatch(prompt,/678901/u);assert.match(prompt,/新鲜度未确认/u);
    return JSON.stringify(semanticDecision?{decide:{kind:"respond",reply:"可保留原范围只读浏览。",targets:[]},gridIntent:"none"}:plan);}});
  assert.equal(called,1);assert.equal(result.plan.action,"respond");assert.equal(input.context.attachedScope?.[0],f.scope);
 }
});
test("new adoption checks both preflight and transactional response; replay and clear survive unknown freshness",async()=>{
 const f=fixture(),conversationId=randomUUID();
 for(const kind of ["current","lagging_history","lagging_published","unknown"] as const){
  const checked={...f.evidence,watermark:watermark(kind)},writes:string[]=[];
  const db={query:async(sql:string)=>{writes.push(sql);return {rows:[]};}};
  const result=await applyWorkspaceResearchActionInTransaction(db as any,conversationId,f.action,{source:"workspace"},checked);
  const allowed=kind==="current"||kind==="lagging_history";
  assert.equal(result.status,allowed?200:503);
  assert.equal(writes.some(sql=>sql.startsWith("INSERT INTO runtime_workspace_research_states")),allowed);
  const preflight=()=>preflightWorkspaceRangeAction({capability:"adopt_research_range",range:f.action.kind==="adopt-research-range"?f.action.range:undefined} as any,
   (async()=>checked) as any);
  if(allowed)await preflight();else await assert.rejects(preflight(),{code:"WORKSPACE_COVERAGE_UNAVAILABLE"});
 }
 const original={status:200 as const,state:{conversationId,revision:1,actionId:f.action.actionId,range:null}};
 let calls=0;
 const replayDb={query:async(sql:string)=>{calls++;assert.ok(sql.includes("pg_advisory")||sql.includes("runtime_workspace_research_actions"));
  return {rows:sql.includes("runtime_workspace_research_actions")?[{digest:workspaceResearchActionDigest(f.action),decision:original}]:[]};}};
 assert.equal(await applyWorkspaceResearchActionInTransaction(replayDb as any,conversationId,f.action,{source:"workspace"},undefined),original);
 assert.equal(calls,2);
 const clear={kind:"clear-research-range",actionId:randomUUID(),expectedRevision:0} as WorkspaceResearchAction;
 const cleared=await applyWorkspaceResearchActionInTransaction({query:async()=>({rows:[]})} as any,conversationId,clear,{source:"workspace"},undefined);
 assert.equal(cleared.status,200);if(cleared.status===200)assert.equal(cleared.state.range,null);
});
