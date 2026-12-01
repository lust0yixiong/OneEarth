import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {inheritOwnResearchInvalidations,sameMapRangeGuardRead,readVerifiedResearchTransition,type VerifiedResearchTransition,type RangePresentationInvalidation} from "./map-range-inheritance";
import {readRuntimeOperationView,type RuntimeOperationView} from "./runtime-operation-client";

type Item=RuntimeOperationView&{researchTransition?:VerifiedResearchTransition;frozenResearchRevision?:number};
function fixture(count=1){
 const conversationId=randomUUID(),runId=randomUUID(),turnId=randomUUID(),mapId=randomUUID(),mapStepId=randomUUID();
 const map:Item={operationId:mapId,conversationId,runId,turnId,accessRunId:runId,kind:"workspace-map",capability:"present_catalogue",status:"running",phase:count+1,callOrder:0,frozenResearchRevision:count,
  steps:[{stepId:mapStepId,kind:"browser",state:"waiting",ordinal:1}]};
 const actions=Array.from({length:count},()=>randomUUID());
 const ranges:Item[]=actions.map((actionId,index)=>{
  const operationId=randomUUID(),stepId=randomUUID(),transition={stepId,beforeRevision:index,beforeActionId:index?actions[index-1]:null,revision:index+1,actionId};
  return {operationId,conversationId,runId,turnId,accessRunId:runId,kind:"workspace-research-range",capability:index%2?"clear_research_range":"adopt_research_range",status:"complete",phase:index,callOrder:0,researchTransition:transition,
   steps:[{stepId,kind:"service",state:"received",ordinal:1,receipt:{late:false,receivedAt:100,payload:{operationId,stepId}}}]};
 });
 const journal:RangePresentationInvalidation[]=[{ordinal:1,kind:"research-range",conversationId,before:{revision:0,actionId:null},after:{revision:count,actionId:actions.at(-1)!}}];
 return {conversationId,from:0,to:1,before:{revision:0,actionId:null},current:{revision:count,actionId:actions.at(-1)!},journal,operations:[map,...ranges],mapOperationId:mapId,mapStepId};
}

test("an original page inherits only its own earlier completed adopt/clear receipt chain",()=>{
 for(const count of [1,2,3]){
  const f=fixture(count);assert.deepEqual(inheritOwnResearchInvalidations(f),f.current,"a coalesced snapshot still needs every original +1 receipt");
  f.operations.reverse();assert.deepEqual(inheritOwnResearchInvalidations(f),f.current,"transport order does not choose the business revision chain");
 }
 const f=fixture(2),first=f.operations.find(op=>op.researchTransition?.revision===1)!.researchTransition!;
 f.to=2;f.journal=[{ordinal:1,kind:"research-range",conversationId:f.conversationId,before:f.before,after:{revision:1,actionId:first.actionId}},
  {ordinal:2,kind:"research-range",conversationId:f.conversationId,before:{revision:1,actionId:first.actionId},after:f.current}];
 assert.deepEqual(inheritOwnResearchInvalidations(f),f.current,"each observed invalidation must be explained too");
});

test("external, incomplete, late, same-phase and unexplained presentation changes never advance the page",()=>{
 const changes:Array<(f:ReturnType<typeof fixture>)=>void>=[
  f=>{f.operations[1].runId=randomUUID();},f=>{f.operations[1].turnId=randomUUID();},f=>{f.operations[1].conversationId=randomUUID();},
  f=>{f.operations[1].phase=f.operations[0].phase;},f=>{f.operations[1].status="failed";},f=>{f.operations[1].status="cancelled";},
  f=>{f.operations[1].steps[0].receipt!.late=true;},f=>{f.operations[1].steps[0].state="waiting";},f=>{delete f.operations[1].researchTransition;},
  f=>{f.operations[1].researchTransition!.beforeActionId=randomUUID();},f=>{f.operations[0].frozenResearchRevision=2;},
  f=>{f.operations[0].status="cancelled";},f=>{f.operations[0].steps[0].state="received";},f=>{f.current.actionId=randomUUID();},
  f=>{f.journal=[{ordinal:1,kind:"other"}];},f=>{(f.journal[0] as Extract<RangePresentationInvalidation,{kind:"research-range"}>).conversationId=randomUUID();},
  f=>{f.to=2;},f=>{f.journal=[];},f=>{f.operations.push(structuredClone(f.operations[1]));},
 ];
 for(const change of changes){const f=fixture();change(f);assert.equal(inheritOwnResearchInvalidations(f),undefined);}
 const missing=fixture(3);missing.operations=missing.operations.filter(op=>op.researchTransition?.revision!==2);
 assert.equal(inheritOwnResearchInvalidations(missing),undefined,"a coalesced snapshot cannot hide an external intermediate write");
 const unknown=fixture();assert.equal(inheritOwnResearchInvalidations({...unknown,before:undefined}),undefined,"no cold-page or unknown starting identity");
});

test("inventory parsing retains only well-bound server range proof and map frozen revision",()=>{
 const f=fixture(),range=f.operations[1],map=f.operations[0];
 assert.deepEqual(readRuntimeOperationView(range,f.conversationId),range);assert.deepEqual(readRuntimeOperationView(map,f.conversationId),map);
 for(const proof of [null,{...range.researchTransition,revision:3},{...range.researchTransition,beforeActionId:randomUUID()},{...range.researchTransition,stepId:randomUUID()},{...range.researchTransition,extra:true}])
  assert.equal(readRuntimeOperationView({...range,researchTransition:proof},f.conversationId),undefined);
 assert.equal(readRuntimeOperationView({...range,steps:[{...range.steps[0],receipt:{...range.steps[0].receipt!,late:true}}]},f.conversationId),undefined);
 assert.equal(readRuntimeOperationView({...map,frozenResearchRevision:-1},f.conversationId),undefined);
 assert.equal(readRuntimeOperationView({...map,researchTransition:range.researchTransition},f.conversationId),undefined);
 assert.equal(readRuntimeOperationView({...range,frozenResearchRevision:1},f.conversationId),undefined);
 assert.equal(readVerifiedResearchTransition(range.researchTransition)?.revision,1);
});


test("navigation and any state change during the protected read keep the original page invalid",()=>{
 const original={conversationId:randomUUID(),navigation:4,presentation:9,research:{revision:1,actionId:randomUUID()}};
 assert.equal(sameMapRangeGuardRead(original,structuredClone(original),4),true);
 for(const after of [{...original,navigation:5},{...original,presentation:10},{...original,conversationId:randomUUID()},
  {...original,research:{...original.research,revision:2}},{...original,research:{...original.research,actionId:randomUUID()}},{...original,research:undefined}])
  assert.equal(sameMapRangeGuardRead(original,after,4),false);
 assert.equal(sameMapRangeGuardRead(original,original,3),false,"a page with older navigation cannot inherit a newer read");
});
