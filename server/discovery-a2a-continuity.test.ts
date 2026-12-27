import {delegationScope} from "./discovery-delegation-owner";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import test,{type TestContext} from "node:test";
import express from "express";
import {toolsOff} from "../src/domain/deepseek-tools";
import {discoverThroughA2A,readSourcesThroughA2A,type DiscoveryA2AOptions} from "./discovery-a2a-client";
import {unconfirmedDiscoverySubmission} from "./discovery-delegation-recovery";
import {discoveryDelegationLookupPath,discoveryRequestFingerprint} from "./discovery-request-fingerprint";
import type {RuntimeActionContext} from "./runtime-action-domain";
import type {DurableDelegation} from "./runtime-step";
import {scopedQuestionContext} from "../src/domain/question-scope";
import {discoveryActionDomain} from "./workspace-discovery-action-domain";
import {buildRuntimeWebTargets,workspaceWebResearchDomain} from "./workspace-web-research";

async function listener(t:TestContext,app:express.Express){
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const addr=server.address();assert.ok(addr&&typeof addr!=="string");
 t.after(async()=>{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));});
 return "http://127.0.0.1:"+addr.port;
}
const query="Locate the original field report.";
const source="https://example.org/field-report.pdf";

test("fresh discovery and web admissions freeze lookup-only while historical sessions retain their protocol",async()=>{
 const web=workspaceWebResearchDomain(),contact={query,context:scopedQuestionContext([],null)} as NonNullable<RuntimeActionContext["body"]>;
 const c={operationId:randomUUID(),stepId:randomUUID(),conversationId:randomUUID(),actionId:randomUUID(),accessHash:"fixture",
  confirmed:true,body:contact,frozen:{researchRevision:0},webTargets:buildRuntimeWebTargets(contact)};
 for(const revision of [undefined,"flash-structured.v9","flash-structured.v10","flash-structured.v11"]){
  const context={...c,...(revision?{executorBinding:{adapter:{revision}} as RuntimeActionContext["executorBinding"]}:{})};
  const find=await discoveryActionDomain.prepare(null as never,context,{capability:"find_materials",query});
  const search=await web.prepare(null as never,context,{capability:"research_web",proposal:{mode:"search",query}});
  assert.equal(find.input.discoveryRecovery,revision==="flash-structured.v9"?undefined:"lookup-only");
  assert.equal(search.input.discoveryRecovery,find.input.discoveryRecovery);
 }
});

