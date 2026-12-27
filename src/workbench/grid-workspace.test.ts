import assert from "node:assert/strict";
import test from "node:test";
import { cellAt, emptyFilters, gridSpec } from "../domain/grid-input";
import type { Coordinate } from "../domain/types";
import { CoverageChanged, coverageAccess, type CellMaterials, type CoverageHead } from "./coverage";
import { emptyGridWorkspace, gridFailure, gridRead, gridSourceAllowed, gridWorkspace,
  restoreGridLocation, storeGridLocation, type GridRequest, type GridSide } from "./grid-workspace";

const grid = gridSpec("h3", 3);
const head: CoverageHead = { revision: "r1", doiHead: { generation: "g1", revision: "p1" }, current: true, notice: "" };
const pick = (sequence: number, point: Coordinate = [0, 0]): GridRequest => ({
  sequence, head, selection: { id: cellAt(point, grid), grid, point }, filters: emptyFilters(), camera: { center: point, zoom: 2.6 },
});
const data = (id: string, entry: GridRequest): CellMaterials => ({
  coverage: { id, revision: head.revision, summary: { selection: entry.selection, filters: entry.filters,
    caseId: null, layer: "all", metric: "products", candidateCount: null, candidateIdentity: null } },
  products: [], references: new Map(), requestIds: {},
});

test("same cell preserves both endpoint identities and switches focus without sharing a receipt", () => {
  const A = pick(1), B = pick(2);
  const a = data("scope-A", A), b = data("scope-B", B);
  let state = gridWorkspace(emptyGridWorkspace, { type: "open", A, B });
  for (const [side, request, material] of [["A", A, a], ["B", B, b]] as const)
    state = gridWorkspace(state, { type: "receipt", side, receipt: { sequence: request.sequence, head, data: material } });
  state = gridWorkspace(state, { type: "focus", side: "B" });
  assert.equal(state.focus, "B");
  assert.deepEqual(gridRead(state.slots.B, head), { state: "ready", data: b });
  assert.deepEqual(gridRead(state.slots.A, head), { state: "ready", data: a });
  assert.equal(state.slots.A?.request.selection.id, state.slots.B?.request.selection.id);
  assert.notEqual(a.coverage.id, b.coverage.id);
});

test("switching, retry and clear refuse old or wrong-side receipts", () => {
  const A = pick(1), B = pick(2, [10, 10]);
  let state = gridWorkspace(emptyGridWorkspace, { type: "open", A, B });
  state = gridWorkspace(state, { type: "replace", side: "A", request: pick(3, [20, 20]) });
  for (const side of ["A", "B"] satisfies GridSide[]) {
    assert.equal(gridWorkspace(state, { type: "receipt", side, receipt: { sequence: 1, head, data: data("old", A) } }), state);
  }
  state = gridWorkspace(state, { type: "clear" });
  assert.equal(gridWorkspace(state, { type: "receipt", side: "B", receipt: { sequence: 2, head, data: data("old", B) } }), state);
  assert.equal(gridRead(state.slots.B, head).state, "empty");
});

test("one side can be denied while the other has verified empty data, and new heads hide previous data", async () => {
  const A = pick(1), B = pick(2, [10, 10]);
  let state = gridWorkspace(emptyGridWorkspace, { type: "open", A, B });
  const a = data("scope-A", A);
  state = gridWorkspace(state, { type: "receipt", side: "A", receipt: { sequence: A.sequence, head, data: a } });
  for (const [status, expected] of [[403, "denied"], [409, "conflict"], [410, "expired"], [503, "unavailable"]] as const) {
    const access = coverageAccess(async () => Response.json({}, { status }));
    await assert.rejects(access.head(AbortSignal.timeout(1000)), error => {
      const failure = gridFailure(error);
      state = gridWorkspace(state, { type: "receipt", side: "B", receipt: { sequence: B.sequence, failure } });
      assert.deepEqual(gridRead(state.slots.B, head), { state: "failure", failure });
      return failure.kind === expected;
    });
    assert.deepEqual(gridRead(state.slots.A, head), { state: "ready", data: a });
  }
  assert.equal(gridRead(state.slots.A, undefined).state, "unknown");
  assert.equal(gridRead(state.slots.A, { ...head, doiHead: { generation: "g2", revision: "p2" } }).state, "changed");
  assert.equal(gridFailure(new CoverageChanged("expired")).kind, "expired");
});

test("refresh retains only selection navigation, and source purposes do not cross", () => {
  const A = pick(1);
  const saved = storeGridLocation(A);
  assert.deepEqual(Object.keys(saved).sort(), ["camera", "filters", "id", "point"]);
  assert.deepEqual(restoreGridLocation(saved), { selection: A.selection, filters: A.filters, camera: A.camera });
  assert.equal(restoreGridLocation({ ...saved, point: [90, 45] }), undefined);
  const material = { ...data("scope-A", A), references: new Map([["product", ["catalogue-source"]]]),
    dois: new Map([["doi", ["map-source"]]]) };
  assert.equal(gridSourceAllowed(material, "map-source", true), true);
  assert.equal(gridSourceAllowed(material, "map-source", false), false);
  assert.equal(gridSourceAllowed(material, "catalogue-source", true), false);
});

test("11 refresh restores the empty constraint without restoring a receipt or old highlights", () => {
  const batch = { ids: [], caseId: null, layer: "all" as const, selection: null };
  const A = { ...pick(1), batch };
  const saved = JSON.parse(JSON.stringify(storeGridLocation(A)));
  assert.deepEqual(restoreGridLocation(saved)?.batch, batch);
  for (const ids of [null, undefined, "all", Array(10001).fill("a")])
    assert.equal(restoreGridLocation({ ...saved, batch: { ...batch, ids } }), undefined);
  assert.equal(restoreGridLocation({ ...saved, batch: { ...batch, ids: Array(10000).fill("a") } })?.batch?.ids.length, 10000);
  const previous = gridWorkspace(emptyGridWorkspace, { type: "open", A: pick(2) });
  const next = gridWorkspace(previous, { type: "open", A });
  const stale = gridWorkspace(next, { type: "receipt", side: "A", receipt: { sequence: 2, head, data: data("old", pick(2)) } });
  assert.equal(gridRead(stale.slots.A, head).state, "loading");
  assert.deepEqual(gridWorkspace(stale, { type: "clear" }), emptyGridWorkspace);
});
