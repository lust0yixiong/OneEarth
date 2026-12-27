import test from "node:test";
import assert from "node:assert/strict";
import { emptyFilters, cellAt, gridSpec } from "../domain/grid-input";
import { coverageWatermarkFixture } from "../../server/fixtures/coverage-watermark";
import { coverageAccess, isCoverageDenied, wait } from "./coverage";
import type { CoverageSelection } from "../domain/coverage-attachment";
import { intensityBand, intensityColor } from "./intensity";

const revision = "a".repeat(64);
const scope = "ad8aba40-3c07-4639-baa3-4d58418f8548";
const watermark = coverageWatermarkFixture(revision);
const doiHead = { revision: "r0", generation: "g0" };
const coverageHead = { revision, doiHead, current: true, notice: "" };
const filters = emptyFilters();
const grid = gridSpec("h3", 3);
const paper = "earthnano:" + "c".repeat(64);
const doi = "10.99999/test-only";
const coordinate = (point: CoverageSelection["point"]): CoverageSelection => ({ id: cellAt(point, grid), grid, point });
const a = coordinate([0, 0]);
const b = coordinate([15, 15]);

type Wire = { id: string; revision: string; grid: typeof grid; cells: string[]; selection?: CoverageSelection;
  includeDatasetDois?: boolean; doiHead?: typeof doiHead; requireSelection?: boolean; includeProducts?: boolean; includeReferences?: boolean };

function fixture(custom?: (request: Wire, payload: ReturnType<typeof reply>, label: string) => Response | Promise<Response>) {
  const bindings = new Map<string, CoverageSelection>();
  const requests: Wire[] = [];
  const fetcher: typeof fetch = async (url, options) => {
    const body = JSON.parse(String(options?.body)) as Wire;
    if (String(url).endsWith("/scopes")) {
      const selected = body.selection!;
      bindings.set(selected.id, selected);
      return Response.json({ id: scope, revision, scope: summary(selected), watermark }, { headers: { "X-OneEarth-Request-Id": "scope-http" } });
    }
    requests.push(body);
    const branch = body.includeDatasetDois ? "doi" : "products";
    const value = reply(body, bindings.get(body.cells[0])!);
    return custom?.(body, value, branch) ?? response(value, branch);
  };
  return { client: coverageAccess(fetcher), requests };
}

const summary = (selection: CoverageSelection) => ({ filters, selection, candidateCount: null, candidateIdentity: null, layer: "all", metric: "products", caseId: null });
const response = (value: unknown, branch: string) => Response.json(value, { headers: { "X-OneEarth-Request-Id": branch + "-http" } });

test("viewport detects denied coverage separately from temporary service failure", async () => {
  for (const status of [401, 403, 503]) {
    const client = coverageAccess(async url => String(url).endsWith("/scopes")
      ? Response.json({ id: scope, revision }) : Response.json({}, { status }));
    await assert.rejects(client.viewport(coverageHead, filters, grid, [a.id], AbortSignal.timeout(1000)),
      error => isCoverageDenied(error) === (status !== 503));
  }
});

function reply(request: Wire, selection: CoverageSelection) {
  const [id] = request.cells;
  const common = { revision, watermark, scope: summary(selection), ready: [id], pending: 0, cells: [[id, 1]] };
  return { ...common, ...(request.includeDatasetDois ? {
    datasetDois: { head: doiHead, cells: [[id, 1]], members: [[id, [doi]]], references: [[id, [[doi, [paper]]]]] },
  } : { members: [[id, ["product"]]], references: [[id, [["product", [paper]]]]] }) };
}

test("one selected scope issues independent product and DOI reads with the same binding", async () => {
  const { client, requests } = fixture();
  const result = await client.materials(coverageHead, filters, a, AbortSignal.timeout(1000));
  const productRequest = { id: scope, revision, grid, cells: [a.id], requireSelection: true, includeProducts: true, includeReferences: true };
  assert.deepEqual(requests, [productRequest, { ...productRequest, includeDatasetDois: true, doiHead }]);
  assert.deepEqual(result.products, ["product"]);
  assert.deepEqual([...result.dois!], [[doi, [paper]]]);
  assert.deepEqual(result.doiHead, doiHead);
  assert.deepEqual(result.requestIds, { scope: "scope-http", products: "products-http", doi: "doi-http" });
});

