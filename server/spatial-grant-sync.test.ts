import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import {setImmediate} from "node:timers/promises";
import test from "node:test";
import express from "express";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import {coverageIndex} from "./coverage-index";
import {coverageRouter} from "./coverage-router";
import {loadSpatialPaperPublication, pollSpatialPaperPublication, spatialMapPublication} from "./coverage-publication";
import {mappabilityPath,spatialAccessMappabilityRouter} from "./spatial-access-mappability";
import {discoverySpatialGrants,ProjectionDenied,type GrantQuery} from "./spatial-paper-sync";
import {readSpatialGrant} from "./spatial-grant-sync";
import {paperProjectionQueryKind,paperProjectionResultKind,spatialGrantDigest,
  type SpatialGrantBinding,type SpatialGrantQuery,type SpatialGrantResult,type SpatialGrantRow,
  type SpatialStudyRow} from "./paper-projection-contract";

const head={generation:"unit-g",revision:"unit-r"};
const paper={id:"earthnano:"+"1".repeat(64),dsKey:"doi:10.1234/unit",published:true,
  title:"unit",source:"unit",type:"unit",points:[],profile:{role:"data" as const,spatial:"coverage" as const,coverage:"unit"}};
const snapshot={...head,versionCount:1,publishedCount:1,entries:[paper]};
const study:SpatialGrantBinding={purpose:"study-center-intensity",source:"paper",head};
const grid=gridSpec("h3",2);
const a=cellAt([10,20],grid),b=cellAt([30,20],grid),c=cellAt([50,20],grid);
const hainaRevision="b".repeat(64);
const relations:SpatialStudyRow[]=[10,30].map((x,i)=>({
  sourceRef:"ref-"+i,assetId:paper.id,dsKey:paper.dsKey,studyBounds:[x-1,19,x+1,21],publicationYear:2020,
}));
const expiresAt=new Date(Date.now()+300000).toISOString();
const haina={assetId:"haina:123",datasetId:"haina:123"};
const identity={assetId:paper.id,datasetId:paper.dsKey};
function fixture(q:SpatialGrantQuery,custom?:SpatialGrantRow[]):SpatialGrantResult {
  const rows:SpatialGrantRow[]=custom??(q.purpose==="comparison-geo"?[]:q.purpose===study.purpose?relations:q.source==="paper"?
    [{...identity,evidenceRef:"approved-center",basis:"study-center",cells:[a]}]:
    [{...haina,evidenceRef:"approved-catalogue",basis:"public-catalogue",cells:[b]}]);
  const meta={head:q.head,purpose:q.purpose,source:q.source,complete:true as const,sourceVersion:"unit-version",
    authorizationRevision:"auth",scopeId:"scope",audience:"public" as const,precision:"h3-r2" as const,
    expiresAt,total:rows.length,digest:spatialGrantDigest(rows),...(q.source==="haina"?{hainaRevision}:{})};
  if (q.operation==="head") return {...meta,operation:"head"};
  const n=Number(q.cursor);
  return {...meta,operation:"page",rows:rows.slice(n,n+1),nextCursor:n+1<rows.length?String(n+1):null};
}
const published=(id:string,key:string)=>id===paper.id && key===paper.dsKey;
const signal=()=>AbortSignal.timeout(5000);

