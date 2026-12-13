import {coverageEpoch,coverageStatus,readCoverageBody,subscribeCoverageChecks} from "../domain/coverage-freshness";
import {sameOriginRequest} from "../domain/same-origin-request";
import type { CoverageResponse } from "../domain/coverage";
import {coverageBatchKey} from "../domain/coverage";
import type { CandidateSet, Filters, GridSpec } from "../domain/types";

type GridCache={grid:GridSpec;ready:Set<string>;counts:Map<string,number>};
type Scope={
  id?:string;
  revision?:string;
  checkedHint?:number|string;
  checkedEpoch?:number;
  status?:ReturnType<typeof coverageStatus>;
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
  function refresh() {
    if (wanted?.cells.length) schedule(0);
  }
  const unsubscribe=subscribeCoverageChecks(refresh);
  async function post(path:string,body:unknown) {
    const response=await sameOriginRequest("/api/coverage/"+path,{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify(body),signal:controller.signal},fetcher);
    if (path === "cells" && [404, 410].includes(response.status)) throw new ExpiredCoverageScope();
    return readCoverageBody(response);
  }
  async function verifyRevision(target:Scope) {
    const response=await sameOriginRequest("/api/coverage/revision",{cache:"no-store",signal:controller.signal},fetcher);
    const body=await readCoverageBody(response);
    const {revision}=body;
    if(typeof revision!=="string")throw Error("覆盖数据修订返回格式有误。");
    if(revision!==target.revision)throw new ExpiredCoverageScope();
    target.status=coverageStatus(body);
  }
  const needsRevisionCheck=(target:Scope)=>!!target.id&&(target.checkedHint!==publicationHint || target.checkedEpoch!==coverageEpoch());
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
        target.status=coverageStatus(issued);
        target.id=issued.id;
        target.revision=typeof issued.revision==="string"?issued.revision:undefined;
        target.checkedHint=hint;
      }
      if(disposed || deferred || wanted?.scope!==target || !wanted.cells.length)return;
      // If the camera changed during scope admission, read the latest view.
      const request=wanted,requestHint=publicationHint,requestEpoch=coverageEpoch();
      cells=missing(request);
      if(cells.length){
        const result:CoverageResponse=await post("cells",{id:target.id,revision:target.revision,grid:request.cache.grid,cells});
        if (target.revision && result.revision !== target.revision) throw new ExpiredCoverageScope();
        if(!Array.isArray(result.ready) || !Array.isArray(result.cells) || !Number.isSafeInteger(result.pending))throw Error("网格分布返回格式有误。");
        target.status=coverageStatus(result);
        const ready=new Set(result.ready);
        if(result.cells.some(([cell,count])=>!ready.has(cell)||!Number.isSafeInteger(count)||count<0))
          throw Error("覆盖未知，格内计数尚未核实。");
        for(const cell of ready)request.cache.ready.add(cell);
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
      target.checkedEpoch=requestEpoch;
      if(wanted?.scope===target)error="";
    } catch(cause) {
      target.status=undefined;
      for (const cache of target.grids.values()) {
        cache.ready.clear();
        cache.counts.clear();
      }
      if (cause instanceof ExpiredCoverageScope) {
        target.id=undefined;
        target.revision=undefined;
        if (!disposed && wanted?.scope===target) error="覆盖数据已更新，正在重新读取…";
        delay=120;
      } else {
        target.checkedHint=undefined;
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
      const notice=error || (cells.length && !scope.batch ? scope.status?.notice ?? "" : "");
      const canReportEmpty=!error && (!!scope.batch || scope.status?.current===true);
      const ready=error ? new Set<string>() : cache.ready;
      return {notice,canReportEmpty,cells:new Map(cells.flatMap(cell=>ready.has(cell)&&cache!.counts.has(cell)?[[cell,cache!.counts.get(cell)!] as const]:[])),ready,pending,error,revision:scope.revision};
    },
    invalidate() {
      scopes.clear();
      scope=undefined;
      wanted=undefined;
      error="覆盖数据已更新，正在重新读取…";
      changed();
    },
    dispose(){unsubscribe();disposed=true;clearTimeout(timer);controller.abort();scopes.clear();},
  };
}
