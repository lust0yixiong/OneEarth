import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {activateAccount} from "./account-runtime";
import type {AdvanceRecord} from "./advance-draft";
import {memoryIDB} from "./memory-idb.fixture";
import {
  prepareChatDelivery, readPreparedAdvance, savedChatRecovery, saveChatDelivery,
  saveNativeResumeDelivery, type ChatDelivery,
} from "./session-storage";

const principal={accountId:randomUUID(),workspaceId:randomUUID()};
const key=(...parts:unknown[])=>JSON.stringify(parts);
const firstKey="ab".repeat(32),nextKey="cd".repeat(32);
function draft(session:string,query:string){
  const delivery:ChatDelivery={id:randomUUID(),attempt:{workspaceKey:session,userMessageId:randomUUID(),
    query,context:{} as ChatDelivery["attempt"]["context"]}};
  const record:AdvanceRecord={owner:{...principal,conversationId:session},runId:delivery.id,
    turnId:delivery.attempt.userMessageId,version:"0",
    stamp:{revision:randomUUID(),attachments:"[]",pending:"[]",scopeRevision:0,effectiveParent:null}};
  return {delivery,record};
}
function install(name:string,value:unknown){
  const before=Object.getOwnPropertyDescriptor(globalThis,name);
  Object.defineProperty(globalThis,name,{configurable:true,value});
  return ()=>{if(before)Object.defineProperty(globalThis,name,before);else Reflect.deleteProperty(globalThis,name);};
}

// As in session-delivery.test.ts, run in a fresh test-file process.
// Only the synthetic IDB adapter is used. No real request is dispatched.
test("a temporarily unreadable attempt or index stays confined to its conversation",async t=>{
  const db=memoryIDB();
  const undo=[install("indexedDB",db.factory),install("IDBKeyRange",db.range),
    install("location",{origin:"https://local.invalid"}),
    install("window",{fetch(){throw Error("No network");},dispatchEvent(){return true;}}),
    install("localStorage",{getItem(){return null;},setItem(){throw Error("No local writes");}})];
  t.after(()=>{db.reopen();for(const reset of undo.reverse())reset();});
  activateAccount(principal,()=>{},()=>undefined);

  for(const damage of ["lost","prepared","missing-reservation","wrong-reservation","missing-advance"] as const){
    await t.test("begin rechecks deferred delivery after prepare: "+damage,async()=>{
      const session=randomUUID(),first=draft(session,"original"),next=draft(session,"different");
      const original=await prepareChatDelivery(session,first.delivery,firstKey,first.record);
      await original.begin();
      assert.deepEqual(await readPreparedAdvance(session,first.delivery.id),first.record);
      const staged=await prepareChatDelivery(session,next.delivery,nextKey,next.record,[first.record]);
      const oldKey=key(0,session,first.delivery.id),reservation=key("chat-reservation",first.delivery.id);
      const rows=db.rows(),old=rows.get(oldKey) as {stage:string;nonce:string;advance?:AdvanceRecord};
      assert.equal(old.stage,"dispatched");
      const ref=rows.get(reservation) as {session:string;nonce:string};
      assert.equal(ref.session,session);
      assert.equal(ref.nonce,old.nonce);
      switch(damage){
        case "lost":rows.delete(oldKey);break;
        case "prepared":rows.set(oldKey,{...old,stage:"prepared"});break;
        case "missing-reservation":rows.delete(reservation);break;
        case "wrong-reservation":rows.set(reservation,{...ref,nonce:randomUUID()});break;
        case "missing-advance":{
          const changed={...old};delete changed.advance;rows.set(oldKey,changed);break;
        }
      }
      const before=structuredClone(rows);
      await assert.rejects(async()=>staged.begin());
      assert.deepEqual(db.rows(),before,"failed begin rewrote a pending row or moved the dispatch head");
      await staged.discard();
      assert.equal(db.rows().has(key(0,session,next.delivery.id)),false);
      const other=randomUUID(),fresh=draft(other,"unrelated question");
      const handle=await prepareChatDelivery(other,fresh.delivery,nextKey,fresh.record);
      await handle.begin();
      assert.equal((await savedChatRecovery(other)).handles[0]?.runId,fresh.delivery.id);
      for(const k of [oldKey,reservation,key("chat-dispatch-head",session)]){
        assert.equal(db.rows().has(k),before.has(k));
        assert.deepEqual(db.rows().get(k),before.get(k));
      }
    });
  }

  for(const method of ["direct","resume"] as const){
    await t.test(method+" accepts an absent first index but never repairs an unfamiliar index by overwrite",async()=>{
      const save=(session:string,item:ChatDelivery,parent:ChatDelivery)=>method==="direct"
        ?saveChatDelivery(session,item,nextKey)
        :saveNativeResumeDelivery(session,{id:item.id,userMessageId:item.attempt.userMessageId,
          parentRunId:parent.id,parentTurnId:parent.attempt.userMessageId},nextKey);
      const empty=randomUUID(),initial=draft(empty,"first").delivery;
      await save(empty,initial,draft(empty,"parent").delivery);
      assert.deepEqual(db.rows().get(key("discovery-runs",empty)),[initial.id]);
      for(const damage of ["null","future","invalid-member","duplicate"] as const){
        const session=randomUUID(),prior=draft(session,"prior").delivery;
        await saveChatDelivery(session,prior,firstKey);
        const index=key("discovery-runs",session);
        assert.deepEqual(db.rows().get(index),[prior.id]);
        const value=damage==="null"?null:damage==="future"?{version:99,runs:[prior.id]}:
          damage==="invalid-member"?[prior.id,"unknown"]:[prior.id,prior.id];
        db.rows().set(index,value);
        const before=structuredClone(db.rows());
        await assert.rejects(save(session,draft(session,"next").delivery,prior),damage);
        assert.deepEqual(db.rows(),before,"no partial record, permission or index update: "+damage);
      }
    });
  }
});