test("either branch may fail without blanking the other; failures do not fall back or leak", async () => {
  for (const [broken, status, reason] of [["doi", 403, "denied"], ["products", 503, "unavailable"], ["doi", 409, "conflict"], ["doi", 410, "expired"]] as const) {
    const { client, requests } = fixture((_wire, data, branch) => branch === broken
      ? Response.json({}, { status, headers: { "X-OneEarth-Request-Id": "error-http" } }) : response(data, branch));
    const result = await client.materials(coverageHead, filters, a, AbortSignal.timeout(1000));
    assert.equal(requests.length, 2);
    assert.equal(result.requestIds[broken], "error-http");
    if (broken === "doi") { assert.deepEqual(result.products, ["product"]); assert.equal(result.dois, undefined); assert.equal(result.doiIssue?.kind, reason); }
    else { assert.deepEqual([...result.dois!], [[doi, [paper]]]); assert.equal(result.products, undefined); assert.equal(result.productIssue?.kind, reason); }
  }
});

test("two DOI entries keep each approved source list separate from ordinary product sources", async () => {
  const otherDoi = "10.99999/other-public-record", otherPaper = "earthnano:" + "d".repeat(64);
  const { client } = fixture((_wire, data, branch) => response(branch === "doi" ? { ...data, datasetDois: {
    head: doiHead, cells: [[a.id, 2]], members: [[a.id, [doi, otherDoi]]],
    references: [[a.id, [[doi, [paper]], [otherDoi, [otherPaper]]]]],
  } } : data, branch));
  const result = await client.materials(coverageHead, filters, a, AbortSignal.timeout(1000));
  assert.deepEqual([...result.references!], [["product", [paper]]]);
  assert.deepEqual([...result.dois!], [[doi, [paper]], [otherDoi, [otherPaper]]]);
});

test("DOI zero needs the two explicit empty rows; absent, wrong-cell and pending rows stay unknown", async () => {
  for (const variant of ["zero", "missing", "wrong-cell", "no-extension", "pending"] as const) {
    const signal = AbortSignal.timeout(4000);
    const { client } = fixture((_wire, data, branch) => {
      if (branch !== "doi") return response(data, branch);
      if (variant === "pending") return response({ ...data, ready: [], pending: 1, cells: [], datasetDois: { head: doiHead, cells: [] } }, branch);
      const detail = { head: doiHead, cells: [], members: [[a.id, []]],
        references: variant === "missing" ? undefined : [[variant === "wrong-cell" ? b.id : a.id, []]] };
      return response({ ...data, datasetDois: variant === "no-extension" ? undefined : detail }, branch);
    });
    const result = await client.materials(coverageHead, filters, a, signal);
    assert.deepEqual(result.products, ["product"]);
    if (variant === "zero") assert.equal(result.dois?.size, 0);
    else { assert.equal(result.dois, undefined); assert.equal(result.doiIssue?.kind, variant === "pending" ? "pending" : "unknown"); }
  }
});

test("late selection and changed publication cannot install old DOI results", async () => {
  let release!: () => void;
  let started = false;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const { client } = fixture(async (wire, data, branch) => {
    if (wire.cells[0] === a.id) { started = true; await waiting; }
    if (wire.cells[0] === b.id && branch === "doi") {
      assert.ok("datasetDois" in data && data.datasetDois, "the DOI branch must start from a valid DOI fixture");
      return response({ ...data, datasetDois: { ...data.datasetDois, head: { generation: "g1", revision: "r1" } } }, branch);
    }
    return response(data, branch);
  });
  const stale = new AbortController();
  const old = client.materials(coverageHead, filters, a, stale.signal);
  const rejected = assert.rejects(old, { name: "AbortError" });
  while (!started) await wait(5, AbortSignal.timeout(1000));
  stale.abort();
  const next = await client.materials(coverageHead, filters, b, AbortSignal.timeout(1000));
  release();
  await rejected;
  assert.equal(next.coverage.summary.selection.id, b.id);
  assert.deepEqual(next.products, ["product"]);
  assert.equal(next.dois, undefined);
  assert.equal(next.doiIssue?.kind, "conflict");
});

