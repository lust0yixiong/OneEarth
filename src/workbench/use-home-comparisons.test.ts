import assert from "node:assert/strict";
import test from "node:test";
import { cellAt, emptyFilters, gridSpec } from "../domain/grid-input";
import { workspaceDiscoveryAccessHeader } from "../domain/workspace-discovery";
import { createComparisonAction, requestComparison } from "./comparison";
import { readHomeComparisons } from "./use-home-comparisons";

const conversation = "671eb8c8-dc7a-462e-b79b-37d44b68c081";
const filters = emptyFilters();
const head = { revision: "a".repeat(64), current: true, notice: "", doiHead: { generation: "generation", revision: "revision" } };
const relation = { relationId: "entry", relationVersion: "version", memberIds: ["one", "two"] };
const cells = [cellAt([108, 43], gridSpec("h3", 2)), cellAt([16, 30], gridSpec("h3", 2))];
const arc = { relationId: relation.relationId, cells };
const offer = {
  state: "ready", scopeId: "d52a8e10-08c6-4f2e-9663-17e592e389ad", version: "b".repeat(64), head: head.doiHead,
  coverageRevision: head.revision, expiresAt: "2099-01-01T00:00:00.000Z", relations: [relation], arcs: [arc],
};
const read = (fetcher: typeof fetch) => readHomeComparisons(conversation, head, filters, AbortSignal.timeout(2000), fetcher);

test("a public home offer opens through the existing operation, using the same owner and ordered members", async () => {
  let operationKey: string | null = null;
  const rows = await read(async (path, options) => {
    assert.equal(path, "/api/workspaces/" + conversation + "/comparisons/home");
    assert.equal(options?.mode, "same-origin");
    assert.equal(options?.redirect, "error");
    assert.equal(options?.cache, "no-store");
    assert.equal(options?.method, "POST");
    assert.equal(options?.body, "{}");
    const headers = new Headers(options?.headers);
    assert.equal(headers.get("Content-Type"), "application/json");
    operationKey = headers.get(workspaceDiscoveryAccessHeader);
    assert.match(operationKey ?? "", /^[a-f0-9]{64}$/);
    return Response.json(offer);
  });
  assert.equal(rows.length, 1);
  const { entry } = rows[0];
  assert.deepEqual(rows[0].cells, cells);
  assert.ok(!("arcs" in entry.offer));
  assert.equal(entry.query.key, operationKey);
  assert.equal(entry.query.conversationId, conversation);
  assert.equal(entry.relation, entry.offer.relations[0]);
  const action = createComparisonAction(entry, "open");
  const view = await requestComparison(entry, action, false, AbortSignal.timeout(2000), async (path, options) => {
    assert.equal(path, "/api/workspaces/" + conversation + "/comparisons");
    assert.equal(new Headers(options?.headers).get(workspaceDiscoveryAccessHeader), operationKey);
    const body = JSON.parse(String(options?.body));
    assert.deepEqual(body.memberIds, relation.memberIds);
    assert.equal(body.scopeId, offer.scopeId);
    assert.equal(body.version, offer.version);
    const { relations: _, arcs: __, ...scope } = offer;
    const assetId = "earthnano:" + "c".repeat(64);
    return Response.json({
      ...scope, mode: "entry", relationId: relation.relationId, relationVersion: relation.relationVersion,
      actions: ["read"], receipt: { actionId: body.actionId, revision: 1 },
      endpoints: cells.map((cell, i) => ({ cell, side: i ? "B" : "A", memberId: relation.memberIds[i],
        sourceRef: "source-" + i, datasetId: "dataset-" + i, assetId, version: assetId })),
      groups: cells.map((cell, i) => ({ cell, members: [relation.memberIds[i]] })),
    });
  });
  assert.equal(view.state, "ready");
});

test("an invalid cell, relation, order, extra wire field or stale publication withdraws the entire page", async () => {
  const other = { ...relation, relationId: "other" };
  const otherArc = { ...arc, relationId: "other" };
  const relations = Array.from({ length: 51 }, (_, i) => ({ ...relation, relationId: "item-" + i }));
  const arcs = relations.map(r => ({ ...arc, relationId: r.relationId }));
  const invalid: unknown[] = [
    null, { state: "unsupported" }, { ...offer, nextCursor: "next" }, { ...offer, extra: true },
    { ...offer, expiresAt: "2020-01-01T00:00:00Z" }, { ...offer, coverageRevision: "c".repeat(64) },
    { ...offer, head: { ...offer.head, revision: "different" } }, { ...offer, head: { ...offer.head, generation: "other" } },
    { ...offer, arcs: [] }, { ...offer, arcs: [otherArc] }, { ...offer, arcs: [{ ...arc, proof: "internal" }] },
    { ...offer, relations: [relation, other], arcs: [otherArc, arc] },
    { ...offer, relations: [relation, relation], arcs: [arc, arc] },
    { ...offer, relations, arcs },
    ...[[cells[0]], [cells[0], cells[0]], [cells[0], "fffffffffffffff"], [cells[0], cells[1].toUpperCase()],
      [cells[0], cellAt([4, 7], gridSpec("h3", 3))]].map(pair => ({
        ...offer, relations: [relation, other], arcs: [arc, { ...otherArc, cells: pair }],
      })),
  ];
  for (const value of invalid) assert.deepEqual(await read(async () => Response.json(value)), []);
  assert.equal((await read(async () => Response.json({ ...offer, relations: relations.slice(1), arcs: arcs.slice(1) }))).length, 50);
});

test("non-default conditions, missing release and invalid conversation issue no comparison request", async () => {
  let calls = 0;
  const fetcher = async () => { calls++; return Response.json(offer); };
  const signal = AbortSignal.timeout(2000);
  for (const changed of [{ need: 0 }, { place: "上海" }, { source: "paper" }, { type: "raster" }, { maxDem: 0 },
    { period: [2000, 2005] as [number, number] }, { depth: [0, 2] as [number, number] }, { utcWindow: [1, 2] as [number, number] }]) {
    assert.deepEqual(await readHomeComparisons(conversation, head, { ...filters, ...changed }, signal, fetcher), []);
  }
  for (const denied of [undefined, { ...head, current: false }, { ...head, doiHead: undefined }]) {
    assert.deepEqual(await readHomeComparisons(conversation, denied, filters, signal, fetcher), []);
  }
  assert.deepEqual(await readHomeComparisons("../wrong", head, filters, signal, fetcher), []);
  assert.equal(calls, 0);
});

test("denial, conflicts, cancellation, malformed responses and network failures have no fallback", async () => {
  for (const status of [201, 400, 401, 403, 404, 409, 410, 503])
    assert.deepEqual(await read(async () => Response.json(offer, { status })), []);
  assert.deepEqual(await read(async () => new Response("bad")), []);
  assert.deepEqual(await read(async () => { throw Error("offline"); }), []);
  const controller = new AbortController();
  assert.deepEqual(await readHomeComparisons(conversation, head, filters, controller.signal, async () => {
    controller.abort();
    return Response.json(offer);
  }), []);
});
