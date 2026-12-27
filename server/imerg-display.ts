import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {gunzipSync} from "node:zlib";
import {rainFactors,rainGrid,rainTileSize} from "../src/domain/rainfall";
import {validRainObservationSource} from "../src/domain/layer-observations";
import type {Bounds,Chunk,Layer} from "./spatial-store";

const layer:Layer={id:"imerg",entity_id:"nasa:imerg-monthly",version:"V07B",title:"NASA GPM IMERG 月降水",source:"https://gpm.nasa.gov/data/imerg"};
const months=["2023-01","2023-02"];
const bounds:Bounds=[-180,-90,180,90],levels=[0,1,2];
const doi="10.5067/GPM/IMERG/3B-MONTH/07", unit="mm/day";
const catalog="/precip-data/catalog.json",manifest="/precip-data/2023/manifest.json";
const tileLength=2*rainTileSize**2;
export const sha=(bytes:Uint8Array)=>createHash("sha256").update(bytes).digest("hex");
export const validHash=(v:unknown):v is string=>typeof v==="string" && /^[0-9a-f]{64}$/u.test(v);
function check(ok:unknown):asserts ok {
  if (!ok) throw Error("IMERG 发布范围或内容未通过核验。");
}
function json(bytes:Buffer) {
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
}
function exact(v:unknown,keys:string[]) {
  return !!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
}
export function current(until:string) {
  return typeof until==="string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/u.test(until) &&
    Date.parse(until)>Date.now() && new Date(until).toISOString().slice(0,19)===until.slice(0,19);
}

/** Derive the complete route grid locally. Neither the source catalogue's
 * default year nor an arbitrary object path expands this display scope. */
export function imergInventory(bytes:Buffer,revision:string) {
  check(validHash(revision)&&bytes.length<=1024*1024&&sha(bytes)===revision);
  const v=json(bytes);
  check(exact(v,["schema","sourceOrigin","authorizationRef","expiresAt","layer","months","bounds","levels","objects"]) &&
    v.schema==="oneearth.imerg-display/1" && v.sourceOrigin==="http://127.0.0.1:5474" &&
    typeof v.authorizationRef==="string" && /^msg_[a-f0-9]+$/u.test(v.authorizationRef) && current(v.expiresAt) &&
    isDeepStrictEqual(v.layer,layer) && isDeepStrictEqual(v.months,months) &&
    isDeepStrictEqual(v.bounds,bounds) && isDeepStrictEqual(v.levels,levels) && Array.isArray(v.objects));
  const chunks=new Map<string,Chunk>(), paths=new Map<string,string>();
  for(const item of v.objects){
    check(exact(item,["route","hash","size","media"]) && validHash(item.hash) && Number.isSafeInteger(item.size) &&
      item.size>0 && typeof item.route==="string" && item.route.length<=64 && !chunks.has(item.route));
    const chunk:Chunk={...item,layer_id:layer.id,starts:null,ends:null,level:null,bounds:null};
    if(item.route===catalog || item.route===manifest){
      check(item.size<=512*1024 && ["application/json","application/json; charset=utf-8"].includes(item.media));
    }else{
      const match=/^\/precip-data\/(2023\/(01|02)-final-[a-f0-9]{12})\/([012])\/(0|[1-9]\d?)-(\d)\.bin\.gz$/u.exec(item.route);
      check(match && item.media==="application/octet-stream" && item.size<=96*1024);
      const [,path,mm,l,x,y]=match;
      check(!paths.has(mm)||paths.get(mm)===path);
      paths.set(mm,path);
      const width=rainGrid.step*rainTileSize*rainFactors[Number(l)];
      check(Number(x)<360/width && Number(y)<180/width);
      const w=-180+Number(x)*width,n=90-Number(y)*width;
      chunk.bounds=[w,n-width,w+width,n];
      chunk.level=Number(l);
      chunk.starts="2023-"+mm+"-01";
      chunk.ends=mm==="01"?"2023-01-31":"2023-02-28";
    }
    chunks.set(item.route,chunk);
  }
  // All legal x/y combinations are unique. The counts exclude gaps and aliases.
  check(chunks.size===506 && chunks.has(catalog) && chunks.has(manifest) && paths.size===2);
  const displayScope={revision,months,bounds,levels,expiresAt:v.expiresAt as string,unit,attribution:"NASA GPM IMERG Final V07B",doi};
  return {layer,chunks,paths,displayScope,authorizationRef:v.authorizationRef as string};
}
export type ImergInventory=ReturnType<typeof imergInventory>;

export function verifyObject(row:Chunk,bytes:Buffer) {
  check(bytes.length===row.size && sha(bytes)===row.hash);
  if(row.level===null) return;
  const native=gunzipSync(bytes,{maxOutputLength:tileLength});
  check(native.length===tileLength);
  return native;
}

/** Reassemble scan lines only for the month digest. Never re-encode the objects. */
export async function verifyImergObjects(input:ImergInventory,read:(row:Chunk)=>Promise<Buffer>) {
  async function readChecked(route:string) {
    const row=input.chunks.get(route)!;
    const bytes=await read(row);
    const native=verifyObject(row,bytes);
    return native??bytes;
  }
  const c=json(await readChecked(catalog));
  const all=Array.from({length:12},(_,i)=>i+1);
  check(c?.id==="imerg-monthly" && c.defaultYear===2024 && isDeepStrictEqual(c.years,
    [{year:2023,months:all},{year:2024,months:all}]));
  const m=json(await readChecked(manifest));
  check(m?.product==="GPM IMERG" && m.year===2023 && m.source===layer.source &&
    /^imerg-2023-[0-9a-f]{12}$/u.test(m.id) && m.unit===unit && m.scale===0.01 && m.missing===65535 &&
    m.step===rainGrid.step && m.rows===rainGrid.rows && m.columns===rainGrid.columns && m.tileSize===rainTileSize &&
    isDeepStrictEqual(m.factors,rainFactors) && Array.isArray(m.months) && m.months.length===12 &&
    Array.isArray(m.bands) && m.bands.length===12 && m.bands.every((a:unknown)=>Array.isArray(a)&&a.length===18));
  for(const [i,period] of months.entries()){
    const entry=m.months[i],src=entry?.source,mm=period.slice(5);
    check(entry?.month===i+1 && entry.complete===true && entry.through===period+(i===0?"-31":"-28") &&
      src?.run==="Final" && src.version===layer.version && src.unit==="mm/hr" &&
      src.conversion==="monthly mean rate × 24 → mm/day" && src.doi===doi &&
      validRainObservationSource(src.url,src.run,period) && validHash(src.sha256) &&
      entry.path===input.paths.get(mm) && entry.path==="2023/"+mm+"-final-"+src.sha256.slice(0,12) &&
      validHash(entry.nativeSha256));
    const digest=createHash("sha256");
    for(const level of levels){
      const width=rainGrid.step*rainTileSize*rainFactors[level];
      for(let y=0;y<180/width;y++){
        const band:Buffer[]=[];
        for(let x=0;x<360/width;x++){
          const tile=await readChecked("/precip-data/"+entry.path+"/"+level+"/"+x+"-"+y+".bin.gz");
          if(level===2) band.push(tile);
        }
        if(level===2) for(let r=0;r<rainTileSize;r++) for(const tile of band)
          digest.update(tile.subarray(r*rainTileSize*2,(r+1)*rainTileSize*2));
      }
    }
    check(digest.digest("hex")===entry.nativeSha256);
  }
  check(current(input.displayScope.expiresAt));
}
