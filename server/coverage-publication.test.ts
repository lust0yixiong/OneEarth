import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import express from "express";
import { coverageIndex } from "./coverage-index";
import { coveragePublication, projectedCoverageRecords, synchronizeSpatialPaperPublication } from "./coverage-publication";
import { coverageRouter } from "./coverage-router";
import { readPaperProjectionWatermark } from "./paper-projection-watermark";
import { assetById, assets, registerCoverageOnlyPapers } from "../src/domain/datasets";
import type { PaperMapEntry } from "./paper-projection-contract";
import { validPaperRecord } from "../src/domain/paper-record";
import { cellAt, cellShape, emptyFilters, gridSpec } from "../src/domain/spatial";
import type { Coordinate } from "../src/domain/types";

const grid = gridSpec("h3", 7);
const publicCell = "871f8aa03ffffff";
const point = cellShape(publicCell, grid).center as Coordinate;
const selection = { id: publicCell, grid, point };
const time = { period: [2003, 2003] as [number, number] };
const filters = { ...emptyFilters(), ...time, source: "paper", type: "coverage-test-selected" };
function record(name: string, kind: string, location: Coordinate, polygon = false): PaperMapEntry {
  const dsKey = "coverage-test:" + name;
  const id = "earthnano:" + createHash("sha256").update(JSON.stringify([dsKey, kind, location])).digest("hex");
  const [x, y] = location;
  const w = x - 0.025, s = y - 0.025, e = x + 0.025, n = y + 0.025;
  return {
    dsKey, id, title:name, type:kind, source:"文献资料", published:true, points:polygon ? [] : [location],
    profile:{
      role:"data", spatial:"coverage", years:time.period, coverage:"fixture",
      ...(polygon ? {areaBasis:"geometry",area:{type:"Polygon",coordinates:[[[w,s],[w,n],[e,n],[e,s],[w,s]]]}} : {}),
    },
  };
}

