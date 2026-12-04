import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import type {RuntimeOperation} from "./runtime-operations";
import {cancelledWorkspaceDiscoveryReceipt} from "./workspace-discovery-cancellation";

function fixture(){
  const operationId=randomUUID(),query="原公开冰川资料";
  const partial={batchId:operationId,query,complete:false,limitation:"仍在读取",items:[{
    kind:"dataset",id:"haina:1",title:"已保存原资料",source:"公开目录",url:"https://example.test/data"}]};
  const operation={type:"workspace-operation",operationId,kind:"discover-materials",status:"running",conversationId:randomUUID(),
    input:{query},checkpoint:{validatedResult:partial}} as RuntimeOperation;
  return {operation,partial};
}

test("the shared cancellation projection preserves original validated material without mutating its checkpoint",()=>{
  const {operation,partial}=fixture(),cancelled=cancelledWorkspaceDiscoveryReceipt(operation)?.result;
  assert.ok(cancelled);
  assert.deepEqual(cancelled.items,partial.items);assert.equal(cancelled.complete,false);assert.match(cancelled.limitation,/取消/u);
  assert.deepEqual(operation.checkpoint?.validatedResult,partial);
});

test("cancellation never publishes another batch, query or capability's checkpoint material",()=>{
  const {operation,partial}=fixture();
  for(const wrong of [{...partial,batchId:randomUUID()},{...partial,query:"另一研究"},{...partial,items:"invalid"}])
    assert.equal(cancelledWorkspaceDiscoveryReceipt({...operation,checkpoint:{validatedResult:wrong}}),undefined);
  assert.equal(cancelledWorkspaceDiscoveryReceipt({...operation,kind:"workspace-map"}),undefined);
});
