import assert from "node:assert/strict";
import {createHash, randomBytes, randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {cellAt, emptyFilters, gridSpec} from "../src/domain/spatial";
import {coverageIndex} from "./coverage-index";
import {coveragePublication} from "./coverage-publication";
import {coverageRouter} from "./coverage-router";
import {buildStudyIntensity} from "./coverage-study-intensity";
import type {PublishedIntensity} from "./spatial-grant-index";

type Source = Parameters<typeof buildStudyIntensity>[0];
type Relation = Source["relations"][number];
const head = {generation:"fixture-generation",revision:"fixture-revision"};
const grid = gridSpec("h3",2);
const cell = (lon: number) => cellAt([lon,20],grid);
function relation(sourceRef: string, doi: string, year: number, lon: number): Relation {
  return {sourceRef,dsKey:"doi:10.1234/"+doi,publicationYear:year,studyBounds:[lon-5,18,lon+5,22]};
}
function source(relations: Relation[]): Source {
  const serialized = relations.map(r=>JSON.stringify([r.sourceRef,r.dsKey,r.publicationYear,r.studyBounds])+"\n").join("");
  return {head,sourceVersion:"unit-source",authorizationRevision:"unit-grant",complete:true,
    purpose:"study-center-intensity",relationCount:relations.length,relations,
    relationDigest:createHash("sha256").update(serialized).digest("hex")};
}

test("center weights use full same-head DOI membership, not occurrences, visible cells or requested years",()=>{
  const rows = [relation("one","DATA",2000,10),relation("two","data",2000,10),relation("three","data",2026,30)];
  const index = buildStudyIntensity(source(rows));
  assert.ok(index);
  const [a,b,empty] = [10,30,5].map(cell);
  assert.deepEqual(index.read([a,b,empty],2026,false),[[a,0.297,7],[b,0.297,7],[empty,0,-1]]);
  assert.deepEqual(index.read([a],2000,true),[[a,0.297,7]]);
  assert.deepEqual(index.read([b,a],2025,false),[[b,0,-1],[a,0.297,7]]);
  assert.deepEqual(index.read([a,b],2026,true),[[a,0,-1],[b,0.297,7]]);
  const shuffled = buildStudyIntensity(source([...rows].reverse()));
  assert.deepEqual(shuffled?.read([a],2026,false),index.read([a],2026,false));
});

test("annual slots round after summation, cumulative slots and independently rounded all-years stay distinct",()=>{
  const rows = [10,30,50,70,90].flatMap((lon,i)=>[
    relation("a"+i,"a",2000,lon),relation("b"+i,"b",2025,lon),
  ]);
  const index = buildStudyIntensity(source(rows));
  assert.ok(index);
  const id = cell(10);
  assert.deepEqual(index.read([id],2000,true),[[id,0.1878,5]]);
  assert.deepEqual(index.read([id],2025,false),[[id,0.3756,9]]);
  assert.deepEqual(index.read([id],2026,false),[[id,0.3757,9]]);
  const single = buildStudyIntensity(source(rows.map(r=>({...r,publicationYear:2026}))));
  assert.deepEqual(single?.read([id],2026,true),[[id,0.3757,9]]);
  const dense = Array.from({length:100},(_,i)=>relation(String(i),String(i),2010,10));
  assert.deepEqual(buildStudyIntensity(source(dense))?.read([id],2010,true),[[id,42,71]]);
});

test("partial provenance, malformed boxes, duplicate sources or a bad digest invalidate the whole index",()=>{
  const r = relation("one","one",2010,10);
  const full = source([r]);
  for (const invalid of [
    {...full,complete:false}, {...full,sourceVersion:""}, {...full,purpose:"public-map"},
    {...full,authorizationRevision:" "}, {...full,relationCount:2}, {...full,relations:[]},
    {...full,relationDigest:"0".repeat(64)}, source([r,r]), source([{...r,sourceRef:""}]),
    source([{...r,publicationYear:1999}]), source([{...r,publicationYear:2027}]),
    source([{...r,studyBounds:[0,90,10,91]}]),source([{...r,studyBounds:[0,0,NaN,3]}]),
    source([{...r,dsKey:"name:no-doi"}]),source([{...r,dsKey:"doi:invalid"}]),
  ]) assert.equal(buildStudyIntensity(invalid as Source),null);
  const empty = buildStudyIntensity(source([]));
  assert.deepEqual(empty?.read([cell(10)],2026,false),[[cell(10),0,-1]]);
});

test("controlled R2 HTTP reads fail closed independently of ordinary products and dataset DOI permissions",async t=>{
  const mapToken = randomBytes(32).toString("hex");
  const service = {authorization:"Bearer "+mapToken,"x-oneearth-map-purpose":"study-center-intensity"};
  const publication = coveragePublication();
  const item = {id:"earthnano:"+"c".repeat(64),dsKey:"doi:10.1234/visible",title:"unit",type:"unit",
    source:"unit",published:true,publicMap:true as const,points:[[10,20] as [number,number]],
    profile:{role:"data" as const,spatial:"coverage" as const,coverage:"unit"}};
  publication.activate({...head,entries:[item],publishedCount:1,versionCount:1});
  publication.recordVerified(publication.head()!,true);
  let verified: PublishedIntensity | "denied" | null = null;
  const backend = {...publication, paperCandidates:async()=>[item.id],
    studyIntensity:undefined as undefined | (() => typeof verified)};
  const index = coverageIndex(":memory:");
  const app = express();
  app.use("/api/coverage",express.json(),coverageRouter(index,backend,mapToken));
  const server = app.listen(0,"127.0.0.1");
  t.after(async()=>{
    server.closeAllConnections();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
    await index.close();
  });
  await once(server,"listening");
  const addr = server.address();
  assert.ok(addr && typeof addr !== "string");
  const post = async (route:string, body:object, headers:Record<string,string>={})=>{
    const result = await fetch("http://127.0.0.1:"+addr.port+"/api/coverage/"+route,{
      method:"POST",headers:{"content-type":"application/json","x-oneearth-request-id":randomUUID(),...headers},
      body:JSON.stringify(body),signal:AbortSignal.timeout(5000),
    });
    assert.equal(result.headers.get("cache-control"),"no-store");
    const data = await result.json();
    if (!result.ok) {
      for (const key of ["ready","cells","studyIntensity","datasetDois","members","references"])
        assert.equal(key in data,false);
    }
    return {status:result.status,data};
  };
  const filters=emptyFilters(),revision=publication.revision()!;
  const register = async (extra:object={})=>{
    const result = await post("scopes",{filters,revision,batch:null,...extra});
    assert.equal(result.status,200);
    return result.data;
  };
  const registered = await register();
  const base = {id:registered.id,revision,grid,cells:[cell(10),cell(30)]};
  const query = {...base,doiHead:head,includeStudyIntensity:true,year:2026,singleYear:false};
  const read = (extra:object={})=>post("cells",{...query,...extra},service);
  assert.equal((await post("cells",query)).status,403);
  assert.equal((await post("cells",query,{...service,"x-oneearth-map-purpose":"other"})).status,403);
  assert.equal((await post("cells",query,{...service,"x-forwarded-for":"127.0.0.1"})).status,403);
  assert.equal((await read()).status,503,"a publicMap record alone must never supply intensity");
  assert.equal((await read({doiHead:{...head,revision:"other"}})).status,409);
  const product = await post("cells",base);
  assert.equal(product.status,200);
  assert.equal("studyIntensity" in product.data,false);
  const doi = await post("cells",{...base,doiHead:head,includeDatasetDois:true},{...service,"x-oneearth-map-purpose":"public-map"});
  assert.equal(doi.status,200);
  assert.deepEqual(doi.data.datasetDois.cells,[[cell(10),1]]);
  assert.equal("studyIntensity" in doi.data,false);
  for (const invalid of [
    {includeProducts:true},{includeDatasetDois:true},{requireSelection:false},{includeReferences:false},
    {year:2027},{year:2001.5},{year:undefined},{singleYear:0},{singleYear:undefined},{doiHead:undefined},
    {revision:undefined},{visible:[]},{authorizationRevision:"forged"},{studyBounds:[0,0,1,1]},
    {grid:gridSpec("s2",2),cells:[cellAt([10,20],gridSpec("s2",2))]},
    {grid:gridSpec("h3",3),cells:[cellAt([10,20],gridSpec("h3",3))]},
    {id:(await register({filters:{...filters,source:"paper"}})).id},
    {id:(await register({filters:{...filters,period:[2020,2025]}})).id},
    {id:(await register({batch:{layer:"all",caseId:null,ids:[]}})).id},
  ]) assert.equal((await read(invalid)).status,400);

  backend.studyIntensity=()=>verified;
  verified="denied";
  assert.equal((await read()).status,403);
  const input = source([relation("one","one",2025,30)]);
  const proof={purpose:"study-center-intensity" as const,sourceVersion:"unit",authorizationRevision:"unit",scopeId:"unit",
    complete:true as const,expiresAt:new Date(Date.now()+60000).toISOString(),relationCount:1,relationDigest:"a".repeat(64)};
  verified={...buildStudyIntensity({...input,head:{...head,generation:"older"}})!,proof};
  assert.equal((await read()).status,409);
  verified={...buildStudyIntensity(input)!,proof};
  const ok=await read();
  assert.equal(ok.status,200);
  assert.deepEqual(ok.data,{revision,scope:registered.scope,watermark:publication.watermark(),ready:base.cells,pending:0,proof,
    studyIntensity:{head,year:2026,singleYear:false,cells:[[cell(10),0,-1],[cell(30),0.42,10]]}});
  assert.deepEqual((await read({singleYear:true})).data.studyIntensity.cells,[[cell(10),0,-1],[cell(30),0,-1]]);
  verified=null;
  assert.equal((await read()).status,503);
  verified={...buildStudyIntensity(input)!,proof};
  publication.recordSyncFailure({stage:"head",code:"DISCOVERY_UNREACHABLE",observedHead:null});
  assert.equal((await read()).status,503);
  publication.recordVerified(publication.head()!,false);
  assert.equal((await read()).status,200);
  publication.activate({generation:"replacement",revision:"next",publishedCount:0,versionCount:1,
    entries:[{...item,published:false,publicMap:undefined}]});
  assert.equal((await read()).status,410);
});
