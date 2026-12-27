import {request} from "node:http";
import {rainFactors,rainGrid,rainTileSize} from "../src/domain/rainfall";
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {Router,Response} from "express";
import {comparisonHash,comparisonTime,onlyFields} from "../src/domain/comparison-wire";
import {loopback} from "./runtime-comparison-entry";
import {runtimeRequestHeaders} from "./runtime-request";
import {spatialProxy} from "./spatial-proxy";

const layers="/api/spatial/layers",chunks=layers+"/imerg/chunks";
const layer={id:"imerg",entity_id:"nasa:imerg-monthly",version:"V07B",title:"NASA GPM IMERG 月降水",source:"https://gpm.nasa.gov/data/imerg"};
const display={months:["2023-01","2023-02"],bounds:[-180,-90,180,90],levels:[0,1,2],unit:"mm/day",
 attribution:"NASA GPM IMERG Final V07B",doi:"10.5067/GPM/IMERG/3B-MONTH/07"};
const revisionHeader="X-OneEarth-Display-Revision",expiryHeader="X-OneEarth-Display-Expires-At";
const tileLimit=96*1024,metadataLimit=512*1024;
class Refused extends Error{constructor(readonly status:number){super("图层显示范围无法核实。");}}
function reject(status:number):never{throw new Refused(status);}
function tile(path:string){
 if(path.length>64)return;
 const match=/^\/precip-data\/2023\/(01|02)-final-([a-f0-9]{12})\/([012])\/(0|[1-9]\d?)-(0|[1-9])\.bin\.gz$/u.exec(path);
 if(!match)return;
 const level=Number(match[3]);
 if(Number(match[4])>=[2,10,20][level]||Number(match[5])>=[1,5,10][level])return;
 return {month:"2023-"+match[1],prefix:match[2],level,x:Number(match[4]),y:Number(match[5])};
}
function selection(url:string){
 const query=new URL(url,"http://127.0.0.1").searchParams;
 if(query.size!==4||!["start","end","level","bbox"].every(key=>query.has(key)))reject(400);
 const start=query.get("start")!,end=query.get("end")!,level=query.get("level")!;
 for(const date of [start,end]){
  if(!/^\d{4}-\d\d-\d\d$/u.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)reject(400);
  if(!display.months.includes(date.slice(0,7)))reject(404);
 }
 if(start>end||!/^[012]$/u.test(level))reject(400);
 const parts=query.get("bbox")!.split(",");
 const [w,s,e,n]=parts.map(x=>/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(x)?Number(x):NaN);
 if(parts.length!==4||![w,s,e,n].every(Number.isFinite)||w===e||Math.abs(w)>180||Math.abs(e)>180||s< -90||n>90||s>=n)reject(400);
 return {first:start.slice(0,7),last:end.slice(0,7),level:Number(level),w,s,e,n};
}
type Packet={headers:Headers;value:Buffer};
function stamp(response:Packet){
 const h=response.headers,revision=h.get(revisionHeader),expiresAt=h.get(expiryHeader);
 if(!comparisonHash(revision)||!expiresAt||h.get("cache-control")!=="no-store")reject(503);
 if(!comparisonTime(expiresAt))reject(410);
 return {revision,expiresAt};
}
type Stamp=ReturnType<typeof stamp>;
function parsed(input:Buffer):unknown{
 try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(input));}
 catch{return reject(502);}
}
// Raw HTTP preserves the registered gzip representation. Never forward caller
// cookies, validators, range headers or content negotiation to this endpoint.
function packet(url:URL,signal:AbortSignal,headers:Record<string,string>,json:boolean){
 return new Promise<Packet>((resolve,fail)=>{
  const upstream=request(url,{signal,headers:{...headers,"Accept-Encoding":"identity"}},response=>{
   const rejectResponse=(status:number)=>{response.destroy();fail(new Refused(status));};
   response.on("error",()=>fail(new Refused(502)));
   const h=response.headersDistinct;
   const header=(name:string)=>h[name]?.length===1?h[name]![0]:undefined;
   if(header("x-oneearth-service")!=="spatial")return rejectResponse(502);
   if(response.statusCode!==200)return rejectResponse([400,403,404,410,503].includes(response.statusCode!)?response.statusCode!:502);
   if(h["content-encoding"]&&header("content-encoding")!=="identity")return rejectResponse(502);
   const type=header("content-type")?.toLowerCase()??"";
   if(json?!/^application\/json(?:;\s*charset=utf-8)?$/u.test(type):type!=="application/octet-stream")return rejectResponse(502);
   const size=Number(header("content-length"));
   if(!Number.isSafeInteger(size)||size<=0||size>(json?metadataLimit:tileLimit))return rejectResponse(502);
   const chunks:Buffer[]=[];
   let count=0;
   response.on("data",(part:Buffer)=>{count+=part.length;if(count>size)return rejectResponse(502);chunks.push(part);});
   response.once("end",()=>{
    if(count!==size||!response.complete)return rejectResponse(502);
    const checked=new Headers();
    for(const name of ["etag","cache-control",revisionHeader.toLowerCase(),expiryHeader.toLowerCase()]){
     const value=header(name);if(value)checked.set(name,value);
    }
    resolve({headers:checked,value:Buffer.concat(chunks)});
   });
  });
  upstream.once("error",fail);upstream.end();
 });
}
function tileKey(month:string,x:number,y:number){return [month,x,y].join("/");}
type Target=NonNullable<ReturnType<typeof tile>>;
function windowFor({level,x,y,month}:Target){
 const span=rainTileSize*rainGrid.step*rainFactors[level];
 const west=-180+x*span,north=90-y*span;
 const bbox=[west+1,north-span+1,west+span-1,north-1].join(",");
 return chunks+"?"+new URLSearchParams({bbox,start:month+"-01",end:month+(month==="2023-01"?"-31":"-28"),level:String(level)});
}
function verifiedChunks(response:Packet,url:string,binding:Stamp){
 const dates=selection(url),body=parsed(response.value);
 if(!isDeepStrictEqual(stamp(response),binding))reject(410);
 if(!onlyFields(body,["chunks","displayScope"])||!isDeepStrictEqual(body.displayScope,{...display,...binding})||
    !Array.isArray(body.chunks)||body.chunks.length>504)reject(503);
 const byKey=new Map<string,{route:string;hash:string;size:number}>(),prefixes=new Map<string,string>();
 for(const item of body.chunks){
  if(!onlyFields(item,["route","size","hash"])||!comparisonHash(item.hash)||typeof item.route!=="string"||
     typeof item.size!=="number"||!Number.isSafeInteger(item.size)||item.size<=0||item.size>tileLimit)reject(502);
  const ref=tile(item.route);
  if(!ref||ref.level!==dates.level||ref.month<dates.first||ref.month>dates.last||
     prefixes.has(ref.month)&&prefixes.get(ref.month)!==ref.prefix)reject(502);
  const key=tileKey(ref.month,ref.x,ref.y);
  if(byKey.has(key))reject(502);
  byKey.set(key,{route:item.route,hash:item.hash,size:item.size});prefixes.set(ref.month,ref.prefix);
 }
 // Reconcile the published tile addresses, including both closed seams.
 const {level,w,s,e,n}=dates,span=rainTileSize*rainGrid.step*rainFactors[level];
 let matched=0;
 for(const month of display.months.filter(m=>m>=dates.first&&m<=dates.last)){
  for(let x=0;x<360/span;x++){
   const west=x*span-180,east=west+span;
   if(!(w<e?w<=east&&e>=west:w<=east||e>=west))continue;
   for(let y=0;y<180/span;y++){
    const north=90-y*span;
    if(n>=(north-span)&&s<=north){
     if(!byKey.has(tileKey(month,x,y)))reject(503);
     matched++;
    }
   }
  }
 }
 if(!matched||matched!==byKey.size)reject(502);
 return byKey;
}
function returned(res:Response,data:Buffer,json:boolean,binding?:Stamp,etag?:string){
 if(binding){
  if(!comparisonTime(binding.expiresAt))reject(410);
  res.set({[revisionHeader]:binding.revision,[expiryHeader]:binding.expiresAt});
 }
 if(etag)res.set("ETag",etag);
 res.set({"Content-Length":String(data.length),"Content-Type":json?"application/json; charset=utf-8":"application/octet-stream",
  "X-OneEarth-Service":"spatial","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
 // Deliberately avoid Express send()'s conditional 304 conversion.
 res.status(200).end(data);
}

export function runtimeImergDisplay(router:Router,origin:string){
 const other=spatialProxy(origin);
 router.get([layers,layers+"/:layer/chunks",/^\/precip-data(?:\/|$)/i],async(req,res,next)=>{
  const path=req.originalUrl.split("?",1)[0];
  if(typeof req.params.layer==="string"&&req.params.layer.toLowerCase()!=="imerg"){
   if(!/^\/api\/spatial\/layers\/[A-Za-z0-9._-]+\/chunks$/u.test(path))return void res.sendStatus(404);
   other(req,res,next);return;
  }
  res.set("Cache-Control","no-store");
  const abort=new AbortController(),stop=()=>abort.abort();
  res.once("close",stop);
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(15000)]);
  const trace=runtimeRequestHeaders();
  function get(url:string,json=true){
   if(!loopback(origin))reject(503);
   return packet(new URL(url,origin),signal,trace,json);
  }
  async function registry(){
   const response=await get(layers),entries=parsed(response.value);
   if(!Array.isArray(entries))reject(502);
   const matches=(v:unknown)=>!!v&&typeof v==="object"&&("id" in v&&v.id==="imerg"||"entity_id" in v&&v.entity_id===layer.entity_id);
   const found=entries.filter(matches);
   if(found.length===1){
    try{
     const binding=stamp(response);
     if(isDeepStrictEqual(found[0],{...layer,displayScope:{...display,...binding}}))return {entries,binding};
    }catch(error){if(!(error instanceof Refused))throw error;}
   }
   return {entries:entries.filter(v=>!matches(v)),binding:undefined};
  }
  try{
   const meta=path==="/precip-data/catalog.json"||path==="/precip-data/2023/manifest.json";
   if(path!==layers&&path!==chunks&&!meta&&!tile(path)||path!==chunks&&req.originalUrl!==path)reject(404);
   const dates=path===chunks?selection(req.originalUrl):undefined;
   const {entries,binding}=await registry();
   if(path===layers)return returned(res,Buffer.from(JSON.stringify(entries)),true,binding);
   if(!binding)reject(503);
   const json=!!dates||meta;
   const target=tile(path);
   let registration:{route:string;size:number;hash:string}|undefined;
   if(target){
    const exact=windowFor(target);
    registration=verifiedChunks(await get(exact),exact,binding).get(tileKey(target.month,target.x,target.y));
    if(!registration||registration.route!==path)reject(404);
   }
   const response=await get(req.originalUrl,json);
   if(!isDeepStrictEqual(stamp(response),binding))reject(410);
   const {value}=response;
   let etag:string|undefined;
   if(dates)verifiedChunks(response,req.originalUrl,binding);
   else{
    const hash=createHash("sha256").update(value).digest("hex");
    etag='"'+hash+'"';
    if(response.headers.get("etag")!==etag||!meta&&(value[0]!==31||value[1]!==139||
       registration?.hash!==hash||registration.size!==value.length))reject(502);
    if(meta)parsed(value);
   }
   const after=await registry();
   if(!isDeepStrictEqual(binding,after.binding))reject(410);
   signal.throwIfAborted();
   returned(res,value,json,binding,etag);
  }catch(error){
   if(!res.destroyed&&!res.headersSent)res.status(error instanceof Refused?error.status:503).json({error:"图层显示范围或分块暂时不能核实。"});
  }finally{res.off("close",stop);}
 });
}
