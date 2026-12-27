import {grant,accessFixture} from "./fixtures/service-grants";
import assert from "node:assert/strict";
import test, {type TestContext} from "node:test";
import {randomBytes, randomUUID} from "node:crypto";
import {once} from "node:events";
import express from "express";
import {cellToChildren, getRes0Cells, latLngToCell} from "h3-js";
import {coveragePublication} from "./coverage-publication";
import {loopbackGuard} from "./paper-internal";
import {mappabilityPath, spatialAccessMappabilityRouter, spatialMappabilityMaxBytes} from "./spatial-access-mappability";
import type {HighlightProjection, HighlightPublication} from "./spatial-query-highlight";

const grid={system:"h3",n:2,key:"h2",label:"H3 R2"};
const head={generation:"unit-generation",revision:"unit-revision"};
const all=getRes0Cells().flatMap(id=>cellToChildren(id,2));
const [a,b,outside]=all;
const token=randomBytes(32).toString("hex");
const headers={authorization:"Bearer "+token,"x-oneearth-map-purpose":"query-highlight"};
const papers=Array.from({length:257},(_,i)=>({
  assetId:"earthnano:"+i.toString(16).padStart(64,"0"),datasetId:"doi:10.1234/unit-"+i,
}));
const haina={assetId:"haina:100",datasetId:"haina:100"};
type Grant = HighlightProjection | "denied" | null;

async function fixture(t:TestContext) {
  const publication=coveragePublication();
  const entries=papers.map(({assetId,datasetId})=>({
    id:assetId,dsKey:datasetId,title:"unit",type:"unit",source:"unit",points:[[15,20] as [number,number]],
    published:true,publicMap:true as const,profile:{role:"data" as const,spatial:"coverage" as const,coverage:"unit"},
  }));
  publication.activate({...head,publishedCount:entries.length,versionCount:entries.length,entries});
  publication.recordVerified(publication.head()!,true);
  const coverageRevision=publication.revision()!;
  const grants:Record<"paper"|"haina",Grant>={paper:null,haina:null};
  const backend:HighlightPublication={...publication};
  const app=express();
  app.use("/internal/spatial",loopbackGuard);
  app.use(spatialAccessMappabilityRouter(backend,token));
  const server=app.listen(0,"127.0.0.1");
  t.after(async()=>{
    server.closeAllConnections();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
  });
  await once(server,"listening");
  const addr=server.address();
  assert.ok(addr && typeof addr!=="string");
  const ordinary=grant("mappability",addr.port);
  accessFixture("spatial",ordinary);
  const url="http://127.0.0.1:"+addr.port+mappabilityPath;
  async function post(body:object,auth:Record<string,string>=headers,signal=AbortSignal.timeout(5000)) {
    const response=await fetch(url,{
      method:"POST",headers:{"content-type":"application/json","x-oneearth-request-id":randomUUID(),...auth},
      body:JSON.stringify(body),signal,
    });
    const raw=await response.text();
    assert.ok(!raw.includes(token));
    if (!response.ok) assert.doesNotMatch(raw,/matched|"cells"|earthnano:|doi:|haina:/u);
    return {status:response.status,body:raw.startsWith("{")?JSON.parse(raw):null};
  }
  const base={operation:"query-highlight",source:"paper",head,coverageRevision,grid,cells:[a,b],items:[papers[0]]};
  const query=(change:object={})=>post({...base,...change});
  function projection(source:"paper"|"haina",lookup:HighlightProjection["lookup"]):HighlightProjection {
    return {purpose:"query-highlight",source,head,coverageRevision,sourceVersion:"unit-source",
      scopeId:"unit-scope",expiresAt:new Date(Date.now()+60000).toISOString(),
      ...(source==="haina"?{hainaRevision:"b".repeat(64)}:{}),
      authorizationRevision:"unit-authorization",complete:true,precision:"h3-r2",lookup};
  }
  function authorize() { backend.queryHighlight=source=>grants[source]; }
  return {publication,entries,base,post,query,projection,authorize,grants,ordinary};
}

