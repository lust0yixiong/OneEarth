import {grant,accessFixture} from "./fixtures/service-grants";
import assert from "node:assert/strict";
import test from "node:test";
import {
  coveragePublication, loadSpatialPaperPublication, synchronizeSpatialPaperPublication,
} from "./coverage-publication";
import type { PaperMapEntry, PaperProjectionHead, PaperProjectionResult } from "./paper-projection-contract";
import { readPaperProjectionWatermark } from "./paper-projection-watermark";
import type { SpatialPaperSnapshot, SpatialPaperUpdate } from "./spatial-paper-store";
import {
  discoveryPaperProjection, fetchSpatialPaperUpdate, ProjectionBaseUnavailable,
  ProjectionGenerationChanged, ProjectionUninitialized, SpatialPaperSyncError, type ProjectionQuery,
} from "./spatial-paper-sync";

const longitude = 180.00000000000006;
const latitude = 90.00000000000003;
const signal = AbortSignal.timeout(5000);
const area: NonNullable<PaperMapEntry["profile"]["area"]> = {
  type: "MultiPolygon",
  bbox: [171, -latitude, longitude, latitude],
  coordinates: [[[[171, -latitude], [171, latitude], [longitude, latitude], [longitude, -latitude], [171, -latitude]]]],
};

function record(id: string, published: boolean): PaperMapEntry {
  return {
    id: "earthnano:" + id.repeat(64), dsKey: "fixture",
    title: "Antimeridian fixture", type: "fixture", source: "fixture",
    points: [[-longitude, latitude], [179.99999999999997, -latitude]],
    profile: { role: "data", spatial: "coverage", coverage: "fixture", areaBasis: "geometry", area: structuredClone(area) },
    published,
  };
}

function query(entries: PaperMapEntry[]): ProjectionQuery {
  const head = { revision: "revision-2", generation: "generation-2", versionCount: 2, publishedCount: 1 };
  return async input => {
    const reply: PaperProjectionResult = input.operation === "head" ? { ...head, operation: "head" }
      : { ...head, operation: "page", entries, nextCursor: null, baseGeneration: input.baseGeneration };
    return reply;
  };
}

test("projection bounds two-ULP spillover on each axis without changing version identities or the source payload", async () => {
  const rows = [record("1", false), record("2", true)];
  const source = structuredClone(rows);
  const snapshot = await fetchSpatialPaperUpdate(query(rows), null, signal);
  assert.ok(snapshot);
  assert.deepEqual(rows, source);
  assert.equal(snapshot.revision, "revision-2");
  assert.equal(snapshot.generation, "generation-2");
  for (const [i, row] of snapshot.entries.entries()) {
    assert.equal(row.id, source[i].id);
    assert.equal(row.published, source[i].published);
    assert.deepEqual(row.points, [[-180, 90], [179.99999999999997, -90]]);
    assert.deepEqual(row.profile.area, {
      type: "MultiPolygon", bbox: [171, -90, 180, 90],
      coordinates: [[[[171, -90], [171, 90], [180, 90], [180, -90], [171, -90]]]],
    });
  }
});

