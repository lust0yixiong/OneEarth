import {grant,accessFixture} from "./fixtures/service-grants";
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
import {hainaRecord} from "../src/domain/haina-record";
import type {PaperRecord} from "../src/domain/paper-record";
import {accessGuard} from "./access";
import {prepareAuthorizedBatch,type AuthorizedBatch} from "./authorized-paper-batch";
import {publishAuthorizedCatalogChange} from "./controlled-paper-publication";
import {discoveryA2aRouter} from "./discovery-a2a-server";
import type {DiscoveryA2aStore} from "./discovery-a2a-store";
import {paperQueryKind} from "./discovery-materials-contract";
import {hainaService} from "./haina-search";
import {paperCatalogAccess} from "./paper-catalog-access";
import {postgresPaperCatalog} from "./postgres-paper-catalog";
import {paperProjectionQueryKind,paperProjectionResultKind,spatialGrantDigest,type SpatialGrantRow} from "./paper-projection-contract";
import {checkedSpatialGrants,publishedHainaSnapshot,type SpatialGrantPublication} from "./spatial-grant-publication";

const sha=(s:string)=>createHash("sha256").update(s).digest("hex");
const pin=({generation,revision}:AuthorizedBatch["expectedHead"])=>({generation,revision});
const hainaConfig={endpoint:"https://example.invalid/fixture",areaId:"unit",ak:"",sk:""};
const synced="2026-01-01T00:00:00.000Z";
const hainaRevision=sha(JSON.stringify([synced,hainaConfig.endpoint,hainaConfig.areaId]));
const dsKey="doi:10.1234/unit";
const paper:PaperRecord={id:"earthnano:"+"a".repeat(64),dsKey,papers:1,paperTitle:"Unit",studyContext:"",points:[],
  need:{name:"Unit",product:"Unit",type:"Unit",detail:"",status:"",source:"文献资料",datasetId:dsKey,
    profile:{role:"data",spatial:"nonspatial",coverage:"",access:"",limitation:""},
    tabs:[{kind:"table",label:"论文用法（本页）",rows:[["Unit","","","","paper-unit","dataset-unit"]]}]}};
const cell=latLngToCell(10,20,2);
const proof={paperId:"paper-unit",usageId:"dataset-unit"};
const expiresAt=new Date(Date.now()+3600000).toISOString();

function approved(assetId:string) {
  const base={sourceVersion:"source-v1",authorizationRevision:"new-v1",scopeId:"scope",scopeEvidenceRef:"private-scope",
    audience:"public",precision:"h3-r2",complete:true,expiresAt} as const;
  function seal(v:Omit<SpatialGrantPublication,"digest"|"total">):SpatialGrantPublication {
    return {...v,total:v.rows.length,digest:spatialGrantDigest(v.rows)};
  }
  const study=seal({...base,purpose:"study-center-intensity",source:"paper",rows:[2,1].map(i=>({
    sourceRef:"ref-"+i,assetId,dsKey,publicationYear:2020+i,studyBounds:[19,9,21,11],
    proof:{...proof,boundsRef:"private-bounds-"+i,yearRef:"private-year-"+i},
  }))});
  const primary=seal({...base,purpose:"query-highlight",source:"paper",rows:[{
    assetId,datasetId:dsKey,evidenceRef:"highlight-1",basis:"study-center",cells:[cell],
    proof:{centers:[{...proof,sourceRef:"center",cell}]},
  }]});
  const secondary=seal({...base,purpose:"query-highlight",source:"haina",hainaRevision,rows:[{
    assetId:"haina:11",datasetId:"haina:11",evidenceRef:"highlight-2",basis:"public-catalogue",cells:[cell],
    proof:{version:"edition"},
  }]});
  return [study,primary,secondary];
}

