import {sameOriginRequest} from "../domain/same-origin-request";
import type { CoverageResponse } from "../domain/coverage";
import {coverageBatchKey} from "../domain/coverage";
import type { CandidateSet, Filters, GridSpec } from "../domain/types";

type GridCache={grid:GridSpec;ready:Set<string>;counts:Map<string,number>};
type Scope={
  id?:string;
  revision?:string;
  checkedHint?:number|string;
  filters:Filters;
  batch:CandidateSet|null;
  grids:Map<string,GridCache>;
};
type ViewRequest={scope:Scope;cache:GridCache;cells:string[]};
class ExpiredCoverageScope extends Error {}

function scopeFilters({need,type,source,place,period,depth,maxDem,utcWindow}:Filters):Filters {
  return {need,type,source,place,period,depth,maxDem,utcWindow:utcWindow??null};
}

/** The rendering path only reads counts. Intersections and persistent caches belong to the server. */
export function createCoverageClient(changed:()=>void,fetcher:typeof fetch=fetch) {
  const scopes=new Map<string,Scope>();
  let scope:Scope|undefined,filters:Filters,batch:CandidateSet|null|undefined,publicationHint:number|string=-1;
  let wanted:ViewRequest|undefined;
  let timer:ReturnType<typeof setTimeout>|undefined,running=false,disposed=false,deferred=false,error="";
  const controller=new AbortController();
  function schedule(delay:number) {
    if(disposed || deferred || running || timer)return;
    timer=setTimeout(()=>{timer=undefined;void work();},delay);
  }
  async function post(path:string,body:unknown) {
    const response=await sameOriginRequest("/api/coverage/"+path,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(body),signal:controller.signal},fetcher);
    if (!response.ok) {
      if (path === "cells" && [404, 410].includes(response.status)) throw new ExpiredCoverageScope();
      throw Error("覆盖未知，暂时无法读取网格分布。");
    }
    return response.json();
  }
  async function verifyRevision(target:Scope) {
    const response=await sameOriginRequest("/api/coverage/revision",{cache:"no-store",signal:controller.signal},fetcher);
    if(!response.ok)throw Error("暂时无法核对覆盖数据修订。");
    const {revision}=await response.json();
    if(typeof revision!=="string")throw Error("覆盖数据修订返回格式有误。");
    if(revision!==target.revision)throw new ExpiredCoverageScope();
  }
  const needsRevisionCheck=(target:Scope)=>!!target.id&&target.checkedHint!==publicationHint;
  const missing=({cache,cells}:ViewRequest)=>cells.filter(cell=>!cache.ready.has(cell)).slice(0,512);
  async function work() {
    if(!wanted?.cells.length || disposed || deferred)return;
    const target=wanted.scope,hint=publicationHint;
    let cells=missing(wanted);
    if(!cells.length && !needsRevisionCheck(target))return;
    running=true;
    let delay=0;
    try {
      if (!target.id) {
        const issued=await post("scopes",{filters:target.filters,batch:target.batch});
        if(typeof issued.id!=="string"||!issued.id)throw Error("覆盖查询范围返回格式有误。");
        target.id=issued.id;
        target.revision=typeof issued.revision==="string"?issued.revision:undefined;
        target.checkedHint=hint;
      }
      if(disposed || deferred || wanted?.scope!==target || !wanted.cells.length)return;
      // If the camera changed during scope admission, read the latest view.
      const request=wanted,requestHint=publicationHint;
      cells=missing(request);
      if(cells.length){
        const result:CoverageResponse=await post("cells",{id:target.id,revision:target.revision,grid:request.cache.grid,cells});
        if (target.revision && result.revision !== target.revision) throw new ExpiredCoverageScope();
        if(!Array.isArray(result.ready) || !Array.isArray(result.cells) || !Number.isSafeInteger(result.pending))throw Error("网格分布返回格式有误。");
        for(const cell of result.ready)request.cache.ready.add(cell);
        for(const [cell,count] of result.cells)request.cache.counts.set(cell,count);
        // Bound memory per layer; persistent server entries survive client eviction.
        while(request.cache.ready.size>30000) {
          const cell=request.cache.ready.values().next().value!;
          request.cache.ready.delete(cell);request.cache.counts.delete(cell);
        }
        delay=result.pending?120:0;
      }else if(needsRevisionCheck(target)){
        await verifyRevision(target);
      }
      target.checkedHint=requestHint;
      if(wanted?.scope===target)error="";
    } catch(cause) {
      if (cause instanceof ExpiredCoverageScope) {
        target.id=undefined;
        target.revision=undefined;
        for (const cache of target.grids.values()) {
          cache.ready.clear();
          cache.counts.clear();
        }
        if (!disposed && wanted?.scope===target) error="覆盖数据已更新，正在重新读取…";
        delay=120;
      } else {
        if(!disposed && wanted?.scope===target) error=cause instanceof Error?cause.message:"覆盖未知，暂时无法读取网格分布。";
        delay=2500;
      }
    } finally {
      running=false;
      if(!disposed){changed();schedule(wanted?.scope===target?delay:0);}
    }
  }
  return {
    read(grid:GridSpec,cells:string[],nextFilters:Filters,nextBatch:CandidateSet|null|undefined,nextRevision:number|string,defer=false) {
      publicationHint=nextRevision;
      if(!scope || filters!==nextFilters || batch!==nextBatch) {
        filters=nextFilters;batch=nextBatch;
        const normalized=scopeFilters(nextFilters);
        const key=JSON.stringify([normalized,coverageBatchKey(batch)]);
        const existing=scopes.get(key) || {filters:normalized,batch:nextBatch??null,grids:new Map()};
        if(scope!==existing)error="";
        scope=existing;
        scopes.set(key,scope);
        if(scopes.size>8)scopes.delete(scopes.keys().next().value!);
      }
      let cache=scope.grids.get(grid.key);
      if(!cache){cache={grid,ready:new Set(),counts:new Map()};scope.grids.set(grid.key,cache);}
      wanted={scope,cache,cells};deferred=defer;
      const pending=cells.some(cell=>!cache!.ready.has(cell));
      if(defer && timer){clearTimeout(timer);timer=undefined;}
      else if(cells.length&&(pending||needsRevisionCheck(scope)))schedule(scope.id ? 80 : 0);
      return {cells:new Map(cells.flatMap(cell=>cache!.counts.has(cell)?[[cell,cache!.counts.get(cell)!] as const]:[])),ready:cache.ready,pending,error,revision:scope.revision};
    },
    invalidate() {
      scopes.clear();
      scope=undefined;
      wanted=undefined;
      error="覆盖数据已更新，正在重新读取…";
      changed();
    },
    dispose(){disposed=true;clearTimeout(timer);controller.abort();scopes.clear();},
  };
}
