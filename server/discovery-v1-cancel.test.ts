import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {emptyFilters} from "../src/domain/spatial";
import type {DataSearchResult} from "./data-search";
import type {DiscoveryBusinessInput} from "./discovery-a2a-client";
import {researchExecutor} from "./research-executor";
import {createRuntimeStep,isRuntimeStep,reconcileRuntimeStops,runtimeStepContext} from "./runtime-step";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {openTaskStore} from "./task-store";

for(const point of ["after-202","lost-post-reply","before-post","result"] as const)
test("offline cancellation of an ordinary v1 discovery: "+point,async t=>{
  assert(!process.env.ONEEARTH_RUNTIME_DATABASE_URL,"requires isolated in-memory stop locks");
  const origin="http://127.0.0.1:11111";
  for(const [key,value] of Object.entries({ONEEARTH_DISCOVERY_URL:origin,ONEEARTH_DISCOVERY_PROTOCOL:"v1"})){
    const previous=process.env[key];process.env[key]=value;
    t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
  }
  const tasks=openTaskStore(":memory:"),id=randomUUID(),messageId=randomUUID();
  t.after(()=>tasks.close());
  const body:RuntimeTurnInput={query:"合成资料查找",history:[],turnId:randomUUID(),conversationId:randomUUID(),
    config:{executor:"codex",model:"gpt-6-luna"},deepseekTools:{search:false,fetch:false},
    context:{filters:emptyFilters(),selection:null,citation:null,caseId:null,gridSystem:"h3",layer:"all",
      camera:{center:[0,0],zoom:1,reason:"fixture"}}};
  tasks.submit(id,body);assert.equal(tasks.claim()?.id,id);
  const input:DiscoveryBusinessInput={query:body.query,history:[],references:[],currentDatasets:[],
    scope:{filters:body.context.filters,selection:null,caseId:null,citation:null}};
  const result:DataSearchResult={plan:{questionMode:"preserve",dataQuestion:body.query,dataNeed:null,
    hainaQueries:[],paper:{name:"",facets:[],region:[],scenario:[]},web:[]},
    papers:[],haina:[],searches:[],issues:[],sourceStatus:[]};
  const controller=new AbortController(),signal=controller.signal;
  const interrupted=Error("synthetic interruption"),wire:string[]=[];
  const post="POST "+origin+"/v1/discoveries",events="GET "+origin+"/v1/discoveries/"+messageId+"/events?after=0";
  t.mock.method(globalThis,"fetch",async(url:URL,init:RequestInit={})=>{
    const call=(init.method??"GET")+" "+url;wire.push(call);
    if(call===post&&wire.length===1){
      assert.equal(JSON.parse(String(init.body)).id,messageId);
      if(point==="lost-post-reply")throw interrupted;
      return Response.json({id:messageId,created:1,status:"running"},{status:202});
    }
    if(call===events&&wire.length===2){
      if(point==="after-202"){controller.abort(interrupted);throw interrupted;}
      return new Response(JSON.stringify({seq:1,result})+"\n");
    }
    throw Error("unexpected transport");
  });

  const step=await createRuntimeStep(tasks,id,body,undefined,signal,()=>{});
  if(point==="before-post"){
    const {entry}=await step.discovery(messageId,{input},"v1");
    await step.saveDiscovery(entry,{grant:undefined,reserved:true},signal);
  }else await runtimeStepContext.run(step,async()=>{
    const executor=researchExecutor(body.config,body.deepseekTools,signal);
    try{
      const run=executor.discover(messageId,input,()=>{});
      if(point==="result")assert.deepEqual(await run,result);
      else await assert.rejects(run,e=>e===interrupted);
    }finally{await executor.close();}
  });

  // The live cancellation listener is gone. Only the durable checkpoint survives.
  const expected=point==="before-post"?[]:point==="lost-post-reply"?[post]:[post,events];
  assert.deepEqual(wire,expected);
  process.env.ONEEARTH_DISCOVERY_URL="http://127.0.0.1:22222";
  process.env.ONEEARTH_DISCOVERY_PROTOCOL="a2a";
  tasks.recoverInterrupted();
  assert(tasks.finish(id,"cancelled",{cancelled:true}));
  const unresolved=point==="after-202"||point==="lost-post-reply";
  const now=Date.now();
  for(const at of [now,now+60_000]){
    await reconcileRuntimeStops(tasks,()=>at);
    assert.deepEqual(wire,expected,"no replay, lookup or stop through a replacement route");
    const saved=tasks.step(id);assert(isRuntimeStep(saved));
    assert.equal(saved.delegations.length,1);
    const entry=saved.delegations[0];
    assert.equal(entry.messageId,messageId);
    assert.equal(entry.protocol,"v1");
    assert(!entry.owner&&!entry.binding&&!entry.envelope,"no invented A2A identity");
    assert.equal(saved.cancellation?.reconciled,!unresolved);
    assert.deepEqual(tasks.cancelledSteps().map(row=>row.id),unresolved?[id]:[]);
  }
});