test("purpose manifests require independent scope, exact proofs, counts, unique order and digest",()=>{
  const [study,primary,secondary]=approved(paper.id);
  const digest=sha([2,1].map(i=>JSON.stringify(["ref-"+i,paper.id,dsKey,2020+i,[19,9,21,11]])+"\n").join(""));
  assert.equal(study.digest,digest);
  assert.equal(primary.digest,sha(JSON.stringify([paper.id,dsKey,"highlight-1","study-center",[cell]])+"\n"));
  assert.equal(spatialGrantDigest([]),sha(""));
  for (const change of [{complete:false},{audience:"workspace"},{scopeEvidenceRef:""},{purpose:"public-map"},
    {precision:"h3-r3"},{source:"haina"},{total:0},{digest:"0".repeat(64)},{expiresAt:"2000-01-01T00:00:00Z"},
    {rows:[...study.rows].reverse()},{publicMap:true}])
    assert.throws(()=>checkedSpatialGrants([{...study,...change} as SpatialGrantPublication]));
  const bad=(grant:SpatialGrantPublication,...rows:unknown[])=>assert.throws(()=>checkedSpatialGrants([{
    ...grant,total:rows.length,rows:rows as SpatialGrantPublication["rows"],digest:spatialGrantDigest(rows as SpatialGrantRow[]),
  }]));
  bad(study,study.rows[0],study.rows[0]);
  bad(study,{...study.rows[0],studyBounds:[5,0,4,9]});
  bad(study,{...study.rows[0],publicationYear:1999});
  bad(study,{...study.rows[0],proof:{...proof,yearRef:"private-year"}});
  bad(primary,primary.rows[0],primary.rows[0]);
  bad(primary,{...primary.rows[0],cells:[]});
  bad(primary,{...primary.rows[0],basis:"public-catalogue"});
  bad(secondary,{...secondary.rows[0],cells:[cell,cell]});
  bad(secondary,{...secondary.rows[0],cells:[cell,latLngToCell(0,0,2)].sort().reverse()});
  bad(secondary,{...secondary.rows[0],cells:[latLngToCell(10,20,3)]});
  bad(secondary,{...secondary.rows[0],proof:{version:""}});
  assert.throws(()=>checkedSpatialGrants([primary,primary]));
});

