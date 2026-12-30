import {createHmac,randomBytes} from "node:crypto";
import {getResolution,isValidCell} from "h3-js";
import {paperId} from "../src/domain/paper-record";
import type {AccessCatalogues,AccessQuery,QueryHighlight,QueryHighlightInput} from "../src/domain/data-access";
import {validGridFilters} from "../src/domain/grid-validation";
import {accountRequest,accountsEnabled} from "./account-ownership";
import {AccessSpatialMappabilityError,accessSpatialMappabilityMaxItems,type HighlightItem,type HighlightRead} from "./access-spatial-client";

const key=randomBytes(32);
const exact=(v:unknown,keys:string[]):v is Record<string,unknown>=>
 !!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).every(name=>keys.includes(name));
const identity=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=200&&!/[\s\x00-\x1f\x7f]/u.test(v);
const hash=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{64}$/u.test(v);

export function validHighlight(v:unknown):v is QueryHighlightInput{
 if(!exact(v,["grid","head","cells","coverageRevision","queryId","domain","allowPartial"])||!hash(v.coverageRevision)||
   v.allowPartial!==undefined&&v.allowPartial!==true||
   v.domain!==undefined&&v.domain!=="section"&&v.domain!=="paper-haina"||
   v.queryId!==undefined&&!hash(v.queryId)||!exact(v.head,["generation","revision"])||
   !identity(v.head.generation)||!identity(v.head.revision)||!exact(v.grid,["system","n","key","label"]))return false;
 const {grid,cells}=v;
 return grid.system==="h3"&&typeof grid.n==="number"&&Number.isInteger(grid.n)&&grid.n>=2&&grid.n<=7&&
  grid.key==="h"+grid.n&&(grid.label===undefined||grid.label==="H3 R"+grid.n)&&
  Array.isArray(cells)&&cells.length>0&&cells.length<=512&&new Set(cells).size===cells.length&&
  cells.every(cell=>typeof cell==="string"&&/^[0-9a-f]{15}$/u.test(cell)&&isValidCell(cell)&&getResolution(cell)===grid.n);
}
export type HighlightSource="paper"|"haina";
type Version={revision:number;catalogues:AccessCatalogues};

export async function queryHighlight(q:AccessQuery,read:HighlightRead|undefined,domain:(source:HighlightSource)=>HighlightItem[]|undefined,
 version:()=>Version,signal:AbortSignal):Promise<QueryHighlight>{
 const h=q.highlight,scope=q.scope;
 if(!read||!validHighlight(h)||h.grid.n!==2||accountsEnabled()||accountRequest.getStore()||
    q.ids!==undefined||q.savedIds!==undefined||q.savedIdentities!==undefined||q.section==="timely"||
    !["","paper","haina"].includes(q.source)||!q.query.trim()||
    scope&&(!exact(scope,["need","type","source","place","period","utcWindow","depth","maxDem"])||!validGridFilters(scope,1)||scope.place||scope.depth||scope.maxDem!==null||
      scope.need!==-1||scope.utcWindow!=null||scope.type!==q.type||scope.source!==q.source))return {state:"unsupported"};
 const both=h.domain==="paper-haina";
 const first=q.section==="clues"?"paper":"haina";
 if(both&&(q.section!=="clues"||q.source!=="")||q.source&&q.source!==first)return {state:"unsupported"};
 const sources:HighlightSource[]=both?["paper","haina"]:[first];
 const start=version(),paper=start.catalogues.paper,secondary=start.catalogues.haina;
 if(first==="paper"){
  if(paper.state!=="ready"||!paper.revision)return {state:"unavailable"};
  if(paper.revision!==h.head.revision)return {state:"expired"};
 }
 // Only an explicit dual-domain query can cross the section boundary.
 // Bind its conditions and snapshot before any batch, excluding page and viewport.
 const normalized=[...new Set(q.query.trim().split(/\s+/u))].sort();
 const binding=createHmac("sha256",key).update(JSON.stringify(["public","query-highlight",q.section,sources,
  normalized,q.type,q.source,q.capability??"",scope?.period??null,start.revision,
  first==="paper"?paper.revision:null,sources.includes("haina")?secondary.revision:null,
  h.head.generation,h.head.revision,h.coverageRevision,h.grid.key]));
 if(h.allowPartial)binding.update("allowPartial");
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(10000)]);
 const stillCurrent=(source:HighlightSource)=>{
  deadline.throwIfAborted();
  const now=version();
  return !accountsEnabled()&&!accountRequest.getStore()&&start.revision===now.revision&&
   (first!=="paper"||now.catalogues.paper.state==="ready"&&now.catalogues.paper.revision===paper.revision)&&
   (!sources.includes("haina")||now.catalogues.haina.revision===secondary.revision)&&
   (source==="paper"||now.catalogues.haina.state==="ready");
 };
 try{
  let queryId:string|undefined;
  for(const source of sources){
   if(source==="haina"&&(secondary.state!=="ready"||!hash(secondary.revision)))return {state:"unavailable"};
   if(!stillCurrent(source))return {state:"expired"};
   const rows=domain(source);
   if(!rows)return {state:"unsupported"};
   const seen=new Set<string>();
   for(const {assetId,datasetId} of rows){
    if(seen.has(assetId)||!datasetId||datasetId.length>1000||/[\x00-\x1f\x7f]/u.test(datasetId)||
     (source==="paper"?!paperId(assetId):!/^haina:[1-9][0-9]*$/u.test(assetId)||datasetId!==assetId||
       !Number.isSafeInteger(Number(assetId.slice(6)))))return {state:"unavailable"};
    if(source===first)binding.update(JSON.stringify([assetId,datasetId]));
    seen.add(assetId);
   }
   if(source===first){
    queryId=binding.digest("hex");
    if(h.queryId!==undefined&&h.queryId!==queryId)return {state:"expired"};
   }
   const hits=new Set<string>();
   let matched=false,partial=false;
   for(let i=0;i===0||i<rows.length;i+=accessSpatialMappabilityMaxItems){
    if(!stillCurrent(source))return {state:"expired"};
    const part=await read(source,h,rows.slice(i,i+accessSpatialMappabilityMaxItems),deadline);
    if(!stillCurrent(source))return {state:"expired"};
    if(source==="haina"&&part.hainaRevision!==secondary.revision)return {state:"expired"};
    if(part.partial!==undefined){
     if(!h.allowPartial||part.partial!==true||!rows.length)return {state:"unavailable"};
     partial=true;
    }
    matched||=part.matched;
    for(const cell of part.cells)hits.add(cell);
   }
   // A gap in one batch is not a verified negative for the whole source.
   // Wait for later batches, but never fall back to Haina on an unknown.
   if(partial&&!matched)return {state:"unavailable"};
   // Even a hit outside this viewport ends the source decision.
   if(queryId&&(matched||source==="haina"||!both))return {state:"ready",queryId,head:h.head,
    coverageRevision:h.coverageRevision,grid:h.grid,hits:h.cells.filter(cell=>hits.has(cell)),
    ...(partial?{partial:true as const}:{})};
  }
 }catch(error){
  signal.throwIfAborted();
  if(error instanceof AccessSpatialMappabilityError){
   if(error.code==="HEAD_MISMATCH")return {state:"expired"};
   if(error.code==="FORBIDDEN")return {state:"unsupported"};
  }
 }
 return {state:"unavailable"};
}
