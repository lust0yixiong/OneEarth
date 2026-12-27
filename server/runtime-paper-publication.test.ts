import assert from "node:assert/strict";
import {once} from "node:events";
import {randomUUID} from "node:crypto";
import test,{type TestContext} from "node:test";
import express from "express";
import {queryPapers,DiscoveryA2AError} from "./discovery-a2a-client";
import {currentPaperRecords,bindPaperUse} from "./runtime-paper-publication";
import {runtimePaperRoutes} from "./runtime-paper-routes";
import {accountRequest} from "./account-ownership";
import type {PaperQuery} from "./discovery-materials-contract";

const head={generation:"generation",revision:"revision"};
const ids=Array.from({length:21},(_,n)=>"earthnano:"+n.toString(16).padStart(64,"0"));
function row(id:string){
 const dsKey="doi:10.9999/"+id.slice(-4);
 return {id,dsKey,papers:1,paperTitle:"unit",studyContext:"",points:[],
  need:{datasetId:dsKey,product:"unit",source:"文献资料",profile:{role:"data",coverage:"unit",spatial:"coverage"},
   tabs:[{kind:"table",label:"论文用法（本页）",rows:[["","","","","p","d"]]}]}};
}
async function listen(t:TestContext,app:express.Express){
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 t.after(()=>{server.closeAllConnections();server.close();});
 const addr=server.address();assert.ok(addr&&typeof addr!=="string");return "http://127.0.0.1:"+addr.port;
}
async function provider(t:TestContext){
 const app=express(),requests:Extract<PaperQuery,{operation:"current"}>[]=[];
 const state={status:200,change:(data:any)=>data};
 app.use(express.json({type:"application/a2a+json"}));
 app.post("/message:send",(req,res)=>{
  assert.equal(req.get("A2A-Version"),"1.0");
  const input=req.body.message.parts[0].data.input;
  assert.equal(input.operation,"current");
  requests.push(input);
  const data=state.change({kind:"oneearth.paper.result.v1",operation:"current",value:{head,records:input.ids.map(row)}});
  res.status(state.status).type("application/a2a+json").json(state.status===200?
   {message:{messageId:randomUUID(),contextId:randomUUID(),role:"ROLE_AGENT",parts:[{data}]}}:{error:{message:"unit refusal"}});
 });
 const prior=process.env.ONEEARTH_DISCOVERY_URL;
 process.env.ONEEARTH_DISCOVERY_URL=await listen(t,app);
 t.after(()=>{if(prior)process.env.ONEEARTH_DISCOVERY_URL=prior;else delete process.env.ONEEARTH_DISCOVERY_URL;});
 return {state,requests};
}
test("current rejects invalid requests locally and pins the next batch and recheck to the exact head",async t=>{
 const {requests,state}=await provider(t),signal=AbortSignal.timeout(5000);
 for(const invalid of [{ids:[]},{ids},{ids:[ids[0],ids[0]]},{ids:["wrong"]},{expectedHead:{generation:"old"}},{visible:true}])
  await assert.rejects(queryPapers({operation:"current",ids:[ids[0]],...invalid} as unknown as PaperQuery,signal),{status:400});
 assert.equal(requests.length,0);
 const result=await currentPaperRecords(ids,signal);
 assert.deepEqual(result.records.map(row=>row.id),ids);
 assert.deepEqual(requests.map(r=>[r.ids.length,r.expectedHead]),[[20,undefined],[1,head]]);
 const source={researchRevision:0,materials:[{batchId:randomUUID(),query:"unit",complete:true,items:[{kind:"paper" as const,id:ids[0],title:"unit",source:"unit"}]}]};
 const saved=await bindPaperUse(source,signal);
 assert.ok(saved);state.status=409;
 await assert.rejects(bindPaperUse(source,signal,saved),{status:409});
 assert.deepEqual(requests.at(-1)?.expectedHead,head);
 state.status=404;await assert.rejects(currentPaperRecords(ids,signal),{status:404});
 const n=requests.length;
 await assert.rejects(currentPaperRecords(ids,AbortSignal.abort()),{name:"AbortError"});
 assert.equal(requests.length,n);
});
test("current rejects historical arrays, extra fields, wrong identities, partial releases and summary records",async t=>{
 const {state,requests}=await provider(t);
 const selected=ids.slice(0,2),records=selected.map(row);
 for(const value of [records,{head,records,extra:true},{head:{...head,generation:"new"},records},
  {head:{...head,revision:"new"},records},{head,records:records.slice(0,1)},{head,records:records.slice().reverse()},
  {head,records:[records[0],{...records[1],catalogSummary:true}]},
  {head,records:[records[0],{...records[1],dsKey:records[0].dsKey}]},
  {head,records:[records[0],{...records[1],need:{...records[1].need,datasetId:"wrong"}}]}]){
  state.change=data=>({...data,value});
  await assert.rejects(queryPapers({operation:"current",ids:selected,expectedHead:head},AbortSignal.timeout(2000)),DiscoveryA2AError);
 }
 state.change=data=>({...data,operation:undefined});
 await assert.rejects(queryPapers({operation:"current",ids:selected},AbortSignal.timeout(2000)),DiscoveryA2AError);
 assert.equal(requests.length,10);
});
test("runtime refuses an account change between paper read and delivery without leaking the payload",async t=>{
 const old=process.env.ONEEARTH_ACCOUNTS_ENABLED;process.env.ONEEARTH_ACCOUNTS_ENABLED="1";
 t.after(()=>{if(old)process.env.ONEEARTH_ACCOUNTS_ENABLED=old;else delete process.env.ONEEARTH_ACCOUNTS_ENABLED;});
 const app=express(),principal={accountId:randomUUID(),workspaceId:randomUUID()};
 let calls=0;
 app.use((_req,_res,next)=>accountRequest.run({principal,sessionHash:"unit",chatHomeSession:{
  sessionRef:"unit",isActive:()=>true,verifyCurrentSession:async()=>calls?null:principal,
 }},next));
 app.use(runtimePaperRoutes((async()=>{calls++;return [row(ids[0])];}) as unknown as typeof queryPapers));
 const response=await fetch(await listen(t,app)+"/?ids="+ids[0]);
 assert.equal(response.status,403);assert.equal(calls,1);assert.equal(response.headers.get("cache-control"),"no-store");
 assert.ok(!(await response.text()).includes(ids[0]));
});
