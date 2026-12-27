import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { chartGeometry } from "./Chart";
import { tableRows } from "./DataTable";
import { resourcePage } from "./ResourceList";
import { Inline, ResearchObjectView } from "./ResearchObjectView";
import { researchObjectKey, type ChartPayload, type DataTablePayload, type ObjectMode,
  type ResearchObject, type ResearchObjectKind, type ResourceListPayload } from "./types";

const origin = { runId: "test-run", turnId: "test-turn", citationNumber: 3 };
const ref = <K extends ResearchObjectKind>(kind: K) => ({ kind, objectId: "test-object", version: "test-version" });
const onEvent = () => {};
const chart: ChartPayload = {
  points: [{ id: "a", label: "时段甲", value: -1 }, { id: "b", label: "时段乙", value: null }, { id: "c", label: "时段丙", value: 4 }],
  valueLabel: "读数", unit: "m", mean: 1.5,
};
const table: DataTablePayload = {
  columns: [{ id: "name", label: "站点" }, { id: "amount", label: "读数", unit: "m" }],
  rows: [
    { id: "r7", number: 7, cells: { name: "站点甲", amount: 2 }, references: [{ citationNumber: 3, label: "原出处" }] },
    { id: "r2", number: 2, cells: { name: "站点乙", amount: null } },
    { id: "r9", number: 9, cells: { name: "站点丙", amount: -1 } },
  ],
  locatedRowId: "r7", filterColumnIds: ["amount"],
};
const resources: ResourceListPayload = {
  items: Array.from({ length: 54 }, (_, index) => ({ id: `item-${index}`, title: `标题 ${index}`, type: index % 2 ? "数据" : "文献" })),
};

test("identity uses original turn or batch scope and the exact object version", () => {
  const base = { ref: ref("chart"), origin };
  assert.equal(researchObjectKey(base), researchObjectKey({ ...base, origin: { ...origin } }));
  for (const other of [
    { ...base, ref: { ...base.ref, version: "next" } },
    { ...base, origin: { ...origin, citationNumber: 4 } },
    { ...base, origin: { ...origin, turnId: "other-turn" } },
    { ...base, origin: { operationId: "test-run", batchId: "test-turn", itemId: "3" } },
    { ...base, ref: ref("table") },
  ]) assert.notEqual(researchObjectKey(base), researchObjectKey(other));
});

test("chart skips missing points, splits line segments and suppresses the affected mean", () => {
  const geometry = chartGeometry(chart.points, chart.mean);
  assert.equal(geometry.marks[1].y, null);
  assert.equal(geometry.meanValue, undefined);
  assert.equal(geometry.path.match(/M/g)?.length, 2);
  assert.doesNotMatch(geometry.path, /L/);
  const large = chartGeometry([{ id: "a", label: "甲", value: -Number.MAX_VALUE },
    { id: "b", label: "乙", value: Number.MAX_VALUE }], 0);
  assert.ok(large.marks.every(mark => Number.isFinite(mark.y)));
  assert.equal(large.meanValue, 0);
});

test("table filtering and sorting preserve original row identity, citation and nulls", () => {
  assert.deepEqual(tableRows(table, { kind: "table", sort: { columnId: "amount", direction: "ascending" } }).map(row => row.id), ["r9", "r7", "r2"]);
  assert.deepEqual(tableRows(table, { kind: "table", sort: { columnId: "amount", direction: "descending" } }).map(row => row.id), ["r7", "r9", "r2"]);
  assert.deepEqual(tableRows(table, { kind: "table", minimum: { columnId: "amount", value: 0 } }), [table.rows[0]]);
  assert.equal(tableRows(table, { kind: "table", minimum: { columnId: "name", value: 0 } }), table.rows);
  assert.equal(table.rows[1].cells.amount, null);
  assert.equal(table.rows[0].references?.[0].citationNumber, 3);
});

test("resource pagination keeps original item IDs and clamps only within the supplied scope", () => {
  const page = resourcePage(resources, { kind: "resources", page: 2 });
  assert.deepEqual(page.current.map(item => item.id), ["item-50", "item-51", "item-52", "item-53"]);
  const filtered = resourcePage(resources, { kind: "resources", page: 2, type: "数据", query: "标题 5" });
  assert.equal(filtered.page, 1);
  assert.deepEqual(filtered.current.map(item => item.id), ["item-5", "item-51", "item-53"]);
});

test("table shows archived numbers, references and located rows in both full views", () => {
  const object: ResearchObject<"table"> = { ref: ref("table"), origin, title: "归档表", content: { status: "ready", payload: table } };
  const view = { kind: "table", rowIds: ["r7"], columnIds: ["amount"] } as const;
  const expanded = renderToStaticMarkup(<ResearchObjectView object={object} mode="expanded" view={view} onEvent={onEvent} />);
  const canvas = renderToStaticMarkup(<ResearchObjectView object={object} mode="canvas" view={view} onEvent={onEvent} />);
  for (const markup of [expanded, canvas]) {
    assert.match(markup, /原行/);
    assert.match(markup, /\[3\] 原出处/);
    assert.match(markup, /data-located="true"/);
    assert.match(markup, /aria-label="缺测">—/);
  }
  assert.doesNotMatch(expanded, /type="checkbox"/);
  assert.match(canvas, /aria-label="选择原行 7" checked=""/);
  assert.match(canvas, /aria-label="选择列 读数（m）" checked=""/);
});

