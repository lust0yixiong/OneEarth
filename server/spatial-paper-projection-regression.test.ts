import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  coveragePublication, synchronizeSpatialPaperPublication,
} from "./coverage-publication";
import type { PaperMapEntry, PaperProjectionHead } from "./paper-projection-contract";
import { assets } from "../src/domain/datasets";
import type { SpatialPaperSnapshot, SpatialPaperUpdate } from "./spatial-paper-store";
import { fetchSpatialPaperUpdate, SpatialPaperSyncError, type ProjectionQuery } from "./spatial-paper-sync";

const signal = new AbortController().signal;

test("final head failures are classified as reads, never commits", async()=>{
  const h={generation:"new",revision:"r",versionCount:0,publishedCount:0};
  for(const invalid of [false,true]){
    let count=0;
    await assert.rejects(fetchSpatialPaperUpdate(async input=>{
      if(input.operation==="page")return {...h,operation:"page",entries:[],nextCursor:null};
      if(++count===1)return {...h,operation:"head"};
      if(invalid)return {};
      throw Error("read interrupted");
    },null,signal),e=>e instanceof SpatialPaperSyncError && e.stage==="head" &&
      e.code===(invalid?"PROJECTION_VALIDATION_FAILED":"DISCOVERY_UNREACHABLE"));
    assert.equal(count,2);
  }
});

test("process-local generation guard retains the last 128 retired heads only",()=>{
  const view=coveragePublication();
  for(let n=0;n<=129;n++)view.activate({generation:"g"+n,revision:"r"+n,publishedCount:0,versionCount:0,entries:[]});
  assert.equal(view.isRetiredGeneration("g0"),false);
  assert.equal(view.isRetiredGeneration("g1"),true);
  assert.equal(view.isRetiredGeneration("g128"),true);
  assert.equal(view.isRetiredGeneration("g129"),false);
});

function entry(name: string, dsKey: string, published: boolean): PaperMapEntry {
  const digest = createHash("sha256").update(name).digest("hex");
  return {
    id: "earthnano:" + digest, dsKey, title: name, type: "fixture", source: "fixture",
    points: [[10.72, 46.8]], published,
    profile: { role: "data", spatial: "coverage", coverage: "fixture" },
  };
}

