import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { cases } from "../src/domain/catalog";
import { assets, registerCoverageOnlyPapers } from "../src/domain/datasets";
import { sample } from "../src/domain/earth-search";
import { paperId, type CoverageOnlyPaperRecord } from "../src/domain/paper-record";
import { getModel } from "../src/domain/spatial";
import { windManifest } from "../src/domain/wind";
import { questionMapMember } from "./question-spatial-anchors";
import { spatialGrantIndexes } from "./spatial-grant-index";
import type { PaperMapEntry, PaperProjectionHead } from "./paper-projection-contract";
import {
  derivePaperProjectionWatermark, samePaperProjectionHead,
  type PaperProjectionSyncError, type PaperProjectionSyncErrorCode, type PaperProjectionSyncErrorStage,
  type PaperProjectionUpstreamWatermark, type PaperProjectionWatermark,
} from "./paper-projection-watermark";
import type { SpatialPaperSnapshot, SpatialPaperUpdate, spatialPaperStore } from "./spatial-paper-store";
import {
  discoveryPaperProjection, discoverySpatialGrants, fetchSpatialPaperUpdate, SpatialPaperSyncError, type ProjectionQuery,
} from "./spatial-paper-sync";

function digest(input: unknown) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

export type PaperAnchorPublicationState =
  | { state: "ready"; head: { generation: string; revision: string }; published: ReadonlyMap<string, PaperMapEntry> }
  | { state: "mismatch" }
  | { state: "unavailable" };

/** Adapt the minimal map projection to the existing in-process spatial catalogue model. */
export function projectedCoverageRecords(entries: Iterable<PaperMapEntry>): CoverageOnlyPaperRecord[] {
  return Array.from(entries, entry => {
    const { id, dsKey, title, type, points, profile } = questionMapMember(entry);
    // Keep the immutable projection intact. Only eligible coordinates enter the map.
    const locatable = profile.spatial === "coverage";
    return {
      id, dsKey, coverageOnly: true, catalogSummary: true, paperTitle: "", studyContext: "", papers: 0,
      points: locatable ? points : [],
      need: {
        datasetId: dsKey, name: title, product: title, type, source: "文献资料", status: "", detail: "",
        profile: { ...profile, ...(!locatable && { area: undefined, extent: undefined }), access: "", limitation: "" }, tabs: [],
      },
    };
  });
}

/** Only current versions enter the coverage catalogue. History stays in the version store. */
export function registerPublishedPaperProjection(entries: PaperMapEntry[]) {
  registerCoverageOnlyPapers(projectedCoverageRecords(entries.filter(entry => entry.published)), true);
}

