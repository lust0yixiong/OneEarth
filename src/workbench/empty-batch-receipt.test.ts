import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import type {ResearchRecord} from "../domain/runtime-client";
import {currentDiscoveryPreviews,readRuntimeRunOperationInventory} from "../domain/runtime-operation-client";
import {type WorkspaceDiscoveryResult} from "../domain/workspace-discovery";
import {checkRecordedBatches,serviceEvidence} from "./evidence-check";
import {researchCandidates} from "./research-candidates";

function fixture(firstComplete=true){
  const id=randomUUID(),turnId=randomUUID(),conversationId=randomUUID();
  const pairs=[0,2].map((size,i)=>{
    const operationId=randomUUID(),stepId=randomUUID(),query="合成检索 "+i;
    const batch:WorkspaceDiscoveryResult={batchId:operationId,query,complete:i>0||firstComplete,limitation:i?"仅核对目录。":"未命中不能证明资料不存在。",
      receiptVersion:1 as const,
      items:Array.from({length:size},(_,j)=>({kind:"dataset" as const,id:"item-"+i+"-"+j,
        title:"合成数据集 "+i+"-"+j,source:"合成目录",excerpt:"原始摘要",
        catalogue:{level:"catalogue-metadata" as const,version:"edition-1"}}))};
    const receipt=()=>({operationId,stepId,capability:"find_materials" as const,status:"complete" as const,result:structuredClone(batch)});
    return {
      savedBatch:{operationId,...structuredClone(batch)},savedReceipt:receipt(),
      liveView:{version:1,operationId,actionId:randomUUID(),conversationId,revision:0,status:"complete",query,result:structuredClone(batch)},
      liveAction:{operationId,runId:id,accessRunId:id,turnId,conversationId,phase:0,callOrder:i,
        kind:"discover-materials",capability:"find_materials",status:"complete",receipt:receipt(),
        steps:[{stepId,kind:"service",state:"received",ordinal:1,receipt:{receivedAt:1,late:false,payload:{batchId:operationId}}}]},
    };
  });
  const record:ResearchRecord={id,conversationId,turnId,created:1,updated:1,question:"核对两批",result:{
    message:"以下仅为目录资料。",workspaceDiscoveries:pairs.map(p=>p.savedBatch),
    runtimeActionReceipts:pairs.map(p=>p.savedReceipt)}};
  const raw={version:1,runId:id,conversationId,operations:pairs.map(p=>p.liveView),
    runtimeOperations:pairs.map(p=>p.liveAction).reverse()};
  function read(){
    const inventory=readRuntimeRunOperationInventory(raw);
    assert(inventory);
    return inventory;
  }
  const [first,second]=pairs;
  return {record,read,first,second,turn:{runId:id,conversationId,turnId}};
}

for(const complete of [true,false])test("an empty signed receipt counts as a batch, never a preview or candidate: complete="+complete,()=>{
  const {record,read,turn,second}=fixture(complete);
  const inventory=read(),before=structuredClone({record,inventory});
  assert.deepEqual(currentDiscoveryPreviews(inventory,turn).map(b=>b.operationId),[second.savedBatch.operationId]);
  assert.equal(researchCandidates(record).length,1);
  assert.equal(serviceEvidence(record).expectedBatches,2);
  assert.deepEqual(checkRecordedBatches(record,inventory),{matched:2,count:2});
  assert.deepEqual({record,inventory},before);
});

test("an empty result needs the same exact proof as every other batch",()=>{
  for(const mismatch of ["saved","savedAction","view","action","step","late","foreign","missing"]){
    const {record,read,first}=fixture();
    if(mismatch==="saved")first.savedBatch.limitation="已变更";
    if(mismatch==="savedAction")first.savedReceipt.result.limitation="已变更";
    if(mismatch==="view")first.liveView.result.limitation="已变更";
    if(mismatch==="action")first.liveAction.receipt.result.limitation="已变更";
    if(mismatch==="step")first.liveAction.steps[0].stepId=randomUUID();
    if(mismatch==="late")first.liveAction.steps[0].receipt.late=true;
    if(mismatch==="foreign")first.liveAction.turnId=randomUUID();
    if(mismatch==="missing")first.liveAction.steps[0].receipt.payload.batchId=randomUUID();
    assert.equal(serviceEvidence(record).expectedBatches,2);
    assert.deepEqual(checkRecordedBatches(record,read()),{matched:1,count:2},mismatch);
  }
});