test("original intensity bands are used only for the verified R2 annual and full-period request", async () => {
  const r2 = gridSpec("h3", 2);
  const ids = [cellAt([0, 0], r2), cellAt([15, 15], r2)];
  const gridInputs: object[] = [];
  const status = { ...summary(a), selection: null };
  const fetcher: typeof fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(new Headers(init?.headers).has("X-OneEarth-Map-Purpose"), false);
    assert.equal(new Headers(init?.headers).has("Authorization"), false);
    if (String(url).endsWith("/scopes")) return response({ id: scope, revision, scope: status, watermark }, "scope");
    gridInputs.push(body);
    return response({ revision, watermark, scope: status, ready: ids, pending: 0,
      studyIntensity: { head: doiHead, year: body.year, singleYear: body.singleYear, cells: [[ids[0], 0, -1], [ids[1], 0.42, 10]] } }, "intensity");
  };
  const client = coverageAccess(fetcher);
  const slots = [{ year: 2000, singleYear: true }, { year: 2000, singleYear: false }, { year: 2025, singleYear: false },
    { year: 2026, singleYear: true }, { year: 2026, singleYear: false }];
  for (const slot of slots) {
    const result = await client.intensity(coverageHead, filters, r2, ids, slot, AbortSignal.timeout(1000));
    assert.deepEqual(result?.values.get(ids[0]), { value: 0, band: -1 });
    assert.deepEqual(result?.values.get(ids[1]), { value: 0.42, band: 10 });
    assert.deepEqual(gridInputs.at(-1), { id: scope, revision, grid: r2, cells: ids, doiHead, includeStudyIntensity: true, ...slot });
    assert.equal(result?.requestId, "intensity-http");
  }
  assert.equal(intensityBand(.42), 10);
  assert.equal(intensityColor(10), "rgb(128,201,187)");
  assert.equal(intensityColor(-1), undefined);
  assert.equal(intensityColor(undefined), undefined);
  assert.equal(await client.intensity(coverageHead, filters, grid, ids, { year: 2026, singleYear: false }, AbortSignal.timeout(1000)), undefined);
  assert.equal(await client.intensity({ ...coverageHead, doiHead: undefined }, filters, r2, ids, { year: 2026, singleYear: false }, AbortSignal.timeout(1000)), undefined);
  assert.equal(await client.intensity(coverageHead, { ...filters, source: "paper" }, r2, ids, { year: 2026, singleYear: false }, AbortSignal.timeout(1000)), undefined);
  for (const year of [1999, 2027]) await assert.rejects(client.intensity(coverageHead, filters, r2, ids,
    { year, singleYear: false }, AbortSignal.timeout(1000)), /格或年份无效/);
  assert.equal(gridInputs.length, slots.length);
});

test("intensity rejects incomplete and mismatched year/head results and cancelled requests", async () => {
  const r2 = gridSpec("h3", 2);
  const ids = [cellAt([0, 0], r2), cellAt([15, 15], r2)];
  const slot = { year: 2025, singleYear: true };
  const status = { ...summary(a), selection: null };
  for (const variant of ["missing", "wrong-head", "wrong-year", "403", "410", "503", "late"] as const) {
    const controller = new AbortController();
    const client = coverageAccess(async url => {
      if (String(url).endsWith("/scopes")) return response({ id: scope, revision, scope: status, watermark }, "scope");
      if (variant === "403" || variant === "410" || variant === "503") return Response.json({}, { status: Number(variant) });
      if (variant === "late") controller.abort();
      return response({ revision, scope: status, watermark, ready: ids, pending: 0,
        studyIntensity: { head: variant === "wrong-head" ? { ...doiHead, generation: "next" } : doiHead,
          year: variant === "wrong-year" ? 2026 : slot.year, singleYear: true,
          cells: variant === "missing" ? [[ids[0], 0, -1]] : [[ids[0], 0, -1], [ids[1], 0, -1]] } }, "intensity");
    });
    const checks = { missing: /格点尚未核实/, "wrong-head": /版本发生冲突/, "wrong-year": /版本发生冲突/,
      403: /无法读取/, 410: /已过期/, 503: /暂不可用/, late: /aborted/i };
    await assert.rejects(client.intensity(coverageHead, filters, r2, ids, slot, controller.signal), checks[variant]);
  }
});

