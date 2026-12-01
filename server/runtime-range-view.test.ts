import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {availableChatOperations} from "../src/domain/chat-workspace-operations";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import type {State} from "../src/domain/store";
import type {WorkspaceViewContext} from "../src/domain/workspace-view-context";
import {canonicalResearchRangeControl} from "./runtime-range-view";

test("clear control normalization matches actual UI ordering and preserves every other view field",()=>{
 const grid=gridSpec("h3",2),point:[number,number]=[105,25],selection={id:cellAt(point,grid),point,grid,simulated:false};
 for(const selected of [null,selection])for(const view of ["earth","discover"] as const){
  const state={view,overview:"catalog",caseId:null,publicLayer:null,fieldLayer:null,visualization:null,dataView:null,selection:selected,mapResult:null,filters:emptyFilters(),origin:{title:"原批次"},inspector:null,evidence:null,citation:null,researchRange:null,researchRangeActionId:null} as unknown as State;
  const operations=[...availableChatOperations(state,null).keys()];
  const after={...state,researchRange:{scope:{}},researchRangeActionId:randomUUID()} as unknown as State;
  const expected=[...availableChatOperations(after,null).keys()];
  const before:WorkspaceViewContext={version:1,surface:view,operations,display:[{label:"原视图",value:"严格不变"}],map:{mode:"catalog",camera:{center:[106,25],zoom:4},gridSystem:"h3",layer:"all",mesh:true,filters:{type:"type",source:"source",place:"place",period:[2020,2021],depth:null,maxDem:null,utcWindow:null}},candidates:{count:2,title:"原目录"},candidateItems:[{id:"haina:1",label:"原条目"}],activeLayer:{id:"forest",title:"原森林发布",status:"ready",controls:[{id:"time",label:"日期",current:{id:"2020-01-01",label:"原日期"},options:[{id:"2020-01-01",label:"原日期"}],ordered:true,publication:{kind:"forest-frames",revision:"a".repeat(64),total:1}}]}};
  const beforeCopy=structuredClone(before),normalized=canonicalResearchRangeControl(before,true)!;
  assert.deepEqual(normalized.operations,expected);
  const {operations:_old,...oldFacts}=before,{operations:_new,...newFacts}=normalized;assert.deepEqual(newFacts,oldFacts);
  assert.deepEqual(canonicalResearchRangeControl(normalized,false),before);
  assert.deepEqual(before,beforeCopy);
 }
 assert.equal(canonicalResearchRangeControl(undefined,true),undefined);
 const absent:WorkspaceViewContext={version:1,surface:"earth"};assert.equal(canonicalResearchRangeControl(absent,false),absent);
 assert.deepEqual(canonicalResearchRangeControl(absent,true),{...absent,operations:["clear-research-range"]});
});
