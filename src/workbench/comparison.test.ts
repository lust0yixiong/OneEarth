import test from "node:test";
import assert from "node:assert/strict";
import { cellAt, emptyFilters, gridSpec } from "../domain/grid-input";
import type { ComparisonView } from "../domain/research-object";
import { comparisonQuery, createComparisonAction, currentComparison, lookupComparisonList, requestComparison,
  type ComparisonEntry, type ComparisonOffer } from "./comparison";
import { materialSearchQuery } from "./discovery-query";

const filters = emptyFilters();
const head = { generation: "test-generation", revision: "test-paper" };
const coverageRevision = "c".repeat(64);
const revision = "a".repeat(64);
const relation = { relationId: "test-relation", relationVersion: "test-version", memberIds: ["member-a", "member-b"] as [string, string] };
const query = comparisonQuery("64e02cac-6d06-4921-b606-a7fe5fdf042c");
const offer: ComparisonOffer = { state: "ready", scopeId: "c026327b-94fd-4793-b809-066326c72bb4",
  version: revision, head, coverageRevision, expiresAt: "2099-01-01T00:00:00.000Z", relations: [relation] };
const entry: ComparisonEntry = { query, offer, relation, filters };
const assetId = "earthnano:" + "b".repeat(64);
const cell = cellAt([0, 0], gridSpec("h3", 2));
const scope = {
  state: "ready", scopeId: offer.scopeId, version: revision, head, coverageRevision, expiresAt: offer.expiresAt,
  mode: "entry", relationId: relation.relationId, relationVersion: relation.relationVersion,
  endpoints: [{ side: "A", memberId: "member-a", assetId, datasetId: "test-a", sourceRef: "source-a", version: assetId, cell },
    { side: "B", memberId: "member-b", assetId, datasetId: "test-b", sourceRef: "source-b", version: assetId, cell }],
  groups: [{ cell, members: ["member-a", "member-b"] }], actions: ["read", "expand"],
} satisfies Omit<ComparisonView, "receipt">;
const signal = () => AbortSignal.timeout(1000);

test("ordinary list survives independently when comparison is unavailable or malformed", async () => {
  const input = materialSearchQuery("a", "clues", filters, 0);
  assert.ok(input);
  for (const comparison of [{ state: "unavailable" }, { ...offer, internalProof: true }, offer]) {
    const actual = await lookupComparisonList(input, query, signal(), undefined, async (path, options) => {
      assert.equal(path, "/api/data-access/search");
      assert.equal(options?.method, "POST");
      assert.equal(options?.referrerPolicy, "same-origin");
      assert.equal(new Headers(options?.headers).get("X-OneEarth-Operation-Key") === query.key, true);
      const body = JSON.parse(String(options?.body));
      assert.deepEqual(body.comparison, { conversationId: query.conversationId });
      assert.equal("highlight" in body, false);
      return Response.json({ page: 0, pages: 1, total: 1, counts: { clues: 1, entities: 0, timely: 0 }, rows: [
        { key: "row", asset: { id: assetId, title: "fixture" }, ids: [], relatedIds: [] },
      ], comparison });
    });
    assert.equal(actual.rows.length, 1);
    assert.equal(actual.comparison?.state, comparison === offer ? "ready" : "unavailable");
  }
});

test("same-grid approved group preserves both endpoints and rejects wrong release", async () => {
  const action = createComparisonAction(entry, "open");
  assert.deepEqual(action.memberIds, relation.memberIds);
  const transport = (result: Omit<ComparisonView, "receipt">): typeof fetch => async (path, options) => {
    assert.equal(path === "/api/workspaces/" + query.conversationId + "/comparisons", true);
    assert.equal(new Headers(options?.headers).get("X-OneEarth-Operation-Key") === query.key, true);
    const body = JSON.parse(String(options?.body));
    assert.equal(body.actionId === action.actionId && body.scopeId === offer.scopeId && body.version === offer.version, true);
    assert.equal("expected" in body, false);
    return Response.json({ ...result, receipt: { actionId: action.actionId, revision: 1 } });
  };
  const checked = await requestComparison(entry, action, false, signal(), transport(scope));
  assert.equal(checked.state, "ready");
  if (checked.state !== "ready") throw Error("missing checked receipt");
  assert.deepEqual(checked.endpoints.map(endpoint => endpoint.side), ["A", "B"]);
  assert.equal(checked.groups.length, 1);
  assert.equal(currentComparison(checked, { revision: coverageRevision, current: true, doiHead: head, notice: "" }), true);
  assert.equal(currentComparison(checked, { revision: coverageRevision, current: true, doiHead: { ...head, generation: "new" }, notice: "" }), false);
  assert.equal((await requestComparison(entry, action, false, signal(), transport({ ...scope, head: { ...head, generation: "new" } }))).state, "conflict");
});

