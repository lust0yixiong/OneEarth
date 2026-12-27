import assert from "node:assert/strict";
import test from "node:test";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import {spawnSync} from "node:child_process";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import express from "express";
import {PGlite} from "@electric-sql/pglite";
import {latLngToCell} from "h3-js";
import type {Pool} from "pg";
import type {PaperRecord} from "../src/domain/paper-record";
import {accessGuard} from "./access";
import {prepareAuthorizedBatch,type AuthorizedBatch} from "./authorized-paper-batch";
import {publishAuthorizedCatalogChange} from "./controlled-paper-publication";
import {discoveryA2aRouter} from "./discovery-a2a-server";
import type {DiscoveryA2aStore} from "./discovery-a2a-store";
import {comparisonEntryDigest,compareEntryItems,paperQueryKind,paperResultKind} from "./discovery-materials-contract";
import {paperCatalogAccess} from "./paper-catalog-access";
import {postgresPaperCatalog} from "./postgres-paper-catalog";
import {paperProjectionQueryKind,paperProjectionResultKind,spatialGrantDigest,type SpatialComparisonRow} from "./paper-projection-contract";
import {checkedSpatialGrants,type SpatialGrantPublication} from "./spatial-grant-publication";
import {checkedComparisonEntry,checkEntrySize,EntryTooLarge,type ComparisonEntryPublication} from "./comparison-entry";

const sha=(value:string)=>createHash("sha256").update(value).digest("hex");
const dsKey="doi:10.1234/unit";
const cell=latLngToCell(15,30,2);
const paper:PaperRecord={id:"earthnano:"+"a".repeat(64),dsKey,papers:4,paperTitle:"Unit",studyContext:"",points:[],
  need:{name:"Test",product:"Assetonly",type:"climate",detail:"",status:"",source:"文献资料",datasetId:dsKey,
    profile:{role:"data",spatial:"nonspatial",coverage:"",access:"",limitation:""},
    tabs:[{kind:"table",label:"论文用法（本页）",rows:[
      ["Alpha","rain","气温","杭州","p1","u1"],
      ["Beta","Rain","降水","杭州","p2","u2"],
      ["Gamma","rain","气温","上海","p3","u3"],
      ["Outside","rain","气温","杭州","p4","u4"],
    ]}]}};
const pin=({generation,revision}:AuthorizedBatch["expectedHead"])=>({generation,revision});
const body={purpose:"comparison-geo" as const,source:"paper" as const,audience:"public" as const,scopeId:"scope-1",
  complete:true as const,sourceVersion:"original-v1",authorizationRevision:"grant-v1",expiresAt:new Date(Date.now()+3600000).toISOString()};
const publicRows=(assetId:string)=>[2,1,3].map((i):SpatialComparisonRow=>({
  relationId:"relation",relationVersion:"v1",memberId:"member-"+i,assetId,dsKey,paperId:"p"+i,usageId:"u"+i,
  sourceRef:"ref-"+i,cell:i<3?cell:latLngToCell(-15,80,2),expandable:true,...(i===1?{publicationYear:2023}:{}),
}));
const approved=(assetId:string)=>{
  const rows=publicRows(assetId);
  const spatial:SpatialGrantPublication={...body,scopeEvidenceRef:"private-spatial",precision:"h3-r2",
    total:rows.length,digest:spatialGrantDigest(rows),rows:rows.map(row=>({...row,proof:{
      relationRef:"private-relation",sourceApprovalRef:"private-source-"+row.paperId,cellRef:"private-cell-"+row.paperId,
      expansionRef:"private-expansion",...(row.publicationYear?{yearRef:"private-year"}:{}),
    }}))};
  // Independent entry scope, deliberately not the order or size of the map.
  const uses=[1,2].map(i=>({assetId,dsKey,paperId:"p"+i,usageId:"u"+i,sourceRef:"ref-"+i}));
  const entry:ComparisonEntryPublication={...body,scopeEvidenceRef:"private-entry",rows:uses,total:uses.length,
    digest:sha(uses.map(u=>JSON.stringify([assetId,dsKey,u.paperId,u.usageId,u.sourceRef])+"\n").join(""))};
  return {spatial,entry,rows};
};