test("independent authorization is mandatory even for empty searches, legacy mappability remains separate",async t=>{
  const {base,post,query,authorize,grants,projection,ordinary}=await fixture(t);
  const input={head,items:[{...papers[0],key:"key"}]};
  assert.equal((await post(input,{})).status,403);
  assert.equal((await post(input,headers)).status,403);
  assert.equal((await post(base,{authorization:"Bearer "+ordinary.token})).status,403);
  const legacy=await post(input,{authorization:"Bearer "+ordinary.token});
  assert.deepEqual(legacy,{status:200,body:{head,items:[{key:"key",mappable:true}]}});
  assert.equal((await query()).status,503);
  assert.equal((await query({items:[]})).status,503);
  assert.equal((await post(base,{})).status,403);
  for (const extra of [{authorization:"Bearer wrong"},{"x-oneearth-map-purpose":"public-map"},
    {"x-forwarded-for":"127.0.0.1"},{origin:"http://localhost"},{cookie:"unit"}] as Record<string,string>[])
    assert.equal((await post(base,{...headers,...extra})).status,403);
  authorize();
  grants.paper="denied";
  assert.equal((await query({items:[]})).status,403);
  grants.paper=projection("paper",()=>null);
  assert.equal((await query()).status,503);
  assert.deepEqual((await query({items:[]})).body,{head,coverageRevision:base.coverageRevision,matched:false,cells:[]});
  grants.paper=projection("paper",()=>"denied");
  assert.equal((await query()).status,403);
});

test("matched precedes clipping and the final paper batch can preclude Haina even with no visible hits",async t=>{
  const {base,query,authorize,grants,projection}=await fixture(t);
  authorize();
  const expected=(matched:boolean,cells:string[])=>({head,coverageRevision:base.coverageRevision,matched,cells});
  const paper=(assetId:string,datasetId:string,cells:string[])=>({
    assetId,datasetId,cells,evidenceRef:"unit-ref",basis:"study-center" as const,
  });
  grants.paper=projection("paper",(id,key)=>paper(id,key,id===papers[256].assetId?[outside]:[]));
  const first=await query({items:papers.slice(0,256)});
  const last=await query({items:papers.slice(256)});
  assert.deepEqual(first.body,expected(false,[]));
  assert.deepEqual(last.body,expected(true,[]));
  assert.deepEqual((await query({items:papers.slice(256),cells:[outside]})).body,expected(true,[outside]));
  grants.paper=projection("paper",(id,key)=>paper(id,key,[outside,b,a]));
  assert.deepEqual((await query({items:papers.slice(0,2)})).body,expected(true,[a,b]));
  grants.paper=projection("paper",(id,key)=>paper(id,key,[]));
  assert.deepEqual((await query()).body,expected(false,[]));
  const secondary={source:"haina",items:[haina]};
  assert.equal((await query(secondary)).status,503);
  grants.haina=projection("haina",(assetId,datasetId)=>({
    assetId,datasetId,basis:"public-catalogue",evidenceRef:"unit-catalogue",cells:[b],
  }));
  assert.deepEqual((await query(secondary)).body,expected(true,[b]));
  grants.paper=null;
  assert.deepEqual((await query(secondary)).body,expected(true,[b]));
});

test("Haina-only requests check their own version and the ordinary head without consulting paper grants",async t=>{
  const {query,authorize,grants,projection,publication}=await fixture(t);
  authorize();
  Object.defineProperty(grants,"paper",{get(){throw Error("must not resolve a paper grant");}});
  const read=(extra:object={})=>query({source:"haina",items:[haina],...extra});
  const allowed=projection("haina",(assetId,datasetId)=>({
    assetId,datasetId,basis:"public-catalogue",evidenceRef:"unit",cells:[outside],
  }));
  grants.haina=allowed;
  assert.equal((await read()).body.matched,true);
  assert.equal((await read({items:[]})).body.matched,false);
  assert.equal((await read({domain:"section"})).status,400);
  assert.equal((await read({head:{...head,generation:"old"}})).status,409);
  grants.haina={...allowed,hainaRevision:undefined};
  assert.equal((await read()).status,503);
  grants.haina={...allowed,lookup:(id,key)=>{
    grants.haina={...allowed,hainaRevision:"d".repeat(64)};
    return allowed.lookup(id,key);
  }};
  assert.equal((await read()).status,409);
  grants.haina="denied";
  assert.equal((await read({items:[]})).status,403);
  grants.haina=allowed;
  publication.recordSyncFailure({stage:"head",code:"DISCOVERY_UNREACHABLE",observedHead:null});
  assert.equal((await read()).status,503);
});