test("lost action receipt rereads original identity without repeating expand intent", async () => {
  const action = createComparisonAction(entry, "expand", { ...scope, receipt: { actionId: "fixture", revision: 1 } });
  const calls: string[] = [];
  const transport: typeof fetch = async (_path, options) => {
    const body = JSON.parse(String(options?.body));
    assert.equal(body.actionId === action.actionId && body.scopeId === action.scopeId && body.version === action.version, true);
    assert.equal(body.relationId === relation.relationId, true);
    assert.equal("cursor" in body || "memberIds" in body, false);
    calls.push(body.kind);
    if (body.kind === "expand") throw Error("simulated connection loss");
    return Response.json({ ...scope, mode: "expanded", actions: ["read", "return"], receipt: { actionId: action.actionId, revision: 2 } });
  };
  assert.equal((await requestComparison(entry, action, false, signal(), transport)).state, "unknown");
  assert.deepEqual(calls, ["expand"]);
  assert.equal((await requestComparison(entry, action, true, signal(), transport)).state, "ready");
  assert.deepEqual(calls, ["expand", "read"]);
});

test("conflict, expiry, denial and cancellation are independent of accepted data", async () => {
  const action = createComparisonAction(entry, "open");
  for (const [status, state] of [[400, "invalid"], [403, "denied"], [404, "missing"], [409, "conflict"], [410, "expired"]] as const) {
    assert.equal((await requestComparison(entry, action, false, signal(), async () => Response.json(null, { status }))).state, state);
  }
  const canceled = new AbortController();
  await assert.rejects(requestComparison(entry, action, false, canceled.signal, async () => {
    canceled.abort();
    return Response.json({ ...scope, receipt: { actionId: action.actionId, revision: 1 } });
  }), { name: "AbortError" });
});

test("relation and scope versions are independent across expand, return, cursor read and original action reread", async () => {
  const initial: ComparisonView = { ...scope, receipt: { actionId: "fixture", revision: 1 } };
  const expanded: ComparisonView = { ...initial, mode: "expanded", version: "e".repeat(64),
    actions: ["read", "return"], nextCursor: "next-pair" };
  const shifted: ComparisonView = { ...expanded, endpoints: [{ ...expanded.endpoints[0], memberId: "new-a" }, expanded.endpoints[1]],
    groups: [{ cell, members: ["new-a", "member-b"] }] };
  const transport = (view: ComparisonView, action: ReturnType<typeof createComparisonAction>, read = false): typeof fetch => async (_url, options) => {
    const body = JSON.parse(String(options?.body));
    assert.equal(body.actionId === action.actionId && body.version === action.version && body.scopeId === action.scopeId, true);
    assert.equal(body.kind, read ? "read" : action.kind);
    assert.equal(body.cursor, read ? undefined : action.cursor);
    assert.deepEqual(body.memberIds, read ? undefined : action.memberIds);
    assert.equal("cursor" in body && "memberIds" in body, false);
    return Response.json({ ...view, receipt: { actionId: action.actionId, revision: 2 } });
  };
  const actions = [
    [createComparisonAction(entry, "open"), initial],
    [createComparisonAction(entry, "expand", initial), expanded],
    [createComparisonAction(entry, "return", shifted, initial), initial],
    [createComparisonAction(entry, "read", expanded, initial, expanded.nextCursor), shifted],
    [createComparisonAction(entry, "read", shifted), shifted],
  ] as const;
  for (const [action, expected] of actions) {
    for (const read of [false, true]) {
      assert.equal((await requestComparison(entry, action, read, signal(), transport(expected, action, read))).state, "ready");
      const wrong = { ...expected, relationVersion: "unrelated-new-version" };
      assert.equal((await requestComparison(entry, action, read, signal(), transport(wrong, action, read))).state, "conflict");
    }
  }
  const returnAction = actions[2][0];
  const wrongReturn: ComparisonView = { ...shifted, mode: "entry", actions: ["read"], nextCursor: undefined };
  assert.equal((await requestComparison(entry, returnAction, true, signal(), transport(wrongReturn, returnAction, true))).state, "conflict");
  const cursorAction = actions[3][0];
  assert.equal((await requestComparison(entry, cursorAction, false, signal(), transport({ ...shifted, version: "f".repeat(64) }, cursorAction))).state, "conflict");
});


