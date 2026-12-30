import express,{type Router,type RequestHandler} from "express";
import {isDeepStrictEqual} from "node:util";
import {getResolution,isValidCell} from "h3-js";
import {accountRequest,accountsEnabled} from "./account-ownership";
import {serviceCall} from "./service-access";
import {queryPapers} from "./discovery-a2a-client";
import {studyRequest} from "./discovery-materials-contract";
import {loopback,readComparisonBody} from "./runtime-comparison-entry";
import {paperId,doiIdentifier} from "../src/domain/paper-record";
import type {AccessCatalogues} from "../src/domain/data-access";

const cell=(s:unknown):s is string=>typeof s==="string"&&/^82[a-f0-9]{13}$/u.test(s)&&isValidCell(s)&&getResolution(s)===2;
const check=(ok:unknown,status=503)=>{if(!ok)throw Object.assign(Error(),{status});};

export function studyDirectoryRoutes(router:Router,origin:string,catalogues:()=>AccessCatalogues){
 const handler:RequestHandler=async(req,res)=>{
  res.set("Cache-Control","no-store");
  const abort=new AbortController();
  res.once("close",()=>abort.abort());
  const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(39000)]);
  try{
   const publicOnly=()=>!accountsEnabled()&&!accountRequest.getStore()&&!res.locals.accountPrincipal&&!req.get("x-oneearth-workspace")&&!req.get("authorization");
   check(publicOnly(),403);
   const post=req.method==="POST";
   const writing=post&&req.path.endsWith("/translate");
   const args=post?req.body:req.query;
   if(post)check(req.is("application/json")&&!!req.get("origin")&&new URL(req.get("origin")!).host===req.get("host")&&
    !Object.keys(req.query).length&&args?.mode===(writing?"translate":"match"),403);
   const {mode,key,offset,generation,revision,coverageRevision}=args;
   check(writing===(mode==="translate")&&post===(mode==="match"||mode==="translate"),400);
   const input={operation:"study-index",view:"question-index",expectedHead:{generation,revision},mode,key,offset:Number(offset)};
   if(!studyRequest(input)||Object.keys(args).length!==6||offset!==String(input.offset)||mode==="grid"&&!cell(key)||
      typeof coverageRevision!=="string"||!/^[0-9a-f]{64}$/.test(coverageRevision))throw Object.assign(Error(),{status:400});
   check(loopback(origin));
   const page=await queryPapers(writing?{...input,mode:"question"}:input,signal);
   check(isDeepStrictEqual(page.head,input.expectedHead)&&Date.parse(page.expiresAt)>Date.now(),409);
   const {head,scopeId,authorizationRevision,sourceVersion,expiresAt}=page;
   const items:string[][]=[];
   check(page.groups.length<=60);
   const groups=page.groups.map(group=>{
    check(/^[0-9a-f]{64}$/.test(group.key)&&group.title&&group.original&&group.topic&&group.uses.length<=100);
    if(input.mode==="question"||writing)check(input.key===group.key);
    const uses=group.uses.map(({id,title,doi,usage,variables,paper,year,cell:where,titleZh,usageZh,paperZh})=>{
     check(cell(where)&&paperId(id)&&doiIdentifier(doi)===doi&&(input.mode!=="grid"||where===input.key));
     items.push([id,"doi:"+doi,where]);
     return {id,title,doi,usage,variables,paper,year,cell:where,titleZh,usageZh,paperZh};
    });
    const {fullZh,translationStatus,translationRevision,canTranslate,cardPending}=group;
    return {fullZh,translationStatus,translationRevision,canTranslate,cardPending,title:group.title,original:group.original,topic:group.topic,key:group.key,total:group.total,uses};
   });
   const grant=serviceCall("question-anchors",origin);
   const response=await fetch(new URL("/internal/paper/question-anchors",origin),{method:"POST",redirect:"error",cache:"no-store",signal,
    headers:{authorization:grant.authorization,"Content-Type":"application/json","Accept-Encoding":"identity"},
    body:JSON.stringify({operation:"study-map",generation,revision,coverageRevision,scopeId,authorizationRevision,sourceVersion,expiresAt,items,overview:mode==="home"})});
   if(response.status!==200||response.headers.get("x-oneearth-service")!=="spatial"){
    await response.body?.cancel();check(false,response.status===409?409:response.status===403?403:503);
   }
   const map=await readComparisonBody(response) as {head:typeof head;coverageRevision:string;scopeId:string;expiresAt:string;locations:[string,number][]};
   grant.check();signal.throwIfAborted();
   check(isDeepStrictEqual(map.head,head)&&map.coverageRevision===coverageRevision&&map.scopeId===scopeId&&map.expiresAt===expiresAt&&Date.parse(expiresAt)>Date.now(),409);
   check(Array.isArray(map.locations)&&map.locations.length<=5882&&map.locations.every(([k,n])=>cell(k)&&Number.isSafeInteger(n)&&n>0));
   const counts=new Map(map.locations);
   check(counts.size===map.locations.length&&items.every(([, ,where])=>counts.has(where)));
   const haina=catalogues().haina;
   const hainaOk=haina.state==="ready"&&!!page.hainaRevision&&page.hainaRevision===haina.revision;
   const names=new Map(page.locations?.map(row=>[row.cell,row]));
   const locations=input.mode==="home"?map.locations.map(([key,dois])=>{
    const row=names.get(key);
    return {cell:key,dois,topic:row?.topic??"研究资料",count:row?.count??0,...(hainaOk&&row?.haina!==undefined&&{haina:row.haina})};
   }):undefined;
   check(publicOnly(),403);
   if(writing){
    check(groups.length===1&&groups[0].key===input.key,404);
    const ack=await queryPapers(input,signal);
    check(publicOnly()&&isDeepStrictEqual(ack.head,head)&&ack.scopeId===scopeId&&ack.groups[0]?.key===input.key,409);
    res.status(202).json({key:input.key,state:ack.groups[0].translationStatus});return;
   }
   const leads=hainaOk&&input.mode==="grid"?page.leads?.map(({name,version})=>({name,version})):undefined;
   res.json({head,coverageRevision,expiresAt,groups,total:page.total,locations,leads});
  }catch(e){
   const status=(e as {status?:number})?.status;
   if(!res.destroyed)res.status(status&&[400,403,404,409,410].includes(status)?status:503).json({error:"研究问题与位置暂时无法核对。"});
  }
 };
 router.get("/api/research/directory",handler);
 router.post("/api/research/directory/match",express.json({limit:"3kb"}),handler);
 router.post("/api/research/directory/translate",express.json({limit:"2kb"}),handler);
}