test("actually out-of-bound coordinates and a raw open ring leave the current projection in place", async () => {
  const publication = coveragePublication();
  publication.activate({
    revision: "revision-1", generation: "generation-1", versionCount: 1, publishedCount: 1,
    entries: [{ ...record("0", true), points: [], profile: { role: "data", spatial: "coverage", coverage: "fixture" } }],
  });
  const original = publication.head();
  const store = {
    async publish() { assert.fail("an invalid generation must never be persisted"); },
    async readCurrent() { assert.fail("current generation must remain active"); },
  };
  const historical = record("1", false);
  const badPoint = record("2", true);
  badPoint.points[0] = [-180.00000000000009, 90];
  const badLatitude = record("2", true);
  badLatitude.profile.area = { type: "Polygon", coordinates: [[[171, 89], [172, 89], [172, 90.00000000000004], [171, 89]]] };
  const badBounds = record("2", true);
  badBounds.profile.area!.bbox = [171, -90, 180.001, 90];
  const open = record("2", true);
  open.profile.area = { type: "Polygon", coordinates: [[[longitude, 20], [179, 21], [179, 20], [180, 20]]] };
  for (const row of [badPoint, badLatitude, badBounds, open]) {
    await assert.rejects(synchronizeSpatialPaperPublication(store, publication, query([historical, row]), signal),
      /Invalid paper coverage projection/);
    assert.deepEqual(publication.head(), original);
    const watermark = publication.watermark();
    assert.equal(watermark.syncState, "lagging");
    assert.equal(watermark.lagKind, "published_changed");
    assert.equal(watermark.freshness, "lagging_published");
    assert.equal(watermark.upstream?.generation, "generation-2");
    assert.equal(watermark.lastError?.code, "PROJECTION_VALIDATION_FAILED");
    assert.equal(watermark.lastError?.stage, "validate");
    assert.equal("message" in (watermark.lastError ?? {}), false);
  }
});

