import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { coverageWatermarkFixture } from "../../../server/fixtures/coverage-watermark";
import type { AccessPage } from "../../domain/data-access";
import { emptyFilters, gridSpec } from "../../domain/grid-input";
import { productPage, readProductFootprint } from "./useResultProductCoverage";

const revision = "a".repeat(64);
const head = { current: true, revision, doiHead: { revision: "r0", generation: "g0" }, notice: "" };
const watermark = coverageWatermarkFixture(revision);
const filters = emptyFilters();
const id = (n: number) => "earthnano:" + String(n).repeat(64);
const view = { grid: gridSpec("h3", 2), cells: ["82409ffffffffff", "82309ffffffffff"] };
const row = (n: number, mappable: boolean | null = true, world = false) => ({
  asset: { id: id(n), origins: ["paper"], profile: world ? { extent: "world" } : {} },
  mappable, ids: [id(n), id(6)], relatedIds: [id(7)],
});
const sourcePage = { rows: [row(1), row(2, false), row(3, null), row(4, true, true)], revision: 5,
  page: 0, catalogues: { paper: { state: "ready", revision: "r0" } } } as unknown as AccessPage;
const page = productPage(sourcePage, "clues")!;

test("only the visible page's individually mappable product IDs enter the scope", () => {
  assert.deepEqual(page.ids, [id(1)]);
  assert.equal(productPage(sourcePage, "entities"), undefined);
  assert.equal(productPage(sourcePage, "timely"), undefined);
  assert.equal(productPage({ ...sourcePage, catalogues: undefined }, "clues"), undefined);
  assert.equal(productPage({ ...sourcePage, rows: [] }, "clues"), undefined);
});

const summary = {
  filters, selection: null, layer: "all", caseId: null, candidateCount: 1, metric: "products",
  candidateIdentity: createHash("sha256").update(JSON.stringify([null, [id(1)], "all", "products", null, null, []])).digest("hex"),
};
const issued = { revision, watermark, id: "scope", scope: summary };
const cells = { revision, watermark, ready: view.cells, pending: 0, cells: [[view.cells[0], 1]] };
const read = (fetcher: typeof fetch, version = head) => readProductFootprint(page, filters, version, view, AbortSignal.timeout(2000), fetcher);

test("a catalogue page footprint only uses ordinary products in current cells", async () => {
  const hits = await read(async (url, init) => {
    const body = JSON.parse(String(init!.body));
    if (url === "/api/coverage/scopes") {
      assert.deepEqual(body.batch.ids, page.ids);
      assert.equal(body.batch.metric, "products");
      return Response.json(issued);
    }
    assert.equal(url, "/api/coverage/cells");
    assert.deepEqual(body, { revision, id: "scope", ...view });
    return Response.json(cells);
  });
  assert.deepEqual(hits, new Set([view.cells[0]]));
});

test("wrong revision, a mismatched batch and a changed publication never highlight a product", async () => {
  assert.equal(await read(async () => assert.fail("stale query"), { ...head, doiHead: { ...head.doiHead, revision: "other" } }), undefined);
  assert.equal(await read(async () => Response.json({ ...issued, scope: { ...summary, candidateIdentity: "b".repeat(64) } })), undefined);
  await assert.rejects(read(async url => Response.json(url === "/api/coverage/scopes" ? issued :
    { ...cells, watermark: coverageWatermarkFixture(revision, "lagging_history") })), /版本已变化/);
});

test("outside cells and refused batches never become an authorised product layer", async () => {
  await assert.rejects(read(async () => Response.json({ error: "denied" }, { status: 403 })));
  await assert.rejects(read(async url => Response.json(url === "/api/coverage/scopes" ? issued :
    { ...cells, cells: [["extra", 3]] })), /网格产品计数无效/);
});
