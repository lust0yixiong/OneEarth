import assert from "node:assert/strict";
import test from "node:test";
import {readWorkspaceDiscoveryBatches,readWorkspaceDiscoveryReference,readWorkspaceDiscoveryRunInventory} from "./workspace-discovery";
import {loadChatOperationInventory} from "./workspace-discovery-client";
const conversationId="10000000-0000-4000-8000-000000000001",runId="10000000-0000-4000-8000-000000000002",first="10000000-0000-4000-8000-000000000003",second="10000000-0000-4000-8000-000000000004";
const batch=(operationId=first)=>({operationId,batchId:operationId,query:"公开资料",complete:false,limitation:"只取得部分资料",items:[{id:"dataset:one",kind:"dataset",title:"原资料",source:"原目录",url:"https://example.test/original"}]});
const view=(operationId=first)=>({version:1,operationId,actionId:operationId,conversationId,status:"cancelled",query:"公开资料",revision:1,result:batch(operationId)});
test("all delivered batches retain their original identities without becoming operation credentials",()=>{
  const parsed=readWorkspaceDiscoveryBatches({workspaceDiscoveries:[{...batch(),accessKey:"a".repeat(64)},batch(second)]});
  assert.deepEqual(parsed.map(x=>x.operationId),[first,second]);assert.equal(JSON.stringify(parsed).includes("accessKey"),false);
  assert.deepEqual(readWorkspaceDiscoveryBatches({workspaceDiscovery:batch()}),[batch()]);
  assert.deepEqual(readWorkspaceDiscoveryBatches({workspaceDiscoveries:[batch(),batch()]}),[]);
  assert.deepEqual(readWorkspaceDiscoveryBatches({workspaceDiscoveries:[{...batch(),batchId:"not-a-saved-batch"}]}),[]);
});
test("legacy saved operation and batch UUIDs survive singular, plural and inventory readback independently",()=>{
  const original={...batch(),batchId:second};
  assert.notEqual(original.operationId,original.batchId);
  for(const response of [{workspaceDiscovery:original},{workspaceDiscoveries:[original]}]){
    const [saved]=readWorkspaceDiscoveryBatches(response);assert.deepEqual(saved,original);
    assert.deepEqual(readWorkspaceDiscoveryReference({operationId:saved.operationId,batchId:saved.batchId,accessKey:"a".repeat(64)}),
      {operationId:first,batchId:second,accessKey:"a".repeat(64)});
  }
  const saved=readWorkspaceDiscoveryRunInventory({version:1,runId,conversationId,operations:[{...view(),result:original}]})!.operations[0];
  assert.equal(saved.operationId,first);assert.equal(saved.result?.batchId,second);assert.deepEqual(saved.result?.items,original.items);
  assert.equal(readWorkspaceDiscoveryReference({operationId:first,batchId:second,accessKey:"wrong"}),undefined);
});
test("a run inventory validates every operation's session and saved batch identity",()=>{
  const inventory={version:1,runId,conversationId,operations:[view(),view(second)]};
  assert.equal(readWorkspaceDiscoveryRunInventory(inventory)?.operations.length,2);
  assert.equal(readWorkspaceDiscoveryRunInventory({...inventory,operations:[view(),{...view(second),conversationId:second}]}),undefined);
  assert.equal(readWorkspaceDiscoveryRunInventory({...inventory,operations:[view(),view()]}),undefined);
  assert.equal(readWorkspaceDiscoveryRunInventory({...inventory,operations:[{...view(),result:{...batch(),query:"另一份请求"}}]}),undefined);
  assert.equal(readWorkspaceDiscoveryRunInventory({...inventory,operations:[{...view(),result:{...batch(),batchId:"invalid"}}]}),undefined);
});
test("operation recovery only GETs the exact run with its private key and never retries by posting",async()=>{
  const previous=globalThis.fetch,calls:RequestInit[]=[];
  globalThis.fetch=async(url,init)=>{assert.equal(url,`/api/tasks/${runId}/operations`);calls.push(init!);return Response.json({version:1,runId,conversationId,operations:[view()]});};
  try{
    const inventory=await loadChatOperationInventory(conversationId,runId,"a".repeat(64),new AbortController().signal);
    assert.equal(inventory?.operations[0].result?.items.length,1);
    assert.equal(calls.length,1);assert.equal(calls[0].method,undefined);assert.equal(calls[0].body,undefined);
    assert.equal(new Headers(calls[0].headers).get("X-OneEarth-Operation-Key"),"a".repeat(64));
    globalThis.fetch=async()=>new Response("",{status:404});
    assert.equal(await loadChatOperationInventory(conversationId,runId,"b".repeat(64),new AbortController().signal),undefined);
    let foreignRequests=0;
    globalThis.fetch=async()=>{foreignRequests++;return Response.json({version:1,runId:second,conversationId,operations:[view()]});};
    await assert.rejects(loadChatOperationInventory(conversationId,runId,"a".repeat(64),new AbortController().signal));
    assert.equal(foreignRequests,1);
    await assert.rejects(loadChatOperationInventory(conversationId,runId,"wrong",new AbortController().signal));
    assert.equal(foreignRequests,1,"Invalid credentials must not issue a read");
  }finally{globalThis.fetch=previous;}
});
