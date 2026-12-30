import {paperDocument,regionalPapers,type SearchDocument} from "./regional-discovery";
import type {PaperPlan} from "./earthnano";
import {spatialGrantReader} from "./spatial-grant-publication";
import {studyDirectory} from "./study-directory";
import {comparisonEntryReader} from "./comparison-entry";
import {randomUUID} from "node:crypto";
import type {Pool,PoolClient} from "pg";
import {doiIdentifier,paperMapSummary,validPaperRecord,type PaperRecord} from "../src/domain/paper-record";
import type {PaperMapEntry,PaperProjectionHead,PaperProjectionResult} from "./paper-projection-contract";
import {assertionCatalogSource} from "./assertion-postgres";
import {paperNameIdentity} from "./paper-name-identity";
import {withoutQueryHighlight} from "./discovery-catalogue-visibility";

export type CatalogStatus = {complete:boolean;source:string;sourceTotal:number|null;filteredOut:number;updatedAt:string|null;metadataSha?:string};
export const controlledPublicationCatalogSource="受控授权发布" as const;
export const controlledPublicationSchema="oneearth.controlled-paper-publication/1" as const;
export const controlledPublicationMetadataKey="controlledPublication" as const;
export interface ControlledPublicationRecordMetadata {
  dsKey:string; id:string; sourceVersion:string; authorizationRevision:string; publishedAt:string;
}
export interface ControlledPublicationRevocationMetadata {
  dsKey:string; id:string; revokedAt:string; sourceVersion:string; authorizationRevision:string; reason?:string;
  restoredAt?:string; restorationSourceVersion?:string; restorationAuthorizationRevision?:string;
}
export interface ControlledPublicationRestorationMetadata {
  dsKey:string; revokedId:string; restoredId:string; restoredAt:string; sourceVersion:string; authorizationRevision:string;
}
export interface ControlledPublicationMetadata {
  schema:typeof controlledPublicationSchema;
  sourceVersion:string; authorizationRevision:string; updatedAt:string;
  records:ControlledPublicationRecordMetadata[];
  revocations:ControlledPublicationRevocationMetadata[];
  restorations:ControlledPublicationRestorationMetadata[];
}
type InternalCatalogStatus = CatalogStatus & { [controlledPublicationMetadataKey]?: unknown };
const controlText = /[\u0000-\u001f\u007f]/u;
const boundedText = (value:unknown, limit=4000): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= limit &&
  value.trim() === value && !controlText.test(value);
const isoDate = (value:unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 100 &&
  Number.isFinite(Date.parse(value));
const exactKeys = (value:Record<string,unknown>, required:string[], optional:string[]=[]) => {
  const keys=Object.keys(value);
  return required.every(key=>Object.prototype.hasOwnProperty.call(value,key)) &&
    keys.every(key=>required.includes(key)||optional.includes(key));
};
export function readControlledPublicationMetadata(value:unknown):ControlledPublicationMetadata|undefined {
  if (value === undefined || value === null) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error("受控发布元数据无效。");
  const raw=value as Record<string,unknown>;
  if (!exactKeys(raw,["schema","sourceVersion","authorizationRevision","updatedAt","records","revocations"],["restorations"]) ||
      raw.schema !== controlledPublicationSchema ||
      !boundedText(raw.sourceVersion,500) || !boundedText(raw.authorizationRevision,500) || !isoDate(raw.updatedAt) ||
      !Array.isArray(raw.records) || !Array.isArray(raw.revocations)) throw Error("受控发布元数据无效。");
  const records:ControlledPublicationRecordMetadata[]=[];
  const seenRecordKeys=new Set<string>();
  for (const item of raw.records) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw Error("受控发布元数据无效。");
    const row=item as Record<string,unknown>;
    if (!exactKeys(row,["dsKey","id","sourceVersion","authorizationRevision","publishedAt"]) ||
        !boundedText(row.dsKey) || !boundedText(row.id,500) || !boundedText(row.sourceVersion,500) ||
        !boundedText(row.authorizationRevision,500) || !isoDate(row.publishedAt) ||
        seenRecordKeys.has(row.dsKey)) throw Error("受控发布元数据无效。");
    seenRecordKeys.add(row.dsKey);
    records.push({dsKey:row.dsKey,id:row.id,sourceVersion:row.sourceVersion,
      authorizationRevision:row.authorizationRevision,publishedAt:row.publishedAt});
  }
  const revocations:ControlledPublicationRevocationMetadata[]=[];
  for (const item of raw.revocations) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw Error("受控发布元数据无效。");
    const row=item as Record<string,unknown>;
    if (!exactKeys(row,["dsKey","id","revokedAt","sourceVersion","authorizationRevision"],
      ["reason","restoredAt","restorationSourceVersion","restorationAuthorizationRevision"]) ||
        !boundedText(row.dsKey) || !boundedText(row.id,500) || !isoDate(row.revokedAt) ||
        !boundedText(row.sourceVersion,500) || !boundedText(row.authorizationRevision,500) ||
        (row.reason !== undefined && typeof row.reason !== "string") ) throw Error("受控发布元数据无效。");
    const restoredFields=[row.restoredAt,row.restorationSourceVersion,row.restorationAuthorizationRevision];
    if (restoredFields.some(field=>field !== undefined) &&
        (!isoDate(row.restoredAt) || !boundedText(row.restorationSourceVersion,500) ||
         !boundedText(row.restorationAuthorizationRevision,500))) throw Error("受控发布元数据无效。");
    revocations.push({
      dsKey:row.dsKey,id:row.id,revokedAt:row.revokedAt,sourceVersion:row.sourceVersion,
      authorizationRevision:row.authorizationRevision,
      ...(row.reason !== undefined ? {reason:row.reason} : {}),
      ...(row.restoredAt !== undefined ? {
        restoredAt:row.restoredAt as string,
        restorationSourceVersion:row.restorationSourceVersion as string,
        restorationAuthorizationRevision:row.restorationAuthorizationRevision as string,
      } : {}),
    });
  }
  const rawRestorations=raw.restorations ?? [];
  if (!Array.isArray(rawRestorations)) throw Error("受控发布元数据无效。");
  const restorations:ControlledPublicationRestorationMetadata[]=[];
  for (const item of rawRestorations) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw Error("受控发布元数据无效。");
    const row=item as Record<string,unknown>;
    if (!exactKeys(row,["dsKey","revokedId","restoredId","restoredAt","sourceVersion","authorizationRevision"]) ||
        !boundedText(row.dsKey) || !boundedText(row.revokedId,500) || !boundedText(row.restoredId,500) ||
        !isoDate(row.restoredAt) || !boundedText(row.sourceVersion,500) ||
        !boundedText(row.authorizationRevision,500)) throw Error("受控发布元数据无效。");
    restorations.push({dsKey:row.dsKey,revokedId:row.revokedId,restoredId:row.restoredId,
      restoredAt:row.restoredAt,sourceVersion:row.sourceVersion,authorizationRevision:row.authorizationRevision});
  }
  return {schema:controlledPublicationSchema,sourceVersion:raw.sourceVersion,authorizationRevision:raw.authorizationRevision,
    updatedAt:raw.updatedAt,records,revocations,restorations};
}
function publicCatalogStatus(catalog:InternalCatalogStatus):CatalogStatus {
  const { [controlledPublicationMetadataKey]: _internal, ...visible }=catalog;
  void _internal;
  // Never expose unrecognized internal publication metadata through old readers.
  const safe:Record<string,unknown>={};
  for (const key of ["complete","source","sourceTotal","filteredOut","updatedAt","metadataSha"]) {
    if (Object.prototype.hasOwnProperty.call(visible,key)) safe[key]=(visible as Record<string,unknown>)[key];
  }
  return safe as CatalogStatus;
}
function controlledPublicationEnabled(catalog:InternalCatalogStatus):boolean {
  return Object.prototype.hasOwnProperty.call(catalog,controlledPublicationMetadataKey) ||
    catalog.source === controlledPublicationCatalogSource;
}
export const paperCatalogSyncLock=7142533;
const previousAssertionMetadataSource="public.dataset_metadata";
const catalogueSyncLock=paperCatalogSyncLock;
export async function withPaperCatalogSync<T>(pool:Pool,work:()=>Promise<T>):
  Promise<{acquired:true;value:T}|{acquired:false}> {
  const db=await pool.connect();
  try {
    const {rows}=await db.query<{locked:boolean}>("SELECT pg_try_advisory_lock($1::bigint) AS locked",[catalogueSyncLock]);
    if(!rows[0].locked)return {acquired:false};
    return {acquired:true,value:await work()};
  } finally {db.release(true);}
}
export type PaperCatalogSnapshot = {records:PaperRecord[];published:{dsKey:string;id:string}[];catalog:CatalogStatus};
const emptyStatus: CatalogStatus = {complete:false,source:"文献资料已查询记录",sourceTotal:null,filteredOut:0,updatedAt:null};
type Head = {
  initialized:boolean; clock:string; floor:string; revision_token:string; generation_token:string; generation:string;
  public_map_policy?:number;
  published_count:string; version_count:string; catalog:InternalCatalogStatus; migration_id:string|null;
};
export class PaperCatalogUninitialized extends Error {
  constructor() {super("论文发布目录尚未初始化，请先迁移旧目录或显式初始化新库。");}
}
export class PaperCatalogBaseUnavailable extends Error {
  constructor() {super("论文投影的增量基准已不可用，请重新读取完整投影。");}
}
export class PaperCatalogGenerationChanged extends Error {
  constructor() {super("论文目录版本集合已变化，请获取最新发布头后重新分页。");}
}

