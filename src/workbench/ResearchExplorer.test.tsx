import assert from "node:assert/strict";
import test from "node:test";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { latLngToCell } from "h3-js";
import { ResearchExplorer, studyDraft, type StudyGroup, type StudyUse } from "./ResearchExplorer";

const cell = latLngToCell(32, 116, 2);
const use: StudyUse = {
  id: "test-record", title: "资料甲", doi: "doi:10.1234/test", paper: "论文乙",
  variables: "温度", usage: "value_input · 温度输入", year: 2021, cell,
};
const group: StudyGroup = {
  key: "test", topic: "气候", title: "温度如何变化？", original: "How does temperature change?",
  total: 1, uses: [use],
};
const fail = () => { throw new Error("rendering must not trigger actions"); };
function render(props: Partial<ComponentProps<typeof ResearchExplorer>>) {
  return renderToStaticMarkup(<ResearchExplorer groups={[group]} loading={false} failed={false} busy={false}
    onPaper={fail} onFocus={fail} onSelect={fail} onAsk={fail} retry={fail} total={1} {...props} />);
}

test("the spatial list is counted in questions and only previews a use in the selected grid", () => {
  const remote = { ...use, cell: latLngToCell(50, -40, 2), title: "另一格的资料" };
  const html = render({ cell, groups: [{ ...group, uses: [remote, use], total: 2 }], total: 23, more: fail });
  assert.match(html, /本研究区网格 · 23 个问题/);
  assert.match(html, /2 条关联用法/);
  assert.match(html, /资料甲/);
  assert.match(html, /数值输入/);
  assert.match(html, /查看更多问题/);
  assert.doesNotMatch(html, /另一格的资料|起草提问|论文乙/);
});

test("the topic retains the original and the paper, DOI and study grid as distinct actions", () => {
  const html = render({ busy: true, more: fail });
  assert.match(html, /温度如何变化？/);
  assert.match(html, /aria-pressed="true">中文/);
  assert.match(html, /aria-pressed="false">原文/);
  assert.match(studyDraft(group), /How does temperature change/);
  assert.match(html, /定位研究区网格/);
  assert.match(html, /数据集发布于 2021 年/);
  assert.match(html, /href="https:\/\/doi.org\/10.1234\/test"/);
  assert.match(html, /论文乙/);
  assert.match(html, /oe-study-ask[^>]*disabled/);
  assert.match(html, /查看更多资料/);
  assert.doesNotMatch(html, /type="submit"/);
});

test("malformed locations and identifiers do not produce actionable links", () => {
  const html = render({ groups: [{ ...group, uses: [{ ...use, cell: "invalid", doi: "https://example.invalid", id: "" }] }] });
  assert.doesNotMatch(html, /oe-study-locate|oe-study-doi|oe-study-dataset|example.invalid/);
  assert.match(html, /资料甲/);
});

test("a failed or pending read is distinct from a verified empty grid", () => {
  const props = { cell, groups: [], total: 0 };
  const pending = render({ ...props, loading: true });
  const failed = render({ ...props, failed: true });
  const empty = render(props);
  assert.match(failed, /role="alert".*重试/);
  assert.match(pending, /正在查找/);
  assert.doesNotMatch(pending + failed, /0 个问题|暂无已发布/);
  assert.match(empty, /暂无已发布/);
  assert.doesNotMatch(empty, /重试/);
});

test("an untranslated question stays identifiable without a fabricated theme", () => {
  const original = "Where are the observations from?";
  const groups = [{ ...group, title: original, original, topic: "未分类" }];
  const grid = render({ groups, cell });
  const detail = render({ groups });
  assert.ok(grid.includes(original) && detail.includes(original));
  assert.doesNotMatch(detail, /查看问题原文|未分类/);
  assert.match(render({ cell }), /查看问题原文/);
});

const localized: StudyGroup = {
  ...group, fullZh: "研究期内各站点的温度有何变化？", translationStatus: "machine",
  translationRevision: "published", uses: [{ ...use, titleZh: "气温资料", paperZh: "区域气候研究", usageZh: "作为模型输入" }],
};

test("the local language control defaults to the full translation and preserves original identifiers", () => {
  const html = render({ groups: [localized], onTranslate: fail });
  assert.match(html, /研究期内各站点的温度有何变化？/);
  assert.match(html, /机器翻译 · 待核对/);
  for (const label of ["气温资料", "区域气候研究", "作为模型输入", "10.1234/test"]) assert.ok(html.includes(label));
  assert.doesNotMatch(html, /温度如何变化|翻译全文|资料甲|论文乙|温度输入/);
  const grid = render({ cell, groups: [localized] });
  assert.match(grid, /温度如何变化/);
  assert.match(grid, /How does temperature change/);
  assert.match(grid, /气温资料/);
  assert.doesNotMatch(grid, /研究期内各站点/);
  const reviewed = render({ groups: [{ ...localized, translationStatus: "reviewed" }] });
  assert.match(reviewed, /译文已审校/);
  assert.doesNotMatch(reviewed, /机器翻译/);
});

test("only an authorized, source-backed detail with no pending job can offer translation", () => {
  const props = { groups: [{ ...group, translationStatus: "seed" as const }], onTranslate: fail };
  assert.match(render(props), /中文概述 · 全文待翻译/);
  assert.match(render(props), /翻译全文/);
  assert.match(render({ ...props, busy: true }), /oe-study-translate[^>]*disabled/);
  assert.doesNotMatch(render({ ...props, cell }), /翻译全文/);
  assert.doesNotMatch(render({ ...props, failed: true }), /翻译全文/);
  assert.doesNotMatch(render({ ...props, onTranslate: undefined }), /翻译全文/);
  assert.doesNotMatch(render({ ...props, groups: [{ ...group, original: "" }] }), /翻译全文/);
  const pending = render({ ...props, groups: [{ ...group, translationStatus: "pending" }] });
  assert.match(pending, /正在翻译/);
  assert.doesNotMatch(pending, /翻译全文/);
  const missing = render({ ...props, groups: [{ ...group, translationStatus: "unavailable" }] });
  assert.match(missing, /全文暂未提供/);
  assert.match(missing, /翻译全文/);
});

test("draft budget preserves exact DOI values, both languages, and complete Unicode characters", () => {
  const uses = Array.from({ length: 19 }, (_, i) => ({ ...use, doi: "10.1234/record-" + i + "-suffix" }));
  const clicked = { ...localized, fullZh: "中文🌏".repeat(3900), original: "Source🌎".repeat(1200), uses };
  const text = studyDraft(clicked);
  assert.ok(text.length <= 4000);
  assert.match(text, /机器译文“中文/);
  assert.match(text, /问题原文“Source/);
  assert.match(text, /题目含节选/);
  assert.match(text, /研究区网格中心/);
  assert.doesNotMatch(text, /[\uD800-\uDFFF]/u);
  for (const { doi } of uses) assert.ok(text.includes(doi));
  assert.equal(text.split("10.1234/").length, 20);
  assert.ok(studyDraft({ ...group, fullZh: "中文", original: "原文" }).includes("原文"));
});
