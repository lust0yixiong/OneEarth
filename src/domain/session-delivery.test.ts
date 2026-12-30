import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {activateAccount,accountKey} from "./account-runtime";
import type {AdvanceRecord} from "./advance-draft";
import {
  acceptPreparedChat,prepareChatDelivery,readChatArchiveAccessKey,readChatOperationRun,
  readPreparedAdvance,rejectPreparedChat,researchHistorySources,savedChatOperationRuns,
  savedChatRecovery,unfinishedChatDeliveries,type ChatDelivery,
} from "./session-storage";

import {memoryIDB} from "./memory-idb.fixture";
const key=(v:unknown)=>JSON.stringify(v);
const access="ab".repeat(32),other="cd".repeat(32);
function input(session=randomUUID() as string):ChatDelivery{
  return {id:randomUUID(),attempt:{workspaceKey:session,userMessageId:randomUUID(),
    query:"synthetic delivery",context:{} as ChatDelivery["attempt"]["context"]}};
}
function install(name:string,value:unknown){
  const before=Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{configurable:true,value});
  return ()=>{if(before)Object.defineProperty(globalThis,name,before);else Reflect.deleteProperty(globalThis,name);};
}

// Run in a fresh Node test-file process: account-runtime deliberately has
// an immutable owner for the lifetime of one document.
test("prepared chat delivery through the real store with an in-memory IndexedDB adapter",async t=>{
  const db=memoryIDB(),bits=new Map<string,string>();
  let writes=0;
  const undo=[install("indexedDB",db.factory),install("IDBKeyRange",db.range),
    install("localStorage",{getItem:(k:string)=>bits.get(k)??null,removeItem:(k:string)=>bits.delete(k),
      setItem(){writes++;throw Error("localStorage unavailable");}})];
  t.after(()=>{db.reopen();for(const revert of undo.reverse())revert();});
  await t.test("nothing becomes visible before begin, discard is idempotent",async()=>{
    const d=input(),session=d.attempt.workspaceKey;
    const handle=await prepareChatDelivery(session,d,access);
    assert.deepEqual((await savedChatRecovery(session)).handles,[]);
    assert.equal(await readChatArchiveAccessKey(d.id),undefined);
    await handle.discard();await handle.discard();
    await assert.rejects(async()=>handle.begin());
    assert(!db.rows().has(key([0,session,d.id])));
  });

  await t.test("dispatch survives a connection reopen without localStorage, confirmation alone publishes it",async()=>{
    const d=input(),session=d.attempt.workspaceKey;
    const handle=await prepareChatDelivery(session,d,access);
    await handle.begin();await handle.discard();
    await assert.rejects(async()=>handle.begin());
    db.reopen();
    const recovery=await savedChatRecovery(session);
    assert.equal(recovery.handles.length,1);
    assert.equal(recovery.handles[0].pending,true);
    assert.equal(recovery.handles[0].runId,d.id);
    assert.equal(await readChatArchiveAccessKey(d.id,true),access);
    assert.equal(await readChatOperationRun(d.id),undefined);
    assert.deepEqual(await savedChatOperationRuns(session),[]);
    assert.deepEqual(await unfinishedChatDeliveries(session),[]);
    assert(!(await researchHistorySources()).some(r=>r.id===session));
    assert.equal(writes,0);
    await Promise.all([acceptPreparedChat(session,d.id),acceptPreparedChat(session,d.id)]);
    await rejectPreparedChat(session,d.id);
    assert.equal((await readChatOperationRun(d.id))?.turnId,d.attempt.userMessageId);
    assert.equal(await readChatArchiveAccessKey(d.id),access);
    assert.equal((await unfinishedChatDeliveries(session)).length,1);
    assert.equal((await savedChatOperationRuns(session)).length,1);
    assert.equal((await savedChatRecovery(session)).handles[0].pending,undefined);
    assert.equal((await researchHistorySources()).find(r=>r.id===session)?.runs.length,1);
    await assert.rejects(prepareChatDelivery(session,d,other));
    assert.equal(await readChatArchiveAccessKey(d.id),access);
  });

  await t.test("explicit rejection and pre-POST abandonment only clear the matching preparation",async()=>{
    for(const reject of [true,false]){
      const d=input(),session=d.attempt.workspaceKey;
      const handle=await prepareChatDelivery(session,d,access);
      await handle.begin();
      await rejectPreparedChat(randomUUID(),d.id);
      assert.equal(await readChatArchiveAccessKey(d.id),access);
      if(reject)await rejectPreparedChat(session,d.id);
      else await handle.abandonBeforePost!();
      await rejectPreparedChat(session,d.id);
      await acceptPreparedChat(session,d.id);
      assert.deepEqual((await savedChatRecovery(session)).handles,[]);
      assert.equal(await readChatArchiveAccessKey(d.id),undefined);
      assert.equal(await readChatOperationRun(d.id),undefined);
    }
  });

  await t.test("competing prepared handles serialize checks and cannot replace a capability",async()=>{
    const a=input(),session=a.attempt.workspaceKey,b=input(session);
    const first=await prepareChatDelivery(session,a,access);
    await assert.rejects(prepareChatDelivery(session,a,other));
    const next=await prepareChatDelivery(session,b,other);
    const outcomes=await Promise.allSettled([first.begin(),next.begin()]);
    assert.deepEqual(outcomes.map(x=>x.status),["fulfilled","rejected"]);
    await next.discard();
    assert.deepEqual((await savedChatRecovery(session)).handles.map(x=>x.runId),[a.id]);
    await acceptPreparedChat(session,a.id);
    assert.equal(await readChatArchiveAccessKey(a.id),access);
    assert.equal(await readChatArchiveAccessKey(b.id),undefined);
  });

  await t.test("an accepted intervening submission invalidates another page's stale prepare",async()=>{
    const a=input(),s=a.attempt.workspaceKey,b=input(s);
    const first=await prepareChatDelivery(s,a,access),stale=await prepareChatDelivery(s,b,other);
    await first.begin();await acceptPreparedChat(s,a.id);
    await assert.rejects(async()=>stale.begin());await stale.discard();
    assert.equal((await savedChatRecovery(s)).handles[0].runId,a.id);
  });

  await t.test("commit failures cannot publish a half-written or spuriously accepted run",async()=>{
    const d=input(),s=d.attempt.workspaceKey;
    db.failCommit();
    await assert.rejects(prepareChatDelivery(s,d,access),/quota/);
    const ready=await prepareChatDelivery(s,d,access);
    db.failCommit();
    await assert.rejects(async()=>ready.begin(),/quota/);
    assert.deepEqual((await savedChatRecovery(s)).handles,[]);
    await ready.discard();
    const next=await prepareChatDelivery(s,d,access);
    await next.begin();
    db.failCommit();
    await assert.rejects(acceptPreparedChat(s,d.id),/quota/);
    assert.equal((await savedChatRecovery(s)).handles[0].pending,true);
    assert.equal(await readChatArchiveAccessKey(d.id),access);
    assert.equal(await readChatOperationRun(d.id),undefined);
    assert.deepEqual(await unfinishedChatDeliveries(s),[]);
    await acceptPreparedChat(s,d.id);
    assert.equal((await savedChatOperationRuns(s)).length,1);
  });

  await t.test("a legacy dispatch bit permits lookup only and a missing bit stays invisible",async()=>{
    const d=input(),s=d.attempt.workspaceKey,nonce=randomUUID(),bit="oneearth.chat.dispatched."+nonce;
    db.rows().set(key([0,s,d.id]),{nonce,attempt:d.attempt,accessKey:access,metadata:{
      runId:d.id,conversationId:s,turnId:d.attempt.userMessageId,query:d.attempt.query,created:1}});
    await acceptPreparedChat(s,d.id);
    assert.deepEqual((await savedChatRecovery(s)).handles,[]);
    assert.equal(await readChatArchiveAccessKey(d.id),undefined);
    bits.set(bit,"1");
    assert.equal((await savedChatRecovery(s)).handles[0].pending,true);
    assert.equal(await readChatArchiveAccessKey(d.id),access);
    assert.equal(await readChatOperationRun(d.id),undefined);
    assert(!(await researchHistorySources()).some(r=>r.id===s));
    await acceptPreparedChat(s,d.id);
    assert.equal(bits.has(bit),false);
    assert.equal((await savedChatOperationRuns(s))[0].runId,d.id);
  });

  await t.test("account-scoped re-open and draft bindings neither leak keys nor persist live proofs",async()=>{
    const d=input(),s=d.attempt.workspaceKey;
    const anonymous=await prepareChatDelivery(s,d,access);
    await anonymous.begin();db.reopen();
    const principal={accountId:randomUUID(),workspaceId:randomUUID()};
    undo.push(install("location",{origin:"https://local.invalid"}),install("window",{
      fetch(){throw Error("No network");},dispatchEvent(){return true;}}));
    activateAccount(principal,()=>{},()=>undefined);
    assert.equal(await readChatArchiveAccessKey(d.id),undefined);
    const record:AdvanceRecord={owner:{...principal,conversationId:s},runId:d.id,turnId:d.attempt.userMessageId,
      version:"0",stamp:{revision:randomUUID(),attachments:"[]",pending:"[]",effectiveParent:null,scopeRevision:0}};
    await assert.rejects(prepareChatDelivery(s,d,other,{...record,owner:{...record.owner,workspaceId:randomUUID()}}));
    await assert.rejects(prepareChatDelivery(s,d,other,{...record,turnId:randomUUID()}));
    const token="ff".repeat(32);
    const extra={...record,advanceProof:{version:"0",token}};
    const handle=await prepareChatDelivery(s,d,other,extra);
    assert.equal(await readPreparedAdvance(s,d.id),undefined);
    await handle.begin();db.reopen();
    assert.deepEqual(await readPreparedAdvance(s,d.id),record);
    assert.equal(await readPreparedAdvance(randomUUID(),d.id),undefined);
    assert.equal(await readChatArchiveAccessKey(d.id),other);
    const count=(v:string)=>JSON.stringify([...db.rows().values()]).split(v).length-1;
    assert.equal(count(token),0);assert.equal(count(other),1);
    const deferred=[record];
    for(const variant of ["revision","query","different"]){
      const next=input(s);
      if(variant!=="query")next.attempt.query="different question";
      const binding={...record,runId:next.id,turnId:next.attempt.userMessageId,
        stamp:{...record.stamp,revision:variant==="revision"?record.stamp.revision:randomUUID()}};
      const h=await prepareChatDelivery(s,next,access,binding,deferred);
      if(variant==="different"){
        await h.begin();
        assert.equal((await savedChatRecovery(s)).handles.length,2);
        await h.abandonBeforePost?.();
      }else await assert.rejects(async()=>h.begin());
      await h.discard();
      assert.equal((await savedChatRecovery(s)).handles[0].runId,d.id);
    }
    assert.equal(await acceptPreparedChat(s,d.id),true);db.reopen();
    assert.equal(await acceptPreparedChat(s,d.id),false);
    assert.deepEqual(await readPreparedAdvance(s,d.id),record);
    assert.equal(count(token),0);assert.equal(count(other),1);
    assert.equal(writes,0);
  });
});