type CatalogPage = {records:PaperRecord[];nextCursor:string|null;total:number;catalog:CatalogStatus&{total:number};cached:true;revision:string};
export type PaperCatalogStorage = {
  studyDirectory?:ReturnType<typeof studyDirectory>;
  comparisonEntry?:ReturnType<typeof comparisonEntryReader>;
  getMany(ids:string[]):Promise<PaperRecord[]>;
  getPublished(ids:string[]):Promise<{generation:string;revision:string;records:PaperRecord[]}>;
  searchPublished?(plan:PaperPlan,limit:number,signal:AbortSignal):Promise<{records:PaperRecord[];truncated:boolean;notices:string[]}>;
  matchPublishedKeys?(keys:string[],signal?:AbortSignal):Promise<PaperRecord[]>;
  page(cursor:string,limit:number):Promise<CatalogPage>;
  beginLookup(name?:string):Promise<string>;
  publishLookup(records:PaperRecord[],stamp:string,signal?:AbortSignal):Promise<string[]>;
};

// Keep one immutable authorization index per active database snapshot. The
// PostgreSQL tuple identity is checked on every read, including reads where
// only ACLs change. Never reuse an old grant on read failure or on a new tuple.
type HeadStamp={table_oid:string; tuple_id:string; transaction_id:string; map_column:boolean;
  generation_token:string; revision_token:string};
const stampFields=`p.tableoid::text AS table_oid,p.ctid::text AS tuple_id,p.xmin::text AS transaction_id,
  EXISTS(SELECT 1 FROM pg_catalog.pg_attribute WHERE attrelid=p.tableoid AND attname='public_map_policy'
    AND NOT attisdropped) AS map_column`;
const lastHeads=new WeakMap<object,Head & HeadStamp>();
type AuthorityIndex={
  grants:Map<string,ControlledPublicationRecordMetadata>;
  revoked:Set<string>;
  deniedNames:Set<string>;
};
const authorityIndexes=new WeakMap<Head,AuthorityIndex>();
function authorityFor(h:Head):AuthorityIndex {
  const cached=authorityIndexes.get(h);
  if(cached)return cached;
  const metadata=readControlledPublicationMetadata(h.catalog[controlledPublicationMetadataKey]);
  if (!metadata && controlledPublicationEnabled(h.catalog)) throw Error("受控目录状态缺失");
  const grants=new Map(metadata?.records.map(row=>[row.dsKey,row]));
  const revoked=new Set(metadata?.revocations.filter(row=>!row.restoredAt).map(row=>row.dsKey));
  const index={grants,revoked,deniedNames:new Set([...revoked].map(key=>key.toLowerCase()))};
  authorityIndexes.set(h,index);
  return index;
}

