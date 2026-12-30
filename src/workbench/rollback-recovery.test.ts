import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {memoryIDB} from "../domain/memory-idb.fixture";
import {activateAccount} from "../domain/account-runtime";
import {readChatArchiveAccessKey,saveChatDelivery,savedChatRecovery,type ChatDelivery} from "../domain/session-storage";
import {checkContinuation,checkSavedHead,pendingConfirmationTurn,restorationPlan} from "./research-restoration";
import type {Turn} from "./use-research";

test("an unreadable pending row permits only the exact verified card, never a new question or an incomplete history",async t=>{
  const mem=memoryIDB();
  const globals={indexedDB:mem.factory,IDBKeyRange:mem.range,location:new URL("https://local.invalid"),
    window:{dispatchEvent:()=>true,fetch(){throw Error("offline");}},localStorage:{getItem:()=>null}};
  const cleanup=Object.entries(globals).map(([key,value])=>{
    const prior=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    return ()=>prior?Object.defineProperty(globalThis,key,prior):Reflect.deleteProperty(globalThis,key);
  });
  t.after(()=>{mem.reopen();for(const reset of cleanup.reverse())reset();});
  activateAccount({accountId:randomUUID(),workspaceId:randomUUID()},()=>{},()=>undefined);
  const threadId=randomUUID(),runId=randomUUID(),turnId=randomUUID();
  const parent:Turn={threadId,runId,turnId,question:"original",answer:{message:"pending"},
    interrupt:{id:runId,kind:"question-check",questionCheck:{originalQuestion:"original",proposedQuestion:"updated"},status:"pending"}};
  const access="1".repeat(64);
  await saveChatDelivery(threadId,{id:runId,attempt:{workspaceKey:threadId,userMessageId:turnId,query:"original",
    context:{} as ChatDelivery["attempt"]["context"]}},access);
  const key=JSON.stringify([0,threadId,randomUUID()]);
  for(const row of [null,{stage:"new-format",metadata:{}}]){
    mem.rows().set(key,row);
    const before=structuredClone(mem.rows());
    const index=await savedChatRecovery(threadId);
    assert.equal(index.missingLatest,true);
    assert.equal(index.handles.length,1);
    assert.equal(index.handles[0].runId,runId);
    assert.equal(await readChatArchiveAccessKey(runId),access);
    assert.equal(restorationPlan(threadId,index).slots.length,1);
    checkContinuation(threadId,[parent],parent,true);
    checkSavedHead(threadId,[parent],index,parent);
    const held:Turn={runId:randomUUID(),turnId:randomUUID(),threadId,question:"pending",deferred:true};
    assert.equal(pendingConfirmationTurn([parent,held]),parent);
    checkSavedHead(threadId,[parent,held],index,parent);
    assert.equal(pendingConfirmationTurn([parent,{...held,deferred:false}]),undefined);
    assert.throws(()=>checkSavedHead(threadId,[parent],index));
    assert.throws(()=>checkSavedHead(threadId,[parent],index,{...parent,turnId:randomUUID()}));
    assert.throws(()=>checkSavedHead(threadId,[{...parent,interrupt:undefined}],index,parent));
    assert.throws(()=>checkSavedHead(threadId,[parent],{...index,handles:[{...index.handles[0],pending:true}]},parent));
    assert.deepEqual(mem.rows(),before);
  }
  // The incompatible pending row cannot hide a separate loss of formal history.
  mem.rows().set(JSON.stringify(["discovery-runs",threadId]),[runId,randomUUID()]);
  const incomplete=await savedChatRecovery(threadId);
  assert.throws(()=>checkSavedHead(threadId,[parent],incomplete,parent));
});
