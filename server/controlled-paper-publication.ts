import {checkedSpatialGrants,saveSpatialGrants,type SpatialGrantPublication,type HainaSnapshot} from "./spatial-grant-publication";
import {checkedComparisonEntry,saveComparisonEntry,type ComparisonEntryPublication} from "./comparison-entry";
import {randomUUID} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {Pool,PoolClient} from "pg";
import {validPaperRecord,type PaperRecord} from "../src/domain/paper-record";
import {
  controlledPublicationCatalogSource,
  controlledPublicationMetadataKey,
  controlledPublicationSchema,
  paperCatalogSyncLock,
  readControlledPublicationMetadata,
  readPublishedPapers,
  type CatalogStatus,
  type ControlledPublicationMetadata,
  type ControlledPublicationRecordMetadata,
  type ControlledPublicationRestorationMetadata,
  type ControlledPublicationRevocationMetadata,
} from "./postgres-paper-catalog";

export {
  controlledPublicationCatalogSource,
  controlledPublicationSchema,
} from "./postgres-paper-catalog";
export type {
  ControlledPublicationMetadata,
  ControlledPublicationRecordMetadata,
  ControlledPublicationRestorationMetadata,
  ControlledPublicationRevocationMetadata,
} from "./postgres-paper-catalog";

export type ControlledPublicationErrorCode =
  | "INVALID_REQUEST"
  | "UNINITIALIZED"
  | "HEAD_MISMATCH"
  | "CONFLICT"
  | "MISSING_TARGET"
  | "REVOKED_TARGET";

export class ControlledPublicationError extends Error {
  constructor(readonly code: ControlledPublicationErrorCode, message: string) {
    super(message);
    this.name = "ControlledPublicationError";
  }
}

export interface AuthorizedCatalogHead {
  revision: string;
  generation: string;
  publishedCount: number;
  versionCount: number;
}

export interface AuthorizedCatalogRecord {
  dsKey: string;
  id: string;
  record: PaperRecord;
  controlled: boolean;
  sourceVersion: string | null;
  authorizationRevision: string | null;
  publishedAt: string | null;
}

export interface AuthorizedCatalogRevocation {
  dsKey: string;
  id: string;
  revokedAt: string;
  sourceVersion: string;
  authorizationRevision: string;
  reason?: string;
  restoredAt?: string;
  restorationSourceVersion?: string;
  restorationAuthorizationRevision?: string;
}

export interface AuthorizedCatalogRestoration {
  dsKey: string;
  revokedId: string;
  restoredId: string;
  restoredAt: string;
  sourceVersion: string;
  authorizationRevision: string;
}

export interface CompleteAuthorizedCatalog {
  /** Complete snapshot of this local published catalogue, not an upstream EarthNano full enumeration. */
  scope: "local-published-catalog";
  upstreamComplete: false;
  complete: true;
  head: AuthorizedCatalogHead;
  catalog: CatalogStatus;
  sourceVersion: string | null;
  authorizationRevision: string | null;
  updatedAt: string | null;
  records: AuthorizedCatalogRecord[];
  revocations: AuthorizedCatalogRevocation[];
  restorations: AuthorizedCatalogRestoration[];
}

export interface ControlledCatalogExpectedHead {
  generation: string;
  revision: string;
}

export interface AuthorizedCatalogChange {
  dsKey: string;
  record: PaperRecord;
  expectedCurrentId?: string;
}

export interface AuthorizedCatalogRevocationInput {
  dsKey: string;
  expectedId?: string;
  reason?: string;
}

export interface AuthorizedCatalogRestorationInput {
  dsKey: string;
  expectedRevokedId: string;
  record: PaperRecord;
}

export interface PublishAuthorizedCatalogChangeRequest {
  spatialGrants?: SpatialGrantPublication[];
  comparisonEntry?: ComparisonEntryPublication;
  expectedHead: ControlledCatalogExpectedHead;
  sourceVersion: string;
  authorizationRevision: string;
  publishedAt?: string;
  additions?: readonly PaperRecord[];
  changes?: readonly AuthorizedCatalogChange[];
  revocations?: readonly AuthorizedCatalogRevocationInput[];
  restorations?: readonly AuthorizedCatalogRestorationInput[];
}

