import {createHash} from "node:crypto";
import {getResolution,isValidCell} from "h3-js";
import type {PoolClient} from "pg";
import type {hainaService} from "./haina-search";
import {doiIdentifier,paperId,validPaperRecord,type PaperRecord} from "../src/domain/paper-record";
import {validHainaCatalog,type HainaCatalog} from "../src/domain/haina-record";
import {spatialGrantDigest,type SpatialGrantMetadata,type SpatialGrantQuery,
  type SpatialGrantResult,type SpatialStudyRow,type SpatialHighlightRow,type SpatialComparisonRow} from "./paper-projection-contract";

type Usage={paperId:string;usageId:string};
type StudyProof=Usage & {boundsRef:string;yearRef:string};
type CenterProof=Usage & {sourceRef:string;cell:string};
type ComparisonProof={
  relationRef:string; cellRef:string; sourceApprovalRef:string; expansionRef?:string; yearRef?:string;
};
type ApprovedRow=
  | (SpatialComparisonRow & {proof:ComparisonProof})
  | (SpatialStudyRow & {proof:StudyProof})
  | (SpatialHighlightRow & {proof:{centers:CenterProof[]}|{version:string}});

/** Private part of the independently reviewed operator file. No ordinary
 * PaperRecord, browser data or MCP result is an input to this credential. */
export type SpatialGrantPublication=Omit<SpatialGrantMetadata,"head"> & {
  scopeEvidenceRef:string;
  rows:ApprovedRow[];
};
type Head=SpatialGrantMetadata["head"];
type GrantSource=Pick<SpatialGrantMetadata,"purpose"|"source">;
export type HainaSnapshot=()=>HainaCatalog|undefined;
export class GrantHeadMismatch extends Error {}

export function publishedHainaSnapshot(haina:Pick<ReturnType<typeof hainaService>,"status"|"records">):HainaSnapshot {
  return ()=>{
    const {synced,endpoint,areaId,total,warning,refreshing}=haina.status();
    if (!warning && !refreshing && synced) return {synced,endpoint,areaId,total,records:haina.records()};
  };
}

function requireProof(condition:unknown):asserts condition {
  if (!condition) throw Error("空间用途、授权版次或完整来源依据无法核验。");
}
const exact=(v:unknown,names:string[])=>!!v && typeof v==="object" && !Array.isArray(v) &&
  Object.keys(v).length===names.length && names.every(k=>Object.hasOwn(v,k));
const text=(v:unknown,limit=1000):v is string=>typeof v==="string" && v.length>0 && v.length<=limit &&
  v===v.trim() && !/[\x00-\x1f\x7f]/u.test(v);
const ref=(v:unknown)=>text(v,200) && /^[a-z0-9][a-z0-9_.:-]*$/iu.test(v);
const cell=(v:unknown):v is string=>typeof v==="string" && /^[0-9a-f]{15}$/u.test(v) && isValidCell(v) && getResolution(v)===2;
const checksum=(value:string)=>createHash("sha256").update(value,"utf8").digest("hex");

type ComparisonGroup={
  version:string; relationRef:string; expansionRef?:string; members:Set<string>; usages:Set<string>;
};

