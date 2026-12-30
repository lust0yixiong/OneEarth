import {validFitRequest, type FitRequest} from "../src/domain/spatial-fit";
import {cellAt} from "../src/domain/grid-input";
import {matchRegisteredSpace} from "./spatial-fit";
import {guardService,denyService} from "./service-access";
import express from "express";
import {assetById} from "../src/domain/datasets";
import {hainaSpace} from "../src/domain/haina-space";
import {canMapAsset} from "../src/domain/results";
import {paperId} from "../src/domain/paper-record";
import {questionMapMember} from "./question-spatial-anchors";
import {mapServiceCaller} from "./coverage-map-access";
import {queryHighlightHandler, type HighlightPublication} from "./spatial-query-highlight";
import {comparisonHandler, type ComparisonPublication} from "./spatial-comparison";
import {validFootprint} from "./spatial-observation-contract";
import type {PaperMapEntry} from "./paper-projection-contract";

export const mappabilityPath = "/internal/spatial/mappability";
export const spatialMappabilityMaxItems = 256;
export const spatialMappabilityMaxBytes = 2 * 1024 * 1024;

export interface MappabilityHead {
  generation: string;
  revision: string;
}

export interface MappabilityItem {
  key: string;
  assetId: string;
  datasetId: string;
  hainaName?: string;
  footprint?: unknown;
}

export interface MappabilityRequest {
  fit?:FitRequest;
  head?: MappabilityHead;
  items: readonly MappabilityItem[];
}


function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const found = Object.keys(value);
  return found.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function hasControl(value: string): boolean {
  return /[\u0000-\u001f\u007f]/.test(value);
}

function validText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim().length > 0 && !hasControl(value);
}

function validIdentity(value: unknown): value is string {
  return validText(value) && value === value.trim();
}

function validBoundedText(value: unknown, limit: number): value is string {
  return validText(value) && value.length <= limit;
}


type ParsedRequest =
  | { ok: true; request: MappabilityRequest }
  | { ok: false; status: 400 | 413 };

function parseMappabilityRequest(value: unknown): ParsedRequest {
  if (!isRecord(value)) return { ok: false, status: 400 };
  const keys = Object.keys(value);
  if (!keys.every(key => key === "items" || key === "head" || key === "fit") || !Object.hasOwn(value, "items")) {
    return { ok: false, status: 400 };
  }
  const fit=value.fit;
  if(fit!==undefined && (!validFitRequest(fit)||cellAt(fit.selection.point,fit.selection.grid)!==fit.selection.id))
    return {ok:false,status:400};
  let head: MappabilityHead | undefined;
  if (Object.hasOwn(value, "head")) {
    const rawHead = value.head;
    if (!isRecord(rawHead) || !exactKeys(rawHead, ["generation", "revision"]) ||
        !validIdentity(rawHead.generation) || !validIdentity(rawHead.revision)) {
      return { ok: false, status: 400 };
    }
    head = { generation: rawHead.generation, revision: rawHead.revision };
  }
  if (!Array.isArray(value.items)) return { ok: false, status: 400 };
  if (value.items.length > spatialMappabilityMaxItems) return { ok: false, status: 400 };
  const seen = new Set<string>();
  const items: MappabilityItem[] = [];
  for (const rawItem of value.items) {
    if (!isRecord(rawItem) || !Object.keys(rawItem).every(field=>["key","assetId","datasetId","hainaName","footprint"].includes(field)) ||
        !validBoundedText(rawItem.key, 2000) || seen.has(rawItem.key) ||
        !validBoundedText(rawItem.assetId, 512) || !validBoundedText(rawItem.datasetId, 1000)) {
      return { ok: false, status: 400 };
    }
    seen.add(rawItem.key);
    const {key,assetId,datasetId,hainaName,footprint}=rawItem;
    if(hainaName!==undefined && (!assetId.startsWith("haina:")||typeof hainaName!=="string"||hainaName.length>2400))
      return {ok:false,status:400};
    if(footprint!==undefined && !assetId.startsWith("constellation:"))return {ok:false,status:400};
    items.push({key,assetId,datasetId,hainaName,footprint});
  }
  if(fit && items.length>60)return {ok:false,status:400};
  return { ok: true, request: { ...(fit ? {fit}:{}), ...(head ? { head } : {}), items } };
}


