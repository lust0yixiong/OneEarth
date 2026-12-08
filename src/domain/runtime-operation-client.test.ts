import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {cancelRuntimeRunOperation,currentDiscoveryPreviews,loadRuntimeRunOperationInventory,readRuntimeRunOperationInventory,readRuntimeOperationView} from "./runtime-operation-client";
import {workspaceDiscoveryAccessHeader} from "./workspace-discovery";
const conversationId=randomUUID(),runId=randomUUID(),operationId=randomUUID(),stepId=randomUUID();
const item={operationId,conversationId,runId,turnId:randomUUID(),accessRunId:runId,kind:"query-catalogue",capability:"query_catalogue",status:"cancelled",phase:2,callOrder:1,
 steps:[{stepId,kind:"service",state:"cancelled",ordinal:1,receipt:{late:true,receivedAt:100,payload:{catalogue:{message:"原查询保留结果"}}}}],result:{catalogue:{message:"取消前已保存目录"}}};

test("inventory and cancellation keep the original capability on same-origin requests",async t=>{
 const accessKey="a".repeat(64);
 const fetcher=t.mock.method(globalThis,"fetch",async (_url:RequestInfo|URL,options?:RequestInit)=>
  options?.method==="DELETE"?new Response(null,{status:409}):
   Response.json({version:1,runId,conversationId,operations:[]}));
 await loadRuntimeRunOperationInventory(conversationId,runId,accessKey,new AbortController().signal);
 await cancelRuntimeRunOperation(runId,operationId,accessKey);
 const endpoint="/api/tasks/"+runId+"/operations";
 assert.deepEqual(fetcher.mock.calls.map(({arguments:[url,options]})=>({
  url,method:options?.method,mode:options?.mode,referrerPolicy:options?.referrerPolicy,redirect:options?.redirect,
  accessKey:new Headers(options?.headers).get(workspaceDiscoveryAccessHeader),
 })),[
  {url:endpoint,method:"GET",mode:"same-origin",referrerPolicy:"same-origin",redirect:"error",accessKey},
  {url:endpoint+"/"+operationId,method:"DELETE",mode:"same-origin",referrerPolicy:"same-origin",redirect:"error",accessKey},
 ]);
});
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

const turn={runId,conversationId,turnId:item.turnId};
const candidate={kind:"dataset",id:"fixture-1",title:"Signed record title",source:"Synthetic directory",url:"https://example.org/directory",
 catalogue:{level:"catalogue-metadata",reportedCoverage:"Sites A to D",version:"R2"}};
function discoveryFixture(){
 const result={batchId:operationId,query:"Original discovery query",items:[candidate],complete:false};
 const view={version:1,operationId,actionId:randomUUID(),conversationId,status:"complete",query:result.query,revision:0,
  result:{...result,items:[{...candidate,title:"Noncanonical inventory copy"}]}};
 const operation={...item,kind:"discover-materials",capability:"find_materials",status:"complete",
  steps:[{stepId,kind:"service",state:"received",ordinal:1,
   receipt:{late:false,receivedAt:100,payload:{batchId:operationId}}}],
  receipt:{operationId,stepId,capability:"find_materials",status:"complete",result},
 };
 return {version:1,runId,conversationId,operations:[view],runtimeOperations:[operation]};
}

test("pending previews use the exact completed receipt with actionable links and catalogue scope before a final response",()=>{
 const inventory=readRuntimeRunOperationInventory(discoveryFixture());
 assert.ok(inventory);
 const [preview]=currentDiscoveryPreviews(inventory,turn);
 assert.equal(preview.operationId,operationId);
 assert.equal(preview.batchId,operationId);
 assert.equal(preview.complete,false,"an accepted partial discovery stays partial");
 assert.deepEqual(preview.items,[candidate]);
});

test("pending previews reject foreign phases and unsigned, failed, cancelled, empty or mismatched receipts",()=>{
 const mutations=[
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.runtimeOperations[0].runId=randomUUID();},
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.runtimeOperations[0].accessRunId=randomUUID();},
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.runtimeOperations[0].turnId=randomUUID();},
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.runtimeOperations[0].status="running";},
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.runtimeOperations[0].receipt.status="cancelled";},
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.operations[0].status="failed";},
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.runtimeOperations[0].receipt.stepId=randomUUID();},
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.runtimeOperations[0].steps[0].receipt.late=true;},
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.runtimeOperations[0].steps[0].receipt.payload.batchId=randomUUID();},
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.operations[0].result.batchId=randomUUID();},
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.runtimeOperations[0].receipt.result.items=[];},
  (raw:ReturnType<typeof discoveryFixture>)=>{raw.runtimeOperations=[];},
 ];
 for(const modify of mutations){
  const raw=discoveryFixture();
  modify(raw);
  const inventory=readRuntimeRunOperationInventory(raw);
  assert.ok(inventory);
  assert.deepEqual(currentDiscoveryPreviews(inventory,turn),[]);
 }
 const inventory=readRuntimeRunOperationInventory(discoveryFixture())!;
 assert.deepEqual(currentDiscoveryPreviews(inventory,{...turn,runId:randomUUID()}),[]);
 assert.deepEqual(currentDiscoveryPreviews(inventory,{...turn,conversationId:randomUUID()}),[]);
});
