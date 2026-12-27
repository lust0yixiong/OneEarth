import {isDeepStrictEqual} from "node:util";
import {comparisonDetail,comparisonHash,comparisonId,comparisonRelations,comparisonTime,onlyFields,type ComparisonDetail} from "../src/domain/comparison-wire";
import type {ComparisonPair,ComparisonRelation} from "../src/domain/research-object";
import {comparisonEntryMaxBytes,type ComparisonEntryQuery,type ComparisonEntryResult} from "./discovery-materials-contract";
import {DiscoveryA2AError,queryPapers} from "./discovery-a2a-client";
import {currentPaperRecords} from "./runtime-paper-publication";
import {loopback,readComparisonBody,serviceKey} from "./runtime-comparison-entry";
import {coverageResponseWatermark} from "./coverage-freshness";
import {runtimeRequestHeaders} from "./runtime-request";

export class ComparisonFailure extends Error{
 constructor(readonly status:400|403|404|409|410|503){super("对照范围无法核实。");}
}
export type EntryQuery=Omit<ComparisonEntryQuery,"operation"|"expectedHead">;
export type ComparisonStamp=Omit<ComparisonEntryResult,"entryItems">&{coverageRevision:string};
export type ComparisonProof=Pick<ComparisonStamp,"purpose"|"sourceVersion"|"authorizationRevision"|"scopeId"|"complete"|"expiresAt">&{total:number;digest:string};
export type ComparisonBatch={relations:ComparisonRelation[];nextCursor?:string};
type Action={action:"list";cursor?:string}|{action:"open"|"expand"|"return"|"read";mode:"entry"|"expanded";relationId:string;relationVersion:string;memberIds?:ComparisonPair;cursor?:string};
type Snapshot={entry:ComparisonEntryResult;stamp:ComparisonStamp;entryScopeId:string};

function requireValid(ok:unknown):asserts ok{if(!ok)throw new ComparisonFailure(503);}
async function spatial(origin:string,signal:AbortSignal,body?:string,token?:string){
 requireValid(loopback(origin));
 if(body)requireValid(serviceKey(token)&&Buffer.byteLength(body)<=comparisonEntryMaxBytes);
 const response=await fetch(new URL(body?"/internal/spatial/mappability":"/api/coverage/revision",origin),{
  method:body?"POST":"GET",signal,credentials:"omit",cache:"no-store",redirect:"error",body,
  headers:{...runtimeRequestHeaders(),Accept:"application/json","Accept-Encoding":"identity",
   ...(body?{"Content-Type":"application/json",Authorization:"Bearer "+token,"X-OneEarth-Map-Purpose":"comparison-geo"}:{})}
 });
 if(response.headers.get("x-oneearth-service")!=="spatial"||response.headers.get("content-type")?.split(";")[0]!=="application/json"||
   response.headers.has("x-oneearth-haina-revision")||response.status!==200){
  await response.body?.cancel().catch(()=>{});
  if(response.headers.get("x-oneearth-service")==="spatial"){
   if(response.status===409||response.status===410||response.status===403||response.status===404)throw new ComparisonFailure(response.status);
  }
  throw new ComparisonFailure(503);
 }
 return readComparisonBody(response);
}

