import "./guard-layer-transfer.mjs";
import {createHash} from "node:crypto";
import {existsSync} from "node:fs";
import {mkdir, readFile, readdir, rename, writeFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import type {SpatialFixture} from "./spatial-fixture/input";
import {layerObjects, spatialStore, type Bounds, type Chunk, type Layer} from "../server/spatial-store";
import type { RainCatalog, RainManifest } from "../src/domain/rainfall";

async function seedProduction() {
const sourceRoot=path.resolve(process.env.ONEEARTH_DATA_DIR || ".local/globe-data");
const index=await spatialStore();
const objects=layerObjects();
const layers = new Map<string, {layer:Layer; chunks:Chunk[]}>();
let count=0;
async function indexFile(layer:Layer, route:string, media:string, bytes:Buffer,
    starts:string|null=null, ends:string|null=null, level:number|null=null, bounds:Bounds|null=null) {
  let entry = layers.get(layer.id);
  if (!entry) {
    entry = {layer, chunks:[]};
    layers.set(layer.id, entry);
  }
  entry.chunks.push({route,media,starts,ends,level,bounds,layer_id:layer.id,...await objects.put(bytes)});
  count++;
  }

try {
  const rainInfo:Layer={id:"imerg",entity_id:"nasa:imerg-monthly",version:"V07B",title:"NASA GPM IMERG 月降水",source:"https://gpm.nasa.gov/data/imerg"};
  const rainDir=path.join(sourceRoot,"imerg");
  const original:RainCatalog=JSON.parse(await readFile(path.join(rainDir,"catalog.json"),"utf8"));
  const selected=(process.env.ONEEARTH_IMERG_YEARS || "2023,2024").split(",").map(Number);
  const catalog={...original, years:original.years.filter(entry=>selected.includes(entry.year))};
  if(catalog.years.length!==selected.length)throw Error("缺少指定的 IMERG 年份。");
  await indexFile(rainInfo,"/precip-data/catalog.json","application/json",Buffer.from(JSON.stringify(catalog)));
  for(const {year} of catalog.years){
    const manifestBytes=await readFile(path.join(rainDir,String(year),"manifest.json"));
    const manifest:RainManifest=JSON.parse(manifestBytes.toString());
    for(const month of manifest.months){
      if(!month)continue;
      const mm=String(month.month).padStart(2,"0");
      const starts=year+"-"+mm+"-01";
      const ends=new Date(Date.UTC(year,month.month,0)).toISOString().slice(0,10);
      for(const [level,factor] of manifest.factors.entries()){
        const dir=path.join(rainDir,month.path,String(level));
        const degrees=manifest.step*manifest.tileSize*factor;
        const entries=(await readdir(dir)).filter(name=>/^\d+-\d+\.bin\.gz$/.test(name));
        if(entries.length!==Math.round(360/degrees)*Math.round(180/degrees))throw Error("IMERG 分块不完整："+month.path+"/"+level);
        for(const file of entries){
          const [x,y]=file.split(/[.-]/).slice(0,2).map(Number);
          const w=-180+x*degrees,n=90-y*degrees;
          await indexFile(rainInfo,"/precip-data/"+month.path+"/"+level+"/"+file,"application/octet-stream",
            await readFile(path.join(dir,file)),starts,ends,level,[w,n-degrees,w+degrees,n]);
        }
      }
    }
    await indexFile(rainInfo,"/precip-data/"+year+"/manifest.json","application/json",manifestBytes);
  }
  for(const id of [1846764,1846639]){
    const base="/visualizations/haina/"+id;
    const dir=path.resolve("public"+base);
    const bytes=await readFile(path.join(dir,"manifest.json"));
    const data=JSON.parse(bytes.toString());
    const layer:Layer={id:String(id),entity_id:"haina:"+id,version:String(data.version),title:data.name || "海纳 "+id,source:"https://cn.zero2x.org/data-hub/portal/dataset?id="+id};
    for(const frame of data.frames ?? data.cities){
      const date=frame.date ?? data.date ?? null;
      await indexFile(layer,frame.image,"image/webp",await readFile(path.join(dir,path.basename(frame.image))),
        date,date,0,frame.bounds ?? data.grid?.bounds ?? null);
    }
    await indexFile(layer,base+"/manifest.json","application/json",bytes);
  }
  await index.publishLayerSet([...layers.values()]);
  console.log(JSON.stringify({layers:(await index.layers()).length,objectsIndexed:count,engine:index.engine,postgis:await index.version(),objects:objects.backend}));
} finally {await index.close();}
}

// Where the fixed seed stopped, so that a failed run keeps the stage beside its error.
let stage = "arguments";

/** The fixed seed accepts only an explicit local test database and an explicit loopback object store of this ticket's test names. */
async function fixtureResources() {
  // Shared helpers load only for the fixture, so the production seed keeps its own module graph.
  const {assertPgTestDsn} = await import("./testing/pg-test-dsn.mjs");
  const database = process.env.ONEEARTH_SPATIAL_DATABASE_URL;
  if (!database) throw Error("固定种子要求显式的 ONEEARTH_SPATIAL_DATABASE_URL。");
  assertPgTestDsn(database, "ONEEARTH_SPATIAL_DATABASE_URL");
  const dsn = new URL(database);
  // A DSN without a port falls back to 5432, which no fixture run owns.
  if (!dsn.port) throw Error("固定种子要求 ONEEARTH_SPATIAL_DATABASE_URL 带显式端口，不使用默认端口。");
  const endpoint = process.env.ONEEARTH_OBJECT_ENDPOINT, bucket = process.env.ONEEARTH_OBJECT_BUCKET;
  const prefix = process.env.ONEEARTH_OBJECT_PREFIX;
  if (!endpoint || !bucket || !prefix)
    throw Error("固定种子要求显式的 ONEEARTH_OBJECT_ENDPOINT、ONEEARTH_OBJECT_BUCKET 与 ONEEARTH_OBJECT_PREFIX。");
  if (!/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):\d+\/?$/u.test(endpoint))
    throw Error("固定种子只接受带显式端口的回环地址对象存储端点，不带凭据、路径或查询。");
  // Only a test bucket under a test prefix: an existing bucket with another prefix is still not a fixture store.
  if (!/^oneearth-fixture-[a-f0-9]{8,64}$/u.test(bucket)) throw Error("固定种子只使用测试桶 oneearth-fixture-<十六进制后缀>。");
  if (!/^spatial-fixture-[a-f0-9]{8,64}$/u.test(prefix.replace(/\/?$/, "")))
    throw Error("固定种子只使用测试前缀 spatial-fixture-<十六进制后缀>/。");
  return {
    database: dsn,
    object: {endpoint: new URL(endpoint).origin, bucket, prefix: prefix.replace(/\/?$/, "/")},
  };
}

