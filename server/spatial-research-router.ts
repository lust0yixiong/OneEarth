import {guardService,denyService} from "./service-access";
import express from "express";
import type {Coordinate,Selection} from "../src/domain/types";
import {cellAt,emptyFilters} from "../src/domain/spatial";
import {validContext} from "./validation";
import {researchRegions} from "./research-region";
import {trustedPlaceResolver,resolveMapNavigation} from "./place-navigation";
import {parseCoordinates} from "./place-lookup";

function validPick(value:unknown):value is Selection {
  const context={caseId:null,filters:emptyFilters(),gridSystem:"h3",layer:"all",
    camera:{center:[105,25],zoom:1,reason:"网格核验"},citation:null,selection:value};
  return validContext(context)&&!!context.selection&&!context.selection.simulated&&
    cellAt(context.selection.point,context.selection.grid)===context.selection.id;
}

export function matchingRows(selection:Selection,positions:Coordinate[]) {
  const rows:number[]=[];
  for(const [index,[lon,lat]] of positions.entries()){
    if(Number.isFinite(lon)&&Number.isFinite(lat)&&Math.abs(lon)<=180&&Math.abs(lat)<=90&&
       cellAt([lon,lat],selection.grid)===selection.id)rows.push(index);
  }
  return rows;
}

export function spatialResearchRouter(adminBoundaryDir:string) {
  const router=express.Router({strict:true,caseSensitive:true});
  const services={adminBoundaryDir,researchRegionService:researchRegions(adminBoundaryDir)};
  const route="/internal/spatial/research";
  router.post(route,express.json({limit:"2mb",inflate:false}),async(req,res)=>{
    res.set("Cache-Control","no-store");
    const invalid=()=>res.status(400).json({error:"空间查询参数无效。"});
    if(req.originalUrl!==route||!req.is("application/json")||!req.body||typeof req.body!=="object")return invalid();
    const {requestId,operation,label,selection,points}=req.body;
    if(typeof requestId!=="string"||requestId.length!==36)return invalid();
    if(!["place","navigation","region","coordinates","samples"].includes(operation)||
       Object.keys(req.body).some(k=>!["requestId","operation",...(operation==="samples"?["selection","points"]:operation==="region"?["label","selection"]:["label"])].includes(k)))return invalid();
    const permit=guardService(req,res,operation,selection?.id?[selection.id]:[]);
    if(!permit)return;
    const reply=(value:unknown)=>{
      if(signal.aborted||res.destroyed)return;
      try{permit.check();}catch(e){return denyService(res,e);}
      return res.json({requestId,operation,value});
    };
    const stop=new AbortController();
    res.once("close",()=>{if(!res.writableEnded)stop.abort();});
    const signal=AbortSignal.any([stop.signal,AbortSignal.timeout(12000)]);
    if(operation==="samples"){
      if(!validPick(selection)||!Array.isArray(points)||points.length>16384||
         !points.every(point=>Array.isArray(point)&&point.length===2&&point.every(Number.isFinite)))return invalid();
      return reply(matchingRows(selection,points));
    }
    if(typeof label!=="string"||label.length>1200||/[\x00-\x1f]/.test(label))return invalid();
    if(operation==="region"){
      if(selection!==undefined&&!validPick(selection))return invalid();
      return reply(await services.researchRegionService.locate(label,selection));
    }
    if(!label.trim()||selection!==undefined)return invalid();
    if(operation==="coordinates")return reply(parseCoordinates(label));
    if(operation==="place")return reply(await trustedPlaceResolver(services,signal)(label));
    if(operation==="navigation")return reply(await resolveMapNavigation(services,label,signal));
    return invalid();
  });
  return router;
}
