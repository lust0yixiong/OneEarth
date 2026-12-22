import { createHash } from "node:crypto";
import { cases } from "../src/domain/catalog";
import { assetById, assets, registerCoverageOnlyPapers } from "../src/domain/datasets";
import { sample } from "../src/domain/earth-search";
import { paperId, type CoverageOnlyPaperRecord } from "../src/domain/paper-record";
import { getModel } from "../src/domain/spatial";
import { windManifest } from "../src/domain/wind";
import type { PaperMapEntry, PaperProjectionHead } from "./paper-projection-contract";
import {
  derivePaperProjectionWatermark, samePaperProjectionHead,
  type PaperProjectionSyncError, type PaperProjectionSyncErrorCode, type PaperProjectionSyncErrorStage,
  type PaperProjectionUpstreamWatermark, type PaperProjectionWatermark,
} from "./paper-projection-watermark";
import type { SpatialPaperSnapshot, SpatialPaperUpdate, spatialPaperStore } from "./spatial-paper-store";
import {
  discoveryPaperProjection, fetchSpatialPaperUpdate, SpatialPaperSyncError, type ProjectionQuery,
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
  return Array.from(entries, ({ id, dsKey, title, type, points, profile }) => ({
    id, dsKey, coverageOnly: true, catalogSummary: true, paperTitle: "", studyContext: "", papers: 0, points,
    need: {
      datasetId: dsKey, name: title, product: title, type, source: "文献资料", status: "", detail: "",
      profile: { ...profile, access: "", limitation: "" }, tabs: [],
    },
  }));
}

/** Shared with precompute; historical records remain available only to explicitly named batches. */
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
  const retiredGenerations = new Set<string>();
  let paperIdentity = "";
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
    const seenIds = new Set<string>();
    for (const row of update.entries) {
      if (typeof row.id !== "string" || row.id.length === 0 || typeof row.dsKey !== "string" ||
          row.dsKey.length === 0 || typeof row.published !== "boolean" || seenIds.has(row.id))
        throw Error("Invalid or duplicate paper projection membership update");
      seenIds.add(row.id);
      const existing = nextRows.get(row.id);
      if (existing?.published) nextPublished.delete(existing.dsKey);
    }
    for (const row of update.entries) {
      nextRows.set(row.id, row);
      if (row.published) {
        const conflicting = nextPublished.get(row.dsKey);
        if (conflicting && conflicting.id !== row.id)
          throw Error("Paper projection update contains two published records for one dataset");
        nextPublished.set(row.dsKey, row);
      }
    }
    if (nextRows.size !== update.versionCount || nextPublished.size !== update.publishedCount)
      throw Error("Paper projection update does not match its complete snapshot totals");

    const heads = [...nextPublished.values()].sort((a, b) => a.dsKey < b.dsKey ? -1 : a.dsKey > b.dsKey ? 1 : 0);
    const nextIdentity = digest(heads.map(row => [row.dsKey, row.id]));
    if (nextIdentity !== paperIdentity) {
      registerPublishedPaperProjection(heads);
      paperIdentity = nextIdentity;
      lastYear = undefined;
    }
    rows = nextRows;
    published = nextPublished;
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

  return {
    activate,
    head: () => current,
    generation: () => current?.generation,
    revision: currentRevision,
    isRetiredGeneration: (generation: string) => retiredGenerations.has(generation),
    watermark,
    beginSync,
    endSync,
    recordObserved,
    recordVerified,
    recordSyncFailure,
    now,
    batchAvailable(ids: string[]) {
      return ids.every(id => !paperId(id) || rows.has(id));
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
    hydrateBatch(ids: string[]) {
      registerCoverageOnlyPapers(projectedCoverageRecords(ids.flatMap(id => {
        const row = assetById.has(id) ? undefined : rows.get(id);
        return row ? [row] : [];
      })));
    },
  };
}

type Store = Pick<Awaited<ReturnType<typeof spatialPaperStore>>, "publish" | "readCurrent">;
type Publication = ReturnType<typeof coveragePublication>;

export async function loadSpatialPaperPublication(store: Store, publication: Publication) {
  const snapshot: SpatialPaperSnapshot | null = await store.readCurrent();
  if (snapshot) publication.activate(snapshot, null);
}

export async function synchronizeSpatialPaperPublication(
  store: Store, publication: Publication, query: ProjectionQuery, signal: AbortSignal,
) {
  const current = publication.head();
  let observedHead: PaperProjectionHead | null = null;
  let observedAt: string | null = null;
  publication.beginSync();
  try {
    const update = await fetchSpatialPaperUpdate(query, current, signal, {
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
    if (!update) {
      if (observedHead) publication.recordVerified(observedHead, false, observedAt ?? undefined);
      return false;
    }
    signal.throwIfAborted();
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
      failed = false;
    } catch (error) {
      if (!controller.signal.aborted && !failed) {
        console.warn("OneEarth paper coverage projection could not synchronize:", error instanceof Error ? error.message : String(error));
        failed = true;
      }
    } finally {
      if (!controller.signal.aborted) timer = setTimeout(run, intervalMs).unref();
    }
  };
  timer = setTimeout(run, 0).unref();
  return () => { controller.abort(); clearTimeout(timer); };
}