for(const read of [false,true])test((read?"exact web read":"discovery and independent web search")+" only look up an uncertain old accept after replacing the receiver",async t=>{
 const oldUrl=process.env.ONEEARTH_DISCOVERY_URL,oldToken=process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN;
 const token="local-continuity-test-only-".repeat(2);
 process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN=token;
 t.after(()=>{
  if(oldUrl===undefined)delete process.env.ONEEARTH_DISCOVERY_URL;else process.env.ONEEARTH_DISCOVERY_URL=oldUrl;
  if(oldToken===undefined)delete process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN;else process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN=oldToken;
 });
 const old=express(),replacement=express(),messageId=randomUUID(),originalTask=randomUUID();
 const acceptedBodies:{kind:string;input:Record<string,unknown>}[]=[];
 let oldLookups=0,newLookups=0,newPosts=0;
 function verifyLookup(req:express.Request){
  assert.equal(req.params.messageId,messageId);
  assert.equal(req.get("authorization"),"Bearer "+token);
  const {kind,input}=acceptedBodies[0];
  assert.equal(req.get("X-OneEarth-Request-Fingerprint"),discoveryRequestFingerprint(kind,input));
 }
 old.use(express.json({type:"application/a2a+json"}));
 old.post("/message:send",(req,res)=>{
  assert.equal(req.body.message.messageId,messageId);
  acceptedBodies.push(req.body.message.parts[0].data);
  // The old receiver has already recorded the accepted request and Task. Its
  // acknowledgement is intentionally lost before the next process takes over.
  res.destroy();
 });
 old.get(discoveryDelegationLookupPath+"/:messageId",(req,res)=>{
  verifyLookup(req);oldLookups++;
  res.json({idempotentReplay:true,taskId:originalTask});
 });
 const selected=read?{sourceReadResult:{searches:[],papers:[],issues:[]}}:{
  result:{plan:{dataQuestion:query},papers:[],haina:[],searches:[],issues:[],sourceStatus:[]}};
 old.get("/tasks/:id",(req,res)=>{
  assert.equal(req.params.id,originalTask);
  res.type("application/a2a+json").json({id:originalTask,status:{state:"TASK_STATE_COMPLETED"},artifacts:[
   {artifactId:"original-result",parts:[{data:{kind:"oneearth.discovery.event.v1",event:{seq:1,...selected}}}]},
  ]});
 });
 replacement.get(discoveryDelegationLookupPath+"/:messageId",(req,res)=>{
  verifyLookup(req);newLookups++;
  res.status(404).json(newLookups===1?{error:"ordinary not found"}:{code:"DELEGATION_NOT_FOUND",idempotentReplay:true});
 });
 replacement.post("/message:send",(_req,res)=>{newPosts++;res.status(409).json({error:"unexpected duplicate"});});
 const originalUrl=await listener(t,old),replacementUrl=await listener(t,replacement);
 const originalRoutes=process.env.ONEEARTH_DISCOVERY_ROUTES;
 t.after(()=>{if(originalRoutes===undefined)delete process.env.ONEEARTH_DISCOVERY_ROUTES;else process.env.ONEEARTH_DISCOVERY_ROUTES=originalRoutes;});
 const route={providerId:"a",ledgerId:"a1",revision:"a1",origin:originalUrl,serviceVersion:"1.0.0",
  protocolVersion:"1.0",protocolBinding:"HTTP+JSON",skills:{"oneearth.discovery":"v1","oneearth.source.read":"v1"},
  expiresAt:Date.now()+60_000,permissions:["read","submit","lookup"],recoveryTokenEnv:"ONEEARTH_DISCOVERY_RECOVERY_TOKEN"};
 process.env.ONEEARTH_DISCOVERY_ROUTES=JSON.stringify({routes:[route,{...route,providerId:"b",ledgerId:"b1",revision:"b1",origin:replacementUrl}]});
 const scope=delegationScope({runId:messageId,conversationId:randomUUID()},messageId);
 const parked=Error("worker parked");
 let checkpoint:DurableDelegation={operation:read?"read":"discover",messageId,inputHash:"frozen-input",events:[]};
 function resume(){
  // Every invocation receives a fresh copy of only the persisted checkpoint,
  // just as a replacement worker would after a process restart.
  const durable=structuredClone(checkpoint);
  const options:DiscoveryA2AOptions={durable,scope,recovery:"lookup-only",persist:async()=>{checkpoint=structuredClone(durable);},
   authorizeReplay:async()=>assert.fail("Absent continuity may never ask for replay authority."),
   onAccepted:async binding=>{
    durable.binding=binding;
    checkpoint=structuredClone(durable);
   },park:async()=>{throw parked;}};
  const signal=AbortSignal.timeout(5000);
  if(read)return readSourcesThroughA2A(messageId,{question:query,targets:[{kind:"web",url:source,title:"Original report"}]},signal,()=>{},options);
  const {filters,selection,caseId,citation,attachedScope}=scopedQuestionContext([],null);
  return discoverThroughA2A(messageId,{query,history:[],references:[],currentDatasets:[],deepseekTools:toolsOff,
   scope:{filters,selection,caseId,citation,attachedScope}},signal,()=>{},options);
 }
 process.env.ONEEARTH_DISCOVERY_URL=originalUrl;
 await assert.rejects(resume(),error=>error===parked);
 assert.equal(checkpoint.submissionAttempts,1);assert.equal(checkpoint.binding,undefined);
 process.env.ONEEARTH_DISCOVERY_URL=replacementUrl;
 const routes=process.env.ONEEARTH_DISCOVERY_ROUTES;
 process.env.ONEEARTH_DISCOVERY_ROUTES=JSON.stringify({routes:[{...route,ledgerId:"unproven"}]});
 await assert.rejects(resume(),error=>error===parked);
 await assert.rejects(resume(),error=>error===parked);
 assert.equal(newLookups,0);assert.equal(newPosts,0);assert.equal(acceptedBodies.length,1);
 assert.equal(checkpoint.submissionAttempts,1);assert.equal(checkpoint.binding,undefined);
 const {kind,input}=acceptedBodies[0];
 assert.deepEqual(unconfirmedDiscoverySubmission(checkpoint),{messageId,kind,fingerprint:discoveryRequestFingerprint(kind,input)});
 process.env.ONEEARTH_DISCOVERY_ROUTES=routes;
 assert.deepEqual(await resume(),read?selected.sourceReadResult:selected.result);
 assert.equal(oldLookups,1);assert.equal((checkpoint as DurableDelegation).binding?.discoveryId,originalTask);assert.equal(acceptedBodies.length,1);
 assert.equal(unconfirmedDiscoverySubmission(checkpoint),undefined);
});