function comparisonRow(row:SpatialComparisonRow & {proof:ComparisonProof},
  groups:Map<string,ComparisonGroup>):SpatialComparisonRow {
  const {relationId,relationVersion,memberId,assetId,dsKey,paperId:paper,usageId,sourceRef,cell:location,
    expandable,publicationYear,proof}=row;
  const dated=publicationYear!==undefined;
  requireProof(exact(row,["relationId","relationVersion","memberId","assetId","dsKey","paperId","usageId",
    "sourceRef","cell","expandable","proof",...(dated?["publicationYear"]:[])]) &&
    ref(relationId) && ref(relationVersion) && ref(memberId) && text(assetId) && paperId(assetId) &&
    text(dsKey) && text(paper) && text(usageId) && ref(sourceRef) && cell(location) &&
    typeof expandable==="boolean" && (!dated || (Number.isInteger(publicationYear) &&
      publicationYear>=2000 && publicationYear<=2026)));
  requireProof(exact(proof,["relationRef","cellRef","sourceApprovalRef",...(expandable?["expansionRef"]:[]),
    ...(dated?["yearRef"]:[])]) && ref(proof.relationRef) && ref(proof.cellRef) && ref(proof.sourceApprovalRef) &&
    (!dated || ref(proof.yearRef)) && (!expandable || (ref(proof.expansionRef) &&
      proof.expansionRef!==proof.relationRef)) &&
    ![assetId,dsKey,paper,usageId,...Object.values(proof)].includes(sourceRef));
  // Group membership is asserted by the reviewed publication only. Multiple
  // papers may share an asset and a cell without being the same member.
  let group=groups.get(relationId);
  if (!group) {
    group={version:relationVersion,relationRef:proof.relationRef,expansionRef:proof.expansionRef,
      members:new Set(),usages:new Set()};
    groups.set(relationId,group);
  }
  const usage=JSON.stringify([assetId,dsKey,paper,usageId]);
  requireProof(group.version===relationVersion && group.relationRef===proof.relationRef &&
    group.expansionRef===proof.expansionRef && !group.members.has(memberId) && !group.usages.has(usage));
  group.members.add(memberId);
  group.usages.add(usage);
  return {relationId,relationVersion,memberId,assetId,dsKey,paperId:paper,usageId,sourceRef,cell:location,
    expandable,...(dated?{publicationYear}:{})};
}

function studyRow(row:SpatialStudyRow & {proof:StudyProof}):SpatialStudyRow {
  requireProof(exact(row,["sourceRef","assetId","dsKey","publicationYear","studyBounds","proof"]));
  const {sourceRef,assetId,dsKey,publicationYear,studyBounds,proof}=row;
  requireProof(ref(sourceRef) && text(assetId) && paperId(assetId) && text(dsKey) && dsKey.startsWith("doi:") &&
    doiIdentifier(dsKey)===dsKey.slice(4).toLowerCase() && Number.isInteger(publicationYear) &&
    publicationYear>=2000 && publicationYear<=2026 && Array.isArray(studyBounds) && studyBounds.length===4 &&
    studyBounds.every(Number.isFinite));
  const [w,s,e,n]=studyBounds;
  requireProof(w>=-180 && e<=180 && s>=-90 && n<=90 && w<=e && s<=n &&
    exact(proof,["paperId","usageId","boundsRef","yearRef"]) && text(proof.paperId) && text(proof.usageId) &&
    ref(proof.boundsRef) && ref(proof.yearRef));
  return {sourceRef,assetId,dsKey,publicationYear,studyBounds};
}

function highlightRow(row:Extract<ApprovedRow,SpatialHighlightRow>,source:GrantSource["source"]):SpatialHighlightRow {
  requireProof(exact(row,["assetId","datasetId","evidenceRef","basis","cells","proof"]));
  const {assetId,datasetId,evidenceRef,basis,cells,proof}=row;
  requireProof(text(assetId,512) && text(datasetId) && ref(evidenceRef) && Array.isArray(cells) &&
    cells.every((id,i)=>cell(id) && (!i || cells[i-1]<id)));
  if (source==="haina") {
    requireProof(assetId===datasetId && /^haina:[1-9]\d*$/u.test(assetId) && Number.isSafeInteger(Number(assetId.slice(6))) &&
      basis==="public-catalogue" && exact(proof,["version"]) && "version" in proof && text(proof.version));
  } else {
    requireProof(paperId(assetId) && basis==="study-center" && exact(proof,["centers"]) &&
      "centers" in proof && Array.isArray(proof.centers));
    const approvedCells=new Set<string>(),refs=new Set<string>();
    for (const center of proof.centers) {
      requireProof(exact(center,["paperId","usageId","sourceRef","cell"]) && text(center.paperId) &&
        text(center.usageId) && cell(center.cell) && ref(center.sourceRef) && !refs.has(center.sourceRef));
      refs.add(center.sourceRef);
      approvedCells.add(center.cell);
    }
    requireProof(approvedCells.size===cells.length && cells.every(id=>approvedCells.has(id)));
  }
  return {assetId,datasetId,evidenceRef,basis,cells};
}

/** Construct the wire rows by allowlist. Private proofs never enter the public
 * catalogue, the ordinary projection, or the spatial service's response. */
