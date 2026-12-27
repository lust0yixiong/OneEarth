import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {getResolution,isValidCell} from "h3-js";
import {request} from "node:http";
import {runtimeAudit,runtimeRequestHeaders} from "./runtime-request";
import express,{type Router} from "express";
import {isBoundCoverageSummary} from "../src/domain/coverage-attachment";
import {doiIdentifier,paperId} from "../src/domain/paper-record";
import {gridSpec} from "../src/domain/spatial";
import {accountsEnabled,accountRequest} from "./account-ownership";
import {coverageResponseWatermark} from "./coverage-freshness";
import {spatialProxy} from "./spatial-proxy";

const intensityFields=["id","revision","grid","cells","doiHead","includeStudyIntensity","year","singleYear"];
const fields=["id","revision","grid","cells","includeProducts","includeReferences","requireSelection","includeDatasetDois","doiHead"];
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==="object"&&!Array.isArray(value);
const only=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).every(key=>keys.includes(key));
const text=(v:unknown):v is string=>typeof v==="string"&&v.length>0&&v.length<=1200&&!/[\s\x00-\x1f\x7f]/u.test(v);
const grids=(["h3","s2"] as const).flatMap(system=>[2,3,4,5,6,7].map(band=>gridSpec(system,band)));
const head=(v:unknown):v is {generation:string;revision:string}=>record(v)&&only(v,["generation","revision"])&&text(v.generation)&&text(v.revision);
function publicMapRequest(body:Record<string,unknown>){
 const {grid,cells,revision,id,doiHead,requireSelection,includeProducts,includeReferences}=body;
 if(!head(doiHead)||!text(id)||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(id)||!text(revision)||!/^[a-f0-9]{64}$/u.test(revision)||
  !record(grid)||!only(grid,["system","n","key","label"])||
  !grids.some(g=>g.key===grid.key&&g.n===grid.n&&g.system===grid.system&&(grid.label===undefined||grid.label===g.label))||
  !Array.isArray(cells)||!cells.length||cells.length>512||!cells.every(text)||new Set(cells).size!==cells.length||
  [requireSelection,includeProducts,includeReferences].some(flag=>flag!==undefined&&typeof flag!=="boolean"))return;
 if(body.includeStudyIntensity===true&&(grid.system!=="h3"||grid.n!==2||
  !cells.every(cell=>/^[0-9a-f]{15}$/u.test(cell)&&isValidCell(cell)&&getResolution(cell)===2)||typeof body.year!=="number"||
  !Number.isInteger(body.year)||body.year<2000||body.year>2026||typeof body.singleYear!=="boolean"))return;
 const detail=includeProducts===true||includeReferences===true;
 if(detail&&!(requireSelection===true&&includeProducts===true&&includeReferences===true&&cells.length===1))return;
 return {id,revision,grid,cells,doiHead,detail,requireSelection,year:body.year,singleYear:body.singleYear};
}
type PublicMapRequest=NonNullable<ReturnType<typeof publicMapRequest>>;
function counts(rows:unknown,ready:Set<string>){
 if(!Array.isArray(rows))return;
 const seen=new Map<string,number>();
 for(const row of rows){
  if(!Array.isArray(row)||row.length!==2||!ready.has(row[0])||seen.has(row[0])||!Number.isSafeInteger(row[1])||row[1]<=0)return;
  seen.set(row[0],row[1]);
 }
 return seen;
}
function single(rows:unknown,cell:string){
 if(Array.isArray(rows)&&rows.length===1&&Array.isArray(rows[0])&&rows[0].length===2&&rows[0][0]===cell&&Array.isArray(rows[0][1]))
  return rows[0][1] as unknown[];
}
// Spatial alone computes membership and grants publicMap. Validate the
// release boundary without fetching a second catalogue or deriving a count.
function checkedReply(q:PublicMapRequest,value:unknown){
 if(!record(value)||value.revision!==q.revision||!Array.isArray(value.ready)||
  !value.ready.every(id=>q.cells.includes(id)))return;
 const ready=new Set<string>(value.ready);
 const watermark=coverageResponseWatermark(value.watermark,q.revision);
 const data=value.datasetDois;
 if(ready.size!==value.ready.length||value.pending!==q.cells.length-ready.size||!counts(value.cells,ready)||
  watermark?.freshness!=="current"||watermark.local?.generation!==q.doiHead.generation||
  watermark.local.revision!==q.doiHead.revision||!record(data)||!head(data.head)||
  data.head.generation!==q.doiHead.generation||data.head.revision!==q.doiHead.revision)return;
 const numbers=counts(data.cells,ready);
 if(!numbers)return;
 const cell=q.cells[0],scope=value.scope;
 if(q.requireSelection&&(!isBoundCoverageSummary(scope,cell,String(q.grid.key))||scope.candidateCount!==null||
  scope.metric!=="products"||!["","paper"].includes(scope.filters.source)||
  scope.selection.grid.system!==q.grid.system||scope.selection.grid.n!==q.grid.n))return;
 const base={revision:q.revision,cells:value.cells,ready:value.ready,pending:value.pending,watermark,
  ...(q.requireSelection?{scope}:{}),datasetDois:{head:q.doiHead,cells:data.cells}};
 if(!q.detail||!ready.has(cell)){
  if([data.members,data.references,value.members,value.references,value.sourceIds].some(v=>v!==undefined&&(!Array.isArray(v)||v.length)))return;
  return base;
 }
 const members=single(data.members,cell),refs=single(data.references,cell);
 if(!members||!refs||members.length!==(numbers.get(cell)??0)||new Set(members).size!==members.length||
  refs.length!==members.length||members.some(doi=>typeof doi!=="string"||doiIdentifier(doi)!==doi))return;
 const names=new Set(members),ids=new Set<string>();
 for(const row of refs){
  if(!Array.isArray(row)||row.length!==2||!names.delete(row[0])||!Array.isArray(row[1])||!row[1].length)return;
  for(const id of row[1]){
   if(typeof id!=="string"||!paperId(id)||ids.has(id))return;
   ids.add(id);
  }
 }
 // Product totals remain independent. Only the DOI branch carries the
 // verified map sources here. Other product details use the original request.
 return {...base,datasetDois:{...base.datasetDois,members:data.members,references:data.references}};
}

