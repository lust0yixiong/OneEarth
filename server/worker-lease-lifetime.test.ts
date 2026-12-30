import assert from "node:assert/strict";
import test,{type TestContext} from "node:test";
import {setImmediate as flush} from "node:timers/promises";
import {runtimeTaskLeaseMs,type RuntimeTaskLease} from "./runtime-task-lease";
import {TaskCancelled} from "./task-cancellation";
import {TaskParked,workTasks,type Payload,type TaskStore} from "./task-store";

function deferred<T>(){
  let resolve!:(value:T)=>void,reject!:(reason:unknown)=>void;
  const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});
  return {resolve,reject,promise};
}

async function fixture(t:TestContext,scenario:"normal"|"cancelled"|"shutdown"|"commit-unknown"|"unleased"="normal"){
  t.mock.timers.enable({apis:["setTimeout","setInterval","Date"],now:100_000});
  const lease:RuntimeTaskLease={id:"original",owner:"worker-a",fence:17};
  const renew=deferred<boolean>(),run=deferred<Payload|TaskParked>();
  const releases:RuntimeTaskLease[]=[],writes:string[]=[];
  let claimed=false,renewals=0,signal!:AbortSignal,emit!:(event:Payload)=>void;
  const store={
    recoverInterrupted(){},
    claim(){
      if(claimed)return;
      claimed=true;
      return {id:lease.id,body:{},lease:scenario==="unleased"?undefined:lease};
    },
    renewLease(_lease:RuntimeTaskLease,onCancelled?:()=>void){
      renewals++;
      return renew.promise.then(ok=>{
        if(!ok&&scenario==="cancelled")onCancelled?.();
        return ok;
      });
    },
    async releaseLease(value:RuntimeTaskLease){releases.push(value);},
    get(){return {status:scenario==="cancelled"?"cancelled":"running"};},
    step(){return {kind:"original-checkpoint"};},
    append(){writes.push("append");},
    park(){writes.push("park");return true;},
    finish(_id:string,status:string){
      writes.push("finish:"+status);
      if(scenario==="commit-unknown")throw Error("synthetic commit response lost");
      return true;
    },
  } as unknown as TaskStore;
  const stop=await workTasks(store,async(_task,s,push)=>{
    signal=s;emit=push;
    if(scenario==="shutdown")s.addEventListener("abort",()=>run.reject(s.reason),{once:true});
    return run.promise;
  });
  t.after(async()=>{renew.resolve(false);run.resolve(new TaskParked());await stop();});
  await flush();
  assert.ok(signal);
  async function advance(ms:number){t.mock.timers.tick(ms);await flush();}
  return {lease,renew,run,signal,emit,releases,writes,advance,stop,renewals:()=>renewals};
}

for(const result of ["denied","exception"] as const){
  test("lease renewal "+result+" suppresses queued events and late success or failure",async t=>{
    const f=await fixture(t);
    await f.advance(200);
    assert.equal(f.renewals(),1);
    f.emit({progress:"while renewal is pending"});
    await flush();
    assert.deepEqual(f.writes,[]);
    if(result==="denied")f.renew.resolve(false);
    else f.renew.reject(Error("synthetic unavailable"));
    await flush();
    assert(f.signal.aborted);
    assert(!(f.signal.reason instanceof TaskCancelled));
    f.emit({progress:"after lease loss"});
    if(result==="denied")f.run.resolve({result:"late"});
    else f.run.reject(Error("aborted work"));
    await flush();
    assert.deepEqual(f.writes,[]);
    assert.deepEqual(f.releases,[f.lease]);
  });
}

test("unanswered renewal cannot hold settlement open or revive an expired step",async t=>{
  const f=await fixture(t);
  await f.advance(200);
  f.run.resolve({result:"already returned"});
  await flush();
  assert.deepEqual(f.writes,[]);
  await f.advance(runtimeTaskLeaseMs);
  assert(f.signal.aborted);
  assert.deepEqual(f.releases,[f.lease]);
  f.renew.resolve(true);
  await f.advance(runtimeTaskLeaseMs);
  assert.deepEqual(f.writes,[]);
  assert.equal(f.renewals(),1);
});

test("late renewal after TaskParked cannot rearm the watchdog",async t=>{
  const f=await fixture(t);
  await f.advance(200);
  f.run.resolve(new TaskParked());
  await flush();
  assert.deepEqual(f.releases,[f.lease]);
  f.renew.resolve(true);
  await flush();
  await f.advance(runtimeTaskLeaseMs);
  assert(!f.signal.aborted);
  assert.deepEqual(f.writes,[]);
});

test("a confirmed renewal releases queued writes in order",async t=>{
  const f=await fixture(t);
  await f.advance(200);
  f.emit({progress:"accepted"});
  f.run.resolve({result:"done"});
  await flush();
  assert.deepEqual(f.writes,[]);
  f.renew.resolve(true);
  await flush();
  assert.deepEqual(f.writes,["append","finish:complete"]);
  assert.deepEqual(f.releases,[f.lease]);
});

test("persisted user cancellation keeps TaskCancelled and does not write a second terminal",async t=>{
  const f=await fixture(t,"cancelled");
  f.renew.resolve(true);
  await f.advance(200);
  assert(f.signal.reason instanceof TaskCancelled);
  f.run.resolve({result:"late"});
  await flush();
  assert.deepEqual(f.writes,[]);
  assert.deepEqual(f.releases,[f.lease]);
});

test("cancellation committed before renewal keeps the original cancellation and never settles again",async t=>{
  const f=await fixture(t,"cancelled");
  await f.advance(200);
  f.emit({progress:"in flight"});
  f.run.resolve({result:"late answer"});
  f.renew.resolve(false);
  await flush();
  assert(f.signal.reason instanceof TaskCancelled);
  assert.deepEqual(f.writes,[]);
  assert.deepEqual(f.releases,[f.lease]);
});

test("shutdown with an existing checkpoint releases without re-park or user cancellation",async t=>{
  const f=await fixture(t,"shutdown");
  await f.stop();
  assert(f.signal.aborted);
  assert(!(f.signal.reason instanceof TaskCancelled));
  assert.deepEqual(f.writes,[]);
  assert.deepEqual(f.releases,[f.lease]);
});

test("a lost terminal response cannot be followed by worker_error",async t=>{
  const f=await fixture(t,"commit-unknown");
  f.run.resolve({result:"done"});
  await flush();
  assert.deepEqual(f.writes,["finish:complete"]);
  assert.deepEqual(f.releases,[f.lease]);
});

test("ordinary unleased jobs still settle without a lease",async t=>{
  const f=await fixture(t,"unleased");
  f.emit({progress:"local"});
  f.run.resolve({result:"done"});
  await flush();
  assert.deepEqual(f.writes,["append","finish:complete"]);
  assert.deepEqual(f.releases,[]);
});