/** Reads the published index and every stored object back and compares them with the fixed inputs. */
async function verifyFixture(index: Awaited<ReturnType<typeof spatialStore>>, objects: ReturnType<typeof layerObjects>,
  fixture: SpatialFixture) {
  const mismatches: string[] = [];
  const stored = (await index.layers()).map(layer => JSON.stringify(layer));
  if (stored.join("\n") !== fixture.layers.map(layer => JSON.stringify(layer)).join("\n"))
    mismatches.push("图层清单与固定种子不一致");
  const digests = new Set<string>();
  for (const layer of fixture.layers) {
    const expected = fixture.routes.filter(item => item.layer === layer.id);
    const rows = new Map((await index.exportChunks(layer.id)).map(row => [row.route, row]));
    // An indexed route outside the fixed seed stays readable, but it must not pass as part of the seed.
    const known = new Set(expected.map(item => item.route));
    const foreign = [...rows.keys()].filter(route => !known.has(route));
    if (foreign.length) mismatches.push(layer.id + " 含固定种子以外的路由 " + foreign.length + " 条（" + foreign.slice(0, 5).join("、") + "）");
    for (const item of expected) {
      digests.add(item.sha256);
      const row = rows.get(item.route);
      if (!row) {mismatches.push(layer.id + " 缺少路由 " + item.route); continue;}
      const bounds = (row.bounds ?? []).map((value: number) => Math.round(value * 1e9));
      const wanted = (item.bounds ?? []).map(value => Math.round(value * 1e9));
      if (row.hash !== item.sha256 || row.size !== item.size || row.media !== item.media || row.starts !== item.starts ||
        row.ends !== item.ends || row.level !== item.level || bounds.join() !== wanted.join())
        mismatches.push(layer.id + " 的索引与固定种子不一致：" + item.route);
    }
  }
  let objectsVerified = 0;
  for (const hash of [...digests].sort()) {
    const bytes = await objects.read(hash);
    if (createHash("sha256").update(bytes).digest("hex") !== hash || bytes.length !== fixture.routes.find(item => item.sha256 === hash)!.size)
      mismatches.push("对象内容与摘要不一致：" + hash);
    else objectsVerified++;
  }
  return {layers: stored.length, routes: fixture.routes.length, uniqueObjects: digests.size, objectsVerified,
    status: mismatches.length ? "failed" : "passed", mismatches};
}