test("operator delta to native loopback A2A grants, revalidation, restart, expiry, rollback and revocation",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"oe-grant-"));
  const db=new PGlite();
  t.after(async()=>{await db.close();rmSync(dir,{recursive:true,force:true});});
  const query=async(sql:string,args?:unknown[])=>{
    if (!args && sql.includes("CREATE TABLE") && sql.includes(";")) {
      await db.exec(sql);return {rows:[],rowCount:0};
    }
    const result=await db.query(sql,args);
    return {rows:result.rows,rowCount:result.affectedRows||result.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}})} as unknown as Pool;
  let store=await postgresPaperCatalog(pool);
  const initial=pin(await store.initializeEmpty());
  const token=randomBytes(32).toString("hex");
  const previous=process.env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN;
  process.env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN=token;
  t.after(()=>{if(previous===undefined)delete process.env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN;
    else process.env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN=previous;});
  const file=join(dir,"haina-catalog.json");
  const open=(version:string,time=synced,access="Public")=>{
    const records=[hainaRecord({id:11,name:"fixture",authorizationType:access,version})];
    writeFileSync(file,JSON.stringify({areaId:hainaConfig.areaId,endpoint:hainaConfig.endpoint,synced:time,total:1,records}));
    return hainaService(file,{config:hainaConfig,fetcher:async()=>assert.fail("no upstream")});
  };
  let haina=open("edition");
  const snapshot=()=>publishedHainaSnapshot(haina)();
  const app=express();
  app.use(accessGuard());
  const provider=()=>discoveryA2aRouter({} as DiscoveryA2aStore,async()=>assert.fail("no task"),{
    catalog:paperCatalogAccess(store),paperProjection:store,grantHaina:snapshot,
  });
  let route=provider();
  app.use((req,res,next)=>route(req,res,next));
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  t.after(()=>{server.closeAllConnections();server.close();});
  const address=server.address();assert.ok(address && typeof address!=="string");
  const sync=grant("sync",address.port,"spatial","discovery");
  accessFixture("discovery",sync);
  const send=async(input:Record<string,unknown>,status=200,override:Record<string,string>={},kind=paperProjectionQueryKind)=>{
    const headers:Record<string,string>={"Content-Type":"application/a2a+json","A2A-Version":"1.0"};
    if (kind===paperProjectionQueryKind&&!input.purpose)headers.Authorization="Bearer "+sync.token;
    if (input.purpose) Object.assign(headers,{Authorization:"Bearer "+token,"X-OneEarth-Map-Purpose":input.purpose});
    const response=await fetch("http://127.0.0.1:"+address.port+"/message:send",{method:"POST",headers:{...headers,...override},
      body:JSON.stringify({message:{messageId:randomUUID(),role:"ROLE_USER",parts:[{data:{kind,input}}]}})});
    const text=await response.text();
    assert.equal(response.status,status);
    assert.equal(response.headers.get("cache-control"),"no-store");
    assert.ok(!text.includes(token));
    assert.doesNotMatch(text,/scopeEvidenceRef|private-|usageId|"proof"|spatialGrants/);
    if (status!==200) {assert.doesNotMatch(text,/earthnano:|doi:|studyBounds|"rows"|haina:/);return;}
    const data=JSON.parse(text).message.parts[0].data;
    if(kind===paperProjectionQueryKind)assert.equal(data.kind,paperProjectionResultKind);
    return data.value;
  };
  const batch:AuthorizedBatch={schema:"oneearth.authorized-papers/1",expectedHead:initial,sourceVersion:"s",authorizationRevision:"a",
    complete:true,operationCount:1,approvalCount:0,operations:[{operation:"add",record:paper,spatialApprovals:[]}]};
  const id=prepareAuthorizedBatch(batch).additions[0].id;
  const grants=approved(id);
  const fileBytes=JSON.stringify({...batch,spatialGrants:grants});
  const approvedPath=join(dir,"approved.json");
  writeFileSync(approvedPath,fileBytes);
  const check=(digest:string)=>spawnSync(process.execPath,["--import","tsx","scripts/publish-authorized-papers.ts",
    "--check",approvedPath,digest],{encoding:"utf8",env:{PATH:process.env.PATH,HOME:dir,TMPDIR:dir}});
  const receipt=check(sha(fileBytes));
  assert.equal(receipt.status,0);
  assert.equal(JSON.parse(receipt.stdout).counts.spatialGrants,3);
  assert.doesNotMatch(receipt.stdout,/private-|studyBounds|usageId/);
  assert.equal(check("0".repeat(64)).status,1);
  const request={operation:"head",purpose:"study-center-intensity",source:"paper",head:initial};
  await send(request,503);
  const publish=(v:AuthorizedBatch)=>publishAuthorizedCatalogChange(pool,prepareAuthorizedBatch(v),snapshot);
  const bad=structuredClone(grants);
  Object.assign(bad[0].rows[0].proof,{usageId:"foreign"});
  await assert.rejects(publish({...batch,spatialGrants:bad}));
  await assert.rejects(publish({...batch,spatialGrants:approved(paper.id)}));
  haina=open("wrong");
  await assert.rejects(publish({...batch,spatialGrants:grants}));
  assert.deepEqual(pin(await store.status()),initial);
  assert.deepEqual(await store.getMany([id]),[]);
  haina=open("edition");
  const head=pin((await publish({...batch,spatialGrants:grants})).head);
  await send(request,409);
  request.head=head;
  delete process.env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN;
  await send(request,503);
  process.env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN=token;
  const mapToken=process.env.ONEEARTH_SPATIAL_MAP_TOKEN;
  process.env.ONEEARTH_SPATIAL_MAP_TOKEN=token;
  try {await send(request,503);} finally {
    if(mapToken===undefined) delete process.env.ONEEARTH_SPATIAL_MAP_TOKEN;
    else process.env.ONEEARTH_SPATIAL_MAP_TOKEN=mapToken;
  }
  for(const extra of [{Authorization:""},{Authorization:"Bearer "+randomUUID()},{"X-OneEarth-Map-Purpose":"query-highlight"},
    {Cookie:"unit=1"},{"X-Forwarded-For":"127.0.0.1"},{"Sec-Fetch-Site":"same-origin"},{Referer:"http://localhost"}] as Record<string,string>[])
    await send(request,403,extra);
  await send({...request,source:"haina"},400);
  await send({...request,cursor:""},400);
  await send({...request,operation:"page",cursor:"",limit:251},400);
  await send({...request,operation:"page",cursor:"01",limit:1},400);
  await send({...request,operation:"page",cursor:"",limit:1,rows:[]},400);
  const ordinary=await send({operation:"page",generation:head.generation,cursor:"",limit:1});
  assert.equal(ordinary.entries[0].publicMap,undefined);
  assert.doesNotMatch(JSON.stringify(ordinary),/studyBounds|scopeId|queryHighlight|authorizationRevision/);
  const current=await send({operation:"current",ids:[id]},200,{},paperQueryKind);
  assert.doesNotMatch(JSON.stringify(current),/studyBounds|scopeId|queryHighlight|authorizationRevision/);
  for (const g of grants) {
    const q={...request,purpose:g.purpose,source:g.source};
    const header=await send(q);
    const {scopeEvidenceRef,rows,...rest}=g;
    assert.deepEqual(header,{...rest,operation:"head",head});
    let cursor="",count=0;
    const collected:SpatialGrantRow[]=[];
    do{
      const page=await send({...q,operation:"page",cursor,limit:1});
      const {rows:part,nextCursor,...meta}=page;
      assert.deepEqual(meta,{...header,operation:"page"});
      collected.push(...part);cursor=nextCursor;
      assert.ok(++count<=rows.length);
    }while(cursor!==null);
    assert.deepEqual(collected,rows.map(({proof,...r})=>r));
    assert.equal(spatialGrantDigest(collected),header.digest);
    assert.deepEqual(await send(q),header);
  }
  const secondary={...request,purpose:"query-highlight",source:"haina"};
  haina=open("edition","2026-01-02T00:00:00.000Z");
  await send(secondary,409);
  haina=open("wrong");await send(secondary,503);
  haina=open("edition",synced,"Limited");await send(secondary,503);
  haina=open("edition");
  store=await postgresPaperCatalog(pool);route=provider();
  await send(request);await send(secondary);
  const damaged=await db.query<{checksum:string}>("UPDATE paper_spatial_grants SET checksum='invalid' WHERE purpose='study-center-intensity' RETURNING checksum");
  assert.equal(damaged.rows.length,1);
  store=await postgresPaperCatalog(pool);route=provider();
  await send(request,503);
  await send(secondary);
  const controller=new AbortController();controller.abort();
  await assert.rejects(store.projectionGrant({...request,operation:"head",purpose:"study-center-intensity",source:"paper"},controller.signal),{name:"AbortError"});
  const op={...batch,expectedHead:head,operationCount:0,operations:[]};
  await assert.rejects(publish({...op,spatialGrants:grants}));
  assert.deepEqual(pin(await store.status()),head);
  const empty={...grants[1],authorizationRevision:"empty",total:0,digest:sha(""),rows:[]};
  const revised=pin((await publish({...op,spatialGrants:[empty]})).head);
  assert.notEqual(revised.generation,head.generation);assert.notEqual(revised.revision,head.revision);
  await send({...request,operation:"page",cursor:"1",limit:1},409);
  const blank={...request,head:revised,purpose:"query-highlight"};
  const page=await send({...blank,operation:"page",cursor:"",limit:1});
  assert.deepEqual(page.rows,[]);assert.equal(page.nextCursor,null);
  assert.equal(page.total,0);assert.equal(page.digest,sha(""));
  await send({...request,head:revised},503);
  const delta=await send({operation:"page",generation:revised.generation,baseGeneration:head.generation,cursor:"",limit:1});
  assert.equal(delta.deltaTotal,0);assert.deepEqual(delta.entries,[]);
  const revoked=pin((await publish({...op,expectedHead:revised,spatialGrants:[]})).head);
  await send(blank,409);
  await send({...blank,head:revoked},503);
  const renewed=grants.map(g=>({...g,authorizationRevision:"renewed"}));
  const restored=pin((await publish({...op,expectedHead:revoked,spatialGrants:renewed})).head);
  await send({...request,head:restored});
  const actualNow=Date.now;
  try {
    Date.now=()=>Date.parse(expiresAt)+1;
    await send({...request,head:restored},503);
  }finally{Date.now=actualNow;}
  const removed=pin((await publish({...batch,expectedHead:restored,operations:[{operation:"revoke",dsKey,previousId:id}]})).head);
  await send({...request,head:restored},409);
  await send({...request,head:removed},503);
  await send({...secondary,head:removed},503);
  assert.deepEqual((await store.getPublished([id])).records,[]);
});
