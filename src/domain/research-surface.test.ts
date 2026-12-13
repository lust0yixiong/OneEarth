import { test } from "node:test";
import assert from "node:assert/strict";
import { composeSurface, validResearchSurface, type Reading } from "./research-surface";
import { validBrowserTurnFrame } from "./turn-context";

const answerId = "97817976-8da6-452e-a4ff-aa602b04d435";
const chart: Reading = { kind: "Chart", placement: "canvas", table: 2, answerId };
test("Shell positions are bounded references, never payloads, grants or commands", () => {
  const presentation = composeSurface("both", false, [
    chart,
    { kind: "DocumentView", placement: "inline", answerId, reference: 4, page: 5 },
  ]);
  assert.ok(validBrowserTurnFrame({ version: 1 }));
  assert.ok(validBrowserTurnFrame({ version: 1, presentation }));
  for (const invalid of [
    { text: "quote" },
    { body: "web" },
    { url: "x" },
    { question: "draft" },
    { page: 2 },
    { table: 0 },
    { answerId: "bad" },
    { kind: "execute" },
    { placement: "pin" },
    { reference: 1 },
  ])
    assert.equal(
      validBrowserTurnFrame({
        version: 1,
        presentation: { ...presentation, views: [{ ...chart, ...invalid }] },
      }),
      false,
    );
  assert.equal(validResearchSurface({ ...presentation, views: [chart, chart, chart] }), false);
  assert.equal(validResearchSurface({ ...presentation, command: "replace" }), false);
});
test("paired objects keep their order when old inline readings exceed the limit", () => {
  const old: Reading = { kind: "ResourceList", placement: "background" };
  const surface = composeSurface("dataset-map", true, [
    ...Array(24).fill(old),
    { kind: "GeoView", placement: "canvas" },
    { kind: "DatasetView", placement: "canvas" },
  ]);
  assert.deepEqual(
    surface.views.slice(0, 2).map((r) => r.kind),
    ["GeoView", "DatasetView"],
  );
  assert.equal(surface.views.length, 12);
  assert.equal(surface.truncated, true);
  assert.ok(validResearchSurface(surface));
});

test("a display hint neither transmits preview content nor changes the identity of a table", () => {
  const displayed = { ...chart, form: "canvas", chartStyle: "line" } as const;
  const surface = composeSurface("both", false, [
    displayed,
    { kind: "DocumentView", answerId, reference: 3, page: 2, placement: "inline", form: "expanded" },
  ]);
  assert.deepEqual(surface.views[0], displayed);
  assert.ok(validBrowserTurnFrame({ version: 1, presentation: surface }));
  for (const change of [
    { form: "preview" },
    { chartStyle: "scatter" },
    { kind: "DataTable" },
    { url: "private" },
    { excerpt: "source" },
  ])
    assert.equal(validResearchSurface({ ...surface, views: [{ ...displayed, ...change }] }), false);
});
