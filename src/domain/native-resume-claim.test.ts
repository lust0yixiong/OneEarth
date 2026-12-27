import {registerHooks} from "node:module";
import {randomUUID} from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import {activateAccount,stopAccount} from "./account-runtime";
import {acquireTaskAccess} from "./runtime-client";
import {workspaceDiscoveryAccessHeader} from "./workspace-discovery";
const hooks=registerHooks({resolve(specifier,context,next){
 if(specifier==="@ag-ui/client")return {shortCircuit:true,url:"data:text/javascript,export class HttpAgent{constructor(){throw Error('unexpected submit')}}"};
 return next(specifier,context);
}});
const {readClaimedNativeTurn,recoverNativeChat}=await import("./native-chat-client");
hooks.deregister();
const parent={runId:randomUUID(),turnId:randomUUID(),threadId:randomUUID()};
const child={runId:randomUUID(),turnId:randomUUID(),threadId:parent.threadId};
const other={...child,runId:randomUUID(),turnId:randomUUID()};
const claim={id:parent.runId,status:"resolved" as const,resumedBy:child.runId,prompt:{kind:"chat" as const,question:"unit"}};
const status={id:child.runId,status:"complete",conversationId:parent.threadId,turnId:child.turnId,resumeParentRunId:parent.runId};
const archive={...status,question:"same text",result:{message:"unit"}};
const signal=new AbortController().signal;

test("the parent claim, optional location, child state and readable archive must agree before recovery",async t=>{
 let current:unknown=status,denied=false,calls=0;
 t.mock.method(globalThis,"fetch",async(url:string,init:RequestInit)=>{
  calls++;assert.equal(init.method??"GET","GET");
  if(denied&&url.endsWith("/record"))return new Response(null,{status:404});
  return Response.json(url.endsWith("/record")?archive:current);
 });
 for(const location of [other.runId,"","/api/tasks/"+child.runId,"https://unit.invalid/api/tasks/"+child.runId])
  assert.equal(await readClaimedNativeTurn(parent,claim,signal,other,location),undefined);
 assert.equal(await readClaimedNativeTurn(parent,{...claim,id:other.runId},signal),undefined);
 assert.equal(await readClaimedNativeTurn(parent,claim,signal,{...child,threadId:randomUUID()}),undefined);
 assert.equal(calls,0);
 for(const mismatch of [{resumeParentRunId:undefined},{resumeParentRunId:other.runId},{conversationId:randomUUID()},{turnId:parent.turnId},{id:other.runId}]){
  current={...status,...mismatch};assert.equal(await readClaimedNativeTurn(parent,claim,signal,other),undefined);
 }
 current=status;denied=true;assert.equal(await readClaimedNativeTurn(parent,claim,signal,child),undefined);
 denied=false;
 assert.deepEqual(await readClaimedNativeTurn(parent,claim,signal,other,child.runId),child);
 assert.deepEqual(await readClaimedNativeTurn(parent,claim,signal,child),child);
 assert.equal(await readClaimedNativeTurn(parent,claim,signal,{...child,turnId:randomUUID()}),undefined);
 await assert.rejects(acquireTaskAccess(child.runId,signal));
});

test("a child uses its own expiring account grant, never its parent grant or an anonymous retry",async t=>{
 const previousWindow=Object.getOwnPropertyDescriptor(globalThis,"window");
 const previousLocation=Object.getOwnPropertyDescriptor(globalThis,"location");
 Object.defineProperty(globalThis,"window",{value:globalThis,configurable:true});
 Object.defineProperty(globalThis,"location",{value:new URL("https://unit.invalid"),configurable:true});
 const principal={accountId:randomUUID(),workspaceId:randomUUID()};
 const grant={runId:child.runId,accessKey:"a".repeat(64),expiresAt:Date.now()+60000};
 const prior=globalThis.fetch;
 let gets=0,posts=0;
 globalThis.fetch=async(url,init)=>{
  assert.equal(new Headers(init?.headers).get("X-OneEarth-Workspace"),principal.workspaceId);
  if(init?.method==="POST"){posts++;assert.equal(url,"/api/tasks/"+child.runId+"/access");return Response.json(grant);}
  gets++;assert.equal(new Headers(init?.headers).get(workspaceDiscoveryAccessHeader)===grant.accessKey,true);
  return Response.json(String(url).endsWith("/record")?archive:status);
 };
 activateAccount(principal,()=>{},()=>undefined);
 t.after(()=>{
  stopAccount();globalThis.fetch=prior;
  for(const [key,previous] of [["window",previousWindow],["location",previousLocation]] as const){
   if(previous)Object.defineProperty(globalThis,key,previous);else Reflect.deleteProperty(globalThis,key);
  }
 });
 const key=await acquireTaskAccess(child.runId,signal);
 for(const wrong of [{...key,runId:parent.runId},{...key,expiresAt:Date.now()-1}])
  await assert.rejects(readClaimedNativeTurn(parent,claim,signal,other,undefined,wrong));
 assert.equal(gets,0);
 const winner=await readClaimedNativeTurn(parent,claim,signal,other,undefined,key);
 assert.deepEqual(winner,child);assert.ok(!JSON.stringify(winner).includes(key.accessKey));
 const result=await recoverNativeChat(winner!,AbortSignal.timeout(1000),{onAccepted(){},onLifecycle(){}});
 assert.equal(result.record?.id,child.runId);assert.equal(posts,1);assert.equal(gets,4);
});