export function comparisonSource(origin:string,mapToken?:string,entryToken?:string){
 async function revision(signal:AbortSignal){
  requireValid(serviceKey(mapToken)&&serviceKey(entryToken)&&entryToken!==mapToken);
  const value=await spatial(origin,signal);
  requireValid(onlyFields(value,["revision","watermark"])&&comparisonHash(value.revision));
  const mark=coverageResponseWatermark(value.watermark,value.revision);
  requireValid(mark?.freshness==="current"&&mark.local);
  const {generation,revision}=mark.local;
  return {coverageRevision:value.revision,head:{generation,revision}};
 }
 async function resolve(query:EntryQuery,entryScopeId:string,assetDomain:ReadonlyMap<string,string>,paperRevision:string,signal:AbortSignal,expected?:ComparisonStamp):Promise<Snapshot>{
  const {coverageRevision,head}=await revision(signal);
  if(head.revision!==paperRevision||expected&&(coverageRevision!==expected.coverageRevision||!isDeepStrictEqual(head,expected.head)))throw new ComparisonFailure(409);
  const entry=await queryPapers({...query,operation:"comparison-entry",expectedHead:head},signal,entryToken).catch(error=>{
   if(error instanceof DiscoveryA2AError&&(error.status===409||error.status===403||error.status===410))throw new ComparisonFailure(error.status);
   throw new ComparisonFailure(503);
  });
  const {entryItems,...meta}=entry,stamp={...meta,coverageRevision};
  if(expected&&!isDeepStrictEqual(stamp,expected))throw new ComparisonFailure(409);
  // A current record corroborates only the exact usage selected by discovery.
  // Never expand the database product to every paper in its preview.
  const ids=new Set<string>();
  for(const item of entryItems){
   requireValid(assetDomain.get(item.assetId)===item.dsKey);
   ids.add(item.assetId);
  }
  if(ids.size){
   const {records}=await currentPaperRecords([...ids],signal,head);
   const usages=new Map<string,number>();
   for(const record of records){
    requireValid(record.assertionCatalogKind!=="metadata-only"&&(!record.need.holding||record.need.holding.access==="public"));
    for(const tab of record.need.tabs){
     if(tab.kind!=="table"||tab.label!=="论文用法（本页）")continue;
     for(const row of tab.rows??[]){
      const key=JSON.stringify([record.id,record.dsKey,row[4],row[5]]);
      usages.set(key,(usages.get(key)??0)+1);
     }
    }
   }
   for(const item of entryItems)requireValid(usages.get(JSON.stringify([item.assetId,item.dsKey,item.paperId,item.usageId]))===1);
  }
  return {entry,stamp,entryScopeId};
 }
 async function read(snapshot:Snapshot,request:Action,signal:AbortSignal,prior?:ComparisonProof){
  const {entry,stamp,entryScopeId}=snapshot;
  const {head,entryDigest,entryItems}=entry,{coverageRevision}=stamp;
  const value=await spatial(origin,signal,JSON.stringify({operation:"comparison-geo",...request,entryScopeId,entryDigest,entryItems,head,coverageRevision}),mapToken);
  const base=["entryScopeId","entryDigest","head","coverageRevision","proof","nextCursor"];
  const list=request.action==="list";
  requireValid(onlyFields(value,[...base,...(list?["relations"]:["mode","relationId","relationVersion","endpoints","groups","actions"])])&&
    value.entryScopeId===entryScopeId&&value.entryDigest===entryDigest&&isDeepStrictEqual(value.head,head)&&value.coverageRevision===coverageRevision);
  const {proof,nextCursor}=value;
  requireValid(onlyFields(proof,["purpose","complete","sourceVersion","authorizationRevision","scopeId","expiresAt","total","digest"])&&
   proof.purpose===entry.purpose&&proof.complete===true&&proof.sourceVersion===entry.sourceVersion&&proof.scopeId===entry.scopeId&&
   proof.authorizationRevision===entry.authorizationRevision&&proof.expiresAt===entry.expiresAt&&comparisonTime(proof.expiresAt)&&
   typeof proof.total==="number"&&Number.isSafeInteger(proof.total)&&proof.total>=0&&comparisonHash(proof.digest)&&
   (nextCursor===undefined||comparisonId(nextCursor)&&nextCursor!==request.cursor));
  if(prior&&!isDeepStrictEqual(prior,proof))throw new ComparisonFailure(409);
  const checked=proof as ComparisonProof;
  let result:ComparisonBatch|ComparisonDetail;
  if(list){
   requireValid(comparisonRelations(value.relations)&&(!nextCursor||value.relations.length===50)&&value.relations.length*2<=proof.total);
   result={relations:value.relations,...(nextCursor?{nextCursor}:{})};
  }else{
   const {mode,relationId,relationVersion,endpoints,groups,actions}=value;
   const detail={mode,relationId,relationVersion,endpoints,groups,actions,...(nextCursor?{nextCursor}:{})};
   requireValid(comparisonDetail(detail)&&mode===request.mode&&relationId===request.relationId&&relationVersion===request.relationVersion&&proof.total>=2);
   if(request.memberIds)requireValid(detail.endpoints.every((e,i)=>e.memberId===request.memberIds![i]));
   if(mode==="entry"||request.action==="expand"){
    for(const ep of detail.endpoints)requireValid(entryItems.some(i=>i.assetId===ep.assetId&&i.dsKey===ep.datasetId));
   }
   result=detail;
  }
  const latest=await revision(signal);
  if(latest.coverageRevision!==coverageRevision||!isDeepStrictEqual(latest.head,head))throw new ComparisonFailure(409);
  signal.throwIfAborted();
  requireValid(comparisonTime(entry.expiresAt));
  return {proof:checked,result};
 }
 return {resolve,read};
}
