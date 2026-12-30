import assert from "node:assert/strict";
import test from "node:test";
import { cellToChildren, getRes0Cells, latLngToCell } from "h3-js";
import { createSearchHighlight, searchVisibleHits, type HighlightScope } from "./search-highlight";
import { searchMaterialHighlight } from "./materials";
import { defaultDiscoveryPartition } from "./discovery-query";

const cells = [latLngToCell(0, 0, 2), latLngToCell(4, 4, 2)];
const catalogueKey = "[[null,null],[null,null]]";
const input: HighlightScope = {
  surface: "discovery-search", partition: defaultDiscoveryPartition, subject: "subject-a", workspace: "workspace-a", purpose: "public-map",
  catalogueRevision: 9, catalogueKey, head: { generation: "release-a", revision: "paper-a" }, coverageRevision: "coverage-a",
  grid: { system: "h3", key: "h2", n: 2 }, cells,
  query: { section: "clues", query: "test", type: "", source: "", page: 0, limit: 24 },
};
const ready = { state: "ready", queryId: "a".repeat(64), head: input.head, coverageRevision: input.coverageRevision, grid: input.grid, hits: [cells[0]] };
const reply = (highlight: unknown = ready, catalogueRevision = 9) => ({ status: 200, catalogueRevision, catalogueKey, highlight });

test("whole-query identity survives page, limit and viewport changes but the request does not", () => {
  const model = createSearchHighlight();
  const ticket = model.begin(input);
  assert.ok(ticket);
  assert.deepEqual(Object.keys(ticket.request).sort(), ["cells", "coverageRevision", "domain", "grid", "head"]);
  model.receive(ticket, input, reply());
  assert.deepEqual(model.snapshot(), { state: "ready", queryId: ready.queryId, hits: [cells[0]] });
  const next = { ...input, query: { ...input.query, page: 1, limit: 12 } };
  const page = model.begin(next);
  assert.ok(page && page.sequence > ticket.sequence);
  assert.equal(ticket.signal.aborted, true);
  assert.deepEqual(page.request, { ...ticket.request, queryId: ready.queryId });
  model.receive(ticket, input, reply({ ...ready, hits: [] }));
  assert.deepEqual(model.snapshot(), { state: "pending" });
  model.receive(page, next, reply());
  const moved = { ...next, cells: [cells[1]] };
  const viewport = model.begin(moved);
  assert.ok(viewport && viewport.sequence > page.sequence);
  assert.equal(page.signal.aborted, true);
  assert.deepEqual(viewport.request, { ...ticket.request, cells: [cells[1]], queryId: ready.queryId });
  model.receive(viewport, moved, reply());
  assert.deepEqual(model.snapshot(), { state: "unknown" });
  assert.equal(model.begin(moved)?.request.queryId, undefined);
});

test("a valid explicit empty projection represents zero, absent or untrusted fields never do", () => {
  const empty = createSearchHighlight();
  const ticket = empty.begin(input);
  assert.ok(ticket);
  empty.receive(ticket, input, reply({ ...ready, hits: [] }));
  assert.deepEqual(empty.snapshot(), { state: "ready", queryId: ready.queryId, hits: [] });

  const cases = [
    [{ status: 200, catalogueRevision: 9 }, "unsupported"],
    [reply(null), "unknown"],
    [reply({ ...ready, hits: undefined }), "unknown"],
    [reply({ ...ready, hits: [latLngToCell(20, 20, 2)] }), "unknown"],
    [reply({ ...ready, hits: [cells[0], cells[0]] }), "unknown"],
    [reply({ ...ready, hits: [42] }), "unknown"],
    [reply({ ...ready, queryId: "" }), "unknown"],
    [reply({ ...ready, queryId: "A".repeat(64) }), "unknown"],
    [reply({ ...ready, queryId: "a".repeat(63) }), "unknown"],
    [reply({ ...ready, matched: true }), "unknown"],
    [reply({ ...ready, records: [], count: 0 }), "unknown"],
    [reply({ ...ready, grid: { ...ready.grid, coordinates: [] } }), "unknown"],
    [reply({ ...ready, head: { ...ready.head, weight: 1 } }), "unknown"],
    [reply({ state: "unavailable", hits: [] }), "unknown"],
    [{ status: 503 }, "unavailable"],
    [{ status: 401, highlight: ready }, "denied"],
    [{ status: 403, highlight: ready }, "denied"],
  ] as const;
  for (const [response, state] of cases) {
    const model = createSearchHighlight();
    const pending = model.begin(input);
    assert.ok(pending);
    model.receive(pending, input, response);
    assert.deepEqual(model.snapshot(), { state });
    assert.equal(model.begin(input)?.request.queryId, undefined);
  }
});

