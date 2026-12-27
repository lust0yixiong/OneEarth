import {grant,accessFixture} from "./fixtures/service-grants";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import express from "express";
import {hainaRecord} from "../src/domain/haina-record";
import {accessGuard} from "./access";
import {discoveryA2aRouter} from "./discovery-a2a-server";
import type {DiscoveryA2aStore} from "./discovery-a2a-store";
import {hainaCatalogQueryKind,paperQueryKind} from "./discovery-materials-contract";
import {hainaService} from "./haina-search";
import {paperProjectionQueryKind} from "./paper-projection-contract";
import {paperCatalogAccess} from "./paper-catalog-access";
import {paperCache} from "./earthnano";

test("D1 Haina catalogues preserve usable pages without conferring highlight rights, even on a complete empty page",async t=>{
  const dir=mkdtempSync(join(tmpdir(),"oe-d1-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const file=join(dir,"catalog.json");
  const config={endpoint:"https://example.invalid/catalog",areaId:"unit",ak:"",sk:""};
  const {endpoint,areaId}=config;
  const forged={queryHighlight:{complete:true,cells:["untrusted"]}};
  const first=hainaRecord({id:1001,name:"queryHighlight catalogue term",version:"v1"});
  Object.assign(first,forged);Object.assign(first.card,forged);
  const records=[first,hainaRecord({id:1002,name:"Second entry",version:"v1"})];
  const save=(synced:string,rows:typeof records)=>{
    const data=JSON.stringify({endpoint,areaId,synced,records:rows,total:rows.length,...forged});
    writeFileSync(file,data);
    return data;
  };
  const published=save("2026-01-01T00:00:00.000Z",records);
  let calls=0;
  const read=()=>hainaService(file,{config,fetcher:async()=>{calls++;throw Error("offline");}});
  const haina=read();
  const page=await haina.page(0,1);
  assert.equal(page.complete,true);
  assert.equal(page.nextCursor,1001);
  assert.equal(page.records[0].name,first.name);
  assert.doesNotMatch(JSON.stringify(page),/"queryHighlight":|untrusted/);
  assert.equal((await haina.page(1001,1)).records[0].id,1002);
  assert.equal(readFileSync(file,"utf8"),published);
  assert.equal(calls,0);
  await assert.rejects(haina.refresh());
  const stale=await haina.page(0,1);
  assert.ok(stale.warning);
  assert.deepEqual(stale.records,page.records);
  assert.doesNotMatch(JSON.stringify(stale),/"queryHighlight":/);
  save("2026-01-02T00:00:00.000Z",[{...first,version:"v2"}]);
  const next=await read().page(0,1);
  assert.equal(next.records[0].id,first.id);
  assert.equal(next.records[0].version,"v2");
  assert.notEqual(next.synced,page.synced);
  assert.doesNotMatch(JSON.stringify(next),/"queryHighlight":/);
  save("2026-01-03T00:00:00.000Z",[]);
  const empty=await read().page(0,1);
  assert.equal(empty.complete,true);
  assert.equal(empty.total,0);
  assert.doesNotMatch(JSON.stringify(empty),/"queryHighlight":/);
});

test("D1 existing A2A catalogue inputs cannot inject caller-supplied highlight evidence",async t=>{
  const cache=paperCache(":memory:");t.after(()=>cache.close());
  const catalog=paperCatalogAccess(cache);
  let reads=0;
  const unexpected=async()=>{reads++;throw Error("unexpected read");};
  const app=express();
  app.use(accessGuard());
  app.use(discoveryA2aRouter({} as DiscoveryA2aStore,unexpected,{catalog,haina:{page:unexpected},
    paperProjection:{projectionHead:unexpected,projectionPage:unexpected}}));
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>{server.closeAllConnections();server.close();});
  await once(server,"listening");
  const address=server.address();assert.ok(address && typeof address!=="string");
  const sync=grant("sync",address.port,"spatial","discovery");
  accessFixture("discovery",sync);
  const send=async(kind:string,input:object)=>{
    const response=await fetch("http://127.0.0.1:"+address.port+"/message:send",{method:"POST",
      headers:{"A2A-Version":"1.0","Content-Type":"application/a2a+json",...(kind===paperProjectionQueryKind?{authorization:"Bearer "+sync.token}:{})},
      body:JSON.stringify({message:{role:"ROLE_USER",messageId:randomUUID(),parts:[{data:{kind,input}}]}})});
    assert.equal(response.headers.get("cache-control"),"no-store");
    const body=await response.text();
    assert.doesNotMatch(body,/"queryHighlight":|untrusted/);
    return response.status;
  };
  const list={operation:"list",view:"map",cursor:"",limit:1};
  const requests:[string,object][]=[
    [paperProjectionQueryKind,{operation:"head"}],
    [paperProjectionQueryKind,{operation:"page",generation:randomUUID(),cursor:"",limit:1}],
    [paperQueryKind,list],[hainaCatalogQueryKind,{cursor:0,limit:1}],
  ];
  for (const [kind,input] of requests) {
    for (const queryHighlight of [true,[],{complete:true,cells:["untrusted"]}])
      assert.equal(await send(kind,{...input,queryHighlight}),400);
  }
  assert.equal(await send(paperQueryKind,list),200);
  assert.equal(reads,0);
});
