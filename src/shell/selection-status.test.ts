import assert from "node:assert/strict";
import test from "node:test";
import {cellAt,emptyFilters,gridSpec} from "../domain/spatial";
import {selectionStatus} from "./selection-status";

const grid=gridSpec("h3",2),point:[number,number]=[105,25];
const selection={id:cellAt(point,grid),grid,point},filters=emptyFilters();
const revision="b".repeat(64);
const view={
  view:"earth",overview:"catalog",caseId:null,selection,filters,mapResult:null,
  publicLayer:null,fieldLayer:null,visualization:null,dataView:null,
  researchRangeRevision:2,researchRangeActionId:"00000000-0000-4000-8000-000000000002",
  researchRange:{scope:{kind:"grid",selection,place:"中国",conditionRevision:2,
    coverageScope:{id:"00000000-0000-4000-8000-000000000003",revision,
      summary:{selection,filters:{...filters,utcWindow:null},caseId:null,layer:"all",metric:"products",
        candidateCount:null,candidateIdentity:null}}}},
} satisfies Parameters<typeof selectionStatus>[0];

test("only the confirmed current selection is applied, independent of cell count",()=>{
  assert.equal(selectionStatus(structuredClone(view),revision),"applied");
  assert.equal(selectionStatus({...view,researchRange:null},revision),"pending");
  assert.equal(selectionStatus({...view,selection:null},revision),"none");
  assert.equal(selectionStatus({...view,view:"cases"},revision),"none");
});
test("a changed point, cell, grid, filter or coverage revision enables adoption",()=>{
  for(const next of [{...selection,id:cellAt([100,25],grid)},
    {...selection,grid:gridSpec("h3",3)},{...selection,point:[105.001,25] as [number,number]}])
    assert.equal(selectionStatus({...view,selection:next},revision),"pending");
  for(const change of [{source:"haina"},{period:[2010,2015] as [number,number]},
    {utcWindow:[100,200] as [number,number]},{depth:[2,4] as [number,number]},{maxDem:100}])
    assert.equal(selectionStatus({...view,filters:{...filters,...change}},revision),"pending");
  assert.equal(selectionStatus(view,"a".repeat(64)),"pending");
});
test("missing current evidence or a different applied revision cannot suppress adoption",()=>{
  assert.equal(selectionStatus(view),"unverified");
  assert.equal(selectionStatus({...view,researchRangeActionId:null},revision),"unverified");
  assert.equal(selectionStatus({...view,researchRangeRevision:3},revision),"unverified");
});