export interface PublishedAuthorizedCatalogChange {
  state: "published" | "unchanged";
  head: AuthorizedCatalogHead;
  added: readonly {dsKey: string; id: string}[];
  changed: readonly {
    dsKey: string;
    previousId: string;
    id: string;
    contentChanged: boolean;
    previousSourceVersion: string | null;
    sourceVersion: string;
    previousAuthorizationRevision: string | null;
    authorizationRevision: string;
  }[];
  revoked: readonly {dsKey: string; id: string}[];
  restored: readonly {dsKey: string; previousRevokedId: string; id: string}[];
  unchanged: readonly {dsKey: string; reason: "already-current" | "already-revoked"}[];
  sourceVersion: string;
  authorizationRevision: string;
  updatedAt: string | null;
  versionCount: number;
  publishedCount: number;
}

type HeadRow = {
  initialized: boolean;
  clock: string;
  floor: string;
  revision_token: string;
  generation_token: string;
  generation: string;
  published_count: string;
  version_count: string;
  catalog: CatalogStatus & {[controlledPublicationMetadataKey]?: unknown};
  migration_id: string | null;
};

const controlText = /[\u0000-\u001f\u007f]/u;
const boundedText = (value: unknown, limit = 4000): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= limit &&
  value.trim() === value && !controlText.test(value);
const isoDate = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 100 &&
  Number.isFinite(Date.parse(value));
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const exactKeys = (value: Record<string, unknown>, required: string[], optional: string[] = []) => {
  const keys = Object.keys(value);
  return required.every(key => Object.prototype.hasOwnProperty.call(value, key)) &&
    keys.every(key => required.includes(key) || optional.includes(key));
};

function fail(code: ControlledPublicationErrorCode, message: string): never {
  throw new ControlledPublicationError(code, message);
}

function visibleHead(head: HeadRow): AuthorizedCatalogHead {
  return {
    revision: head.revision_token,
    generation: head.generation_token,
    publishedCount: Number(head.published_count),
    versionCount: Number(head.version_count),
  };
}

function publicCatalog(catalog: HeadRow["catalog"]): CatalogStatus {
  return {
    complete: catalog.complete,
    source: catalog.source,
    sourceTotal: catalog.sourceTotal,
    filteredOut: catalog.filteredOut,
    updatedAt: catalog.updatedAt,
    ...(catalog.metadataSha !== undefined ? {metadataSha: catalog.metadataSha} : {}),
  };
}

