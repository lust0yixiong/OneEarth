import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {openTaskStore} from "./task-store";
import {isRuntimeStep,reconcileRuntimeStops,type DurableDelegation} from "./runtime-step";

function pending():DurableDelegation {
  return {operation:"discover",messageId:randomUUID(),inputHash:randomUUID(),protocol:"v1",reserved:true,
    v1Attempted:true,events:[]};
}

test("previously skipped attempts remain inspectable without crowding out the next cancellation",async t=>{
  assert(!process.env.ONEEARTH_RUNTIME_DATABASE_URL);
  const tasks=openTaskStore(":memory:");
  t.after(()=>tasks.close());
  const transport=t.mock.method(globalThis,"fetch",async()=>{throw Error("no route may be contacted");});
  const now=Date.now();
  const blocked=Array.from({length:20},()=>{
    const id=randomUUID(),prior=pending();
    tasks.submit(id,{conversationId:randomUUID()},{kind:"runtime-turn-step.v1",delegations:[prior],cancellation:{reconciled:true}});
    assert(tasks.finish(id,"cancelled",{cancelled:true}));
    return {id,prior};
  });
  await reconcileRuntimeStops(tasks,()=>now);
  const waiting=tasks.cancelledSteps();
  assert.equal(waiting.length,20);
  for(const {id,prior} of blocked) {
    const step=tasks.step(id);
    assert(isRuntimeStep(step));
    assert.equal(step.cancellation?.reconciled,false);
    assert.deepEqual(step.delegations,[prior]);
    assert.deepEqual(tasks.terminal(id),{cancelled:true});
  }
  const fresh=randomUUID();
  tasks.submit(fresh,{conversationId:randomUUID()},{kind:"runtime-turn-step.v1",delegations:[]});
  assert(tasks.finish(fresh,"cancelled",{cancelled:true}));
  const scheduled=tasks.cancelledSteps({kinds:["runtime-turn-step.v1"],checkAt:now+120_000});
  assert.deepEqual(scheduled.map(item=>item.id),[fresh]);
  const writes=t.mock.method(tasks,"cancelStep");
  await reconcileRuntimeStops(tasks,()=>now+120_000);
  assert.equal(writes.mock.callCount(),1);
  const result=tasks.step(fresh);
  assert(isRuntimeStep(result));
  assert.equal(result.cancellation?.reconciled,true);
  assert.equal(transport.mock.callCount(),0);
});

test("legacy ambiguous reservations keep their own identity and do not borrow the current route",async t=>{
  const tasks=openTaskStore(":memory:");
  t.after(()=>tasks.close());
  const transport=t.mock.method(globalThis,"fetch",async()=>{throw Error("no route may be contacted");});
  const {protocol:unused,v1Attempted:flag,...legacy}=pending();
  const id=randomUUID();
  tasks.submit(id,{conversationId:randomUUID()},{kind:"runtime-turn-step.v1",delegations:[legacy],cancellation:{reconciled:true}});
  tasks.finish(id,"cancelled",{cancelled:true});
  await reconcileRuntimeStops(tasks);
  const saved=tasks.step(id);assert(isRuntimeStep(saved));
  assert.equal(saved.cancellation?.reconciled,false);
  assert.deepEqual(saved.cancellation.pendingLegacy,[{messageId:legacy.messageId,inputHash:legacy.inputHash}]);
  assert.deepEqual(saved.cancellation.pendingV1,[]);
  assert.deepEqual(saved.delegations,[legacy]);
  assert.equal(transport.mock.callCount(),0);
});
