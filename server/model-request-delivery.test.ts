import assert from "node:assert/strict";
import test from "node:test";
import type https from "node:https";
import {runFlashApi} from "./flash-api";
import {createModelExecutor} from "./executor";
import {ModelRequestNotSent} from "./model-request-delivery";
import {modelExecutionContext} from "./model-execution-context";
import {openTaskStore} from "./task-store";
import {randomUUID} from "node:crypto";

test("local safety, configuration and budget refusals prove zero transport entry without weakening guards",async()=>{
 let transports=0,reservations=0;
 const transport=(()=>{transports++;throw Error("must not dispatch");}) as typeof https.request;
 await assert.rejects(runFlashApi('fixed meta '+JSON.stringify({endpoint:'http://127.0.0.1:12105'}),'CONTROLLED_KEY',new AbortController().signal,{transport,reserveRequest:async()=>{reservations++;return undefined;}}),e=>e instanceof ModelRequestNotSent&&e.reason==="input"&&e.stage==="flash-api-wire");
 await assert.rejects(runFlashApi('safe fixed text','',new AbortController().signal,{transport}),e=>e instanceof ModelRequestNotSent&&e.reason==="configuration");
 await assert.rejects(runFlashApi('safe fixed text','CONTROLLED_KEY',new AbortController().signal,{transport,reserveRequest:async()=>{reservations++;throw Error("local budget rejected");}}),e=>e instanceof ModelRequestNotSent&&e.reason==="budget");
 assert.equal(reservations,1);assert.equal(transports,0);
});
test("any transport factory entry is conservatively unknown even if it throws synchronously",async()=>{
 let transports=0;const tasks=openTaskStore(":memory:"),run=createModelExecutor((_config,_args,env)=>{env.ONEEARTH_EXECUTOR_KEY="CONTROLLED_KEY";},(()=>{transports++;throw Error("socket factory failed");}) as typeof https.request);
 try{await assert.rejects(modelExecutionContext.run({role:"foreground",taskId:randomUUID(),tasks},()=>run({executor:"codex",provider:"deepseek",model:"deepseek-flash"},"safe fixed text",new AbortController().signal,{directFlash:true})),e=>!(e instanceof ModelRequestNotSent));assert.equal(transports,1);}finally{tasks.close();}
});
