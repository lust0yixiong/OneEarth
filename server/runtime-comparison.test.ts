import {grant,accessFixture} from "./fixtures/service-grants";
import {createComparisonAction,requestComparison,type ComparisonEntry} from "../src/workbench/comparison";
import {emptyFilters} from "../src/domain/grid-input";
import {runtimeComparisons} from "./runtime-comparison";
import {comparisonSource} from "./runtime-comparison-source";
import {runtimeRequest} from "./runtime-request";
import {spatialGrantIndexes} from "./spatial-grant-index";
import {comparisonHandler,type ComparisonPublication} from "./spatial-comparison";
import {mapServiceCaller} from "./coverage-map-access";
import {discoverySpatialGrants,discoveryPaperProjection,fetchSpatialPaperUpdate} from "./spatial-paper-sync";
import {derivePaperProjectionWatermark} from "./paper-projection-watermark";
import {readComparison,ComparisonError} from "../src/domain/comparison-client";
import type {ComparisonList,ComparisonRequest} from "../src/domain/research-object";
import assert from "node:assert/strict";
import test from "node:test";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";

import {mkdtempSync,rmSync} from "node:fs";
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
import {comparisonEntryDigest} from "./discovery-materials-contract";
import {paperCatalogAccess} from "./paper-catalog-access";
import {postgresPaperCatalog} from "./postgres-paper-catalog";
import {spatialGrantDigest,type SpatialComparisonRow} from "./paper-projection-contract";
import {type SpatialGrantPublication} from "./spatial-grant-publication";
import {type ComparisonEntryPublication} from "./comparison-entry";