const emptyDigest=createHash("sha256").digest("hex");
const grantRef=(value:unknown)=>typeof value==="string"&&/^[a-z0-9][a-z0-9_.:-]{0,199}$/iu.test(value);
function validProof(proof:unknown){
 if(!record(proof)||!only(proof,["purpose","sourceVersion","authorizationRevision","scopeId","complete","expiresAt","relationCount","relationDigest"])||
  proof.purpose!=="study-center-intensity"||proof.complete!==true||!grantRef(proof.sourceVersion)||!grantRef(proof.authorizationRevision)||
  !grantRef(proof.scopeId)||typeof proof.relationCount!=="number"||!Number.isSafeInteger(proof.relationCount)||proof.relationCount<0||
  typeof proof.relationDigest!=="string"||!/^[a-f0-9]{64}$/u.test(proof.relationDigest)||
  (proof.relationCount===0)!==(proof.relationDigest===emptyDigest))return false;
 const stamp=proof.expiresAt;
 if(typeof stamp!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/u.test(stamp))return false;
 const time=Date.parse(stamp);
 return time>Date.now()&&new Date(time).toISOString().slice(0,19)===stamp.slice(0,19);
}
function studyScope(value:unknown,q:PublicMapRequest){
 if(!record(value)||!only(value,["filters","selection","caseId","layer","metric","candidateCount","candidateIdentity"])||
  value.caseId!==null||value.layer!=="all"||value.metric!=="products"||value.candidateCount!==null||value.candidateIdentity!==null)return false;
 const f=value.filters;
 if(!record(f)||!only(f,["need","type","source","place","period","utcWindow","depth","maxDem"])||
  f.need!==-1||f.type!==""||f.source!==""||f.place!==""||f.period!==null||f.utcWindow!=null||f.depth!==null||f.maxDem!==null)return false;
 if(value.selection===null)return true;
 return q.cells.length===1&&isBoundCoverageSummary(value,q.cells[0],String(q.grid.key))&&
  only(value.selection,["id","grid","point"])&&isDeepStrictEqual(value.selection.grid,gridSpec("h3",2));
}
// Verify the disclosed aggregate, never fetch or rebuild the underlying relations here.
function checkedStudyReply(q:PublicMapRequest,value:unknown){
 if(!record(value)||!only(value,["revision","scope","watermark","ready","pending","studyIntensity","proof"])||
  value.revision!==q.revision||!studyScope(value.scope,q)||value.pending!==0||
  !Array.isArray(value.ready)||!isDeepStrictEqual(value.ready,q.cells)||!record(value.proof)||!validProof(value.proof))return;
 const watermark=coverageResponseWatermark(value.watermark,q.revision),data=value.studyIntensity;
 if(watermark?.freshness!=="current"||!isDeepStrictEqual(watermark,value.watermark)||
  watermark.local?.generation!==q.doiHead.generation||watermark.local.revision!==q.doiHead.revision||
  !record(data)||!only(data,["head","year","singleYear","cells"])||!isDeepStrictEqual(data.head,q.doiHead)||
  data.year!==q.year||data.singleYear!==q.singleYear||!Array.isArray(data.cells)||data.cells.length!==q.cells.length)return;
 const cumulative=q.singleYear===false&&q.year!==2026;
 for(const [i,row] of data.cells.entries()){
  if(!Array.isArray(row)||row.length!==3||row[0]!==q.cells[i])return;
  const [,intensity,band]=row;
  if(!Number.isFinite(intensity)||intensity<0||!Number.isInteger(band))return;
  const rounded=Math.round(intensity*10000)/10000;
  // Earlier cumulative slots add up to 26 already-rounded annual values.
  if(!Number.isSafeInteger(Math.round(intensity*10000))||
    Math.abs(intensity-rounded)>(cumulative?32*Number.EPSILON*intensity:0))return;
  const expected=intensity===0?-1:Math.min(71,Math.round(71*Math.log1p(1.8*intensity)/Math.log(65)));
  if(band!==expected||intensity>0&&value.proof.relationCount===0)return;
 }
 return {revision:q.revision,scope:value.scope,watermark,ready:q.cells,pending:0,studyIntensity:data};
}

