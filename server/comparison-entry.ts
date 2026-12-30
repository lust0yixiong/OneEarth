import {createHash} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import type {Pool,PoolClient} from "pg";
import {paperId,validPaperRecord,type PaperRecord} from "../src/domain/paper-record";
import {literatureText} from "../src/domain/literature-label";
import {compareEntryItems,comparisonEntryDigest,comparisonEntryMaxItems,comparisonEntryMaxBytes,
  type ComparisonEntryItem,type ComparisonEntryQuery,type ComparisonEntryResult,type PaperCurrentHead} from "./discovery-materials-contract";
import {GrantHeadMismatch,type SpatialGrantPublication} from "./spatial-grant-publication";

type ApprovedUsage=ComparisonEntryItem & {sourceRef:string};
export type ComparisonEntryPublication={
  purpose:"comparison-geo"; audience:"public"; source:"paper"; complete:true;
  scopeId:string; sourceVersion:string; authorizationRevision:string; expiresAt:string;
  scopeEvidenceRef:string; total:number; digest:string; rows:ApprovedUsage[];
};
type ReadPapers=(ids:string[])=>Promise<PaperRecord[]>;
export class EntryTooLarge extends Error {}

/** Apply the byte budget to the whole A2A envelope, not just its rows. */
export function checkEntrySize(count:number,receipt?:unknown) {
  if(count>comparisonEntryMaxItems || (receipt!==undefined &&
      Buffer.byteLength(JSON.stringify(receipt),"utf8")>comparisonEntryMaxBytes)) throw new EntryTooLarge();
}

function check(ok:unknown):asserts ok {
  if(!ok) throw Error("对照入口的完整逐用法来源无法核验。");
}
const exact=(obj:unknown,keys:string[])=>!!obj && typeof obj==="object" && !Array.isArray(obj) &&
  Object.keys(obj).length===keys.length && keys.every(k=>Object.hasOwn(obj,k));
const identity=(s:unknown):s is string=>typeof s==="string" && !!s && s===s.trim() &&
  s.length<=1000 && !/[\x00-\x1f\x7f]/u.test(s) && Buffer.from(s).toString()===s;
const opaque=(s:unknown)=>identity(s) && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/u.test(s);
const checksum=(head:PaperCurrentHead,manifest:string)=>createHash("sha256")
  .update(JSON.stringify([head.generation,head.revision])+"\n"+manifest).digest("hex");

/** This closure is approved separately, never reconstructed from a spatial
 * projection, an asset list, a count, or a sample returned by MCP. */
function verify(entry:ComparisonEntryPublication) {
  check(exact(entry,["purpose","audience","source","complete","sourceVersion","authorizationRevision",
    "scopeId","expiresAt","scopeEvidenceRef","total","digest","rows"]) && entry.purpose==="comparison-geo" &&
    entry.audience==="public" && entry.source==="paper" && entry.complete===true &&
    [entry.scopeId,entry.sourceVersion,entry.authorizationRevision,entry.scopeEvidenceRef].every(opaque) &&
    identity(entry.expiresAt) && Date.parse(entry.expiresAt)>Date.now() &&
    Array.isArray(entry.rows) && entry.rows.length===entry.total);
  const digest=createHash("sha256");
  let previous:ApprovedUsage|undefined;
  for(const item of entry.rows) {
    check(exact(item,["assetId","dsKey","paperId","usageId","sourceRef"]) && identity(item.assetId) &&
      paperId(item.assetId) && identity(item.dsKey) && identity(item.paperId) && identity(item.usageId) &&
      opaque(item.sourceRef) && (!previous || compareEntryItems(previous,item)<0));
    digest.update(JSON.stringify([item.assetId,item.dsKey,item.paperId,item.usageId,item.sourceRef])+"\n");
    previous=item;
  }
  check(digest.digest("hex")===entry.digest);
}

export function checkedComparisonEntry(input:ComparisonEntryPublication,grants?:SpatialGrantPublication[]) {
  const entry=structuredClone(input);
  verify(entry);
  // Cross-check authorization identity only. No spatial member is a search hit.
  const binding=grants?.find(g=>g.purpose===entry.purpose && g.source===entry.source);
  check(binding && binding.scopeId===entry.scopeId && binding.sourceVersion===entry.sourceVersion &&
    binding.authorizationRevision===entry.authorizationRevision && binding.expiresAt===entry.expiresAt);
  const usageKey=({assetId,dsKey,paperId,usageId}:ComparisonEntryItem)=>JSON.stringify([assetId,dsKey,paperId,usageId]);
  const approved=new Map(entry.rows.map(row=>[usageKey(row),row.sourceRef]));
  for(const member of binding.rows) {
    check("relationId" in member);
    const source=approved.get(usageKey(member));
    if(source!==undefined)check(source===member.sourceRef);
  }
  return entry;
}

