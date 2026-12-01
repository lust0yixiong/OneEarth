import type {DiscoveryResponse} from "./types";
import {validWorkspaceViewContext,type WorkspaceViewContext} from "./workspace-view-context";

/** Compare actual snapshots without giving object insertion order or omitted
 * optional fields a meaning. Arrays and every user-visible field stay exact. */
export function sameCatalogueView(a:WorkspaceViewContext|undefined,b:WorkspaceViewContext|undefined){
 const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==="object"?
  Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)])):value;
 return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
}
const text=(value:string|undefined,max:number)=>(value??"").replace(/[\u0000-\u001f\u007f]/g," ").trim().slice(0,max);
/** An original page may report the camera it actually rendered. Everything
 * identifying the installed catalogue still comes from the frozen source.
 * This predicate grants no source, scope or control authority. */
export function validCatalogueAppliedView(view:WorkspaceViewContext,result:DiscoveryResponse,before:WorkspaceViewContext|undefined){
 if(!validWorkspaceViewContext(view)||view.surface!=="earth"||view.map?.mode!=="catalog"||view.activeLayer||view.case||view.catalogue)return false;
 const coverage=result.gridCoverage,batch=result.resultBatch;
 if(coverage?.status!=="ready"||!coverage.summary?.selection||!batch)return false;
 const summary=coverage.summary,selection=summary.selection,filters={...summary.filters,...result.filters};
 const expectedSelection={id:selection.id,gridKey:selection.grid.key,point:selection.point,simulated:false};
 const expectedFilters={type:text(filters.type,100),source:text(filters.source,100),place:text(filters.place,100),period:filters.period,
  utcWindow:filters.utcWindow??null,depth:filters.depth,maxDem:filters.maxDem};
 const map=view.map;
 if(map.gridSystem!==selection.grid.system||map.layer!==summary.layer||
   !sameCatalogueView({version:1,surface:"earth",map:{...map,selection:expectedSelection,filters:expectedFilters}},{version:1,surface:"earth",map})||
   before?.map&&map.mesh!==before.map.mesh)return false;
 // These labels and identities describe the installed original batch, not a
 // previous local candidate list or an unrelated inspector/layer.
 if(view.candidates?.count!==new Set(batch.itemIds).size||view.candidates.title!==text(batch.query,200))return false;
 if(view.focus!==undefined)return false;
 return !view.candidateItems?.some(item=>!batch.itemIds.includes(item.id));
}