test("explicit expiry and version drift cannot reuse an old token or start before reading heads again", () => {
  const cases = [
    { status: 409 }, { status: 410 }, reply({ state: "expired" }),
    reply(ready, 8), reply({ ...ready, coverageRevision: "coverage-b" }),
    reply({ ...ready, head: { ...input.head, generation: "release-b" } }),
    reply({ ...ready, head: { ...input.head, revision: "paper-b" } }),
    reply({ ...ready, grid: { system: "h3", key: "h5", n: 5 } }),
  ];
  for (const response of cases) {
    const model = createSearchHighlight();
    const pending = model.begin(input);
    assert.ok(pending);
    model.receive(pending, input, response);
    assert.deepEqual(model.snapshot(), { state: "expired" });
    assert.equal(model.begin(input), undefined);
    const next = model.begin({ ...input, coverageRevision: "coverage-b" }, true);
    assert.ok(next);
    assert.equal(pending.signal.aborted, true);
    assert.equal(next.request.queryId, undefined);
  }
  const other = createSearchHighlight();
  const stale = other.begin(input);
  assert.ok(stale);
  other.receive(stale, input, { status: 410 });
  other.invalidate();
  const freshQuery = other.begin({ ...input, query: { ...input.query, query: "a new search" } });
  assert.ok(freshQuery);
  assert.equal(freshQuery.request.queryId, undefined);
});

test("changes to any query or authorization binding clear ready state, token and pending work", () => {
  const changes: HighlightScope[] = [
    { ...input, surface: "other" }, { ...input, subject: "other" }, { ...input, workspace: "other" }, { ...input, purpose: "other" },
    { ...input, catalogueRevision: 10 }, { ...input, catalogueKey: "revised-source" }, { ...input, head: { ...input.head, generation: "release-b" } },
    { ...input, head: { ...input.head, revision: "paper-b" } }, { ...input, coverageRevision: "coverage-b" },
    { ...input, query: { ...input.query, query: "changed" } },
    { ...input, partition: { kind: "selected", section: "entities" }, query: { ...input.query, section: "entities" } },
    { ...input, query: { ...input.query, capability: "map" } }, { ...input, query: { ...input.query, ids: ["explicit-id"] } },
    { ...input, query: { ...input.query, source: "paper" } }, { ...input, query: { ...input.query, type: "other" } },
    { ...input, query: { ...input.query, scope: { need: 0, type: "", source: "", place: "", period: null, depth: null, maxDem: null } } },
  ];
  for (const change of changes) {
    const model = createSearchHighlight();
    const old = model.begin(input);
    assert.ok(old);
    model.receive(old, input, reply());
    const current = model.begin(change);
    assert.ok(current && current.sequence > old.sequence);
    assert.equal(old.signal.aborted, true);
    assert.equal(current.request.queryId, undefined);
    model.receive(old, input, reply());
    assert.deepEqual(model.snapshot(), { state: "pending" });
  }
});

test("same-view replacement rejects an older response, including a late expiry", () => {
  const model = createSearchHighlight();
  const old = model.begin(input);
  const current = model.begin(input);
  assert.ok(old && current);
  model.receive(old, input, { status: 410 });
  model.receive(current, input, reply());
  model.receive(current, input, { status: 403 });
  assert.equal(model.snapshot().state, "ready");
  assert.ok(model.begin(input));
});

test("only 1–512 distinct H3 R2 cells enter a ticket and a layer change removes stale R2 hits", () => {
  const area = getRes0Cells().flatMap(cell => cellToChildren(cell, 2)).slice(0, 513);
  const model = createSearchHighlight();
  assert.ok(model.begin({ ...input, cells: area.slice(0, 512) }));
  assert.ok(model.begin({ ...input, cells: [cells[0]] }));
  for (const invalid of [[], area, [cells[0], cells[0]], ["x"], [latLngToCell(0, 0, 3)]]) {
    assert.equal(model.begin({ ...input, cells: invalid }), undefined);
    assert.deepEqual(model.snapshot(), { state: "unknown" });
  }
  const current = model.begin(input);
  assert.ok(current);
  const deeper = { ...input, grid: { system: "h3" as const, key: "h3", n: 3 }, cells: [latLngToCell(0, 0, 3)] };
  assert.equal(model.begin(deeper), undefined);
  assert.equal(current.signal.aborted, true);
  model.receive(current, deeper, reply());
  assert.deepEqual(model.snapshot(), { state: "unknown" });
});

test("viewport batches are atomic, use the complete query and never supply a guessed token", async () => {
  const area = getRes0Cells().flatMap(cell => cellToChildren(cell, 2)).slice(0, 513);
  for (const complete of [true, false]) {
    const sizes: number[] = [];
    const result = await searchVisibleHits({ ...input, cells: area }, AbortSignal.timeout(1000), async ticket => {
      const posted = ticket.request;
      sizes.push(posted.cells.length);
      assert.equal(posted.queryId, sizes.length === 1 ? undefined : ready.queryId);
      assert.equal(posted.grid.n, 2);
      return sizes.length === 2 && !complete ? reply({ state: "unavailable" }) : reply({ ...ready, hits: [posted.cells[0]] });
    });
    assert.deepEqual(sizes, [512, 1]);
    assert.deepEqual(result, complete ? { state: "ready", hits: [area[0], area[512]] } : { state: "unavailable" });
  }
});