function project(grant:SpatialGrantPublication) {
  requireProof(exact(grant,["purpose","source","sourceVersion","authorizationRevision","scopeId","scopeEvidenceRef",
    "audience","precision","complete","expiresAt","total","digest","rows",...(grant.source==="haina"?["hainaRevision"]:[])]));
  const {purpose,source,sourceVersion,authorizationRevision,scopeId,audience,precision,complete,expiresAt,total,digest}=grant;
  requireProof((source==="paper" || source==="haina") && (purpose==="query-highlight" ||
    ((purpose==="study-center-intensity" || purpose==="comparison-geo") && source==="paper")) &&
    audience==="public" && precision==="h3-r2" &&
    complete===true && ref(scopeId) && ref(grant.scopeEvidenceRef) && ref(sourceVersion) && ref(authorizationRevision) &&
    text(expiresAt) && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/u.test(expiresAt) &&
    Date.parse(expiresAt)>Date.now() && new Date(expiresAt).toISOString()===(expiresAt.includes(".")?expiresAt:expiresAt.slice(0,-1)+".000Z") &&
    Array.isArray(grant.rows) && grant.rows.length===total &&
    (source!=="haina" || (text(grant.hainaRevision) && /^[a-f0-9]{64}$/u.test(grant.hainaRevision))));
  const identities=new Set<string>();
  const groups=new Map<string,ComparisonGroup>();
  const rows=grant.rows.map(row=>{
    if ("relationId" in row) {
      requireProof(purpose==="comparison-geo");
      return comparisonRow(row,groups);
    }
    requireProof(purpose!=="comparison-geo");
    requireProof(("sourceRef" in row)===(purpose==="study-center-intensity"));
    const clean="sourceRef" in row?studyRow(row):highlightRow(row,source);
    const id="sourceRef" in clean?clean.sourceRef:JSON.stringify([clean.assetId,clean.datasetId]);
    requireProof(!identities.has(id));
    identities.add(id);
    return clean;
  });
  requireProof(spatialGrantDigest(rows)===digest);
  return {rows,metadata:{purpose,source,sourceVersion,authorizationRevision,scopeId,audience,precision,complete,expiresAt,total,digest,
    ...(source==="haina"?{hainaRevision:grant.hainaRevision}:{})}};
}

export function checkedSpatialGrants(input:SpatialGrantPublication[]):SpatialGrantPublication[] {
  requireProof(Array.isArray(input) && input.length<=4);
  const result=structuredClone(input);
  const pairs=new Set<string>();
  for (const grant of result) {
    project(grant);
    const key=grant.purpose+":"+grant.source;
    requireProof(!pairs.has(key));
    pairs.add(key);
  }
  return result;
}

function matchHaina(grant:SpatialGrantPublication,catalog:HainaCatalog|undefined) {
  requireProof(validHainaCatalog(catalog));
  if(checksum(JSON.stringify([catalog.synced,catalog.endpoint,catalog.areaId]))!==grant.hainaRevision)
    throw new GrantHeadMismatch();
  const records=new Map(catalog.records.map(r=>["haina:"+r.id,r]));
  for(const row of grant.rows) {
    const record=records.get(row.assetId);
    requireProof(record && record.access==="Public" && "version" in row.proof && row.proof.version===record.version);
  }
}

type ReadPapers=(ids:string[])=>Promise<PaperRecord[]>;

/** Validate the entire selection without loading every full paper into memory.
 * A failed check is never turned into a partially approved domain. */
