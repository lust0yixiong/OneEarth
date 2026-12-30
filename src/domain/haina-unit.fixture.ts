import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {TestContext} from "node:test";
import {register} from "tsx/esm/api";
import {catalogGroups,resources} from "./catalog";
import {assetById,assets,catalogRevision} from "./datasets";
import {readFileSync} from "node:fs";
import {validHainaCatalog,type HainaRecord} from "./haina-record";

// Never install either the frozen snapshot or the synthetic catalogue in
// the host graph, where an empty replacement would still notify subscribers.
async function isolatedCatalogue(t:TestContext){
  const scope=register({namespace:"haina-unit-"+randomUUID()});
  const revision=catalogRevision();
  const original=[assets,resources,catalogGroups] as const;
  const members=original.map(rows=>[...rows]);
  const ids=new Map(assetById);
  const load=<T>(path:string):Promise<T>=>scope.import(path,import.meta.url);
  t.after(async()=>{
    await scope.unregister();
    assert.equal(assetById.size,ids.size);
    for(const [id,item] of ids)assert.equal(assetById.get(id),item);
    for(const [i,rows] of [assets,resources,catalogGroups].entries()){
      assert.equal(rows,original[i]);
      assert.equal(rows.length,members[i].length);
      assert(rows.every((item,j)=>item===members[i][j]));
    }
    assert.equal(catalogRevision(),revision,"unit case changed the shared catalogue");
  });
  const domain=await load<typeof import("./datasets")>("./datasets.ts");
  const catalog=await load<typeof import("./catalog")>("./catalog.ts");
  assert.notStrictEqual(domain.assets,assets);
  assert.notStrictEqual(domain.assetById,assetById);
  assert.notStrictEqual(catalog.catalogGroups,catalogGroups);
  assert.notStrictEqual(catalog.resources,resources);
  assert.equal(domain.assets.some(a=>a.origins.includes("haina")),false);
  assert.equal(catalog.catalogGroups.some(g=>g.id==="haina"),false);

  return {domain,load};
}

export async function historicalHaina(t:TestContext){
  const {domain,load}=await isolatedCatalogue(t);
  const snapshot:unknown=JSON.parse(readFileSync(new URL("../data/evidence/haina.json",import.meta.url),"utf8"));
  assert.ok(validHainaCatalog(snapshot),"missing or malformed archived Haina snapshot");
  assert.equal(snapshot.areaId,"2");
  assert(snapshot.total>0);
  domain.registerHaina(snapshot.records,snapshot.synced,snapshot.endpoint);
  const rows=domain.assets.filter(a=>a.origins.includes("haina"));
  assert.deepEqual(rows.map(a=>a.id),snapshot.records.map(r=>"haina:"+r.id));
  for(const item of rows)assert.equal(domain.assetById.get(item.id),item);
  return {assets:domain.assets,assetById:domain.assetById,load,snapshot};
}

export async function isolatedHaina(t:TestContext,count:1|8=1){
  const {domain,load}=await isolatedCatalogue(t);
  const records:HainaRecord[]=Array.from({length:count},(_,index)=>({
    id:980877001+index,name:"Synthetic ERA5 unit "+(index+1),
    description:"Synthetic catalogue metadata for a unit assertion",
    provider:"fixture",source:"fixture",version:"unit-v1",license:"fixture",
    access:"Public",labels:[],card:{tags:[]},
  }));
  domain.registerHaina(records,"2026-01-01T00:00:00Z","https://fixture.invalid/metadata");
  const local=domain.assets.filter(a=>a.origins.includes("haina"));
  assert.equal(local.length,count);
  for(const [index,record] of records.entries()){
    const item=domain.assetById.get("haina:"+record.id);
    assert.ok(item);
    assert.equal(item,local[index]);
    assert.equal(domain.activeHainaRecordVersion(item),record.version);
    assert.equal(item.holding?.channelId,"haina");
  }
  return {assets:domain.assets,discoverableAsset:domain.discoverableAsset,local,load};
}
