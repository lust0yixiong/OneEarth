import assert from "node:assert/strict";
import test from "node:test";
import {visibleCatalogueEntityIds} from "./catalogue-frame-observation";
import type {CatalogueFrameObservation} from "./catalogue-presentation";
const current={runId:"source",batchId:"batch",coverageRevision:"a".repeat(64),width:800,height:600};
const frame:CatalogueFrameObservation={runId:"source",batchId:"batch",coverageRevision:current.coverageRevision,renderer:"cesium",datasetIds:["haina:1"],
 observedAt:1,recordVersions:{"haina:1":"original-1"},directoryEntities:[{datasetId:"haina:1",entityId:"catalogue:batch:haina:1",version:"original-1",x:410,y:280,membershipOnly:true}]};
test("an installed visible original directory membership entity needs no dataset footprint or DOM answer pin",()=>{
 assert.deepEqual(visibleCatalogueEntityIds(frame,current,()=>"original-1",()=>true),["haina:1"]);
 assert.deepEqual(visibleCatalogueEntityIds({...frame,directoryEntities:undefined},current,()=>"original-1",()=>true),[]);
});
test("stale source, coverage, editions, offscreen and occluded entities do not yield rendering facts",()=>{
 assert.deepEqual(visibleCatalogueEntityIds({...frame,batchId:"another"},current,()=>"original-1",()=>true),[]);
 assert.deepEqual(visibleCatalogueEntityIds({...frame,coverageRevision:"b".repeat(64)},current,()=>"original-1",()=>true),[]);
 assert.deepEqual(visibleCatalogueEntityIds(frame,current,()=>"new-edition",()=>true),[]);
 assert.deepEqual(visibleCatalogueEntityIds({...frame,recordVersions:{"haina:1":"new-edition"}},current,()=>"original-1",()=>true),[]);
 assert.deepEqual(visibleCatalogueEntityIds({...frame,directoryEntities:[{...frame.directoryEntities![0],x:900}]},current,()=>"original-1",()=>true),[]);
 assert.deepEqual(visibleCatalogueEntityIds(frame,current,()=>"original-1",()=>false),[]);
});
