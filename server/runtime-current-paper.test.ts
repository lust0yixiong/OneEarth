import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {IncomingMessage,ServerResponse} from "node:http";
import {Socket} from "node:net";
import test,{type TestContext} from "node:test";
import express from "express";
import {readCurrentPapers,readCurrentEvidence,readCurrentQuestions} from "../src/domain/current-paper-client";
import {workspaceHeader} from "../src/domain/account-session";
import type {PaperRecord} from "../src/domain/paper-record";
import {accountRequest} from "./account-ownership";
import {paperCache} from "./earthnano";
import {paperCatalogAccess} from "./paper-catalog-access";
import {discoveryA2aRouter} from "./discovery-a2a-server";
import {queryPapers} from "./discovery-a2a-client";
import {runtimeRequest} from "./runtime-request";
import {runtimePaperRoutes} from "./runtime-paper-routes";
import {bindPaperUse} from "./runtime-paper-publication";

const id=(i:number)=>"earthnano:"+i.toString(16).padStart(64,"0");
const signal=new AbortController().signal;
const head={generation:"g",revision:"r"};
function row(i:number):PaperRecord{
 const dsKey="doi:10.1010/"+i,paperId="p"+i,datasetId="d"+i,paperTitle="unit"+i,claim={kind:"method",ref:"1"};
 return {id:id(i),dsKey,papers:2,paperTitle,studyContext:"",points:[],
  need:{name:"unit",product:"unit "+i,type:"unit",detail:"unit",status:"",datasetId:dsKey,source:"文献资料",
   profile:{role:"data",spatial:"nonspatial",coverage:"",access:"",limitation:""},
   tabs:[{kind:"table",label:"论文用法（本页）",rows:[[paperTitle,"","","",paperId,datasetId]]},
    {kind:"text",label:"原文 · "+paperTitle,before:paperTitle,after:"论文 "+paperId+" · "+datasetId+" · "+dsKey,quote:"B1 · Methods\nunit."},
    {kind:"table",label:"论文中的数据组合",rows:[["non-visible"]]}]},
  researchQuestions:[{paperId,rqId:"q",datasetId,paperTitle,question:"unit question"}],
  evidenceLinks:[{paperId,datasetId,totalBlocks:1,hasMore:false,blocks:[{blockId:"B1",supports:[claim]}],claims:[{...claim,blockIds:["B1"]}]}]};
}

// Dispatch to the actual Express routers in memory, without listening or dialing.
function dispatch(app:express.Express,path:string,init:RequestInit):Promise<Response>{
 return new Promise((resolve,reject)=>{
  const socket=new Socket();
  Object.defineProperties(socket,{remoteAddress:{value:"127.0.0.1"},localAddress:{value:"127.0.0.1"}});
  const req=new IncomingMessage(socket),res=new ServerResponse(req);
  const body=String(init.body??"");
  req.method=init.method??"GET";req.url=path;
  req.headers={...Object.fromEntries(new Headers(init.headers).entries()),"content-length":String(Buffer.byteLength(body))};
  const timeout=setTimeout(()=>reject(Error("in-memory dispatch stalled")),1500);
  const cancel=()=>{clearTimeout(timeout);res.emit("close");socket.destroy();reject(init.signal?.reason);};
  init.signal?.addEventListener("abort",cancel,{once:true});
  res.end=((chunk?:Buffer)=>{
   clearTimeout(timeout);
   init.signal?.removeEventListener("abort",cancel);
   resolve(new Response(chunk?new Uint8Array(chunk):null,{status:res.statusCode,headers:res.getHeaders() as Record<string,string>}));
   socket.destroy();return res;
  }) as typeof res.end;
  app(req,res);if(body)req.push(Buffer.from(body));req.complete=true;req.push(null);
 });
}
function setup(t:TestContext){
 const cache=paperCache(":memory:");t.after(()=>cache.close());
 const catalogue=paperCatalogAccess(cache),discovery=express(),runtime=express();
 const operations:Record<string,unknown>[]=[],correlation:string[]=[];
 const state:{before:(op:Record<string,unknown>)=>void;after:(res:Response,op:Record<string,unknown>)=>Response|Promise<Response>}={
  before:()=>{},after:res=>res};
 discovery.use(discoveryA2aRouter({} as Parameters<typeof discoveryA2aRouter>[0],async()=>assert.fail("no delegated task"),{catalog:catalogue}));
 runtime.use(runtimeRequest,express.json());runtime.use("/api/paper-records",runtimePaperRoutes());
 const send:typeof fetch=async(input,init={})=>{
  const path=String(input);
  if(path.startsWith("/api/paper-records"))return dispatch(runtime,path,init);
  assert.equal(new URL(path).pathname,"/message:send");
  const headers=new Headers(init.headers);
  for(const key of [workspaceHeader,"cookie","authorization","X-OneEarth-Operation-Key"])assert.equal(headers.has(key),false);
  correlation.push(headers.get("X-OneEarth-Request-Id")!);
  const op=JSON.parse(String(init.body)).message.parts[0].data.input;
  operations.push(op);state.before(op);
  return state.after(await dispatch(discovery,"/message:send",init),op);
 };
 t.mock.method(globalThis,"fetch",send);
 const post=(input:unknown,headers:Record<string,string>={})=>send("/api/paper-records/current",{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(input)});
 return {cache,post,operations,state,correlation};
}