export function coveragePublication(now: () => string = () => new Date().toISOString()) {
  // Keep the existing revision identity for the same current heads and bundled inputs.
  const bundled = digest([
    "oneearth.coverage.v1",
    assets.filter(asset => !paperId(asset.id) && !asset.origins.includes("constellation"))
      .map(({ id, caseId, needIndex, datasetId, productId, version, kind, profile, origins, categories }) =>
      [id, caseId, needIndex, datasetId, productId, version, kind, profile, origins, categories]),
    cases.map(({ id }) => [id, getModel(id)]),
    sample.revision,
    windManifest.frames.map(frame => frame.validTime),
  ]);
  let current: PaperProjectionHead | null = null;
  let localCommittedAt: string | null = null;
  let upstream: PaperProjectionUpstreamWatermark | null = null;
  let upstreamReachable: boolean | null = null;
  let inFlight = false;
  let lastAttemptAt: string | null = null;
  let lastVerifiedAt: string | null = null;
  let lastSyncedAt: string | null = null;
  let lastError: PaperProjectionSyncError | null = null;
  let rows = new Map<string, PaperMapEntry>();
  let published = new Map<string, PaperMapEntry>();
  // Null after a local restore. Product reads can recover immediately, but no
  // map permission can be inferred from the persisted catalogue or its digest.
  let publicMap: ReadonlyMap<string, string> | null = null;
  const retiredGenerations = new Set<string>();
  let paperIdentity = "";
  let scopeEpoch = 0;
  let lastYear: number | undefined;
  let revision = "";

  function currentRevision() {
    if (!current) return null;
    const year = new Date().getUTCFullYear();
    if (lastYear !== year) {
      revision = digest([bundled, year, paperIdentity]);
      lastYear = year;
    }
    return revision;
  }

  function activate(update: SpatialPaperUpdate, committedAt: string | null = null) {
    // A superseded generation or an out-of-order delta must never roll the in-memory
    // publication back or mix two generations. Exact same-head activation is idempotent.
    const active = current;
    if (active && update.generation === active.generation) {
      if (!samePaperProjectionHead(active, update)) return;
      if (committedAt !== null) localCommittedAt = committedAt;
      return;
    }
    if (retiredGenerations.has(update.generation)) return;
    if (update.baseGeneration !== undefined && active?.generation !== update.baseGeneration) return;

    const nextRows = new Map(update.baseGeneration === undefined ? [] : rows);
    const nextPublished = new Map(update.baseGeneration === undefined ? [] : published);
    const nextMap = new Map(update.baseGeneration === undefined ? [] : publicMap);
    const seenIds = new Set<string>();
    for (const row of update.entries) {
      if (typeof row.id !== "string" || row.id.length === 0 || typeof row.dsKey !== "string" ||
          row.dsKey.length === 0 || typeof row.published !== "boolean" || seenIds.has(row.id))
        throw Error("Invalid or duplicate paper projection membership update");
      seenIds.add(row.id);
      const existing = nextRows.get(row.id);
      if (existing?.published) nextPublished.delete(existing.dsKey);
    }
    for (const {publicMap: granted, ...row} of update.entries) {
      nextRows.set(row.id, row);
      nextMap.delete(row.id);
      if (row.published) {
        const conflicting = nextPublished.get(row.dsKey);
        if (conflicting && conflicting.id !== row.id)
          throw Error("Paper projection update contains two published records for one dataset");
        nextPublished.set(row.dsKey, row);
        if (granted === true) nextMap.set(row.id, row.dsKey);
      }
    }
    if (nextRows.size !== update.versionCount || nextPublished.size !== update.publishedCount)
      throw Error("Paper projection update does not match its complete snapshot totals");

    const heads = [...nextPublished.values()].sort((a, b) => a.dsKey < b.dsKey ? -1 : a.dsKey > b.dsKey ? 1 : 0);
    const nextIdentity = digest(heads.map(row => [row.dsKey, row.id]));
    // A revoke followed by republication can restore the same digest between HTTP reads.
    // Authorization-only changes also retire handles, while history-only updates do not.
    if (nextIdentity !== paperIdentity || active?.revision !== update.revision) scopeEpoch++;
    if (nextIdentity !== paperIdentity) {
      registerPublishedPaperProjection(heads);
      paperIdentity = nextIdentity;
      lastYear = undefined;
    }
    rows = nextRows;
    published = nextPublished;
    publicMap = nextMap;
    const { generation, revision, publishedCount, versionCount } = update;
    if (active && active.generation !== generation) {
      retiredGenerations.add(active.generation);
      // Same retention horizon as discovery. This is a process-local replay
      // guard only. Durable ordering is enforced by the store's base CAS.
      if (retiredGenerations.size>128) retiredGenerations.delete(retiredGenerations.values().next().value!);
    }
    current = { generation, revision, publishedCount, versionCount };
    localCommittedAt = committedAt;
    // Invalidate an older upstream head if local generation changed outside a matching verification.
    if (upstream && !samePaperProjectionHead(current, upstream)) {
      upstream = null;
      upstreamReachable = null;
    }
  }

  function restore(snapshot: SpatialPaperSnapshot) {
    activate(snapshot);
    // A writer conflict can reload the very same head. Discard all prepared
    // scopes before recovering public map eligibility from the verified pages.
    scopeEpoch++;
    publicMap = null;
  }

  function verifyRestoredMap(update: SpatialPaperUpdate) {
    if (!current || !samePaperProjectionHead(current, update) || update.baseGeneration !== undefined ||
        update.entries.length !== rows.size) throw Error("Restored projection changed during verification");
    const grants = new Map<string, string>();
    for (const { publicMap: granted, ...row } of update.entries) {
      const stored = rows.get(row.id);
      // PostgreSQL jsonb omits undefined optional properties and reorders keys.
      if (!stored || !isDeepStrictEqual(JSON.parse(JSON.stringify(stored)), JSON.parse(JSON.stringify(row))))
        throw new SpatialPaperSyncError("Restored projection does not match its source",
          "GENERATION_HEAD_MISMATCH", "validate", null);
      if (row.published && granted === true) grants.set(row.id, row.dsKey);
    }
    publicMap = grants;
  }

  function beginSync() {
    inFlight = true;
    lastAttemptAt = now();
  }

  function endSync() {
    inFlight = false;
  }

  function recordObserved(observed: PaperProjectionHead): string {
    const at = now();
    if (
      lastError &&
      (lastError.stage === "head" ||
        lastError.code === "CATALOG_GENERATION_CHANGED" ||
        lastError.code === "GENERATION_HEAD_MISMATCH" ||
        (upstream && !samePaperProjectionHead(upstream, observed)))
    ) {
      lastError = null;
    }
    upstream = { ...observed, observedAt: at };
    upstreamReachable = true;
    return at;
  }

  function recordVerified(
    observed: PaperProjectionHead,
    synced: boolean,
    observedAt?: string,
    syncedAt?: string,
  ) {
    const verifiedAt = observedAt ??
      (upstream && samePaperProjectionHead(upstream, observed) ? upstream.observedAt : now());
    upstream = { ...observed, observedAt: verifiedAt };
    upstreamReachable = true;
    lastVerifiedAt = verifiedAt;
    if (synced) lastSyncedAt = syncedAt ?? now();
    lastError = null;
  }

  function recordSyncFailure(failure: {
    code: PaperProjectionSyncErrorCode;
    stage: PaperProjectionSyncErrorStage;
    observedHead: PaperProjectionHead | null;
    observedAt?: string | null;
  }) {
    const at = now();
    lastError = { code: failure.code, stage: failure.stage, at };
    if (
      failure.stage === "head" ||
      failure.code === "CATALOG_GENERATION_CHANGED" ||
      failure.code === "GENERATION_HEAD_MISMATCH" ||
      !failure.observedHead
    ) {
      upstream = null;
      upstreamReachable = false;
    } else {
      const preservedAt = failure.observedAt ??
        (upstream && samePaperProjectionHead(upstream, failure.observedHead) ? upstream.observedAt : at);
      upstream = { ...failure.observedHead, observedAt: preservedAt };
      upstreamReachable = true;
    }
  }

  function watermark(): PaperProjectionWatermark {
    return derivePaperProjectionWatermark({
      local: current ? { ...current, committedAt: localCommittedAt } : null,
      upstream,
      upstreamReachable,
      inFlight,
      coverageRevision: currentRevision(),
      lastAttemptAt,
      lastVerifiedAt,
      lastSyncedAt,
      lastError,
    });
  }

  function isPublishedPaper(id: string, expectedDataset?: string) {
    const row = rows.get(id);
    return row?.published === true && row.id === id && published.get(row.dsKey)?.id === id &&
      (expectedDataset === undefined || row.dsKey === expectedDataset);
  }

  return {
    activate,
    head: () => current,
    generation: () => current?.generation,
    revision: currentRevision,
    scopeEpoch: () => scopeEpoch,
    restore,
    verifyRestoredMap,
    requiresFullRead: () => current !== null && publicMap === null,
    publicMapKeys: () => publicMap?.size ? publicMap : null,
    isRetiredGeneration: (generation: string) => retiredGenerations.has(generation),
    watermark,
    beginSync,
    endSync,
    recordObserved,
    recordVerified,
    recordSyncFailure,
    now,
    isPublishedPaper,
    batchAvailable(ids: string[]) {
      if (!ids.some(paperId)) return true;
      const {freshness} = watermark();
      return (freshness === "current" || freshness === "lagging_history") &&
        ids.every(id => !paperId(id) || isPublishedPaper(id));
    },
    anchorPublication(expectedHead: { generation: string; revision: string }): PaperAnchorPublicationState {
      const active = current;
      const snapshotWatermark = watermark();
      if (!active || typeof active.generation !== "string" || active.generation.length === 0 ||
          typeof active.revision !== "string" || active.revision.length === 0 ||
          !Number.isSafeInteger(active.publishedCount) || active.publishedCount < 0 ||
          !Number.isSafeInteger(active.versionCount) || active.versionCount < active.publishedCount ||
          !snapshotWatermark.local ||
          snapshotWatermark.freshness !== "current" ||
          snapshotWatermark.local.generation !== active.generation ||
          snapshotWatermark.local.revision !== active.revision ||
          snapshotWatermark.local.publishedCount !== active.publishedCount ||
          snapshotWatermark.local.versionCount !== active.versionCount ||
          published.size !== active.publishedCount ||
          rows.size !== active.versionCount) {
        return { state: "unavailable" };
      }
      let publishedRows = 0;
      for (const row of rows.values()) {
        if (row.published !== true) continue;
        publishedRows++;
        if (published.get(row.dsKey)?.id !== row.id) return { state: "unavailable" };
      }
      if (publishedRows !== active.publishedCount) return { state: "unavailable" };
      for (const [dsKey, row] of published) {
        const stored = rows.get(row.id);
        if (!row || typeof row.id !== "string" || row.id.length === 0 || row.dsKey !== dsKey ||
            row.published !== true || !Array.isArray(row.points) ||
            !row.profile || typeof row.profile !== "object" || Array.isArray(row.profile) ||
            !stored || stored.id !== row.id || stored.dsKey !== dsKey || stored.published !== true) {
          return { state: "unavailable" };
        }
      }
      if (expectedHead.generation !== active.generation || expectedHead.revision !== active.revision) {
        return { state: "mismatch" };
      }
      return {
        state: "ready",
        head: { generation: active.generation, revision: active.revision },
        published: new Map(published),
      };
    },
  };
}