async function transaction<T>(pool: Pool, readOnly: boolean, work: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query(readOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
    const result = await work(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    db.release();
  }
}

async function readHead(db: Pick<PoolClient, "query">, lock = false, requireInitialized = true): Promise<HeadRow> {
  const {rows} = await db.query<HeadRow>(
    "SELECT * FROM paper_catalog_head WHERE singleton" + (lock ? " FOR UPDATE" : ""),
  );
  const head = rows[0];
  if (!head || (requireInitialized && !head.initialized))
    fail("UNINITIALIZED", "论文发布目录尚未初始化。");
  return head;
}

function parseMetadata(head: HeadRow): ControlledPublicationMetadata | undefined {
  try {
    const metadata=readControlledPublicationMetadata(head.catalog[controlledPublicationMetadataKey]);
    if (!metadata && head.catalog.source===controlledPublicationCatalogSource)
      fail("CONFLICT","受控发布状态缺失");
    return metadata;
  } catch {
    fail("CONFLICT", "受控发布元数据无效，已停止发布。");
  }
}

const nextGeneration = (head: HeadRow) => (BigInt(head.generation) + 1n).toString();

async function advanceGeneration(db: Pick<PoolClient, "query">, next: string): Promise<string> {
  const token = randomUUID();
  await db.query("INSERT INTO paper_catalog_generations VALUES($1,$2)", [next, token]);
  await db.query("DELETE FROM paper_catalog_generations WHERE generation <= $1::bigint-128", [next]);
  return token;
}

function assertTrustedRecord(record: unknown, label: string, expectedDsKey?: string): asserts record is PaperRecord {
  if (!validPaperRecord(record) || record.catalogSummary)
    fail("INVALID_REQUEST", `${label}不是完整已核的 PaperRecord。`);
  if (!boundedText(record.dsKey) || (expectedDsKey !== undefined && record.dsKey !== expectedDsKey))
    fail("INVALID_REQUEST", `${label}的 dsKey 缺失或不一致。`);
  if (record.need.datasetId !== undefined && record.need.datasetId !== record.dsKey)
    fail("INVALID_REQUEST", `${label}的 dsKey 与 need.datasetId 不一致。`);
}

async function archive(
  db: PoolClient,
  records: readonly PaperRecord[],
  generation: string,
): Promise<number> {
  let inserted = 0;
  for (let i = 0; i < records.length; i += 250) {
    const batch = records.slice(i, i + 250);
    const values = JSON.stringify(batch.map(record => ({ds_key: record.dsKey, id: record.id, record})));
    const source = "jsonb_to_recordset($1::jsonb) AS x(ds_key text,id text,record jsonb)";
    inserted += (await db.query(
      `INSERT INTO paper_catalog_versions(id,ds_key,record,last_changed_generation)
       SELECT id,ds_key,record,$2 FROM ${source} ON CONFLICT(id) DO NOTHING`,
      [values, generation],
    )).rowCount ?? 0;
    const conflict = await db.query(
      `SELECT 1 FROM ${source} JOIN paper_catalog_versions v ON v.id=x.id
       WHERE (v.ds_key,v.record) IS DISTINCT FROM (x.ds_key,x.record) LIMIT 1`,
      [values],
    );
    if (conflict.rowCount)
      fail("CONFLICT", "同一论文内容 ID 对应不同记录，已保留原版本并回滚本次发布。");
  }
  return inserted;
}

type NormalizedChange = {dsKey: string; record: PaperRecord; expectedCurrentId?: string};
type NormalizedRevocation = {dsKey: string; expectedId?: string; reason?: string};
type NormalizedRestoration = {dsKey: string; expectedRevokedId: string; record: PaperRecord};

function normalizeRequest(request: PublishAuthorizedCatalogChangeRequest) {
  if (!isRecord(request) || !exactKeys(request, ["expectedHead", "sourceVersion", "authorizationRevision"],
    ["publishedAt", "additions", "changes", "revocations", "restorations","spatialGrants","comparisonEntry"]))
    fail("INVALID_REQUEST", "受控发布请求结构无效。");
  const {expectedHead, sourceVersion, authorizationRevision, publishedAt} = request;
  if (!isRecord(expectedHead) || !exactKeys(expectedHead, ["generation", "revision"]) ||
      !boundedText(expectedHead.generation, 500) || !boundedText(expectedHead.revision, 500))
    fail("INVALID_REQUEST", "受控发布预期头无效。");
  if (!boundedText(sourceVersion, 500) || !boundedText(authorizationRevision, 500))
    fail("INVALID_REQUEST", "来源版本或授权修订缺失。");
  const publishedAtValue = publishedAt === undefined ? new Date().toISOString() : publishedAt;
  if (!isoDate(publishedAtValue)) fail("INVALID_REQUEST", "发布时间无效。");
  const arrays = [request.additions, request.changes, request.revocations, request.restorations];
  if (arrays.some(value => value !== undefined && !Array.isArray(value)))
    fail("INVALID_REQUEST", "受控发布操作列表无效。");
  const additions = request.additions ?? [];
  const changes = request.changes ?? [];
  const revocations = request.revocations ?? [];
  const restorations = request.restorations ?? [];
  if (!additions.length && !changes.length && !revocations.length && !restorations.length && request.spatialGrants===undefined)
    fail("INVALID_REQUEST", "至少需要一项新增、变更、撤销或恢复操作。");

  const dsKeys = new Set<string>();
  const ids = new Set<string>();
  const claim = (dsKey: string, id?: string) => {
    if (dsKeys.has(dsKey)) fail("INVALID_REQUEST", "同一 dsKey 不能在一次发布中重复列出。");
    dsKeys.add(dsKey);
    if (id !== undefined) {
      if (ids.has(id)) fail("INVALID_REQUEST", "同一内容 ID 不能在一次发布中重复列出。");
      ids.add(id);
    }
  };

  const normalizedAdditions: PaperRecord[] = [];
  for (const record of additions) {
    assertTrustedRecord(record, "新增记录");
    claim(record.dsKey, record.id);
    normalizedAdditions.push(record);
  }
  const normalizedChanges: NormalizedChange[] = [];
  for (const change of changes) {
    if (!isRecord(change) || !exactKeys(change, ["dsKey", "record"], ["expectedCurrentId"]) ||
        !boundedText(change.dsKey))
      fail("INVALID_REQUEST", "变更记录结构无效。");
    if (change.expectedCurrentId !== undefined && !boundedText(change.expectedCurrentId, 500))
      fail("INVALID_REQUEST", "变更的预期旧 ID 无效。");
    assertTrustedRecord(change.record, "变更记录", change.dsKey);
    claim(change.dsKey, change.record.id);
    normalizedChanges.push({
      dsKey: change.dsKey,
      record: change.record,
      ...(change.expectedCurrentId !== undefined ? {expectedCurrentId: change.expectedCurrentId} : {}),
    });
  }
  const normalizedRevocations: NormalizedRevocation[] = [];
  for (const revocation of revocations) {
    if (!isRecord(revocation) || !exactKeys(revocation, ["dsKey"], ["expectedId", "reason"]) ||
        !boundedText(revocation.dsKey))
      fail("INVALID_REQUEST", "撤销记录结构无效。");
    if (revocation.expectedId !== undefined && !boundedText(revocation.expectedId, 500))
      fail("INVALID_REQUEST", "撤销的预期 ID 无效。");
    if (revocation.reason !== undefined &&
        (typeof revocation.reason !== "string" || revocation.reason.length > 2000 || controlText.test(revocation.reason)))
      fail("INVALID_REQUEST", "撤销原因无效。");
    claim(revocation.dsKey);
    normalizedRevocations.push({
      dsKey: revocation.dsKey,
      ...(revocation.expectedId !== undefined ? {expectedId: revocation.expectedId} : {}),
      ...(revocation.reason !== undefined ? {reason: revocation.reason} : {}),
    });
  }
  const normalizedRestorations: NormalizedRestoration[] = [];
  for (const restoration of restorations) {
    if (!isRecord(restoration) ||
        !exactKeys(restoration, ["dsKey", "expectedRevokedId", "record"]) ||
        !boundedText(restoration.dsKey, 500) || !boundedText(restoration.expectedRevokedId, 500))
      fail("INVALID_REQUEST", "恢复记录结构无效。");
    assertTrustedRecord(restoration.record, "恢复记录", restoration.dsKey);
    claim(restoration.dsKey, restoration.record.id);
    normalizedRestorations.push({
      dsKey: restoration.dsKey,
      expectedRevokedId: restoration.expectedRevokedId,
      record: restoration.record,
    });
  }
  const spatialGrants=request.spatialGrants===undefined?undefined:checkedSpatialGrants(request.spatialGrants);
  return {
    expectedHead: {generation: expectedHead.generation, revision: expectedHead.revision},
    sourceVersion,
    authorizationRevision,
    publishedAt: publishedAtValue,
    additions: normalizedAdditions,
    changes: normalizedChanges,
    revocations: normalizedRevocations,
    restorations: normalizedRestorations,
    spatialGrants,
    comparisonEntry:request.comparisonEntry===undefined?undefined:checkedComparisonEntry(request.comparisonEntry,spatialGrants),
  };
}

function emptyMetadata(request: ReturnType<typeof normalizeRequest>): ControlledPublicationMetadata {
  return {
    schema: controlledPublicationSchema,
    sourceVersion: request.sourceVersion,
    authorizationRevision: request.authorizationRevision,
    updatedAt: request.publishedAt,
    records: [],
    revocations: [],
    restorations: [],
  };
}

export async function readCompleteAuthorizedCatalog(pool: Pool): Promise<CompleteAuthorizedCatalog> {
  return transaction(pool, true, async db => {
    const head = await readHead(db);
    const metadata = parseMetadata(head);
    const {rows} = await db.query<{ds_key: string; id: string; record: PaperRecord}>(`
      SELECT c.ds_key,c.id,v.record
        FROM paper_catalog_current c
        JOIN paper_catalog_versions v ON v.id=c.id
       ORDER BY c.ds_key COLLATE "C"`);
    const expectedPublished = Number(head.published_count);
    if (!Number.isSafeInteger(expectedPublished) || expectedPublished < 0 ||
        rows.length !== expectedPublished)
      fail("CONFLICT", "当前发布目录的完整记录数与发布头不一致。");
    const metadataByKey = new Map((metadata?.records ?? []).map(row => [row.dsKey, row]));
    const records: AuthorizedCatalogRecord[] = [];
    const seenDsKeys = new Set<string>();
    const seenIds = new Set<string>();
    for (const row of rows) {
      if (!validPaperRecord(row.record) || row.record.catalogSummary ||
          row.record.id !== row.id || row.record.dsKey !== row.ds_key ||
          seenDsKeys.has(row.ds_key) || seenIds.has(row.id))
        fail("CONFLICT", "当前发布目录包含不完整或重复的论文记录。");
      seenDsKeys.add(row.ds_key);
      seenIds.add(row.id);
      const controlled = metadataByKey.get(row.ds_key);
      if (controlled && controlled.id !== row.id)
        fail("CONFLICT", "受控发布元数据与当前发布记录不一致。");
      // Raw storage record is returned unchanged here, including any caller-defined
      // optional extension fields; public readers apply their own output boundary.
      records.push({
        dsKey: row.ds_key,
        id: row.id,
        record: row.record,
        controlled: controlled !== undefined,
        sourceVersion: controlled?.sourceVersion ?? null,
        authorizationRevision: controlled?.authorizationRevision ?? null,
        publishedAt: controlled?.publishedAt ?? null,
      });
    }
    if ([...metadataByKey.keys()].some(key=>!seenDsKeys.has(key)) ||
        metadata?.revocations.some(row=>!row.restoredAt && seenDsKeys.has(row.dsKey)))
      fail("CONFLICT", "授权目录与撤销清单冲突。");
    return {
      scope: "local-published-catalog",
      upstreamComplete: false,
      complete: true,
      head: visibleHead(head),
      catalog: publicCatalog(head.catalog),
      sourceVersion: metadata?.sourceVersion ?? null,
      authorizationRevision: metadata?.authorizationRevision ?? null,
      updatedAt: head.catalog.updatedAt ?? null,
      records,
      revocations: metadata?.revocations ?? [],
      restorations: metadata?.restorations ?? [],
    };
  });
}

export async function publishAuthorizedCatalogChange(
  pool: Pool,
  requestInput: PublishAuthorizedCatalogChangeRequest,
  haina?:HainaSnapshot,
): Promise<PublishedAuthorizedCatalogChange> {
  const request = normalizeRequest(requestInput);
  return transaction(pool, false, async db => {
    const lock = await db.query<{locked: boolean}>(
      "SELECT pg_try_advisory_xact_lock($1::bigint) AS locked",
      [paperCatalogSyncLock],
    );
    if (!lock.rows[0]?.locked)
      fail("CONFLICT", "目录同步或另一受控发布正在进行，未修改当前目录。");
    const head = await readHead(db, true);
    const expectedHead = {...visibleHead(head)};
    if (request.expectedHead.generation !== expectedHead.generation ||
        request.expectedHead.revision !== expectedHead.revision)
      fail("HEAD_MISMATCH", "预期发布头与当前目录不一致，未做任何修改。");

    const metadata = parseMetadata(head);
    const baseMetadata = metadata === undefined
      ? emptyMetadata(request)
      : {
        schema: metadata.schema,
        sourceVersion: metadata.sourceVersion,
        authorizationRevision: metadata.authorizationRevision,
        updatedAt: metadata.updatedAt,
        records: metadata.records.map(row => ({...row})),
        revocations: metadata.revocations.map(row => ({...row})),
        restorations: metadata.restorations.map(row => ({...row})),
      };
    const activeRevocations = new Map<string, {entry: ControlledPublicationRevocationMetadata; index: number}>();
    for (const [index, entry] of baseMetadata.revocations.entries()) {
      if (entry.restoredAt !== undefined) continue;
      if (activeRevocations.has(entry.dsKey))
        fail("CONFLICT", "受控撤销墓碑状态冲突。");
      activeRevocations.set(entry.dsKey, {entry, index});
    }
    const historicalRevokedKeys = new Set(baseMetadata.revocations.map(entry => entry.dsKey));
    const metadataRecords = new Map(baseMetadata.records.map(row => [row.dsKey, row]));

    const requestedKeys = [...new Set([
      ...request.additions.map(record => record.dsKey),
      ...request.changes.map(change => change.dsKey),
      ...request.revocations.map(revocation => revocation.dsKey),
      ...request.restorations.map(restoration => restoration.dsKey),
    ])];
    const currentResult = await db.query<{ds_key: string; id: string; record: PaperRecord}>(`
      SELECT c.ds_key,c.id,v.record
        FROM paper_catalog_current c
        JOIN paper_catalog_versions v ON v.id=c.id
       WHERE c.ds_key=ANY($1::text[])`, [requestedKeys]);
    const current = new Map(currentResult.rows.map(row => [row.ds_key, row]));

    type EffectiveAddition = {record: PaperRecord};
    type EffectiveChange = {
      dsKey: string;
      previousId: string;
      record: PaperRecord;
      contentChanged: boolean;
      previousSourceVersion: string | null;
      previousAuthorizationRevision: string | null;
    };
    type EffectiveRevocation = {dsKey: string; id: string; reason?: string};
    type EffectiveRestoration = {
      dsKey: string;
      revokedId: string;
      tombstoneIndex: number;
      record: PaperRecord;
    };
    const effectiveAdditions: EffectiveAddition[] = [];
    const effectiveChanges: EffectiveChange[] = [];
    const effectiveRevocations: EffectiveRevocation[] = [];
    const effectiveRestorations: EffectiveRestoration[] = [];
    const unchanged: {dsKey: string; reason: "already-current" | "already-revoked"}[] = [];

    for (const record of request.additions) {
      const old = current.get(record.dsKey);
      if (old) fail("CONFLICT", "新增目标已存在于当前目录，请使用变更操作。");
      if (activeRevocations.has(record.dsKey) || historicalRevokedKeys.has(record.dsKey))
        fail("REVOKED_TARGET", "新增目标已有撤销墓碑，只有显式恢复操作可以重新授权。");
      effectiveAdditions.push({record});
    }

    for (const change of request.changes) {
      const old = current.get(change.dsKey);
      if (!old) {
        if (activeRevocations.has(change.dsKey) || historicalRevokedKeys.has(change.dsKey))
          fail("REVOKED_TARGET", "变更目标已撤销，只有显式恢复操作可以重新授权。");
        fail("MISSING_TARGET", "变更目标不在当前目录。");
      }
      if (activeRevocations.has(change.dsKey))
        fail("REVOKED_TARGET", "变更目标处于撤销状态，只有显式恢复操作可以重新授权。");
      if (change.expectedCurrentId !== undefined && change.expectedCurrentId !== old.id)
        fail("CONFLICT", "变更的预期当前 ID 与目录不一致。");
      const previousMeta = metadataRecords.get(change.dsKey);
      if (change.record.id === old.id) {
        if (!isDeepStrictEqual(change.record, old.record))
          fail("CONFLICT", "同一论文内容 ID 对应不同内容，请生成新的内容 ID。");
        const sameProvenance = previousMeta !== undefined && previousMeta.id === old.id &&
          previousMeta.sourceVersion === request.sourceVersion &&
          previousMeta.authorizationRevision === request.authorizationRevision;
        if (sameProvenance) {
          unchanged.push({dsKey: change.dsKey, reason: "already-current"});
          continue;
        }
        effectiveChanges.push({
          dsKey: change.dsKey,
          previousId: old.id,
          record: change.record,
          contentChanged: false,
          previousSourceVersion: previousMeta?.sourceVersion ?? null,
          previousAuthorizationRevision: previousMeta?.authorizationRevision ?? null,
        });
      } else {
        effectiveChanges.push({
          dsKey: change.dsKey,
          previousId: old.id,
          record: change.record,
          contentChanged: true,
          previousSourceVersion: previousMeta?.sourceVersion ?? null,
          previousAuthorizationRevision: previousMeta?.authorizationRevision ?? null,
        });
      }
    }

    for (const revocation of request.revocations) {
      const active = activeRevocations.get(revocation.dsKey);
      const old = current.get(revocation.dsKey);
      if (active) {
        if (old) fail("CONFLICT", "受控撤销墓碑与当前记录状态冲突。");
        if (revocation.expectedId !== undefined && revocation.expectedId !== active.entry.id)
          fail("CONFLICT", "撤销的预期 ID 与墓碑不一致。");
        unchanged.push({dsKey: revocation.dsKey, reason: "already-revoked"});
        continue;
      }
      if (!old) fail("MISSING_TARGET", "撤销目标不在当前目录。");
      if (revocation.expectedId !== undefined && revocation.expectedId !== old.id)
        fail("CONFLICT", "撤销的预期 ID 与当前记录不一致。");
      effectiveRevocations.push({
        dsKey: revocation.dsKey,
        id: old.id,
        ...(revocation.reason !== undefined ? {reason: revocation.reason} : {}),
      });
    }

    for (const restoration of request.restorations) {
      if (current.has(restoration.dsKey))
        fail("CONFLICT", "恢复目标已存在于当前目录。");
      const active = activeRevocations.get(restoration.dsKey);
      if (!active) {
        if (historicalRevokedKeys.has(restoration.dsKey))
          fail("CONFLICT", "该撤销墓碑已经恢复，不能重复恢复。");
        fail("MISSING_TARGET", "恢复目标没有对应的撤销墓碑。");
      }
      if (active.entry.id !== restoration.expectedRevokedId)
        fail("CONFLICT", "恢复的预期撤销 ID 与墓碑不一致。");
      if (active.entry.authorizationRevision === request.authorizationRevision)
        fail("CONFLICT", "恢复必须使用不同于原撤销授权修订的新 authorizationRevision。");
      effectiveRestorations.push({
        dsKey: restoration.dsKey,
        revokedId: active.entry.id,
        tombstoneIndex: active.index,
        record: restoration.record,
      });
    }

    if (!effectiveAdditions.length && !effectiveChanges.length && !effectiveRevocations.length &&
        !effectiveRestorations.length && request.spatialGrants===undefined) {
      return {
        state: "unchanged" as const,
        head: expectedHead,
        added: [],
        changed: [],
        revoked: [],
        restored: [],
        unchanged,
        sourceVersion: request.sourceVersion,
        authorizationRevision: request.authorizationRevision,
        updatedAt: baseMetadata.updatedAt,
        versionCount: expectedHead.versionCount,
        publishedCount: expectedHead.publishedCount,
      };
    }

    const next = nextGeneration(head);
    const watermark = (BigInt(head.clock) + 1n).toString();
    const recordsToArchive = [
      ...effectiveAdditions.map(item => item.record),
      ...effectiveChanges.map(item => item.record),
      ...effectiveRestorations.map(item => item.record),
    ];
    const versions = recordsToArchive.length ? await archive(db, recordsToArchive, next) : 0;

    const nextMetadata: ControlledPublicationMetadata = {
      schema: controlledPublicationSchema,
      sourceVersion: request.sourceVersion,
      authorizationRevision: request.authorizationRevision,
      updatedAt: request.publishedAt,
      records: baseMetadata.records.filter(row =>
        !effectiveChanges.some(item => item.dsKey === row.dsKey) &&
        !effectiveRevocations.some(item => item.dsKey === row.dsKey) &&
        !effectiveRestorations.some(item => item.dsKey === row.dsKey)),
      revocations: baseMetadata.revocations.map(row => ({...row})),
      restorations: baseMetadata.restorations.map(row => ({...row})),
    };

    for (const addition of effectiveAdditions) {
      await db.query("INSERT INTO paper_catalog_current(ds_key,id,watermark) VALUES($1,$2,$3)",
        [addition.record.dsKey, addition.record.id, watermark]);
      nextMetadata.records.push({
        dsKey: addition.record.dsKey,
        id: addition.record.id,
        sourceVersion: request.sourceVersion,
        authorizationRevision: request.authorizationRevision,
        publishedAt: request.publishedAt,
      });
    }
    for (const change of effectiveChanges) {
      await db.query("UPDATE paper_catalog_current SET id=$2,watermark=$3 WHERE ds_key=$1",
        [change.dsKey, change.record.id, watermark]);
      nextMetadata.records.push({
        dsKey: change.dsKey,
        id: change.record.id,
        sourceVersion: request.sourceVersion,
        authorizationRevision: request.authorizationRevision,
        publishedAt: request.publishedAt,
      });
    }
    for (const restoration of effectiveRestorations) {
      await db.query("INSERT INTO paper_catalog_current(ds_key,id,watermark) VALUES($1,$2,$3)",
        [restoration.dsKey, restoration.record.id, watermark]);
      nextMetadata.records.push({
        dsKey: restoration.dsKey,
        id: restoration.record.id,
        sourceVersion: request.sourceVersion,
        authorizationRevision: request.authorizationRevision,
        publishedAt: request.publishedAt,
      });
      const tombstone = nextMetadata.revocations[restoration.tombstoneIndex];
      nextMetadata.revocations[restoration.tombstoneIndex] = {
        ...tombstone,
        restoredAt: request.publishedAt,
        restorationSourceVersion: request.sourceVersion,
        restorationAuthorizationRevision: request.authorizationRevision,
      };
      nextMetadata.restorations.push({
        dsKey: restoration.dsKey,
        revokedId: restoration.revokedId,
        restoredId: restoration.record.id,
        restoredAt: request.publishedAt,
        sourceVersion: request.sourceVersion,
        authorizationRevision: request.authorizationRevision,
      });
    }
    for (const revocation of effectiveRevocations) {
      await db.query("DELETE FROM paper_catalog_current WHERE ds_key=$1", [revocation.dsKey]);
      nextMetadata.revocations.push({
        dsKey: revocation.dsKey,
        id: revocation.id,
        revokedAt: request.publishedAt,
        sourceVersion: request.sourceVersion,
        authorizationRevision: request.authorizationRevision,
        ...(revocation.reason !== undefined ? {reason: revocation.reason} : {}),
      });
    }
    nextMetadata.records.sort((a, b) => a.dsKey < b.dsKey ? -1 : a.dsKey > b.dsKey ? 1 : 0);

    const changedIds = new Set<string>();
    for (const addition of effectiveAdditions) changedIds.add(addition.record.id);
    for (const change of effectiveChanges) {
      changedIds.add(change.previousId);
      changedIds.add(change.record.id);
    }
    for (const revocation of effectiveRevocations) changedIds.add(revocation.id);
    for (const restoration of effectiveRestorations) changedIds.add(restoration.record.id);
    if (changedIds.size) {
      const updated = await db.query(
        "UPDATE paper_catalog_versions SET last_changed_generation=$1 WHERE id=ANY($2::text[])",
        [next, [...changedIds]],
      );
      if ((updated.rowCount ?? 0) !== changedIds.size)
        fail("CONFLICT", "变更记录归档不完整，已回滚本次发布。");
    }

    const publishedDelta = effectiveAdditions.length + effectiveRestorations.length -
      effectiveRevocations.length;
    const publishedCount = Number(head.published_count) + publishedDelta;
    if (publishedCount < 0) fail("CONFLICT", "发布计数无效，已回滚本次发布。");
    const catalog: HeadRow["catalog"] = !changedIds.size ? head.catalog : {
      // A closed batch does not establish the size of the upstream universe.
      complete: false,
      source: controlledPublicationCatalogSource,
      sourceTotal: null,
      filteredOut: 0,
      updatedAt: request.publishedAt,
      [controlledPublicationMetadataKey]: nextMetadata,
    };
    const savedResult = await db.query<HeadRow>(`
      UPDATE paper_catalog_head
         SET initialized=true, clock=$1, floor=$1, catalog=$2::jsonb,
             published_count=published_count+$3, version_count=version_count+$4,
             revision_token=$5, generation=$6, generation_token=$7
       WHERE singleton RETURNING *`, [
      watermark,
      JSON.stringify(catalog),
      publishedDelta,
      versions,
      randomUUID(),
      next,
      await advanceGeneration(db, next),
    ]);
    const saved = savedResult.rows[0];
    if (!saved) fail("CONFLICT", "发布头更新失败，已回滚本次发布。");
    if (request.spatialGrants) {
      await saveSpatialGrants(db,visibleHead(saved),request.spatialGrants,
        async ids=>(await readPublishedPapers(db,ids)).records,haina);
    }
    if (request.comparisonEntry) {
      await saveComparisonEntry(db,visibleHead(saved),request.comparisonEntry,
        async ids=>(await readPublishedPapers(db,ids)).records);
    }
    return {
      state: "published" as const,
      head: visibleHead(saved),
      added: effectiveAdditions.map(item => ({dsKey: item.record.dsKey, id: item.record.id})),
      changed: effectiveChanges.map(item => ({
        dsKey: item.dsKey,
        previousId: item.previousId,
        id: item.record.id,
        contentChanged: item.contentChanged,
        previousSourceVersion: item.previousSourceVersion,
        sourceVersion: request.sourceVersion,
        previousAuthorizationRevision: item.previousAuthorizationRevision,
        authorizationRevision: request.authorizationRevision,
      })),
      revoked: effectiveRevocations.map(item => ({dsKey: item.dsKey, id: item.id})),
      restored: effectiveRestorations.map(item => ({
        dsKey: item.dsKey,
        previousRevokedId: item.revokedId,
        id: item.record.id,
      })),
      unchanged,
      sourceVersion: request.sourceVersion,
      authorizationRevision: request.authorizationRevision,
      updatedAt: request.publishedAt,
      versionCount: Number(saved.version_count),
      publishedCount: Number(saved.published_count),
    };
  });
}
