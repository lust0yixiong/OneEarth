import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {readRuntimeRunOperationInventory,readRuntimeOperationView} from "./runtime-operation-client";
const conversationId=randomUUID(),runId=randomUUID(),operationId=randomUUID(),stepId=randomUUID();
const item={operationId,conversationId,runId,turnId:randomUUID(),accessRunId:runId,kind:"query-catalogue",capability:"query_catalogue",status:"cancelled",phase:2,callOrder:1,
 steps:[{stepId,kind:"service",state:"cancelled",ordinal:1,receipt:{late:true,receivedAt:100,payload:{catalogue:{message:"原查询保留结果"}}}}],result:{catalogue:{message:"取消前已保存目录"}}};
test("the original-run inventory keeps cancelled operations and late step facts without requiring a final Chat record",()=>{
 const read=readRuntimeRunOperationInventory({version:1,runId,conversationId,operations:[],runtimeOperations:[item]});
 assert.equal(read?.runtimeOperations[0].operationId,operationId);assert.equal(read?.runtimeOperations[0].status,"cancelled");
 assert.equal(read?.runtimeOperations[0].steps[0].receipt?.late,true);assert.equal(read?.operations.length,0);
 assert.equal(readRuntimeRunOperationInventory({version:1,runId,conversationId,operations:[]})?.runtimeOperations.length,0,"old discovery-only inventories remain readable");
});
test("foreign, duplicate and inconsistent operation/step identities fail inventory validation",()=>{
 assert.equal(readRuntimeOperationView({...item,conversationId:randomUUID()},conversationId),undefined);
 assert.equal(readRuntimeRunOperationInventory({version:1,runId,conversationId,operations:[],runtimeOperations:[item,item]}),undefined);
 assert.equal(readRuntimeOperationView({...item,steps:[item.steps[0],item.steps[0]]},conversationId),undefined);
 assert.equal(readRuntimeOperationView({...item,receipt:{operationId:randomUUID(),stepId,capability:"query_catalogue",status:"complete"}},conversationId),undefined);
 assert.equal(readRuntimeOperationView({...item,steps:[{...item.steps[0],interruptId:"not-an-original-card"}]},conversationId),undefined);
});
