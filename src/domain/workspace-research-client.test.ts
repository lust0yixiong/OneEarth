import assert from "node:assert/strict";
import test from "node:test";
import {submitWorkspaceResearchOperation,readWorkspaceResearchOperation} from "./workspace-research-client";
const conversationId="00000000-0000-4000-8000-000000000001",actionId="00000000-0000-4000-8000-000000000002",
 operationId="00000000-0000-4000-8000-000000000003",stepId="00000000-0000-4000-8000-000000000004";
const action={kind:"clear-research-range",actionId,expectedRevision:1} as const,accessKey="a".repeat(64);
test("research client distinguishes a pending admission from a business write and reads its original action",async()=>{
 const fetchOriginal=globalThis.fetch;const methods:string[]=[];
 const identity={conversationId,actionId,operationId,stepId};
 globalThis.fetch=async(_url,options)=>{methods.push(options?.method??"GET");return Response.json({...identity,status:"accepted"},{status:options?.method==="POST"?202:200});};
 try{
  const admitted=await submitWorkspaceResearchOperation(conversationId,action,accessKey);assert.equal(admitted.status,"accepted");
  assert.equal("state" in admitted,false);
  assert.deepEqual(await readWorkspaceResearchOperation(conversationId,actionId,accessKey),admitted);
  assert.deepEqual(methods,["POST","GET"]);
 }finally{globalThis.fetch=fetchOriginal;}
});
test("research client accepts only the exact action's applied business state",async()=>{
 const fetchOriginal=globalThis.fetch;
 const identity={conversationId,actionId,operationId,stepId};
 const state={conversationId,revision:2,actionId,range:null};
 globalThis.fetch=async()=>Response.json({...state,...identity,status:"applied",state});
 try{const applied=await submitWorkspaceResearchOperation(conversationId,action,accessKey);assert.equal(applied.status,"applied");}
 finally{globalThis.fetch=fetchOriginal;}
 globalThis.fetch=async()=>Response.json({...identity,status:"applied",state:{...state,actionId:operationId}});
 try{await assert.rejects(submitWorkspaceResearchOperation(conversationId,action,accessKey));}
 finally{globalThis.fetch=fetchOriginal;}
});
