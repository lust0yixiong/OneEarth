import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { PGlite } from "@electric-sql/pglite";
import { postgis } from "@electric-sql/pglite-postgis";
import type { Pool } from "pg";
import express from "express";
import { geoOrthographic } from "d3-geo";
import { resolution, zoomBands } from "../src/data/evidence/globe-navigation.mjs";
import { visibleCoverageCells } from "../src/globe/coverage-grid";
import { cellAt, emptyFilters, gridSpec } from "../src/domain/spatial";
import { rectangle } from "../src/domain/geo-rectangle";
import type { Coordinate, GridSpec } from "../src/domain/types";
import { coverageIndex } from "./coverage-index";
import { coveragePublication, loadSpatialPaperPublication, synchronizeSpatialPaperPublication } from "./coverage-publication";
import { coverageRouter } from "./coverage-router";
import { paperCoverageCandidates, spatialPaperStore, type SpatialPaperEntry } from "./spatial-paper-store";
import { fetchSpatialPaperUpdate, type ProjectionQuery } from "./spatial-paper-sync";
import { GDR284_DS_KEY, questionSpatialAnchorsForPublished } from "./question-spatial-anchors";
import { spatialStore, type Chunk } from "./spatial-store";

// Only adapt the pg driver API. All storage, filtering and geometry queries run in PostGIS.
function memoryPool(t: TestContext) {
  const db = new PGlite({extensions:{postgis}});
  t.after(() => db.close());
  async function query(input: string | {text:string; values:unknown[]}, values?: unknown[]) {
    const sql = typeof input === "string" ? input : input.text;
    if (sql.includes("CREATE TABLE")) return db.exec(sql);
    const result = await db.query(sql, typeof input === "string" ? values : input.values);
    return {...result, rowCount: result.affectedRows ?? result.rows.length};
  }
  return {query, connect: async () => ({query, release(){}}), end: async () => {}} as unknown as Pool;
}

const a: Coordinate = [109,36], b: Coordinate = [115,43];
const from = Date.UTC(2018,0), until = Date.UTC(2019,0);
const grid = gridSpec("h3", 3);
const filters = {...emptyFilters(), source:"paper"};
const selection = (point: Coordinate, g: GridSpec = grid) => ({point, grid:g, id:cellAt(point,g)});
const details = {requireSelection:true, includeProducts:true, includeReferences:true};
const token = randomBytes(32).toString("hex");
const service = {authorization:"Bearer " + token, "x-oneearth-map-purpose":"public-map"};
function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>(done=>{ resolve=done; });
  return {promise,resolve};
}
function row(dsKey: string, points: Coordinate[], profile: Partial<SpatialPaperEntry["profile"]> = {}): SpatialPaperEntry {
  return {id:"earthnano:"+createHash("sha256").update(dsKey).digest("hex"), dsKey,
    title:"fixture 10.1234/not-an-identity", type:"fixture", source:"fixture", points,
    profile:{role:"data", spatial:"coverage", coverage:"fixture", years:[2018,2018], utcWindow:[from,until], ...profile},
    published:true, publicMap:true};
}
function queryFor(n: number, rows: SpatialPaperEntry[], delta = rows): ProjectionQuery {
  const head = {generation:"g"+n, revision:"r"+n, versionCount:rows.length, publishedCount:rows.filter(r=>r.published).length};
  return async input => {
    if (input.operation === "head") return {...head, operation:"head"};
    const entries = [...(input.baseGeneration ? delta : rows)].sort((x,y)=>x.id<y.id?-1:1);
    return {...head, operation:"page", entries, nextCursor:null, baseGeneration:input.baseGeneration,
      ...(input.baseGeneration && {deltaTotal:entries.length})};
  };
}

