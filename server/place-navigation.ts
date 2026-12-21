import path from "node:path";
import {photonLookup,wikipediaLookup,parseCoordinates,placeVariants,geocoderEnabled,type PlaceHit} from "./place-lookup";
import {chinaBoundary,chinaBoundaryEnabled} from "./china-boundaries";
import {validResearchRegion} from "../src/domain/research-region";
import type {DiscoveryResponse} from "../src/domain/types";
import {researchRegionCamera} from "../src/domain/research-region";
import type {RuntimeNavigationResolution} from "../src/domain/runtime-action";
import type {researchRegions} from "./research-region";

type PlaceServices={researchRegionService:ReturnType<typeof researchRegions>;adminBoundaryDir:string};

/** The existing authoritative place chain, shared by legacy navigation and
 * admitted navigation. This layer never asks a model to invent coordinates. */
export function trustedPlaceResolver(services:PlaceServices,signal:AbortSignal,onSource?:(source:RuntimeNavigationResolution["source"])=>void){
  const chinaBoundaryDirectory=path.join(services.adminBoundaryDir,"datav");
      const administrativeLevel=(place:string,photon?:PlaceHit):"city"|"district"|null=>{
        // Towns and villages have no boundary in the dataset; never borrow the county's.
        if(/[镇乡村]$/u.test(place)||/街道$/u.test(place))return null;
        if(/[市州盟]$/u.test(place))return "city";
        if(/[区县旗]$/u.test(place))return "district";
        if(photon?.type==="city")return "city";
        if(photon?.type==="county"||photon?.type==="district")return "district";
        return null;
      };
      const administrativeReply=async(name:string,point:[number,number],hints:{province?:string;city?:string;level?:"city"|"district"|null}):Promise<DiscoveryResponse|null>=>{
        if(!chinaBoundaryEnabled()||!hints.level)return null;
        const hit=await chinaBoundary(name,point,hints,chinaBoundaryDirectory);
        if(!hit)return null;
        const region={label:hit.name,status:"located" as const,geometry:hit.geometry,precision:"boundary" as const,
          source:"DataV.GeoAtlas",sourceUrl:"https://datav.aliyun.com/portal/school/atlas/area_selector",
          note:"行政区轮廓仅用于定位，不代表研究区边界或数据覆盖。"};
        if(!validResearchRegion(region))return null;
        onSource?.({kind:"place-service",name:"DataV.GeoAtlas",url:region.sourceUrl});
        return {message:"已定位到「"+hit.name+"」并高亮行政区轮廓。轮廓来自 DataV.GeoAtlas，仅用于定位，不代表研究区或数据覆盖。",researchRegion:region};
      };
      const photonReply=(hit:PlaceHit):DiscoveryResponse=>{onSource?.({kind:"place-service",name:"OpenStreetMap / Photon",url:"https://photon.komoot.io/"});return {message:"已定位到「"+hit.label+"」"+(hit.detail?"（"+hit.detail+"）":"")+"。地名位置来自 OpenStreetMap，只用于移动视图，不代表研究区或数据覆盖。",
        camera:{center:hit.center,zoom:hit.zoom,reason:"地名定位 · "+hit.label},fly:true,placeLabel:hit.label};};
      const wikipediaReply=(hit:PlaceHit):DiscoveryResponse=>{onSource?.({kind:"place-service",name:"Wikipedia",url:"https://www.wikipedia.org/"});return {message:"已按维基百科「"+hit.label+"」定位到近似中心。该位置只用于移动视图，不代表流域边界、研究区或数据覆盖。",
        camera:{center:hit.center,zoom:hit.zoom,reason:"地名定位 · "+hit.label},fly:true,placeLabel:hit.label};};
      /** Local atlas first, then OSM, then the encyclopedia for basin names and shorthands. */
  return async function(name:string):Promise<DiscoveryResponse|null>{
        const region=await services.researchRegionService.locate(name).catch(()=>null);
        if(region?.status==="located"&&region.precision==="global"){
          onSource?.({kind:"place-service",name:region.source,...(region.sourceUrl?{url:region.sourceUrl}:{})});
          return {message:"已回到全球视图。",camera:{center:[105,20],zoom:1,reason:"全球总览"},fly:true};}
        if(region?.status==="located"){
          onSource?.({kind:"place-service",name:region.source,...(region.sourceUrl?{url:region.sourceUrl}:{})});
          return {message:"已定位到「"+region.label+"」。"+(region.precision==="boundary"?"轮廓仅用于定位，不代表研究区或数据覆盖。":""),researchRegion:region};}
        if(!geocoderEnabled())return null;
        const photon=await photonLookup(name,signal).catch(()=>null);
        if(photon&&!photon.weak){
          const level=administrativeLevel(photon.label,photon);
          const boundary=level?await administrativeReply(photon.label,photon.center,{province:photon.province,city:photon.city,level}):null;
          return boundary??photonReply(photon);
        }
        const wikipedia=await wikipediaLookup(name,signal).catch(()=>null);
        if(wikipedia){
          const level=administrativeLevel(wikipedia.label);
          const boundary=level?await administrativeReply(wikipedia.label,wikipedia.center,{level}):null;
          return boundary??wikipediaReply(wikipedia);
        }
        return null;
      };
}

export async function resolveMapNavigation(services:PlaceServices,place:string,signal:AbortSignal):Promise<RuntimeNavigationResolution|null>{
  signal.throwIfAborted();
  const coordinate=parseCoordinates(place);
  if(coordinate)return {place,camera:{center:coordinate.center,zoom:coordinate.zoom??60,reason:"用户坐标 · "+coordinate.label},label:coordinate.label,
    source:{kind:"user-coordinates",name:"原用户明确坐标"},message:"已核对目标坐标 "+coordinate.label+"。"};
  let source:RuntimeNavigationResolution["source"]|undefined;
  const resolve=trustedPlaceResolver(services,signal,value=>{source=value;});
  for(const name of new Set(placeVariants(place))){
    signal.throwIfAborted();
    const reply=await resolve(name);
    signal.throwIfAborted();
    const camera=reply?.camera??(reply?.researchRegion?researchRegionCamera(reply.researchRegion):null);
    if(reply&&camera&&source)return {place,camera,label:reply.placeLabel??reply.researchRegion?.label??place,source,message:reply.message};
  }
  return null;
}
