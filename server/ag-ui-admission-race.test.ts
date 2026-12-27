import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {agUiWorkbench} from "./ag-ui-workbench";
import {readAgUiInput} from "./ag-ui-input";
import {openTaskStore,TaskConflict,taskStatusRoutes} from "./task-store";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";

const wire=()=>({protocolVersion:"1.0",runId:randomUUID(),threadId:randomUUID(),
 messages:[{role:"user",id:randomUUID(),content:"unit"}],state:{},context:[],tools:[],
 forwardedProps:{oneearth:{version:1,submission:{context:{},config:{executor:"codex",model:"unit"}}}}});

test("the committed winner controls both concurrent admission paths and an unauthorized caller receives no location",async t=>{
 const store=openTaskStore(":memory:"),app=express();app.use(express.json());
 let conflict=false,authorized=false,ran=0;
 const input=wire(),decoded=readAgUiInput(input);
 const tasks={...store,get:()=>undefined,chat:{
  acquire:async()=>{},checkAgUiWorkspace:async()=>[],agUiPending:async()=>undefined,
  workspaceDiscoveryArchive:async()=>({executorRunId:input.runId}),
  agUiFingerprint:async()=>decoded.fingerprint,
  admit:async()=>{if(conflict){tasks.get=()=>store.get(input.runId);throw new TaskConflict("conflict");}return {started:false};},
 }} as any;
 store.submit(input.runId,decoded.body);
 const channel=await agUiWorkbench(app,tasks,async()=>({kind:"foreground",async run(){ran++;throw Error("already admitted");}}),
  undefined,undefined,undefined,false,undefined,{authorizeArchive:async()=>authorized} as any);
 const http=app.listen(0,"127.0.0.1");await once(http,"listening");
 t.after(async()=>{http.closeAllConnections();http.close();await channel.close();store.close();});
 const addr=http.address();assert.ok(addr&&typeof addr!=="string");
 assert.equal(addr.address,"127.0.0.1");assert.ok(Number.isInteger(addr.port)&&addr.port>0);
 const endpoint=new URL("/api/ag-ui","http://127.0.0.1:"+addr.port);
 async function post(value:unknown){
  tasks.get=()=>undefined;
  return fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},body:JSON.stringify(value)});
 }
 for(const collision of [false,true]){
  conflict=collision;authorized=false;
  const denied=await post(input);assert.equal(denied.status,404);assert.equal(denied.headers.get("location"),null);
  authorized=true;
  const replay=await post(input);assert.equal(replay.status,409);assert.equal(replay.headers.get("location"),"/api/tasks/"+input.runId);
  assert.equal((await replay.json()).code,"RUN_ALREADY_ACCEPTED");
  const different=await post({...input,messages:[{...input.messages[0],content:"other"}]});
  assert.equal(different.status,409);assert.equal(different.headers.get("location"),"/api/tasks/"+input.runId);
  assert.equal((await different.json()).code,"RUN_ID_CONFLICT");
 }
 assert.equal(ran,0);
});

test("disconnect keeps the original operation alive, cancellation wins once and prevents a late success",async t=>{
 const app=express(),store=openTaskStore(":memory:");
 app.use(express.json());
 const input=wire(),decoded=readAgUiInput(input);
 let stop=0,runs=0;
 let release!:()=>void,complete!:()=>void;
 const released=new Promise<void>(resolve=>{release=resolve;});
 const completed=new Promise<void>(resolve=>{complete=resolve;});
 const tasks={...store,chat:{
  acquire:async()=>{},agUiPending:async()=>undefined,checkAgUiWorkspace:async()=>[],
  admit:async(id:string,body:unknown)=>{store.submit(id,body);store.claim();return {started:true};},
  agUiEvents:async(_id:string,cursor:number)=>cursor?[]:[{seq:1,event:{type:"RUN_STARTED",runId:input.runId,threadId:input.threadId}}],
  agUiFingerprint:async()=>decoded.fingerprint,workspaceDiscoveryArchive:async()=>undefined,
  finish:store.finish,
 }} as any;
 const channel=await agUiWorkbench(app,tasks,async()=>({kind:"foreground",async run(){
  runs++;await released;complete();
  return {kind:"reply",payload:{result:{message:"late result"}}};
 }}));
 taskStatusRoutes(app,"/api/tasks",store,{chatIdentity:true,researchRecords:true,
  authorizeTask:async(_,req)=>req.get(workspaceDiscoveryAccessHeader)==="unit",
  onCancelled:id=>{stop++;channel.cancel(id);}});
 const http=app.listen(0,"127.0.0.1");await once(http,"listening");
 t.after(async()=>{release();http.closeAllConnections();http.close();await channel.close();store.close();});
 const addr=http.address();assert.ok(addr&&typeof addr!=="string");
 const base="http://127.0.0.1:"+addr.port,task=base+"/api/tasks/"+input.runId;
 const post=()=>fetch(base+"/api/ag-ui",{method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},body:JSON.stringify(input)});
 const response=await post();assert.equal(response.status,200);
 const reader=response.body!.getReader();assert.ok((await reader.read()).value);await reader.cancel();
 const headers={[workspaceDiscoveryAccessHeader]:"unit"};
 assert.equal((await fetch(task,{method:"DELETE"})).status,404);
 const active=await(await fetch(task,{headers})).json();assert.equal(active.status,"running");assert.equal(active.turnId,input.messages[0].id);
 assert.equal((await(await post()).json()).code,"RUN_ALREADY_ACCEPTED");assert.equal(runs,1);
 const replies=await Promise.all([1,2,3].map(()=>fetch(task,{headers,method:"DELETE"})));
 assert.deepEqual(replies.map(r=>r.status).sort(),[204,409,409]);assert.equal(stop,1);
 release();await completed;await channel.close();
 assert.equal((await(await fetch(task,{headers})).json()).status,"cancelled");
 assert.equal((await fetch(task+"/record",{headers})).status,404);
 assert.equal(store.terminal(input.runId)?.result,undefined);
});
