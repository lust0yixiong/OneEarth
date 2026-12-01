import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {executorAccessHash,executorAuthorizedSources} from "./executor-run-authority";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import type {TaskStore} from "./task-store";

function fixture(){
 const conversationId=randomUUID(),runId=randomUUID(),turnId=randomUUID(),key="a".repeat(64),hash=executorAccessHash(key);
 const ids=["ffffffff-ffff-4fff-8fff-ffffffffffff","00000000-0000-4000-8000-000000000000"];
 const ops:RuntimeOperation[]=ids.map((operationId,index)=>({type:"workspace-operation",operationId,runId,turnId,activeRunId:runId,activeTurnId:turnId,
  conversationId,kind:"discover-materials",status:"complete",input:{query:"原资料 "+index,accessHash:hash,researchRevision:1,executorCycle:index,executorCallOrder:0},
  result:{result:{batchId:operationId,query:"原资料 "+index,complete:true,items:[{kind:"dataset",id:"haina:"+index,title:"原第"+(index+1)+"批",source:"固定目录"}]}}}));
 const authority={conversation_id:conversationId,turn_id:turnId,access_hash:hash,source_bindings:[]};
 const operations={read:async(id:string)=>ops.find(op=>op.operationId===id),listForRun:async()=>[ops[1],ops[0]],
  transaction:async(work:(db:unknown)=>unknown)=>work({query:async()=>({rows:[authority]})})} as unknown as RuntimeOperationsStore;
 const tasks={get:async()=>({id:runId,status:"complete",body:JSON.stringify({conversationId,turnId,query:"找两批"})}),
  terminal:async()=>({result:{message:"两批资料已保存。"}}),workspaceDiscoveryArchive:async()=>({executorRunId:runId})} as unknown as TaskStore;
 return {conversationId,runId,turnId,key,ops,authority,operations,tasks};
}

test("authorized parent materials keep cycle order even when operation UUID order is reversed",async()=>{
 const f=fixture();assert.ok(f.ops[0].operationId>f.ops[1].operationId);
 const source=await executorAuthorizedSources(f.operations,f.tasks,f.conversationId,f.runId,{discoveryRunReference:{runId:f.runId,accessKey:f.key}});
 assert.deepEqual(source.materials.map(item=>item.batchId),f.ops.map(op=>op.operationId));
 assert.deepEqual(source.materialContexts.map(item=>item.operationId),f.ops.map(op=>op.operationId));
 assert.equal(source.materials[1].items[0].title,"原第2批");assert.ok(!JSON.stringify(source).includes(f.key));
});

test("protected parent capabilities cannot be omitted, replaced, moved to another conversation or attached to another parent",async()=>{
 const f=fixture();
 await assert.rejects(executorAuthorizedSources(f.operations,f.tasks,f.conversationId,f.runId));
 await assert.rejects(executorAuthorizedSources(f.operations,f.tasks,f.conversationId,f.runId,{discoveryRunReference:{runId:f.runId,accessKey:"b".repeat(64)}}));
 await assert.rejects(executorAuthorizedSources(f.operations,f.tasks,randomUUID(),f.runId,{discoveryRunReference:{runId:f.runId,accessKey:f.key}}));
 await assert.rejects(executorAuthorizedSources(f.operations,f.tasks,f.conversationId,randomUUID(),{discoveryRunReference:{runId:f.runId,accessKey:f.key}}));
 f.authority.turn_id=randomUUID();
 await assert.rejects(executorAuthorizedSources(f.operations,f.tasks,f.conversationId,f.runId,{discoveryRunReference:{runId:f.runId,accessKey:f.key}}));
});


test("a working operation's mutable result is not an authorized historical source",async()=>{
 const f=fixture();f.ops[0].status="running";
 await assert.rejects(executorAuthorizedSources(f.operations,f.tasks,f.conversationId,undefined,{discoveryReference:{operationId:f.ops[0].operationId,batchId:f.ops[0].operationId,accessKey:f.key}}));
});


test("legacy batch identities stay distinct from operation identities, including a shared batch under different operations",async()=>{
 const f=fixture(),batchId=randomUUID();
 for(const op of f.ops)(op.result!.result as {batchId:string}).batchId=batchId;
 const result=await executorAuthorizedSources(f.operations,f.tasks,f.conversationId,f.runId,{discoveryRunReference:{runId:f.runId,accessKey:f.key}});
 assert.deepEqual(result.sources.map(source=>[source.operationId,source.batchId]),f.ops.map(op=>[op.operationId,batchId]));
 assert.deepEqual(result.materialContexts.map(source=>[source.operationId,source.batchId]),f.ops.map(op=>[op.operationId,batchId]));
 assert.deepEqual(result.materials.map(material=>material.batchId),[batchId,batchId]);
 await assert.rejects(executorAuthorizedSources(f.operations,f.tasks,f.conversationId,undefined,{discoveryReference:{operationId:f.ops[0].operationId,batchId:randomUUID(),accessKey:f.key}}));
});