async function matchPapers(grant:SpatialGrantPublication,read:ReadPapers,signal?:AbortSignal) {
  const byId=new Map<string,ApprovedRow[]>();
  for(const row of grant.rows) {
    let items=byId.get(row.assetId);
    if(!items) byId.set(row.assetId,items=[]);
    items.push(row);
  }
  const ids=[...byId.keys()];
  for(let i=0;i<ids.length;i+=250) {
    signal?.throwIfAborted();
    const batch=ids.slice(i,i+250);
    const records=await read(batch);
    signal?.throwIfAborted();
    requireProof(records.length===batch.length);
    for(const [index,r] of records.entries()) {
      requireProof(validPaperRecord(r) && !r.catalogSummary && r.id===batch[index] &&
        r.assertionCatalogKind!=="metadata-only" && (r.need.datasetId===undefined || r.need.datasetId===r.dsKey) &&
        (r.need.holding===undefined || r.need.holding?.access==="public"));
      const usages=r.need.tabs.filter(t=>t.kind==="table" && t.label==="论文用法（本页）").flatMap(t=>t.rows??[]);
      for(const row of byId.get(r.id)!) {
        requireProof(r.dsKey===("sourceRef" in row?row.dsKey:row.datasetId));
        const proofs="relationId" in row?[row]:"paperId" in row.proof?[row.proof]:"centers" in row.proof?row.proof.centers:[];
        for(const proof of proofs)
          requireProof(usages.filter(u=>u[4]===proof.paperId && u[5]===proof.usageId).length===1);
      }
    }
  }
}

function manifestChecksum(head:Head,manifest:string) {
  return checksum(JSON.stringify([head.generation,head.revision])+"\n"+manifest);
}

export async function saveSpatialGrants(db:PoolClient,head:Head,grants:SpatialGrantPublication[],
  readPapers:ReadPapers,haina?:HainaSnapshot) {
  for(const grant of grants) {
    if(grant.source==="haina") matchHaina(grant,haina?.());
    else await matchPapers(grant,readPapers);
    requireProof(Date.parse(grant.expiresAt)>Date.now());
    const manifest=JSON.stringify(grant);
    await db.query(
      "INSERT INTO paper_spatial_grants(generation,revision,purpose,source,authorization_revision,manifest,checksum) VALUES($1,$2,$3,$4,$5,$6,$7)",
      [head.generation,head.revision,grant.purpose,grant.source,grant.authorizationRevision,manifest,manifestChecksum(head,manifest)]);
  }
}

export function spatialGrantReader(pool:Pick<PoolClient,"query">,getHead:()=>Promise<Head>,
  readPapers:ReadPapers) {
  type Snapshot={head:Head;grant:SpatialGrantPublication;output:ReturnType<typeof project>};
  const cache=new Map<string,Snapshot>();
  return async (query:SpatialGrantQuery,signal:AbortSignal,haina?:HainaSnapshot):Promise<SpatialGrantResult>=>{
    const {head,purpose,source,operation}=query;
    const checkHead=async()=>{
      signal.throwIfAborted();
      const current=await getHead();
      signal.throwIfAborted();
      if(current.revision!==head.revision || current.generation!==head.generation) throw new GrantHeadMismatch();
    };
    await checkHead();
    const key=purpose+":"+source;
    let snapshot=cache.get(key);
    if(!snapshot || snapshot.head.generation!==head.generation || snapshot.head.revision!==head.revision) {
      const result=await pool.query<{manifest:string;checksum:string;authorization_revision:string}>(
        "SELECT manifest,checksum,authorization_revision FROM paper_spatial_grants WHERE generation=$1 AND revision=$2 AND purpose=$3 AND source=$4",
        [head.generation,head.revision,purpose,source]);
      signal.throwIfAborted();
      const saved=result.rows[0];
      requireProof(saved && manifestChecksum(head,saved.manifest)===saved.checksum);
      const grant:SpatialGrantPublication=JSON.parse(saved.manifest);
      const output=project(grant);
      requireProof(grant.source===source && grant.purpose===purpose && saved.authorization_revision===grant.authorizationRevision);
      if(source==="paper") await matchPapers(grant,readPapers,signal);
      snapshot={head:{...head},grant,output};
    }
    await checkHead();
    const {grant,output:{metadata,rows}}=snapshot;
    requireProof(Date.parse(metadata.expiresAt)>Date.now());
    if(source==="haina") matchHaina(grant,haina?.());
    cache.set(key,snapshot);
    if(operation==="head")return {...metadata,operation,head:{...head}};
    const offset=query.cursor===""?0:Number(query.cursor);
    if(offset!==0 && offset>=rows.length) throw new GrantHeadMismatch();
    const end=offset+query.limit;
    return {...metadata,operation,head:{...head},rows:structuredClone(rows.slice(offset,end)),nextCursor:end<rows.length?String(end):null};
  };
}