test("comparison receipt recovery, cursor read and explicit pair read use distinct wire fields", async () => {
  const initial: ComparisonView = { ...scope, receipt: { actionId: "fixture", revision: 1 }, nextCursor: "issued-cursor" };
  const open = createComparisonAction(entry, "open");
  const next = createComparisonAction(entry, "read", initial, initial, initial.nextCursor);
  const inspect = createComparisonAction(entry, "read", initial);
  const calls: unknown[] = [];
  const transport: typeof fetch = async (path, options) => {
    assert.equal(path === "/api/workspaces/" + query.conversationId + "/comparisons", true);
    assert.equal(new Headers(options?.headers).get("X-OneEarth-Operation-Key") === query.key, true);
    calls.push(JSON.parse(String(options?.body)));
    return Response.json(null, { status: 404 });
  };
  assert.equal(new Set([open.actionId, next.actionId, inspect.actionId]).size, 3);
  assert.throws(() => createComparisonAction(entry, "read", initial, initial, "not-issued"));
  assert.throws(() => createComparisonAction(entry, "read"));
  const originals = { scopeId: scope.scopeId, relationId: scope.relationId, version: scope.version };
  const lost: typeof fetch = async (path, options) => {
    await transport(path, options);
    throw Error("fixture response was lost");
  };
  assert.equal((await requestComparison(entry, open, false, signal(), lost)).state, "unknown");
  assert.equal((await requestComparison(entry, open, true, signal(), transport)).state, "missing");
  assert.deepEqual(calls, [
    { ...originals, actionId: open.actionId, kind: "open", memberIds: relation.memberIds },
    { ...originals, actionId: open.actionId, kind: "read" },
  ]);
  assert.equal((await requestComparison(entry, next, false, signal(), lost)).state, "unknown");
  assert.equal((await requestComparison(entry, next, true, signal(), transport)).state, "missing");
  assert.equal((await requestComparison(entry, inspect, false, signal(), transport)).state, "missing");
  assert.deepEqual(calls.slice(2), [
    { ...originals, actionId: next.actionId, kind: "read", cursor: initial.nextCursor },
    { ...originals, actionId: next.actionId, kind: "read" },
    { ...originals, actionId: inspect.actionId, kind: "read", memberIds: relation.memberIds },
  ]);
});

test("a read cannot restore its view after the source scope has expired", async t => {
  let now = Date.parse("2098-01-01T00:00:00Z");
  t.mock.method(Date, "now", () => now);
  const expiresAt = new Date(now + 1000).toISOString();
  const initial: ComparisonView = { ...scope, expiresAt, receipt: { actionId: "fixture", revision: 1 } };
  const inspect = createComparisonAction(entry, "read", initial);
  let calls = 0;
  const transport: typeof fetch = async () => {
    calls++;
    now += 1000;
    return Response.json({ ...scope, receipt: { actionId: inspect.actionId, revision: 2 } });
  };
  assert.equal((await requestComparison(entry, inspect, false, signal(), transport)).state, "expired");
  assert.equal((await requestComparison(entry, inspect, true, signal(), transport)).state, "expired");
  assert.equal(calls, 1);
});
