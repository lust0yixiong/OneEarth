import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test,{type TestContext} from "node:test";
import {delegationScope,resolveOwner,verifyOwner} from "./discovery-delegation-owner";
import {discoverThroughA2A,stopAcceptedDiscovery,type DiscoveryA2AOptions,type DiscoveryBusinessInput} from "./discovery-a2a-client";
import type {DurableDelegation} from "./runtime-step";

const a={origin:"http://127.0.0.1:11111",providerId:"a",ledgerId:"ledger-a",revision:"a1",
 serviceVersion:"1.0.0",protocolBinding:"HTTP+JSON",protocolVersion:"1.0",skills:{"oneearth.discovery":"v1"},
 permissions:["read","submit","lookup","cancel","continue","subscribe"],streaming:true,expiresAt:Date.now()+60_000,
 recoveryTokenEnv:"ONEEARTH_DISCOVERY_A_RECOVERY_TOKEN"};
const b={...a,origin:"http://127.0.0.1:11112",providerId:"b",ledgerId:"ledger-b",revision:"b1",recoveryTokenEnv:"ONEEARTH_DISCOVERY_B_RECOVERY_TOKEN"};
const taskId=randomUUID(),contextId=randomUUID();
const input:DiscoveryBusinessInput={query:"offline fixture",history:[],references:[],currentDatasets:[],scope:{} as DiscoveryBusinessInput["scope"]};
const kind="oneearth.discovery.request.v1";
const working={id:taskId,contextId,status:{state:"TASK_STATE_WORKING"}};
function fixture(t:TestContext){
 const env={ONEEARTH_DISCOVERY_ROUTES:JSON.stringify({routes:[a,b]}),ONEEARTH_DISCOVERY_URL:a.origin,
  ONEEARTH_DISCOVERY_A_RECOVERY_TOKEN:"a".repeat(40),ONEEARTH_DISCOVERY_B_RECOVERY_TOKEN:"b".repeat(40)};
 for(const [key,value] of Object.entries(env)){
  const old=process.env[key];process.env[key]=value;
  t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
 }
 const scope=delegationScope({runId:randomUUID(),conversationId:randomUUID()},randomUUID());
 const entry:DurableDelegation={messageId:randomUUID(),inputHash:"original",operation:"discover",events:[]};
 const saved:DurableDelegation[]=[];
 const calls:{url:URL;init:RequestInit}[]=[];
 const responses:(Response|Error)[]=[];
 t.mock.method(globalThis,"fetch",async(url:URL,init:RequestInit)=>{
  calls.push({url,init});
  const next=responses.shift();
  if(!next||next instanceof Error)throw next??Error("unexpected request");
  return next;
 });
 const persist=async()=>{saved.push(structuredClone(entry));};
 const run=(options:DiscoveryA2AOptions={},body:Parameters<typeof discoverThroughA2A>[1]=input)=>
  discoverThroughA2A((options.durable??entry).messageId,body,AbortSignal.timeout(3000),()=>{},{
   durable:entry,persist,scope,park:async()=>{throw Error("parked");},
   onAccepted:async binding=>{entry.binding=binding;await persist();},...options});
 const resume=(...args:Parameters<typeof run>)=>assert.rejects(run(...args),/parked/);
 return {entry,scope,saved,persist,calls,responses,resume,run};
}

test("persist before send, save lookup id before GET, rotate only on the original ledger",async t=>{
 const {entry,saved,calls,responses,resume}=fixture(t);
 responses.push(Error("lost"));
 await resume();
 assert.equal(calls.length,1);
 const submitted=saved.find(e=>e.submitted)!;
 assert.equal(submitted.owner?.ledgerId,a.ledgerId);
 assert.equal(submitted.owner?.recovery,"lookup-only");
 assert.ok(submitted.envelope);
 assert.doesNotMatch(JSON.stringify(submitted),/127\.0\.0\.1|a{40}/);
 const rotated={...a,origin:"http://127.0.0.1:11113",revision:"a2",replaces:["a1"],recoveryTokenEnv:"ONEEARTH_DISCOVERY_NEXT_RECOVERY_TOKEN"};
 process.env.ONEEARTH_DISCOVERY_URL=b.origin;
 process.env.ONEEARTH_DISCOVERY_ROUTES=JSON.stringify({routes:[a,b,{...rotated,ledgerId:"replacement"}]});
 await resume();assert.equal(entry.issue,"unavailable");assert.equal(calls.length,1);
 process.env.ONEEARTH_DISCOVERY_ROUTES=JSON.stringify({routes:[{...a,origin:rotated.origin},b]});
 await resume();assert.equal(entry.issue,"unavailable");assert.equal(calls.length,1);
 process.env.ONEEARTH_DISCOVERY_ROUTES=JSON.stringify({routes:[a,b,rotated]});
 const old=process.env.ONEEARTH_DISCOVERY_NEXT_RECOVERY_TOKEN;
 t.after(()=>{if(old===undefined)delete process.env.ONEEARTH_DISCOVERY_NEXT_RECOVERY_TOKEN;else process.env.ONEEARTH_DISCOVERY_NEXT_RECOVERY_TOKEN=old;});
 process.env.ONEEARTH_DISCOVERY_NEXT_RECOVERY_TOKEN="c".repeat(40);
 responses.push(Response.json({idempotentReplay:true,taskId}),Error("snapshot lost"),Response.json(working));
 await resume();assert.ok(saved.some(e=>e.receipt?.taskId===taskId&&!e.binding));
 await resume();assert.equal(entry.binding?.contextId,contextId);
 assert.deepEqual(calls.map(c=>c.url.origin),[a.origin,rotated.origin,rotated.origin,rotated.origin]);
 assert.equal(new Headers(calls[1].init.headers).get("authorization"),"Bearer "+"c".repeat(40));
 assert.equal(entry.submissionAttempts,1);
 await resume({}, {...input,query:"different"});assert.equal(entry.issue,"conflict");assert.equal(calls.length,4);
});

