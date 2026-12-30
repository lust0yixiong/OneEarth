import {test} from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import {openTaskStore,workTasks} from "./task-store";
import {requiredDataSearch} from "./data-search";

test("long research cannot block another session, stop drains all slots",async()=>{
  const store=openTaskStore(":memory:");
  const ids=[randomUUID(),randomUUID(),randomUUID()];
  for(const id of ids)store.submit(id,{id});
  const entered:string[]=[],exited:string[]=[];
  const stop=await workTasks(store,async({id},signal)=>{
    entered.push(id);
    await new Promise<void>(done=>signal.addEventListener("abort",()=>done(),{once:true}));
    exited.push(id);return {error:"stopped"};
  },{concurrency:2});
  try{
    for(let i=0;i<40&&entered.length<2;i++)await sleep(50);
    await sleep(180);assert.equal(new Set(entered).size,2);
  }finally{await stop();store.close()}
  assert.equal(exited.length,2);
});

test("short web-only plan preserves the topic and never searches other channels",async()=>{
  const topic="GRACE terrestrial water storage";
  let called=0;
  const result=await requiredDataSearch(topic,new AbortController().signal,{
    searchScope:"web",lockedSourcePolicy:null,stage(){},report(){},
    webKeywords:async()=>JSON.stringify({web:[{web:topic,dataset:"GRACE"}]}),
    plan:async()=>assert.fail(),paper:async()=>assert.fail(),haina:()=>assert.fail(),
    web:async rows=>{called++;assert.equal(rows[0].web,topic);return []}
  });
  assert.equal(called,1);assert.equal(result.plan.dataQuestion,topic);
});