test("current detail rechecks a complete publication and rejects a historical bare array",async t=>{
 const {cache,post,operations,correlation}=setup(t);
 cache.save(row(1));
 const current=await readCurrentPapers([id(1)],signal);
 assert.equal(current.records.length,1);
 assert.doesNotMatch(JSON.stringify(current),/non-visible/);
 assert.deepEqual(operations,[{operation:"current",ids:[id(1)]},{operation:"current",ids:[id(1)],expectedHead:current.head}]);
 assert.ok(correlation[0]&&correlation[0]===correlation[1]);
 for(const bad of [{operation:"records",ids:[id(1)]},{operation:"current",ids:[]},{operation:"current",ids:[id(1),id(1)]},
  {operation:"current",ids:[id(1)],purpose:"map"},{operation:"current",ids:[id(1)],expectedHead:{...head,claim:true}}])
   assert.equal((await post(bad)).status,400);
 assert.equal(operations.length,2);
 cache.save(row(2));
 await assert.rejects(readCurrentPapers([id(1)],signal,current.head),{status:409});
 const next=await readCurrentPapers([id(1)],signal);
 assert.notDeepEqual(next.head,current.head);
 cache.save({...row(1),id:id(3)});
 await assert.rejects(readCurrentPapers([id(1)],signal),{status:404});
 const old=await fetch("/api/paper-records?ids="+id(1));
 assert.equal((await old.json())[0].id,id(1));
 t.mock.method(globalThis,"fetch",async()=>Response.json([row(1)]));
 await assert.rejects(readCurrentPapers([id(1)],signal),{status:503});
});

test("a head change during a read or later batch invalidates the entire result including identical IDs",async t=>{
 const {cache,state,operations}=setup(t);
 const rows=Array.from({length:21},(_,i)=>row(i+1));cache.saveBatch(rows);
 state.before=()=>{if(operations.length===2)cache.save(row(31));};
 await assert.rejects(readCurrentPapers([id(1)],signal),{status:409});
 operations.length=0;
 state.before=()=>{if(operations.length===3)cache.save(row(32));};
 await assert.rejects(readCurrentPapers(rows.map(x=>x.id),signal),{status:409});
 assert.deepEqual(operations[2].expectedHead,operations[1].expectedHead);
 assert.deepEqual(operations[2].ids,[id(21)]);
 state.before=()=>{};
 const selected={researchRevision:0,materials:[{batchId:randomUUID(),query:"unit",complete:true,items:[{kind:"paper" as const,id:id(1),title:"unit",source:"unit"}]}]};
 const saved=await bindPaperUse(selected,signal);
 assert.ok(saved);cache.save(row(33));
 await assert.rejects(bindPaperUse(selected,signal,saved),{status:409});
});

test("current question and evidence reads require an exact parent, head and usage",async t=>{
 const {cache,operations,state}=setup(t);
 const item=row(1);cache.save(item);
 const {head}=await readCurrentPapers([item.id],signal);
 const parent={id:item.id,dsKey:item.dsKey,head};
 operations.length=0;
 const page=await readCurrentQuestions(parent,"",signal);
 assert.equal(page.value.items[0].paperId,"p1");
 assert.deepEqual(operations.map(op=>op.operation),["current","questions","current"]);
 assert.ok(operations.every(op=>JSON.stringify(op.expectedHead)===JSON.stringify(head)));
 assert.deepEqual((await readCurrentEvidence(parent,signal)).head,head);
 await assert.rejects(readCurrentEvidence({...parent,dsKey:"other"},signal),{status:409});
 state.before=op=>{if(op.operation==="questions")cache.save(row(2));};
 await assert.rejects(readCurrentQuestions(parent,"",signal),{status:409});
 await assert.rejects(readCurrentEvidence(parent,signal),{status:409});
});