const emptyBatch = { ids: [] as string[], layer: "all" as const, selection: null, caseId: null };
test("11 same-origin registration isolates empty, unrestricted and deduplicated grid caches", async () => {
  const calls: (number | null)[] = [];
  const issued = new Map<string, object>();
  const client = coverageAccess(async (url, init) => {
    assert.equal(init?.mode, "same-origin");
    const input = JSON.parse(String(init?.body));
    assert.equal(input.revision, revision);
    if (url === "/api/coverage/scopes") {
      const size = input.batch ? new Set(input.batch.ids).size : null;
      calls.push(size);
      const id = scope.slice(0, -1) + calls.length;
      const binding = { ...summary(a), selection: null, candidateCount: size,
        candidateIdentity: size === null ? null : String(size).repeat(64) };
      issued.set(id, binding);
      return Response.json({ id, revision, scope: binding, watermark });
    }
    assert.equal(url, "/api/coverage/cells");
    assert.deepEqual(input.cells, [a.id]);
    const binding = issued.get(input.id) as { candidateCount: number | null };
    const n = binding.candidateCount ?? 7;
    return Response.json({ revision, watermark, scope: binding, ready: input.cells, pending: 0, cells: n ? [[a.id, n]] : [] });
  });
  const read = (batch?: typeof emptyBatch | null) => client.viewport(coverageHead, filters, grid, [a.id], AbortSignal.timeout(1000), "products", batch);
  await assert.rejects(client.viewport(coverageHead, filters, grid, [], AbortSignal.timeout(1000), "products", emptyBatch));
  assert.equal(calls.length, 0);
  assert.equal((await read())?.counts.get(a.id), 7);
  assert.equal((await read({ ...emptyBatch, ids: Array(10000).fill("x") }))?.counts.get(a.id), 1);
  assert.equal((await read(emptyBatch))?.counts.size, 0);
  assert.equal((await read(null))?.counts.get(a.id), 7);
  assert.ok((await read(emptyBatch))?.ready.has(a.id));
  client.clear();
  assert.equal((await read(emptyBatch))?.counts.size, 0);
  assert.deepEqual(calls, [null, 1, 0, 0]);
});

test("11 empty selection checks digest, count, members and refusal without an unrestricted retry", async () => {
  const binding = { ...summary(a), candidateCount: 0, candidateIdentity: "b".repeat(64) };
  for (const mode of ["ok", "digest", "count", "members", "old"]) {
    const calls: string[] = [];
    const client = coverageAccess(async (url, init) => {
      const input = JSON.parse(String(init?.body));
      calls.push(String(url));
      if (url === "/api/coverage/scopes") {
        assert.deepEqual(input.batch, emptyBatch);
        assert.deepEqual(input.selection, a);
        if (mode === "old") return Response.json({}, { status: 400 });
        return Response.json({ id: scope, revision, watermark, scope: binding });
      }
      assert.deepEqual([input.id, input.revision, input.cells], [scope, revision, [a.id]]);
      const bound = mode === "digest" ? { ...binding, candidateIdentity: "c".repeat(64) }
        : mode === "count" ? { ...binding, candidateCount: 1 } : binding;
      const rows = { cells: [], members: [[a.id, []]], references: [[a.id, []]] };
      return Response.json({ ...rows, revision, watermark, scope: bound, pending: 0, ready: [a.id],
        ...(mode === "members" ? { cells: [[a.id, 1]], members: [[a.id, ["old"]]] } : {}),
        datasetDois: { ...rows, head: doiHead } });
    });
    const read = client.materials(coverageHead, filters, a, AbortSignal.timeout(1000), emptyBatch);
    if (mode === "old") {
      await assert.rejects(read, /兼容/);
      assert.deepEqual(calls, ["/api/coverage/scopes"]);
    } else {
      const result = await read;
      if (mode === "ok") {
        assert.deepEqual(result.products, []);
        assert.equal(result.references?.size, 0);
        assert.equal(result.dois?.size, 0);
      } else {
        assert.ok(result.productIssue);
        assert.equal(result.products, undefined);
      }
    }
  }
});
