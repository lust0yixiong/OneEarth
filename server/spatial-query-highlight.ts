import type {RequestHandler} from "express";
import {setImmediate} from "node:timers/promises";
import {getNumCells, getResolution, isValidCell} from "h3-js";
import {paperId} from "../src/domain/paper-record";
import {publicMapStatus, type MapHead} from "./coverage-map-access";
import type {coveragePublication} from "./coverage-publication";
import {grantCurrent} from "./spatial-grant-sync";
import type {GrantFailure} from "./spatial-grant-index";

type Source = "paper" | "haina";
type Identity = {assetId:string; datasetId:string};
const maxCenters = getNumCells(2);
type HighlightQuery = {
  operation:"query-highlight";
  source:Source;
  head:MapHead;
  coverageRevision:string;
  grid:{system:"h3"; n:number; key:string; label?:string};
  cells:string[];
  items:Identity[];
  allowPartial?:true;
};

// Only a trusted publisher can bind the entire authorized domain to a head.
// In particular a Haina ID alone does not bind its catalogue version to that head.
export type HighlightProjection = {
  purpose:"query-highlight";
  source:Source;
  head:MapHead;
  coverageRevision:string;
  sourceVersion:string;
  authorizationRevision:string;
  expiresAt:string;
  scopeId:string;
  hainaRevision?:string;
  complete:true;
  precision:"h3-r2";
  lookup(assetId:string,datasetId:string):{
    assetId:string; datasetId:string; evidenceRef:string;
    basis:"study-center"|"public-catalogue"; cells:readonly string[];
  } | "denied" | null;
};

export type HighlightPublication = ReturnType<typeof coveragePublication> & {
  queryHighlight?(source:Source): HighlightProjection | GrantFailure;
};

function exact(value:unknown, fields:readonly string[]):value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value) &&
    Object.keys(value).length===fields.length && fields.every(k=>Object.hasOwn(value,k));
}
function text(value:unknown, limit=1200):value is string {
  return typeof value==="string" && !!value && value.length<=limit && value.trim()===value &&
    !/[\u0000-\u001f\u007f]/u.test(value);
}
function cellAtLevel(cell:unknown, level:number):cell is string {
  return typeof cell==="string" && /^[0-9a-f]{15}$/u.test(cell) && isValidCell(cell) && getResolution(cell)===level;
}
function validQuery(value:unknown, maxItems:number):value is HighlightQuery {
  const fields=["operation","source","head","coverageRevision","grid","cells","items"];
  if (!exact(value,fields) && !(exact(value,[...fields,"allowPartial"]) && value.allowPartial===true)) return false;
  const {operation,source,head,coverageRevision,grid,cells,items}=value;
  if (operation!=="query-highlight" || (source!=="paper" && source!=="haina") ||
      !exact(head,["generation","revision"]) || !text(head.generation) || !text(head.revision) ||
      /\s/u.test(head.generation) || /\s/u.test(head.revision) ||
      typeof coverageRevision!=="string" || !/^[0-9a-f]{64}$/u.test(coverageRevision) ||
      !(exact(grid,["system","n","key"]) || exact(grid,["system","n","key","label"])) ||
      grid.system!=="h3" || typeof grid.n!=="number" || !Number.isInteger(grid.n) || grid.n<2 || grid.n>7 ||
      grid.key!=="h"+grid.n || (grid.label!==undefined && grid.label!=="H3 R"+grid.n)) return false;
  const level=grid.n;
  if (!Array.isArray(cells) || !cells.length || cells.length>512 || new Set(cells).size!==cells.length ||
      !cells.every(id=>cellAtLevel(id,level)) || !Array.isArray(items) || items.length>maxItems) return false;
  const ids=new Set<string>();
  return items.every(item=>{
    if (!exact(item,["assetId","datasetId"]) || !text(item.assetId,512) ||
        !text(item.datasetId,1000) || ids.has(item.assetId)) return false;
    ids.add(item.assetId);
    return source==="paper" ? paperId(item.assetId) :
      item.assetId===item.datasetId && /^haina:[1-9]\d*$/u.test(item.assetId) &&
        Number.isSafeInteger(Number(item.assetId.slice(6)));
  });
}

