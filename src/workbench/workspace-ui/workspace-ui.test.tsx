import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkbenchAddMenu } from "./WorkbenchAddMenu";
import { WorkbenchComposer } from "./WorkbenchComposer";
import { WorkbenchConfirm } from "./WorkbenchConfirm";
import { WorkbenchLayout } from "./WorkbenchLayout";
import { objectCanvasBack, objectCanvasMode } from "./object-canvas";
import { WorkspaceToast } from "./WorkspaceToast";
import { visibleReadingOffset, sameReadingPosition, chooseSplitKind, resolveSplit, splitByKey, tailToKeepScrollTop, visiblePanes } from "./layout-rules";

const noop = () => {};

test("initial proportions follow the desktop variants and the manual value takes priority", () => {
  for (const width of [781, 820, 1099]) {
    assert.equal(resolveSplit(width, "canvas"), 44);
    assert.equal(resolveSplit(width, "research"), 44);
    assert.equal(resolveSplit(width, "table"), 44);
  }
  assert.equal(resolveSplit(1100, "standard"), 44);
  assert.equal(resolveSplit(1100, "research"), 48);
  assert.equal(resolveSplit(1440, "table"), 49);
  assert.equal(resolveSplit(1440, "canvas"), 50);
  assert.equal(resolveSplit(1440, "research"), 26 + 28000 / 1440);
  assert.equal(resolveSplit(1920, "table"), 44);
  assert.equal(resolveSplit(1480, "canvas", 37.5), 37.5);
  assert.equal(resolveSplit(820, "canvas", 100), 62);
  assert.equal(resolveSplit(820, "canvas", 10), 32);
  assert.equal(resolveSplit(820, "table", Number.NaN), 44);
});

test("the separator keys move two points and stay within bounds", () => {
  assert.equal(splitByKey("ArrowLeft", 44), 42);
  assert.equal(splitByKey("ArrowRight", 61), 62);
  assert.equal(splitByKey("ArrowLeft", 33), 32);
  assert.equal(splitByKey("Home", 44), 32);
  assert.equal(splitByKey("End", 44), 62);
  assert.equal(splitByKey("Tab", 44), undefined);
});

test("shrinking the dock retains only the padding required by the current scroll position", () => {
  assert.equal(tailToKeepScrollTop(0, 500, 1000, 260), 0);
  assert.equal(tailToKeepScrollTop(500, 500, 1000, 260), 260);
  assert.equal(tailToKeepScrollTop(460, 500, 1000, 260), 220);
  assert.equal(tailToKeepScrollTop(100, 500, 1000, 260), 0);
});

test("narrow research uses one pane and desktop shows reading in the right lane", () => {
  assert.deepEqual(visiblePanes("spatial", "chat", true), { conversation: true, map: false, reading: false });
  assert.deepEqual(visiblePanes("spatial", "globe", true), { conversation: false, map: true, reading: false });
  assert.deepEqual(visiblePanes("spatial", "reading", true), { conversation: false, map: false, reading: true });
  assert.deepEqual(visiblePanes("spatial", "reading", false), { conversation: true, map: false, reading: true });
  assert.deepEqual(visiblePanes("non-spatial", "chat", false), { conversation: true, map: false, reading: false });
});

test("the layout renders one instance of each slot even with reading in front", () => {
  const layout = renderToStaticMarkup(<WorkbenchLayout layout="spatial" view="reading" onViewChange={noop}
    conversation={<span id="test-chat" />} map={<canvas id="test-globe" />} reading={<span id="test-reading" />}
    composer={<form id="test-input" />} readingTitle="依据" onBack={noop} onSplitChange={noop} splitPercent={46} />);
  for (const id of ["test-chat", "test-globe", "test-reading", "test-input"]) {
    assert.equal(layout.match(new RegExp(`id="${id}"`, "g"))?.length, 1);
  }
  assert.match(layout, /class="oe-workspace-map"[^>]*aria-hidden="true"[^>]*inert/);
  assert.match(layout, /class="oe-workspace-reading"[^>]*aria-hidden="false"/);
  assert.match(layout, /role="separator"[^>]*aria-valuenow="46"[^>]*aria-valuemin="32"[^>]*aria-valuemax="62"/);
});

test("composer renders only a current action, and clears an empty shelf", () => {
  const input = <form data-workspace-input-row><textarea data-workspace-editor value="草稿" readOnly /></form>;
  const props = { input, editing: false, onEditingChange: noop, onActiveActionChange: noop };
  const empty = renderToStaticMarkup(<WorkbenchComposer {...props} actions={[]} activeAction="old" />);
  assert.doesNotMatch(empty, /oe-workspace-shelf|oe-workspace-operation/);
  assert.match(empty, /<textarea[^>]*>草稿<\/textarea>/);

  const actions = [{ id: "time", label: "时间", panel: <p>时间条件</p> }, { id: "scope", label: "区域", panel: <p>区域条件</p> }];
  const expanded = renderToStaticMarkup(<WorkbenchComposer {...props} actions={actions} activeAction="scope" />);
  assert.match(expanded, /data-expanded="true"/);
  assert.match(expanded, /role="region" aria-label="区域"/);
  assert.match(expanded, /区域条件/);
  assert.doesNotMatch(expanded, /时间条件/);
});