async function fixture(t: TestContext, initial: SpatialPaperEntry[]) {
  const pg = memoryPool(t);
  const store = await spatialPaperStore(pg);
  const publication = coveragePublication();
  const directory = await mkdtemp(path.join(tmpdir(), "doi-index-"));
  const index = coverageIndex(path.join(directory,"index.sqlite"));
  const sync = (query: ProjectionQuery) => synchronizeSpatialPaperPublication(store, publication, query, AbortSignal.timeout(10000));
  const candidates = paperCoverageCandidates(store);
  const backend = {...publication, paperCandidates:candidates};
  const app = express();
  const closed = gate();
  app.use("/api/coverage", express.json({limit:"2mb"}), (req,res,next)=>{
    if (req.path==="/cells") res.once("close",()=>{ if (!res.writableEnded) closed.resolve(); });
    next();
  },coverageRouter(index, backend, token));
  const server = app.listen(0, "127.0.0.1");
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    await index.close();
    await rm(directory, {recursive:true, force:true});
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const post = async (route:string, value:unknown, headers:Record<string,string>={}, signal=AbortSignal.timeout(10000)) => {
    const result = await fetch("http://127.0.0.1:"+address.port+"/api/coverage/"+route,{
      method:"POST", headers:{"content-type":"application/json","x-oneearth-request-id":randomUUID(), ...headers},
      body:JSON.stringify(value), signal,
    });
    assert.equal(result.headers.get("cache-control"),"no-store");
    const body = await result.json();
    assert.equal(JSON.stringify(body).includes(token),false);
    return {status:result.status,body};
  };
  await sync(queryFor(0,initial));
  async function scope(options:object={}) {
    const result = await post("scopes", {filters, revision:publication.revision(), batch:null, ...options});
    assert.equal(result.status,200);
    const {generation,revision} = publication.head()!;
    return {id:result.body.id, revision:result.body.revision, includeDatasetDois:true, doiHead:{generation,revision}};
  }
  async function ready(body:object) {
    for (let i=0;i<80;i++) {
      const result = await post("cells", body, service);
      assert.equal(result.status,200,JSON.stringify(result.body));
      if (!result.body.pending) return result.body;
      for (const [cell] of result.body.datasetDois.cells) assert.ok(result.body.ready.includes(cell));
      await delay(10);
    }
    assert.fail("spatial index did not finish");
  }
  return {publication, store, sync, scope, post, ready, backend, index, pg, closed};
}

