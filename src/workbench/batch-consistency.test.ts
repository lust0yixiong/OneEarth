import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import type {ResearchRecord} from "../domain/runtime-client";
import {readRuntimeRunOperationInventory} from "../domain/runtime-operation-client";
import {readWorkspaceDiscoveryResult,type WorkspaceDiscoveryResult} from "../domain/workspace-discovery";
import {checkRecordedBatches,serviceEvidence} from "./evidence-check";
import {researchCandidates} from "./research-candidates";

// Deliberately unequal sizes: a count of two identifies the untouched batch.
function fixture(legacy=false){
  const id=randomUUID(),turnId=randomUUID(),conversationId=randomUUID();
  const pairs=[1,2].map((size,i)=>{
    const operationId=randomUUID(),stepId=randomUUID(),query="合成检索 "+i;
    const batch:WorkspaceDiscoveryResult={batchId:operationId,query,complete:true,limitation:"目录信息，未核对原文件",
      ...(legacy?{}:{receiptVersion:1 as const}),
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
  function check(expected:number,count:number){
    const inventory=readRuntimeRunOperationInventory({version:1,runId:id,conversationId,
      operations:pairs.map(p=>p.liveView),runtimeOperations:pairs.map(p=>p.liveAction).reverse()});
    assert.ok(inventory,"both live operations must pass the real wire parser");
    const before=structuredClone({record,inventory});
    const checked=checkRecordedBatches(record,inventory);
    assert.deepEqual([checked.matched,checked.count],[expected,count]);
    const saved=serviceEvidence(record);
    assert.equal(saved.expectedBatches,2,"an invalid receipt must not shrink the displayed total");
    assert.equal(saved.batches[1].current,true);
    assert.deepEqual({record,inventory},before);
  }
  const [first,second]=pairs;
  return {check,record,otherId:second.savedBatch.batchId,targets:{
    savedBatch:first.savedBatch,savedAction:first.savedReceipt.result,
    liveResult:first.liveView.result,liveAction:first.liveAction.receipt.result,
  }};
}

test("two consistent batches retain their counts, including legacy records without receipt versions",()=>{
  for(const legacy of [false,true]){
    const {check,record}=fixture(legacy);
    check(2,3);
    assert.equal(researchCandidates(record).length,legacy?0:2);
  }
});

for(const side of ["savedBatch","savedAction","liveResult","liveAction"] as const){
  for(const field of ["limitation","excerpt","receiptVersion","channels","diagnostic"] as const){
    test("only the affected batch loses verification: "+side+" / "+field,()=>{
      const {check,record,targets,otherId}=fixture();
      const changed:WorkspaceDiscoveryResult=targets[side];
      if(field==="limitation")changed.limitation="部分资料无法核对";
      else if(field==="excerpt")changed.items[0].excerpt="另一个摘要";
      else if(field==="channels")changed.channels=[{source:"合成目录",status:"partial",count:1}];
      else if(field==="diagnostic")changed.diagnostic={stage:"search",reason:"timeout"};
      else delete changed.receiptVersion; // absent is legal in isolation, unlike an unsupported schema number
      assert.ok(readWorkspaceDiscoveryResult(changed));
      const before=structuredClone({record,targets});
      check(1,2);
      if(side==="savedBatch"||side==="savedAction"){
        assert.equal(serviceEvidence(record).batches[0].current,false);
        assert.deepEqual(researchCandidates(record).map(g=>g.table.ref.objectId),[otherId]);
      }
      assert.deepEqual({record,targets},before);
    });
  }
}