test("production publication refresh drives both original HTTP consumers with independent A2A messages",async t=>{
  const mapToken=randomBytes(32).toString("hex"),grantToken=randomBytes(32).toString("hex");
  const calls:string[]=[];
  let started!:()=>void;
  const ready=new Promise<void>(resolve=>{started=resolve;});
  let mode:"normal"|"denied"|"missing"|"changed"|"paperDenied"="normal";
  const fetcher:typeof fetch=async (url,init)=>{
    const headers=new Headers(init!.headers);
    const {message}=JSON.parse(String(init!.body));
    const {kind,input}=message.parts[0].data;
    assert.equal(kind,paperProjectionQueryKind);
    assert.equal(String(url),"http://127.0.0.1:12345/message:send");
    assert.ok(headers.get("authorization")==="Bearer "+grantToken);
    assert.equal(headers.get("x-oneearth-map-purpose"),input.purpose);
    assert.equal(headers.get("a2a-version"),"1.0");
    assert.equal(init?.redirect,"error");
    assert.deepEqual(input.head,head);
    calls.push([input.purpose,input.source,input.operation].join("/"));
    if (calls.length===13) started();
    if (mode==="missing") return Response.json({},{status:503});
    if (mode==="denied" && input.purpose===study.purpose) return Response.json({},{status:403});
    if (mode==="paperDenied" && input.source==="paper") return Response.json({},{status:403});
    const value=fixture(input);
    if (mode==="changed") value.authorizationRevision="changed";
    return Response.json({message:{messageId:randomUUID(),contextId:randomUUID(),role:"ROLE_AGENT",
      parts:[{data:{kind:paperProjectionResultKind,value}}]}});
  };
  const query=discoverySpatialGrants("http://127.0.0.1:12345",grantToken,mapToken,fetcher);
  const publication=spatialMapPublication(query);
  const store={readCurrent:async()=>null,publish:async()=>true};
  const stop=pollSpatialPaperPublication(store,publication,async input=>input.operation==="head"?
    {...snapshot,operation:"head"}:{...snapshot,operation:"page",nextCursor:null},60000);
  t.after(stop);
  const index=coverageIndex(":memory:");
  const app=express();
  app.use("/api/coverage",express.json(),coverageRouter(index,publication,mapToken));
  app.use(spatialAccessMappabilityRouter(publication,mapToken));
  const server=app.listen(0,"127.0.0.1");
  t.after(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await index.close();});
  await once(server,"listening");
  const addr=server.address();
  assert.ok(addr&&typeof addr!=="string");
  await ready;
  await setImmediate();
  const origin="http://127.0.0.1:"+addr.port;
  const post=async(path:string,body:object,purpose?:string)=>{
    const res=await fetch(origin+path,{method:"POST",signal:signal(),body:JSON.stringify(body),headers:{
      "content-type":"application/json",...(purpose?{authorization:"Bearer "+mapToken,"x-oneearth-map-purpose":purpose}:{})}});
    const data=await res.json();
    if (!res.ok) for (const key of ["proof","studyIntensity","cells","matched","ready"]) assert.equal(key in data,false);
    return {data,status:res.status,header:res.headers.get("x-oneearth-haina-revision")};
  };
  const registration=await post("/api/coverage/scopes",{filters:emptyFilters(),batch:null});
  assert.equal(registration.status,200);
  const {id,revision}=registration.data;
  assert.equal(calls.length,13);
  const body={id,revision,grid,cells:[c,b,a],includeStudyIntensity:true,doiHead:head,year:2026,singleYear:false};
  const read=()=>post("/api/coverage/cells",body,study.purpose);
  const high=(source:"paper"|"haina")=>post(mappabilityPath,{operation:"query-highlight",source,
    head,coverageRevision:revision,grid,cells:[b,c],items:[source==="paper"?identity:haina]},"query-highlight");
  assert.equal((await post("/api/coverage/cells",body,"public-map")).status,403);
  assert.equal((await post("/api/coverage/cells",{...body,cells:[a,a]},study.purpose)).status,400);
  const ok=await read();
  assert.equal(ok.status,200);
  assert.deepEqual(ok.data.proof,{purpose:study.purpose,scopeId:"scope",sourceVersion:"unit-version",
    authorizationRevision:"auth",complete:true,expiresAt,relationCount:2,relationDigest:spatialGrantDigest(relations)});
  assert.deepEqual(ok.data.ready,[c,b,a]);
  assert.deepEqual(ok.data.studyIntensity.cells,[[c,0,-1],[b,0.297,7],[a,0.297,7]]);
  assert.deepEqual((await high("paper")).data,{head,coverageRevision:revision,matched:true,cells:[]});
  const secondary=await high("haina");
  assert.equal(secondary.header,hainaRevision);
  assert.deepEqual(secondary.data,{head,coverageRevision:revision,matched:true,cells:[b]});
  mode="denied";
  await publication.refreshGrants(signal());
  assert.equal((await read()).status,403);
  assert.equal((await high("paper")).status,200);
  mode="paperDenied";
  await publication.refreshGrants(signal());
  assert.equal((await high("paper")).status,403);
  assert.deepEqual(await high("haina"),secondary);
  mode="changed";
  await publication.refreshGrants(signal());
  assert.equal((await read()).status,409);
  assert.equal((await high("paper")).status,409);
  mode="missing";
  await publication.refreshGrants(signal());
  assert.equal((await read()).status,503);
  assert.equal((await high("haina")).status,503);
  stop();
});

