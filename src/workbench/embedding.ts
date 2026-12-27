import {sha256} from "@noble/hashes/sha2.js";
import {bytesToHex} from "@noble/hashes/utils.js";
import {accountSignal} from "../domain/account-runtime";
import {sameOriginRequest} from "../domain/same-origin-request";
import {verifyLayer,type SpatialLayer} from "./layers";

export type EmbeddingOption = {
  key:string; label:string; kind:"forest"|"city"; date?:string;
  bounds:[number,number,number,number]; center:[number,number];route:string;
  width:number;height:number;zoom:number;revision:string;
};
export type EmbeddingFrame=EmbeddingOption & {image:ImageBitmap};
const ids=["1846639","1846764"];
export function isEmbedding(layer:SpatialLayer){
  return ids.includes(layer.id) && layer.entity_id==="haina:"+layer.id && !layer.displayScope;
}
function ensure(value:unknown):asserts value {
  if(!value)throw Error("图层的来源、版本或图像范围无法核实，请重新读取。");
}
function row(v:unknown):v is Record<string,unknown>{return !!v&&typeof v==="object"&&!Array.isArray(v);}
function bounds(v:unknown):v is EmbeddingOption["bounds"]{
  return Array.isArray(v)&&v.length===4&&v.every(Number.isFinite)&&v[0]>=-180&&v[2]<=180&&v[0]<v[2]&&v[1]>=-90&&v[3]<=90&&v[1]<v[3];
}
function size(v:unknown):v is number {return typeof v==="number"&&Number.isInteger(v)&&v>0&&v<=4096;}
export function parseEmbedding(layer:SpatialLayer,raw:unknown,revision:string):EmbeddingOption[]{
  ensure(isEmbedding(layer)&&row(raw)&&raw.datasetId===layer.entity_id&&String(raw.version)===layer.version&&
    row(raw.embedding)&&raw.embedding.method==="PCA"&&/^[a-f0-9]{64}$/.test(revision));
  const prefix="/visualizations/haina/"+layer.id+"/";
  const options:EmbeddingOption[]=[];
  if(layer.id==="1846639"){
    ensure(Array.isArray(raw.cities)&&raw.cities.length<=20);
    for(const city of raw.cities) {
      ensure(row(city)&&bounds(city.bounds)&&Array.isArray(city.center)&&city.center.length===2&&
        city.center.every(Number.isFinite)&&typeof city.name==="string"&&!!city.name.trim()&&city.name.length<=60&&
        typeof city.id==="string"&&/^[a-z]+-chn$/.test(city.id)&&city.image===prefix+city.id.split("-")[0]+".webp"&&
        size(city.width)&&size(city.height)&&typeof city.zoom==="number"&&city.zoom>=1&&city.zoom<=400);
      const [w,s,e,n]=city.bounds,[lon,lat]=city.center;
      ensure(w<=lon&&lon<=e&&s<=lat&&lat<=n&&row(city.projection)&&city.projection.type==="Azimuthal Equidistant"&&
        city.projection.lon0===lon&&city.projection.lat0===lat);
      options.push({kind:"city",key:city.id,label:city.name,bounds:city.bounds,center:[lon,lat],route:city.image,
        width:city.width,height:city.height,zoom:city.zoom,revision});
    }
  }else{
    const grid=raw.grid;
    ensure(row(grid)&&bounds(grid.bounds)&&size(grid.width)&&size(grid.height)&&Array.isArray(raw.frames)&&raw.frames.length<=366);
    const [w,s,e,n]=grid.bounds;
    for(const frame of raw.frames){
      ensure(row(frame)&&typeof frame.date==="string"&&/^\d{4}-\d\d-\d\d$/.test(frame.date)&&
        Number.isFinite(Date.parse(frame.date))&&new Date(frame.date).toISOString().slice(0,10)===frame.date&&
        frame.image===prefix+frame.date.replaceAll("-","")+".webp");
      options.push({kind:"forest",key:frame.date,label:frame.date.slice(0,7),date:frame.date,
        bounds:grid.bounds,center:[(w+e)/2,(s+n)/2],route:frame.image,width:grid.width,height:grid.height,zoom:8,revision});
    }
  }
  ensure(options.length&&new Set(options.map(o=>o.key)).size===options.length);
  return options;
}

async function asset(path:string,type:"application/json"|"image/webp",signal:AbortSignal) {
  const res=await sameOriginRequest(path,{signal,cache:"no-store",credentials:"same-origin"});
  const limit=type==="image/webp"?12*1024*1024:512*1024;
  ensure(res.status===200&&res.headers.get("x-oneearth-service")==="spatial"&&
    res.headers.get("content-type")?.split(";")[0]===type&&Number(res.headers.get("content-length"))<=limit);
  const bytes=await res.arrayBuffer();
  signal.throwIfAborted();
  ensure(bytes.byteLength>0&&bytes.byteLength<=limit);
  const revision=bytesToHex(sha256(new Uint8Array(bytes)));
  ensure(res.headers.get("ETag")==='"'+revision+'"');
  return {bytes,revision};
}
export async function readEmbeddingOptions(layer:SpatialLayer,signal:AbortSignal) {
  ensure(isEmbedding(layer));
  const live=AbortSignal.any([signal,accountSignal,AbortSignal.timeout(12000)]);
  await verifyLayer(layer,live);
  const {bytes,revision}=await asset("/visualizations/haina/"+layer.id+"/manifest.json","application/json",live);
  return parseEmbedding(layer,JSON.parse(new TextDecoder().decode(bytes)),revision);
}
export async function readEmbedding(layer:SpatialLayer,choice:EmbeddingOption,signal:AbortSignal):Promise<EmbeddingFrame> {
  const live=AbortSignal.any([signal,accountSignal,AbortSignal.timeout(18000)]);
  const current=async()=>{
    const fresh=(await readEmbeddingOptions(layer,live)).find(o=>o.key===choice.key);
    ensure(fresh && fresh.route===choice.route && fresh.revision===choice.revision);
    return fresh;
  };
  const item=await current();
  // The manifest names a city snapshot with no date; never invent a time range for it.
  // The spatial object handler verifies every image against the registered layer_chunks digest.
  const {bytes}=await asset(item.route,"image/webp",live);
  const image=await createImageBitmap(new Blob([bytes],{type:"image/webp"}));
  try{
    ensure(image.width===item.width&&image.height===item.height);
    await current();
    live.throwIfAborted();
    return {...item,image};
  }catch(e){image.close();throw e;}
}