test("authorized DOI counts, bound references, product compatibility, observation windows and layer versions", {timeout:60000}, async t => {
  const first = row("doi:10.1234/Same",[a,a,b]);
  const second = row("doi:10.1234/same",[a], {areaBasis:"geometry", area:rectangle(108.98,35.98,109.02,36.02)});
  const polygon = row("doi:10.1234/area",[],{areaBasis:"geometry",area:second.profile.area});
  const denied = {...row("doi:10.1234/hidden",[a]), publicMap:undefined};
  const disputed = row(GDR284_DS_KEY,[b]);
  const rows = [first, second, polygon, denied, disputed, row("name:other",[a]), row("doi:invalid",[a]),
    row("doi:10.1234/world",[a],{extent:"world"}), row("doi:10.1234/restricted",[a],{spatial:"restricted"}),
    row("doi:10.1234/nonspatial",[a],{spatial:"nonspatial"}),
    row("doi:10.1234/bbox",[],{areaBasis:"bounding-box",area:second.profile.area})];
  const {post,scope,ready,publication,pg} = await fixture(t, rows);
  const preview = await scope();
  const left = selection(a).id, right = selection(b).id;
  const cells = [left,right,left];
  const request = {...preview,grid,cells};
  const cold = await post("cells",request,service);
  assert.equal(cold.status,200);
  assert.equal(cold.body.pending,1);
  assert.deepEqual(cold.body.ready,[right]);
  assert.deepEqual(cold.body.datasetDois.cells,[[right,1]]);
  const visible = await ready(request);
  assert.deepEqual(visible.datasetDois,{head:preview.doiHead,cells:[[left,2],[right,1]]});
  assert.equal(JSON.stringify(visible).includes("earthnano:"),false);
  const selected = async (point:Coordinate,options:object={}) => ready({
    ...await scope({selection:selection(point),...options}), grid, cells:[selection(point).id], ...details,
  });
  const result = await selected(a);
  for (const key of ["members","references","sourceIds"]) assert.equal(key in result,false);
  assert.deepEqual(result.datasetDois.members,[[left,["10.1234/area","10.1234/same"]]]);
  assert.deepEqual(result.datasetDois.references,[[left,[["10.1234/area",[polygon.id]],
    ["10.1234/same",[first.id,second.id].sort()]]]]);
  assert.equal(JSON.stringify(result).includes(denied.id),false);
  const other = await selected(b);
  assert.deepEqual(other.datasetDois.members,[[right,["10.1234/same"]]]);
  assert.deepEqual(other.datasetDois.references,[[right,[["10.1234/same",[first.id]]]]]);
  assert.equal(JSON.stringify(other).includes(disputed.id),false);
  assert.deepEqual(result.datasetDois.members[0][1].filter((doi:string)=>other.datasetDois.members[0][1].includes(doi)),["10.1234/same"]);
  const head = publication.head()!;
  const anchors = publication.anchorPublication(head);
  assert.ok(anchors.state==="ready");
  assert.deepEqual(questionSpatialAnchorsForPublished(head,anchors.published,
    [{questionKey:"q",members:[{id:disputed.id,dsKey:disputed.dsKey}]}]).questions[0].anchors,[]);
  const legacy = await post("cells",{id:preview.id,revision:preview.revision,grid,cells});
  assert.equal(legacy.status,200);
  assert.equal("datasetDois" in legacy.body,false);
  assert.deepEqual(legacy.body.cells,[[left,6],[right,1]]);
  assert.deepEqual(visible.cells,legacy.body.cells);
  const registered = await scope({selection:selection(a)});
  const ordinary = await post("cells",{id:registered.id, revision:registered.revision,grid,cells:[left],...details});
  assert.equal(ordinary.status,200);
  assert.deepEqual(ordinary.body.scope,result.scope);
  assert.equal(ordinary.body.members[0][1].length,6);
  assert.equal(ordinary.body.references[0][1].length,6);
  assert.equal("datasetDois" in ordinary.body,false);
  for (const changed of [{period:[2019,2019]},{utcWindow:[until,until+1]},{type:"another"}]) {
    const zero = await selected(a,{filters:{...filters,...changed}});
    assert.deepEqual(zero.ready,[left]);
    assert.deepEqual(zero.datasetDois,{head:preview.doiHead,cells:[],members:[[left,[]]],references:[[left,[]]]});
  }
  const matching = await selected(a,{filters:{...filters,source:"",period:[2018,2018],utcWindow:[until-1,until]}});
  assert.deepEqual(matching.datasetDois,result.datasetDois);

  const layers = await spatialStore(pg);
  const layer = {id:"unit",entity_id:"unit",version:"one",title:"unit",source:"unit"};
  const chunk:Chunk = {route:"/one",layer_id:layer.id,starts:"2018-01-01",ends:"2018-02-01",level:1,
    bounds:[179,0,180,1],hash:"b".repeat(64),size:4,media:"application/octet-stream"};
  await layers.publishLayerSet([{layer,chunks:[chunk]}]);
  const read = (day:string,level:number) => layers.chunks(layer.id,day,day,level,[175,0,-179,3]);
  assert.deepEqual((await read("2018-02-01",1)).map(c=>c.route),["/one"]);
  assert.deepEqual(await read("2018-02-02",1),[]);
  assert.deepEqual(await read("2018-02-01",0),[]);
  await layers.publishLayerSet([{layer:{...layer,version:"two"},chunks:[{...chunk,route:"/two"}]}]);
  assert.deepEqual((await read("2018-02-01",1)).map(c=>c.route),["/two"]);
  assert.equal((await layers.object("/one")).hash,chunk.hash);
});