test("D4 comparison proofs distinguish same-cell usages, bind field order and reject cross-purpose or partial authority",()=>{
  const {rows,entry,spatial}=approved(paper.id);
  const lines=rows.map(r=>JSON.stringify([r.relationId,r.relationVersion,r.memberId,r.assetId,r.dsKey,r.paperId,
    r.usageId,r.sourceRef,r.cell,r.expandable,r.publicationYear??null])+"\n");
  assert.equal(spatial.digest,sha(lines.join("")));
  assert.notEqual(spatial.digest,spatialGrantDigest([...rows].reverse()));
  assert.equal(checkedSpatialGrants([spatial])[0].rows.length,3);
  for(const change of [{purpose:"query-highlight"},{purpose:"study-center-intensity"},{source:"haina"},
    {scopeEvidenceRef:""},{complete:false},{expiresAt:"2020-01-01T00:00:00Z"}])
    assert.throws(()=>checkedSpatialGrants([{...spatial,...change} as SpatialGrantPublication]));
  for(const change of [{memberId:rows[0].memberId},{relationVersion:"v2"},{paperId:"p2",usageId:"u2"},
    {cell:latLngToCell(10,20,3)},{sourceRef:"https://example.invalid/private"},{publicationYear:1999},
    {sourceRef:"private-expansion"},{expandable:false},{proof:{}},{unapproved:"data"}]){
    const copy=structuredClone(spatial);
    Object.assign(copy.rows[1],change);
    copy.digest=spatialGrantDigest(copy.rows);
    assert.throws(()=>checkedSpatialGrants([copy]));
  }
  const noExpansion=structuredClone(spatial);
  for(const row of noExpansion.rows) Reflect.deleteProperty(row.proof,"expansionRef");
  assert.throws(()=>checkedSpatialGrants([noExpansion]));
  for(const row of noExpansion.rows) Object.assign(row,{expandable:false});
  noExpansion.digest=spatialGrantDigest(noExpansion.rows);
  assert.doesNotThrow(()=>checkedSpatialGrants([noExpansion]));
  Object.assign(noExpansion.rows[0],{expandable:true,proof:spatial.rows[0].proof});
  noExpansion.digest=spatialGrantDigest(noExpansion.rows);
  assert.throws(()=>checkedSpatialGrants([noExpansion]));
  assert.throws(()=>checkedComparisonEntry(entry,[]));
  const wrongSource=structuredClone(spatial);
  Object.assign(wrongSource.rows[0],{sourceRef:"different"});
  wrongSource.digest=spatialGrantDigest(wrongSource.rows);
  assert.throws(()=>checkedComparisonEntry(entry,[wrongSource]));
  for(const change of [{scopeId:"wrong"},{sourceVersion:"other"},{authorizationRevision:"old"},
    {complete:false},{total:3},{digest:"0".repeat(64)},{rows:[...entry.rows].reverse()}])
    assert.throws(()=>checkedComparisonEntry({...entry,...change} as ComparisonEntryPublication,[spatial]));
  const items=entry.rows.map(({sourceRef,...item})=>item);
  assert.equal(comparisonEntryDigest(items),sha(items.map(i=>JSON.stringify([i.assetId,i.dsKey,i.paperId,i.usageId])+"\n").join("")));
  assert.ok(compareEntryItems(items[0],items[1])<0);
  assert.doesNotThrow(()=>checkEntrySize(10000,"a".repeat(2*1024*1024-2)));
  assert.throws(()=>checkEntrySize(10001),EntryTooLarge);
  assert.throws(()=>checkEntrySize(1,"界".repeat(700000)),EntryTooLarge);
});

