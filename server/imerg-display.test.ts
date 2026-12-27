import test,{type TestContext} from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
import express from "express";
import type {Pool} from "pg";
import {imergDisplayRouter} from "./imerg-display-router";
import {imergInventory,sha} from "./imerg-display";
import {verifiedScope,uniqueObjects,readbackDigest} from "./imerg-display-seal";
import {publishSealedDisplay} from "./imerg-display-publish";
import {spatialStore,type Bounds,type DisplayBinding} from "./spatial-store";
import {rainCell,rainTileCell} from "../src/domain/rainfall";

const layer={id:"imerg",entity_id:"nasa:imerg-monthly",version:"V07B",title:"NASA GPM IMERG 月降水",source:"https://gpm.nasa.gov/data/imerg"};
const catalog="/precip-data/catalog.json",manifest="/precip-data/2023/manifest.json";
const layers="/api/spatial/layers",chunks=layers+"/imerg/chunks?bbox=-180,-90,180,90&start=2023-01-01&end=2023-02-28&level=2";
const encode=(x:unknown)=>Buffer.from(JSON.stringify(x));
function fixture(){
  const expiresAt=new Date(Date.now()+600000).toISOString();
  const objects:{hash:string;size:number;route:string;media:string}[]=[];
  const bytes=new Map<string,Buffer>();
  function add(route:string,body:Buffer,media="application/json; charset=utf-8"){
    const hash=sha(body);
    objects.push({hash,size:body.length,route,media}); bytes.set(hash,body);
  }
  const all=Array.from({length:12},(_,i)=>i+1);
  add(catalog,encode({id:"imerg-monthly",defaultYear:2024,years:[2023,2024].map(year=>({year,months:all}))}));
  const months=all.map(month=>{
    if(month>2)return null;
    const mm=String(month).padStart(2,"0");
    const raw=Buffer.alloc(64800,month===1?0:255),compressed=gzipSync(raw);
    const native=createHash("sha256");
    for(let i=0;i<200;i++)native.update(raw);
    const source={run:"Final",version:"V07B",unit:"mm/hr",sha256:sha(raw),
      doi:"10.5067/GPM/IMERG/3B-MONTH/07",conversion:"monthly mean rate × 24 → mm/day",
      url:"https://osdf-director.osg-htc.org/ncar/gdex/d736000/gpm_3imergm_v07/2023/3B-MO.MS.MRG.3IMERG.2023"+mm+"01-S000000-E235959."+mm+".V07B.HDF5"};
    const path="2023/"+mm+"-final-"+source.sha256.slice(0,12);
    for(const [level,h] of [1,5,10].entries())for(let y=0;y<h;y++)for(let x=0;x<2*h;x++)
      add("/precip-data/"+path+"/"+level+"/"+x+"-"+y+".bin.gz",compressed,"application/octet-stream");
    return {month,complete:true,through:month===1?"2023-01-31":"2023-02-28",path,source,nativeSha256:native.digest("hex")};
  });
  add(manifest,encode({id:"imerg-2023-0123456789ab",year:2023,source:layer.source,product:"GPM IMERG",months,
    step:.1,columns:3600,rows:1800,tileSize:180,factors:[10,2,1],unit:"mm/day",scale:.01,missing:65535,
    bands:all.map(()=>Array(18).fill(null))}));
  const data={schema:"oneearth.imerg-display/1",sourceOrigin:"http://127.0.0.1:5474",authorizationRef:"msg_abcdef",
    expiresAt,layer,months:["2023-01","2023-02"],bounds:[-180,-90,180,90],levels:[0,1,2],objects};
  const inventory=encode(data),revision=sha(inventory),scope=imergInventory(inventory,revision);
  const keys=uniqueObjects(scope),bucket="unit",prefix="v21-159/imerg/"+revision+"/";
  const stamp=new Date(Date.now()-1000).toISOString(),proof=sha(Buffer.from("unit"));
  const metadata={schema:"oneearth.imerg-seal/1",sealed:true,inventoryRevision:revision,bucket,prefix,expiresAt,
    authorizationRef:data.authorizationRef,writers:0,retries:0,multipart:0,routeCount:506,uniqueCount:keys.length,
    actualPutCount:keys.length,byteCount:keys.reduce((n,[,size])=>n+size,0),readbackDigest:readbackDigest(keys),
    lockDigest:proof,aclDigest:proof,emptyDigest:proof,noMultipartDigest:proof,putLedgerDigest:proof,
    revocationDigest:proof,denialDigest:proof,revokedAt:stamp,deniedAt:stamp,verifiedAt:stamp};
  const seal=encode(metadata),sealRevision=sha(seal);
  const binding={inventory,revision,seal,sealRevision,expiresAt};
  let active:DisplayBinding|null|undefined=binding;
  const records=[...scope.chunks.values()];
  const index={
    displayBinding:async()=>active,layers:async()=>[layer],exportChunks:async()=>records,
    object:async(route:string)=>scope.chunks.get(route)!,
    chunks:async(_id:string,start:string,end:string,level:number,[w,s,e,n]:Bounds)=>{
      const parts=w>e?[[w,180],[-180,e]]:[[w,e]];
      return records.filter(r=>r.level===level&&r.starts!<=end&&r.ends!>=start&&
        Math.max(s,r.bounds![1])<=Math.min(n,r.bounds![3])&&
        parts.some(([left,right])=>Math.max(left,r.bounds![0])<=Math.min(right,r.bounds![2])))
        .map(({route,size,hash})=>({route,size,hash}));
    },
  };
  const list=keys.map(([key,size])=>({key,size}));
  const reader={bucket,prefix,read:async(hash:string)=>bytes.get(hash)!,recheckSeal:async()=>{},
    list:async(cursor?:string)=>({entries:cursor?list.slice(2):list.slice(0,2),nextCursor:cursor?null:"next"})};
  return {binding,index,reader,pins:{inventory:revision,seal:sealRevision},set:(v:typeof active)=>{active=v;},
    row:records[1],data,metadata,bytes,records};
}

