import test from "node:test";
import assert from "node:assert/strict";
import { latLngToCell } from "h3-js";
import type { AccessQuery, QueryHighlightInput } from "./data-access";
import { readAccessPage } from "./data-access-client";

const input: QueryHighlightInput = {
  head: { generation: "generation", revision: "paper" }, coverageRevision: "c".repeat(64),
  grid: { system: "h3", key: "h2", n: 2 }, cells: [latLngToCell(40, 82, 2)],
};
const query: AccessQuery = { section: "clues", query: "ERA5", type: "", source: "", page: 0, limit: 24 };
const ready = {
  state: "ready", queryId: "a".repeat(64), head: input.head, coverageRevision: input.coverageRevision,
  grid: input.grid, hits: input.cells,
};
const list = { page: 0, pages: 1, total: 3, rows: [], counts: { clues: 3, entities: 0, timely: 0 } };
const read = async (highlight: unknown, allowPartial = true) =>
  readAccessPage({ ...query, highlight: { ...input, ...(allowPartial && { allowPartial: true as const }) } },
    AbortSignal.timeout(1000), async () => Response.json({ ...list, highlight }));

test("partial projection needs both caller consent and the literal flag in a valid ready response", async () => {
  assert.deepEqual((await read(ready)).highlight, ready);
  const partial = { ...ready, partial: true };
  assert.deepEqual((await read(partial)).highlight, partial);
  assert.deepEqual((await read(partial, false)).highlight, { state: "unavailable" });
  for (const flag of [null, "true", 1, false])
    assert.deepEqual((await read({ ...ready, partial: flag })).highlight, { state: "unavailable" });
});

test("bad partial geometry or publication cannot create a verified zero or hide list results", async () => {
  for (const changed of [
    { grid: { ...input.grid, label: "H3 R3" } }, { head: { ...input.head, generation: "other" } },
    { coverageRevision: "new" }, { hits: [latLngToCell(-12, 23, 2)] }, { hits: [...input.cells, ...input.cells] },
    { other: "unverified" }, { hits: null }, { queryId: "" },
  ]) {
    const output = await read({ ...ready, partial: true, ...changed });
    assert.equal(output.total, list.total);
    assert.deepEqual(output.highlight, { state: "unavailable" });
  }
});
