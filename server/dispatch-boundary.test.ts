import {strict as assert} from "node:assert";
import test from "node:test";
import {EventEmitter} from "node:events";
import type {ClientRequest} from "node:http";
import type https from "node:https";
import {runFlashApi} from "./flash-api";
import {sendProviderBody} from "./user-model-transport";
import {ModelRequestNotSent} from "./model-request-delivery";
import type {ModelHttpDelivery} from "./runtime-model-budget";

// No endpoint, provider, account or socket. The transport factory is a witness.
test("direct requests stay unsent if the last dispatch decision is denied or interrupted",async()=>{
  for(const reason of ["denied","interrupted"]){
    const events:string[]=[],facts:ModelHttpDelivery[]=[];
    const abort=new AbortController();
    const reserveRequest=async()=>{
      events.push("reserved");
      return {
        authorizeDispatch:async()=>{
          events.push("checked");
          if(reason==="denied")throw Error("unavailable");
          abort.abort();
        },
        recordUsage:async()=>assert.fail("nothing reached the provider"),
        recordHttpDelivery:async(fact:ModelHttpDelivery)=>{facts.push(fact);},
      };
    };
    const transport=(()=>{events.push("transport");throw Error("unexpected send");}) as typeof https.request;
    await assert.rejects(runFlashApi("synthetic question","fixture",abort.signal,{
      reserveRequest,transport,onTransportEntered(){events.push("entered");},
    }),error=>error instanceof ModelRequestNotSent);
    assert.deepEqual(events,["reserved","checked"]);
    assert.deepEqual(facts,[{state:"not-sent"}]);
  }
});

test("one authorized entry followed by transport failure remains unconfirmed",async()=>{
  const events:string[]=[],facts:ModelHttpDelivery[]=[];
  const reserveRequest=async()=>({
    authorizeDispatch:async()=>{events.push("checked");},
    recordUsage:async()=>assert.fail("no usage"),
    recordHttpDelivery:async(fact:ModelHttpDelivery)=>{facts.push(fact);},
  });
  const transport=(()=>{events.push("transport");throw Error("interrupted after entry");}) as typeof https.request;
  await assert.rejects(runFlashApi("synthetic question","fixture",new AbortController().signal,{
    reserveRequest,transport,onTransportEntered(){events.push("entered");},
  }),e=>!(e instanceof ModelRequestNotSent));
  assert.deepEqual(events,["checked","entered","transport"]);
  assert.deepEqual(facts,[{state:"unconfirmed"}]);
});

test("delayed connection authorizes at body handoff and a closed request never resumes",async()=>{
  for(const outcome of ["allow","deny","closed","anonymous"]){
    const events:string[]=[];
    const request=Object.assign(new EventEmitter(),{
      destroyed:false,
      end(){events.push("end");},
      destroy(){this.destroyed=true;events.push("destroy");},
    });
    const socket=new EventEmitter();
    let resume!:()=>void;
    const gate=new Promise<void>(resolve=>{resume=resolve;});
    const authorize=async()=>{events.push("check");await gate;if(outcome==="deny")throw Error("stopped");};
    sendProviderBody(request as unknown as ClientRequest,"fixture",()=>events.push("enter"),
      outcome==="anonymous"?undefined:authorize);
    request.emit("socket",socket);
    assert.deepEqual(events,[]);
    socket.emit("connect");
    if(outcome==="anonymous"){assert.deepEqual(events,["enter","end"]);continue;}
    assert.deepEqual(events,["check"]);
    if(outcome==="closed")request.destroy();
    resume();
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(events,outcome==="allow"?["check","enter","end"]:["check","destroy"]);
  }
});