async function seedFixture(args: string[]) {
  const unknown = args.filter(arg => arg !== "--plan");
  if (unknown.length) throw Error("未知的固定种子参数：" + unknown.join(" "));
  const plan = args.includes("--plan");
  const target = process.env.ONEEARTH_SPATIAL_FIXTURE_REPORT;
  if (target !== undefined && !path.isAbsolute(target)) throw Error("ONEEARTH_SPATIAL_FIXTURE_REPORT 必须是绝对路径。");
  if (target !== undefined && existsSync(target)) throw Error("ONEEARTH_SPATIAL_FIXTURE_REPORT 指向的文件已存在，不覆盖：" + target);
  stage = "assets";
  const {buildSpatialFixture, spatialFixtureAssets} = await import("./spatial-fixture/input");
  const fixture = await buildSpatialFixture(fileURLToPath(new URL("../", import.meta.url)));
  const identity = new Map(fixture.layers.map(layer => [layer.id, [layer.entity_id, layer.version] as const]));
  const layers = fixture.layers.map(layer => {
    const routes = fixture.routes.filter(item => item.layer === layer.id);
    return {...layer, routes: routes.length, bytes: routes.reduce((sum, item) => sum + item.size, 0)};
  });
  const report: Record<string, unknown> = {
    schema: "oneearth.spatial-fixture-report/2", mode: plan ? "plan" : "seed", assets: spatialFixtureAssets,
    facts: fixture.facts, inputs: fixture.inputs, derivation: fixture.derivation, layers,
    // Every row names its layer, entity and version by itself, so the list can be checked without a join.
    // sourceSha256 is the original an asset was derived from, null where the tracked manifest records none.
    routes: fixture.routes.map(({layer, route, media, starts, ends, level, bounds, sha256, size, sourceSha256, inputs}) =>
      ({layer, entity: identity.get(layer)![0], version: identity.get(layer)![1], route, media, starts, ends, level, bounds,
        sha256, size, sourceSha256, inputs})),
    // Routes, the write calls that store them and the objects they deduplicate to are counted separately.
    summary: {layers: fixture.layers.length, routes: fixture.routes.length, objectsIndexed: fixture.routes.length,
      putCalls: fixture.routes.length, uniqueObjects: new Set(fixture.routes.map(item => item.sha256)).size,
      bytes: layers.reduce((sum, layer) => sum + layer.bytes, 0)},
    verification: {inputs: {files: fixture.inputs.length, status: "passed"}}, run: null,
  };
  let postgis: string | undefined;
  if (!plan) {
    stage = "resources";
    const resources = await fixtureResources();
    stage = "database";
    const index = await spatialStore();
    try {
      stage = "objects";
      const objects = layerObjects();
      const entries = new Map<string, {layer: Layer; chunks: Chunk[]}>();
      for (const item of fixture.routes) {
        const stored = await objects.put(fixture.payload.get(item.route)!);
        if (stored.hash !== item.sha256 || stored.size !== item.size)
          throw Error("对象存储返回的摘要与固定输入不一致：" + item.route);
        let entry = entries.get(item.layer);
        if (!entry) {
          entry = {layer: fixture.layers.find(layer => layer.id === item.layer)!, chunks: []};
          entries.set(item.layer, entry);
        }
        entry.chunks.push({route: item.route, layer_id: item.layer, media: item.media, starts: item.starts, ends: item.ends,
          level: item.level, bounds: item.bounds, ...stored});
      }
      stage = "publish";
      await index.publishLayerSet([...entries.values()]);
      postgis = await index.version();
      stage = "verify";
      report.verification = {...(report.verification as object), seed: await verifyFixture(index, objects, fixture)};
      report.run = {engine: index.engine, postgis, objects: objects.backend,
        database: {host: resources.database.hostname, port: resources.database.port, name: resources.database.pathname.slice(1)},
        objectStore: resources.object};
    } finally {await index.close();}
  }
  stage = "report";
  if (target) {
    await mkdir(path.dirname(target), {recursive: true});
    const temporary = target + "." + process.pid + ".tmp";
    await writeFile(temporary, JSON.stringify(report) + "\n", {mode: 0o600});
    await rename(temporary, target);
  }
  const summary = report.summary as {layers: number; objectsIndexed: number; uniqueObjects: number};
  const seed = (report.verification as {seed?: {status: string}}).seed;
  console.log(JSON.stringify(seed ? {layers: summary.layers, objectsIndexed: summary.objectsIndexed,
    uniqueObjects: summary.uniqueObjects, engine: "postgresql", postgis, objects: "s3", fixture: true,
    verified: seed.status === "passed", ...(seed.status === "passed" ? {} : {stage: "verify"}), report: target ?? null}
    : {fixture: true, plan: true, layers: summary.layers, routes: summary.objectsIndexed, inputs: fixture.inputs.length, report: target ?? null}));
  if (seed && seed.status !== "passed") process.exitCode = 1;
}

const args = process.argv.slice(2);
if (args.includes("--fixture")) {
  try {await seedFixture(args.filter(arg => arg !== "--fixture"));}
  catch (error) {
    console.error(JSON.stringify({fixture: true, stage, error: error instanceof Error ? error.message : String(error)}));
    process.exitCode = 1;
  }
} else await seedProduction();