test("only exact identities and original authorized precision are accepted, limits apply before intersection",async t=>{
  const {query,grants,authorize,projection}=await fixture(t);
  authorize();
  grants.paper=projection("paper",(assetId,datasetId)=>({
    assetId,datasetId,basis:"study-center",cells:[a],evidenceRef:"ref",
  }));
  for (let n=3;n<=7;n++) {
    const other=latLngToCell(20,15,n);
    assert.equal((await query({grid:{system:"h3",key:"h"+n,n},cells:[other]})).status,422);
    assert.equal((await query({cells:[other]})).status,400);
  }
  assert.equal((await query({cells:all.slice(0,512)})).status,200);
  for(const invalid of [{cells:[]},{cells:[a,a]},{cells:all.slice(0,513)},{items:papers},
    {grid:{...grid,label:"H3 R7"}},{items:[papers[0],papers[0]]},{items:[haina]},
    {items:[{...papers[0],hainaName:"unit"}]},{items:[{...papers[0],key:"unit"}]},
    {items:[{...papers[0],footprint:{}}]},{source:"other"},{queryId:"client"},{visible:[]},
    {head:undefined},{coverageRevision:undefined},{cells:["0"+a]}]) assert.equal((await query(invalid)).status,400);
  assert.equal((await query({extra:"a".repeat(spatialMappabilityMaxBytes)})).status,413);
  assert.equal((await query({items:[{...papers[0],datasetId:papers[1].datasetId}]})).status,409);
  assert.equal((await query({head:{...head,generation:"old"}})).status,409);
  assert.equal((await query({coverageRevision:"f".repeat(64)})).status,409);
});

test("missing, stale, mixed or malformed evidence never produces partial highlights or a fallback signal",async t=>{
  const {query,publication,entries,grants,authorize,projection}=await fixture(t);
  authorize();
  const valid=projection("paper",(assetId,datasetId)=>({
    assetId,datasetId,basis:"study-center",evidenceRef:"unit",cells:[a],
  }));
  for (const change of [{sourceVersion:""},{authorizationRevision:""},{complete:false},{purpose:"public-map"}]) {
    grants.paper={...valid,...change} as HighlightProjection;
    assert.equal((await query()).status,503);
  }
  grants.paper={...valid,head:{...head,revision:"prior"}};
  assert.equal((await query()).status,409);
  for (const change of [{basis:"public-catalogue" as const},{assetId:papers[0].assetId},{evidenceRef:""},{cells:["invalid"]}]) {
    grants.paper=projection("paper",(id,key)=>id===papers[0].assetId?valid.lookup(id,key):
      {assetId:id,datasetId:key,basis:"study-center",evidenceRef:"unit",cells:[b],...change} as const);
    assert.equal((await query({items:papers.slice(0,2)})).status,503);
  }
  grants.paper=valid;
  publication.recordSyncFailure({stage:"head",code:"DISCOVERY_UNREACHABLE",observedHead:null});
  assert.equal((await query()).status,503);
  publication.recordVerified(publication.head()!,false);
  assert.equal((await query()).status,200);
  grants.paper=projection("paper",(id,key)=>{
    grants.paper={...valid,authorizationRevision:"replaced"};
    return valid.lookup(id,key);
  });
  assert.equal((await query()).status,409);
  grants.paper=projection("paper",(id,key)=>{
    publication.activate({generation:"next",revision:"next",publishedCount:entries.length-1,
      versionCount:entries.length,entries:[{...entries[0],published:false,publicMap:undefined},...entries.slice(1)]});
    return valid.lookup(id,key);
  });
  assert.equal((await query()).status,409);
});

test("a cancelled large batch stops further lookups and cannot contaminate the next viewport",async t=>{
  const {post,base,authorize,grants,projection,query}=await fixture(t);
  authorize();
  const stop=new AbortController();
  let visits=0;
  grants.paper=projection("paper",(assetId,datasetId)=>{
    if (++visits===1) stop.abort();
    return {assetId,datasetId,basis:"study-center",cells:all,evidenceRef:"unit"};
  });
  await assert.rejects(post({...base,items:papers.slice(0,256)},headers,stop.signal),{name:"AbortError"});
  grants.paper=projection("paper",(assetId,datasetId)=>({
    assetId,datasetId,basis:"study-center",cells:[b],evidenceRef:"new",
  }));
  assert.deepEqual((await query()).body.cells,[b]);
  assert.ok(visits>0 && visits<256);
});