test("missing history never probes the default, exact evidence restores only its original step",async t=>{
 const {entry,scope,calls,responses,resume}=fixture(t);
 entry.request={kind,input:{...input}};
 const original=verifyOwner(entry,scope);
 delete entry.owner;entry.submitted=true;entry.submissionAttempts=1;
 process.env.ONEEARTH_DISCOVERY_URL=b.origin;
 await resume();assert.equal(entry.issue,"unconfirmed");assert.equal(calls.length,0);
 const receipt={owner:original,source:"deployment-log-and-receipt",taskId,contextId};
 process.env.ONEEARTH_DISCOVERY_ROUTES=JSON.stringify({routes:[a,b],receipts:[receipt]});
 responses.push(Response.json(working));await resume();
 assert.equal(calls.length,1);assert.equal(calls[0].url.origin,a.origin);
 assert.equal(calls[0].url.pathname,"/tasks/"+taskId);
 assert.equal(entry.binding?.owner?.evidence,receipt.source);
 await resume({scope:{...scope,stepId:randomUUID()}});
 assert.equal(entry.issue,"conflict");assert.equal(calls.length,1);
});

test("a lost lookup-only send never replays, even if policy changes. A new message selects B",async t=>{
 const {entry,calls,responses,resume,scope}=fixture(t);
 responses.push(Error("lost"),Response.json({idempotentReplay:true,code:"DELEGATION_NOT_FOUND"},{status:404}));
 await resume();process.env.ONEEARTH_DISCOVERY_URL=b.origin;
 await resume({recovery:"legacy",authorizeReplay:async()=>true});
 assert.deepEqual(calls.map(c=>c.url.origin),[a.origin,a.origin]);assert.equal(entry.submissionAttempts,1);
 const fresh={messageId:randomUUID(),operation:"discover" as const,inputHash:"new",events:[]};
 responses.push(Error("lost"));await resume({durable:fresh,persist:async()=>{structuredClone(fresh);},scope:{...scope,stepId:randomUUID()}});
 assert.equal(calls[2].url.origin,b.origin);
});

test("legacy replay requires an explicit negative receipt and fresh authorization, capped at three",async t=>{
 const {entry,calls,responses,resume,run}=fixture(t);
 let allowed=false;
 const options={recovery:"legacy" as const,authorizeReplay:async()=>allowed};
 const missing=()=>Response.json({code:"DELEGATION_NOT_FOUND",idempotentReplay:true},{status:404});
 responses.push(Error("lost"),missing());await resume(options);await resume(options);
 assert.equal(entry.issue,"denied");assert.equal(entry.submissionAttempts,1);
 allowed=true;
 for(let i=0;i<2;i++){responses.push(missing(),Error("lost"));await resume(options);}
 responses.push(missing());await assert.rejects(run(options),/重送额度/);
 assert.equal(entry.submissionAttempts,3);
 assert.deepEqual(calls.filter(c=>c.init.method==="POST").map(c=>c.init.body),Array(3).fill(entry.envelope));
});

