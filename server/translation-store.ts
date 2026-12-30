import {createHash} from "node:crypto";
import type {Pool} from "pg";

type DB = Pick<Pool,"query">;
export type Source = {kind:"question"|"dataset"|"paper"|"usage";hash:string;original:string};
export type Translation = Source & {shortZh:string;fullZh:string;status:"seed"|"machine"|"reviewed";revision:string};
export type Job = Source & {lease:string;attempt:number};

const identityColumns = `
  kind text NOT NULL CHECK (kind IN ('question','dataset','paper','usage')),
  hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  lang text NOT NULL DEFAULT 'zh-CN' CHECK (lang='zh-CN'),
  original text NOT NULL CHECK (original<>'' AND hash=encode(sha256(convert_to(original,'UTF8')),'hex')),
  PRIMARY KEY (kind,hash,lang)`;

export async function migrateTranslations(db:DB):Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS content_translations (
    ${identityColumns},
    short_zh text NOT NULL DEFAULT '',
    full_zh text NOT NULL DEFAULT '',
    status text NOT NULL CHECK (status IN ('seed','machine','reviewed')),
    revision text NOT NULL CHECK (revision<>''),
    seed_short boolean NOT NULL DEFAULT false,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (short_zh<>'' OR full_zh<>'')
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS translation_jobs (
    ${identityColumns},
    priority integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','leased','done','failed')),
    attempt integer NOT NULL DEFAULT 0 CHECK (attempt BETWEEN 0 AND 3),
    available_at timestamptz NOT NULL DEFAULT now(),
    lease text,
    lease_until timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((status='leased' AND lease IS NOT NULL AND lease_until IS NOT NULL)
        OR (status<>'leased' AND lease IS NULL AND lease_until IS NULL))
  )`);
  await db.query(`CREATE INDEX IF NOT EXISTS translation_jobs_claim_idx ON translation_jobs
    (priority DESC,available_at,created_at,kind,hash) WHERE status IN ('queued','leased')`);
  await db.query(`CREATE TABLE IF NOT EXISTS scientific_terminology (
    source_term text PRIMARY KEY CHECK (btrim(source_term)<>''),
    zh_term text NOT NULL CHECK (btrim(zh_term)<>''),
    version text NOT NULL CHECK (btrim(version)<>'')
  )`);
}

function source(row:Source):Source {
  const {kind,hash}=row;
  const original=row.original.trim();
  if (!["question","dataset","paper","usage"].includes(kind) || !original || original.includes("\0") ||
      Buffer.from(original,"utf8").toString("utf8")!==original ||
      createHash("sha256").update(original,"utf8").digest("hex")!==hash)
    throw new TypeError("Invalid translation source or SHA-256");
  return {kind,hash,original};
}

function translation(row:Translation):Translation {
  const {status}=row;
  const shortZh=row.shortZh.trim(),fullZh=row.fullZh.trim(),revision=row.revision.trim();
  if (!["seed","machine","reviewed"].includes(status) || !revision || (!shortZh&&!fullZh))
    throw new TypeError("Invalid translation");
  return {...source(row),shortZh,fullZh,status,revision};
}

// Collapse repeated keys before INSERT. PostgreSQL cannot update a target twice
// in one statement. A seed short remains protected after a machine fills the body.
function batch(rows:Translation[]) {
  const groups=new Map<string,Partial<Record<Translation["status"],Translation>>>();
  for (const input of rows) {
    const row=translation(input),key=row.kind+":"+row.hash;
    const group=groups.get(key)??{};
    const prior=group.reviewed??group.seed??group.machine;
    if (prior && prior.original!==row.original) throw new TypeError("Translation source mismatch");
    group[row.status]=row;
    groups.set(key,group);
  }
  return Array.from(groups.values(),({reviewed,seed,machine})=>{
    const selected=reviewed??(seed?.fullZh?seed:machine?.fullZh?machine:seed??machine!);
    const seedShort=!reviewed && !!seed?.shortZh;
    return {...selected,shortZh:seedShort?seed!.shortZh:selected.shortZh,seedShort};
  });
}

const inputRows=`SELECT * FROM jsonb_to_recordset($1::jsonb) AS r(
  kind text,hash text,original text,"shortZh" text,"fullZh" text,status text,revision text,"seedShort" boolean)`;

// Resolve precedence against the locked row, including concurrent human edits.
// A conflicting original violates NOT NULL and rolls the whole statement back.
const keepBody=`t.full_zh<>'' AND (EXCLUDED.full_zh='' OR
  (t.status='seed' AND EXCLUDED.status='machine')) AND EXCLUDED.status<>'reviewed'`;
const upsert=`INSERT INTO content_translations AS t
  (kind,hash,original,short_zh,full_zh,status,revision,seed_short)
  SELECT kind,hash,original,"shortZh","fullZh",status,revision,"seedShort"
  FROM incoming ORDER BY kind,hash
  ON CONFLICT (kind,hash,lang) DO UPDATE SET
    original=CASE WHEN t.original=EXCLUDED.original THEN t.original END,
    short_zh=CASE
      WHEN EXCLUDED.status='reviewed' THEN EXCLUDED.short_zh
      WHEN t.seed_short AND NOT EXCLUDED.seed_short THEN t.short_zh
      ELSE COALESCE(NULLIF(EXCLUDED.short_zh,''),t.short_zh) END,
    seed_short=EXCLUDED.status<>'reviewed' AND (t.seed_short OR EXCLUDED.seed_short),
    full_zh=CASE WHEN ${keepBody} THEN t.full_zh ELSE EXCLUDED.full_zh END,
    status=CASE WHEN ${keepBody} THEN t.status ELSE EXCLUDED.status END,
    revision=CASE WHEN ${keepBody} THEN t.revision ELSE EXCLUDED.revision END,
    updated_at=clock_timestamp()
  WHERE t.status<>'reviewed' OR EXCLUDED.status='reviewed' OR t.original<>EXCLUDED.original`;

export async function saveTranslations(db:DB,rows:Translation[]):Promise<void> {
  if (!rows.length) return;
  await db.query(`WITH incoming AS (${inputRows}),
    completed AS (
      UPDATE translation_jobs j SET status='done',lease=NULL,lease_until=NULL,updated_at=clock_timestamp()
      FROM incoming i WHERE j.kind=i.kind AND j.hash=i.hash AND j.lang='zh-CN'
        AND j.original=i.original AND j.status IN ('queued','leased','failed') AND i."fullZh"<>''
    ) ${upsert}`,[JSON.stringify(batch(rows))]);
}

export async function readTranslations(db:DB,kind:Source["kind"],hashes:string[]):Promise<Translation[]> {
  if (!hashes.length) return [];
  const result=await db.query<Translation>(`SELECT kind,hash,original,short_zh AS "shortZh",full_zh AS "fullZh",status,revision
    FROM content_translations WHERE kind=$1 AND lang='zh-CN' AND hash=ANY($2::text[])`,[kind,hashes]);
  return result.rows;
}

function integer(n:number,min:number) {
  if (!Number.isInteger(n) || n<min || n>2147483647) throw new RangeError("Invalid queue parameter");
}

export async function enqueueTranslations(db:DB,rows:Source[],priority:number):Promise<number> {
  if (!rows.length) return 0;
  integer(priority,-2147483648);
  const result=await db.query(`INSERT INTO translation_jobs AS j (kind,hash,original,priority)
    SELECT DISTINCT r.kind,r.hash,r.original,$2::integer
    FROM jsonb_to_recordset($1::jsonb) AS r(kind text,hash text,original text)
    WHERE NOT EXISTS (SELECT 1 FROM content_translations t
      WHERE t.kind=r.kind AND t.hash=r.hash AND t.lang='zh-CN' AND t.full_zh<>'')
    ORDER BY r.kind,r.hash
    ON CONFLICT (kind,hash,lang) DO UPDATE SET priority=EXCLUDED.priority,updated_at=clock_timestamp(),
      original=CASE WHEN j.original=EXCLUDED.original THEN j.original END
    WHERE (j.status IN ('queued','leased') AND j.priority<EXCLUDED.priority) OR j.original<>EXCLUDED.original
    RETURNING 1`,[JSON.stringify(rows.map(source)),priority]);
  return result.rows.length;
}

export async function claimTranslations(db:DB,limit:number,leaseSeconds:number,minimumPriority?:number):Promise<Job[]> {
  integer(limit,0);
  integer(leaseSeconds,1);
  if (!limit) return [];
  const result=await db.query<Job>(`WITH candidates AS (
    SELECT j.kind,j.hash,j.lang FROM translation_jobs j
    WHERE j.lang='zh-CN' AND j.attempt<3 AND ($3::int IS NULL OR j.priority>=$3)
      AND ((j.status='queued' AND j.available_at<=statement_timestamp())
        OR (j.status='leased' AND j.lease_until<=statement_timestamp()))
      AND NOT EXISTS (SELECT 1 FROM content_translations t
        WHERE t.kind=j.kind AND t.hash=j.hash AND t.lang=j.lang AND t.full_zh<>'')
    ORDER BY j.priority DESC,j.available_at,j.created_at,j.kind,j.hash
    LIMIT $1 FOR UPDATE OF j SKIP LOCKED
  ), exhausted AS (
    SELECT kind,hash,lang FROM translation_jobs
    WHERE status='leased' AND attempt=3 AND lease_until<=statement_timestamp()
    FOR UPDATE SKIP LOCKED
  ), expired AS (
    UPDATE translation_jobs j SET status='failed',lease=NULL,lease_until=NULL,updated_at=clock_timestamp()
    FROM exhausted e WHERE (j.kind,j.hash,j.lang)=(e.kind,e.hash,e.lang)
  ), claimed AS (
    UPDATE translation_jobs j SET status='leased',attempt=j.attempt+1,lease=gen_random_uuid()::text,
      lease_until=clock_timestamp()+$2::integer*interval '1 second',updated_at=clock_timestamp()
    FROM candidates c WHERE (j.kind,j.hash,j.lang)=(c.kind,c.hash,c.lang)
    RETURNING j.*
  ) SELECT kind,hash,original,lease,attempt FROM claimed
    ORDER BY priority DESC,available_at,created_at,kind,hash`,[limit,leaseSeconds,minimumPriority??null]);
  return result.rows;
}

// A provider outage is not evidence against the translation. Refund only this
// worker's still-valid leases. Never overwrite a newer lease or a reviewed row.
export async function deferTranslations(db:DB,jobs:Job[],seconds:number):Promise<number> {
  integer(seconds,1);
  if (!jobs.length) return 0;
  const rows=jobs.map(j=>({...source(j),lease:j.lease,attempt:j.attempt}));
  const result=await db.query(`UPDATE translation_jobs j SET status='queued',attempt=j.attempt-1,
    available_at=clock_timestamp()+$2::integer*interval '1 second',lease=NULL,lease_until=NULL,updated_at=clock_timestamp()
    FROM jsonb_to_recordset($1::jsonb) AS r(kind text,hash text,original text,lease text,attempt integer)
    WHERE j.kind=r.kind AND j.hash=r.hash AND j.original=r.original AND j.lang='zh-CN'
      AND j.status='leased' AND j.attempt=r.attempt AND j.attempt>0 AND j.lease=r.lease
      AND j.lease_until>clock_timestamp() RETURNING 1`,[JSON.stringify(rows),seconds]);
  return result.rows.length;
}

export async function finishTranslation(db:DB,job:Job,row:Translation|null):Promise<boolean> {
  let expected:Source;
  try { expected=source(job); } catch { return false; }
  if (!job.lease || !Number.isInteger(job.attempt) || job.attempt<1 || job.attempt>3) return false;
  if (row!==null && (row.kind!==expected.kind || row.hash!==expected.hash ||
      row.original.trim()!==expected.original)) return false;
  const payload=row===null?null:JSON.stringify(batch([row]));
  // One statement: the lease update gates the write and any write failure rolls
  // back the lease update, even when db.query is dispatched by a connection pool.
  const result=await db.query<{accepted:boolean}>(`WITH finished AS (
    UPDATE translation_jobs SET
      status=CASE WHEN $1::jsonb IS NOT NULL THEN 'done' WHEN attempt>=3 THEN 'failed' ELSE 'queued' END,
      available_at=CASE WHEN $1::jsonb IS NULL AND attempt<3
        THEN clock_timestamp()+attempt*interval '30 seconds' ELSE available_at END,
      lease=NULL,lease_until=NULL,updated_at=clock_timestamp()
    WHERE kind=$2 AND hash=$3 AND lang='zh-CN' AND original=$4 AND lease=$5 AND attempt=$6
      AND status='leased' AND lease_until>clock_timestamp()
    RETURNING kind,hash,original
  ), incoming AS (
    SELECT r.* FROM (${inputRows}) r JOIN finished USING (kind,hash,original)
  ), written AS (${upsert} RETURNING 1)
  SELECT EXISTS(SELECT 1 FROM finished) AS accepted`,
    [payload,expected.kind,expected.hash,expected.original,job.lease,job.attempt]);
  return result.rows[0].accepted;
}