test("the addition menu only presents supplied actions when it can open", () => {
  const props = { open: true, onOpenChange: noop, onSelect: noop };
  assert.equal(renderToStaticMarkup(<WorkbenchAddMenu {...props} actions={[]} />), "");
  assert.equal(renderToStaticMarkup(<WorkbenchAddMenu {...props} actions={[{ id: "unavailable", label: "暂不可用", disabled: true }]} />), "");
  const rendered = renderToStaticMarkup(<WorkbenchAddMenu {...props} actions={[{ id: "sources", label: "来源与依据" }]} />);
  assert.match(rendered, /aria-haspopup="menu" aria-expanded="true"/);
  assert.match(rendered, /role="menuitem" tabindex="-1">来源与依据/);
});

test("confirmation uses the supplied choices and surfaces controlled acceptance and errors", () => {
  const rendered = renderToStaticMarkup(<WorkbenchConfirm open title="确认问题"
    actions={[{ id: "proposed", label: "使用建议", primary: true }]} onConfirm={noop} onCancel={noop}
    error="读取失败" pending>确认输入内容。</WorkbenchConfirm>);
  assert.match(rendered, /<dialog[^>]*aria-labelledby=/);
  assert.match(rendered, /role="alert"[^>]*>读取失败/);
  assert.match(rendered, /role="status"[^>]*>正在受理/);
  assert.match(rendered, /aria-disabled="true">取消/);
  assert.match(rendered, /data-primary="true" aria-disabled="true">使用建议/);
});


test("only visible licensed side objects outrank an expanded conversation table at 1100px", () => {
  const side = objectCanvasMode("reading", true, false);
  const wide = objectCanvasMode("reading", true, true);
  assert.equal(objectCanvasMode("reading", false, false), undefined);
  assert.equal(objectCanvasMode("chat", true, false), undefined);
  assert.equal(resolveSplit(1099, chooseSplitKind("reading", side, true, true)), 44);
  assert.equal(resolveSplit(1100, chooseSplitKind("reading", side, true, true)), 50);
  assert.equal(resolveSplit(1100, chooseSplitKind("reading", side, true, true), 57), 57);
  assert.equal(resolveSplit(1100, chooseSplitKind("chat", undefined, true, true)), 49);
  assert.equal(resolveSplit(1100, chooseSplitKind("reading", undefined, true, true)), 48);
  assert.deepEqual(visiblePanes("spatial", "reading", false, side), { conversation: false, map: true, reading: true });
  assert.deepEqual(visiblePanes("spatial", "reading", true, side), { conversation: false, map: false, reading: true });
  assert.deepEqual(visiblePanes("spatial", "reading", false, wide), { conversation: false, map: false, reading: true });
  assert.equal(objectCanvasBack(wide, 2), "restore-side");
  assert.equal(objectCanvasBack(side, 2), "pop");
  assert.equal(objectCanvasBack(side, 1), "close");
  assert.equal(objectCanvasBack(undefined, 2), "pop");
});

test("G08 outputs a status announcement with no focus or action affordance", () => {
  const event = { kind: "filled" as const, draftRevision: "draft", proposal: {
    conversation: "conversation", runId: "run", turnId: "turn", text: "do not echo this draft" } };
  const filled = renderToStaticMarkup(<WorkspaceToast feedback={event} />);
  const kept = renderToStaticMarkup(<WorkspaceToast feedback={{ ...event, kind: "preserved" }} />);
  assert.match(filled, /role="status" aria-atomic="true"/);
  assert.match(filled, /已填入追问草稿，可修改后发送/);
  assert.doesNotMatch(filled, /button|tabindex|autofocus|do not echo/);
  assert.match(kept, /已保留手动编辑的草稿/);
  assert.doesNotMatch(renderToStaticMarkup(<WorkspaceToast />), /已填入|已保留/);
});

test("returning from split view respects actual movement even without wheel or pointer events", () => {
  assert.equal(sameReadingPosition(4835, 4835), true);
  assert.equal(sameReadingPosition(4835, 4835.25), true);
  assert.equal(sameReadingPosition(4835, 5429), false);
  assert.equal(sameReadingPosition(6015, 5385), false);
  assert.equal(sameReadingPosition(undefined, 0), false);
  assert.equal(sameReadingPosition(0, Number.NaN), false);
});

test("reflow to fewer lines keeps the same paragraph visible when its old offset no longer fits", () => {
  assert.equal(visibleReadingOffset(-80.6875, 72, 24), -48);
  assert.equal(visibleReadingOffset(-64.6875, 72, 24), -64.6875);
  assert.equal(visibleReadingOffset(-70, 72, 24), -48);
  assert.equal(visibleReadingOffset(-94, 24, 24), 0);
  assert.equal(visibleReadingOffset(-94, 72, NaN), 0);
  assert.equal(visibleReadingOffset(15, 24, 24), 15);
});