async function snapshotHead(db:Pick<Pool,"query">, owner:object):Promise<Head> {
  const previous=lastHeads.get(owner);
  if(previous){
    const stamp=(await db.query<HeadStamp>(`SELECT p.generation_token,p.revision_token,${stampFields}
      FROM paper_catalog_head p WHERE singleton AND initialized`)).rows[0];
    if(!stamp)throw new PaperCatalogUninitialized();
    if(stamp.transaction_id && stamp.tuple_id && stamp.table_oid &&
      stamp.transaction_id===previous.transaction_id && stamp.tuple_id===previous.tuple_id &&
      stamp.table_oid===previous.table_oid && stamp.map_column===previous.map_column &&
      stamp.generation_token===previous.generation_token && stamp.revision_token===previous.revision_token)return previous;
  }
  const fresh=(await db.query<Head & HeadStamp>(`SELECT p.*,${stampFields} FROM paper_catalog_head p WHERE singleton`)).rows[0];
  if(!fresh?.initialized)throw new PaperCatalogUninitialized();
  authorityFor(fresh);
  lastHeads.set(owner,fresh);
  return fresh;
}

/** Recheck each current content row even on a warm metadata index. */
function publishedRows(h:Head,rows:{ds_key:string;id:string;record:PaperRecord}[],requirePublication=false) {
  const {grants,revoked}=authorityFor(h);
  return rows.flatMap(({ds_key,id,record})=>{
    const grant=grants.get(ds_key);
    const binding=(record as PaperRecord & {questionPublication?:unknown}).questionPublication;
    if (!validPaperRecord(record) || record.catalogSummary || record.id!==id || record.dsKey!==ds_key ||
        revoked.has(ds_key) || (grant && grant.id!==id) ||
        (binding && typeof binding==="object" && "spatial" in binding && (!grant ||
          !("sourceVersion" in binding) || binding.sourceVersion!==grant.sourceVersion ||
          !("authorizationRevision" in binding) || binding.authorizationRevision!==grant.authorizationRevision)))
      throw Error("当前发布与授权记录不一致。");
    // A historical terminal replay never establishes catalogue authority.
    if (requirePublication && h.migration_id==="v1-discovery-history" && !grant) return [];
    return [record];
  });
}

/** Applies only to the existing public map view, after checking current
 * membership. It does not authorize access to a file, question or research. */
function publicMapRecord(record:PaperRecord) {
  const {dsKey,need,points}=record;
  const {profile,holding,datasetId,canonicalId,url}=need;
  if (!dsKey.startsWith("doi:") || dsKey!==dsKey.trim() || !profile ||
      profile.role!=="data" || profile.spatial!=="coverage" ||
      (holding!==undefined && holding?.access!=="public") ||
      !validPaperRecord(paperMapSummary(record))) return false;
  const doi=doiIdentifier(dsKey);
  if (!doi || dsKey.slice(4).toLowerCase()!==doi || (datasetId!==undefined && datasetId!==dsKey)) return false;
  const identifiers=[canonicalId,url].filter(value=>typeof value==="string" &&
    /^(?:doi:|10\.|https?:\/\/(?:dx\.)?doi\.org\/)/i.test(value.trim()));
  if (identifiers.some(value=>doiIdentifier(value)!==doi)) return false;
  const metadata=need.tabs.filter(tab=>tab.kind==="table" && tab.label==="数据集时空元数据")
    .flatMap(tab=>tab.rows??[]).filter(([label])=>label==="数据集标识");
  if (metadata.some(([,value])=>value!==dsKey) ||
      (!metadata.length && datasetId!==dsKey && !identifiers.length) ||
      need.tabs.some(tab=>tab.label==="元数据身份核对" && tab.rows?.length) ||
      profile.limitation?.includes("数据集边界框与官方坐标不一致")) return false;
  // Only structured locations count. Geometry validation and actual cell
  // intersection remain the responsibility of the spatial consumer.
  return !!(points.length || profile.extent==="world" || profile.area?.coordinates?.length);
}

/** Call inside the snapshot used to publish or read the grant. */
export async function readPublishedPapers(db:PoolClient,ids:string[]) {
  return readPublished(db,ids,db);
}

async function readPublished(db:PoolClient,ids:string[],owner:object) {
  const h=await snapshotHead(db,owner);
  const {rows}=await db.query<{ds_key:string;id:string;record:PaperRecord}>(`
    SELECT c.ds_key,c.id,v.record FROM unnest($1::text[]) WITH ORDINALITY AS x(id,i)
    JOIN paper_catalog_versions v ON v.id=x.id
    JOIN paper_catalog_current c ON c.ds_key=v.ds_key AND c.id=v.id ORDER BY x.i`,[ids]);
  return {generation:h.generation_token,revision:h.revision_token,records:publishedRows(h,rows,true)};
}

function visibleHead(h:Head):PaperProjectionHead {
  return {revision:h.revision_token,generation:h.generation_token,
    publishedCount:Number(h.published_count),versionCount:Number(h.version_count)};
}
function checkRecords(records:PaperRecord[]) {
  if (!records.every(record=>validPaperRecord(record) && !record.catalogSummary))
    throw Error("论文记录缺少完整的文献资料依据。");
}

export async function inspectPaperCatalog(pool:Pick<Pool,"query">) {
  const {rows} = await pool.query<{name:string|null}>("SELECT to_regclass('paper_catalog_head')::text AS name");
  if (rows[0].name) {
    const row = (await pool.query<Head>("SELECT * FROM paper_catalog_head WHERE singleton")).rows[0];
    if (row?.initialized) return {initialized:true,...visibleHead(row),catalog:publicCatalogStatus(row.catalog)};
  }
  return {initialized:false,revision:null,generation:null,publishedCount:0,versionCount:0};
}