function readPublicMapCells(study:boolean,origin:string,body:string,token:string,requestId:string,signal:AbortSignal){
 const url=new URL(origin);
 if(url.protocol!=="http:"||url.hostname!=="127.0.0.1"||url.origin!==origin||!url.port)throw Error("invalid spatial origin");
 return new Promise<{status:number;value?:unknown}>((resolve,reject)=>{
  const upstream=request(new URL("/api/coverage/cells",url),{method:"POST",signal,headers:{
   "Content-Type":"application/json","Content-Length":Buffer.byteLength(body),Authorization:"Bearer "+token,
   "X-OneEarth-Map-Purpose":study?"study-center-intensity":"public-map","X-OneEarth-Request-Id":requestId,
  }},response=>{
   response.on("error",reject);
   const status=response.statusCode??503;
   if(response.headers["x-oneearth-service"]!=="spatial"||!response.headers["cache-control"]?.split(",").some(s=>s.trim()==="no-store")||
    response.headers["content-type"]?.split(";")[0]!=="application/json"){
    response.destroy();reject(Error("invalid spatial response"));return;
   }
   if(status!==200&&status!==503){response.resume();resolve({status});return;}
   const chunks:Buffer[]=[];let size=0;
   response.on("data",(chunk:Buffer)=>{
    size+=chunk.length;
    if(size>8*1024*1024){response.destroy();reject(Error("oversized spatial response"));return;}
    chunks.push(chunk);
   });
   response.once("end",()=>{
    try{resolve({status,value:JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks)))});}
    catch{reject(Error("invalid spatial JSON"));}
   });
  });
  upstream.once("error",reject);
  upstream.end(body);
 });
}

