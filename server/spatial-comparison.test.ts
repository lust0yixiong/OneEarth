import assert from "node:assert/strict";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import test,{type TestContext} from "node:test";
import express from "express";
import {latLngToCell} from "h3-js";
import {spatialMapPublication} from "./coverage-publication";
import {mappabilityPath,spatialAccessMappabilityRouter} from "./spatial-access-mappability";
import {ProjectionDenied,discoverySpatialGrants} from "./spatial-paper-sync";
import {paperProjectionResultKind,paperProjectionQueryKind,spatialGrantDigest,
  type SpatialGrantQuery,type SpatialComparisonRow} from "./paper-projection-contract";

const head={generation:"unit-gen",revision:"unit-rev"};
const a=latLngToCell(0,0,2),b=latLngToCell(20,20,2);
const paper={id:"earthnano:"+"d".repeat(64),dsKey:"doi:10.1234/shared",published:true,publicMap:true as const,
  points:[],title:"unit",source:"unit",type:"unit",profile:{role:"data" as const,spatial:"coverage" as const,coverage:"unit"}};
function member(id:string,cell=a,relationId="r1"):SpatialComparisonRow {
  return {relationId,relationVersion:"edition-1",memberId:id,assetId:paper.id,dsKey:paper.dsKey,
    paperId:"paper-"+id,usageId:"usage-"+id,sourceRef:"public-ref-"+id,cell,expandable:true};
}
const rows=[member("a"),{...member("b"),publicationYear:2019},member("c",b)];
function entry(items:SpatialComparisonRow[]) {
  const hash=createHash("sha256");
  const entryItems=items.map(({assetId,dsKey,paperId,usageId})=>{
    hash.update(JSON.stringify([assetId,dsKey,paperId,usageId])+"\n");
    return {assetId,dsKey,paperId,usageId};
  });
  return {entryItems,entryDigest:hash.digest("hex")};
}
const pair={relationId:"r1",relationVersion:"edition-1",memberIds:["a","b"]};
const open={...pair,action:"open",mode:"entry"};
const expand={...pair,action:"expand",mode:"expanded"};
const read={action:"read",relationId:"r1",relationVersion:"edition-1",mode:"expanded"};

async function setup(t:TestContext,group=rows){
  const mapToken=randomBytes(32).toString("hex"),token=randomBytes(32).toString("hex");
  let mode:"valid"|"denied"|"missing"|"wrongDigest"|"incomplete"|"late"="valid";
  const expiresAt=new Date(Date.now()+120000).toISOString();
  const metadata={purpose:"comparison-geo",source:"paper",head,sourceVersion:"source-v1",authorizationRevision:"grant-v1",
    scopeId:"public-scope",audience:"public",precision:"h3-r2",complete:true,expiresAt,total:group.length,digest:spatialGrantDigest(group)};
  const fetcher:typeof fetch=async (_url,init)=>{
    const {kind,input}=JSON.parse(String(init?.body)).message.parts[0].data as {kind:string;input:SpatialGrantQuery};
    const headers=new Headers(init?.headers);
    assert.ok(headers.get("authorization")==="Bearer "+token);
    assert.equal(kind,paperProjectionQueryKind);
    if(input.purpose!=="comparison-geo"||mode==="missing")return Response.json({},{status:503});
    if(mode==="denied") throw new ProjectionDenied();
    assert.equal(headers.get("x-oneearth-map-purpose"),"comparison-geo");
    assert.equal(input.source,"paper");
    const offset=input.operation==="page"?Number(input.cursor):0;
    const end=offset+2;
    const value={...metadata,operation:input.operation,...(input.operation==="page"?{
      rows:group.slice(offset,end),nextCursor:end<group.length&&mode!=="incomplete"?String(end):null,
      ...(mode==="late"?{authorizationRevision:"changed"}:{})}:{}),
      ...(mode==="wrongDigest"?{digest:"0".repeat(64)}:{})};
    return Response.json({message:{messageId:randomUUID(),contextId:randomUUID(),role:"ROLE_AGENT",
      parts:[{data:{kind:paperProjectionResultKind,value}}]}});
  };
  const publication=spatialMapPublication(discoverySpatialGrants("http://127.0.0.1:12345",token,mapToken,fetcher));
  publication.activate({...head,publishedCount:1,versionCount:1,entries:[paper]});
  publication.recordVerified(publication.head()!,true);
  const refresh=async(next:typeof mode)=>{
    mode=next;
    await publication.refreshGrants(AbortSignal.timeout(3000));
  };
  await refresh("valid");
  const app=express();
  app.use(spatialAccessMappabilityRouter(publication,mapToken));
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));});
  const address=server.address();
  assert.ok(address && typeof address!=="string");
  const url="http://127.0.0.1:"+address.port+mappabilityPath;
  const base={operation:"comparison-geo",action:"list",head,coverageRevision:publication.revision(),
    entryScopeId:"runtime-scope",...entry(rows.slice(0,2))};
  async function post(changes:object={},expected=200,headers:Record<string,string>={},signal=AbortSignal.timeout(5000)){
    const r=await fetch(url,{method:"POST",signal,headers:{"content-type":"application/json",authorization:"Bearer "+mapToken,
      "x-oneearth-map-purpose":"comparison-geo","x-oneearth-request-id":randomUUID(),...headers},
      body:JSON.stringify({...base,...changes})});
    assert.equal(r.status,expected);
    assert.equal(r.headers.get("cache-control"),"no-store");
    const value=await r.json();
    assert.ok(!JSON.stringify(value).includes(mapToken));
    if (!r.ok) {
      for (const key of ["relations","endpoints","groups","proof","nextCursor","entryItems"]) assert.equal(key in value,false);
    }else{
      assert.equal(value.entryItems,undefined);
      assert.equal(value.proof.digest,metadata.digest);
      assert.equal(value.proof.total,group.length);
      assert.equal(value.proof.purpose,"comparison-geo");
      assert.doesNotMatch(JSON.stringify(value),/"paperId"|"usageId"|"dsKey"|"studyBounds"|"point"/u);
    }
    return value;
  }
  return {post,base,publication,refresh,expiresAt};
}

