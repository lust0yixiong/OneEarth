import test from "node:test";
import assert from "node:assert/strict";
import {historyReply} from "./history-reply";
import {registerHooks} from "node:module";

// Archive checks must never start the streaming agent.
const hooks=registerHooks({resolve(specifier,context,next){
  if(specifier==="@ag-ui/client")return {shortCircuit:true,
    url:"data:text/javascript,export class HttpAgent { constructor(){ throw Error('unexpected streaming call') } }"};
  return next(specifier,context);
}});
const {readNativeInterrupt}=await import("./native-chat-client");
hooks.deregister();
import {workspaceDiscoveryAccessHeader} from "./workspace-discovery";

const id="806d5dbf-9ba7-4cbd-80d9-921dc33ca3f0";
const conversationId="3765c7bd-04cc-4a93-84f9-2bcd58a57ed7";
const turnId="ba0bb6b9-6382-49ea-b719-f73e382ead23";
const run={threadId:conversationId,runId:id,turnId};
const card={id,runtimeAction:true as const,status:"pending" as const,prompt:{kind:"chat" as const,
  options:[{id:"option-1",label:"2020年"},{id:"option-2",label:"2021年"}],question:"本条合成冰川研究需要哪个时段？"}};
const record={id,conversationId,turnId,question:"冰川研究",created:1,updated:2,interrupt:card,workspaceEffects:[],
  result:{message:card.prompt.question,clarification:true,clarificationPrompt:card.prompt,workspaceDiscoveries:[],runtimeActionReceipts:[]}};
const task={id,conversationId,turnId,status:"complete"};
const grant={runId:id,accessKey:"a".repeat(64),expiresAt:Date.now()+60000};
const signal=new AbortController().signal;

test("ordinary runtime chat verifies task and archive, then signs one parent reference only",async t=>{
  const history=historyReply(record,grant)!;
  assert.throws(()=>history.reference(run,card));
  const calls:string[]=[];
  t.mock.method(globalThis,"fetch",async (url:string,init:RequestInit)=>{
    calls.push(url);
    assert.equal(new Headers(init.headers).get(workspaceDiscoveryAccessHeader),grant.accessKey);
    return Response.json(url.endsWith("/record")?record:task);
  });
  const claim=await readNativeInterrupt(run,signal,undefined,undefined,history);
  assert.deepEqual(calls,["/api/tasks/"+id,"/api/tasks/"+id+"/record"]);
  assert.deepEqual(claim,card);
  assert.ok(!JSON.stringify(history).includes(grant.accessKey));
  assert.deepEqual(history.reference(run,claim),{runId:id,accessKey:grant.accessKey});
  assert.throws(()=>history.reference(run,claim));
  await assert.rejects(readNativeInterrupt(run,signal,undefined,undefined,history));
});

test("only unexpired, exact task, thread and turn with an ordinary prompt qualify",()=>{
  for(const change of [{expiresAt:Date.now()},{runId:turnId},{accessKey:""}])
    assert.equal(historyReply(record,{...grant,...change}),undefined);
  for(const change of [{workspaceEffect:{}},{workspaceEffects:[{}]},{workspaceTool:{}},
    {interrupt:{...card,operation:{operationId:turnId,batchId:conversationId}}},
    {interrupt:{...card,status:"cancelled"}},{result:{...record.result,clarification:false}},
    {result:{...record.result,clarificationPrompt:{...card.prompt,question:"不同问题"}}}])
    assert.equal(historyReply({...record,...change},grant),undefined);
  const history=historyReply(record,grant)!;
  for(const change of [{threadId:id},{runId:turnId},{turnId:conversationId}])
    assert.throws(()=>history.check({...run,...change}));
  history.close();
  assert.throws(()=>history.check(run));
});

test("failed recheck revokes earlier eligibility, including source drift and page-bound operations",async t=>{
  let next:unknown=record, status:unknown=task;
  t.mock.method(globalThis,"fetch",async (url:string)=>Response.json(url.endsWith("/record")?next:status));
  const history=historyReply(record,grant)!;
  const read=()=>readNativeInterrupt(run,signal,undefined,undefined,history);
  await read();
  for(const change of [{interrupt:{...card,runtimeAction:undefined}},{turnId:id},{workspaceEffects:[{}]},
    {interrupt:{...card,prompt:{...card.prompt,options:[]}}}]){
    next={...record,...change};
    await assert.rejects(read());
    assert.throws(()=>history.reference(run,card));
  }
  next=record;
  await read();
  for(const change of [{status:"running"},{conversationId:id},{waitingForOriginalPage:true}]){
    status={...task,...change};
    await assert.rejects(read());
    assert.throws(()=>history.reference(run,card));
  }
});

test("terminal archive and session switch during a late response both close the card",async t=>{
  let late=false;
  const history=historyReply(record,grant)!;
  const other=historyReply(record,grant)!;
  t.mock.method(globalThis,"fetch",async (url:string)=>{
    if(!url.endsWith("/record"))return Response.json(task);
    if(late)other.close();
    return Response.json(late?record:{...record,interrupt:{...card,status:"resolved",resumedBy:turnId}});
  });
  assert.equal((await readNativeInterrupt(run,signal,undefined,undefined,history)).status,"resolved");
  assert.throws(()=>history.reference(run,card));
  late=true;
  await assert.rejects(readNativeInterrupt(run,signal,undefined,undefined,other));
  assert.throws(()=>other.reference(run,card));
});