test("all seven projections share one header in three block modes and expose an inline trigger", () => {
  const objects: readonly ResearchObject[] = [
    { ref: ref("chart"), origin, title: "图", content: { status: "ready", payload: chart } },
    { ref: ref("table"), origin, title: "表", content: { status: "ready", payload: table } },
    { ref: ref("resources"), origin, title: "材料", content: { status: "ready", payload: resources } },
    { ref: ref("dataset"), origin, title: "数据", content: { status: "ready", payload: { summary: "已核数据" } } },
    { ref: ref("evidence"), origin, title: "依据", content: { status: "ready", payload: { summary: "已核依据" } } },
    { ref: ref("document"), origin, title: "文档", content: { status: "ready", payload: { format: "pdf", pages: [{ number: 2, excerpt: "已核文档" }] } } },
    { ref: ref("web"), origin, title: "网页", content: { status: "ready", payload: { summary: "已核网页" } } },
  ];
  const modes = ["compact", "expanded", "canvas"] satisfies ObjectMode[];
  for (const object of objects) {
    for (const mode of modes) {
      const markup = renderToStaticMarkup(<ResearchObjectView object={object} mode={mode} onEvent={onEvent} />);
      assert.equal(markup.match(/<header/g)?.length, 1);
      assert.match(markup, mode === "canvas" ? /aria-label="返回"/ : /aria-label="打开画布"/);
      assert.equal(markup.includes("oe-ro-body"), mode !== "compact");
    }
    assert.match(renderToStaticMarkup(<Inline object={object} label="行内名称" open={false} onEvent={onEvent} />),
      /aria-haspopup="dialog" aria-expanded="false">行内名称/);
  }
});

test("denied and unknown projections redact supplied labels, source and receipt actions", () => {
  for (const status of ["denied", "unknown", "missing"] as const) {
    const object: ResearchObject<"chart"> = { ref: ref("chart"), origin, title: "原题名", source: "仅供测试的来源",
      content: { status }, actions: [{ id: "test-action", kind: "download", label: "下载原件" }] };
    const markup = renderToStaticMarkup(<ResearchObjectView object={object} mode="canvas" onEvent={onEvent} />);
    assert.doesNotMatch(markup, /下载原件|仅供测试的来源|全屏/);
    if (status !== "missing") assert.doesNotMatch(markup, /原题名/);
    assert.match(markup, /aria-label="返回"/);
  }
});

test("content actions require a supplied receipt capability and an event consumer", () => {
  const object: ResearchObject<"chart"> = { ref: ref("chart"), origin, title: "归档图", content: { status: "ready", payload: chart },
    actions: [{ id: "test-export", kind: "download", label: "下载授权图像" }] };
  const enabled = renderToStaticMarkup(<ResearchObjectView object={object} mode="canvas" onEvent={onEvent} />);
  const passive = renderToStaticMarkup(<ResearchObjectView object={object} mode="canvas" />);
  const compact = renderToStaticMarkup(<ResearchObjectView object={object} mode="compact" onEvent={onEvent} />);
  assert.match(enabled, /下载授权图像/);
  assert.doesNotMatch(passive, /下载授权图像/);
  assert.doesNotMatch(compact, /下载授权图像/);
});

test("document keeps a controlled page and shows an explicit gap instead of substituting another excerpt", () => {
  const object: ResearchObject<"document"> = { ref: ref("document"), origin, title: "归档 PDF", content: { status: "ready",
    payload: { format: "pdf", pageCount: 8, initialPage: 2, pages: [{ number: 2, excerpt: "本页摘录" }] } } };
  for (const mode of ["expanded", "canvas"] as const) {
    const saved = renderToStaticMarkup(<ResearchObjectView object={object} mode={mode} view={{ kind: "document", page: 2 }} onEvent={onEvent} />);
    const unavailable = renderToStaticMarkup(<ResearchObjectView object={object} mode={mode} view={{ kind: "document", page: 3 }} onEvent={onEvent} />);
    assert.match(saved, /本页摘录/);
    assert.match(unavailable, /原记录未提供此页内容/);
    assert.doesNotMatch(unavailable, /本页摘录/);
  }
});

test("Markdown documents and saved webpage excerpts cannot mount remote content", () => {
  const markdown: ResearchObject<"document"> = { ref: ref("document"), origin, title: "归档 Markdown", content: { status: "ready",
    payload: { format: "markdown", body: "[原页](https://example.test) ![图](https://example.test/a.png)\n\n<iframe src='https://example.test'></iframe>" } } };
  const web: ResearchObject<"web"> = { ref: ref("web"), origin, title: "归档网页", content: { status: "ready",
    payload: { site: "example.test", summary: "<iframe src='https://example.test'></iframe>" } } };
  for (const object of [markdown, web]) {
    const markup = renderToStaticMarkup(<ResearchObjectView object={object} mode="canvas" onEvent={onEvent} />);
    assert.doesNotMatch(markup, /<(iframe|img|a)\b/);
  }
});
