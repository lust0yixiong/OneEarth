import assert from "node:assert/strict";
import test from "node:test";
import {once} from "node:events";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
import express from "express";
import {runtimeImergDisplay} from "./runtime-imerg-display";
import {runtimeRequest} from "./runtime-request";

test("IMERG display scope fences original bytes, dates, revision drift, direct aliases and conditional caching",async t=>{
 const layers="/api/spatial/layers",query="?start=2023-01-01&end=2023-01-31&level=2&bbox=-179,73,-163,89";
 const tiles=layers+"/imerg/chunks",tile="/precip-data/2023/01-final-123456abcdef/2/0-0.bin.gz";
 const bytes=gzipSync(Buffer.alloc(64800,7)),hash=createHash("sha256").update(bytes).digest("hex");
 const scope={revision:"a".repeat(64),months:["2023-01","2023-02"],bounds:[-180,-90,180,90],levels:[0,1,2],
  expiresAt:new Date(Date.now()+60000).toISOString(),unit:"mm/day",attribution:"NASA GPM IMERG Final V07B",doi:"10.5067/GPM/IMERG/3B-MONTH/07"};
 const layer={id:"imerg",entity_id:"nasa:imerg-monthly",version:"V07B",title:"NASA GPM IMERG 月降水",source:"https://gpm.nasa.gov/data/imerg"};
 const other={id:"other",entity_id:"unit",version:"unit",title:"unit",source:"unit"};
 let mode="valid",calls=0;
 const geo=express(),runtime=express();
 geo.use((req,res,next)=>{
  calls++;assert.equal(req.get("if-none-match"),undefined);assert.equal(req.get("authorization"),undefined);
  assert.equal(req.get("cookie"),undefined);assert.equal(req.get("accept-encoding"),"identity");
  res.set({"X-OneEarth-Service":"spatial","Cache-Control":"no-store","X-OneEarth-Display-Revision":scope.revision,
   "X-OneEarth-Display-Expires-At":scope.expiresAt});next();
 });
 geo.get(layers,(_req,res)=>res.json([other,mode==="legacy"?layer:{...layer,displayScope:scope}]));
 geo.get(tiles,(_req,res)=>{
  const routes=mode==="seam"?["0-0","19-0"]:mode==="nine"||mode==="missing"?
   [0,1,2].flatMap(x=>[0,1,2].map(y=>x+"-"+y)):mode==="duplicate"?["0-0","0-0"]:["0-0"];
  if(mode==="missing")routes.splice(4,1);
  res.json({chunks:routes.map(xy=>({route:mode==="outside"?tile.replace("2023","2024"):tile.replace("0-0",xy),
    hash:mode==="foreign"?"d".repeat(64):hash,size:mode==="size"?bytes.length+1:bytes.length})),displayScope:scope});
 });
 geo.get(tile,(_req,res)=>{
  if(mode==="drift")scope.revision="b".repeat(64);
  if(mode==="304"){res.status(304).end();return;}
  if(mode==="coding")res.set("Content-Encoding","gzip");
  res.set({"Content-Type":"application/octet-stream","Content-Length":String(bytes.length),
   ETag:'"'+(mode==="hash"?"c".repeat(64):hash)+'"'}).end(bytes);
 });
 async function listen(app:express.Express){
  const server=app.listen(0,"127.0.0.1");await once(server,"listening");
  t.after(async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));});
  const address=server.address();assert.ok(address&&typeof address!=="string");return "http://127.0.0.1:"+address.port;
 }
 runtime.use(runtimeRequest);runtimeImergDisplay(runtime,await listen(geo));
 const base=await listen(runtime);
 const get=async(path:string,code:number)=>{
  const result=await fetch(base+path,{headers:{"If-None-Match":'"'+hash+'"',Cookie:"unit","Accept-Encoding":"gzip"}});
  assert.equal(result.status,code);assert.equal(result.headers.get("cache-control"),"no-store");
  assert.ok(result.headers.has("x-oneearth-request-id"));return result;
 };
 assert.deepEqual((await(await get(layers,200)).json())[1].displayScope,scope);
 assert.deepEqual((await(await get(tiles+query,200)).json()).displayScope,scope);
 const approved=await get(tile,200);assert.equal(approved.headers.get("etag"),'"'+hash+'"');
 assert.equal(approved.headers.get("content-encoding"),null);
 assert.deepEqual(Buffer.from(await approved.arrayBuffer()),bytes);
 const count=calls;
 for(const path of [tile+"?x",tile.replace("2023","2024"),tile.replace("01-final","03-final"),tile.replace("0-0","20-0"),
    tile.replace("0-0","00-0"),tile.replace("final","late"),tiles+query.replaceAll("2023","2024")])
  await (await get(path,404)).text();
 assert.equal(calls,count);
 mode="legacy";assert.deepEqual(await(await get(layers,200)).json(),[other]);await (await get(tile,503)).text();
 mode="nine";
 const closed=tiles+query.replace("-179,73,-163,89","-162,54,-144,72");
 assert.equal((await(await get(closed,200)).json()).chunks.length,9);
 mode="missing";await (await get(closed,503)).text();
 mode="seam";assert.equal((await(await get(tiles+query.replace("-179,73,-163,89","179,73,-179,89"),200)).json()).chunks.length,2);
 mode="duplicate";await (await get(tiles+query,502)).text();
 mode="valid";await (await get(tile.replace("123456abcdef","abcdef123456"),404)).text();
 mode="outside";await (await get(tiles+query,502)).text();
 for(mode of ["304","hash","coding","size","foreign"])await (await get(tile,502)).text();
 mode="drift";await (await get(tile,410)).text();
 mode="valid";scope.expiresAt=new Date(0).toISOString();
 assert.deepEqual(await(await get(layers,200)).json(),[other]);await (await get(tile,503)).text();
});
