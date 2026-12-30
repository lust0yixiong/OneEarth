import assert from "node:assert/strict";
import test from "node:test";
import {claudeDispatchAttempt} from "./claude-glm";
import {ModelRequestNotSent} from "./model-request-delivery";
import type {ModelHttpDelivery} from "./runtime-model-budget";

test("a late Claude reservation or permission cannot outlive the command or its request",async()=>{
  for(const phase of ["reservation","permission","disconnect","deny"]){
    let markReady!:()=>void,release!:()=>void;
    const ready=new Promise<void>(resolve=>{markReady=resolve;});
    const resume=new Promise<void>(resolve=>{release=resolve;});
    const facts:ModelHttpDelivery[]=[];
    let connected=true,entered=0,sends=0;
    const attempt=claudeDispatchAttempt(new AbortController().signal,{
      onTransportEntered:()=>{entered++;},
      reserveRequest:async()=>{
        if(phase==="reservation"){markReady();await resume;}
        return {
          async authorizeDispatch(){
            markReady();await resume;
            if(phase==="deny")throw Error("unavailable");
          },
          async recordHttpDelivery(fact){facts.push(fact);},
          async recordUsage(){assert.fail("no usage");},
        };
      },
    });
    const job=attempt.dispatch(Buffer.from("test"),()=>connected,async()=>sends++);
    await ready;
    if(phase==="disconnect")connected=false;
    if(phase==="reservation"||phase==="permission"){
      attempt.seal();
      await attempt.interrupted();
    }
    release();
    await assert.rejects(job,ModelRequestNotSent);
    await attempt.interrupted();
    assert.deepEqual([entered,sends,attempt.dispatched],[0,0,false]);
    assert.deepEqual(facts,[{state:"not-sent"}]);
  }
});

test("a dispatched Claude request has one original receipt even when the exit callback races settlement",async()=>{
  for(const complete of [true,false]){
    const facts:ModelHttpDelivery[]=[];
    let checks=0,sends=0;
    const attempt=claudeDispatchAttempt(new AbortController().signal,{reserveRequest:async()=>({
      async authorizeDispatch(){checks++;},async recordUsage(){},
      async recordHttpDelivery(fact){facts.push(fact);},
    })});
    const send=()=>attempt.dispatch(Buffer.from("test"),()=>true,async()=>++sends);
    assert.equal(await send(),1);
    await assert.rejects(send);
    assert.deepEqual([checks,sends],[1,1]);
    const fact={state:"http-response",status:200,outcome:"completed"} as const;
    if(complete)await attempt.record(fact,{inputTokens:3,outputTokens:1});
    attempt.seal();
    await Promise.all([attempt.interrupted(),attempt.interrupted()]);
    assert.deepEqual(facts,[complete?fact:{state:"unconfirmed"}]);
  }
});
