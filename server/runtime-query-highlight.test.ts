import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import {once} from "node:events";
import {randomBytes} from "node:crypto";
import {queryHighlight,validHighlight,type HighlightSource} from "./runtime-query-highlight";
import {AccessSpatialMappabilityError,queryHighlightReader} from "./access-spatial-client";
import {dataAccessIndex,dataAccessRouter} from "./data-access";
import {paperAsset} from "../src/domain/datasets";
import {cellAt,gridSpec} from "../src/domain/grid-input";
import type {PaperRecord} from "../src/domain/paper-record";
import type {AccessQuery,AccessCatalogues,QueryHighlightInput} from "../src/domain/data-access";

const grid={system:"h3" as const,n:2,key:"h2"};
const cells=[cellAt([0,0],gridSpec("h3",2)),cellAt([25,25],gridSpec("h3",2))];
const head={generation:"one",revision:"release"},coverageRevision="a".repeat(64);
const highlight:QueryHighlightInput={grid,cells,head,coverageRevision};
const query:AccessQuery={section:"clues",type:"",source:"",page:0,limit:1,query:"term",highlight};
const catalogues:AccessCatalogues={paper:{state:"ready",revision:head.revision},haina:{state:"ready",revision:"b".repeat(64)}};
const state=()=>({revision:1,catalogues});
const domains=()=>({paper:Array.from({length:257},(_,i)=>({assetId:"earthnano:"+i.toString(16).padStart(64,"0"),datasetId:"dataset-"+i})),
 haina:[{assetId:"haina:1",datasetId:"haina:1"}]});
const domain=(source:HighlightSource)=>domains()[source];
const dual={...query,highlight:{...highlight,domain:"paper-haina" as const}};
const signal=()=>AbortSignal.timeout(5000);

test("a missing batch is never a negative source decision, and later failures discard earlier hits",async()=>{
 const opt={...dual,highlight:{...dual.highlight,allowPartial:true as const}};
 const calls:string[]=[];
 const result=await queryHighlight(opt,async(source,scope,items)=>{
  calls.push(source+"-"+items.length);
  assert.equal(scope.allowPartial,true);
  return items.length===256?{matched:false,cells:[],partial:true}:{matched:true,cells:[cells[1]]};
 },domain,state,signal());
 assert.deepEqual(calls,["paper-256","paper-1"]);
 assert.equal(result.state,"ready");assert.equal(result.partial,true);assert.deepEqual(result.hits,[cells[1]]);
 const other=await queryHighlight(opt,async(_source,_scope,items)=>items.length===1
  ?{matched:false,cells:[],partial:true}:{matched:true,cells:[]},domain,state,signal());
 assert.deepEqual(other,{...result,hits:[]});
 const unknown=await queryHighlight(opt,async source=>{
  calls.push(source);return {matched:false,cells:[],partial:true};
 },domain,state,signal());
 assert.deepEqual(unknown,{state:"unavailable"});assert.ok(!calls.includes("haina"));
 for(const code of ["HEAD_MISMATCH","FORBIDDEN","UNAVAILABLE"] as const){
  const failed=await queryHighlight(opt,async(_source,_scope,items)=>{
   if(items.length===1)throw new AccessSpatialMappabilityError(code,"failed");
   return {matched:true,cells,partial:true};
  },domain,state,signal());
  assert.deepEqual(failed,{state:code==="HEAD_MISMATCH"?"expired":code==="FORBIDDEN"?"unsupported":"unavailable"});
 }
 const secondary=await queryHighlight(opt,async source=>source==="paper"?{matched:false,cells:[]}:
  {matched:true,cells,partial:true,hainaRevision:catalogues.haina.revision},source=>source==="paper"?[]:
  [...domains().haina,{assetId:"haina:2",datasetId:"haina:2"}],state,signal());
 assert.equal(secondary.state,"ready");assert.equal(secondary.partial,true);
});

