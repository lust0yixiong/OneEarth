import type {CatalogueFrameObservation} from "./catalogue-presentation";
/** Gate a trusted renderer postRender callback against today's installed source
 * and viewport. This never turns a DOM annotation or a request into a frame. */
export function visibleCatalogueEntityIds(observation:CatalogueFrameObservation,current:{runId:string;batchId:string;coverageRevision:string;width:number;height:number},
 versionOf:(id:string)=>string|undefined,visibleAt:(x:number,y:number)=>boolean){
 if(observation.renderer!=="cesium"||observation.runId!==current.runId||observation.batchId!==current.batchId||
   observation.coverageRevision!==current.coverageRevision||!observation.directoryEntities?.length)return [];
 const ids=new Set<string>();
 for(const entity of observation.directoryEntities){
  if(entity.membershipOnly!==true||entity.entityId!=="catalogue:"+current.batchId+":"+entity.datasetId||
    !observation.datasetIds.includes(entity.datasetId)||entity.version!==observation.recordVersions?.[entity.datasetId]||entity.version!==versionOf(entity.datasetId)||
    !Number.isFinite(entity.x)||!Number.isFinite(entity.y)||entity.x<0||entity.y<0||entity.x>=current.width||entity.y>=current.height||!visibleAt(entity.x,entity.y))continue;
  ids.add(entity.datasetId);
 }
 return [...ids];
}
