import assert from "node:assert/strict";
import test from "node:test";
import {verifiedChatParentReference} from "./chat-operation-parent";
const conversationId="10000000-0000-4000-8000-000000000001",parentId="10000000-0000-4000-8000-000000000002",other="10000000-0000-4000-8000-000000000003",key="a".repeat(64);
const signal=new AbortController().signal;
function fixture(verified=false){
  const calls:string[]=[];
  const parent={runId:parentId,conversationId,turnId:other,query:"原问题",created:1,...(verified?{accessVerified:true as const}:{})};
  const readers={readRun:async()=>parent,readKey:async()=>key,
    verify:async()=>{calls.push("verify");return {version:1 as const,runId:parentId,conversationId,operations:[]};},
    confirm:async()=>{calls.push("confirm");}};
  return {readers,calls,parent};
}
test("a legacy local delivery key does not automatically authorize a source parent",async()=>{
  const f=fixture();f.readers.verify=async()=>{f.calls.push("verify");return undefined as never;};
  assert.equal(await verifiedChatParentReference(conversationId,parentId,parentId,signal,f.readers),undefined);
  assert.deepEqual(f.calls,["verify"]);
});
test("a readable latest same-session parent produces an explicit source handle",async()=>{
  const f=fixture();assert.deepEqual(await verifiedChatParentReference(conversationId,parentId,parentId,signal,f.readers),{runId:parentId,accessKey:key});
  assert.deepEqual(f.calls,["verify","confirm"]);
});
test("a previously protected parent is not silently downgraded when its registry is disabled",async()=>{
  const f=fixture(true);f.readers.verify=async()=>{throw Error("The source route must remain protected independently of adapter availability");};
  assert.deepEqual(await verifiedChatParentReference(conversationId,parentId,parentId,signal,f.readers),{runId:parentId,accessKey:key});
  assert.deepEqual(f.calls,[]);
});
test("missing private access to a known protected parent fails explicitly",async()=>{
  const f=fixture(true);f.readers.readKey=async()=>undefined as never;
  await assert.rejects(verifiedChatParentReference(conversationId,parentId,parentId,signal,f.readers),/访问凭据/u);
});
test("an older or foreign-session local history entry cannot become an automatic source",async()=>{
  const f=fixture();assert.equal(await verifiedChatParentReference(conversationId,parentId,other,signal,f.readers),undefined);
  assert.equal(await verifiedChatParentReference(other,parentId,parentId,signal,f.readers),undefined);
  assert.deepEqual(f.calls,[]);
});