export function runtimeCoverageCells(router:Router,origin:string,token?:string){
 const product=spatialProxy(origin,{jsonBody:true});
 router.post("/api/coverage/cells",express.json({limit:"2mb"}),async(req,res,next)=>{
  res.set("Cache-Control","no-store");
  const body:unknown=req.body;
  const study=record(body)&&body.includeStudyIntensity===true;
  if(!record(body)||!only(body,study?intensityFields:fields)||Object.keys(req.query).length||
   req.get("authorization")!==undefined||req.get("x-oneearth-map-purpose")!==undefined||
   req.get("x-oneearth-spatial-map-token")!==undefined||req.get("x-oneearth-discovery-projection-token")!==undefined||
   req.get("x-oneearth-haina-revision")!==undefined){
   res.status(400).json({error:"覆盖查询参数无效。"});return;
  }
  if(!study&&(body.includeDatasetDois===undefined||body.includeDatasetDois===false)&&body.doiHead===undefined){
   product(req,res,next);return;
  }
  const q=(study||body.includeDatasetDois===true)&&publicMapRequest(body);
  if(!q){res.status(400).json({error:"公开地图查询条件无效。"});return;}
  const unavailable=()=>res.status(503).json({code:"coverage_unavailable",error:"公开地图用途或服务身份暂时无法核对。"});
  if(accountsEnabled()||accountRequest.getStore()||res.locals.accountPrincipal||req.get("x-oneearth-workspace")||
   !token||!/^[-A-Za-z0-9._~+/]{32,512}={0,2}$/u.test(token)){unavailable();return;}
  const id=runtimeRequestHeaders()["X-OneEarth-Request-Id"],controller=new AbortController();
  res.set("X-OneEarth-Request-Id",id);
  res.once("close",()=>controller.abort());
  try{
   const result=await readPublicMapCells(study,origin,JSON.stringify(body),token,id,AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]));
   if(controller.signal.aborted)return;
   res.set("X-OneEarth-Service","spatial");
   runtimeAudit("spatial",{requestId:id,metric:study?"intensity":"doi",status:result.status});
   if(result.status===409||result.status===410){
    res.status(result.status).json({code:result.status===410?"coverage_scope_expired":"coverage_revision_changed",error:"覆盖版本已变化，请重新确认。"});return;
   }
   if(result.status===403){res.status(403).json({error:"公开地图查询未获准。"});return;}
   if(result.status===400){res.status(400).json({error:"公开地图查询参数无效。"});return;}
   if(result.status===503){
    const value=result.value;
    const mark=record(value)&&coverageResponseWatermark(value.watermark,q.revision);
    const pinned=!!mark&&mark.freshness==="current"&&mark.local?.generation===q.doiHead.generation&&mark.local.revision===q.doiHead.revision;
    runtimeAudit("map-unavailable",{metric:study?"intensity":"doi",status:503,pinned});
    res.status(503).json({code:"coverage_unavailable",error:"时空服务暂时无法核实该指标。",...(pinned?{watermark:mark}:{})});return;
   }
   const valid=result.status===200&&(study?checkedStudyReply(q,result.value):checkedReply(q,result.value));
   if(!valid||accountsEnabled()||accountRequest.getStore()||res.locals.accountPrincipal||res.destroyed){unavailable();return;}
   runtimeAudit("public-map",{requestId:id,status:200,ready:valid.ready.length,pending:Number(valid.pending)});
   res.json(valid);
  }catch{
   if(!controller.signal.aborted){
    runtimeAudit("map-transport",{metric:study?"intensity":"doi",status:502});
    res.status(502).json({error:"时空服务未返回有效回执。"});
   }
  }
 });
}