test("the spatial client rejects unsolicited, malformed and impossible partial receipts",async()=>{
 const token=randomBytes(32).toString("hex"),opt={...highlight,allowPartial:true as const};
 const items=domain("paper").slice(0,2);
 let extra:object={partial:true};
 const read=queryHighlightReader("http://127.0.0.1:12345",token,async(_url,init)=>{
  const body=JSON.parse(String(init?.body));
  assert.equal("queryId" in body,false);
  assert.equal("domain" in body,false);
  return Response.json({head,coverageRevision,matched:true,cells,...extra},{
   headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-OneEarth-Service":"spatial"}});
 });
 const invalid={code:"INVALID_RESPONSE"};
 await assert.rejects(read("paper",highlight,items,signal()),invalid);
 await assert.rejects(read("paper",opt,items.slice(0,1),signal()),invalid);
 assert.deepEqual(await read("paper",opt,items,signal()),{matched:true,cells,partial:true});
 for(extra of [{partial:false},{partial:1},{partial:null},{partial:"true"},{partial:true,skipped:1},
   {partial:true,matched:false},{partial:true,coverageRevision:"b".repeat(64)}])
  await assert.rejects(read("paper",opt,items,signal()),invalid);
 extra={partial:true,matched:false,cells:[]};
 await assert.rejects(read("paper",opt,[],signal()),invalid);
 extra={};
 assert.deepEqual(await read("paper",opt,items,signal()),{matched:true,cells});
});

test("outside-viewport primary hit on a later batch prevents fallback; page and view keep the query identity",async()=>{
 const calls:string[]=[];
 const run=(q:AccessQuery)=>queryHighlight(q,async(source,_scope,items)=>{
  calls.push(source+"-"+items.length);
  return {matched:items.length===1,cells:[]};
 },domain,state,signal());
 const first=await run(query);assert.equal(first.state,"ready");assert.deepEqual(first.hits,[]);
 const next=await run({...query,page:7,limit:12,highlight:{...highlight,cells:[cells[1]],queryId:first.queryId}});
 assert.equal(next.state,"ready");assert.equal(next.queryId,first.queryId);
 assert.deepEqual(calls,["paper-256","paper-1","paper-256","paper-1"]);
 for(const different of [{query:"new"},{section:"entities" as const},{type:"new"},{capability:"local" as const}]){
  assert.deepEqual(await run({...query,...different,highlight:{...highlight,queryId:first.queryId}}),{state:"expired"});
 }
 assert.equal(calls.length,4);
});
test("empty primary still needs a verified negative, mixed epochs discard all, and cancellation stops the next batch",async()=>{
 const calls:string[]=[];
 const current=await queryHighlight(dual,async(source,_view,items)=>{
  calls.push(source+"-"+items.length);return {matched:source==="haina",hainaRevision:source==="haina"?catalogues.haina.revision:undefined,cells:source==="haina"?[cells[0]]:[]};
 },source=>source==="paper"?[]:domains().haina,state,signal());
 assert.equal(current.state,"ready");assert.deepEqual(current.hits,[cells[0]]);assert.deepEqual(calls,["paper-0","haina-1"]);
 let revision=1;
 const changed=await queryHighlight(query,async()=>{revision++;return {matched:true,cells};},domain,()=>({revision,catalogues}),signal());
 assert.equal(changed.state,"expired");
 const controller=new AbortController();let sent=0;
 await assert.rejects(queryHighlight(query,async()=>{sent++;controller.abort();return {matched:false,cells:[]};},domain,state,controller.signal),{name:"AbortError"});
 assert.equal(sent,1);
 const missing=await queryHighlight(query,async source=>{assert.equal(source,"paper");throw Error("unavailable");},domain,state,signal());
 assert.deepEqual(missing,{state:"unavailable"});
 for(const bad of [{visible:[]},{cells:[]},{cells:[cells[0],cells[0]]},{head:{...head,grant:true}},{cells:["malformed"]}])
  assert.equal(validHighlight({...highlight,...bad}),false);
});
test("registered mappability HTTP operation uses exact seven fields and same SQLite section before pagination",async t=>{
 const index=dataAccessIndex(":memory:",id=>records.get(id)),records=new Map<string,PaperRecord>();
 const inputs=domains().paper.slice(0,3);
 for(const [i,item] of inputs.entries()){
  const record:PaperRecord={id:item.assetId,dsKey:item.datasetId,papers:1,paperTitle:"unit",studyContext:"",points:[],
   need:{name:"unit",product:"term "+i,type:i===2?"different":"wanted",detail:"unit",status:"unit",source:"文献资料",
    profile:{role:"data",spatial:"coverage",coverage:"unit",access:"unit",limitation:"unit"},
    tabs:[{kind:"table",label:"论文用法（本页）",rows:[["","","","","p","d"]]}]}};
  records.set(item.assetId,record);
 }
 index.replace(Array.from(records.values(),paperAsset),[],catalogues);
 const token=randomBytes(32).toString("hex"),spatial=express(),api=express();
 let status=200,called=0;
 spatial.use(express.json());
 spatial.post("/internal/spatial/mappability",(req,res)=>{
  called++;
  assert.ok(req.get("authorization")==="Bearer "+token);assert.equal(req.get("x-oneearth-map-purpose"),"query-highlight");
  assert.equal(req.get("cookie"),undefined);
  assert.deepEqual(req.body,{operation:"query-highlight",source:"paper",head,coverageRevision,grid,cells,items:inputs.slice(0,2)});
  res.set({"Cache-Control":"no-store","X-OneEarth-Service":"spatial"}).status(status).json(
   status===200?{head,coverageRevision,matched:true,cells:[cells[0]]}:
   status===201?{head,coverageRevision,matched:false,cells:[cells[1]],extra:"not allowed"}:{});
 });
 async function listen(app:express.Express){
  const server=app.listen(0,"127.0.0.1");await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  const addr=server.address();assert.ok(addr&&typeof addr!=="string");return "http://127.0.0.1:"+addr.port;
 }
 const read=queryHighlightReader(await listen(spatial),token);
 api.use(express.json(),dataAccessRouter(index,()=>{},undefined,()=>catalogues,undefined,read));
 const origin=await listen(api);t.after(()=>index.close());
 const send=async(extra:object={})=>fetch(origin+"/search",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...query,type:"wanted",...extra})});
 const first=await(await send()).json();assert.equal(first.total,2);assert.equal(first.rows.length,1);
 assert.deepEqual(first.highlight.hits,[cells[0]]);assert.equal(first.highlight.matched,undefined);
 assert.equal(JSON.stringify(first.highlight).includes("earthnano"),false);
 const second=await(await send({page:1,highlight:{...highlight,queryId:first.highlight.queryId}})).json();
 assert.equal(second.highlight.queryId,first.highlight.queryId);assert.notEqual(first.rows[0].key,second.rows[0].key);
 for(const code of [409,503,403,422,201]){
  status=code;const res=await send();assert.equal(res.status,200);
  const data=await res.json();assert.equal(data.total,2);assert.equal(data.rows.length,1);
  assert.deepEqual(data.highlight,{state:code===409?"expired":code===403||code===422?"unsupported":"unavailable"});
 }
 assert.equal((await send({visible:[]})).status,400);assert.equal((await send({ids:[]})).status,400);
 assert.equal(called,7);
});