test("all ordered rows and both bound heads must agree, including explicitly empty grants",async()=>{
  const read=(query:GrantQuery,binding=study)=>readSpatialGrant(binding,query,published,signal());
  const order:string[]=[];
  const receive:GrantQuery=async q=>{order.push(q.operation);return fixture(q,[]);};
  const empty=await read(receive);
  assert.deepEqual(order,["head","page","head"]);
  if(empty==="unchanged")throw Error();
  order.length=0;
  assert.equal(await readSpatialGrant(study,receive,published,signal(),empty.metadata),"unchanged");
  assert.deepEqual(order,["head"]);
  order.length=0;
  await readSpatialGrant(study,receive,published,signal(),structuredClone(empty.metadata));
  assert.deepEqual(order,["head","page","head"]);
  for(const patch of [{rows:undefined},{nextCursor:"x"},{digest:"a".repeat(64)},{total:1},{authorizationRevision:"other"}]){
    await assert.rejects(read(async q=>q.operation==="page"?{...fixture(q,[]),...patch}:fixture(q,[])));
  }
  await assert.rejects(read(async q=>{if(q.operation==="page")throw Error("revoked");return fixture(q,[]);}));
  let emptyHeads=0;
  await assert.rejects(read(async q=>q.operation==="head"&&++emptyHeads===2?{...fixture(q,[]),scopeId:"rotated"}:fixture(q,[])));
  assert.ok(empty.rows.length===0);
  for (const mutate of [{complete:false},{purpose:"query-highlight"},{source:"haina"},{audience:"private"},
    {precision:"h3-r3"},{expiresAt:"2000-01-01T00:00:00Z"},{scopeId:""},{authorizationRevision:""},
    {head:{...head,revision:"previous"}},{digest:"b".repeat(64)},{total:3},{unexpected:true}]) {
    await assert.rejects(read(async q=>({...fixture(q),...mutate})));
  }
  for (const change of [{nextCursor:null},{nextCursor:""},{rows:[]},{scopeId:"other"},{digest:"a".repeat(64)}]) {
    await assert.rejects(read(async q=>q.operation==="page"&&!q.cursor?{...fixture(q),...change}:fixture(q)));
  }
  for (const bad of [{assetId:"earthnano:"+"2".repeat(64)},{dsKey:"doi:10.1234/other"},
    {sourceRef:"ref-0"},{publicationYear:2027},{studyBounds:[-181,1,0,1]}]) {
    await assert.rejects(read(async q=>fixture(q,[relations[0],{...relations[1],...bad} as SpatialStudyRow])));
  }
  let heads=0;
  await assert.rejects(read(async q=>q.operation==="head"&&++heads===2?{...fixture(q),sourceVersion:"other"}:fixture(q)));
  const binding:SpatialGrantBinding={head,purpose:"query-highlight",source:"paper"};
  const known:SpatialGrantRow={...identity,basis:"study-center",evidenceRef:"unit",cells:[a]};
  for (const rows of [[known,known],[{...known,cells:[a,a]}],[{...known,cells:[a,b].sort().reverse()}],
    [{...known,cells:["bad"]}],[{...known,evidenceRef:""}]]) {
    await assert.rejects(read(async q=>fixture(q,rows),binding));
  }
  await assert.rejects(read(async q=>({...fixture(q),hainaRevision:undefined}),{...binding,source:"haina"}));
});

test("restart, cancellation, late replacement and credential separation never restore old authority",async()=>{
  const mapToken=randomBytes(32).toString("hex");
  for (const origin of ["https://example.invalid","http://127.0.0.1:1234"]) {
    let invoked=false;
    const query=discoverySpatialGrants(origin,origin.startsWith("https")?randomBytes(32).toString("hex"):mapToken,
      mapToken,async()=>{invoked=true;throw Error();});
    await assert.rejects(query({...study,operation:"head"},signal()));
    assert.equal(invoked,false);
  }
  let mode="ok";
  const controller=new AbortController();
  const publication=spatialMapPublication(async q=>{
    if (mode==="late" && q.operation==="page") {
      publication.activate({...snapshot,generation:"changed",revision:"changed"});
    }
    if (mode==="cancel" && q.operation==="page") controller.abort();
    return fixture(q);
  });
  await loadSpatialPaperPublication({readCurrent:async()=>snapshot,publish:async()=>false},publication);
  assert.equal(publication.studyIntensity(),null);
  publication.recordVerified(headWithCounts(),false);
  await publication.refreshGrants(signal());
  assert.equal(publication.studyIntensity(),null);
  publication.verifyRestoredMap(snapshot);
  await publication.refreshGrants(signal());
  assert.ok(publication.studyIntensity());
  publication.clearGrants();
  mode="cancel";
  await publication.refreshGrants(controller.signal);
  assert.equal(publication.studyIntensity(),null);
  mode="late";
  await publication.refreshGrants(signal());
  assert.equal(publication.studyIntensity(),null);
  function headWithCounts(){return {...head,versionCount:1,publishedCount:1};}
});

test("an expired grant is unreadable on a hot index and a slow secondary cannot mask paper revocation",async t=>{
  let slow=false,denied=false;
  let resume!:()=>void;
  const gate=new Promise<void>(resolve=>{resume=resolve;});
  const publication=spatialMapPublication(async q=>{
    if (q.source==="haina" && slow) await gate;
    if (q.source==="paper" && denied) throw new ProjectionDenied();
    return fixture(q);
  });
  publication.activate(snapshot);
  publication.recordVerified(publication.head()!,true);
  await publication.refreshGrants(signal());
  assert.ok(publication.studyIntensity());
  slow=true;
  const inFlight=publication.refreshGrants(signal());
  await setImmediate();
  denied=true;
  const later=publication.refreshGrants(signal());
  await setImmediate();
  assert.equal(publication.studyIntensity(),"denied");
  assert.equal(publication.queryHighlight("paper"),"denied");
  resume();
  await Promise.all([inFlight,later]);
  assert.ok(publication.queryHighlight("haina"));
  t.mock.method(Date,"now",()=>Date.parse(expiresAt));
  assert.equal(publication.queryHighlight("haina"),null);
});