async function verifyUsages(entry:ComparisonEntryPublication,read:ReadPapers,signal?:AbortSignal,
  accept?:(index:number,type:string,body:string)=>void) {
  const byId=new Map<string,number[]>();
  for(const [index,row] of entry.rows.entries()){
    let indices=byId.get(row.assetId);
    if(!indices)byId.set(row.assetId,indices=[]);
    indices.push(index);
  }
  const ids=[...byId.keys()];
  for(let i=0;i<ids.length;i+=250){
    signal?.throwIfAborted();
    const batch=ids.slice(i,i+250);
    const papers=await read(batch);
    signal?.throwIfAborted();
    check(papers.length===batch.length);
    for(const [position,record] of papers.entries()){
      check(validPaperRecord(record) && record.id===batch[position] && !record.catalogSummary &&
        record.assertionCatalogKind!=="metadata-only" && (record.need.datasetId===undefined || record.need.datasetId===record.dsKey) &&
        (record.need.holding===undefined || record.need.holding?.access==="public"));
      const tabs=record.need.tabs.filter(t=>t.kind==="table" && t.label==="论文用法（本页）");
      check(tabs.length===1 && tabs[0].rows);
      const uses=new Map<string,unknown[]>();
      for(const row of tabs[0].rows){
        check(identity(row[4]) && identity(row[5]));
        const key=JSON.stringify([row[4],row[5]]);
        check(!uses.has(key));
        uses.set(key,row);
      }
      for(const index of byId.get(record.id)!){
        const row=entry.rows[index];
        const usage=uses.get(JSON.stringify([row.paperId,row.usageId]));
        check(record.dsKey===row.dsKey && usage);
        const body=usage.slice(0,4).filter(field=>typeof field==="string" && field.trim()).join(" ");
        check(body && !body.includes("\0") && identity(record.need.type));
        accept?.(index,literatureText(record.need.type),body);
      }
    }
  }
}

export async function saveComparisonEntry(db:PoolClient,head:PaperCurrentHead,entry:ComparisonEntryPublication,read:ReadPapers) {
  await verifyUsages(entry,read);
  check(Date.parse(entry.expiresAt)>Date.now());
  const manifest=JSON.stringify(entry);
  await db.query("INSERT INTO paper_comparison_entries(generation,revision,authorization_revision,manifest,checksum) VALUES($1,$2,$3,$4,$5)",
    [head.generation,head.revision,entry.authorizationRevision,manifest,checksum(head,manifest)]);
}

// Use the same tokenizer, quoting and short-word semantics as data-access.ts.
// Index only approved usage text, never the asset description or adjacent uses.
function match(db:DatabaseSync,entry:ComparisonEntryPublication,input:ComparisonEntryQuery,signal:AbortSignal) {
  const terms=[...new Set(input.query.trim().split(/\s+/u))];
  const long=terms.filter(t=>[...t].length>=3);
  const args:string[]=[],where:string[]=[];
  if(long.length){
    where.push("body MATCH ?");
    args.push(long.map(t=>'"'+t.replace(/"/g,'""')+'"').join(" AND "));
  }
  for(const term of terms)if([...term].length<3){
    where.push("instr(lower(body),lower(?))>0");
    args.push(term);
  }
  if(input.type){where.push("category=?");args.push(input.type);}
  const hits:ComparisonEntryItem[]=[];
  for(const row of db.prepare("SELECT rowid FROM uses WHERE "+where.join(" AND ")+" ORDER BY rowid").iterate(...args)){
    signal.throwIfAborted();
    checkEntrySize(hits.length+1);
    const {assetId,dsKey,paperId,usageId}=entry.rows[Number(row.rowid)-1];
    hits.push({assetId,dsKey,paperId,usageId});
  }
  return hits;
}

export function comparisonEntryReader(pool:Pick<Pool,"query">,getHead:()=>Promise<PaperCurrentHead>,read:ReadPapers) {
  type Snapshot={head:PaperCurrentHead;entry:ComparisonEntryPublication;db:DatabaseSync};
  let cache:Snapshot|undefined;
  return async(input:ComparisonEntryQuery,signal:AbortSignal):Promise<ComparisonEntryResult>=>{
    const head=input.expectedHead;
    const recheck=async()=>{
      signal.throwIfAborted();
      const current=await getHead();
      signal.throwIfAborted();
      if(current.generation!==head.generation || current.revision!==head.revision)throw new GrantHeadMismatch();
    };
    await recheck();
    if(!cache || cache.head.generation!==head.generation || cache.head.revision!==head.revision){
      const {rows}=await pool.query<{manifest:string;checksum:string;authorization_revision:string}>(
        "SELECT manifest,checksum,authorization_revision FROM paper_comparison_entries WHERE generation=$1 AND revision=$2",
        [head.generation,head.revision]);
      signal.throwIfAborted();
      const saved=rows[0];
      check(saved && saved.checksum===checksum(head,saved.manifest));
      const entry:ComparisonEntryPublication=JSON.parse(saved.manifest);
      verify(entry);
      check(entry.authorizationRevision===saved.authorization_revision);
      const db=new DatabaseSync(":memory:");
      try {
        db.exec("CREATE VIRTUAL TABLE uses USING fts5(category UNINDEXED,body,tokenize='trigram')");
        const add=db.prepare("INSERT INTO uses(rowid,category,body) VALUES(?,?,?)");
        db.exec("BEGIN");
        await verifyUsages(entry,read,signal,(index,type,body)=>add.run(index+1,type,body));
        db.exec("COMMIT");
        await recheck();
        cache?.db.close();
        cache={head:{...head},entry,db};
      }catch(error){db.close();throw error;}
    }
    const {entry,db}=cache;
    const {purpose,sourceVersion,authorizationRevision,scopeId,expiresAt}=entry;
    check(Date.parse(expiresAt)>Date.now());
    // Only the explicitly approved comparison closure can feed the home globe.
    // Empty full-text searches have no implicit catalogue-wide authority.
    if(input.entryPoint==="home"){
      check(input.source==="paper" && input.section==="clues" && input.query==="" && input.type==="");
      checkEntrySize(entry.rows.length);
    }
    const entryItems=input.entryPoint==="home"
      ? entry.rows.map(({assetId,dsKey,paperId,usageId})=>({assetId,dsKey,paperId,usageId}))
      : match(db,entry,input,signal);
    const entryDigest=comparisonEntryDigest(entryItems);
    await recheck();
    check(Date.parse(expiresAt)>Date.now());
    return {head:{...head},purpose,sourceVersion,authorizationRevision,scopeId,expiresAt,complete:true,entryItems,entryDigest};
  };
}
