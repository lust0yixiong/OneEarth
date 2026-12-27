import assert from "node:assert/strict";
import test from "node:test";
import { latLngToCell } from "h3-js";
import { defaultDiscoveryPartition, discoveryText, materialSearchQuery } from "./discovery-query";
import { searchMaterialHighlight, searchMaterials } from "./materials";
import { createSearchHighlight, type HighlightScope } from "./search-highlight";
import { suggestionIndex, suggestionKeyAction } from "./suggestion-keys";
import { selectedCoverageState } from "./coverage";

const filters = { need: 0, type: "", source: "", place: "", period: null, depth: null, maxDem: null };
const reply = { revision: 1, rows: [], total: 0, page: 0, pages: 1, counts: { entities: 0, clues: 0, timely: 0 } };
const cell = latLngToCell(0, 0, 2);
const scoped = (query: NonNullable<ReturnType<typeof materialSearchQuery>>): HighlightScope => ({
  query, surface: "landing", partition: defaultDiscoveryPartition, subject: "public", workspace: "public", purpose: "public-map", catalogueRevision: 1,
  catalogueKey: "[[null,null],[null,null]]", head: { generation: "fixture", revision: "catalogue" },
  coverageRevision: "coverage", grid: { system: "h3", key: "h2", n: 2 }, cells: [cell],
});

test("suggestions, map request and formal search send the same full normalized query and exact length", async () => {
  const wire: Array<{ query: string; highlight?: unknown }> = [];
  const transport: typeof fetch = async (url, init) => {
    assert.equal(url, "/api/data-access/search");
    assert.equal(init?.method, "POST");
    wire.push(JSON.parse(String(init?.body)));
    return Response.json(reply);
  };
  const prefix = "甲".repeat(180);
  const accepted = ["水", prefix + "乙", prefix + "丙", "😀".repeat(500)];
  const model = createSearchHighlight();
  for (const text of accepted) {
    const raw = ` ${text}\n`;
    const list = await searchMaterials(raw, "clues", filters, 0, AbortSignal.timeout(1000), transport);
    const query = materialSearchQuery(raw, "clues", filters, 0);
    assert.ok(query);
    const scope = scoped(query);
    const ticket = model.begin(scope);
    assert.ok(ticket);
    const projection = await searchMaterialHighlight(ticket, transport);
    model.receive(ticket, scope, projection);
    assert.deepEqual(model.snapshot(), { state: "unsupported" });
    assert.equal(list.total, 0);
    await searchMaterials(raw, "clues", filters, 0, AbortSignal.timeout(1000), transport);
  }
  assert.equal(wire.length, 12);
  for (let index = 0; index < accepted.length; index++) {
    const group = wire.slice(index * 3, index * 3 + 3);
    assert.deepEqual(group.map(value => value.query.length), group.map(() => accepted[index].length));
    assert.ok(group.every(value => value.query === accepted[index]));
    assert.deepEqual(group.map(value => value.highlight !== undefined), [false, true, false]);
  }
  assert.equal(wire[3].query === wire[6].query, false);
  for (const raw of [" \n ", "😀".repeat(500) + "字"]) {
    assert.equal(materialSearchQuery(raw, "clues", filters, 0), undefined);
    await assert.rejects(searchMaterials(raw, "clues", filters, 0, AbortSignal.timeout(1000), transport));
  }
  assert.equal(wire.length, 12);
  assert.equal(discoveryText("😀".repeat(500)).state, "ready");
  assert.equal(discoveryText("😀".repeat(500) + "字").state, "too-long");
});

test("an edit beyond character 180 creates a new request and rejects the old same-prefix reply", () => {
  const prefix = "甲".repeat(180);
  const first = materialSearchQuery(prefix + "乙", "clues", filters, 0);
  const next = materialSearchQuery(prefix + "丙", "clues", filters, 0);
  assert.ok(first && next);
  const previous = scoped(first), current = scoped(next);
  const model = createSearchHighlight();
  const confirmed = model.begin(previous);
  assert.ok(confirmed);
  const highlight = { state: "ready", hits: [cell], queryId: "a".repeat(64), head: previous.head, grid: previous.grid, coverageRevision: previous.coverageRevision };
  const result = { status: 200, catalogueKey: previous.catalogueKey, catalogueRevision: 1, highlight };
  model.receive(confirmed, previous, result);
  const late = model.begin(previous);
  const newer = model.begin(current);
  assert.ok(late && newer);
  assert.ok(late.request.queryId);
  assert.equal(newer.request.queryId, undefined);
  assert.ok(late.signal.aborted);
  model.receive(late, previous, result);
  assert.deepEqual(model.snapshot(), { state: "pending" });
  assert.equal(discoveryText(" \t ").state, "empty");
  model.invalidate();
  model.receive(newer, current, result);
  assert.deepEqual(model.snapshot(), { state: "unknown" });
});

test("suggestion selection wraps, Escape dismisses, and IME or Shift-Enter retains normal editing", () => {
  assert.equal(suggestionIndex({ key: "old", index: 0 }, "new", 3), -1);
  assert.deepEqual(suggestionKeyAction("ArrowDown", 3, 2, false, false), { kind: "move", index: 0 });
  assert.deepEqual(suggestionKeyAction("ArrowUp", 3, -1, false, false), { kind: "move", index: 2 });
  assert.deepEqual(suggestionKeyAction("Enter", 3, 1, false, false), { kind: "choose", index: 1 });
  assert.deepEqual(suggestionKeyAction("Escape", 3, 1, false, false), { kind: "close" });
  assert.equal(suggestionKeyAction("Enter", 3, 1, true, false), undefined);
  assert.equal(suggestionKeyAction("Enter", 3, 1, false, true), undefined);
  assert.equal(suggestionKeyAction("Enter", 3, -1, false, false), undefined);
});

test("map-bound materials expire on release drift even if the coverage revision is unchanged", () => {
  const initial = { revision: "coverage", current: true, notice: "", doiHead: { generation: "old", revision: "catalogue" } };
  assert.equal(selectedCoverageState(initial, { ...initial }), "current");
  assert.equal(selectedCoverageState(initial, { ...initial, doiHead: { ...initial.doiHead, generation: "new" } }), "changed");
  assert.equal(selectedCoverageState(initial, { ...initial, doiHead: { ...initial.doiHead, revision: "other" } }), "changed");
  assert.equal(selectedCoverageState(initial, { ...initial, doiHead: undefined }), "unknown");
  assert.equal(selectedCoverageState(initial, undefined), "unknown");
});