test("dual-grid viewport batches, selection limits, service purpose and late index responses", {timeout:60000}, async t => {
  const p: Coordinate = [179.98,76];
  const item = row("doi:10.2345/polar",[p]);
  const {post,scope,ready,index,publication,backend,sync,closed} = await fixture(t,[item]);
  const preview = await scope();
  const body = {...preview,grid,cells:[selection(p).id]};
  const rejectedHeaders: Record<string,string>[] = [{authorization:""}, {"x-oneearth-map-purpose":"research"},
    {origin:"http://localhost"}, {"x-forwarded-for":"127.0.0.1"}, {cookie:"not-a-session"}, {"x-oneearth-workspace":"forged"}];
  for (const extra of rejectedHeaders) {
    assert.equal((await post("cells",body,{...service,...extra})).status,403);
  }
  for (const invalid of [{visibility:{}}, {visible:[]}, {cells:[]}, {cells:Array(513).fill(body.cells[0])},
    {cells:["0"+body.cells[0]]}, {doiHead:undefined}, {doiHead:{...preview.doiHead, publicMap:true}},
    {revision:undefined}, {includeProducts:true}, {...details}, {includeDatasetDois:"true"}]) {
    assert.equal((await post("cells",{...body,...invalid},service)).status,400);
  }
  const unknown = await post("cells",{...body,doiHead:{...body.doiHead,generation:"other"}},service);
  assert.equal(unknown.status,410);
  assert.equal("datasetDois" in unknown.body,false);
  for (const options of [{filters:{...filters,source:"haina"}},{batch:{ids:[],caseId:null,layer:"all"}}]) {
    assert.equal((await post("cells",{...body,...await scope(options)},service)).status,400);
  }
  const empty = await scope({batch:{ids:[],caseId:null,layer:"all"}});
  const emptyRead = await post("cells",{id:empty.id,revision:empty.revision,grid,cells:body.cells});
  assert.deepEqual(emptyRead.body.ready,body.cells);
  assert.deepEqual(emptyRead.body.cells,[]);
  assert.equal((await post("scopes",{filters,batch:{ids:[item.id],lookups:[
    {assetId:item.id,point:b,years:[2018,2018],matched:1,items:[]}]}})).status,400);

  for (const system of ["h3","s2"] as const) for (const [i,zoom] of zoomBands.entries()) {
    const g = gridSpec(system,resolution(zoom));
    assert.equal(g.n, system==="h3"?i+2:[5,6,8,9,11,12][i]);
    if (i) assert.equal(resolution(zoom-.001),i+1);
    const projection = geoOrthographic().rotate([-p[0],-p[1]]).translate([180,160])
      .scale(145*zoom).clipExtent([[0,0],[360,320]]);
    const ids = visibleCoverageCells(g,projection,p,360,320,zoom).map(c=>c.id);
    const center = cellAt(p,g), offset = ids.indexOf(center);
    assert.ok(offset>=0);
    const batch = ids.slice(Math.floor(offset/512)*512,Math.floor(offset/512)*512+512);
    const result = await ready({...preview,grid:g,cells:batch});
    assert.deepEqual(result.ready,batch);
    assert.deepEqual(result.datasetDois.cells,[[center,1]]);
    if (i===0) {
      assert.ok(ids.length>512);
      const excessive = await post("cells",{...preview,grid:g,cells:ids.slice(0,513)},service);
      assert.equal(excessive.status,400);
    }
  }

  const read = index.read;
  const entered = gate(), release = gate();
  index.read = async (...args) => {
    const result = await read(...args);
    entered.resolve();
    await release.promise;
    return result;
  };
  const late = post("cells",body,service);
  await entered.promise;
  const history = {...row("name:history",[]),published:false,publicMap:undefined};
  await sync(queryFor(1,[item,history],[history]));
  release.resolve();
  assert.equal((await late).status,410);
  index.read = read;
  const current = await scope();
  assert.equal(current.revision,preview.revision);
  const before = backend.paperCandidates;
  backend.paperCandidates = async () => null;
  const failed = await post("cells",{...body,...current},service);
  assert.equal(failed.status,503);
  assert.equal("ready" in failed.body,false);
  backend.paperCandidates = before;
  assert.deepEqual((await ready({...body,...current})).datasetDois.cells,[[body.cells[0],1]]);

  const enteredSQL = gate(), resumeSQL = gate(), stop = new AbortController();
  let indexReads = 0;
  index.read = (...args) => {indexReads++;return read(...args);};
  backend.paperCandidates = async (...args) => {
    const result = await before(...args);
    enteredSQL.resolve();
    await resumeSQL.promise;
    return result;
  };
  const cancelled = post("cells",{...body,...current},service,stop.signal);
  await enteredSQL.promise;
  stop.abort();
  await assert.rejects(cancelled,{name:"AbortError"});
  await closed.promise;
  resumeSQL.resolve();
  await delay(0);
  assert.equal(indexReads,0);
  backend.paperCandidates = before;
  index.read = read;
  publication.recordSyncFailure({stage:"head",observedHead:null,code:"DISCOVERY_UNREACHABLE"});
  assert.equal((await post("cells",{...body,...current},service)).status,503);
  assert.equal((await post("cells",{id:current.id,grid,cells:body.cells})).status,200);
});