test("D4 approved entry matches individual uses without geographic inference and fails closed on revocation",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"oe-d4-"));
  const db=new PGlite();
  t.after(async()=>{await db.close();rmSync(dir,{recursive:true,force:true});});
  const query=async(sql:string,args?:unknown[])=>{
    if(!args && sql.includes("CREATE TABLE") && sql.includes(";")){
      await db.exec(sql);return {rows:[],rowCount:0};
    }
    const result=await db.query(sql,args);
    return {rows:result.rows,rowCount:result.affectedRows||result.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}})} as unknown as Pool;
  let store=await postgresPaperCatalog(pool);
  const first=pin(await store.initializeEmpty());
  const batch:AuthorizedBatch={schema:"oneearth.authorized-papers/1",sourceVersion:"s",authorizationRevision:"a",
    expectedHead:first,complete:true,operationCount:1,approvalCount:0,
    operations:[{operation:"add",record:paper,spatialApprovals:[]}]};
  const assetId=prepareAuthorizedBatch(batch).additions[0].id;
  const {spatial,entry,rows}=approved(assetId);
  const input={...batch,spatialGrants:[spatial],comparisonEntry:entry};
  const bytes=JSON.stringify(input),file=join(dir,"reviewed.json");
  writeFileSync(file,bytes);
  const receipt=spawnSync(process.execPath,["--import","tsx","scripts/publish-authorized-papers.ts","--check",file,sha(bytes)],
    {encoding:"utf8",env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir}});
  assert.equal(receipt.status,0);
  assert.equal(JSON.parse(receipt.stdout).counts.comparisonEntry,true);
  assert.doesNotMatch(receipt.stdout,/private-|paperId|usageId|relationId/);
  const publish=(b:AuthorizedBatch)=>publishAuthorizedCatalogChange(pool,prepareAuthorizedBatch(b));
  const invalid=structuredClone(input);
  Object.assign(invalid.spatialGrants[0].rows[0],{usageId:"unknown"});
  invalid.spatialGrants[0].digest=spatialGrantDigest(invalid.spatialGrants[0].rows);
  await assert.rejects(publish(invalid));
  const wrong=structuredClone(input);
  wrong.comparisonEntry.rows[0].usageId="wrong";
  wrong.comparisonEntry.digest=sha(wrong.comparisonEntry.rows.map(r=>JSON.stringify([assetId,dsKey,r.paperId,r.usageId,r.sourceRef])+"\n").join(""));
  await assert.rejects(publish(wrong));
  assert.deepEqual(await store.getMany([assetId]),[]);
  const head=pin((await publish(input)).head);
  const entryToken=randomBytes(32).toString("hex"),projectionToken=randomBytes(32).toString("hex");
  for(const [key,value] of Object.entries({ONEEARTH_DISCOVERY_COMPARISON_TOKEN:entryToken,ONEEARTH_DISCOVERY_PROJECTION_TOKEN:projectionToken})){
    const old=process.env[key];process.env[key]=value;
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
  }
  const router=()=>discoveryA2aRouter({} as DiscoveryA2aStore,async()=>assert.fail("no task"),
    {catalog:paperCatalogAccess(store),paperProjection:store});
  let handler=router();
  const app=express();app.use(accessGuard());app.use((req,res,next)=>handler(req,res,next));
  const server=app.listen(0,"127.0.0.1");await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  const address=server.address();assert.ok(address && typeof address!=="string");
  const send=async(kind:string,request:object,status=200,headers:Record<string,string>={})=>{
    const response=await fetch("http://127.0.0.1:"+address.port+"/message:send",{method:"POST",
      headers:{"Content-Type":"application/a2a+json","A2A-Version":"1.0",
        "X-OneEarth-Map-Purpose":"comparison-geo","X-OneEarth-Request-Id":randomUUID(),
        Authorization:"Bearer "+(kind===paperQueryKind?entryToken:projectionToken),...headers},
      body:JSON.stringify({message:{messageId:randomUUID(),role:"ROLE_USER",parts:[{data:{kind,input:request}}]}})});
    const raw=await response.text();
    assert.equal(response.status,status);
    assert.equal(response.headers.get("cache-control"),"no-store");
    assert.ok(!raw.includes(entryToken) && !raw.includes(projectionToken));
    assert.doesNotMatch(raw,/private-|scopeEvidenceRef|"proof"|comparisonEntry|spatialGrants/);
    if(status!==200){assert.doesNotMatch(raw,/memberId|usageId|assetId|entryItems|earthnano:|doi:/);return;}
    const data=JSON.parse(raw).message.parts[0].data;
    assert.equal(data.kind,kind===paperQueryKind?paperResultKind:paperProjectionResultKind);
    if(kind===paperQueryKind) {
      assert.doesNotMatch(raw,/relationId|expandable|sourceRef|"cell"/);
      assert.equal(data.operation,(request as {operation:string}).operation);
    }
    return data.value;
  };
  const lookup={operation:"comparison-entry",expectedHead:head,query:"杭州 RAIN 杭州",type:"climate",source:"paper",section:"clues"};
  const scoped={operation:"head",head,purpose:"comparison-geo",source:"paper"};
  for(const change of [{query:" "},{entryItems:[]},{page:1},{scope:{}},{queryId:"d1"},{source:"haina"},{section:"entities"}])
    await send(paperQueryKind,{...lookup,...change},400);
  await send(paperQueryKind,lookup,403,{Authorization:"Bearer "+projectionToken});
  await send(paperProjectionQueryKind,scoped,403,{Authorization:"Bearer "+entryToken});
  await send(paperQueryKind,lookup,403,{"X-OneEarth-Map-Purpose":"query-highlight"});
  await send(paperQueryKind,lookup,403,{"Sec-Fetch-Site":"same-origin"});
  await send(paperProjectionQueryKind,{...scoped,source:"haina"},400);
  await send(paperQueryKind,{...lookup,expectedHead:first},409);
  const value=await send(paperQueryKind,lookup);
  const items=entry.rows.map(({sourceRef,...item})=>item);
  assert.deepEqual(value,{head,purpose:body.purpose,sourceVersion:body.sourceVersion,
    authorizationRevision:body.authorizationRevision,scopeId:body.scopeId,expiresAt:body.expiresAt,
    complete:true,entryItems:items,entryDigest:comparisonEntryDigest(items)});
  assert.deepEqual((await send(paperQueryKind,{...lookup,query:"杭州 气温",source:""})).entryItems,[items[0]]);
  for(const change of [{query:"Assetonly"},{query:"上海"},{type:"other"},{query:"Outside"}])
    assert.deepEqual((await send(paperQueryKind,{...lookup,...change})).entryItems,[]);
  const exact=await send(paperQueryKind,{operation:"current",ids:[assetId],expectedHead:head});
  assert.equal(exact.records[0].need.tabs[0].rows.length,4);
  const meta=await send(paperProjectionQueryKind,scoped);
  assert.equal(meta.total,3);
  const out:SpatialComparisonRow[]=[];
  for(const cursor of ["","1","2"]){
    const page=await send(paperProjectionQueryKind,{...scoped,operation:"page",cursor,limit:1});
    assert.equal(page.digest,meta.digest);
    out.push(...page.rows);
  }
  assert.deepEqual(out,rows);
  assert.equal(out[0].cell,out[1].cell);
  assert.notEqual(out[0].memberId,out[1].memberId);
  assert.equal(meta.digest,spatialGrantDigest(out));
  assert.deepEqual(await send(paperProjectionQueryKind,scoped),meta);
  store=await postgresPaperCatalog(pool);handler=router();
  assert.deepEqual(await send(paperQueryKind,lookup),value);
  const aborted=new AbortController();aborted.abort();
  await assert.rejects(store.comparisonEntry({...lookup,operation:"comparison-entry",source:"paper",section:"clues"},aborted.signal),{name:"AbortError"});
  const now=Date.now;
  try {
    Date.now=()=>Date.parse(body.expiresAt)+1;
    await send(paperQueryKind,lookup,503);
    await send(paperProjectionQueryKind,scoped,503);
  } finally {Date.now=now;}
  const next=pin((await publish({...batch,expectedHead:head,operations:[],operationCount:0,
    spatialGrants:[{...spatial,authorizationRevision:"next"}]})).head);
  await send(paperQueryKind,lookup,409);
  await send(paperQueryKind,{...lookup,expectedHead:next},503);
  await send(paperProjectionQueryKind,{...scoped,head:next});
  const revoked=pin((await publish({...batch,expectedHead:next,operations:[{operation:"revoke",dsKey,previousId:assetId}]})).head);
  await send(paperProjectionQueryKind,{...scoped,head:next},409);
  await send(paperProjectionQueryKind,{...scoped,head:revoked},503);
  await send(paperQueryKind,{...lookup,expectedHead:revoked},503);
  assert.deepEqual((await store.getPublished([assetId])).records,[]);
});