function mappable(item:MappabilityItem,published:ReadonlyMap<string,PaperMapEntry>):boolean|null{
  const {assetId,datasetId}=item;
  if(paperId(assetId)){
    const row=published.get(datasetId);
    if(!row?.published||row.id!==assetId||row.dsKey!==datasetId)return null;
    if(row.profile.spatial!=="coverage")return false;
    const member=questionMapMember(row);
    return !!member.points.length||!!member.profile.area||member.profile.extent==="world";
  }
  if(assetId.startsWith("haina:")){
    const id=Number(assetId.slice(6));
    if(!Number.isSafeInteger(id)||id<=0||assetId!==datasetId||!item.hainaName)return null;
    const area=hainaSpace(id,item.hainaName);
    return !!area.area||area.extent==="world";
  }
  if(assetId.startsWith("constellation:")){
    return /^constellation:[0-9a-f]{64}$/.test(assetId)&&validFootprint(item.footprint)?true:null;
  }
  const asset=assetById.get(assetId);
  if(!asset||asset.datasetId!==datasetId||asset.origins.includes("paper"))return null;
  return !!asset.profile?.area||asset.profile?.extent==="world"||canMapAsset(asset);
}

export function spatialAccessMappabilityRouter(publication:HighlightPublication & ComparisonPublication, mapToken?:string){
  const router=express.Router({strict:true,caseSensitive:true});
  const authenticate=mapServiceCaller(mapToken,mappabilityPath,"query-highlight");
  const highlight=queryHighlightHandler(publication,spatialMappabilityMaxItems);
  const authenticateComparison=mapServiceCaller(mapToken,mappabilityPath,"comparison-geo");
  const compare=comparisonHandler(publication);
  router.post(mappabilityPath,(req,res,next)=>{
    res.set("Cache-Control","no-store");
    if(req.originalUrl!==mappabilityPath||!req.is("application/json"))return res.sendStatus(400);
    next();
  },express.json({limit:spatialMappabilityMaxBytes,inflate:false}),(req,res,next)=>{
    const purpose=req.get("x-oneearth-map-purpose");
    if (req.body?.operation==="comparison-geo") return authenticateComparison(req,res,next);
    if (req.body?.operation==="query-highlight") return authenticate(req,res,next);
    if (purpose!==undefined)return res.sendStatus(403);
    if (req.body && Object.hasOwn(req.body,"operation"))return res.sendStatus(400);
    const parsed=parseMappabilityRequest(req.body);
    if(!parsed.ok)return res.sendStatus(parsed.status);
    const {fit}=parsed.request;
    const resources=parsed.request.items.flatMap(i=>[i.assetId,i.datasetId]);
    if(fit)resources.push(fit.selection.id);
    const permit=guardService(req,res,"mappability",resources);
    if(!permit)return;
    const expected=parsed.request.head??publication.head();
    if(!expected)return res.sendStatus(503);
    const state=publication.anchorPublication(expected);
    if(state.state!=="ready")return res.sendStatus(state.state==="mismatch"?409:503);
    if(fit && fit.coverageRevision!==publication.revision())return res.sendStatus(409);
    const items=parsed.request.items.map(item=>({
      key:item.key,mappable:mappable(item,state.published),
      ...(fit?{space:matchRegisteredSpace(item,fit,state.published,publication.publicMapKeys())}:{})
    }));
    if(fit && fit.coverageRevision!==publication.revision())return res.sendStatus(409);
    try{permit.check();}catch(error){return denyService(res,error);}
    res.json({head:state.head,items,...(fit?{coverageRevision:fit.coverageRevision,cellId:fit.selection.id}:{})});
  },(req,res,next)=>req.body?.operation==="comparison-geo"?compare(req,res,next):highlight(req,res,next));
  router.all(mappabilityPath,(_req,res)=>res.set("Allow","POST").sendStatus(405));
  router.use(mappabilityPath,((error,_req,res,_next)=>{
    if (res.destroyed) return;
    const status=error?.type==="entity.too.large"?413:error?.type==="entity.parse.failed"?400:503;
    res.status(status).json({error:"空间请求未完成。"});
  }) as express.ErrorRequestHandler);
  return router;
}