function resolveProjection(publication:HighlightPublication, query:HighlightQuery) {
  const {source}=query;
  const projection=publication.queryHighlight?.(source);
  if (projection==="denied") return 403;
  if (projection==="expired") return 409;
  if (!projection || projection.complete!==true || projection.purpose!=="query-highlight" ||
      !grantCurrent(projection.expiresAt) || !text(projection.scopeId) ||
      (source==="haina" && !/^[a-f0-9]{64}$/u.test(projection.hainaRevision??"")) ||
      projection.source!==source || !text(projection.sourceVersion) || !text(projection.authorizationRevision))
    return 503;
  if (projection.precision!=="h3-r2") return 422;
  if (projection.head.generation!==query.head.generation || projection.head.revision!==query.head.revision ||
      projection.coverageRevision!==query.coverageRevision) return 409;
  return projection;
}

/** Evaluate one exact identity batch. Only the runtime can decide fallback after
 * completing all batches of a query. Never derive membership from a coordinate. */
export function queryHighlightHandler(publication:HighlightPublication, maxItems:number):RequestHandler {
  return async (req,res)=>{
    const reject=(status:number)=>res.status(status).json({error:"查询高亮不可用。"});
    const query:unknown=req.body;
    if (!validQuery(query,maxItems)) return reject(400);
    const {head,coverageRevision,grid,cells,source,items}=query;
    if (grid.n!==2) return reject(422);
    const revision=publication.revision();
    if (!revision) return reject(503);
    if (revision!==coverageRevision) return reject(409);
    const status=publicMapStatus(head,revision,publication.watermark());
    if (status!=="current") return reject(status==="expired"?409:503);
    // The runtime selects one source per batch. An empty batch still needs
    // that source's independent authorization and the common publication head.
    const projection=resolveProjection(publication,query);
    if (typeof projection==="number") return reject(projection);
    const {sourceVersion,authorizationRevision,scopeId,hainaRevision,expiresAt}=projection;
    const view=new Set(cells), hits=new Set<string>();
    let matched=false,partial=false;
    let visited=0;
    for (const {assetId,datasetId} of items) {
      if (res.destroyed || req.aborted) return;
      if (source==="paper" && !publication.isPublishedPaper(assetId,datasetId)) return reject(409);
      const record=projection.lookup(assetId,datasetId);
      if (record==="denied") return reject(403);
      // Only an absent pair in a complete, current grant can be skipped.
      // An explicit empty cells array is still a verified negative.
      if (record===null && query.allowPartial) {
        partial=true;
        continue;
      }
      if (!record || record.assetId!==assetId || record.datasetId!==datasetId || !text(record.evidenceRef) ||
          record.basis!==(source==="paper"?"study-center":"public-catalogue") ||
          !Array.isArray(record.cells) || record.cells.length>maxCenters)
        return reject(503);
      for (const id of record.cells) {
        if (++visited%4096===0) {
          await setImmediate();
          if (res.destroyed || req.aborted) return;
        }
        if (!cellAtLevel(id,2)) return reject(503);
        matched=true;
        if (view.has(id)) hits.add(id);
      }
    }
    if (res.destroyed || req.aborted) return;
    if (publication.revision()!==coverageRevision || publication.generation()!==head.generation) return reject(409);
    if (publicMapStatus(head,coverageRevision,publication.watermark())!=="current") return reject(503);
    const current=resolveProjection(publication,query);
    if (typeof current==="number") return reject(current);
    if (current.authorizationRevision!==authorizationRevision || current.scopeId!==scopeId ||
        current.expiresAt!==expiresAt || current.hainaRevision!==hainaRevision ||
        current.sourceVersion!==sourceVersion) return reject(409);
    if (source==="haina") res.set("X-OneEarth-Haina-Revision",hainaRevision!);
    return res.json({head,coverageRevision,matched,cells:cells.filter(id=>hits.has(id)),...(partial?{partial:true}:{})});
  };
}