test("eligibility is ephemeral across delta, full replacement, denial, republication and restart", {timeout:60000}, async t => {
  const item = row("doi:10.4321/one",[a]), other = row("doi:10.4321/two",[a]);
  const {store,scope,ready,sync,post,publication} = await fixture(t,[item,other]);
  const bound = async () => ({...await scope({selection:selection(a)}),grid,cells:[selection(a).id],...details});
  const initial = await bound();
  assert.deepEqual((await ready(initial)).datasetDois.cells,[[selection(a).id,2]]);
  const without = {...item,publicMap:undefined};
  await sync(queryFor(1,[without,other],[without]));
  assert.equal((await post("cells",initial,service)).status,410);
  const reduced = await bound();
  assert.equal(initial.revision,reduced.revision);
  assert.notEqual(initial.id,reduced.id);
  const result = await ready(reduced);
  assert.deepEqual(result.datasetDois.references,[[selection(a).id,[["10.4321/two",[other.id]]]]]);
  assert.equal(JSON.stringify(result).includes(item.id),false);
  const revoked = {...other,published:false,publicMap:undefined};
  await sync(queryFor(2,[without,revoked],[revoked]));
  const denied = await post("cells",await bound(),service);
  assert.equal(denied.status,503);
  assert.equal("datasetDois" in denied.body,false);
  assert.equal((await post("scopes",{filters,batch:{ids:[item.id,other.id]}})).status,503);
  const before = await scope();
  await sync(queryFor(3,[item,other]));
  await sync(queryFor(4,[without,revoked]));
  // The previous membership was restored between two reads. The old handle must stay retired.
  assert.equal((await post("cells",{id:before.id,grid,cells:initial.cells})).status,410);
  await sync(queryFor(5,[item,other]));
  assert.deepEqual((await ready(await bound())).datasetDois.cells,[[selection(a).id,2]]);
  const snapshot = await store.readCurrent();
  assert.ok(snapshot);
  assert.equal(snapshot.entries.some(record=>"publicMap" in record),false);
  const restarted = coveragePublication();
  await loadSpatialPaperPublication(store,restarted);
  assert.equal(restarted.publicMapKeys(),null);
  const verify = (query:ProjectionQuery) => synchronizeSpatialPaperPublication(store,restarted,query,AbortSignal.timeout(5000));
  const full = queryFor(5,[without,other]);
  await assert.rejects(verify(queryFor(5,[{...item,title:"mutated"},other])),/does not match/);
  assert.equal(restarted.publicMapKeys(),null);
  let heads = 0;
  await assert.rejects(verify(async (input,signal) => {
    if (input.operation==="head" && ++heads===2) return queryFor(6,[item,other])(input,signal);
    return full(input,signal);
  }),/changed during transfer/);
  assert.equal(restarted.publicMapKeys(),null);
  await verify(async (input,signal)=>{
    if (input.operation==="page") assert.equal(input.baseGeneration,undefined);
    return full(input,signal);
  });
  assert.deepEqual([...(restarted.publicMapKeys() ?? [])],[[other.id,other.dsKey]]);
  assert.equal(JSON.stringify(restarted.watermark()).includes("earthnano:"),false);
  assert.equal(publication.publicMapKeys()?.size,2);
  assert.deepEqual(await store.readCurrent(),snapshot);
  // A full replacement with no eligibility attestation does not inherit the old grants.
  const legacy = queryFor(6,[without,{...other,publicMap:undefined}]);
  await sync(async (input,signal) => {
    if (input.operation==="page" && input.baseGeneration) return {
      ...await legacy(input,signal) as object, deltaTotal:undefined,
    };
    return legacy(input,signal);
  });
  assert.equal((await post("cells",await bound(),service)).status,503);
  const ordinary = await scope();
  const count = await post("cells",{id:ordinary.id,revision:ordinary.revision,grid,cells:initial.cells});
  assert.deepEqual(count.body.cells,[[initial.cells[0],2]]);
});

test("late head and page results cannot verify a cancelled read or start another page", async () => {
  const rowA = row("doi:10.1234/a",[a]);
  const query = queryFor(0,[rowA]);
  for (const stage of ["head","page","final"] as const) {
    const stop = new AbortController();
    let reads = 0;
    const calls: string[] = [];
    await assert.rejects(fetchSpatialPaperUpdate(async (input,signal)=>{
      calls.push(input.operation);
      const result = await query(input,signal);
      if ((input.operation==="head" && ++reads===2 ? "final" : input.operation)===stage) stop.abort();
      return result;
    },null,stop.signal),{name:"AbortError"});
    assert.equal(calls.length,stage==="head"?1:stage==="page"?2:3);
  }
});