test("synchronizeSpatialPaperPublication tracks cold start, G0/G1 page failure, generation change invalidation, catch-up, history-only and restart", async () => {
  let tick = 0;
  const clock = () => `2026-12-13T11:00:${String(tick++).padStart(2, "0")}.000Z`;
  const publication = coveragePublication(clock);

  const g0a = { ...record("a", true), dsKey: "ds-anchor", points: [[10.72, 46.8]] as [number, number][], profile: { role: "data" as const, spatial: "coverage" as const, coverage: "fixture" } };
  const g0b = { ...record("b", true), dsKey: "ds-moving", points: [[10.72, 46.8]] as [number, number][], profile: { role: "data" as const, spatial: "coverage" as const, coverage: "fixture" } };
  const g1Moved = { ...record("c", true), dsKey: "ds-moving", points: [[20, 30]] as [number, number][], profile: { role: "data" as const, spatial: "coverage" as const, coverage: "fixture" } };
  const g2History = { ...record("d", false), dsKey: "ds-archived", points: [[20, 30]] as [number, number][], profile: { role: "data" as const, spatial: "coverage" as const, coverage: "fixture" } };

  let persisted: SpatialPaperSnapshot | null = null;
  let failCommit = false;
  const store = {
    async readCurrent() { return persisted ? structuredClone(persisted) : null; },
    async publish(update: SpatialPaperUpdate, expected: string | null) {
      if (failCommit) throw Error("simulated pg rollback");
      if ((persisted?.generation ?? null) !== expected) return false;
      const byId = new Map<string, PaperMapEntry>(update.baseGeneration === undefined ? [] : (persisted?.entries ?? []).map(e => [e.id, e]));
      for (const entry of update.entries) byId.set(entry.id, entry);
      persisted = {
        generation: update.generation, revision: update.revision,
        publishedCount: update.publishedCount, versionCount: update.versionCount,
        entries: [...byId.values()].sort((x, y) => x.id < y.id ? -1 : 1),
      };
      return true;
    },
  };

  // AC-01: Cold start before any attempt -> uninitialized/unknown.
  const initWm = publication.watermark();
  assert.equal(initWm.syncState, "uninitialized");
  assert.equal(initWm.freshness, "unknown");
  assert.equal(initWm.coverageRevision, null);
  assert.deepEqual(readPaperProjectionWatermark(initWm), initWm);

  // Cold start when Discovery is uninitialized -> unavailable + fixed error category.
  await assert.rejects(
    synchronizeSpatialPaperPublication(store, publication, async () => { throw new ProjectionUninitialized("uninitialized"); }, signal),
    SpatialPaperSyncError,
  );
  const unavailWm = publication.watermark();
  assert.equal(unavailWm.syncState, "unavailable");
  assert.equal(unavailWm.freshness, "unknown");
  assert.equal(unavailWm.upstreamReachable, false);
  assert.equal(unavailWm.lastError?.code, "DISCOVERY_UNINITIALIZED");
  assert.equal(unavailWm.lastError?.stage, "head");
  assert.deepEqual(readPaperProjectionWatermark(unavailWm), unavailWm);

  // AC-02: Commit G0 -> current.
  const headG0: PaperProjectionHead = { generation: "p8-g0", revision: "rev-g0", publishedCount: 2, versionCount: 2 };
  const queryG0: ProjectionQuery = async input => input.operation === "head"
    ? { ...headG0, operation: "head" }
    : { ...headG0, operation: "page", entries: [g0a, g0b], nextCursor: null };
  assert.equal(await synchronizeSpatialPaperPublication(store, publication, queryG0, signal), true);
  const wmG0 = publication.watermark();
  assert.equal(wmG0.syncState, "current");
  assert.equal(wmG0.lagKind, "none");
  assert.equal(wmG0.freshness, "current");
  assert.equal(wmG0.local?.generation, "p8-g0");
  assert.ok(wmG0.local?.committedAt);
  assert.equal(wmG0.upstream?.generation, "p8-g0");
  assert.equal(wmG0.lastError, null);
  const revG0 = publication.revision();
  assert.ok(revG0);

  // AC-03: G1 published, page 2 fails -> G0 retained AND known upstream G1 preserved.
  const headG1: PaperProjectionHead = { generation: "p8-g1", revision: "rev-g1", publishedCount: 2, versionCount: 3 };
  const page2Fail: ProjectionQuery = async input => {
    if (input.operation === "head") return { ...headG1, operation: "head" };
    if (input.cursor === "") return { ...headG1, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 2, entries: [{ ...g0b, published: false }], nextCursor: g0b.id };
    throw Error("simulated page 2 disconnect");
  };
  await assert.rejects(synchronizeSpatialPaperPublication(store, publication, page2Fail, signal), /page 2 disconnect/);
  assert.equal(publication.head()?.generation, "p8-g0");
  assert.equal(publication.revision(), revG0);
  const wmLag = publication.watermark();
  assert.equal(wmLag.syncState, "lagging");
  assert.equal(wmLag.lagKind, "published_changed");
  assert.equal(wmLag.freshness, "lagging_published");
  assert.equal(wmLag.local?.generation, "p8-g0");
  assert.equal(wmLag.upstream?.generation, "p8-g1");
  assert.equal(wmLag.upstreamReachable, true);
  assert.equal(wmLag.lastError?.code, "PROJECTION_PAGE_FAILED");
  assert.equal(wmLag.lastError?.stage, "page");
  assert.deepEqual(readPaperProjectionWatermark(wmLag), wmLag);

  // AC-04(a): Mid-page CATALOG_GENERATION_CHANGED -> old upstream head G1 is invalidated; stale_unknown until re-verified.
  const genChanged: ProjectionQuery = async input => {
    if (input.operation === "head") return { ...headG1, operation: "head" };
    throw new ProjectionGenerationChanged("generation moved");
  };
  await assert.rejects(synchronizeSpatialPaperPublication(store, publication, genChanged, signal), /generation moved/);
  assert.equal(publication.head()?.generation, "p8-g0");
  const wmInvalidated = publication.watermark();
  assert.equal(wmInvalidated.syncState, "stale_unknown");
  assert.equal(wmInvalidated.lagKind, "unknown");
  assert.equal(wmInvalidated.freshness, "unknown");
  assert.equal(wmInvalidated.upstream, null);
  assert.equal(wmInvalidated.upstreamReachable, false);
  assert.equal(wmInvalidated.lastError?.code, "CATALOG_GENERATION_CHANGED");
  assert.equal(wmInvalidated.lastError?.stage, "page");
  assert.deepEqual(readPaperProjectionWatermark(wmInvalidated), wmInvalidated);

  // AC-04(b): Store commit failure keeps G0 and retains known upstream G1.
  failCommit = true;
  const queryG1FullFallback: ProjectionQuery = async input => {
    if (input.operation === "head") return { ...headG1, operation: "head" };
    if (input.baseGeneration) throw new ProjectionBaseUnavailable("base evicted");
    return { ...headG1, operation: "page", entries: [g0a, { ...g0b, published: false }, g1Moved], nextCursor: null };
  };
  await assert.rejects(synchronizeSpatialPaperPublication(store, publication, queryG1FullFallback, signal), /pg rollback/);
  failCommit = false;
  const wmCommitFail = publication.watermark();
  assert.equal(wmCommitFail.local?.generation, "p8-g0");
  assert.equal(wmCommitFail.upstream?.generation, "p8-g1");
  assert.equal(wmCommitFail.syncState, "lagging");
  assert.equal(wmCommitFail.lastError?.code, "STORE_COMMIT_FAILED");
  assert.equal(wmCommitFail.lastError?.stage, "commit");

  // AC-05: Catch-up to G1 via CATALOG_BASE_UNAVAILABLE full fallback -> current, coverageRevision changes.
  assert.equal(await synchronizeSpatialPaperPublication(store, publication, queryG1FullFallback, signal), true);
  const revG1 = publication.revision();
  assert.notEqual(revG1, revG0);
  const wmG1 = publication.watermark();
  assert.equal(wmG1.syncState, "current");
  assert.equal(wmG1.lagKind, "none");
  assert.equal(wmG1.freshness, "current");
  assert.equal(wmG1.local?.generation, "p8-g1");
  assert.equal(wmG1.lastError, null);

  // AC-06: History-only addition (G1 -> G2: same revision & publishedCount, versionCount + 1).
  const headG2: PaperProjectionHead = { generation: "p8-g2-history", revision: "rev-g1", publishedCount: 2, versionCount: 4 };
  let blockG2Page = true;
  const queryG2: ProjectionQuery = async input => {
    if (input.operation === "head") return { ...headG2, operation: "head" };
    if (blockG2Page) throw Error("page blocked");
    if (input.baseGeneration === undefined) return { ...headG2, operation: "page",
      entries: [g0a, {...g0b, published:false}, g1Moved, g2History], nextCursor:null };
    return { ...headG2, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 1, entries: [g2History], nextCursor: null };
  };
  await assert.rejects(synchronizeSpatialPaperPublication(store, publication, queryG2, signal), /page blocked/);
  const wmHistLag = publication.watermark();
  assert.equal(wmHistLag.syncState, "lagging");
  assert.equal(wmHistLag.lagKind, "history_only");
  assert.equal(wmHistLag.freshness, "lagging_history");
  assert.equal(wmHistLag.local?.generation, "p8-g1");
  assert.equal(wmHistLag.upstream?.generation, "p8-g2-history");
  assert.equal(wmHistLag.coverageRevision, revG1);

  blockG2Page = false;
  assert.equal(await synchronizeSpatialPaperPublication(store, publication, queryG2, signal), true);
  assert.equal(publication.revision(), revG1, "history-only addition must not force coverageRevision to change");
  const wmG2 = publication.watermark();
  assert.equal(wmG2.syncState, "current");
  assert.equal(wmG2.lagKind, "none");
  assert.equal(wmG2.freshness, "current");
  assert.equal(wmG2.local?.generation, "p8-g2-history");
  assert.equal(wmG2.local?.versionCount, 4);

  // AC-07: Discovery offline -> stale_unknown; cold restart from persisted PG -> committedAt=null, stale_unknown until verified.
  await assert.rejects(
    synchronizeSpatialPaperPublication(store, publication, async () => { throw Error("ECONNREFUSED"); }, signal),
    /ECONNREFUSED/,
  );
  const wmOffline = publication.watermark();
  assert.equal(wmOffline.syncState, "stale_unknown");
  assert.equal(wmOffline.freshness, "unknown");
  assert.equal(wmOffline.upstream, null);
  assert.equal(wmOffline.upstreamReachable, false);
  assert.equal(wmOffline.lastError?.code, "DISCOVERY_UNREACHABLE");
  assert.equal(wmOffline.lastError?.stage, "head");

  const restarted = coveragePublication(clock);
  await loadSpatialPaperPublication(store, restarted);
  const wmRestart = restarted.watermark();
  assert.equal(wmRestart.local?.generation, "p8-g2-history");
  assert.equal(wmRestart.local?.committedAt, null, "Q3: no DB timestamp migration, committedAt is null on cold load");
  assert.equal(wmRestart.upstream, null);
  assert.equal(wmRestart.upstreamReachable, null);
  assert.equal(wmRestart.syncState, "stale_unknown");
  assert.equal(wmRestart.freshness, "unknown");
  assert.deepEqual(readPaperProjectionWatermark(wmRestart), wmRestart);

  // After a restore, verify a full page without committing the same generation again.
  assert.equal(await synchronizeSpatialPaperPublication(store, restarted, queryG2, signal), false);
  const wmVerified = restarted.watermark();
  assert.equal(wmVerified.syncState, "current");
  assert.equal(wmVerified.freshness, "current");
  assert.equal(wmVerified.local?.committedAt, null);
  assert.equal(wmVerified.lastError, null);
});

