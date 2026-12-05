import assert from "node:assert/strict";
import {once} from "node:events";
import type {Server} from "node:http";
import {setTimeout as delay} from "node:timers/promises";
import test from "node:test";
import express from "express";
import type {Browser} from "playwright-core";
import {httpRequestBudget} from "./http-request-budget";
import {researchPdf} from "./research-pdf";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {constellationService} from "./constellations";

function deferred<T>(){
 let resolve!:(value:T)=>void,reject!:(reason:unknown)=>void;
 const promise=new Promise<T>((accept,fail)=>{resolve=accept;reject=fail;});
 return {promise,resolve,reject};
}

async function waitFor(check:()=>boolean){
 for(let i=0;i<100;i++){if(check())return;await delay(10);}
 assert.fail("The controlled request did not reach its expected state.");
}
async function close(server:Server){
 server.closeAllConnections();
 await new Promise<void>(resolve=>server.close(()=>resolve()));
}

test("request capacity stays occupied until cancelled work exits, and the deadline aborts it",async()=>{
 const app=express(),budget=httpRequestBudget({concurrency:1,perMinute:10,perClientPerMinute:10,timeoutMs:60});
 const release=deferred<void>();let entered=0,aborted=false;
 app.get("/",(req,res)=>budget(req,res,async signal=>{
  entered++;signal.addEventListener("abort",()=>{aborted=true;},{once:true});
  await release.promise;
  if(!signal.aborted)res.sendStatus(200);
 }));
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const url="http://127.0.0.1:"+(server.address() as {port:number}).port;
 try{
  const original=fetch(url);await waitFor(()=>entered===1);
  assert.equal((await fetch(url)).status,503);
  assert.equal((await original).status,504);assert.equal(aborted,true);
  assert.equal((await fetch(url)).status,503,"a timeout does not admit overlapping cleanup");
  release.resolve();await delay(10);
  assert.equal((await fetch(url)).status,200);
 }finally{release.resolve();await close(server);}
});

test("request rate is bounded independently from concurrent execution",async()=>{
 const app=express(),budget=httpRequestBudget({concurrency:1,perMinute:3,perClientPerMinute:2,timeoutMs:500});
 app.get("/",(req,res)=>budget(req,res,async()=>{res.sendStatus(200);}));
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const url="http://127.0.0.1:"+(server.address() as {port:number}).port;
 try{
  assert.equal((await fetch(url)).status,200);assert.equal((await fetch(url)).status,200);
  const limited=await fetch(url);assert.equal(limited.status,429);assert.ok(limited.headers.get("retry-after"));
 }finally{await close(server);}
});

test("PDF exports limit browser launches and close a running browser when its client disconnects",async()=>{
 const completions:Array<ReturnType<typeof deferred<Buffer>>>=[];
 let closed=0;
 const launch=async()=>{
  const result=deferred<Buffer>();completions.push(result);
  return {newPage:async()=>({setDefaultTimeout:()=>{},route:async()=>{},setContent:async()=>{},pdf:()=>result.promise}),
   close:async()=>{closed++;result.reject(Error("Fixture browser closed"));}} as unknown as Browser;
 };
 const app=express();app.use("/",researchPdf({launch}));
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const url="http://127.0.0.1:"+(server.address() as {port:number}).port;
 const firstAbort=new AbortController(),secondAbort=new AbortController();
 const post=(signal?:AbortSignal)=>fetch(url,{method:"POST",headers:{"content-type":"application/json"},
  body:JSON.stringify({question:"Fixture question",answer:"Fixture answer",finished:Date.now()}),signal});
 const first=post(firstAbort.signal).catch(()=>undefined),second=post(secondAbort.signal).catch(()=>undefined);
 try{
  await waitFor(()=>completions.length===2);
  assert.equal((await post()).status,503);assert.equal(completions.length,2);
  firstAbort.abort();await first;await waitFor(()=>closed===1);
  completions[1].resolve(Buffer.from("%PDF-fixture"));
  assert.equal((await second)?.status,200);await waitFor(()=>closed===2);
 }finally{
  firstAbort.abort();secondAbort.abort();await Promise.all([first,second]);await close(server);
 }
});

test("observation event streams enforce per-client capacity and release it on disconnect",async()=>{
 const directory=mkdtempSync(join(tmpdir(),"oneearth-stream-capacity-"));
 const service=constellationService(join(directory,"observations.sqlite"),{});
 const app=express();app.use("/",service.router);
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const url="http://127.0.0.1:"+(server.address() as {port:number}).port+"/events";
 const streams:Response[]=[];
 try{
  for(let i=0;i<8;i++){const stream=await fetch(url);assert.equal(stream.status,200);streams.push(stream);}
  assert.equal((await fetch(url)).status,503);
  await streams.shift()!.body!.cancel();await delay(30);
  const replacement=await fetch(url);assert.equal(replacement.status,200);streams.push(replacement);
 }finally{
  await Promise.all(streams.map(stream=>stream.body!.cancel()));
  service.endStreams();await close(server);service.close();rmSync(directory,{recursive:true,force:true});
 }
});