test("comparison preserves exact uses, scoped pairs, two members in one cell, expansion and return",async t=>{
  const {post}=await setup(t);
  assert.deepEqual((await post()).relations,[pair]);
  const current=await post(open);
  assert.deepEqual(current.groups,[{cell:a,members:["a","b"]}]);
  assert.deepEqual(current.endpoints,[
    {side:"A",memberId:"a",assetId:paper.id,version:paper.id,datasetId:paper.dsKey,sourceRef:"public-ref-a",cell:a},
    {side:"B",memberId:"b",assetId:paper.id,version:paper.id,datasetId:paper.dsKey,sourceRef:"public-ref-b",cell:a,publicationYear:2019},
  ]);
  assert.deepEqual(current.actions,["read","expand"]);
  assert.equal(current.nextCursor,undefined);
  assert.deepEqual((await post({...open,memberIds:["b","a"]})).groups,[{cell:a,members:["b","a"]}]);
  await post({...open,memberIds:["a","c"]},404);
  await post({...expand,memberIds:["a","c"]},403);
  const wide=await post(expand);
  assert.deepEqual(wide.actions,["read","return"]);
  assert.deepEqual(wide.endpoints,current.endpoints);
  assert.ok(wide.nextCursor);
  const next=await post({...read,cursor:wide.nextCursor});
  assert.deepEqual(next.groups,[{cell:a,members:["a"]},{cell:b,members:["c"]}]);
  const back=await post({...open,action:"return"});
  assert.deepEqual(back,current);
  await post({...open,action:"return",memberIds:["a","c"]},404);
  await post({...read,mode:"entry",cursor:wide.nextCursor},410);
  await post({...read,entryScopeId:"other",cursor:wide.nextCursor},410);
  await post({...read,cursor:wide.nextCursor,memberIds:["a","c"]},400);
  await post({...read,cursor:wide.nextCursor+"x"},410);
  await post({...read,memberIds:["a","c"],...entry([rows[0]])},404);
  assert.deepEqual((await post({...entry([rows[0],member("unrelated")])})).relations,[]);
  assert.deepEqual((await post(entry([]))).relations,[]);
});

