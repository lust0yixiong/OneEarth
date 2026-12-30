import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {once} from "node:events";
import {randomUUID} from "node:crypto";
import {openTaskStore,TaskParked} from "./task-store";
import {createRuntimeStep,runtimeStepContext,isRuntimeStep} from "./runtime-step";
import {discoveryRequestFingerprint} from "./discovery-request-fingerprint";
import {researchExecutor} from "./research-executor";
import {emptyFilters} from "../src/domain/spatial";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {RuntimeWebToolAuthority} from "./runtime-web-tool-store";
const url="https://example.org/exact-source";
const body=():RuntimeTurnInput=>({query:"读取这个确切来源 "+url,conversationId:randomUUID(),turnId:randomUUID(),history:[],config:{executor:"codex",model:"gpt-6-luna"},deepseekTools:{search:false,fetch:false},context:{filters:emptyFilters(),caseId:null,selection:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"fixture"}}});

for(const mode of ["restore-progress","expired","revoked","no-replay-hook"] as const)test("exact source durable read keeps its material, original grant and wire: "+mode,{timeout:8000},async t=>{
 const tasks=openTaskStore(":memory:"),id=randomUUID(),input=body();tasks.submit(id,input);tasks.claim();
 const old=process.env.ONEEARTH_DISCOVERY_URL,oldToken=process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN;process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN="test-recovery-".repeat(4);
 let posts=0,ready=false,reserves=0,revokes=0,replayChecks=0;const submitted:any[]=[],taskId=randomUUID(),contextId=randomUUID();
 const run={engine:"Origin",query:url,requestUrl:url,status:"done",hits:[{engine:"Origin",url,title:"Exact source",snippet:"Exact source excerpt",stage:"page-excerpt",pageExcerpt:"Actual controlled excerpt preserved before cancellation."}]};
 const progress={artifactId:"progress",parts:[{data:{kind:"oneearth.discovery.event.v1",event:{seq:1,sourceReadProgress:{papers:[],searches:[run],issues:[]}}}}]};
 const result={artifactId:"result",parts:[{data:{kind:"oneearth.discovery.event.v1",event:{seq:2,sourceReadResult:{papers:[],searches:[run],issues:[]}}}}]};
 const snapshot=()=>({id:taskId,contextId,status:{state:ready?"TASK_STATE_COMPLETED":"TASK_STATE_WORKING"},artifacts:ready?[progress,result]:[progress]});
 const app=express();app.use(express.json({type:"application/a2a+json"}));
 const lookups:{messageId:string;fingerprint?:string;authorized:boolean}[]=[];
 let replayCalls=0;
 if(mode!=="restore-progress")app.get("/internal/discovery-delegations/:messageId",(req,_res,next)=>{
  lookups.push({messageId:req.params.messageId,fingerprint:req.get("x-oneearth-request-fingerprint"),
   authorized:req.get("authorization")==="Bearer "+process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN});
  next();
 });
 app.post("/message:send",(req,res)=>{posts++;submitted.push(req.body);if(mode!=="restore-progress"){res.destroy();return;}res.type("application/a2a+json").json({task:snapshot()});});
 app.get("/tasks/:id",(_req,res)=>res.type("application/a2a+json").json(snapshot()));
 app.get("/internal/discovery-delegations/:messageId",(_req,res)=>res.status(404).json({code:"DELEGATION_NOT_FOUND",idempotentReplay:true}));
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");process.env.ONEEARTH_DISCOVERY_URL="http://127.0.0.1:"+address.port;
 const priorRoutes=process.env.ONEEARTH_DISCOVERY_ROUTES,priorProtocol=process.env.ONEEARTH_DISCOVERY_PROTOCOL;
 t.after(()=>{
  if(priorRoutes===undefined)delete process.env.ONEEARTH_DISCOVERY_ROUTES;else process.env.ONEEARTH_DISCOVERY_ROUTES=priorRoutes;
  if(priorProtocol===undefined)delete process.env.ONEEARTH_DISCOVERY_PROTOCOL;else process.env.ONEEARTH_DISCOVERY_PROTOCOL=priorProtocol;
 });
 const restore=mode==="restore-progress";
 const route={origin:process.env.ONEEARTH_DISCOVERY_URL,providerId:"source-fixture",revision:"source-v1",ledgerId:"source-ledger",
  protocolBinding:"HTTP+JSON",protocolVersion:"1.0",serviceVersion:"1.0.0",skills:{"oneearth.source.read":"v1"},
  permissions:restore?["submit","read"]:["submit","lookup"],expiresAt:Date.now()+60_000,
  ...(!restore?{recoveryTokenEnv:"ONEEARTH_DISCOVERY_RECOVERY_TOKEN"}:{})};
 process.env.ONEEARTH_DISCOVERY_ROUTES=JSON.stringify({routes:[route]});
 process.env.ONEEARTH_DISCOVERY_PROTOCOL="a2a";
 t.after(()=>{server.closeAllConnections();server.close();tasks.close();if(old===undefined)delete process.env.ONEEARTH_DISCOVERY_URL;else process.env.ONEEARTH_DISCOVERY_URL=old;if(oldToken===undefined)delete process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN;else process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN=oldToken;});
 const grant="g".repeat(43),authority:RuntimeWebToolAuthority={reserve:async()=>{reserves++;return grant;},bind:async()=>{},revoke:async()=>{revokes++;},...(mode!=="no-replay-hook"?{canReplay:async(token:string,root:string,message:string)=>{assert.equal(token,grant);assert.equal(root,id);assert.equal(message,submitted[0].message.messageId);replayChecks++;return false;}}:{})};
 async function read(){const step=await createRuntimeStep(tasks,id,input,tasks.step(id),new AbortController().signal,()=>{});return runtimeStepContext.run(step,async()=>{
  if(mode!=="restore-progress"){
   // Count the actual replay gate even when the authority has no canReplay hook.
   const options=step.options.bind(step);
   step.options=(entry,callbacks)=>{
    const bound=options(entry,callbacks),authorize=bound.authorizeReplay;
    assert.ok(authorize);
    return {...bound,authorizeReplay:()=>{replayCalls++;return authorize();}};
   };
  }
  const executor=researchExecutor(input.config,input.deepseekTools,new AbortController().signal,{researchTaskId:id,authority});
  try{return await executor.read({action:"read",goal:"read exact source",targets:[{key:"web:"+url,kind:"web",basis:"question",title:"Exact source",url}],evidenceNeed:"read",reason:"explicit",clarification:null,researchIntent:{purpose:"read",task:"read",region:null,time:null,months:[]},conversationContext:"read"},input.query,{stage:()=>{},report:()=>{},onResult:material=>step.captureMaterial(material)});}
  finally{await executor.close();}
 });}
 await assert.rejects(read(),error=>error instanceof TaskParked);assert.equal(posts,1);assert.equal(reserves,1);assert.equal(revokes,0);
 if(mode==="restore-progress"){
  const first=tasks.step(id);assert.ok(isRuntimeStep(first));
  const entry=first.delegations[0];
  assert.ok(entry?.owner&&entry.binding&&entry.request);
  const owner=entry.owner,message=submitted[0].message;
  assert.deepEqual([owner.providerId,owner.revision,owner.ledgerId,owner.skillId,owner.skillVersion],
   [route.providerId,route.revision,route.ledgerId,"oneearth.source.read","v1"]);
  assert.deepEqual([owner.scope.runId,owner.scope.workspaceRef,owner.scope.stepId,owner.messageId,entry.messageId],
   [id,input.conversationId,message.messageId,message.messageId,message.messageId]);
  assert.deepEqual(entry.binding.owner,owner);
  assert.deepEqual([entry.binding.discoveryId,entry.binding.contextId,entry.receipt?.taskId,entry.receipt?.contextId],
   [taskId,contextId,taskId,contextId]);
  assert.deepEqual(entry.request,message.parts[0].data);
  assert.equal(owner.fingerprint,discoveryRequestFingerprint(entry.request.kind,entry.request.input));
  assert.equal(entry.grant,grant);assert.equal(entry.request.input.runtimeWebToolGrant,grant);
  assert.deepEqual(entry.request.input.targets,[{kind:"web",url,title:"Exact source"}]);
  assert.equal(entry.lastSeq,1);assert.deepEqual(entry.events,[progress.parts[0].data.event]);
  const materialCount=tasks.materialEvents(id).length;assert.equal(materialCount,1);
  await assert.rejects(read(),error=>error instanceof TaskParked);assert.equal(tasks.materialEvents(id).length,materialCount,"restoring progress must not append the old material again");
  ready=true;const sources=await read();assert.equal(sources[0].hits[0].pageExcerpt,run.hits[0].pageExcerpt);assert.equal(posts,1);assert.equal(reserves,1);assert.equal(revokes,1);assert.equal(tasks.materialEvents(id).length,2);
  const saved=tasks.step(id) as any;assert.equal(saved.delegations[0].lastSeq,2);assert.equal(saved.delegations[0].envelope,JSON.stringify(submitted[0]));assert.equal(saved.cancelledResult.runTrace.searches.length,1);
  const final=tasks.step(id);assert.ok(isRuntimeStep(final));
  const restored=final.delegations[0];assert.ok(restored);
  assert.deepEqual(restored.owner,owner);assert.deepEqual(restored.binding?.owner,owner);
  assert.equal(restored.envelope,entry.envelope);assert.equal(restored.grant,grant);
  assert.deepEqual(restored.events,[progress.parts[0].data.event,result.parts[0].data.event]);
 }else{
  // lookup-only parks before authorizeReplay. Historical grant refusals are covered in source-policy-boundary.test.ts.
  const first=tasks.step(id);assert.ok(isRuntimeStep(first));
  assert.equal(first.delegations.length,1);
  const original=first.delegations[0],message=submitted[0].message;
  assert.ok(original.owner&&original.request&&original.envelope);
  assert.equal(original.operation,"read");assert.equal(original.owner.recovery,"lookup-only");
  assert.deepEqual([original.messageId,original.owner.messageId,original.owner.scope.stepId],
   [message.messageId,message.messageId,message.messageId]);
  assert.deepEqual([original.owner.scope.runId,original.owner.scope.workspaceRef],[id,input.conversationId]);
  assert.equal(original.owner.inputHash,original.inputHash);
  assert.equal(original.reserved,true);assert.equal(original.grant,grant);
  assert.equal(original.submitted,true);assert.equal(original.submissionAttempts,1);
  assert.deepEqual(original.request,message.parts[0].data);
  assert.equal(original.request.input.runtimeWebToolGrant,grant);
  assert.deepEqual(original.request.input.targets,[{kind:"web",url,title:"Exact source"}]);
  assert.equal(original.envelope,JSON.stringify(submitted[0]));
  const fingerprint=discoveryRequestFingerprint(original.request.kind,original.request.input);
  assert.equal(original.owner.fingerprint,fingerprint);
  const parked=()=>tasks.events(id,0).filter(event=>event.workerReleased===true&&
   event.runtimePhase?.phase==="waiting-discovery"&&event.runtimePhase.operation==="read");
  assert.equal(parked().length,1);assert.equal(lookups.length,0);
  await assert.rejects(read(),error=>error instanceof TaskParked);
  const saved=tasks.step(id);assert.ok(isRuntimeStep(saved));
  assert.deepEqual(saved.delegations,[{...original,issue:"unconfirmed"}]);
  const entry=saved.delegations[0];
  assert.equal(entry.binding,undefined);assert.equal(entry.receipt,undefined);assert.equal(entry.result,undefined);
  assert.deepEqual(lookups,[{messageId:original.messageId,fingerprint,authorized:true}]);
  assert.equal(replayCalls,0);assert.equal(replayChecks,0);
  assert.equal(posts,1);assert.equal(reserves,1);assert.equal(revokes,0);
  assert.equal(parked().length,2);assert.equal(tasks.get(id)?.status,"running");
  assert.equal(tasks.terminal(id),undefined);assert.equal(tasks.materialEvents(id).length,0);
 }
});