const sha=(value:string)=>createHash("sha256").update(value).digest("hex");
const dsKey="doi:10.1234/unit";
const cell=latLngToCell(15,30,2);
const paper:PaperRecord={id:"earthnano:"+"a".repeat(64),dsKey,papers:4,paperTitle:"Unit",studyContext:"",points:[],
  need:{name:"Test",product:"杭州 rain",type:"climate",detail:"",status:"",source:"文献资料",datasetId:dsKey,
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

test("D4 comparison binds one released usage set to its conversation, receipts and explicit expansion",async t=>{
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
  const store=await postgresPaperCatalog(pool);
  const first=pin(await store.initializeEmpty());
  const batch:AuthorizedBatch={schema:"oneearth.authorized-papers/1",sourceVersion:"s",authorizationRevision:"a",
    expectedHead:first,complete:true,operationCount:1,approvalCount:0,
    operations:[{operation:"add",record:paper,spatialApprovals:[]}]};
  const assetId=prepareAuthorizedBatch(batch).additions[0].id;
  const {spatial,entry,rows}=approved(assetId);

  const signal=AbortSignal.timeout(18000);
  const publish=(b:AuthorizedBatch)=>publishAuthorizedCatalogChange(pool,prepareAuthorizedBatch(b));
  const head=pin((await publish({...batch,spatialGrants:[spatial],comparisonEntry:entry})).head);
  const key=()=>randomBytes(32).toString("hex"),mapKey=key(),entryKey=key(),geoKey=key(),owner=key(),conversationId=randomUUID();
  const env=["ONEEARTH_DISCOVERY_COMPARISON_TOKEN","ONEEARTH_DISCOVERY_PROJECTION_TOKEN","ONEEARTH_DISCOVERY_URL"];
  const saved=env.map(k=>process.env[k]);
  t.after(()=>env.forEach((k,i)=>{if(saved[i]===undefined)delete process.env[k];else process.env[k]=saved[i];}));
  process.env.ONEEARTH_DISCOVERY_COMPARISON_TOKEN=entryKey;
  process.env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN=geoKey;
  async function listen(app:express.Express){
    const server=app.listen(0,"127.0.0.1");
    await once(server,"listening");
    t.after(async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));});
    const addr=server.address();assert.ok(addr&&typeof addr!=="string");
    return "http://127.0.0.1:"+addr.port;
  }
  const discovery=express();
  discovery.use(accessGuard(),discoveryA2aRouter({} as DiscoveryA2aStore,async()=>assert.fail("no task"),{catalog:paperCatalogAccess(store),paperProjection:store}));
  const origin=await listen(discovery);process.env.ONEEARTH_DISCOVERY_URL=origin;
  const sync=grant("sync",Number(new URL(origin).port),"spatial","discovery");
  accessFixture("spatial",sync);
  const transport:typeof fetch=async(url,init)=>{
    process.env.ONEEARTH_ROLE="discovery";
    try{return await fetch(url,init);}finally{process.env.ONEEARTH_ROLE="spatial";}
  };
  const projection=await fetchSpatialPaperUpdate(discoveryPaperProjection(origin,transport),null,signal);
  assert.ok(projection);assert.deepEqual(pin(projection),head);
  const published=(id:string,k:string)=>projection.entries.some(r=>r.id===id&&r.dsKey===k&&r.published);
  const coverageRevision=sha(JSON.stringify(head)),at=new Date().toISOString();
  const mark=derivePaperProjectionWatermark({coverageRevision,inFlight:false,upstreamReachable:true,lastSyncedAt:at,
    lastAttemptAt:at,lastVerifiedAt:at,lastError:null,local:{...head,publishedCount:projection.publishedCount,versionCount:projection.versionCount,committedAt:at},upstream:{...head,publishedCount:projection.publishedCount,versionCount:projection.versionCount,observedAt:at}});
  const indexes=spatialGrantIndexes(()=>({head,coverageRevision,epoch:1}),published,discoverySpatialGrants(origin,geoKey,mapKey));
  await indexes.refreshGrants(signal);t.after(indexes.clearGrants);
  const spatialPath="/internal/spatial/mappability",geo=express(),calls:string[]=[];
  geo.use(accessGuard(),(_req,res,next)=>{res.set({"Cache-Control":"no-store","X-OneEarth-Service":"spatial"});next();});
  geo.get("/api/coverage/revision",(_req,res)=>res.json({revision:coverageRevision,watermark:mark}));
  geo.post(spatialPath,express.json(),mapServiceCaller(mapKey,spatialPath,"comparison-geo"),(req,_res,next)=>{
    calls.push(req.body.action);
    assert.equal(req.body.entryItems.length,2);assert.equal(req.body.entryItems[0].usageId,"u1");
    assert.equal(req.body.entryDigest,comparisonEntryDigest(req.body.entryItems));
    assert.equal(req.get("x-oneearth-operation-key"),undefined);next();
  },comparisonHandler({...indexes,isPublishedPaper:published,revision:()=>coverageRevision,watermark:()=>mark} as unknown as ComparisonPublication));
  const source=comparisonSource(await listen(geo),mapKey,entryKey);
  // Unit boundary: the list membership and current revision are supplied by
  // the fixture. No synthetic relation, grant response or action is returned.
  let version=1;
  const runtime=runtimeComparisons({highlightDomain:()=>[{assetId,datasetId:dsKey}],currentRevision:()=>version},
    ()=>({paper:{state:"ready",revision:head.revision},haina:{state:"unavailable"}}),()=>{},source);
  const app=express();app.use(accessGuard(),runtimeRequest);runtime.routes(app);
  app.post("/api/unit-comparison-list",express.json(),async(req,res)=>res.json(await runtime.list(req,res,req.body,version)));
  const base=await listen(app);
  const adapter:typeof fetch=async(path,init)=>{
    const response=await fetch(base+path,init);
    assert.ok(response.headers.has("x-oneearth-request-id"));
    const text=await response.clone().text();
    assert.doesNotMatch(text,/entryItems|entryDigest|purpose|authorizationRevision|private-|paperId|usageId|proof/);
    for(const secret of [owner,geoKey,mapKey,entryKey])assert.equal(text.includes(secret),false);
    return response;
  };
  async function list(change:object={}):Promise<ComparisonList>{
    const r=await adapter("/api/unit-comparison-list",{method:"POST",signal,headers:{"Content-Type":"application/json","X-OneEarth-Operation-Key":owner},
      body:JSON.stringify({query:"杭州 rain",type:"climate",section:"clues",source:"paper",limit:1,page:0,comparison:{conversationId},...change})});
    return r.json();
  }
  for(const change of [{scope:{period:[2000,2020]}},{source:"haina"},{ids:[assetId]},{capability:"map"},{query:""},{highlight:{}}])
    assert.deepEqual(await list(change),{state:"unsupported"});
  // Only the two members in the signed discovery closure are co-located.
  // A third member exists in another cell, but is outside the entry grant.
  const home=(body:object,headers:Record<string,string>={})=>adapter("/api/workspaces/"+conversationId+"/comparisons/home",{
    method:"POST",headers:{"Content-Type":"application/json","X-OneEarth-Operation-Key":owner,...headers},body:JSON.stringify(body)});
  assert.equal((await home({query:"杭州 rain"})).status,400);
  assert.equal((await home({memberIds:["member-1","member-3"]})).status,400);
  assert.equal((await home({},{"X-OneEarth-Operation-Key":"not-a-key"})).status,404);
  const empty=await home({});
  assert.equal(empty.status,200);
  const preview=await empty.json();
  assert.deepEqual(preview.arcs,[]);
  assert.deepEqual(preview.relations,[]);
  const initial=await list();assert.equal(initial.state,"ready");assert.equal(initial.relations.length,1);
  const relation=initial.relations[0];
  const request=(scope:{scopeId:string;version:string},kind:ComparisonRequest["kind"]):ComparisonRequest=>({
    scopeId:scope.scopeId,version:scope.version,kind,relationId:relation.relationId,actionId:randomUUID()});
  const send=(action:ComparisonRequest,k=owner,c=conversationId)=>readComparison(c,action,k,signal,adapter);
  const retry=(action:ComparisonRequest)=>send({...action,kind:"read",memberIds:undefined,cursor:undefined});
  const denied=(status:number)=>(e:unknown)=>e instanceof ComparisonError&&e.status===status;
  const open={...request(initial,"open"),memberIds:relation.memberIds};
  await assert.rejects(send(open,key()),denied(404));
  await assert.rejects(send(open,owner,randomUUID()),denied(404));
  await assert.rejects(send({...open,memberIds:["member-1","member-3"]}),denied(409));
  await assert.rejects(send({...open,kind:"expand"}),denied(409));
  const start=await send(open);
  assert.deepEqual(start.groups,[{cell,members:["member-2","member-1"]}]);
  assert.ok(start.endpoints.every(e=>e.assetId===assetId&&e.version===assetId));
  assert.equal(start.endpoints[1].publicationYear,2023);
  assert.deepEqual(await retry(open),start);
  const expand=request(start,"expand");
  await assert.rejects(retry(expand),denied(404));
  const wide=await send(expand);
  assert.equal(wide.mode,"expanded");assert.ok(wide.nextCursor);
  assert.deepEqual(await retry(expand),wide);
  assert.equal(calls.filter(v=>v==="expand").length,1);
  await assert.rejects(send(expand),denied(409));
  const advance={...request(wide,"read"),cursor:wide.nextCursor};
  const next=await send(advance);
  assert.equal(next.endpoints[1].memberId,"member-3");assert.equal(next.groups.length,2);
  assert.deepEqual(await retry(advance),next);
  await assert.rejects(retry(expand),denied(409));
  const back=request(next,"return");
  const restored=await send(back);assert.deepEqual(restored.endpoints,start.endpoints);assert.equal(restored.mode,"entry");
  assert.deepEqual(await retry(back),restored);
  await assert.rejects(send({...request(restored,"read"),cursor:wide.nextCursor}),denied(410));
  // Compare the actual UI action constructor and response validator on every mode.
  const fromList:ComparisonEntry={query:{conversationId,key:owner},offer:initial,relation,filters:emptyFilters()};
  async function use(action:ReturnType<typeof createComparisonAction>){
    const response=await requestComparison(fromList,action,false,signal,adapter);
    assert.equal(response.state,"ready");
    const readback=await requestComparison(fromList,action,true,signal,adapter);
    assert.deepEqual(readback,response);
    return response;
  }
  const offered=await use(createComparisonAction(fromList,"open"));
  const expanded=await use(createComparisonAction(fromList,"expand",offered));
  assert.notEqual(expanded.version,offered.version);
  const shifted=await use(createComparisonAction(fromList,"read",expanded,offered,expanded.nextCursor));
  assert.equal(shifted.version,expanded.version);
  assert.equal(shifted.endpoints[1].memberId,"member-3");
  const entryAgain=await use(createComparisonAction(fromList,"return",shifted,offered));
  assert.equal(entryAgain.version,offered.version);
  assert.deepEqual(entryAgain.endpoints,offered.endpoints);
  version++;await assert.rejects(send({...request(restored,"read"),memberIds:relation.memberIds}),denied(409));version--;
  await publish({...batch,expectedHead:head,operationCount:0,operations:[],spatialGrants:[]});
  await assert.rejects(send({...request(restored,"read"),memberIds:relation.memberIds}),denied(409));
  assert.equal((await list()).state,"expired");
  assert.equal(calls.filter(a=>a==="return").length,2);
});