test("list pages are scoped, non-expandable groups never widen and the whole request is bounded",async t=>{
  const many=Array.from({length:51},(_,i)=>rows.map(row=>({...row,relationId:"r"+(i+1),expandable:false}))).flat();
  const {post,base}=await setup(t,many);
  const page=await post();
  assert.equal(page.relations.length,50);
  assert.deepEqual((await post({cursor:page.nextCursor})).relations,[{...pair,relationId:"r51"}]);
  await post({cursor:page.nextCursor,...entry(rows)},410);
  assert.deepEqual((await post(open)).actions,["read"]);
  await post(expand,403);
  await post({...read,memberIds:pair.memberIds},403);
  await post({...open,mode:"expanded"},400);
  await post({...open,relationVersion:"old"},409);
  await post({head:{...head,generation:"stale"}},409);
  await post({entryDigest:"a".repeat(64)},409);
  await post({...entry([rows[1],rows[0]])},400);
  await post({...entry([rows[0],rows[0]])},400);
  await post({entryItems:base.entryItems.map(x=>({...x,cell:a}))},400);
  await post({entryItems:Array(10001).fill({})},413);
  await post({entryItems:["x".repeat(2*1024*1024)]},413);
  await post({queryId:"not-authority"},400);
  await post({},403,{"x-oneearth-map-purpose":"query-highlight"});
  await post({},403,{authorization:"Bearer invalid"});
  await post({},403,{"x-forwarded-for":"127.0.0.1"});
});

test("grants reject inconsistent members, scope, version, cell and unauthorized sources",async t=>{
  for (const change of [{cell:latLngToCell(0,0,3)},{sourceRef:"https://private.invalid"},
    {relationVersion:"other"},{expandable:false},{memberId:"a"},{dsKey:"doi:10.1234/not-current"},
    {paperId:rows[0].paperId,usageId:rows[0].usageId},{publicationYear:2027}]) {
    const {post}=await setup(t,[rows[0],{...rows[1],...change}]);
    await post({},503);
  }
});

test("head change, incomplete pagination, denial and expiry invalidate cached comparisons",async t=>{
  const {post,refresh,publication,expiresAt}=await setup(t);
  await post(open);
  await refresh("denied");
  await post(open,403);
  for (const mode of ["missing","wrongDigest","incomplete","late"] as const) {
    publication.clearGrants();
    await refresh(mode);
    await post(open,503);
  }
  await refresh("valid");
  await post(open);
  const clock=t.mock.method(Date,"now",()=>Date.parse(expiresAt));
  await post(open,503);
  clock.mock.restore();
  const original=publication.isPublishedPaper;
  publication.isPublishedPaper=(...args)=>{
    const visible=original(...args);
    publication.clearGrants();
    return visible;
  };
  await post(open,503);
  publication.isPublishedPaper=original;
  await refresh("valid");
  publication.activate({...head,generation:"replacement",revision:"changed",publishedCount:0,
    versionCount:1,entries:[{...paper,published:false}]});
  await post(open,409);
});

test("client cancellation interrupts a large scope without changing the next read",async t=>{
  const {post,publication}=await setup(t);
  const controller=new AbortController(),original=publication.isPublishedPaper;
  let checked=0;
  publication.isPublishedPaper=(...args)=>{
    if (++checked===1) controller.abort();
    return original(...args);
  };
  const items=Array.from({length:8000},(_,i)=>member(String(i).padStart(5,"0")));
  await assert.rejects(post(entry(items),200,{},controller.signal),{name:"AbortError"});
  await post(open);
  assert.ok(checked<items.length);
});

test("home returns only cross-cell pairs of exact granted uses with the same DOI",async t=>{
  const {post}=await setup(t);
  const empty=await post({action:"home"});
  assert.deepEqual(empty.relations,[]);
  assert.deepEqual(empty.arcs,[]);
  const result=await post({action:"home",...entry(rows)});
  assert.deepEqual(result.relations,[{...pair,memberIds:["a","c"]}]);
  assert.deepEqual(result.arcs,[{relationId:pair.relationId,cells:[a,b],uses:[0,2]}]);
  const direct=await post({...open,memberIds:["a","c"],...entry(rows),withUses:true});
  assert.deepEqual(direct.uses,[0,2]);
  await post({...expand,withUses:true},400);
  await post({action:"home",cursor:"bogus"},400);
  await post({action:"home",memberIds:["a","c"]},400);
  await post({action:"home",coverageRevision:"b".repeat(64)},409);
});