test("coverage publishes committed inputs, binds the exact scope, and never reuses an expired handle", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "coverage-publication-"));
  const index = coverageIndex(path.join(directory, "coverage.sqlite"));
  let indexClosed = false;
  const anchor = record("anchor", filters.type, point);
  const moving = record("moving", filters.type, point, true);
  const otherType = record("other-type", "coverage-test-other", point);
  const moved = record("moving", filters.type, [140,36], true);
  const historical = record("unpublished", filters.type, point);
  const [localProjection] = projectedCoverageRecords([anchor]);
  assert.deepEqual(localProjection.need.tabs, []);
  assert.equal(validPaperRecord(localProjection), false);
  const publication = coveragePublication();
  function apply(generation: string, entries: PaperMapEntry[], publishedCount: number, versionCount: number, baseGeneration?: string) {
    publication.activate({generation, revision:generation, entries, publishedCount, versionCount, baseGeneration});
    publication.recordVerified(publication.head()!,true);
  }
  const app = express();
  app.use(express.json({limit:"2mb"}));
  app.use("/api/coverage", coverageRouter(index, publication));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = "http://127.0.0.1:" + address.port;
  async function request(route: string, body?: unknown) {
    const response = await fetch(origin + "/api/coverage/" + route, body === undefined
      ? { signal: AbortSignal.timeout(5000) }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    assert.equal(response.headers.get("cache-control"), "no-store");
    return { status: response.status, body: await response.json() };
  }
  async function scope(overrides: Record<string, unknown> = {}) {
    const result = await request("scopes", { filters, selection, ...overrides });
    assert.equal(result.status, 200);
    return result.body;
  }
  const read = (s: {id: string; revision: string}) => request("cells",
    { id: s.id, revision: s.revision, grid, cells: [publicCell], includeProducts: true, includeReferences: true, requireSelection: true });
  async function ready(s: {id: string; revision: string; scope: unknown}) {
    for (let i = 0; i < 50; i++) {
      const result = await read(s);
      assert.equal(result.status, 200);
      assert.equal(result.body.revision, s.revision);
      assert.deepEqual(result.body.scope, s.scope);
      if (result.body.ready.includes(publicCell)) return result.body;
      assert.ok(result.body.pending > 0);
      assert.deepEqual(result.body.cells, []);
      assert.deepEqual(result.body.members, []);
      assert.deepEqual(result.body.references, []);
      await delay(10);
    }
    throw new Error("Coverage didn't finish");
  }
  try {
    for (const system of ["h3", "s2"] as const) {
      const grid = gridSpec(system, 4);
      const point: Coordinate = [179.98, 36];
      const selected = {grid, point, id: cellAt(point, grid)};
      const misplaced = {...selected, point: [0, 0]};
      assert.equal((await request("scopes", {filters, selection:misplaced})).status, 400);
      assert.equal((await request("scopes", {filters, selection:selected,
        batch:{ids:[], caseId:null, layer:"all", selection:misplaced}})).status, 400);
      // A valid selection reaches the unavailable-publication check during cold start.
      assert.equal((await request("scopes", {filters, selection:selected})).status, 503);
    }
    const coldStart = await request("scopes", {filters, selection});
    assert.equal(coldStart.status,503);
    assert.equal(coldStart.body.code,"coverage_unavailable");
    apply("g1",[anchor,moving,otherType],3,3);
    const original = await scope();
    const batch = { ids: [moving.id, otherType.id], layer: "all", selection, caseId: null };
    const frozen = await scope({batch});
    assert.deepEqual(frozen.scope, {
      filters: { ...filters, utcWindow: null }, selection, caseId: null, layer: "all", metric: "products",
      candidateCount: 2, candidateIdentity: frozen.scope.candidateIdentity,
    });
    assert.match(frozen.scope.candidateIdentity, /^[0-9a-f]{64}$/);
    // Read before warming the fine grid. A pending grid must not look like a verified zero.
    const cold = await read(frozen);
    assert.equal(cold.status, 200);
    assert.equal(cold.body.revision, frozen.revision);
    assert.deepEqual(cold.body.scope, frozen.scope);
    assert.equal(cold.body.pending, 1);
    assert.deepEqual(cold.body.ready, []);
    assert.deepEqual(cold.body.cells, []);
    assert.deepEqual(cold.body.members, []);
    assert.deepEqual(cold.body.references, []);
    const initial = await ready(original);
    assert.deepEqual(initial.cells, [[publicCell, 2]]);
    assert.deepEqual(initial.members, [[publicCell, [anchor.dsKey, moving.dsKey]]]);
    assert.deepEqual(initial.references, [[publicCell, [[anchor.dsKey, [anchor.id]], [moving.dsKey, [moving.id]]]]]);
    assert.deepEqual(initial.sourceIds, [[publicCell, [anchor.id, moving.id]]]);
    assert.deepEqual(original.scope.filters, { ...filters, utcWindow: null });
    assert.equal(original.scope.candidateCount, null);
    assert.equal(original.scope.candidateIdentity, null);

    const reordered = Object.fromEntries(Object.entries(filters).reverse());
    assert.equal((await scope({ filters: reordered })).id, original.id);
    const publicOnly = await ready(await scope({ filters: { ...emptyFilters(), ...time, source: "public" } }));
    assert.ok(publicOnly.members[0][1].includes("rgi:glacier-inventory"));
    assert.ok(!publicOnly.members[0][1].includes(anchor.dsKey));
    const allPaperTypes = await ready(await scope({ filters: { ...filters, type: "" } }));
    assert.deepEqual(allPaperTypes.members, [[publicCell, [anchor.dsKey, moving.dsKey, otherType.dsKey]]]);

    const equivalent = await scope({ batch: { ...batch, ids: [otherType.id, moving.id, moving.id], title: "different label" } });
    assert.equal(equivalent.id, frozen.id);
    assert.equal(equivalent.scope.candidateIdentity, frozen.scope.candidateIdentity);
    const second = await scope({ batch: { ...batch, ids: [anchor.id, otherType.id] } });
    assert.equal(second.scope.candidateCount, frozen.scope.candidateCount);
    assert.notEqual(second.scope.candidateIdentity, frozen.scope.candidateIdentity);
    const frozenRead = await ready(frozen);
    const secondRead = await ready(second);
    assert.deepEqual(frozenRead.cells, [[publicCell, 1]]);
    assert.deepEqual(secondRead.cells, [[publicCell, 1]]);
    assert.deepEqual(frozenRead.members, [[publicCell, [moving.dsKey]]]);
    assert.deepEqual(secondRead.members, [[publicCell, [anchor.dsKey]]]);
    const empty = await scope({ batch: { ...batch, ids: [] } });
    assert.equal(empty.scope.candidateCount, 0);
    assert.match(empty.scope.candidateIdentity, /^[0-9a-f]{64}$/);
    assert.deepEqual((await ready(empty)).sourceIds,[[publicCell,[]]]);

    const legacyScope = await scope({selection:null});
    const legacy = await request("cells", { id: legacyScope.id, grid, cells: [publicCell], includeProducts: true });
    assert.equal(legacy.status, 200);
    assert.deepEqual(legacy.body, {
      revision: legacyScope.revision, cells: [[publicCell, 2]], ready: [publicCell], pending: 0,
      members: [[publicCell, [anchor.dsKey, moving.dsKey]]],
      watermark: publication.watermark(),
    });
    const differentCell = cellAt([140,36], grid);
    const legacyBatch = await request("cells", { id: legacyScope.id, grid, cells: [publicCell, differentCell], requireSelection: false });
    assert.equal(legacyBatch.status, 200);
    assert.deepEqual(legacyBatch.body, {
      revision: legacyScope.revision, cells: [[publicCell, 2]], ready: [publicCell, differentCell], pending: 0,
      watermark: publication.watermark(),
    });
    const cellsRequest = {id: legacyScope.id, grid, cells: Array(512).fill(publicCell)};
    const limit = await request("cells", cellsRequest);
    assert.equal(limit.status, 200);
    assert.deepEqual(limit.body.ready, [publicCell]);
    for (const cells of [[], Array(513).fill(publicCell)]) {
      assert.equal((await request("cells", {...cellsRequest, cells})).status, 400);
    }
    assert.equal((await request("cells", {...cellsRequest, includeProducts:true})).status, 400);
    assert.equal((await request("cells", {...cellsRequest, cells:[publicCell], includeReferences:true})).status, 400);
    const atLimit = await scope({batch:{...batch, ids:Array(10000).fill(moving.id)}});
    assert.equal(atLimit.scope.candidateCount, 1);
    assert.equal((await request("scopes", {filters, batch:{...batch, ids:Array(10001).fill(moving.id)}})).status, 400);
    assert.equal((await request("scopes", {filters, revision:"A".repeat(64)})).status, 400);

    for (const invalid of ["bad-cell", cellAt(point, gridSpec("h3", 6)), cellAt(point, gridSpec("s2", 7))]) {
      const mixed = await request("cells", {...cellsRequest, cells: [publicCell, invalid]});
      assert.equal(mixed.status, 400, "reject mixed cell IDs before counting");
    }
    const unavailableBatch = await request("scopes", {
      filters, batch: {...batch, ids: [moving.id, historical.id]},
    });
    assert.equal(unavailableBatch.status, 503);
    assert.equal(unavailableBatch.body.code, "coverage_inputs_unavailable");
    assert.equal("id" in unavailableBatch.body, false);

    const stale = record("orphaned-cache", filters.type, point);
    registerCoverageOnlyPapers(projectedCoverageRecords([stale]));
    assert.ok(assetById.has(stale.id));
    const unowned = await request("scopes", {filters, batch:{...batch, ids:[stale.id]}});
    assert.equal(unowned.status, 503, "process cache alone cannot establish a publication");
    assert.equal(unowned.body.code, "coverage_inputs_unavailable");

    const outOfScope = await request("cells", {id: frozen.id, revision: frozen.revision, grid, cells: [differentCell]});
    assert.equal(outOfScope.status, 400);
    const unbound = await read(legacyScope);
    assert.equal(unbound.status, 400);
    assert.equal(unbound.body.code, "coverage_selection_required");
    assert.equal((await scope({ filters: { ...filters, period: [1900,1900] } })).scope.filters.period[0], 1900);
    const zero = await ready(await scope({ filters: { ...filters, period: [1900,1900] } }));
    assert.deepEqual(zero.ready,[publicCell]);
    assert.deepEqual(zero.cells,[]);
    assert.deepEqual(zero.members,[[publicCell,[]]]);

    for (let i = 0; i < 10; i++) await ready(original);
    apply("g2",[{...historical,published:false}],3,4,"g1");
    assert.equal((await request("revision")).body.revision, original.revision);
    apply("g3",[{...moving,published:false},moved],3,5,"g2");
    assert.deepEqual(assets.filter(asset=>asset.datasetId===moving.dsKey).map(asset=>asset.id),[moved.id]);
    const expired = await read(original);
    assert.equal(expired.status, 410);
    assert.equal(expired.body.code, "coverage_scope_expired");
    assert.equal("scope" in expired.body, false);
    assert.equal((await read(frozen)).status, 410);
    assert.notEqual(expired.body.revision, original.revision);
    const wrongRevision = await request("scopes", { filters, selection, revision: original.revision });
    assert.equal(wrongRevision.status, 409);
    assert.equal(wrongRevision.body.code, "coverage_revision_changed");
    const next = await scope();
    assert.notEqual(next.id, original.id);
    assert.deepEqual((await ready(next)).members, [[publicCell, [anchor.dsKey]]]);
    assert.equal(assetById.has(historical.id), false);
    for (const ids of [[historical.id],[moving.id],[historical.id,moving.id],[anchor.id,moving.id]]) {
      const denied = await request("scopes",{filters,revision:next.revision,batch:{...batch,ids}});
      assert.equal(denied.status,503);
      assert.equal(denied.body.code,"coverage_inputs_unavailable");
      assert.equal("id" in denied.body,false);
      assert.doesNotMatch(JSON.stringify(denied.body),/earthnano:/);
    }
    assert.equal(assetById.has(historical.id),false);
    assert.ok(!assets.some(asset => asset.id === historical.id));
    const saved = await scope({batch:{...batch,ids:[anchor.id]}});
    assert.deepEqual((await ready(saved)).sourceIds,[[publicCell,[anchor.id]]]);
    assert.deepEqual(assets.filter(asset=>asset.datasetId===moving.dsKey).map(asset=>asset.id),[moved.id]);
    const reopened = coveragePublication();
    reopened.activate({generation:"g3",revision:"g3",publishedCount:3,versionCount:5,
      entries:[moved,anchor,otherType,{...moving,published:false},{...historical,published:false}]});
    assert.equal(reopened.revision(), next.revision, "revision must be independent of in-process registration order");
    assert.equal(reopened.batchAvailable([anchor.id]),false,"restart must verify the upstream head first");
    reopened.recordVerified(reopened.head()!,false);
    assert.equal(reopened.batchAvailable([anchor.id,moved.id]),true);
    assert.equal(reopened.batchAvailable([moving.id]),false);

    apply("g4",[{...moved,published:false}],2,5,"g3");
    assert.notEqual((await request("revision")).body.revision, next.revision);
    assert.ok(!assets.some(asset => asset.id === moved.id));
    assert.ok(assetById.has(moving.id), "historical cited records remain addressable");
    // A repeat registration refreshes the retained scope before the 33rd distinct registration.
    const byYear = (year: number) => scope({filters:{...filters, period:[year,year]}});
    const first = await byYear(1960);
    const oldest = await byYear(1961);
    for (let year=1962; year<1992; year++) await byYear(year);
    assert.equal((await byYear(1960)).id, first.id);
    assert.equal((await read(oldest)).status, 200);
    await byYear(1992);
    assert.equal((await read(first)).status, 200);
    const evicted = await read(oldest);
    assert.equal(evicted.status, 410);
    assert.equal(evicted.body.code, "coverage_scope_expired");

    const beforeUnavailable = await scope();
    await index.close();
    indexClosed = true;
    const unavailable = await read(beforeUnavailable);
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.body.code, "coverage_unavailable");
    assert.equal("scope" in unavailable.body, false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (!indexClosed) await index.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("coverage router returns versioned watermark on revision, scopes and cells, keeps no /watermark route, and aligns data with local generation", async () => {
  const grid = gridSpec("h3", 7);
  const point: [number, number] = [121.47, 31.23];
  const cell = cellAt(point, grid);
  const selection = { id: cell, grid, point };
  const filters = { ...emptyFilters(), type: "p8-watermark-http-fixture", period: [2004, 2004] as [number, number] };
  const anchor = record("wm-anchor", filters.type, point);
  const moving = record("wm-moving", filters.type, point);
  const moved = { ...record("wm-moved", filters.type, [140, 36]), dsKey: moving.dsKey };
  const historical = record("wm-historical", filters.type, point);

  let tick = 0;
  const publication = coveragePublication(() => `2026-12-13T12:00:${String(tick++).padStart(2, "0")}.000Z`);
  let persisted: { generation: string; revision: string; publishedCount: number; versionCount: number; entries: PaperMapEntry[] } | null = null;
  const store = {
    async readCurrent() { return persisted ? structuredClone(persisted) : null; },
    async publish(update: { generation: string; revision: string; publishedCount: number; versionCount: number; entries: PaperMapEntry[]; baseGeneration?: string }, expected: string | null) {
      if ((persisted?.generation ?? null) !== expected) return false;
      const byId = new Map<string, PaperMapEntry>(update.baseGeneration === undefined ? [] : (persisted?.entries ?? []).map(e => [e.id, e]));
      for (const entry of update.entries) byId.set(entry.id, entry);
      persisted = { generation: update.generation, revision: update.revision, publishedCount: update.publishedCount, versionCount: update.versionCount, entries: [...byId.values()] };
      return true;
    },
  };

  let onCandidates: (() => void) | undefined;
  const directory = await mkdtemp(path.join(tmpdir(), "oneearth-coverage-wm-"));
  const index = coverageIndex(path.join(directory, "coverage.sqlite"));
  const app = express();
  app.use(express.json());
  app.use("/api/coverage", coverageRouter(index, {
    ...publication,
    async paperCandidates() {
      onCandidates?.();
      return [anchor.id, moving.id, moved.id, historical.id];
    },
  }));
  // Legacy router without watermark callback must omit watermark for backward compatibility.
  app.use("/legacy/coverage", coverageRouter(index, { revision: () => publication.revision() }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const origin = "http://127.0.0.1:" + address.port;
  const call = async (route: string, body?: object, prefix = "/api/coverage/") => {
    const response = await fetch(origin + prefix + route, body === undefined
      ? { method: "GET" }
      : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const text = await response.text();
    let json: any;
    try { json = JSON.parse(text); } catch { json = text; }
    return { status: response.status, cacheControl: response.headers.get("cache-control"), body: json };
  };
  const signal = AbortSignal.timeout(5000);

  const sorted = (entries: PaperMapEntry[]) => [...entries].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  try {
    // Q2 / AC-01: No /api/coverage/watermark endpoint; cold-start revision/scopes/cells return 503 with watermark.
    assert.equal((await call("watermark")).status, 404);
    for (const [route, body] of [
      ["revision", undefined],
      ["scopes", { filters, selection }],
      ["cells", { id: "missing", grid, cells: [cell] }],
    ] as const) {
      const res = await call(route, body);
      assert.equal(res.status, 503);
      assert.equal(res.cacheControl, "no-store");
      assert.equal(res.body.code, "coverage_unavailable");
      const wm = readPaperProjectionWatermark(res.body.watermark);
      assert.ok(wm);
      assert.equal(wm.syncState, "uninitialized");
      assert.equal(wm.freshness, "unknown");
      assert.equal(wm.coverageRevision, null);
    }

    // AC-02: G0 synced -> current across revision, scopes, cells; legacy router omits watermark.
    const headG0 = { generation: "http-g0", revision: "http-rev-0", publishedCount: 2, versionCount: 2 };
    await synchronizeSpatialPaperPublication(store, publication, async input => input.operation === "head"
      ? { ...headG0, operation: "head" }
      : { ...headG0, operation: "page", entries: sorted([anchor, moving]), nextCursor: null }, signal);

    const revG0 = await call("revision");
    assert.equal(revG0.status, 200);
    assert.equal(readPaperProjectionWatermark(revG0.body.watermark)?.freshness, "current");
    assert.equal(revG0.body.watermark.coverageRevision, revG0.body.revision);

    const legacyRev = await call("revision", undefined, "/legacy/coverage/");
    assert.equal(legacyRev.status, 200);
    assert.equal("watermark" in legacyRev.body, false);

    const scopeG0 = await call("scopes", { filters, selection, revision: revG0.body.revision });
    assert.equal(scopeG0.status, 200);
    assert.equal(scopeG0.body.watermark.local.generation, "http-g0");
    assert.equal(scopeG0.body.watermark.freshness, "current");
    const exact={filters,selection,batch:{ids:[moving.id],caseId:null,layer:"all",selection}};
    const explicit=await call("scopes",exact);
    assert.equal(explicit.status,200);
    const compute=()=>call("cells",{id:explicit.body.id,revision:explicit.body.revision,grid,cells:[cell],
      includeProducts:true,includeReferences:true,requireSelection:true});
    assert.equal((await compute()).status,200);

    // AC-03: G1 page failure -> G0 retained, read-only scopes still allowed, watermark reports lagging_published.
    const headG1 = { generation: "http-g1", revision: "http-rev-1", publishedCount: 2, versionCount: 3 };
    await assert.rejects(synchronizeSpatialPaperPublication(store, publication, async input => {
      if (input.operation === "head") return { ...headG1, operation: "head" };
      throw Error("page 2 timeout");
    }, signal));

    const readOnlyWhileLagging = await call("scopes", { filters, selection: null });
    assert.equal(readOnlyWhileLagging.status, 200);
    assert.equal(readOnlyWhileLagging.body.revision, revG0.body.revision);
    assert.equal(readOnlyWhileLagging.body.watermark.syncState, "lagging");
    assert.equal(readOnlyWhileLagging.body.watermark.lagKind, "published_changed");
    assert.equal(readOnlyWhileLagging.body.watermark.freshness, "lagging_published");
    assert.equal(readOnlyWhileLagging.body.watermark.local.generation, "http-g0");
    assert.equal(readOnlyWhileLagging.body.watermark.upstream.generation, "http-g1");
    assert.equal("message" in readOnlyWhileLagging.body.watermark.lastError, false);

    const cellsWhileLagging = await call("cells", { id: scopeG0.body.id, revision: revG0.body.revision, grid, cells: [cell], requireSelection: true });
    assert.equal(cellsWhileLagging.status, 200);
    assert.equal(cellsWhileLagging.body.watermark.freshness, "lagging_published");
    assert.equal(cellsWhileLagging.body.watermark.local.generation, "http-g0");
    assert.equal((await call("scopes",exact)).status,503,"cached scope registration must check freshness");
    const staleRead=await compute();
    assert.equal(staleRead.status,410);
    assert.doesNotMatch(JSON.stringify(staleRead.body),/earthnano:/);
    const stalePublic=await call("cells",{id:scopeG0.body.id,grid,cells:[cell],includeProducts:true,includeReferences:true});
    assert.equal(stalePublic.status,503);
    assert.doesNotMatch(JSON.stringify(stalePublic.body),/earthnano:/);

    // AC-05: Catch up to G1 -> old scope 410 and old-revision scope 409 both carry G1 watermark.
    await synchronizeSpatialPaperPublication(store, publication, async input => input.operation === "head"
      ? { ...headG1, operation: "head" }
      : { ...headG1, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 2, entries: sorted([{ ...moving, published: false }, moved]), nextCursor: null }, signal);

    const expiredG0 = await call("cells", { id: scopeG0.body.id, revision: revG0.body.revision, grid, cells: [cell], requireSelection: true });
    assert.equal(expiredG0.status, 410);
    assert.equal(expiredG0.body.watermark.freshness, "current");
    assert.equal(expiredG0.body.watermark.local.generation, "http-g1");

    const staleRevScope = await call("scopes", { filters, selection, revision: revG0.body.revision });
    assert.equal(staleRevScope.status, 409);
    assert.equal(staleRevScope.body.watermark.freshness, "current");
    assert.equal(staleRevScope.body.watermark.local.generation, "http-g1");

    const scopeG1 = await call("scopes", { filters, selection });
    assert.equal(scopeG1.status, 200);
    const revG1 = scopeG1.body.revision;

    // AC-06: history-only catch-up cannot grant an archived ID new coverage authority.
    const headG2 = { generation: "http-g2-history", revision: "http-rev-1", publishedCount: 2, versionCount: 4 };
    await assert.rejects(synchronizeSpatialPaperPublication(store, publication, async input => {
      if (input.operation === "head") return { ...headG2, operation: "head" };
      throw Error("history page failed");
    }, signal));

    const missingHistBatch = await call("scopes", { filters, batch: { ids: [historical.id], caseId: null, layer: "all", selection } });
    assert.equal(missingHistBatch.status, 503);
    assert.equal(missingHistBatch.body.code, "coverage_inputs_unavailable");
    assert.equal(missingHistBatch.body.watermark.lagKind, "history_only");
    assert.equal(missingHistBatch.body.watermark.freshness, "lagging_history");

    await synchronizeSpatialPaperPublication(store, publication, async input => input.operation === "head"
      ? { ...headG2, operation: "head" }
      : { ...headG2, operation: "page", baseGeneration: input.baseGeneration, deltaTotal: 1, entries: [{ ...historical, published: false }], nextCursor: null }, signal);

    // Existing G1 scope stays valid and reports G2 current watermark.
    const g1ScopeOnG2 = await call("cells", { id: scopeG1.body.id, revision: revG1, grid, cells: [cell], requireSelection: true });
    assert.equal(g1ScopeOnG2.status, 200);
    assert.equal(g1ScopeOnG2.body.revision, revG1);
    assert.equal(g1ScopeOnG2.body.watermark.local.generation, "http-g2-history");
    assert.equal(g1ScopeOnG2.body.watermark.freshness, "current");

    const presentHistBatch = await call("scopes", { filters, batch: { ids: [historical.id], caseId: null, layer: "all", selection } });
    assert.equal(presentHistBatch.status, 503);
    assert.equal(presentHistBatch.body.code, "coverage_inputs_unavailable");
    assert.equal(presentHistBatch.body.watermark.freshness, "current");

    // Q2 atomicity: if local generation advances mid-cells read, return 410 instead of mixing old data with new watermark.
    onCandidates = () => {
      onCandidates = undefined;
      publication.activate({
        generation: "http-g3-midflight", revision: "http-rev-1", publishedCount: 2, versionCount: 4,
        baseGeneration: "http-g2-history", entries: [],
      });
    };
    const midflight = await call("cells", { id: scopeG1.body.id, revision: revG1, grid, cells: [cell], requireSelection: true });
    assert.equal(midflight.status, 410);
    assert.equal(midflight.body.code, "coverage_scope_expired");
    assert.equal(midflight.body.watermark.local.generation, "http-g3-midflight");
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await index.close();
    await rm(directory, { recursive: true, force: true });
  }
});