type Store = Pick<Awaited<ReturnType<typeof spatialPaperStore>>, "publish" | "readCurrent">;
/** Both HTTP consumers share the ordinary publication and its verified grant indexes. */
export function spatialMapPublication(query = discoverySpatialGrants()) {
  const paper = coveragePublication();
  const grants = spatialGrantIndexes(() => {
    const head = paper.head(), coverageRevision = paper.revision();
    if (!head || !coverageRevision || paper.requiresFullRead() || paper.watermark().freshness !== "current") return null;
    return {head:{generation:head.generation,revision:head.revision},coverageRevision,epoch:paper.scopeEpoch()};
  },paper.isPublishedPaper,query);
  return {...paper,...grants};
}
type Publication = ReturnType<typeof coveragePublication> &
  Partial<Pick<ReturnType<typeof spatialMapPublication>,"refreshGrants"|"clearGrants">>;

export async function loadSpatialPaperPublication(store: Store, publication: Publication) {
  const snapshot: SpatialPaperSnapshot | null = await store.readCurrent();
  if (snapshot) publication.restore(snapshot);
}

export async function synchronizeSpatialPaperPublication(
  store: Store, publication: Publication, query: ProjectionQuery, signal: AbortSignal,
) {
  signal.throwIfAborted();
  const current = publication.head();
  const forceFull = publication.requiresFullRead();
  let observedHead: PaperProjectionHead | null = null;
  let observedAt: string | null = null;
  publication.beginSync();
  try {
    const update = await fetchSpatialPaperUpdate(query, current, signal, {
      forceFull,
      onHead(head) {
        if (publication.isRetiredGeneration(head.generation)) {
          throw new SpatialPaperSyncError(
            "Paper coverage projection attempted to reuse a superseded generation",
            "GENERATION_HEAD_MISMATCH",
            "head",
            null,
          );
        }
        observedHead = head;
        observedAt = publication.recordObserved(head);
      },
    });
    signal.throwIfAborted();
    if (!update) {
      if (observedHead) publication.recordVerified(observedHead, false, observedAt ?? undefined);
      return false;
    }
    if (forceFull && current && samePaperProjectionHead(current, update)) {
      publication.verifyRestoredMap(update);
      publication.recordVerified(current, false, observedAt ?? undefined);
      return false;
    }
    const committed = await store.publish(update, current?.generation ?? null);
    if (committed) {
      // Apply synchronously after commit so a request sees either whole generation.
      const committedAt = publication.now();
      publication.activate(update, committedAt);
      publication.recordVerified(observedHead ?? update, true, observedAt ?? undefined, committedAt);
    } else {
      await loadSpatialPaperPublication(store, publication);
      const reloaded = publication.head();
      if (observedHead && reloaded && samePaperProjectionHead(reloaded, observedHead)) {
        publication.recordVerified(observedHead, false, observedAt ?? undefined);
      } else if (observedHead && current && reloaded && samePaperProjectionHead(reloaded, current)) {
        // Another writer did not replace the local head; keep the newer observed upstream
        // generation visible as lag instead of losing it and looking current.
        publication.recordObserved(observedHead);
      }
    }
    return true;
  } catch (error) {
    if (!signal.aborted) {
      if (error instanceof SpatialPaperSyncError) {
        publication.recordSyncFailure({
          code: error.code,
          stage: error.stage,
          observedHead: error.observedHead,
          observedAt,
        });
      } else if (observedHead) {
        publication.recordSyncFailure({
          code: "STORE_COMMIT_FAILED",
          stage: "commit",
          observedHead,
          observedAt,
        });
      } else {
        publication.recordSyncFailure({
          code: "DISCOVERY_UNREACHABLE",
          stage: "head",
          observedHead: null,
        });
      }
    }
    throw error;
  } finally {
    publication.endSync();
  }
}

/** Poll head on its own timer. Request handlers never call discovery. */
export function pollSpatialPaperPublication(
  store: Store, publication: Publication, query = discoveryPaperProjection(), intervalMs = 5000,
) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  let failed = false;
  const run = async () => {
    try {
      await synchronizeSpatialPaperPublication(store, publication, query, controller.signal);
      // Do not hold up ordinary head polling while a complete grant is paging.
      void publication.refreshGrants?.(controller.signal).catch(() => publication.clearGrants?.());
      failed = false;
    } catch (error) {
      publication.clearGrants?.();
      if (!controller.signal.aborted && !failed) {
        console.warn("OneEarth paper coverage projection could not synchronize:", error instanceof Error ? error.message : String(error));
        failed = true;
      }
    } finally {
      if (!controller.signal.aborted) timer = setTimeout(run, intervalMs).unref();
    }
  };
  timer = setTimeout(run, 0).unref();
  return () => { controller.abort(); publication.clearGrants?.(); clearTimeout(timer); };
}
