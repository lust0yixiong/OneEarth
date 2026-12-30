import {questionMapMember} from "./question-spatial-anchors";
import {cellAt} from "../src/domain/grid-input";
import {hainaSpace} from "../src/domain/haina-space";
import {paperId} from "../src/domain/paper-record";
import type {FitRequest,SpaceFit} from "../src/domain/spatial-fit";
import type {PaperMapEntry} from "./paper-projection-contract";
import type {MappabilityItem} from "./spatial-access-mappability";
import {observationGeometryMatches} from "./spatial-observation-geometry";

// The research question box and query-highlight centre are deliberately absent.
// A map membership can describe a declared area, never usable pixels or a right to read.
export function matchRegisteredSpace(
 item:MappabilityItem,fit:FitRequest,published:ReadonlyMap<string,PaperMapEntry>,allowed:ReadonlyMap<string,string>|null
):SpaceFit{
 const unknown={status:"unknown",basis:"unknown"} as const;
 const query={selection:fit.selection};
 const {assetId,datasetId}=item;
 let geometry:PaperMapEntry["profile"]["area"];
 let basis:SpaceFit["basis"]="unknown";
 if(paperId(assetId)){
   const record=published.get(datasetId);
   if(!record?.published || record.id!==assetId || record.dsKey!==datasetId ||
      allowed?.get(assetId)!==datasetId || record.profile.role!=="data" || record.profile.spatial!=="coverage")return unknown;
   if(record.profile.extent==="world")return {status:"unknown",basis:"world"};
   const {points}=questionMapMember(record);
   const point=points.some(p=>cellAt(p,fit.selection.grid)===fit.selection.id);
   if(point || !record.profile.area && points.length>0)return {status:point?"intersects":"outside",basis:"point"};
   geometry=record.profile.area;
   basis=record.profile.areaBasis==="geometry"?"geometry":"bounding-box";
 }else if(assetId===datasetId && /^haina:[1-9]\d*$/.test(assetId) && item.hainaName){
   const id=Number(assetId.slice(6));
   if(!Number.isSafeInteger(id))return unknown;
   const scope=hainaSpace(id,item.hainaName);
   if(scope.extent==="world")return {status:"unknown",basis:"world"};
   geometry=scope.area;
   basis=geometry?.bbox?"bounding-box":"approximate";
 }else return unknown;
 if(!geometry)return unknown;
 const intersects=observationGeometryMatches(geometry,query);
 return {status:intersects?"intersects":"outside",basis};
}