async function open(t:TestContext,f:ReturnType<typeof fixture>,pins:Parameters<typeof imergDisplayRouter>[2]){
  const app=express();
  app.use(imergDisplayRouter(f.index,f.reader,pins));
  app.use((_req,res)=>res.sendStatus(418));
  const server=app.listen(0,"127.0.0.1");await once(server,"listening");
  t.after(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));});
  const addr=server.address();assert.ok(addr&&typeof addr!=="string");
  const origin="http://127.0.0.1:"+addr.port;
  return async(route:string,etag="*")=>{
    const result=await fetch(origin+route,{headers:{"if-none-match":etag},signal:AbortSignal.timeout(5000)});
    assert.equal(result.headers.get("cache-control"),"no-store");
    assert.notEqual(result.status,304);
    return result;
  };
}

test("IMERG inventory rejects aliases, gaps, same-route conflicts, wrong pins and unsealed claims",()=>{
  const f=fixture();
  assert.equal(f.data.objects.length,506);
  assert.equal(f.bytes.size,4);
  const rows=f.data.objects;
  for(const objects of [rows.slice(1),[...rows,rows[0]],[rows[0],rows[0],...rows.slice(2)],
    [rows[0],{...rows[1],route:rows[1].route+"?stale"},...rows.slice(2)]]){
    const bytes=encode({...f.data,objects});
    assert.throws(()=>imergInventory(bytes,sha(bytes)));
  }
  for(const change of [{sealed:false},{actualPutCount:5},{retries:1},{writers:1},{multipart:1},{readbackDigest:"0".repeat(64)}]){
    const seal=encode({...f.metadata,...change}),sealRevision=sha(seal);
    assert.throws(()=>verifiedScope({...f.binding,seal,sealRevision},{...f.pins,seal:sealRevision},f.reader));
  }
});

test("missing or mismatched pins, missing marker or withdrawn row reject old objects even with If-None-Match",async t=>{
  const f=fixture();
  for(const pins of [{},{inventory:f.pins.inventory},{seal:f.pins.seal},{...f.pins,seal:"a".repeat(64)},
    {...f.pins,inventory:"0".repeat(64)}]){
    const get=await open(t,f,pins);
    assert.equal((await get(f.row.route,'"'+f.row.hash+'"')).status,503);
    assert.deepEqual(await (await get(layers)).json(),[]);
  }
  const get=await open(t,f,f.pins);
  f.set(undefined);assert.equal((await get(catalog)).status,503);
  f.set(null);assert.equal((await get(f.row.route)).status,410);
});

