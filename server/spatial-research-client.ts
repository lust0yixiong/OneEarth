import {serviceCall,ServiceDenied} from "./service-access";
import {researchAuthority,type ResearchOperation} from "./research-authority";
import {randomUUID} from "node:crypto";
import type {DiscoveryResponse,Coordinate,Selection} from "../src/domain/types";
import {validResearchRegion,type ResearchRegion} from "../src/domain/research-region";
import type {RuntimeNavigationResolution} from "../src/domain/runtime-action";

type PickedCell=Pick<Selection,"grid"|"point"|"id">;
function cell({grid,point,id}:PickedCell){return {grid,point,id};}

async function query(operation:ResearchOperation,params:object,signal?:AbortSignal) {
  signal?.throwIfAborted();
  const origin=new URL(process.env.ONEEARTH_SPATIAL_URL||"http://127.0.0.1:5276");
  const failure=()=>Error("时空服务暂时不可用。");
  if(origin.protocol!=="http:"||!["127.0.0.1","[::1]","localhost"].includes(origin.hostname)||
    origin.username||origin.password||origin.pathname!=="/"||origin.search||origin.hash)throw failure();
  const pick="selection" in params?params.selection as PickedCell:undefined;
  const recheck=await researchAuthority(operation,signal,pick);
  const permit=serviceCall(operation,origin.origin,pick?[pick.id]:[]);
  const requestId=randomUUID();
  const timeout=AbortSignal.timeout(operation==="navigation"||operation==="place"?12500:4500);
  const response=await fetch(new URL("/internal/spatial/research",origin),{
    method:"POST",headers:{"Content-Type":"application/json","Accept-Encoding":"identity",Authorization:permit.authorization},
    body:JSON.stringify({requestId,operation,...params}),redirect:"error",cache:"no-store",
    signal:signal?AbortSignal.any([signal,timeout]):timeout
  });
  const size=Number(response.headers.get("content-length"));
  if(response.status!==200||response.headers.get("x-oneearth-service")!=="spatial"||
    !response.headers.get("content-type")?.startsWith("application/json")||!(size>0&&size<=4*1024*1024)){
    await response.body?.cancel();
    if(response.status===403)throw new ServiceDenied(403);
    throw failure();
  }
  const result=await response.json();
  if(result?.requestId!==requestId||result.operation!==operation||!Object.hasOwn(result,"value"))throw failure();
  await recheck();permit.check();timeout.throwIfAborted();
  return result.value;
}

export const spatialRegions={
  async locate(label:string|null|undefined,selection?:PickedCell,signal?:AbortSignal):Promise<ResearchRegion|null>{
    if(!selection&&!label?.trim())return null;
    const value=await query("region",{label:label??"",selection:selection&&cell(selection)},signal);
    if(value===null||validResearchRegion(value))return value;
    throw Error("地域信息无法核验。");
  }
};

export async function resolveMapNavigation(_services:unknown,place:string,signal:AbortSignal):Promise<RuntimeNavigationResolution|null>{
  {
    const value=await query("navigation",{label:place},signal);
    if(value?.place===place&&value.camera?.center?.length===2&&value.camera.center.every(Number.isFinite)&&
      Number.isFinite(value.camera.zoom)&&typeof value.label==="string"&&typeof value.message==="string"&&
      ["place-service","user-coordinates"].includes(value.source?.kind))return value;
    if(value===null)return null;
    throw Error("导航回应无效。");
  }
}

export function trustedPlaceResolver(_services:unknown,signal:AbortSignal){
  return async(label:string):Promise<DiscoveryResponse|null>=>{
    const value=await query("place",{label},signal);
    if(value===null)return null;
    if(typeof value?.message!=="string"||value.researchRegion&&!validResearchRegion(value.researchRegion))
      throw Error("无法核验地名定位。");
    const {message,camera,placeLabel,fly,researchRegion}=value;
    return {message,camera,placeLabel,fly,researchRegion};
  };
}

export async function explicitCoordinates(label:string,signal:AbortSignal):Promise<{center:Coordinate;label:string;zoom:number|null}|null>{
  if(!/\d/.test(label))return null;
  const value=await query("coordinates",{label},signal);
  if(value===null)return null;
  if(typeof value?.label!=="string"||!Array.isArray(value.center)||value.center.length!==2||
     !value.center.every(Number.isFinite)||!(value.zoom===null||Number.isFinite(value.zoom)))throw Error("坐标回应无效。");
  return value;
}

export async function sampleMembers(selection:PickedCell,points:Coordinate[],signal:AbortSignal):Promise<Set<number>>{
  const recheck=await researchAuthority("samples",signal,selection);
  const permit=serviceCall("samples",process.env.ONEEARTH_SPATIAL_URL||"http://127.0.0.1:5276",[selection.id]);
  const found=new Set<number>();
  for(let offset=0;offset<points.length;offset+=16384){
    await recheck();permit.check();
    const page=points.slice(offset,offset+16384);
    const indices=await query("samples",{selection:cell(selection),points:page},signal);
    if(!Array.isArray(indices)||indices.length>page.length||
      !indices.every((index,i)=>Number.isInteger(index)&&index>=0&&index<page.length&&(!i||index>indices[i-1])))
      throw Error("网格样本回应无效。");
    for(const index of indices)found.add(offset+index);
  }
  await recheck();permit.check();
  return found;
}
