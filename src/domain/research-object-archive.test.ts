import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {archivedOperationObjects,archivedResearchObjects} from "./research-object-archive";
import {parseResearchRecord,type ResearchRecord} from "./runtime-client";
import type {WorkspaceDiscoveryView} from "./workspace-discovery";

test("only the authorized original turn, delivery version and exact citation can index a retained object",async()=>{
 const id=randomUUID(),turnId=randomUUID(),ref={kind:"asset" as const,id:"source",source:"unit",title:"unit"};
 const fact={sourceRunId:id,sourceTurnId:turnId,number:1,citationNumber:1,reference:ref};
 const record:ResearchRecord={id,turnId,conversationId:randomUUID(),created:1,updated:2,question:"Question",researchDelivery:{schema:1,version:"a".repeat(64),receipts:[]},
  result:{message:"Original answer",answerReferenceFacts:[fact],answerNotes:{references:[ref],sources:[],limitation:"",followUp:"",reviewed:1,elapsedMs:1,executor:"unit"}}};
 const objects=archivedResearchObjects(record);
 assert.deepEqual(objects.map(o=>o.ref.kind),["answer","citation"]);
 assert.ok(objects.every(o=>o.actions.length===1&&o.actions[0]==="read"));
 const restored=await parseResearchRecord(Response.json({...record,researchObjects:[{actions:["expand"]}]}),id);
 assert.deepEqual(restored.researchObjects,objects);
 for(const change of [{sourceRunId:randomUUID()},{sourceTurnId:randomUUID()},{citationNumber:2},{reference:{...ref,id:"other"}}])
  assert.equal(archivedResearchObjects({...record,result:{...record.result,answerReferenceFacts:[{...fact,...change}]}}).length,1);
 assert.deepEqual(archivedResearchObjects({...record,researchDelivery:undefined}),[]);
});

test("operation archive references retain the batch identity and never confer expansion or research",()=>{
 const batchId=randomUUID(),operationId=randomUUID();
 const view:WorkspaceDiscoveryView={version:1,query:"term",actionId:randomUUID(),revision:3,operationId,conversationId:randomUUID(),status:"complete",
  result:{query:"term",batchId,complete:false,truncated:true,items:[{kind:"dataset",id:"one",title:"unit",source:"catalogue"}]}};
 const [one]=archivedOperationObjects(view);
 assert.deepEqual(one.origin,{operationId,batchId,itemId:"one"});assert.deepEqual(one.actions,["read"]);
 assert.notEqual(archivedOperationObjects({...view,revision:4})[0].ref.version,one.ref.version);
 assert.deepEqual(archivedOperationObjects({...view,status:"cancelled"}),[]);
});