test("workspace switch, revoked holdings and cancellation cannot deliver an earlier readable row",async t=>{
 const {cache,post,state,operations}=setup(t);
 const restricted=row(1);
 restricted.need.holding={access:"restricted",channelId:"unit",channelName:"unit"};
 cache.saveBatch([restricted,row(2)]);
 await assert.rejects(readCurrentPapers([id(1)],signal),{status:403});
 const abort=new AbortController();abort.abort();
 await assert.rejects(readCurrentPapers([id(2)],abort.signal),{name:"AbortError"});
 const old=process.env.ONEEARTH_ACCOUNTS_ENABLED;process.env.ONEEARTH_ACCOUNTS_ENABLED="1";
 t.after(()=>{if(old===undefined)delete process.env.ONEEARTH_ACCOUNTS_ENABLED;else process.env.ONEEARTH_ACCOUNTS_ENABLED=old;});
 const principal={accountId:randomUUID(),workspaceId:randomUUID()};
 let reader:typeof principal|null=principal;
 const body={operation:"current",ids:[id(2)]};
 assert.equal((await post(body)).status,401);
 await accountRequest.run({principal,sessionHash:"unit",chatHomeSession:{isActive:()=>true,sessionRef:"unit",verifyCurrentSession:async()=>reader}},async()=>{
  const headers={[workspaceHeader]:principal.workspaceId};
  assert.equal((await post(body,{[workspaceHeader]:randomUUID()})).status,403);
  assert.equal((await post(body,headers)).status,200);
  operations.length=0;
  state.before=()=>{if(operations.length===2)reader=null;};
  const denied=await post(body,headers);
  assert.equal(denied.status,403);assert.equal(denied.headers.get("cache-control"),"no-store");
  assert.ok(!(await denied.text()).includes(id(2)));
  reader={...principal,workspaceId:randomUUID()};
  assert.equal((await post(body,headers)).status,403);
 });
});

test("a missing child never proves parent access, and unavailable reads allow only an independent same-head retry",async t=>{
 const {cache,state,operations}=setup(t);
 const item=row(1);cache.save(item);
 const current=await readCurrentPapers([item.id],signal);
 const parent={id:item.id,dsKey:item.dsKey,head:current.head};
 for(const status of [401,403,404,409,410,503]){
  operations.length=0;
  state.after=(response,op)=>op.operation==="questions"?Response.json({error:{message:"unit"}},{status}):response;
  await assert.rejects(readCurrentQuestions(parent,"",signal),{status});
  assert.equal(operations.filter(op=>op.operation==="current").length,1);
  const checked=await readCurrentPapers([item.id],signal,current.head);
  assert.equal(checked.records[0].dsKey,item.dsKey);
 }
 state.after=res=>res;
 assert.equal((await readCurrentQuestions(parent,"",signal)).value.items.length,1);
});

test("changed dsKey, broken membership or an unexpected child payload cannot be combined with an accepted parent",async t=>{
 const {cache,state,operations}=setup(t);
 const item=row(1);cache.save(item);
 const parent={id:item.id,dsKey:item.dsKey,head:(await readCurrentPapers([item.id],signal)).head};
 for(const field of ["dsKey","usage","extra"]){
  operations.length=0;
  state.after=async(res,op)=>{
   const value=await res.json(),data=value.message.parts[0].data;
   if(field==="dsKey"&&op.operation==="current"&&operations.length===3){
    const record=data.value.records[0];record.dsKey="changed";record.need.datasetId="changed";
   }
   if(field==="usage"&&op.operation==="evidence")data.value.papers[0].datasetId="other";
   if(field==="extra"&&op.operation==="evidence")data.value.privateField=true;
   return Response.json(value);
  };
  await assert.rejects(readCurrentEvidence(parent,signal),{status:field==="dsKey"?409:503});
 }
 const before=operations.length;
 await assert.rejects(queryPapers({operation:"evidence",id:item.id,expectedHead:{...head,other:true}} as Parameters<typeof queryPapers>[0],signal),{status:400});
 assert.equal(operations.length,before);
});

test("cancelling an in-flight current read discards a late result before a second check",async t=>{
 const {cache,state,operations}=setup(t);cache.save(row(1));
 const controller=new AbortController();
 state.after=res=>{controller.abort();return res;};
 await assert.rejects(readCurrentPapers([id(1)],controller.signal),{name:"AbortError"});
 assert.equal(operations.length,1);
});
