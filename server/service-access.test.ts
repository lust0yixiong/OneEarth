import {assetById} from "../src/domain/datasets";
import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {randomUUID} from "node:crypto";
import express from "express";
import {accessFixture,grant} from "./fixtures/service-grants";
import {ServiceDenied,serviceCall,type ServiceGrant} from "./service-access";
import {discoveryA2aRouter} from "./discovery-a2a-server";
import {queryPaperCatalog} from "./discovery-material-operations";
import {coverageIndex} from "./coverage-index";
import {coverageRouter} from "./coverage-router";
import {runtimeSpatialRoutes} from "./runtime-workbench-queries";
import {paperInternalRouter,loopbackGuard} from "./paper-internal";
import {spatialResearchRouter} from "./spatial-research-router";
import {sampleMembers,explicitCoordinates} from "./spatial-research-client";
import {modelExecutionContext} from "./model-execution-context";
import {runtimeTaskLease} from "./runtime-task-lease";
import {observationMatchesRouter} from "./spatial-observation-matches";
import {matchObservationCandidates} from "./spatial-observation-client";
import {spatialAccessMappabilityRouter} from "./spatial-access-mappability";
import {validPaperHead} from "../src/domain/current-paper";
import {cellAt,gridSpec,emptyFilters} from "../src/domain/spatial";
import {spatialCoverageClient} from "./spatial-coverage-client";
async function listen(t:TestContext,app:ReturnType<typeof express>){
 const server=app.listen(0,"127.0.0.1");
 await once(server,"listening");const a=server.address();assert.ok(a&&typeof a==="object");
 t.after(()=>{server.closeAllConnections();server.close()});
 return a.port;
}
const post=async(port:number,path:string,body:object,permit?:ServiceGrant,headers:Record<string,string>={})=>{
 const res=await fetch("http://127.0.0.1:"+port+path,{method:"POST",redirect:"error",
   headers:{"Content-Type":"application/json",...(permit?{Authorization:"Bearer "+permit.token}:{}),...headers},
   body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
 const text=await res.text();
 if(permit)assert.equal(text.includes(permit.token),false);
 return {status:res.status,body:text.startsWith("{")?JSON.parse(text):null};
};
const grid=gridSpec("h3",2),point:[number,number]=[107,32],pick={grid,point,id:cellAt(point,grid)};
const head={generation:"a",revision:"b"};
test("02/04: list, ordinary sync, read-only head, rotation and incompatible peers",async t=>{
 let reads=0;
 const app=express();
 const catalog={page:async (_:unknown,internal:boolean)=>{reads++;return {revision:"b",read:()=>({records:internal?[{questionPublication:{spatial:[]}}]:[],nextCursor:null,total:0})}}};
 const store={projectionHead:async()=>{reads++;return {...head,operation:"head",versionCount:0,publishedCount:0}},
 projectionPage:async()=>{reads++;return {...head,operation:"page",entries:[],nextCursor:null}}};
 app.use(discoveryA2aRouter({} as never,async()=>assert.fail(),{catalog:catalog as never,paperProjection:store as never}));
 const port=await listen(t,app),idx=grant("index",port,"workbench","discovery"),ro=grant("head-only",port,"workbench","discovery"),sync=grant("sync",port,"spatial","discovery");
 const rotate=accessFixture("discovery",idx,ro,sync);
 const call=(input:Record<string,unknown>,permit?:ServiceGrant,more={})=>post(port,"/message:send",
   {message:{messageId:randomUUID(),role:"ROLE_USER",parts:[{data:{kind:input.operation==="list"?"oneearth.paper.query.v1":"oneearth.paper.projection.query.v1",input}}]}},
   permit,{"Content-Type":"application/a2a+json","A2A-Version":"1.0",...more});
 const list={operation:"list",view:"question-index",cursor:"",limit:250},h={operation:"head"},p={operation:"page",generation:"a",limit:1,cursor:""};
 for(const bad of [undefined,ro,sync])assert.equal((await call(list,bad)).status,403);
 assert.equal((await call(p,ro)).status,403);assert.equal((await call(h,idx)).status,403);
 assert.equal((await call(p,sync,{"X-OneEarth-Map-Purpose":"query-highlight"})).status,403);
 assert.equal(reads,0);
 for(const [req,permission]of [[list,idx],[h,ro],[h,sync],[p,sync]]as const)assert.equal((await call(req,permission)).status,200);
 assert.equal(reads,4);
 rotate([{...idx,verified:false},sync]);
 assert.equal((await call(list,idx)).status,503);
 const newer=grant("index",port,"workbench","discovery");newer.revision="renewed";
 rotate([newer,{...sync,revoked:true}]);
 assert.equal((await call({...list,cursor:"next"},idx)).status,403);
 assert.equal((await call(p,sync)).status,403);assert.equal(reads,4);
 assert.equal((await call(list,newer)).status,200);
 for(const view of ["full","catalog","map"]){
   const x=await call({...list,view});assert.equal(x.status,200);
   assert(!JSON.stringify(x).includes("questionPublication"));
 }
});
test("03: current, questions and evidence use identical UTF-16 and closed-head checks",async()=>{
 const id="earthnano:"+"1".repeat(64);
 const seen:string[]=[];
 const catalog={current(){seen.push("current")},questions(){seen.push("questions")},evidence(){seen.push("evidence");return {data:null}}};
 for(const operation of ["current","questions","evidence"]){
  const op=operation==="current"?{operation,ids:[id]}:operation==="questions"?{operation,id,cursor:""}:{operation,id};
  for(const field of ["generation","revision"])for(const token of ["","a","a".repeat(200),"a".repeat(201),"a".repeat(1200),"🪐".repeat(100),"🪐".repeat(100)+"b"," a","a\u007f","a\u0001",undefined,42]){
   const expectedHead={...head,[field]:token};
   const good=typeof token==="string"&&token.length>=1&&token.length<=200&&token.trim()===token&&!/[\x00-\x1f\x7f]/.test(token);
   assert.equal(validPaperHead(expectedHead),good);
   const n=seen.length;
   const run=queryPaperCatalog(catalog as never,{...op,expectedHead},new AbortController().signal);
   if(good){await run;assert.equal(seen.at(-1),operation);}
   else {await assert.rejects(run,{status:400});assert.equal(seen.length,n);}
  }
  for(const expectedHead of [null,{...head,extra:"bad"},{generation:"a"}])
   await assert.rejects(queryPaperCatalog(catalog as never,{...op,expectedHead},new AbortController().signal),{status:400});
 }
});
test("06–10: reject before scope work, enforce roles, expiry and revocation",async t=>{
 const app=express();let lookups=0,versions=0;
 const pub={head:()=>head,anchorPublication:()=>{lookups++;return {state:"ready",head,published:new Map()}}};
 let revoke=()=>{},version="s1";
 app.use(paperInternalRouter(pub as never));
 app.use("/internal/spatial",loopbackGuard);
 app.use(spatialAccessMappabilityRouter(pub as never),spatialResearchRouter("/unused"),
  observationMatchesRouter({version:()=>{versions++;revoke();return version}}));
 const port=await listen(t,app);
 const norm=grant("normalize",port,"discovery"),anchor=grant("anchors",port),map=grant("mappability",port),obs=grant("observation",port);
 const localFetch=globalThis.fetch;
 t.mock.method(globalThis,"fetch",async (url:string|URL,init:RequestInit)=>{
   if(new URL(url).origin!=="http://127.0.0.1:"+port)throw Error("offline fixture");
   return localFetch(url,init);
 });
 const grants=[norm,anchor,map,obs,...["region","navigation","place","coordinates","samples"].flatMap(op=>[grant(op,port),grant(op,port,"worker")])];
 const rotate=accessFixture("spatial",...grants);
 const body={items:[{spatial:{}}]},normalize="/internal/paper/normalize",anchors="/internal/paper/question-anchors",m="/internal/spatial/mappability";
 const a={head,questions:[{questionKey:"q",members:[]}]};
 assert.equal((await post(port,normalize,body)).status,403);
 assert.equal((await post(port,normalize,body,anchor)).status,403);
 assert.equal((await post(port,normalize,body,norm)).body.items.length,1);
 assert.equal((await post(port,anchors,a,norm)).status,403);
 assert.equal((await post(port,m,{items:[]},anchor)).status,403);assert.equal(lookups,0);
 assert.equal((await post(port,anchors,a,anchor)).status,200);
 assert.equal((await post(port,m,{items:[]},map)).status,200);
 assert.equal((await post(port,m,{items:[],operation:"unrecognized"},map)).status,400);
 assert.equal((await post(port,m,{items:[]},map,{"X-OneEarth-Map-Purpose":"comparison-geo"})).status,403);
 for(const g of grants.slice(4)){
  const operation=g.purpose;
  const input={requestId:randomUUID(),operation,...(operation==="samples"?{selection:pick,points:[point]}:{label:"lon 107 lat 32"})};
  assert.equal((await post(port,"/internal/spatial/research",input,norm)).status,403);
  const answer=await post(port,"/internal/spatial/research",input,g);
  if(g.caller==="workbench"&&["region","navigation"].includes(operation))assert.equal(answer.status,403);
  else {assert.equal(answer.status,200);assert.equal(answer.body.requestId,input.requestId);}
 }
 const path="/internal/spatial/observation-matches",request={version:"s1",query:{point},candidates:[{id:"c1",geometry:{type:"Point",coordinates:point}}]};
 assert.equal((await post(port,path,request,map)).status,403);assert.equal(versions,0);
 assert.equal((await post(port,path,request,obs)).body.results[0].matched,true);
 version="s2";assert.equal((await post(port,path,request,obs)).status,409);
 version="s1";revoke=()=>rotate([{...obs,revoked:true}]);
 assert.equal((await post(port,path,request,obs)).status,403);
 rotate([{...obs,expiresAt:1}]);assert.equal((await post(port,path,request,obs)).status,403);
 rotate([{...obs,resources:["other"]}]);assert.equal((await post(port,path,request,obs)).status,403);
 rotate([{...obs,providerVersion:"old"}]);assert.equal((await post(port,path,request,obs)).status,503);
});


test("09: prequery cannot sample, current run and worker lease are rechecked before and after each batch",async t=>{
 const origin="http://127.0.0.1:12824";
 const port=12824,coordinates=grant("coordinates",port),fg=grant("samples",port),bg=grant("samples",port,"worker");
 const rotate=accessFixture("workbench",coordinates,fg,bg);
 const previous=process.env.ONEEARTH_SPATIAL_URL;
 process.env.ONEEARTH_SPATIAL_URL=origin;
 t.after(()=>{if(previous===undefined)delete process.env.ONEEARTH_SPATIAL_URL;else process.env.ONEEARTH_SPATIAL_URL=previous;});
 const signal=new AbortController().signal;
 const taskId=randomUUID(),lease={id:taskId,owner:randomUUID(),fence:3};
 let epoch="1",calls=0,late=()=>{};
 const tasks={spatialExecution:async(id:string,l:typeof lease|undefined,s:typeof pick)=>{
   assert.equal(id,taskId);assert.equal(s.id,pick.id);
   if(process.env.ONEEARTH_ROLE==="worker")assert.deepEqual(l,lease);
   return epoch||undefined;
 }} as never;
 t.mock.method(globalThis,"fetch",async(url:URL,init:RequestInit)=>{
   const {requestId,operation,points}=JSON.parse(String(init.body));
   assert.equal(url.origin,origin);
   assert.equal(new Headers(init.headers).get("Authorization"),"Bearer "+(operation==="coordinates"?coordinates:process.env.ONEEARTH_ROLE==="worker"?bg:fg).token);
   const value=points?[0]:null;
   const bytes=JSON.stringify({requestId,operation,value});
   if(points){calls++;late();}
   return new Response(bytes,{headers:{"x-oneearth-service":"spatial","content-type":"application/json","content-length":""+Buffer.byteLength(bytes)}});
 });
 assert.equal(await explicitCoordinates("lon 107 lat 32",signal),null);
 const run=()=>sampleMembers(pick,Array.from({length:16385},()=>point),signal);
 await assert.rejects(run,ServiceDenied);assert.equal(calls,0);
 const active=()=>modelExecutionContext.run({role:"foreground",taskId,tasks},run);
 assert.deepEqual([...await active()],[0,16384]);assert.equal(calls,2);
 late=()=>{epoch="2";};await assert.rejects(active,ServiceDenied);assert.equal(calls,3);
 late=()=>rotate([coordinates,bg,{...fg,revoked:true}]);
 await assert.rejects(active,ServiceDenied);assert.equal(calls,4);
 process.env.ONEEARTH_ROLE="worker";
 const work=()=>modelExecutionContext.run({role:"background",taskId,tasks},run);
 await assert.rejects(work,ServiceDenied);assert.equal(calls,4);
 late=()=>{epoch="";};
 await assert.rejects(runtimeTaskLease.run(lease,work),ServiceDenied);assert.equal(calls,5);
 epoch="3";late=()=>{};
 assert.deepEqual([...await runtimeTaskLease.run(lease,work)],[0,16384]);
});
test("10: response order, completeness, version and entitlement must all survive the round trip",async()=>{
 const port=12825,g=grant("observation",port),rotate=accessFixture("workbench",g);
 const request={version:"v1",query:{point},candidates:["x","y"].map(id=>({id,geometry:{type:"Point" as const,coordinates:point}}))};
 const items=request.candidates.map(({id})=>({id,matched:true}));
 let sent=0;
 const check=(results=items,version="v1",during=()=>{})=>matchObservationCandidates(request,{origin:g.origin,fetchImpl:async(_url,init)=>{
  sent++;assert.equal(new Headers(init?.headers).get("authorization"),"Bearer "+g.token);
  const body=JSON.stringify({results,version});
  during();
  return new Response(body,{headers:{"cache-control":"no-store","content-type":"application/json; charset=utf-8","x-oneearth-service":"spatial","content-length":""+Buffer.byteLength(body)}});
 }});
 assert.deepEqual((await check()).results,items);
 for(const rows of [[...items].reverse(),items.slice(1),[items[0],items[0]]])await assert.rejects(check(rows));
 await assert.rejects(check(items,"v2"));
 await assert.rejects(check(items,"v1",()=>rotate([{...g,revoked:true}])));
 await assert.rejects(check());assert.equal(sent,6);
 rotate([g]);assert.deepEqual((await check()).results,items);
});
test("11: scopes through the real runtime proxy preserve zero, expiry, re-selection and cache boundaries",async t=>{
 const spatial=express(),api=express(),index=coverageIndex(":memory:");
 let revision="a".repeat(64);
 const source={revision:()=>revision,batchAvailable:(xs:string[])=>!xs.includes("revoked")};
 spatial.use("/api/coverage",express.json(),coverageRouter(index,source));
 const port=await listen(t,spatial);
 runtimeSpatialRoutes(api,"http://127.0.0.1:"+port);
 const apiPort=await listen(t,api);
 t.after(async()=>{await index.close();});
 const scope=(options:object={})=>post(apiPort,"/api/coverage/scopes",{filters:emptyFilters(),selection:pick,revision,...options});
 const all=await scope(),also=await scope({batch:null}),none=await scope({batch:{ids:[]}}),repeated=await scope({batch:{ids:[]}});
 assert.equal(all.status,200);assert.equal(none.status,200);
 assert.equal(all.body.id,also.body.id);assert.equal(none.body.id,repeated.body.id);assert.notEqual(none.body.id,all.body.id);
 assert.equal(all.body.scope.candidateCount,null);assert.equal(all.body.scope.candidateIdentity,null);
 assert.equal(none.body.scope.candidateCount,0);assert.match(none.body.scope.candidateIdentity,/^[0-9a-f]{64}$/);
 const asset=assetById.keys().next().value;
 assert.ok(asset);
 const selected=await scope({batch:{ids:[asset,asset]}});
 assert.equal(selected.status,200);assert.equal(selected.body.scope.candidateCount,1);
 assert.notEqual(selected.body.scope.candidateIdentity,none.body.scope.candidateIdentity);
 for(const batch of [{},{ids:1},{ids:["a",1]},{ids:Array(10001).fill("a")}])assert.equal((await scope({batch})).status,400);
 assert.equal((await scope({batch:{ids:Array(10000).fill(asset)}})).status,200);
 assert.equal((await scope({batch:{ids:[asset,"revoked"]}})).status,503);
 const reader=spatialCoverageClient("http://127.0.0.1:"+apiPort);
 const read=()=>reader({scope:none.body,cell:pick},AbortSignal.timeout(8000));
 let result=await read();
 for(let n=0;result.status==="unknown"&&result.reason==="pending"&&n<10;n++)result=await read();
 assert.equal(result.status,"ready");
 assert.equal(result.count,0);assert.deepEqual(result.members,[]);assert.deepEqual(result.sourceIds,[]);
 revision="b".repeat(64);
 assert.equal((await scope({batch:{ids:[]},revision:none.body.revision})).status,409);
 const expired=await read();assert.equal(expired.status,"unknown");assert.equal(expired.reason,"expired");
 assert.equal((await scope({batch:{ids:[]}})).body.scope.candidateCount,0);
});