export async function postgresPaperCatalog(pool:Pool,{initializeSchema=true}:{initializeSchema?:boolean}={}) {
  // Keep no full documents or publisher-private fields in the query index.
  // Snapshot tuple changes (including grants) invalidate even unchanged revision labels.
  const keywordIndexes=new WeakMap<Head,SearchDocument[]>();
  async function transaction<T>(work:(db:PoolClient)=>Promise<T>, readOnly=false) {
    const db = await pool.connect();
    try {
      await db.query(readOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
      const result = await work(db);
      await db.query("COMMIT");
      return result;
    } catch(error) {
      await db.query("ROLLBACK").catch(()=>{});
      throw error;
    } finally {db.release();}
  }
  if (initializeSchema) await transaction(async db=>{
    await db.query("SELECT pg_advisory_xact_lock(7142532::bigint)");
    await db.query(`
      CREATE TABLE IF NOT EXISTS paper_catalog_head (
        singleton boolean PRIMARY KEY CHECK(singleton),
        initialized boolean NOT NULL DEFAULT false, clock bigint NOT NULL DEFAULT 0, floor bigint NOT NULL DEFAULT 0,
        revision_token uuid NOT NULL, generation_token uuid NOT NULL, generation bigint NOT NULL DEFAULT 0,
        published_count bigint NOT NULL DEFAULT 0, version_count bigint NOT NULL DEFAULT 0,
        catalog jsonb NOT NULL, migration_id text, public_map_policy integer NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS paper_catalog_versions (
        id text COLLATE "C" PRIMARY KEY, ds_key text COLLATE "C" NOT NULL, record jsonb NOT NULL,
        last_changed_generation bigint NOT NULL, UNIQUE(ds_key,id)
      );
      CREATE TABLE IF NOT EXISTS paper_catalog_current (
        ds_key text COLLATE "C" PRIMARY KEY, id text COLLATE "C" NOT NULL, watermark bigint NOT NULL,
        FOREIGN KEY(ds_key,id) REFERENCES paper_catalog_versions(ds_key,id)
      );
      CREATE INDEX IF NOT EXISTS paper_catalog_versions_changes ON paper_catalog_versions(last_changed_generation,id);
      CREATE TABLE IF NOT EXISTS paper_catalog_generations (
        generation bigint PRIMARY KEY, token uuid NOT NULL UNIQUE
      );
      CREATE TABLE IF NOT EXISTS paper_spatial_grants (
        generation uuid NOT NULL, revision uuid NOT NULL, purpose text NOT NULL, source text NOT NULL,
        authorization_revision text NOT NULL, manifest text NOT NULL, checksum text NOT NULL,
        PRIMARY KEY(generation,revision,purpose,source),
        UNIQUE(purpose,source,authorization_revision)
      );
      CREATE TABLE IF NOT EXISTS paper_comparison_entries (
        generation uuid NOT NULL, revision uuid NOT NULL, authorization_revision text NOT NULL UNIQUE,
        manifest text NOT NULL, checksum text NOT NULL, PRIMARY KEY(generation,revision)
      );`);
    await db.query(`INSERT INTO paper_catalog_head(singleton,revision_token,generation_token,catalog)
      VALUES(true,$1,$2,$3::jsonb) ON CONFLICT(singleton) DO NOTHING`,[randomUUID(),randomUUID(),JSON.stringify(emptyStatus)]);
  });

  async function head(db:Pick<Pool,"query">,lock=false,initialized=true):Promise<Head> {
    if(!lock && initialized)return snapshotHead(db,pool);
    const row = (await db.query<Head>("SELECT * FROM paper_catalog_head WHERE singleton"+(lock ? " FOR UPDATE" : ""))).rows[0];
    if (initialized && !row.initialized) throw new PaperCatalogUninitialized();
    return row;
  }
  const nextGeneration = (h:Head) => (BigInt(h.generation)+1n).toString();
  async function advance(db:PoolClient,next:string) {
    const token=randomUUID();
    await db.query("INSERT INTO paper_catalog_generations VALUES($1,$2)",[next,token]);
    await db.query("DELETE FROM paper_catalog_generations WHERE generation <= $1::bigint-128",[next]);
    return token;
  }
  async function archive(db:PoolClient,records:PaperRecord[],generation:string) {
    let inserted = 0;
    for (let i=0;i<records.length;i+=250) {
      const values = JSON.stringify(records.slice(i,i+250).map(record=>({ds_key:record.dsKey,id:record.id,record})));
      const source = "jsonb_to_recordset($1::jsonb) AS x(ds_key text,id text,record jsonb)";
      inserted += (await db.query(`INSERT INTO paper_catalog_versions(id,ds_key,record,last_changed_generation)
        SELECT id,ds_key,record,$2 FROM ${source} ON CONFLICT(id) DO NOTHING`,[values,generation])).rowCount ?? 0;
      const conflict = await db.query(`SELECT 1 FROM ${source} JOIN paper_catalog_versions v ON v.id=x.id
        WHERE (v.ds_key,v.record) IS DISTINCT FROM (x.ds_key,x.record) LIMIT 1`,[values]);
      if (conflict.rowCount) throw Error("同一论文内容 ID 对应不同记录，已保留原版本。");
    }
    return inserted;
  }
  async function replacement(db:PoolClient,h:Head,snapshot:PaperCatalogSnapshot,migrationId?:string) {
    if (controlledPublicationEnabled(h.catalog))
      throw Error("受控发布已启用，旧全量目录替换已拒绝；当前目录与受控状态未修改。");
    const next=nextGeneration(h),versions = await archive(db,snapshot.records,next);
    const watermark = (BigInt(h.clock)+1n).toString();
    await db.query(`CREATE TEMP TABLE paper_replacement (
      ds_key text COLLATE "C" PRIMARY KEY,id text COLLATE "C" NOT NULL) ON COMMIT DROP`);
    for (let i=0;i<snapshot.published.length;i+=500) {
      const links=snapshot.published.slice(i,i+500);
      await db.query("INSERT INTO paper_replacement SELECT * FROM unnest($1::text[],$2::text[])",[
        links.map(link=>link.dsKey),links.map(link=>link.id),
      ]);
    }
    const changed = (await db.query<{changed:boolean}>(`
      SELECT EXISTS(SELECT 1 FROM paper_replacement n FULL JOIN paper_catalog_current c USING(ds_key)
        WHERE n.id IS DISTINCT FROM c.id) OR $1::jsonb IS DISTINCT FROM $2::jsonb AS changed`,
      [JSON.stringify(h.catalog),JSON.stringify(snapshot.catalog)])).rows[0].changed || !h.initialized;
    if (changed) await db.query(`WITH changed AS (
      SELECT c.id AS old_id,n.id AS new_id FROM paper_replacement n FULL JOIN paper_catalog_current c USING(ds_key)
      WHERE n.id IS DISTINCT FROM c.id)
      UPDATE paper_catalog_versions SET last_changed_generation=$1
      WHERE id IN (SELECT old_id FROM changed UNION SELECT new_id FROM changed)`,[next]);
    await db.query("DELETE FROM paper_catalog_current");
    await db.query("INSERT INTO paper_catalog_current SELECT ds_key,id,$1 FROM paper_replacement",[watermark]);
    const generationChanged=changed || versions>0;
    const saved = (await db.query<Head>(`UPDATE paper_catalog_head SET initialized=true,clock=$1,floor=$1,catalog=$2::jsonb,
      published_count=$3,version_count=version_count+$4,revision_token=$5,generation=$6,generation_token=$7,
      migration_id=COALESCE($8,migration_id) WHERE singleton RETURNING *`,[
      watermark,JSON.stringify(snapshot.catalog),snapshot.published.length,versions,changed ? randomUUID() : h.revision_token,
      generationChanged ? next : h.generation,generationChanged ? await advance(db,next) : h.generation_token,migrationId ?? null,
    ])).rows[0];
    return visibleHead(saved);
  }
  async function legacyExists(db:PoolClient) {
    return (await db.query<{table:string|null}>("SELECT to_regclass('discovery_papers')::text AS table")).rows[0].table !== null;
  }

  return {
    /** Explicit operator migration for an approved copy only. Neither reads
     * nor a normal restart may change a published head or infer old grants. */
    async upgradePublicMap(expected:Pick<PaperProjectionHead,"generation"|"revision">) {
      return transaction(async db=>{
        await db.query("SELECT pg_advisory_xact_lock(7142532::bigint)");
        const prior=await head(db,true);
        if (prior.public_map_policy===1) return {state:"current" as const,head:visibleHead(prior)};
        if (prior.public_map_policy!==undefined || prior.generation_token!==expected.generation ||
            prior.revision_token!==expected.revision) throw new PaperCatalogGenerationChanged();
        await db.query("ALTER TABLE paper_catalog_head ADD COLUMN public_map_policy integer NOT NULL DEFAULT 1");
        const next=nextGeneration(prior);
        const touched=await db.query(`UPDATE paper_catalog_versions SET last_changed_generation=$1
          WHERE id IN (SELECT id FROM paper_catalog_current)`,[next]);
        if (touched.rowCount!==Number(prior.published_count)) throw Error("当前发布计数不一致，未升级地图投影。");
        const saved=await db.query<Head>(`UPDATE paper_catalog_head SET generation=$1,
          generation_token=$2,revision_token=$3,clock=clock+1,floor=clock+1 WHERE singleton RETURNING *`,
          [next,await advance(db,next),randomUUID()]);
        return {state:"upgraded" as const,head:visibleHead(saved.rows[0])};
      });
    },
    async beginLookup(name="") {
      if(process.env.ONEEARTH_DISCOVERY_PUBLISHED_ONLY==="1"){
        const h=await head(pool);
        const identity=paperNameIdentity(name);
        if(identity.kind==="unique"&&authorityFor(h).deniedNames.has("doi:"+identity.doi))
          throw Error("指定资料未获当前检索许可。");
        return h.clock;
      }
      const result = await pool.query<{clock:string;catalog:InternalCatalogStatus}>(`UPDATE paper_catalog_head SET clock=clock+1
        WHERE singleton AND initialized RETURNING clock,catalog`);
      if (!result.rowCount) throw new PaperCatalogUninitialized();
      const {catalog}=result.rows[0];
      const controlled=readControlledPublicationMetadata(catalog[controlledPublicationMetadataKey]);
      if (!controlled && controlledPublicationEnabled(catalog)) throw Error("受控目录状态缺失");
      const identity=paperNameIdentity(name);
      if (identity.kind==="unique" && controlled?.revocations.some(row=>
        !row.restoredAt && row.dsKey.toLowerCase()==="doi:"+identity.doi))
        throw Error("指定资料未获当前检索许可。");
      return result.rows[0].clock;
    },
    async publishLookup(records:PaperRecord[],stamp:string,signal?:AbortSignal) {
      signal?.throwIfAborted();
      checkRecords(records);
      if (!records.length || process.env.ONEEARTH_DISCOVERY_PUBLISHED_ONLY==="1") return [];
      return transaction(async db=>{
        const h = await head(db,true);
        signal?.throwIfAborted();
        if (!/^\d+$/.test(stamp) || BigInt(stamp)<1n || BigInt(stamp)>BigInt(h.clock))
          throw Error("论文查询水位无效。");
        const controlled=readControlledPublicationMetadata(h.catalog[controlledPublicationMetadataKey]);
        if (!controlled && controlledPublicationEnabled(h.catalog)) throw Error("受控目录状态缺失");
        const protectedKey=(key:string)=>/^doi:/i.test(key)?key.toLowerCase():key;
        const protectedKeys=new Set([...(controlled?.records??[]),...(controlled?.revocations??[])].map(row=>protectedKey(row.dsKey)));
        // Authority/revocation protection precedes archive and current writes:
        // query heat can never create history for, overwrite, or revive these keys.
        const eligible=records.filter(record=>!protectedKeys.has(protectedKey(record.dsKey)));
        if (!eligible.length) return [];
        if (eligible.some(r=>"questionPublication" in r)) throw Error("检索结果不能签发题目关联");
        const next=nextGeneration(h),versions = await archive(db,eligible,next);
        const changes = new Set<string>();
        const admitted:string[]=[];
        let added=0;
        if (BigInt(stamp)>BigInt(h.floor)) {
          const unique = new Map(eligible.map(record=>[record.dsKey,record]));
          const current = (await db.query<{ds_key:string;id:string;watermark:string;sourceOwned:boolean}>(`
            SELECT c.ds_key,c.id,c.watermark,v.record ? 'assertionCatalogKind' AS "sourceOwned"
            FROM paper_catalog_current c JOIN paper_catalog_versions v ON v.id=c.id WHERE c.ds_key=ANY($1::text[])`,[[...unique.keys()]])).rows;
          const byKey = new Map(current.map(row=>[row.ds_key,row]));
          for (const record of unique.values()) {
            const old=byKey.get(record.dsKey);
            if (old && (old.sourceOwned||BigInt(old.watermark)>=BigInt(stamp))) continue;
            await db.query(`INSERT INTO paper_catalog_current(ds_key,id,watermark) VALUES($1,$2,$3)
              ON CONFLICT(ds_key) DO UPDATE SET id=EXCLUDED.id,watermark=EXCLUDED.watermark`,[record.dsKey,record.id,stamp]);
            admitted.push(record.id);
            if (!old) added++;
            if (old?.id !== record.id) {
              changes.add(record.id);
              if (old) changes.add(old.id);
            }
          }
        }
        if (changes.size) await db.query("UPDATE paper_catalog_versions SET last_changed_generation=$1 WHERE id=ANY($2::text[])",
          [next,[...changes]]);
        if (changes.size || versions) await db.query(`UPDATE paper_catalog_head SET published_count=published_count+$1,
          version_count=version_count+$2,revision_token=$3,generation=$4,generation_token=$5,
          catalog=CASE WHEN $1::bigint>0 AND catalog->>'source' NOT IN ($6,$7)
            THEN jsonb_set(catalog,'{complete}','false'::jsonb) ELSE catalog END WHERE singleton`,
          [added,versions,changes.size ? randomUUID() : h.revision_token,next,await advance(db,next),
            previousAssertionMetadataSource,assertionCatalogSource]);
        signal?.throwIfAborted();
        return admitted;
      });
    },
    async replaceCatalog(records:PaperRecord[],info:Omit<CatalogStatus,"complete">) {
      checkRecords(records);
      if (new Set(records.map(r=>r.dsKey)).size !== records.length || !Number.isSafeInteger(info.sourceTotal) ||
        !Number.isSafeInteger(info.filteredOut) || info.filteredOut<0 || records.length+info.filteredOut!==info.sourceTotal)
        throw Error("全量目录的记录数、去重或证据校验未通过。");
      return transaction(async db=>{
        const locked=(await db.query<{locked:boolean}>("SELECT pg_try_advisory_xact_lock($1::bigint) AS locked",[catalogueSyncLock])).rows[0].locked;
        if(!locked)throw Error("断言目录同步已在运行，未替换当前目录。");
        return replacement(db,await head(db,true),{
          records,published:records.map(r=>({dsKey:r.dsKey,id:r.id})),catalog:{...info,complete:true},
        });
      });
    },
    async publishAssertionMetadata(records:PaperRecord[],info:{metadataSha:string;updatedAt:string}) {
      checkRecords(records);
      if(!records.length||records.some(row=>!row.assertionCatalogKind||!row.dsKey.startsWith("doi:"))||
        !/^[a-f0-9]{64}$/.test(info.metadataSha)||!Number.isFinite(Date.parse(info.updatedAt)))
        throw Error("断言元数据发布缺少可核对的完整快照。");
      return transaction(async db=>{
        await db.query(`CREATE TEMP TABLE assertion_metadata_stage (
          ds_key text COLLATE "C" PRIMARY KEY,id text COLLATE "C" NOT NULL UNIQUE,record jsonb NOT NULL) ON COMMIT DROP`);
        for(let offset=0;offset<records.length;offset+=250) {
          const rows=records.slice(offset,offset+250).map(record=>({ds_key:record.dsKey,id:record.id,record}));
          await db.query(`INSERT INTO assertion_metadata_stage SELECT *
            FROM jsonb_to_recordset($1::jsonb) AS data(ds_key text,id text,record jsonb)`,[JSON.stringify(rows)]);
        }
        const h=await head(db,true);
        if (controlledPublicationEnabled(h.catalog))
          throw Error("受控发布已启用，旧断言元数据同步已拒绝；当前目录与受控状态未修改。");
        const {rows:[delta]}=await db.query<{changed:string;added:string;retired:string;conflict:boolean}>(`
          SELECT count(*) FILTER (WHERE c.id IS DISTINCT FROM s.id) AS changed,
            count(*) FILTER (WHERE c.id IS NULL) AS added,
            (SELECT count(*) FROM paper_catalog_current existing JOIN paper_catalog_versions v ON v.id=existing.id
              WHERE v.record ? 'assertionCatalogKind'
                AND NOT EXISTS (SELECT 1 FROM assertion_metadata_stage n WHERE n.ds_key=existing.ds_key)) AS retired,
            EXISTS (SELECT 1 FROM assertion_metadata_stage n JOIN paper_catalog_versions v ON v.id=n.id
              WHERE (v.ds_key,v.record) IS DISTINCT FROM (n.ds_key,n.record)) AS conflict
          FROM assertion_metadata_stage s LEFT JOIN paper_catalog_current c USING(ds_key)`);
        if(delta.conflict)throw Error("断言元数据内容 ID 冲突，保留原目录。");
        const changed=Number(delta.changed),added=Number(delta.added),retired=Number(delta.retired);
        const preservedCurrent=Number(h.published_count)-records.length+added-retired;
        if(!changed&&!retired&&h.catalog.source===assertionCatalogSource&&h.catalog.metadataSha===info.metadataSha&&
          h.catalog.sourceTotal===records.length&&h.catalog.complete)
          return {...visibleHead(h),state:"unchanged" as const,preservedCurrent,changed,added,retired};
        const next=nextGeneration(h),watermark=(BigInt(h.clock)+1n).toString();
        const versions=(await db.query(`INSERT INTO paper_catalog_versions(id,ds_key,record,last_changed_generation)
          SELECT id,ds_key,record,$1 FROM assertion_metadata_stage ON CONFLICT(id) DO NOTHING`,[next])).rowCount??0;
        await db.query(`WITH changed AS (
          SELECT c.id AS old_id,s.id AS new_id FROM assertion_metadata_stage s LEFT JOIN paper_catalog_current c USING(ds_key)
          WHERE c.id IS DISTINCT FROM s.id), retired AS (
          SELECT existing.id FROM paper_catalog_current existing JOIN paper_catalog_versions v ON v.id=existing.id
          WHERE v.record ? 'assertionCatalogKind'
            AND NOT EXISTS (SELECT 1 FROM assertion_metadata_stage n WHERE n.ds_key=existing.ds_key))
          UPDATE paper_catalog_versions SET last_changed_generation=$1
          WHERE id IN (SELECT old_id FROM changed UNION SELECT new_id FROM changed UNION SELECT id FROM retired)`,[next]);
        if(retired)await db.query(`DELETE FROM paper_catalog_current existing USING paper_catalog_versions v
          WHERE v.id=existing.id AND v.record ? 'assertionCatalogKind'
            AND NOT EXISTS (SELECT 1 FROM assertion_metadata_stage n WHERE n.ds_key=existing.ds_key)`);
        await db.query(`INSERT INTO paper_catalog_current(ds_key,id,watermark)
          SELECT s.ds_key,s.id,$1 FROM assertion_metadata_stage s LEFT JOIN paper_catalog_current c USING(ds_key)
          WHERE c.id IS DISTINCT FROM s.id
          ON CONFLICT(ds_key) DO UPDATE SET id=EXCLUDED.id,watermark=EXCLUDED.watermark`,[watermark]);
        const catalog:CatalogStatus={complete:true,source:assertionCatalogSource,sourceTotal:records.length,
          filteredOut:0,metadataSha:info.metadataSha,updatedAt:info.updatedAt};
        const saved=(await db.query<Head>(`UPDATE paper_catalog_head SET clock=$1,floor=$1,catalog=$2::jsonb,
          published_count=published_count+$3,version_count=version_count+$4,revision_token=$5,generation=$6,generation_token=$7
          WHERE singleton RETURNING *`,[watermark,JSON.stringify(catalog),added-retired,versions,randomUUID(),next,await advance(db,next)])).rows[0];
        return {...visibleHead(saved),state:"published" as const,preservedCurrent,changed,added,retired};
      });
    },
    async initializeEmpty() {
      return transaction(async db=>{
        const h = await head(db,true,false);
        if (h.initialized) {
          if (h.migration_id === "empty") return visibleHead(h);
          throw Error("论文发布目录已经存在。");
        }
        if (await legacyExists(db) && (await db.query("SELECT 1 FROM discovery_papers LIMIT 1")).rowCount)
          throw Error("发现库存在旧论文记录，请使用旧目录快照迁移。");
        return replacement(db,h,{records:[],published:[],catalog:emptyStatus},"empty");
      });
    },
    async importLegacy(snapshot:PaperCatalogSnapshot,digest:string) {
      checkRecords(snapshot.records);
      return transaction(async db=>{
        const h = await head(db,true,false);
        const id = "sqlite-v2:"+digest;
        if (h.migration_id === id) return {...visibleHead(h),alreadyImported:true};
        if (h.initialized) throw Error("目标库已经初始化，旧快照不能覆盖当前发布。");
        const records = [...snapshot.records];
        // Older task archives can supply exact IDs only. Publish exclusively the SQLite head.
        if (await legacyExists(db)) {
          const known = new Set(records.map(record=>record.id));
          const legacy = (await db.query<{id:string;record:unknown}>("SELECT id,record FROM discovery_papers")).rows;
          for (const row of legacy) if (!known.has(row.id)) {
            if (!validPaperRecord(row.record) || row.id!==row.record.id || row.record.catalogSummary)
              throw Error("旧发现任务含无效论文记录，未发布不完整迁移。");
            records.push(row.record);
          }
        }
        const result = await replacement(db,h,{...snapshot,records},id);
        return {...result,alreadyImported:false};
      });
    },
    /** Archive lookup only. Never use history as a publication check. */
    async getMany(ids:string[]) {
      await head(pool);
      if (!ids.length) return [];
      const {rows} = await pool.query<{record:PaperRecord}>(`
        SELECT p.record FROM unnest($1::text[]) WITH ORDINALITY AS x(id,i)
        JOIN paper_catalog_versions p ON p.id=x.id ORDER BY x.i`,[ids]);
      return rows.map(row=>row.record);
    },
    async searchPublished(plan:PaperPlan,limit:number,signal:AbortSignal){
      signal.throwIfAborted();
      if(!Number.isSafeInteger(limit)||limit<1||limit>24)throw Error("候选数量无效。");
      return transaction(async db=>{
        const h=await snapshotHead(db,pool);
        let docs=keywordIndexes.get(h);
        if(!docs){
          docs=[];
          let cursor="";
          for(;;){
            signal.throwIfAborted();
            const {rows}=await db.query<{ds_key:string;id:string;record:PaperRecord}>(`
              SELECT c.ds_key,c.id,v.record FROM paper_catalog_current c
              JOIN paper_catalog_versions v ON v.id=c.id AND v.ds_key=c.ds_key
              WHERE c.ds_key>$1 ORDER BY c.ds_key LIMIT 500`,[cursor]);
            for(const record of publishedRows(h,rows,true)){
              const doc=paperDocument(record);
              if(doc)docs.push(doc);
            }
            if(rows.length<500)break;
            cursor=rows[rows.length-1].ds_key;
          }
          signal.throwIfAborted();
          keywordIndexes.set(h,docs);
        }
        const {ids,truncated,notices}=regionalPapers(plan,docs,limit);
        signal.throwIfAborted();
        const {records}=ids.length?await readPublished(db,ids,pool):{records:[]};
        signal.throwIfAborted();
        if(records.length!==ids.length)throw Error("目录候选无法按原发布版本核实。");
        return {records,truncated,notices};
      },true);
    },
    async matchPublishedKeys(keys:string[],signal?:AbortSignal) {
      signal?.throwIfAborted();
      if(!Array.isArray(keys)||keys.some(key=>!boundedText(key)))throw Error("资料身份无效。");
      const requested=[...new Set(keys)];
      if(!requested.length)return [];
      return transaction(async db=>{
        const h=await head(db);
        signal?.throwIfAborted();
        const {rows}=await db.query<{ds_key:string;id:string;record:PaperRecord}>(`
          SELECT c.ds_key,c.id,v.record FROM unnest($1::text[]) WITH ORDINALITY AS x(ds_key,i)
          JOIN paper_catalog_current c ON c.ds_key=x.ds_key
          JOIN paper_catalog_versions v ON v.id=c.id AND v.ds_key=c.ds_key ORDER BY x.i`,[requested]);
        signal?.throwIfAborted();
        return publishedRows(h,rows,true);
      },true);
    },
    async getPublished(ids:string[]) {
      return transaction(db=>readPublished(db,ids,pool),true);
    },
    projectionGrant:spatialGrantReader(pool,async()=>visibleHead(await head(pool)),
      async ids=>(await transaction(db=>readPublished(db,ids,pool),true)).records),
    studyDirectory:studyDirectory(pool,async()=>visibleHead(await head(pool)),
      async ids=>(await transaction(db=>readPublished(db,ids,pool),true)).records),
    comparisonEntry:comparisonEntryReader(pool,async()=>visibleHead(await head(pool)),
      async ids=>(await transaction(db=>readPublished(db,ids,pool),true)).records),
    async page(cursor:string,limit:number):Promise<CatalogPage> {
      return transaction(async db=>{
        const h=await head(db),current=visibleHead(h);
        const {rows} = await db.query<{ds_key:string;id:string;record:PaperRecord}>(`
          SELECT c.ds_key,c.id,v.record FROM paper_catalog_current c JOIN paper_catalog_versions v ON v.id=c.id
          WHERE c.ds_key>$1 ORDER BY c.ds_key LIMIT $2`,[cursor,limit+1]);
        const selected=rows.slice(0,limit);
        return {records:publishedRows(h,selected),nextCursor:rows.length>limit ? selected.at(-1)!.ds_key : null,
          total:current.publishedCount,catalog:{...publicCatalogStatus(h.catalog),total:current.publishedCount},cached:true,revision:current.revision};
      },true);
    },
    async status() {
      const row=await head(pool);
      return {...publicCatalogStatus(row.catalog),total:Number(row.published_count),...visibleHead(row)};
    },
    async projectionHead():Promise<PaperProjectionResult> {
      return {operation:"head",...visibleHead(await head(pool))};
    },
    async projectionPage(generation:string,cursor:string,limit:number,baseGeneration?:string):Promise<PaperProjectionResult> {
      return transaction(async db=>{
        const h=await head(db),current=visibleHead(h);
        if (current.generation!==generation) throw new PaperCatalogGenerationChanged();
        let base:string|undefined;
        if (baseGeneration !== undefined) {
          base = (await db.query<{generation:string}>("SELECT generation FROM paper_catalog_generations WHERE token::text=$1",
            [baseGeneration])).rows[0]?.generation;
          if (!base || BigInt(base)>BigInt(h.generation)) throw new PaperCatalogBaseUnavailable();
        }
        const {rows}=await db.query<{ds_key:string;id:string;record:PaperRecord;published:boolean}>(`
          SELECT v.ds_key,v.id,v.record,c.id IS NOT NULL AS published FROM paper_catalog_versions v
          LEFT JOIN paper_catalog_current c ON c.ds_key=v.ds_key AND c.id=v.id
          WHERE v.id>$1 ${base ? "AND v.last_changed_generation>$3" : ""} ORDER BY v.id LIMIT $2`,
          base ? [cursor,limit+1,base] : [cursor,limit+1]);
        const selected=rows.slice(0,limit);
        const visible=new Set(h.public_map_policy===1
          ?publishedRows(h,selected.filter(row=>row.published),true).filter(publicMapRecord).map(row=>row.id):[]);
        const entries=selected.map(({record,published}): PaperMapEntry=>{
          const {area,areaBasis,coverage,extent,role,spatial,utcWindow,years}=record.need.profile!;
          return {id:record.id,dsKey:record.dsKey,title:record.need.product,type:record.need.type,
            source:record.need.source,points:record.points,profile:{area,areaBasis,coverage,extent,role,spatial,utcWindow,years},
            published,...(published && visible.has(record.id)?{publicMap:true as const}:{})};
        });
        // Count the delta once under the first page's repeatable-read snapshot.
        // A missing pair of change rows can leave both full-catalog counts intact.
        const deltaTotal=base!==undefined && !cursor ? Number((await db.query<{total:string}>(
          "SELECT count(*) AS total FROM paper_catalog_versions WHERE last_changed_generation>$1",[base])).rows[0].total) : undefined;
        return {operation:"page",...current,...(baseGeneration!==undefined ? {baseGeneration} : {}),
          ...(deltaTotal===undefined?{}:{deltaTotal}),entries:withoutQueryHighlight(entries),
          nextCursor:rows.length>limit ? entries.at(-1)!.id : null};
      },true);
    },
    async archiveRecords(records:PaperRecord[]) {
      checkRecords(records);
      if (!records.length) return;
      await transaction(async db=>{
        const h=await head(db,true),next=nextGeneration(h),versions=await archive(db,records,next);
        if (versions) await db.query(`UPDATE paper_catalog_head SET version_count=version_count+$1,generation=$2,generation_token=$3
          WHERE singleton`,[versions,next,await advance(db,next)]);
      });
    },
    async importDiscoveryHistory() {
      return transaction(async db=>{
        const h=await head(db,true,false);
        const id="v1-discovery-history";
        if (h.migration_id===id) return {...visibleHead(h),alreadyImported:true};
        if (h.initialized) throw Error("目标库已经初始化，旧任务历史不能覆盖当前发布。");
        const records=new Map<string,PaperRecord>(),byKey=new Map<string,string>();
        if (await legacyExists(db)) {
          for (const {id,record} of (await db.query<{id:string;record:unknown}>("SELECT id,record FROM discovery_papers")).rows) {
            if (!validPaperRecord(record) || record.id!==id || record.catalogSummary) throw Error("旧发现任务含无效论文记录。");
            records.set(id,record);
          }
          const terminal=(await db.query<{papers:PaperRecord[]}>(`
            SELECT e.payload->'result'->'papers' AS papers FROM discovery_tasks t JOIN LATERAL (
              SELECT seq,payload FROM discovery_events WHERE id=t.id ORDER BY seq DESC LIMIT 1
            ) e ON true WHERE t.status='complete' AND jsonb_typeof(e.payload->'result'->'papers')='array' ORDER BY e.seq`)).rows;
          for (const row of terminal) {
            checkRecords(row.papers);
            for (const record of row.papers) {if (!records.has(record.id)) records.set(record.id,record);byKey.set(record.dsKey,record.id);}
          }
        }
        const result=await replacement(db,h,{
          records:[...records.values()],published:[...byKey].map(([dsKey,id])=>({dsKey,id})),
          catalog:{...emptyStatus,source:"旧发现任务终态有限回放，历史正式发布不可恢复"},
        },id);
        return {...result,alreadyImported:false};
      });
    },
    async exportSnapshot():Promise<PaperCatalogSnapshot> {
      return transaction(async db=>{
        const h=await head(db);
        const versions=await db.query<{record:PaperRecord}>("SELECT record FROM paper_catalog_versions ORDER BY id");
        const links=await db.query<{dsKey:string;id:string}>('SELECT ds_key AS "dsKey",id FROM paper_catalog_current ORDER BY ds_key');
        return {records:versions.rows.map(row=>row.record),published:links.rows,catalog:publicCatalogStatus(h.catalog)};
      },true);
    },
  };
}
export type PostgresPaperCatalog = Awaited<ReturnType<typeof postgresPaperCatalog>>;
