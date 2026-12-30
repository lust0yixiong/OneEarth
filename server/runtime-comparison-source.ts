import {getResolution,isValidCell} from "h3-js";
import {doiIdentifier} from "../src/domain/paper-record";
import {isDeepStrictEqual} from "node:util";
import {comparisonDetail,comparisonHash,comparisonId,comparisonRelations,comparisonTime,onlyFields,type ComparisonDetail} from "../src/domain/comparison-wire";
import type {ComparisonStudy,ComparisonPair,ComparisonRelation} from "../src/domain/research-object";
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
export type HomeArc={relationId:string;cells:[string,string];uses:[number,number];asset:string};
export type ComparisonBatch={relations:ComparisonRelation[];nextCursor?:string;arcs?:HomeArc[]};
type Action={action:"list"|"home";cursor?:string}|{action:"open"|"expand"|"return"|"read";mode:"entry"|"expanded";relationId:string;relationVersion:string;memberIds?:ComparisonPair;cursor?:string};
type Study=Omit<ComparisonStudy,"memberId">;
type Snapshot={home:boolean;entry:ComparisonEntryResult;stamp:ComparisonStamp;entryScopeId:string};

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
 async function resolve(query:EntryQuery,entryScopeId:string,assetDomain:ReadonlyMap<string,string>|((ids:string[])=>ReadonlyMap<string,string>),paperRevision:string,signal:AbortSignal,expected?:ComparisonStamp):Promise<Snapshot>{
  const {coverageRevision,head}=await revision(signal);
  if(head.revision!==paperRevision||expected&&(coverageRevision!==expected.coverageRevision||!isDeepStrictEqual(head,expected.head)))throw new ComparisonFailure(409);
  const entry=await queryPapers({...query,operation:"comparison-entry",expectedHead:head},signal,entryToken).catch(error=>{
   if(error instanceof DiscoveryA2AError&&(error.status===409||error.status===403||error.status===410))throw new ComparisonFailure(error.status);
   throw new ComparisonFailure(503);
  });
  const {entryItems,...meta}=entry,stamp={...meta,coverageRevision};
  if(expected&&!isDeepStrictEqual(stamp,expected))throw new ComparisonFailure(409);
  const ids=[...new Set(entryItems.map(i=>i.assetId))];
  const assets=typeof assetDomain==="function"?assetDomain(ids):assetDomain;
  for(const item of entryItems)requireValid(assets.get(item.assetId)===item.dsKey);
  const home=query.entryPoint==="home";
  // Discovery has validated every usage in the sealed publication. The
  // home list contains no text. Hydrate only the selected pair on open.
  if(!home)await checkPapers(entryItems,head,signal);
  return {entry,stamp,entryScopeId,home};
 }
 async function checkPapers(entryItems:ComparisonEntryResult["entryItems"],head:ComparisonEntryResult["head"],signal:AbortSignal,
   studies?:Map<string,Study>){
  const ids=new Set(entryItems.map(i=>i.assetId));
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
      if(studies && row.length===7 && row.every(v=>typeof v==="string") &&
        JSON.stringify(tab.columns)===JSON.stringify(["论文","角色与用途","变量","研究背景","论文 ID","文内数据集 ID","论文 DOI"])){
       const [title,usage,variables]=row as string[];
       const doi=doiIdentifier(row[6]);
       if(title.trim() && title.length<=4000 && usage.length<=16000 && variables.length<=8000)
        studies.set(key,{title,usage,variables,...(doi?{doi}:{})});
      }
     }
    }
   }
   for(const item of entryItems)requireValid(usages.get(JSON.stringify([item.assetId,item.dsKey,item.paperId,item.usageId]))===1);
  }

 }
 async function read(snapshot:Snapshot,request:Action,signal:AbortSignal,prior?:ComparisonProof){
  const {entry,stamp,entryScopeId}=snapshot;
  const {head,entryDigest,entryItems}=entry,{coverageRevision}=stamp;
  const withUses=snapshot.home && "mode" in request && request.mode==="entry";
  const value=await spatial(origin,signal,JSON.stringify({operation:"comparison-geo",...request,...(withUses&&{withUses:true}),entryScopeId,entryDigest,entryItems,head,coverageRevision}),mapToken);
  const base=[...(withUses?["uses"]:[]),"entryScopeId","entryDigest","head","coverageRevision","proof","nextCursor"];
  const home=request.action==="home";
  const list=home||request.action==="list";
  requireValid(onlyFields(value,[...base,...(list?home?["relations","arcs"]:["relations"]:["mode","relationId","relationVersion","endpoints","groups","actions"])])&&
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
  let studies:[ComparisonStudy,ComparisonStudy]|undefined;
  let positions:number[]|undefined;
  if(list){
   requireValid(comparisonRelations(value.relations)&&(!nextCursor||value.relations.length===50)&&value.relations.length*2<=proof.total);
   result={relations:value.relations,...(nextCursor?{nextCursor}:{})};
   if(home){
    const arcs=value.arcs,relations=value.relations;
    requireValid(nextCursor===undefined && Array.isArray(arcs) && arcs.length===relations.length);
    const approved=entryItems.map(i=>i.dsKey);
    result.arcs=arcs.map((arc,i)=>{
     requireValid(onlyFields(arc,["relationId","cells","uses"]) && arc.relationId===relations[i].relationId);
     const {cells,uses}=arc;
     requireValid(Array.isArray(cells)&&cells.length===2&&cells[0]!==cells[1]&&
       cells.every(c=>typeof c==="string"&&/^[a-f0-9]{15}$/.test(c)&&isValidCell(c)&&getResolution(c)===2)&&
       Array.isArray(uses)&&uses.length===2&&uses[0]!==uses[1]&&uses.every(u=>Number.isSafeInteger(u)&&u>=0&&u<approved.length)&&
       entryItems[uses[0]].assetId===entryItems[uses[1]].assetId&&doiIdentifier(approved[uses[0]])&&approved[uses[0]]===approved[uses[1]]);
     return {relationId:relations[i].relationId,cells:[cells[0],cells[1]] as [string,string],uses:[uses[0],uses[1]] as [number,number],asset:entryItems[uses[0]].assetId};
    });
   }
  }else{
   requireValid("mode" in request);
   const {mode,relationId,relationVersion,endpoints,groups,actions}=value;
   const detail={mode,relationId,relationVersion,endpoints,groups,actions,...(nextCursor?{nextCursor}:{})};
   requireValid(comparisonDetail(detail)&&mode===request.mode&&relationId===request.relationId&&relationVersion===request.relationVersion&&proof.total>=2);
   if(request.memberIds)requireValid(detail.endpoints.every((e,i)=>e.memberId===request.memberIds![i]));
   if(mode==="entry"||request.action==="expand"){
    for(const ep of detail.endpoints)requireValid(entryItems.some(i=>i.assetId===ep.assetId&&i.dsKey===ep.datasetId));
   }
   if(withUses){
    const uses=value.uses;
    requireValid(Array.isArray(uses)&&uses.length===2&&uses[0]!==uses[1]);
    const table=new Map<string,Study>();
    const selected=detail.endpoints.map((ep,i)=>{
     const item=entryItems[uses[i]];
     requireValid(Number.isSafeInteger(uses[i]) && item && item.assetId===ep.assetId && item.dsKey===ep.datasetId);
     return item;
    });
    positions=uses;
    await checkPapers(selected,head,signal,table);
    const summaries=selected.map((item,i)=>{
     const ep=detail.endpoints[i];
     const record=table.get(JSON.stringify([item.assetId,item.dsKey,item.paperId,item.usageId]));
     return record && {memberId:ep.memberId,...record};
    });
    if(summaries[0] && summaries[1])studies=[summaries[0],summaries[1]];
   }
   result=detail;
  }
  const latest=await revision(signal);
  if(latest.coverageRevision!==coverageRevision||!isDeepStrictEqual(latest.head,head))throw new ComparisonFailure(409);
  signal.throwIfAborted();
  requireValid(comparisonTime(entry.expiresAt));
  return {proof:checked,result,studies,positions};
 }
 return {resolve,read};
}
