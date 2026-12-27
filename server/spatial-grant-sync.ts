import {isDeepStrictEqual} from "node:util";
import {getNumCells, getResolution, isValidCell} from "h3-js";
import {paperId, doiIdentifier} from "../src/domain/paper-record";
import {comparisonKey} from "./spatial-comparison-index";
import {
  paperProjectionPageLimit, spatialGrantDigest, type SpatialGrantBinding, type SpatialGrantMetadata,
  type SpatialGrantResult, type SpatialGrantRow, type SpatialStudyRow, type SpatialHighlightRow, type SpatialComparisonRow,
} from "./paper-projection-contract";
import {ProjectionGenerationChanged, type GrantQuery} from "./spatial-paper-sync";

// Metadata restored without proof of an empty final page is not a verified cache entry.
const provenEmpty=new WeakSet<SpatialGrantMetadata>();
function requireGrant(condition: unknown): asserts condition {
  if (!condition) throw Error("Invalid or incomplete spatial grant");
}
function exact(value:unknown, keys:string[]):value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value) &&
    Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
}
const text=(value:unknown):value is string=>typeof value==="string" && value.length>0 &&
  value.trim()===value && !/[\u0000-\u001f\u007f]/u.test(value);
const hash=(v:unknown)=>typeof v==="string" && /^[a-f0-9]{64}$/u.test(v);
export function grantCurrent(until:unknown):until is string {
  if (typeof until!=="string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/u.test(until)) return false;
  const t=Date.parse(until);
  return t>Date.now() && new Date(t).toISOString().slice(0,19)===until.slice(0,19);
}

function validateEnvelope(raw:unknown, binding:SpatialGrantBinding, operation:"head"|"page"):asserts raw is SpatialGrantResult {
  const keys=["operation","head","purpose","source","sourceVersion","authorizationRevision","scopeId",
    "audience","precision","complete","expiresAt","total","digest"];
  if (binding.source==="haina") keys.push("hainaRevision");
  if (operation==="page") keys.push("rows","nextCursor");
  requireGrant(exact(raw,keys) && raw.operation===operation && exact(raw.head,["generation","revision"]) &&
    text(raw.head.generation) && text(raw.head.revision) &&
    raw.source===binding.source && raw.purpose===binding.purpose && text(raw.scopeId) &&
    text(raw.sourceVersion) && text(raw.authorizationRevision) &&
    raw.complete===true && raw.audience==="public" && raw.precision==="h3-r2" && grantCurrent(raw.expiresAt) &&
    Number.isSafeInteger(raw.total) && Number(raw.total)>=0 && hash(raw.digest) &&
    (raw.source!=="haina" || hash(raw.hainaRevision)));
  if (!isDeepStrictEqual(raw.head,binding.head)) throw new ProjectionGenerationChanged();
}

type Published = (id:string, dataset:string)=>boolean;
function studyKey(row:unknown, published:Published) {
  requireGrant(exact(row,["sourceRef","assetId","dsKey","publicationYear","studyBounds"]) &&
    text(row.sourceRef) && text(row.assetId) && paperId(row.assetId) && text(row.dsKey) &&
    row.dsKey.startsWith("doi:") && doiIdentifier(row.dsKey)===row.dsKey.slice(4).toLowerCase() &&
    published(row.assetId,row.dsKey) && Number.isInteger(row.publicationYear) &&
    Number(row.publicationYear)>=2000 && Number(row.publicationYear)<=2026 &&
    Array.isArray(row.studyBounds) && row.studyBounds.length===4 && row.studyBounds.every(Number.isFinite));
  const [w,s,e,n]=row.studyBounds;
  requireGrant(w>=-180 && w<=e && e<=180 && s>=-90 && s<=n && n<=90);
  return row.sourceRef;
}
function highlightKey(row:unknown, haina:boolean, published:Published) {
  requireGrant(exact(row,["assetId","datasetId","evidenceRef","basis","cells"]) &&
    text(row.assetId) && text(row.datasetId) && text(row.evidenceRef) &&
    Array.isArray(row.cells) && row.cells.length<=getNumCells(2));
  if (haina) {
    requireGrant(row.basis==="public-catalogue" && row.assetId===row.datasetId &&
      /^haina:[1-9]\d*$/u.test(row.assetId) && Number.isSafeInteger(Number(row.assetId.slice(6))));
  } else {
    requireGrant(row.basis==="study-center" && paperId(row.assetId) && published(row.assetId,row.datasetId));
  }
  let last="";
  for (const id of row.cells) {
    requireGrant(typeof id==="string" && id>last && /^[a-f0-9]{15}$/u.test(id) && isValidCell(id) && getResolution(id)===2);
    last=id;
  }
  return JSON.stringify([row.assetId,row.datasetId]);
}

export type VerifiedRows =
  | {kind:"study"; metadata:SpatialGrantMetadata; rows:SpatialStudyRow[]}
  | {kind:"comparison"; metadata:SpatialGrantMetadata; rows:SpatialComparisonRow[]}
  | {kind:"highlight"; metadata:SpatialGrantMetadata; rows:SpatialHighlightRow[]};

/** The cursor is opaque. Completeness comes from ordered bytes, unique row
 * identities, a terminal page, and the same grant head before and after. */
export async function readSpatialGrant(binding:SpatialGrantBinding, query:GrantQuery, published:Published,
  signal:AbortSignal, previous?:SpatialGrantMetadata):Promise<VerifiedRows | "unchanged"> {
  const study=binding.purpose==="study-center-intensity";
  const comparison=binding.purpose==="comparison-geo";
  requireGrant(binding.purpose==="query-highlight" || ((study || comparison) && binding.source==="paper"));
  async function head() {
    signal.throwIfAborted();
    const value=await query({...binding,operation:"head"},signal);
    signal.throwIfAborted();
    validateEnvelope(value,binding,"head");
    const {operation,...metadata}=value;
    return metadata;
  }
  const metadata=await head();
  // Cache only a previously verified complete set. A head never grants a
  // different set of rows under the same generation and publication revision.
  if (previous) {
    if (!isDeepStrictEqual(metadata,previous)) throw new ProjectionGenerationChanged();
    if (metadata.total!==0 || provenEmpty.has(previous)) return "unchanged";
  }
  const rows:SpatialGrantRow[]=[];
  const seen=new Set<string>(), cursors=new Set<string>();
  let cursor="";
  do {
    signal.throwIfAborted();
    requireGrant(!cursors.has(cursor));
    cursors.add(cursor);
    const raw=await query({...binding,operation:"page",cursor,limit:paperProjectionPageLimit},signal);
    signal.throwIfAborted();
    validateEnvelope(raw,binding,"page");
    requireGrant(raw.operation==="page");
    const {operation,rows:batch,nextCursor,...page}=raw;
    requireGrant(isDeepStrictEqual(page,metadata) && Array.isArray(batch) &&
      (metadata.total===0 ? batch.length===0 && nextCursor===null : batch.length>0) &&
      batch.length<=paperProjectionPageLimit && rows.length+batch.length<=metadata.total);
    for (const row of batch) {
      const key=study?studyKey(row,published):comparison?comparisonKey(row,published):
        highlightKey(row,binding.source==="haina",published);
      requireGrant(!seen.has(key));
      seen.add(key);
      rows.push(row);
    }
    if (nextCursor===null) {
      requireGrant(rows.length===metadata.total);
      break;
    }
    requireGrant(text(nextCursor) && rows.length<metadata.total);
    cursor=nextCursor;
  } while (rows.length<metadata.total);
  requireGrant(rows.length===metadata.total && spatialGrantDigest(rows)===metadata.digest &&
    isDeepStrictEqual(await head(),metadata));
  if (metadata.total===0) provenEmpty.add(metadata);
  if (comparison) return {kind:"comparison",metadata,rows:rows as SpatialComparisonRow[]};
  return study ? {kind:"study",metadata,rows:rows as SpatialStudyRow[]} :
    {kind:"highlight",metadata,rows:rows as SpatialHighlightRow[]};
}
