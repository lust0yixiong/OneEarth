import assert from "node:assert/strict";
import test from "node:test";
import { latLngToCell } from "h3-js";
import type { AccessQuery, AccessSection } from "../domain/data-access";
import { defaultDiscoveryPartition, discoveryListSection, highlightQueryIntent, materialSearchQuery, type DiscoveryPartition } from "./discovery-query";
import { searchMaterialHighlight, searchMaterials, workbenchJson } from "./materials";
import { createSearchHighlight, searchVisibleHits, type HighlightScope } from "./search-highlight";

const filters = { need: -1, type: "", source: "", place: "", period: null, depth: null, maxDem: null };
const list = { revision: 3, rows: [], total: 1, page: 0, pages: 1, counts: { entities: 1, clues: 1, timely: 0 } };
const head = { generation: "fixture", revision: "current" };
const grid = { system: "h3" as const, key: "h2", n: 2 };
const cells = [latLngToCell(0, 0, 2)];
const signed = "a".repeat(64);
const selected = (section: AccessSection): DiscoveryPartition => ({ kind: "selected", section });

function scope(partition: DiscoveryPartition, source = "", options: Partial<AccessQuery> = {}): HighlightScope {
  const query = materialSearchQuery("字", discoveryListSection(partition), { ...filters, source }, 0);
  assert.ok(query);
  return { surface: "landing", partition, subject: "anonymous", workspace: "public", purpose: "public-map",
    catalogueRevision: list.revision, catalogueKey: "[[null,null],[null,null]]", coverageRevision: "c".repeat(64),
    head, grid, cells, query: { ...query, ...options } };
}

test("default display and explicit partition choose one post each without widening source, type or capability", async () => {
  const typedScope = { ...filters, type: "fixture-type" };
  const cases = [
    { target: scope(defaultDiscoveryPartition), listSection: "clues", mapSection: "clues", domain: "paper-haina" },
    { target: scope(selected("clues")), listSection: "clues", mapSection: "clues", domain: "section" },
    { target: scope(selected("entities")), listSection: "entities", mapSection: "entities", domain: "section" },
    { target: scope(defaultDiscoveryPartition, "haina"), listSection: "clues", mapSection: "entities", domain: "section" },
    { target: scope(defaultDiscoveryPartition, "paper"), listSection: "clues", mapSection: "clues", domain: "section" },
    { target: scope(defaultDiscoveryPartition, "", { type: typedScope.type, scope: typedScope }), listSection: "clues", mapSection: "clues", domain: "section" },
    { target: scope(defaultDiscoveryPartition, "", { capability: "map" }), listSection: "clues", mapSection: "clues", domain: "section" },
  ];
  for (const { target, listSection, mapSection, domain } of cases) {
    let requests = 0;
    const result = await searchVisibleHits(target, AbortSignal.timeout(1000), ticket => searchMaterialHighlight(ticket, async (path, init) => {
      requests++;
      assert.equal(path, "/api/data-access/search");
      assert.equal(init?.method, "POST");
      assert.equal(init?.mode, "same-origin");
      assert.equal(init?.referrerPolicy, "same-origin");
      assert.equal(init?.redirect, "error");
      const sent = JSON.parse(String(init?.body));
      assert.deepEqual(sent, { ...target.query, section: mapSection,
        highlight: { domain, grid, cells, head, coverageRevision: target.coverageRevision } });
      return Response.json({ ...list, highlight: { state: "ready", queryId: signed, head, grid, coverageRevision: target.coverageRevision, hits: [] } });
    }));
    assert.equal(requests, 1);
    assert.equal(target.query.section, listSection);
    assert.deepEqual(result, { state: "ready", hits: [] });
  }
});

test("conflicting filters and unsupported sections make no highlight request and still use the ordinary list", async () => {
  for (const target of [scope(selected("clues"), "haina"), scope(selected("entities"), "paper"),
    scope(selected("timely")), scope(defaultDiscoveryPartition, "other"),
    scope(defaultDiscoveryPartition, "", { scope: { ...filters, source: "paper" } })]) {
    assert.equal(highlightQueryIntent(target.query, target.partition), undefined);
    let calls = 0;
    assert.deepEqual(await searchVisibleHits(target, AbortSignal.timeout(1000), async () => {
      calls++;
      throw Error("Unexpected projection request");
    }), { state: "unknown" });
    assert.equal(calls, 0);
    const rows = await searchMaterials(target.query.query, target.query.section, { ...filters, source: target.query.source }, 0,
      AbortSignal.timeout(1000), async (path, init) => {
        assert.equal(path, "/api/data-access/search");
        assert.equal(init?.referrerPolicy, "same-origin");
        const sent = JSON.parse(String(init?.body));
        assert.equal(sent.section, target.query.section);
        assert.equal("highlight" in sent, false);
        return Response.json(list);
      });
    assert.equal(rows.total, 1);
  }
});

test("changing intent at the same list section cancels old replies and revoked tokens are never resent", () => {
  const home = scope(defaultDiscoveryPartition), explicit = scope(selected("clues"));
  const model = createSearchHighlight();
  const reply = { status: 200, catalogueRevision: list.revision, catalogueKey: home.catalogueKey,
    highlight: { state: "ready", queryId: signed, head, grid, coverageRevision: home.coverageRevision, hits: cells } };
  const first = model.begin(home);
  assert.ok(first);
  model.receive(first, home, reply);
  const page = { ...home, query: { ...home.query, page: 1, limit: 12 } };
  const late = model.begin(page);
  assert.equal(late?.request.queryId, signed);
  const changed = model.begin(explicit);
  assert.ok(late && changed);
  assert.equal(late.signal.aborted, true);
  assert.equal(changed.request.queryId, undefined);
  assert.equal(changed.request.domain, "section");
  model.receive(late, page, reply);
  assert.deepEqual(model.snapshot(), { state: "pending" });
  model.receive(changed, explicit, reply);
  const viewport = { ...explicit, cells: [latLngToCell(4, 4, 2)] };
  const moved = model.begin(viewport);
  assert.ok(moved);
  assert.equal(moved.request.queryId, signed);
  model.receive(moved, viewport, { status: 403 });
  assert.deepEqual(model.snapshot(), { state: "denied" });
  assert.equal(model.begin(viewport)?.request.queryId, undefined);
  assert.equal(model.begin(home)?.request.domain, "paper-haina");
});

test("catalogue retrieval retains the existing same-origin request policy", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async (path, init) => {
      calls++;
      assert.equal(path, "/api/paper-records?view=catalog");
      assert.equal(init?.method ?? "GET", "GET");
      assert.equal(init?.mode, "same-origin");
      assert.equal(init?.referrerPolicy, "same-origin");
      assert.equal(init?.redirect, "error");
      assert.equal(init?.cache, "no-store");
      return Response.json([]);
    };
    assert.deepEqual(await workbenchJson("/api/paper-records?view=catalog", AbortSignal.timeout(1000)), []);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});
