import assert from "node:assert/strict";
import test from "node:test";
import {randomBytes,randomUUID} from "node:crypto";
import {emptyFilters} from "../src/domain/spatial";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {openTaskStore,TaskParked} from "./task-store";
import {createRuntimeStep,isRuntimeStep,runtimeStepContext} from "./runtime-step";
import {researchExecutor} from "./research-executor";
import type {DiscoveryBusinessInput} from "./discovery-a2a-client";

function sample(t:import("node:test").TestContext){
  const tasks=openTaskStore(":memory:"),id=randomUUID();
  t.after(()=>tasks.close());
  const body:RuntimeTurnInput={query:"合成资料查找",history:[],turnId:randomUUID(),conversationId:randomUUID(),
    config:{executor:"codex",model:"gpt-6-luna"},deepseekTools:{search:false,fetch:false},
    context:{filters:emptyFilters(),selection:null,citation:null,caseId:null,gridSystem:"h3",layer:"all",
      camera:{center:[0,0],zoom:1,reason:"fixture"}}};
  tasks.submit(id,body);tasks.claim();
  const request:DiscoveryBusinessInput={query:body.query,history:[],references:[],currentDatasets:[],
    scope:{filters:body.context.filters,selection:null,caseId:null,citation:null}};
  return {tasks,id,body,request};
}

for(const start of ["a2a","v1"] as const)test("an interrupted discovery never dispatches a second request after switching from "+start,async t=>{
  const {tasks,id,body,request}=sample(t);
  const route={origin:"http://127.0.0.1:11111",providerId:"synthetic",ledgerId:"test-a",revision:"test-v1",
    protocolBinding:"HTTP+JSON",protocolVersion:"1.0",serviceVersion:"1.0.0",skills:{"oneearth.discovery":"v1"},
    permissions:["submit","read","lookup"],expiresAt:Date.now()+60000,recoveryTokenEnv:"ONEEARTH_DISCOVERY_RECOVERY_TOKEN"};
  const alternate=start==="a2a"?"v1":"a2a";
  for(const [key,value] of Object.entries({ONEEARTH_DISCOVERY_PROTOCOL:start,ONEEARTH_DISCOVERY_URL:route.origin,
      ONEEARTH_DISCOVERY_ROUTES:JSON.stringify({routes:[route]}),ONEEARTH_DISCOVERY_RECOVERY_TOKEN:randomBytes(32).toString("hex")})){
    const prior=process.env[key];process.env[key]=value;
    t.after(()=>{if(prior===undefined)delete process.env[key];else process.env[key]=prior;});
  }
  const paths:string[]=[];
  let queries=0,unexpected=0;
  t.mock.method(globalThis,"fetch",async(url:URL,init:RequestInit)=>{
    if(init.method==="POST"){
      paths.push(url.pathname);
      throw Error("synthetic interrupted response");
    }
    if(init.method==="GET"&&url.pathname==="/internal/discovery-delegations/"+id){
      queries++;return Response.json({},{status:404});
    }
    unexpected++;throw Error("unexpected traffic");
  });
  const run=async()=>{
    const signal=new AbortController().signal;
    const step=await createRuntimeStep(tasks,id,body,tasks.step(id),signal,()=>{});
    await runtimeStepContext.run(step,async()=>{
      const executor=researchExecutor(body.config,body.deepseekTools,signal);
      try{await executor.discover(id,request,()=>{});}
      finally{await executor.close();}
    });
  };
  await assert.rejects(run(),e=>start==="a2a"?e instanceof TaskParked:
    e instanceof Error&&e.message==="synthetic interrupted response");
  const saved=tasks.step(id);assert(isRuntimeStep(saved));
  const first=structuredClone(saved.delegations[0]);
  assert.equal(first.messageId,id);
  assert.deepEqual(paths,[start==="a2a"?"/message:send":"/v1/discoveries"]);
  assert.equal(saved.delegations.length,1);
  assert.equal(first.protocol,start);
  assert(first.reserved);
  if(start==="a2a")assert(first.submissionAttempts===1&&first.owner&&first.envelope&&first.request);
  else assert(first.v1Attempted&&!first.owner&&!first.request&&!first.envelope);
  const before=tasks.materialEvents(id).length;
  process.env.ONEEARTH_DISCOVERY_PROTOCOL=alternate;
  await assert.rejects(run(),{code:"DISCOVERY_CONTINUITY_UNCONFIRMED"});
  t.diagnostic(JSON.stringify({start,alternate,paths,queries,unexpected}));
  assert.equal(paths.length,1,"recovery must not dispatch through the new protocol");
  assert.equal(unexpected,0);
  assert.equal(queries,0);
  assert.equal(tasks.materialEvents(id).length,before);
  const next=tasks.step(id);assert(isRuntimeStep(next));
  assert.equal(next.delegations.length,1);
  assert(JSON.stringify(next.delegations[0])===JSON.stringify(first),"the original request record must stay intact");
  assert.deepEqual(next.discoveryLog,saved.discoveryLog);
});

for (const point of ["entry","reservation","attempt"] as const)
test("a failed discovery checkpoint cannot leak into a later save: "+point,async t=>{
  const {tasks,id,body,request}=sample(t);
  const signal=new AbortController().signal;
  const step=await createRuntimeStep(tasks,id,body,tasks.step(id),signal,()=>{});
  const save=tasks.saveStep.bind(tasks);
  let blocked=0,wire=0;
  t.mock.method(globalThis,"fetch",async()=>{wire++;throw Error("unexpected I/O");});
  t.mock.method(tasks,"saveStep",(...args:Parameters<typeof save>)=>{
    const next=args[1];assert(isRuntimeStep(next));
    const entry=next.delegations[0];
    if(!blocked && entry && (point==="entry" || (point==="reservation"?entry.reserved:entry.v1Attempted))){
      blocked++;return false;
    }
    return save(...args);
  });
  let propagated=false;
  await runtimeStepContext.run(step,async()=>{
    const executor=researchExecutor(body.config,body.deepseekTools,signal,undefined,undefined,"v1");
    try{
      await executor.discover(id,request,()=>{});
    }catch(e){
      propagated=e instanceof Error && (("reason" in e && e.reason==="RUNTIME_PERSISTENCE_FAILED") ||
        ("code" in e && e.code==="DISCOVERY_CONTINUITY_UNCONFIRMED"));
    }finally{await executor.close();}
  });
  assert.equal(blocked,1);
  assert.equal(wire,0);
  const last=tasks.step(id);assert(isRuntimeStep(last));
  assert.equal(last.delegations.length,point==="entry"?0:1);
  if(point!=="entry")assert(!last.delegations[0].v1Attempted);
  if(point==="reservation")assert(!last.delegations[0].reserved);
  await step.save();
  const later=tasks.step(id);assert(isRuntimeStep(later));
  assert.deepEqual(later.discoveryLog,last.discoveryLog);
  assert(JSON.stringify(later.delegations)===JSON.stringify(last.delegations),"failed checkpoint leaked into later save");
  assert(propagated,"persistence failures must propagate to the evidence loop");
  // Losing the ability to read the original step must never permit a stale overwrite.
  const missing=t.mock.method(tasks,"step",()=>undefined);
  await assert.rejects(step.save(),{code:"DISCOVERY_CONTINUITY_UNCONFIRMED"});
  missing.mock.restore();
});