test("secondary batches require the verified catalogue digest and an ordered subset, never leaking the header",async()=>{
 const token=randomBytes(32).toString("hex");
 let stamp:string|undefined=catalogues.haina.revision,returned=[cells[1]],mode:"paper"|"haina"="haina";
 const read=queryHighlightReader("http://127.0.0.1:12345",token,async(_url,init)=>{
  const body=JSON.parse(String(init?.body));
  const selected=body.source===mode;
  return Response.json({head,coverageRevision,matched:selected,cells:selected?returned:[]},{
   headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-OneEarth-Service":"spatial",
    ...(selected&&stamp?{"X-OneEarth-Haina-Revision":stamp}:{})}});
 });
 const run=()=>queryHighlight(dual,read,source=>domain(source).slice(0,1),state,signal());
 const valid=await run();assert.equal(valid.state,"ready");assert.deepEqual(valid.hits,returned);
 assert.ok(!("hainaRevision" in valid));
 stamp=undefined;assert.deepEqual(await run(),{state:"unavailable"});
 stamp="a".repeat(64);assert.deepEqual(await run(),{state:"expired"});
 stamp=catalogues.haina.revision;returned=[cells[1],cells[0]];assert.deepEqual(await run(),{state:"unavailable"});
 mode="paper";returned=[cells[0]];assert.deepEqual(await run(),{state:"unavailable"});
 stamp=undefined;assert.equal((await run()).state,"ready");
 const again=await queryHighlight({...query,highlight:{...highlight,queryId:valid.queryId}},read,domain,state,signal());
 assert.deepEqual(again,{state:"expired"});
});

test("section is the default, dual-domain fallback is explicit, and Haina alone needs no paper grant",async()=>{
 const calls:string[]=[];
 const run=(input:AccessQuery,primary=false)=>queryHighlight(input,async(source,_scope,items)=>{
  calls.push(source+"-"+items.length);
  return source==="paper"?{matched:primary,cells:[]}:{matched:true,cells:[cells[0]],hainaRevision:catalogues.haina.revision};
 },source=>{calls.push("read-"+source);return domain(source);},
 ()=>input.section==="entities"?{revision:1,catalogues:{...catalogues,paper:{state:"unavailable"}}}:state(),signal());
 const prior=await run(query);assert.equal(prior.state,"ready");assert.deepEqual(prior.hits,[]);
 assert.deepEqual(calls.splice(0),["read-paper","paper-256","paper-1"]);
 const second=await run(dual);
 assert.equal(second.state,"ready");assert.deepEqual(second.hits,[cells[0]]);
 assert.deepEqual(calls.splice(0),["read-paper","paper-256","paper-1","read-haina","haina-1"]);
 assert.notEqual(second.queryId,prior.queryId);
 assert.equal((await run({...dual,highlight:{...dual.highlight,queryId:prior.queryId}})).state,"expired");
 assert.deepEqual(calls.splice(0),["read-paper"]);
 assert.equal((await run(dual,true)).state,"ready");
 assert.deepEqual(calls.splice(0),["read-paper","paper-256","paper-1"]);
 for(const input of [{...dual,source:"paper"},{...dual,section:"entities" as const},{...query,source:"haina"}]){
  assert.equal((await run(input)).state,"unsupported");
 }
 assert.equal(calls.length,0);
 const only=await run({...query,source:"haina",section:"entities",highlight:{...highlight,domain:"section"}});
 assert.equal(only.state,"ready");assert.deepEqual(only.hits,[cells[0]]);
 assert.deepEqual(calls,["read-haina","haina-1"]);
 assert.equal(validHighlight({...highlight,domain:"all"}),false);
});