test("original metadata bytes survive display restriction; outside paths, expiration and withdrawal deny cache replay",async t=>{
  const f=fixture(),get=await open(t,f,f.pins);
  const list=await (await get(layers)).json();
  assert.deepEqual(list[0].displayScope.months,["2023-01","2023-02"]);
  const body=await (await get(chunks)).json();
  assert.deepEqual(body.displayScope,list[0].displayScope);
  assert.equal(body.chunks.length,400);
  for(const route of [catalog,manifest,f.row.route]){
    const row=f.records.find(r=>r.route===route)!;
    const response=await get(route,'"'+row.hash+'"');
    assert.equal(response.status,200);
    assert.equal(response.headers.get("etag"),'"'+row.hash+'"');
    assert.equal(response.headers.get("x-oneearth-display-revision"),f.pins.inventory);
    assert.equal(response.headers.get("x-oneearth-display-expires-at"),f.binding.expiresAt);
    assert.equal(response.headers.get("content-encoding"),null);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),f.bytes.get(row.hash));
  }
  assert.equal((await (await get(catalog)).json()).defaultYear,2024);
  for(const route of ["/precip-data/2024/manifest.json",f.row.route.replace("01-final","03-final"),
    "/precip-data/unlisted",f.row.route+"?v=old",chunks.replace("02-28","03-01")])
    assert.equal((await get(route)).status,404);
  const clock=t.mock.method(Date,"now",()=>Date.parse(f.binding.expiresAt));
  assert.equal((await get(f.row.route)).status,410);clock.mock.restore();
  f.set(null);
  assert.deepEqual(await (await get(layers)).json(),[]);
  assert.equal((await get(chunks)).status,410);
  assert.equal((await get(f.row.route,'"'+f.row.hash+'"')).status,410);
});

test("partial writes, altered bytes and extra sealed keys prevent publication; read failure closes the whole scope",async t=>{
  const f=fixture();
  let published=0;
  const index={assertEmpty:async()=>{},publishLayerSet:async()=>{published++;}};
  for(const reader of [
    {...f.reader,read:async()=>Buffer.alloc(0)},
    {...f.reader,recheckSeal:async()=>{throw Error("revoked");}},
    {...f.reader,list:async()=>({entries:[{key:"extra",size:1}],nextCursor:null})},
    {...f.reader,list:async()=>({entries:[],nextCursor:null})},
  ])await assert.rejects(publishSealedDisplay(f.binding,f.pins,index,reader));
  assert.equal(published,0);
  await publishSealedDisplay(f.binding,f.pins,index,f.reader);
  assert.equal(published,1);
  const get=await open(t,f,f.pins);
  assert.equal((await get(f.row.route)).status,200);
  f.bytes.delete(f.row.hash);
  assert.equal((await get(f.row.route)).status,502);
  assert.deepEqual(await (await get(layers)).json(),[]);
  assert.equal((await get(catalog)).status,503);
});

test("closed tile boundaries, antimeridian and native sample offsets agree across the three levels",async t=>{
  const f=fixture(),get=await open(t,f,f.pins);
  const query=async(bbox:string,level:number)=>{
    const url=layers+"/imerg/chunks?bbox="+bbox+"&start=2023-01-01&end=2023-01-31&level="+level;
    const response=await get(url);
    assert.equal(response.status,200);
    return (await response.json()).chunks as {route:string}[];
  };
  for(const [level,count] of [2,50,200].entries()){
    assert.equal((await query("-180,-90,180,90",level)).length,count);
  }
  const touching=await query("-18,0,0,18",2);
  assert.equal(touching.length,9);
  assert.equal(touching.filter(row=>row.route.endsWith("/2/9-4.bin.gz")).length,1);
  const crossed=await query("179,-89,-179,89",2);
  assert.equal(crossed.length,20);
  assert.ok(crossed.every(row=>/\/2\/(0|19)-\d\.bin\.gz$/u.test(row.route)));
  for(const [lon,lat,x,y,col,row] of [[-113.75,42.85,3,2,662,471],[109,36,16,3,2890,540]]){
    const tile=rainTileCell([lon,lat],2),native=rainCell([lon,lat]);
    assert.deepEqual([tile.x,tile.y,native.column,native.row,tile.offset],[x,y,col,row,(row%180)*180+col%180]);
  }
  f.records.pop();
  assert.equal((await get(chunks)).status,503);
  assert.equal((await get(f.row.route)).status,503);
});

test("candidate-only transaction locks empty tables and rolls back scope binding on a later chunk failure",async()=>{
  const f=fixture();
  const commands:string[]=[];
  const query=async(sql:string)=>{
    commands.push(sql.trim().split(/\s+/).slice(0,3).join(" "));
    if(sql.includes("INSERT INTO layer_chunks")&&commands.filter(c=>c==="INSERT INTO layer_chunks").length===2)
      throw Error("partial");
    return {rows:[{occupied:false}]};
  };
  const index=await spatialStore({connect:async()=>({query,release(){}})} as unknown as Pool,true);
  await assert.rejects(index.publishLayerSet([{layer,chunks:f.records}],f.binding),/partial/);
  assert.ok(commands.includes("LOCK TABLE layers,"));
  assert.ok(commands.includes("INSERT INTO imerg_display_scope"));
  assert.equal(commands.at(-1),"ROLLBACK");
  assert.equal(commands.includes("COMMIT"),false);
});
