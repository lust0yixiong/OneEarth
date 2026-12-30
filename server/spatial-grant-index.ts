import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {buildStudyIntensity, type StudyIntensityIndex} from "./coverage-study-intensity";
import {comparisonIndex} from "./spatial-comparison-index";
import type {HighlightProjection} from "./spatial-query-highlight";
import type {SpatialGrantBinding, SpatialGrantMetadata} from "./paper-projection-contract";
import {ProjectionDenied, ProjectionGenerationChanged, type GrantQuery} from "./spatial-paper-sync";
import {grantCurrent, readSpatialGrant, type VerifiedRows} from "./spatial-grant-sync";

export type StudyProof = Pick<SpatialGrantMetadata,"sourceVersion"|"authorizationRevision"|"scopeId"|"complete"|"expiresAt"> & {
  purpose:"study-center-intensity"; relationCount:number; relationDigest:string;
};
export type PublishedIntensity = StudyIntensityIndex & {proof:StudyProof};
export type GrantFailure = "denied" | "expired" | null;
type Stamp = {head: SpatialGrantBinding["head"]; coverageRevision:string; epoch:number};

function intensity(data:VerifiedRows):PublishedIntensity {
  if (data.kind!=="study") throw Error("Unexpected grant purpose");
  const {head,sourceVersion,authorizationRevision,scopeId,expiresAt,total,digest}=data.metadata;
  // The transport verified five fields, including the exact asset ID. The
  // calculator separately checks its four-field representation.
  const internal=createHash("sha256");
  for (const r of data.rows) internal.update(JSON.stringify([r.sourceRef,r.dsKey,r.publicationYear,r.studyBounds])+"\n");
  const index=buildStudyIntensity({head,sourceVersion,authorizationRevision,purpose:"study-center-intensity",
    complete:true,relationCount:total,relationDigest:internal.digest("hex"),relations:data.rows});
  if (!index) throw Error("Study index could not be verified");
  const proof:StudyProof={purpose:"study-center-intensity",sourceVersion,authorizationRevision,scopeId,
    complete:true,expiresAt,relationCount:total,relationDigest:digest};
  return Object.freeze({...index,proof:Object.freeze(proof)});
}

function highlight(data:VerifiedRows,coverageRevision:string):HighlightProjection & {studyCounts:ReadonlyMap<string,number>} {
  if (data.kind!=="highlight") throw Error("Unexpected grant purpose");
  const {source,sourceVersion,authorizationRevision,scopeId,expiresAt,head,hainaRevision}=data.metadata;
  const records=new Map(data.rows.map(row=>[JSON.stringify([row.assetId,row.datasetId]),
    Object.freeze({...row,cells:Object.freeze([...row.cells])})]));
  // Distinct data DOIs by the authorized resolution, never file footprints.
  const unique=new Map<string,Set<string>>();
  if(source==="paper")for(const item of records.values()){
    if(item.basis!=="study-center"||!/^doi:10[.]\d{4,9}\//i.test(item.datasetId))continue;
    for(const cell of item.cells){
      const names=unique.get(cell)??new Set<string>();
      names.add(item.datasetId.toLowerCase());unique.set(cell,names);
    }
  }
  const studyCounts=new Map([...unique].map(([cell,ids])=>[cell,ids.size]));
  return {studyCounts,source,sourceVersion,authorizationRevision,coverageRevision,head,scopeId,expiresAt,hainaRevision,
    purpose:"query-highlight",precision:"h3-r2",complete:true,
    lookup:(id,key)=>records.get(JSON.stringify([id,key]))??null};
}

/** Grants live only in memory. A failed refresh cannot retain a stale permission. */
export function spatialGrantIndexes(current:()=>Stamp|null, published:(id:string,key:string)=>boolean, query:GrantQuery) {
  function slot<T>(purpose:SpatialGrantBinding["purpose"],source:SpatialGrantBinding["source"],
    build:(data:VerifiedRows,coverageRevision:string)=>T) {
    let state:{stamp:Stamp; metadata?:SpatialGrantMetadata; value:T|GrantFailure}|undefined;
    let pin:SpatialGrantMetadata|undefined;
    function read():T|GrantFailure {
      if (!state || !isDeepStrictEqual(state.stamp,current()) ||
          (state.metadata && !grantCurrent(state.metadata.expiresAt))) return null;
      return state.value;
    }
    async function load(stamp:Stamp,signal:AbortSignal) {
      const valid=()=>!signal.aborted && isDeepStrictEqual(stamp,current());
      const previous=state?.metadata && isDeepStrictEqual(state.stamp,stamp) ? state.metadata : undefined;
      try {
        const data=await readSpatialGrant({head:stamp.head,purpose,source},query,published,signal,previous);
        if (!valid() || data==="unchanged") return;
        const {metadata}=data;
        if (pin) {
          // History-only generations can retain the public revision, but a
          // changed permission or membership must advance both head fields.
          const {head:oldHead,...oldGrant}=pin, {head:newHead,...newGrant}=metadata;
          if ((oldHead.generation===newHead.generation || oldHead.revision===newHead.revision) &&
              !isDeepStrictEqual(oldGrant,newGrant)) throw new ProjectionGenerationChanged();
        }
        const value=build(data,stamp.coverageRevision);
        if (!grantCurrent(metadata.expiresAt)) throw Error("Expired grant");
        if (!valid()) return;
        pin=metadata;
        state={stamp,metadata,value};
      } catch (err) {
        if (valid()) state={stamp,value:err instanceof ProjectionDenied?"denied":
          err instanceof ProjectionGenerationChanged?"expired":null};
      }
    }
    let active:{stamp:Stamp; stop:AbortController; done:Promise<void>}|undefined;
    function clear() {
      active?.stop.abort();
      active=undefined;
      state=undefined;
    }
    async function refresh(stamp:Stamp,signal:AbortSignal) {
      if (active && isDeepStrictEqual(active.stamp,stamp)) return active.done;
      if (active) clear();
      const stop=new AbortController();
      const cancel=()=>{if(active?.stop===stop)clear();};
      signal.addEventListener("abort",cancel,{once:true});
      const combined=AbortSignal.any([signal,stop.signal]);
      const done=Promise.resolve().then(()=>load(stamp,combined));
      active={stamp,stop,done};
      try { await done; }
      finally {
        signal.removeEventListener("abort",cancel);
        if (active?.stop===stop) active=undefined;
      }
    }
    return {read,refresh,clear};
  }
  const study=slot("study-center-intensity","paper",intensity);
  const paper=slot("query-highlight","paper",highlight);
  const haina=slot("query-highlight","haina",highlight);
  const comparison=slot("comparison-geo","paper",comparisonIndex);
  const slots=[study,paper,haina,comparison];
  function clearGrants() {
    for (const item of slots) item.clear();
  }
  async function refreshGrants(signal:AbortSignal) {
    const stamp=current();
    if (!stamp || signal.aborted) return clearGrants();
    await Promise.all(slots.map(item=>item.refresh(stamp,signal)));
  }
  return {refreshGrants,clearGrants,studyIntensity:study.read,comparisonGeo:comparison.read,
    queryHighlight:(source:"paper"|"haina")=>(source==="paper"?paper:haina).read()};
}