test("cancel races completion only on original provider and never cancels after a conflicting snapshot",async t=>{
 const {entry,scope,calls,responses,persist}=fixture(t);
 entry.request={kind,input:{...input}};verifyOwner(entry,scope);entry.receipt={taskId,contextId};
 process.env.ONEEARTH_DISCOVERY_URL=b.origin;
 responses.push(Response.json({...working,contextId:"foreign"}));
 await assert.rejects(stopAcceptedDiscovery(entry,persist),/不匹配/);
 responses.push(Response.json(working),Response.json({error:{details:[{domain:"a2a-protocol.org",reason:"TASK_NOT_CANCELABLE"}]}},{status:409}),
  Response.json({...working,status:{state:"TASK_STATE_COMPLETED"}}));
 assert.equal(await stopAcceptedDiscovery(entry,persist),"TASK_STATE_COMPLETED");
 assert.deepEqual(calls.map(c=>c.init.method??"GET"),["GET","GET","POST","GET"]);
 assert.ok(calls.every(c=>c.url.origin===a.origin));
});

test("a continuation snapshots A and sends its own identity with the original task and context",async t=>{
 const {entry,scope,calls,responses,resume}=fixture(t);
 const parent=verifyOwner({...entry,messageId:randomUUID(),request:{kind,input:{...input}}},{...scope,stepId:randomUUID()});
 process.env.ONEEARTH_DISCOVERY_URL=b.origin;
 const wait={...working,status:{state:"TASK_STATE_INPUT_REQUIRED"},artifacts:[{artifactId:"saved",parts:[{
  data:{kind:"oneearth.discovery.event.v1",event:{seq:5,result:{plan:{},papers:[],haina:[],searches:[],sourceStatus:[],issues:[]}}}}]}]};
 responses.push(Response.json(wait),Response.json({task:working}));
 await resume({target:{owner:parent,discoveryId:taskId,contextId},afterSeq:5},
  {continuedFrom:taskId,clarificationReply:{text:"original time",afterSeq:5}});
 assert.deepEqual(calls.map(c=>c.url.origin),[a.origin,a.origin]);
 const sent=JSON.parse(String(calls[1].init.body)).message;
 assert.equal(sent.taskId,taskId);assert.equal(sent.contextId,contextId);assert.equal(sent.messageId,entry.messageId);
 assert.equal(entry.owner?.parent?.messageId,parent.messageId);
 process.env.ONEEARTH_DISCOVERY_ROUTES=JSON.stringify({routes:[{...a,streaming:false},b]});
 assert.throws(()=>resolveOwner(entry.owner,"subscribe"),/无权/);
});

test("no submission on persistence failure, expired permission or unavailable configuration",async t=>{
 const {entry,calls,run,resume}=fixture(t);
 await assert.rejects(run({persist:async()=>{throw Error("lease lost");}}),/持久化/);
 process.env.ONEEARTH_DISCOVERY_ROUTES=JSON.stringify({routes:[{...a,expiresAt:1},b]});
 await resume();assert.equal(entry.issue,"denied");
 delete process.env.ONEEARTH_DISCOVERY_ROUTES;
 await resume();assert.equal(entry.issue,"unavailable");assert.equal(calls.length,0);
});

test("a conflicting receipt cannot replace a known context or roll a terminal task back to working",async t=>{
 const {entry,calls,responses,resume,run}=fixture(t);
 responses.push(Response.json({task:working}));
 await resume();assert.equal(entry.binding?.contextId,contextId);
 responses.push(Response.json({...working,status:{state:"TASK_STATE_COMPLETED"}}));
 await assert.rejects(run(),/没有可恢复的发现结果/);
 assert.equal(entry.receipt?.state,"TASK_STATE_COMPLETED");
 responses.push(Response.json(working));await resume();
 assert.equal(entry.issue,"conflict");assert.equal(entry.receipt?.state,"TASK_STATE_COMPLETED");
 await resume();assert.equal(calls.length,3);
});

test("lookup fingerprint conflicts remain frozen and never issue a task read or replay",async t=>{
 const {entry,calls,responses,resume}=fixture(t);
 responses.push(Error("lost"),Response.json({taskId,idempotentReplay:true,fingerprint:"different"}));
 await resume();await resume();await resume();
 assert.equal(entry.issue,"conflict");assert.equal(entry.receipt,undefined);assert.equal(calls.length,2);
});

test("a terminal status is persisted before returning to a caller without a stop ledger",async t=>{
 const {entry,scope,saved,persist,calls,responses}=fixture(t);
 entry.request={kind,input:{...input}};
 verifyOwner(entry,scope);
 for(const checks of [undefined,{beforeFollowUp:async()=>assert.fail("terminal receipt needs no follow-up")}]){
  entry.receipt={taskId,contextId};
  responses.push(Response.json({...working,status:{state:"TASK_STATE_COMPLETED"}}));
  assert.equal(await stopAcceptedDiscovery(entry,persist,checks),"TASK_STATE_COMPLETED");
  assert.equal(saved.length,calls.length);
  assert.deepEqual(saved.at(-1)?.receipt,{taskId,contextId,state:"TASK_STATE_COMPLETED"});
 }
 assert.deepEqual(calls.map(c=>c.init.method??"GET"),["GET","GET"]);
});