test("discoveryPaperProjection maps A2A FAILED_PRECONDITION and 503 UNAVAILABLE to typed errors", async () => {
  accessFixture("spatial",grant("sync",5275,"spatial","discovery"));
  const makeFetcher = (status: number, body: unknown): typeof fetch => async () =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/a2a+json" } });

  const genChanged = discoveryPaperProjection("http://127.0.0.1:5275", makeFetcher(400, {
    error: { status: "FAILED_PRECONDITION", details: [{ domain: "a2a-protocol.org", reason: "CATALOG_GENERATION_CHANGED" }] },
  }));
  await assert.rejects(genChanged({ operation: "page", generation: "g1", cursor: "", limit: 10 }, signal), ProjectionGenerationChanged);

  const baseUnavailable = discoveryPaperProjection("http://127.0.0.1:5275", makeFetcher(400, {
    error: { status: "FAILED_PRECONDITION", details: [{ domain: "a2a-protocol.org", reason: "CATALOG_BASE_UNAVAILABLE" }] },
  }));
  await assert.rejects(baseUnavailable({ operation: "page", generation: "g1", cursor: "", limit: 10, baseGeneration: "g0" }, signal), ProjectionBaseUnavailable);

  const uninitialized = discoveryPaperProjection("http://127.0.0.1:5275", makeFetcher(503, {
    error: { status: "UNAVAILABLE", message: "uninitialized" },
  }));
  await assert.rejects(uninitialized({ operation: "head" }, signal), ProjectionUninitialized);
});

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(r => { resolve = r; });
  return { promise, resolve };
}