function sorted(rows: PaperMapEntry[]) {
  return [...rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function snapshotQuery(head: PaperProjectionHead, rows: PaperMapEntry[]): ProjectionQuery {
  const ordered = sorted(rows);
  return async input => input.operation === "head"
    ? { ...head, operation: "head" }
    : { ...head, operation: "page", entries: ordered, nextCursor: null };
}

function memoryStore(initial: SpatialPaperSnapshot | null = null) {
  let persisted = initial ? structuredClone(initial) : null;
  let publishes = 0;
  return {
    async readCurrent() { return persisted ? structuredClone(persisted) : null; },
    async publish(update: SpatialPaperUpdate, expected: string | null) {
      publishes++;
      if ((persisted?.generation ?? null) !== expected) return false;
      const byId = new Map<string, PaperMapEntry>(
        update.baseGeneration === undefined ? [] : (persisted?.entries ?? []).map(row => [row.id, row]),
      );
      for (const row of update.entries) byId.set(row.id, row);
      persisted = {
        generation: update.generation, revision: update.revision,
        publishedCount: update.publishedCount, versionCount: update.versionCount,
        entries: sorted([...byId.values()]),
      };
      return true;
    },
    get publishCalls() { return publishes; },
    get snapshot() { return persisted ? structuredClone(persisted) : null; },
  };
}

test("delta revocation removes published membership, fails closed during lag, and recovers on the same head", async () => {
  let tick = 0;
  const publication = coveragePublication(() => `2026-12-22T10:00:${String(tick++).padStart(2, "0")}.000Z`);
  const store = memoryStore();
  const a = entry("rev-a", "rev:ds-a", true);
  const b = entry("rev-b", "rev:ds-b", true);
  const h = entry("rev-h", "rev:ds-h", false);
  const g0: PaperProjectionHead = { generation: "rev-g0", revision: "rev-r0", publishedCount: 2, versionCount: 3 };
  await synchronizeSpatialPaperPublication(store, publication, snapshotQuery(g0, [a, b, h]), signal);
  assert.equal(publication.watermark().freshness, "current");
  const ready0 = publication.anchorPublication(g0);
  assert.equal(ready0.state, "ready");
  assert.deepEqual([...ready0.published.keys()].sort(), ["rev:ds-a", "rev:ds-b"]);
  assert.equal(publication.anchorPublication({ generation: g0.generation, revision: "other" }).state, "mismatch");

  // A failed new-generation page must not expose the older generation as ready.
  const g1: PaperProjectionHead = { generation: "rev-g1", revision: "rev-r1", publishedCount: 1, versionCount: 3 };
  await assert.rejects(
    synchronizeSpatialPaperPublication(store, publication, async input => {
      if (input.operation === "head") return { ...g1, operation: "head" };
      throw Error("page interrupted");
    }, signal),
    /page interrupted/,
  );
  assert.equal(publication.head()?.generation, "rev-g0");
  assert.equal(publication.watermark().syncState, "lagging");
  assert.equal(publication.watermark().freshness, "lagging_published");
  assert.equal(publication.anchorPublication(g0).state, "unavailable");
  assert.equal(publication.anchorPublication(g1).state, "unavailable");

  // Catch up with a same-target-generation delta that revokes A.
  const g1Query: ProjectionQuery = async input => input.operation === "head"
    ? { ...g1, operation: "head" }
    : { ...g1, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 1, entries: [{ ...a, published: false }], nextCursor: null };
  await synchronizeSpatialPaperPublication(store, publication, g1Query, signal);
  const ready1 = publication.anchorPublication(g1);
  assert.equal(ready1.state, "ready");
  assert.deepEqual([...ready1.published.keys()], ["rev:ds-b"]);
  assert.equal(publication.anchorPublication(g0).state, "mismatch");

  // Revoke the last published member and verify the published catalogue view follows.
  const g2: PaperProjectionHead = { generation: "rev-g2", revision: "rev-r2", publishedCount: 0, versionCount: 3 };
  await synchronizeSpatialPaperPublication(store, publication, async input => input.operation === "head"
    ? { ...g2, operation: "head" }
    : { ...g2, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 1, entries: [{ ...b, published: false }], nextCursor: null }, signal);
  const ready2 = publication.anchorPublication(g2);
  assert.equal(ready2.state, "ready");
  assert.equal(ready2.published.size, 0);
  assert.equal(publication.anchorPublication(g1).state, "mismatch");
  assert.equal(assets.some(asset => asset.id === a.id || asset.id === b.id), false);

  // A discovery outage makes the same local generation stale_unknown, never ready.
  await assert.rejects(
    synchronizeSpatialPaperPublication(store, publication, async () => { throw Error("offline"); }, signal),
    /offline/,
  );
  assert.equal(publication.watermark().syncState, "stale_unknown");
  assert.equal(publication.anchorPublication(g2).state, "unavailable");

  // Verification of the same generation/revision restores availability.
  assert.equal(await synchronizeSpatialPaperPublication(store, publication, async input => input.operation === "head"
    ? { ...g2, operation: "head" } : assert.fail("same head must not re-page"), signal), false);
  assert.equal(publication.watermark().freshness, "current");
  assert.equal(publication.anchorPublication(g2).state, "ready");
});

test("incomplete pages, duplicate published rows, stale deltas and old snapshots cannot replace a complete generation", async () => {
  const publication = coveragePublication();
  const store = memoryStore();
  const a = entry("guard-a", "guard:ds-a", true);
  const b = entry("guard-b", "guard:ds-b", true);
  const g0: PaperProjectionHead = { generation: "guard-g0", revision: "guard-r0", publishedCount: 2, versionCount: 2 };
  await synchronizeSpatialPaperPublication(store, publication, snapshotQuery(g0, [a, b]), signal);
  const callsBefore = store.publishCalls;

  // Full snapshot whose final page stops early (counts do not match) is rejected before commit.
  const incomplete: PaperProjectionHead = { generation: "guard-g1", revision: "guard-r1", publishedCount: 2, versionCount: 3 };
  await assert.rejects(
    synchronizeSpatialPaperPublication(store, publication, snapshotQuery(incomplete, [a, b]), signal),
    (error: unknown) => error instanceof SpatialPaperSyncError &&
      error.code === "PROJECTION_VALIDATION_FAILED" && error.stage === "validate",
  );
  assert.equal(store.publishCalls, callsBefore);
  assert.equal(publication.head()?.generation, "guard-g0");
  assert.equal(publication.watermark().syncState, "lagging");
  assert.equal(publication.anchorPublication(g0).state, "unavailable");

  // A delta that introduces a second published record for the same dataset is rejected.
  const c = entry("guard-c", "guard:ds-a", true);
  assert.throws(() => publication.activate({
    generation: "guard-bad", revision: "guard-bad-r", publishedCount: 2, versionCount: 3,
    baseGeneration: g0.generation, entries: [c],
  }), /two published records/);
  assert.equal(publication.head()?.generation, "guard-g0");

  // A delta based on another generation is ignored instead of being mixed into the active one.
  publication.activate({
    generation: "guard-stale-delta", revision: "guard-rx", publishedCount: 2, versionCount: 3,
    baseGeneration: "guard-old-base", entries: [c],
  });
  assert.equal(publication.head()?.generation, "guard-g0");

  // Advance to G1 with a valid history-only delta, then replay the old G0 full snapshot.
  const g1: PaperProjectionHead = { generation: "guard-g1", revision: "guard-r1", publishedCount: 2, versionCount: 3 };
  const oldSnapshot = structuredClone(store.snapshot)!;
  await synchronizeSpatialPaperPublication(store, publication, async input => input.operation === "head"
    ? { ...g1, operation: "head" }
    : { ...g1, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 1, entries: [{ ...entry("guard-hist", "guard:ds-h", false) }], nextCursor: null }, signal);
  assert.equal(publication.head()?.generation, "guard-g1");
  publication.activate(oldSnapshot);
  assert.equal(publication.head()?.generation, "guard-g1");
  assert.equal(publication.watermark().freshness, "current");
  assert.equal(publication.anchorPublication(g1).state, "ready");
});

test("old-generation heads, same-generation revision changes, and failed commits fail safe with recovery", async () => {
  const publication = coveragePublication();
  const store = memoryStore();
  const a = entry("ver-a", "ver:ds-a", true);
  const g0: PaperProjectionHead = { generation: "ver-g0", revision: "ver-r0", publishedCount: 1, versionCount: 1 };
  await synchronizeSpatialPaperPublication(store, publication, snapshotQuery(g0, [a]), signal);
  const g1: PaperProjectionHead = { generation: "ver-g1", revision: "ver-r1", publishedCount: 1, versionCount: 2 };
  await synchronizeSpatialPaperPublication(store, publication, async input => input.operation === "head"
    ? { ...g1, operation: "head" }
    : { ...g1, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 1, entries: [{ ...entry("ver-h", "ver:ds-h", false) }], nextCursor: null }, signal);
  assert.equal(publication.head()?.generation, "ver-g1");
  const callsBefore = store.publishCalls;

  // A stale old-generation head is rejected before paging or publishing, and cannot roll back G1.
  await assert.rejects(
    synchronizeSpatialPaperPublication(store, publication, snapshotQuery(g0, [a]), signal),
    (error: unknown) => error instanceof SpatialPaperSyncError && error.code === "GENERATION_HEAD_MISMATCH",
  );
  assert.equal(store.publishCalls, callsBefore);
  assert.equal(publication.head()?.generation, "ver-g1");
  assert.equal(store.snapshot?.generation, "ver-g1");
  assert.equal(publication.watermark().syncState, "stale_unknown");
  assert.equal(publication.anchorPublication(g1).state, "unavailable");
  assert.equal(await synchronizeSpatialPaperPublication(store, publication, async input => input.operation === "head"
    ? { ...g1, operation: "head" } : assert.fail("same head must not re-page"), signal), false);
  assert.equal(publication.anchorPublication(g1).state, "ready");

  // A same-generation revision mismatch is invalidation, not a silent replacement.
  const revised = { ...g1, revision: "ver-r1-revised" };
  await assert.rejects(
    synchronizeSpatialPaperPublication(store, publication, snapshotQuery(revised, [a]), signal),
    (error: unknown) => error instanceof SpatialPaperSyncError && error.code === "GENERATION_HEAD_MISMATCH",
  );
  assert.equal(store.publishCalls, callsBefore);
  assert.equal(publication.head()?.revision, "ver-r1");
  assert.equal(publication.watermark().syncState, "stale_unknown");
  assert.equal(publication.anchorPublication(g1).state, "unavailable");
  await synchronizeSpatialPaperPublication(store, publication, async input => input.operation === "head"
    ? { ...g1, operation: "head" } : assert.fail("same head must not re-page"), signal);
  assert.equal(publication.anchorPublication(g1).state, "ready");

  // Store optimistic conflict while the local head is unchanged preserves the newer observed upstream head.
  const conflictPub = coveragePublication();
  const conflictStore = memoryStore();
  await synchronizeSpatialPaperPublication(conflictStore, conflictPub, snapshotQuery(g0, [a]), signal);
  const conflictG1: PaperProjectionHead = { generation: "ver-conflict-g1", revision: "ver-conflict-r1", publishedCount: 1, versionCount: 2 };
  const keepOldStore = {
    async readCurrent() { return conflictStore.snapshot; },
    async publish() { return false; },
  };
  assert.equal(await synchronizeSpatialPaperPublication(keepOldStore, conflictPub, async input => input.operation === "head"
    ? { ...conflictG1, operation: "head" }
    : { ...conflictG1, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 1, entries: [{ ...entry("ver-conflict-h", "ver:ds-conflict-h", false) }], nextCursor: null }, signal), true);
  assert.equal(conflictPub.head()?.generation, "ver-g0");
  const conflictWatermark = conflictPub.watermark();
  assert.equal(conflictWatermark.syncState, "lagging");
  assert.equal(conflictWatermark.freshness, "lagging_published");
  assert.equal(conflictWatermark.upstream?.generation, "ver-conflict-g1");
  assert.equal(conflictPub.anchorPublication(g0).state, "unavailable");
});

test("delta pagination rejects duplicate/out-of-order pages without touching the current generation", async () => {
  const a = entry("page-a", "page:ds-a", true);
  const b = entry("page-b", "page:ds-b", true);
  const g0: PaperProjectionHead = { generation: "page-g0", revision: "page-r0", publishedCount: 2, versionCount: 2 };
  const publication = coveragePublication();
  const store = memoryStore();
  await synchronizeSpatialPaperPublication(store, publication, snapshotQuery(g0, [a, b]), signal);
  const g1: PaperProjectionHead = { generation: "page-g1", revision: "page-r1", publishedCount: 2, versionCount: 3 };
  const unordered = sorted([a, b]).reverse();
  await assert.rejects(fetchSpatialPaperUpdate(async input => input.operation === "head"
    ? { ...g1, operation: "head" }
    : { ...g1, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 2, entries: unordered, nextCursor: null }, g0, signal),
  (error: unknown) => error instanceof SpatialPaperSyncError && error.code === "PROJECTION_VALIDATION_FAILED");
  const duplicate: PaperMapEntry[] = [a, { ...a }];
  await assert.rejects(fetchSpatialPaperUpdate(async input => input.operation === "head"
    ? { ...g1, operation: "head" }
    : { ...g1, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 2, entries: duplicate, nextCursor: null }, g0, signal),
  (error: unknown) => error instanceof SpatialPaperSyncError && error.code === "PROJECTION_VALIDATION_FAILED");
  assert.equal(publication.head()?.generation, "page-g0");
  assert.equal(publication.anchorPublication(g0).state, "ready");
});