test("visible zero is not whole-query zero and missing or denied projection does not mutate the valid list", async () => {
  const list = {
    revision: 9, rows: [], total: 72, page: 1, pages: 3, limit: 24, counts: { entities: 0, clues: 72, timely: 0 },
  };
  const query = { ...input.query, page: list.page };
  const scope = { ...input, query };
  for (const state of ["ready", "unsupported", "unavailable", "denied"]) {
    let calls = 0;
    const output = await searchVisibleHits(scope, AbortSignal.timeout(1000), ticket => searchMaterialHighlight(ticket, async (path, init) => {
      calls++;
      assert.equal(path, "/api/data-access/search");
      assert.equal(init?.method, "POST");
      const posted = JSON.parse(String(init?.body));
      assert.equal(posted.page, 1);
      assert.deepEqual(posted.highlight.cells, cells);
      assert.equal(posted.highlight.queryId, undefined);
      assert.deepEqual(Object.keys(posted.highlight).sort(), ["cells", "coverageRevision", "domain", "grid", "head"]);
      if (state === "denied") return Response.json({}, { status: 403 });
      return Response.json({ ...list, ...(state === "unsupported" ? {} : { highlight: state === "ready" ? { ...ready, hits: [] } : { state } }) });
    }));
    assert.equal(calls, 1);
    assert.deepEqual(output, state === "ready" ? { state, hits: [] } : { state });
    assert.equal(list.total, 72);
    assert.equal(list.page, 1);
  }
});

test("cancellation before a late batch prevents publishing any response or launching the rest", async () => {
  const area = getRes0Cells().flatMap(cell => cellToChildren(cell, 2)).slice(0, 513);
  const abort = new AbortController();
  let calls = 0;
  await assert.rejects(searchVisibleHits({ ...input, cells: area }, abort.signal, async ticket => {
    calls++;
    abort.abort();
    assert.equal(ticket.signal.aborted, true);
    return reply();
  }), { name: "AbortError" });
  assert.equal(calls, 1);
});

test("partial mode is explicit, query-bound and rejected on unsuspecting or malformed responses", () => {
  const model = createSearchHighlight();
  const optIn = { ...input, allowPartial: true as const };
  const enabled = model.begin(optIn);
  assert.ok(enabled);
  assert.equal(enabled.request.allowPartial, true);
  model.receive(enabled, optIn, reply({ ...ready, partial: true }));
  assert.deepEqual(model.snapshot(), { state: "ready", queryId: ready.queryId, hits: ready.hits, partial: true });
  const strict = model.begin(input);
  assert.ok(strict);
  assert.equal(strict.request.queryId, undefined);
  assert.equal("allowPartial" in strict.request, false);
  model.receive(strict, input, reply({ ...ready, partial: true }));
  assert.deepEqual(model.snapshot(), { state: "unknown" });
  for (const partial of [false, 1, "true", null]) {
    const current = model.begin(optIn);
    assert.ok(current);
    model.receive(current, optIn, reply({ ...ready, partial }));
    assert.deepEqual(model.snapshot(), { state: "unknown" });
  }
});

test("a signed partial remains partial across viewport batches, even when known matches are outside the viewport", async () => {
  const area = getRes0Cells().flatMap(cell => cellToChildren(cell, 2)).slice(0, 513);
  const scope = { ...input, allowPartial: true as const, cells: area };
  const list = { revision: 9, page: 0, pages: 3, total: 72, rows: [], counts: { entities: 0, clues: 72, timely: 0 } };
  for (const partialBatch of [0, 1]) {
    for (const visible of [true, false]) {
      let index = 0;
      const output = await searchVisibleHits(scope, AbortSignal.timeout(1500), ticket => searchMaterialHighlight(ticket, async (_path, init) => {
        const sent = JSON.parse(String(init?.body)).highlight;
        const batch = index++;
        assert.equal(sent.allowPartial, true);
        assert.equal(sent.queryId, batch ? ready.queryId : undefined);
        const hits = visible ? [sent.cells[0]] : [];
        return Response.json({ ...list, highlight: { ...ready, hits, ...(batch === partialBatch && { partial: true }) } });
      }));
      assert.equal(index, 2);
      assert.deepEqual(output, { state: "ready", hits: visible ? [area[0], area[512]] : [], partial: true });
    }
  }
});

test("a verified subset must never survive a failed, denied, stale or unrelated second batch", async () => {
  const area = getRes0Cells().flatMap(cell => cellToChildren(cell, 2)).slice(0, 513);
  const scope = { ...input, allowPartial: true as const, cells: area };
  const failures = [
    { status: 503 }, { status: 403 }, { status: 409 }, { status: 206 },
    reply({ ...ready, partial: true, hits: [area[0]] }),
    reply({ ...ready, partial: true, hits: [], queryId: "b".repeat(64) }),
    reply({ ...ready, partial: true, hits: [], coverageRevision: "stale" }),
    reply({ ...ready, partial: true, hits: [] }, 8),
  ];
  for (const failure of failures) {
    const output = await searchVisibleHits(scope, AbortSignal.timeout(1500), async ticket =>
      ticket.request.queryId ? failure : reply({ ...ready, partial: true, hits: [area[0]] }));
    assert.ok(output.state !== "ready");
    assert.ok(!("hits" in output) && !("partial" in output));
  }
});