test("valid head publishes observation immediately while second page or commit blocks, with exact before/after/failure timestamp semantics", async () => {
  let tick = 0;
  const clock = () => `2026-12-13T12:30:${String(tick++).padStart(2, "0")}.000Z`;
  const publication = coveragePublication(clock);

  const g0a = { ...record("1", true), dsKey: "ds-1", points: [[10.72, 46.8]] as [number, number][], profile: { role: "data" as const, spatial: "coverage" as const, coverage: "fixture" } };
  const g0b = { ...record("2", true), dsKey: "ds-2", points: [[10.72, 46.8]] as [number, number][], profile: { role: "data" as const, spatial: "coverage" as const, coverage: "fixture" } };
  const g1Moved = { ...record("3", true), dsKey: "ds-2", points: [[20, 30]] as [number, number][], profile: { role: "data" as const, spatial: "coverage" as const, coverage: "fixture" } };
  const g2History = { ...record("4", false), dsKey: "ds-hist", points: [[20, 30]] as [number, number][], profile: { role: "data" as const, spatial: "coverage" as const, coverage: "fixture" } };
  const headG0: PaperProjectionHead = { generation: "block-g0", revision: "block-r0", publishedCount: 2, versionCount: 2 };
  const headG1: PaperProjectionHead = { generation: "block-g1", revision: "block-r1", publishedCount: 2, versionCount: 3 };
  const headG2Hist: PaperProjectionHead = { generation: "block-g2-hist", revision: "block-r1", publishedCount: 2, versionCount: 4 };

  let persisted: SpatialPaperSnapshot | null = null;
  let commitGate: ReturnType<typeof deferred> | null = null;
  let commitEntered: ReturnType<typeof deferred> | null = null;
  let failCommit = false;
  const store = {
    async readCurrent() { return persisted ? structuredClone(persisted) : null; },
    async publish(update: SpatialPaperUpdate, expected: string | null) {
      if (commitEntered) commitEntered.resolve();
      if (commitGate) await commitGate.promise;
      if (failCommit) throw Error("commit aborted");
      if ((persisted?.generation ?? null) !== expected) return false;
      const byId = new Map<string, PaperMapEntry>(update.baseGeneration === undefined ? [] : (persisted?.entries ?? []).map(e => [e.id, e]));
      for (const entry of update.entries) byId.set(entry.id, entry);
      persisted = {
        generation: update.generation, revision: update.revision,
        publishedCount: update.publishedCount, versionCount: update.versionCount,
        entries: [...byId.values()].sort((x, y) => x.id < y.id ? -1 : 1),
      };
      return true;
    },
  };

  // Initial commit G0: lastAttemptAt < observedAt === lastVerifiedAt < committedAt === lastSyncedAt.
  await synchronizeSpatialPaperPublication(store, publication, async input => input.operation === "head"
    ? { ...headG0, operation: "head" }
    : { ...headG0, operation: "page", entries: [g0a, g0b], nextCursor: null }, signal);
  const wmBefore = publication.watermark();
  const revG0 = publication.revision();
  assert.equal(wmBefore.syncState, "current");
  assert.equal(wmBefore.freshness, "current");
  assert.equal(wmBefore.inFlight, false);
  assert.ok(wmBefore.lastAttemptAt && wmBefore.upstream?.observedAt && wmBefore.lastVerifiedAt && wmBefore.local?.committedAt && wmBefore.lastSyncedAt);
  assert.equal(wmBefore.lastVerifiedAt, wmBefore.upstream.observedAt);
  assert.equal(wmBefore.lastSyncedAt, wmBefore.local.committedAt);
  assert.ok(wmBefore.lastAttemptAt < wmBefore.upstream.observedAt);
  assert.ok(wmBefore.upstream.observedAt < wmBefore.local.committedAt);

  // 1) G1 second page blocks -> immediately lagging_published while local G0 stays atomic, then page fails preserving G1 observedAt.
  const page2Entered = deferred();
  const page2Gate = deferred();
  const failingRun = synchronizeSpatialPaperPublication(store, publication, async input => {
    if (input.operation === "head") return { ...headG1, operation: "head" };
    if (input.cursor === "") return { ...headG1, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 2, entries: [{ ...g0b, published: false }], nextCursor: g0b.id };
    page2Entered.resolve();
    await page2Gate.promise;
    throw Error("page 2 hung and failed");
  }, signal);
  await page2Entered.promise;
  const wmPage2Pending = publication.watermark();
  assert.equal(publication.head()?.generation, "block-g0");
  assert.equal(publication.revision(), revG0);
  assert.equal(wmPage2Pending.local?.generation, "block-g0");
  assert.equal(wmPage2Pending.upstream?.generation, "block-g1");
  assert.equal(wmPage2Pending.upstreamReachable, true);
  assert.equal(wmPage2Pending.inFlight, true);
  assert.equal(wmPage2Pending.syncState, "lagging");
  assert.equal(wmPage2Pending.lagKind, "published_changed");
  assert.equal(wmPage2Pending.freshness, "lagging_published");
  assert.equal(wmPage2Pending.lastVerifiedAt, wmBefore.lastVerifiedAt, "lastVerifiedAt must not advance while lagging");
  assert.equal(wmPage2Pending.lastSyncedAt, wmBefore.lastSyncedAt, "lastSyncedAt must not advance before commit");
  const g1FirstObservedAt = wmPage2Pending.upstream!.observedAt;
  assert.ok(g1FirstObservedAt > wmBefore.local!.committedAt!);

  page2Gate.resolve();
  await assert.rejects(failingRun, /page 2 hung and failed/);
  const wmPage2Failed = publication.watermark();
  assert.equal(wmPage2Failed.local?.generation, "block-g0");
  assert.equal(wmPage2Failed.upstream?.generation, "block-g1");
  assert.equal(wmPage2Failed.upstream?.observedAt, g1FirstObservedAt, "page failure must preserve original head observedAt");
  assert.equal(wmPage2Failed.inFlight, false);
  assert.equal(wmPage2Failed.syncState, "lagging");
  assert.equal(wmPage2Failed.freshness, "lagging_published");
  assert.equal(wmPage2Failed.lastError?.code, "PROJECTION_PAGE_FAILED");
  assert.equal(wmPage2Failed.lastError?.stage, "page");
  assert.ok(wmPage2Failed.lastError!.at > g1FirstObservedAt);
  assert.equal(wmPage2Failed.lastVerifiedAt, wmBefore.lastVerifiedAt);
  assert.equal(wmPage2Failed.lastSyncedAt, wmBefore.lastSyncedAt);

  // 2) Second page blocks then returns CATALOG_GENERATION_CHANGED -> old upstream invalidated to stale_unknown.
  const genChangeEntered = deferred();
  const genChangeGate = deferred();
  const genChangeRun = synchronizeSpatialPaperPublication(store, publication, async input => {
    if (input.operation === "head") return { ...headG1, operation: "head" };
    if (input.cursor === "") return { ...headG1, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 2, entries: [{ ...g0b, published: false }], nextCursor: g0b.id };
    genChangeEntered.resolve();
    await genChangeGate.promise;
    throw new ProjectionGenerationChanged("generation moved mid-page");
  }, signal);
  await genChangeEntered.promise;
  assert.equal(publication.watermark().freshness, "lagging_published");
  genChangeGate.resolve();
  await assert.rejects(genChangeRun, /generation moved mid-page/);
  const wmGenChanged = publication.watermark();
  assert.equal(wmGenChanged.syncState, "stale_unknown");
  assert.equal(wmGenChanged.freshness, "unknown");
  assert.equal(wmGenChanged.upstream, null);
  assert.equal(wmGenChanged.upstreamReachable, false);
  assert.equal(wmGenChanged.lastError?.code, "CATALOG_GENERATION_CHANGED");

  // 3a) Commit failure after valid G1 head -> preserves head observedAt (< lastError.at) and keeps G0 atomic.
  const queryG1TwoPages: ProjectionQuery = async input => {
    if (input.operation === "head") return { ...headG1, operation: "head" };
    if (input.cursor === "") return { ...headG1, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 2, entries: [{ ...g0b, published: false }], nextCursor: g0b.id };
    return { ...headG1, operation: "page", baseGeneration: input.baseGeneration, entries: [g1Moved], nextCursor: null };
  };
  failCommit = true;
  commitEntered = deferred();
  commitGate = deferred();
  const failedCommitRun = synchronizeSpatialPaperPublication(store, publication, queryG1TwoPages, signal);
  await commitEntered.promise;
  const g1FailedCommitObservedAt = publication.watermark().upstream!.observedAt;
  assert.equal(publication.watermark().lastError, null, "fresh valid head must clear prior CATALOG_GENERATION_CHANGED");
  commitGate.resolve();
  await assert.rejects(failedCommitRun, /commit aborted/);
  failCommit = false;
  const wmFailedCommit = publication.watermark();
  assert.equal(wmFailedCommit.local?.generation, "block-g0");
  assert.equal(wmFailedCommit.upstream?.observedAt, g1FailedCommitObservedAt);
  assert.equal(wmFailedCommit.lastError?.code, "STORE_COMMIT_FAILED");
  assert.ok(wmFailedCommit.lastError!.at > g1FailedCommitObservedAt);

  // 3b) Next poll observes valid G1 head while store.publish blocks -> stays lagging_published with local G0 atomic, then flips to current with exact timestamps.
  commitEntered = deferred();
  commitGate = deferred();
  const commitRun = synchronizeSpatialPaperPublication(store, publication, queryG1TwoPages, signal);
  await commitEntered.promise;
  const wmBeforeCommit = publication.watermark();
  assert.equal(publication.head()?.generation, "block-g0");
  assert.equal(publication.revision(), revG0);
  assert.equal(wmBeforeCommit.local?.generation, "block-g0");
  assert.equal(wmBeforeCommit.upstream?.generation, "block-g1");
  assert.equal(wmBeforeCommit.inFlight, true);
  assert.equal(wmBeforeCommit.syncState, "lagging");
  assert.equal(wmBeforeCommit.freshness, "lagging_published");
  const g1CommitObservedAt = wmBeforeCommit.upstream!.observedAt;
  assert.equal(wmBeforeCommit.lastVerifiedAt, wmBefore.lastVerifiedAt);
  assert.equal(wmBeforeCommit.lastSyncedAt, wmBefore.lastSyncedAt);

  commitGate.resolve();
  commitGate = null;
  commitEntered = null;
  assert.equal(await commitRun, true);
  const wmAfterCommit = publication.watermark();
  const revG1 = publication.revision();
  assert.notEqual(revG1, revG0);
  assert.equal(wmAfterCommit.local?.generation, "block-g1");
  assert.equal(wmAfterCommit.upstream?.generation, "block-g1");
  assert.equal(wmAfterCommit.upstream?.observedAt, g1CommitObservedAt, "commit must preserve head observedAt");
  assert.equal(wmAfterCommit.lastVerifiedAt, g1CommitObservedAt);
  assert.ok(wmAfterCommit.local?.committedAt && wmAfterCommit.local.committedAt > g1CommitObservedAt);
  assert.equal(wmAfterCommit.lastSyncedAt, wmAfterCommit.local.committedAt);
  assert.equal(wmAfterCommit.inFlight, false);
  assert.equal(wmAfterCommit.syncState, "current");
  assert.equal(wmAfterCommit.freshness, "current");
  assert.equal(wmAfterCommit.lastError, null);

  // 4) History-only second page blocks -> immediately lagging_history (public directory still allowed), then commits without changing coverageRevision.
  const histEntered = deferred();
  const histGate = deferred();
  const histRun = synchronizeSpatialPaperPublication(store, publication, async input => {
    if (input.operation === "head") return { ...headG2Hist, operation: "head" };
    if (input.cursor === "") return { ...headG2Hist, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 2, entries: [{ ...g0b, published: false }], nextCursor: g0b.id };
    histEntered.resolve();
    await histGate.promise;
    return { ...headG2Hist, operation: "page", baseGeneration: input.baseGeneration, entries: [g2History], nextCursor: null };
  }, signal);
  await histEntered.promise;
  const wmHistPending = publication.watermark();
  assert.equal(wmHistPending.local?.generation, "block-g1");
  assert.equal(wmHistPending.upstream?.generation, "block-g2-hist");
  assert.equal(wmHistPending.inFlight, true);
  assert.equal(wmHistPending.syncState, "lagging");
  assert.equal(wmHistPending.lagKind, "history_only");
  assert.equal(wmHistPending.freshness, "lagging_history");
  assert.equal(wmHistPending.coverageRevision, revG1);
  const histObservedAt = wmHistPending.upstream!.observedAt;

  histGate.resolve();
  assert.equal(await histRun, true);
  const wmHistDone = publication.watermark();
  assert.equal(publication.revision(), revG1);
  assert.equal(wmHistDone.syncState, "current");
  assert.equal(wmHistDone.freshness, "current");
  assert.equal(wmHistDone.upstream?.observedAt, histObservedAt);
  assert.equal(wmHistDone.lastVerifiedAt, histObservedAt);
  assert.ok(wmHistDone.local!.committedAt! > histObservedAt);
});
