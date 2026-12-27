import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { registerHooks } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PaperRecord } from "../domain/paper-record";
import { ResearchObjectView } from "./objects/ResearchObjectView";
import type { ResearchRecord } from "../domain/runtime-client";
import { EvidenceBody } from "./objects/EvidenceView";
import { readOpenedReference, savedReferenceKey } from "./saved-evidence";
import { ProjectedAnswer, currentProjectedCitation } from "./ProjectedAnswer";
import { projectedObjects } from "./projected-objects";

const id = "0cf2f1d2-f27b-48c6-8515-0e625536afe2", turnId = "684eadb1-88a3-4555-b641-1c196b1ee56d";
const conversationId = "877f1906-1993-4b6f-95c1-f66ec8c9055f", batchId = "875a0a3e-5ded-432d-9869-2d5a9bb2d164";
const note = "原文节选";
const ref = { kind: "web", url: "https://example.invalid/cited", title: "原文" } as const;
const hit = { title: ref.title, url: ref.url, snippet: "", pageExcerpt: note, stage: "page-excerpt" as const };

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== "object") return value;
  const entries = Object.entries(value).filter(([, contents]) => contents !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return Object.fromEntries(entries.map(([key, contents]) => [key, canonical(contents)]));
}
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");

function fixture(before: string, after: string): ResearchRecord {
  const message = before + "〔1〕" + after;
  const resultBatch = { batchId, conversationId, turnId, taskId: id, kind: "research", status: "complete",
    query: "原问", itemIds: ["web:" + ref.url], channels: [] } as const;
  const batch = { ...resultBatch, channels: [], itemIds: [...resultBatch.itemIds] };
  const version = digest([id, turnId, message]);
  const target = { kind: "citation", objectId: id + "/1", version: digest([conversationId, version, 1, [[before.length, before.length + 3]], [batch, ref, hit, hit]]) } as const;
  const result = { message, resultBatch: batch, answerNotes: { references: [ref], webSources: [hit], searches: [{ engine: "原站读取" as const, query: ref.url, status: "done" as const, hits: [hit], kind: "source-read" as const }], sources: [],
    limitation: "", followUp: "", elapsedMs: 1, reviewed: 1, executor: "fixture" },
    answerProjection: { schema: 1 as const, runId: id, turnId, version,
      anchors: [{ start: before.length, end: before.length + 3, citationNumber: 1, target }] },
  };
  return { id, turnId, conversationId, question: "原问", created: 1, updated: 1, result };
}

test("complete same-version archived source attaches the producer UTF-16 anchor without a delivery summary", () => {
  const before = "现场 🌍 **附注** ", record = fixture(before, "，未授权位置原样保留〔1〕。");
  const model = projectedObjects(record);
  assert.ok(model);
  assert.equal(model.citations.length, 1);
  assert.equal(model.citations[0].start, before.length);
  const html = renderToStaticMarkup(createElement(ProjectedAnswer, { model, url: "https://example.invalid" }));
  assert.match(html, /<strong>附注<\/strong>/);
  assert.equal(html.match(/class="oe-ro-inline-host"/g)?.length, 1);
  assert.match(html, /原样保留〔1〕/);
  assert.doesNotMatch(html, /原文节选|https:\/\/example.invalid\/cited/);
});

test("a changed run, lost batch, stale text, incomplete delivery, or forged offset leaves no projection", () => {
  const record = fixture("资料 ", "。");
  const result = record.result;
  const { answerProjection, resultBatch } = result;
  assert.ok(answerProjection && resultBatch);
  for (const bad of [
    { ...record, turnId: id },
    { ...record, result: { ...result, resultBatch: undefined } },
    { ...record, result: { ...result, message: result.message + "已更新" } },
    { ...record, result: { ...result, resultBatch: { ...resultBatch, status: "partial" as const } } },
    { ...record, result: { ...result, answerProjection: undefined } },
    { ...record, result: { ...result, answerProjection: { ...answerProjection,
      anchors: [{ ...answerProjection.anchors[0], start: answerProjection.anchors[0].start - 1 }] } } },
    { ...record, researchDelivery: { schema: 1 as const, version: "0".repeat(64), receipts: [] } },
  ]) assert.equal(projectedObjects(bad), undefined);
});

test("validated citations inside code or links keep the inert original text", () => {
  for (const [prefix, suffix] of [["查看 `", "`。"], ["跳转 [", "](https://example.invalid/path)。"]]) {
    const model = projectedObjects(fixture(prefix, suffix));
    assert.ok(model);
    const html = renderToStaticMarkup(createElement(ProjectedAnswer, { model, url: "https://example.invalid" }));
    assert.match(html, /〔1〕/);
    assert.doesNotMatch(html, /oe-ro-inline-host/);
  }
});


function paper(label: string, group: string, count: number): PaperRecord {
  return { id: "earthnano:" + group.repeat(64), dsKey: group, papers: count, paperTitle: "", studyContext: "", points: [],
    need: { datasetId: group, name: label, type: "资料", product: label, status: "published", detail: "原资料节选", source: "文献资料",
      profile: { coverage: "区域", role: "data", spatial: "coverage", access: "fixture", limitation: "" }, tabs: [{ kind: "table", label: "论文用法（本页）", rows: [[null, null, null, null, "原文", "数据"]] }] } };
}

test("a sealed original question and batch supply categorical per-citation counts in batch order only", () => {
  const question = "逐项比较本轮引用资料各自关联的论文数";
  const papers = [paper("甲组", "a", 2), paper("乙组", "b", 5)];
  const refs = papers.map(p => ({ kind: "asset" as const, title: p.need.product, id: p.id, source: p.need.source }));
  const message = "已核资料〔1〕及〔2〕。";
  const batch = { batchId, conversationId, turnId, taskId: id, kind: "research" as const, status: "complete" as const,
    query: question, itemIds: [papers[1].id, papers[0].id], channels: [{ source: "文献资料检索", status: "done" as const, count: 2 }] };
  const version = digest([id, turnId, message]), questionVersion = digest(question);
  const anchors = refs.map((reference, index) => {
    const citationNumber = index + 1, start = index === 0 ? 4 : 8, end = start + 3;
    return { start, end, citationNumber, target: { kind: "citation" as const, objectId: id + "/" + citationNumber,
      version: digest([conversationId, version, citationNumber, [[start, end]], [batch, reference, papers[index]]]) } };
  });
  const points = [1, 0].map(index => ({ label: papers[index].need.product, value: papers[index].papers, sourceVersion: papers[index].id,
    citationNumber: index + 1, target: anchors[index].target }));
  const chart = { kind: "cited-paper-counts" as const, version: digest(["cited-paper-counts", questionVersion, batchId, points]), questionVersion,
    batchId, title: "本轮引用资料各自关联论文数" as const, unit: "篇" as const, points };
  const record: ResearchRecord = { id, turnId, conversationId, question, created: 1, updated: 1,
    result: { message, resultBatch: batch, paperRecords: papers, answerNotes: { references: refs, sources: [],
      limitation: "", followUp: "", elapsedMs: 0, reviewed: 0, executor: "fixture" },
      answerProjection: { schema: 1, runId: id, turnId, version, anchors, charts: [chart] } } };
  const model = projectedObjects(record);
  assert.ok(model);
  assert.equal(model.charts.length, 1);
  const plot = model.charts[0];
  assert.ok(plot.content.status === "ready");
  assert.deepEqual(plot.content.payload.points.map(p => [p.label, p.value]), [["乙组", 5], ["甲组", 2]]);
  const ui = renderToStaticMarkup(createElement(ResearchObjectView, { object: plot, mode: "expanded",
    view: { kind: "chart", style: "line" }, onEvent: () => {} }));
  assert.match(ui, /本轮引用资料各自关联论文数/);
  assert.doesNotMatch(ui, /折线|oe-ro-series-line|合计/);
  assert.equal(projectedObjects({ ...record, question: "其他问题" })?.charts.length ?? 0, 0);
  assert.equal(projectedObjects({ ...record, question: "" }), undefined);
  const draft = { ...record, result: { ...record.result,
    resultBatch: { ...batch, status: "partial" as const } } };
  assert.equal(projectedObjects(draft)?.charts.length ?? 0, 0);
  const altered = { ...record, result: { ...record.result, answerProjection: {
    ...record.result.answerProjection!, charts: [{ ...chart, points: [{ ...points[0], value: 8 }, points[1]] }],
  } } };
  assert.equal(projectedObjects(altered)?.charts.length ?? 0, 0);
});

const opId = "351e5cfc-4031-45d8-a1a2-d7b224ab0671";
const stepId = "b4515f73-9a75-43a8-abd4-242e877c6f5c";
const unrelatedPage = { ...hit, pageExcerpt: "另一来源的同网址已读正文" };

function webProjection(result: ResearchRecord["result"], binding: unknown, receipts = false): ResearchRecord {
  const version = digest([id, turnId, result.message]);
  const start = 0, end = 3, citationNumber = 1;
  const target = {
    kind: "citation" as const, objectId: id + "/1",
    version: digest([conversationId, version, citationNumber, [[start, end]], binding]),
  };
  return {
    id, turnId, conversationId, question: "原问", created: 1, updated: 1,
    ...(receipts && { researchDelivery: { schema: 1 as const, version,
      receipts: [{ operationId: opId, stepId, status: "complete" as const, capability: "research_web" as const }] } }),
    result: { ...result, answerProjection: { schema: 1, runId: id, turnId, version, anchors: [{ start, end, citationNumber, target }] } },
  };
}

function catalogueProjection(description = "已授权原目录说明", version = "directory-v1"): ResearchRecord {
  const origin = { operationId: opId, batchId, itemId: "catalogue-item" };
  const reference = { ...ref, catalogueOrigin: origin };
  const item = { kind: "dataset" as const, id: origin.itemId, title: ref.title, source: "目录", url: ref.url, excerpt: "目录项附带的摘录不可展示",
    catalogue: { level: "catalogue-metadata" as const, description, version } };
  const batch = { batchId, query: "目录", complete: true, items: [item] };
  const answerNotes = fixture("", "").result.answerNotes!;
  return webProjection({ message: "〔1〕", workspaceDiscovery: { operationId: opId, ...batch },
    answerNotes: { ...answerNotes, searches: [], references: [reference], webSources: [unrelatedPage] } },
  [reference, opId, batch]);
}

function searchProjection(): ResearchRecord {
  const reference = { ...ref, sourceChannel: "web" as const };
  const snippet = { title: ref.title, url: ref.url, snippet: "唯一已核检索摘要", stage: "search-snippet" as const };
  const run = { engine: "Bing" as const, query: "检索", status: "done" as const, kind: "search" as const, hits: [snippet] };
  const fact = { sourceRunId: id, sourceTurnId: turnId, number: 1, citationNumber: 1, reference,
    workspaceWebReceipt: { operationId: opId, stepId } };
  const receipts = [{ operationId: opId, stepId, capability: "research_web" as const, status: "complete" as const,
    result: { mode: "search" as const, complete: true, searches: [run] } }];
  const answerNotes = fixture("", "").result.answerNotes!;
  return webProjection({ message: "〔1〕", answerNotes: { ...answerNotes, searches: [], references: [reference], webSources: [unrelatedPage] },
    answerReferenceFacts: [fact], runtimeActionReceipts: receipts }, [reference, fact, "research_web", "search", "search", snippet], true);
}

function expandedCitation(record: ResearchRecord) {
  const model = projectedObjects(record);
  assert.ok(model);
  return renderToStaticMarkup(createElement(ResearchObjectView, { object: model.citations[0].object, mode: "expanded" }));
}

test("same-URL directory projection renders its own directory and no other operation's excerpt", () => {
  const html = expandedCitation(catalogueProjection());
  assert.match(html, /已授权原目录说明/);
  assert.doesNotMatch(html, /另一来源的同网址已读正文|目录项附带的摘录不可展示/);
});

test("search-only projection labels its result without a snippet or separate read of the same URL", () => {
  const html = expandedCitation(searchProjection());
  assert.match(html, /检索结果（未读取原页）/);
  assert.doesNotMatch(html, /唯一已核检索摘要/);
  assert.doesNotMatch(html, /另一来源的同网址已读正文/);
});


async function renderOpened(record: ResearchRecord, key: string) {
  // The component tree is real; the Node harness skips the browser CSS side effects.
  const hooks = registerHooks({ load(url, context, next) {
    if (url.startsWith("file:") && url.endsWith(".css")) return { format: "module", source: "", shortCircuit: true };
    return next(url, context);
  } });
  try {
    const { SavedReferenceReading } = await import("./Reading");
    return renderToStaticMarkup(createElement(SavedReferenceReading, { record, citation: 1, openedKey: key }));
  } finally { hooks.deregister(); }
}

function renderCitationForms(record: ResearchRecord) {
  const projected = projectedObjects(record);
  assert.ok(projected);
  const { object } = projected.citations[0];
  if (object.content.status !== "ready") throw Error("test source not ready");
  return [
    renderToStaticMarkup(createElement(EvidenceBody, { mode: "inline", payload: object.content.payload, actions: [] })),
    ...(["expanded", "canvas"] as const).map(mode => renderToStaticMarkup(createElement(ResearchObjectView, { object, mode }))),
  ];
}

test("preview body, expansion, canvas and source detail share the verified directory, search or direct-read source", async () => {
  for (const [record, expected, absent] of [
    [catalogueProjection(), "已授权原目录说明", "另一来源的同网址已读正文"],
    [searchProjection(), "检索结果（未读取原页）", "另一来源的同网址已读正文|唯一已核检索摘要"],
  ] as const) {
    const key = savedReferenceKey(record, 1);
    assert.ok(key);
    for (const html of [...renderCitationForms(record), await renderOpened(record, key)]) {
      assert.match(html, new RegExp(expected));
      assert.doesNotMatch(html, new RegExp(absent));
    }
  }
  const ordinary = fixture("合法读取 ", "。");
  const key = savedReferenceKey(ordinary, 1);
  assert.ok(key);
  for (const html of renderCitationForms(ordinary)) assert.match(html, /原文节选/);
  assert.match(await renderOpened(ordinary, key), /原文/);
});

test("same URL different catalogue version and revoked records cannot reopen old preview, canvas or source detail", async () => {
  const before = catalogueProjection();
  const oldModel = projectedObjects(before);
  const oldKey = savedReferenceKey(before, 1);
  assert.ok(oldModel && oldKey);
  const next = catalogueProjection("新版目录说明", "directory-v2");
  const nextModel = projectedObjects(next);
  assert.ok(nextModel);
  assert.equal(currentProjectedCitation(nextModel, oldModel.citations[0]), undefined);
  assert.equal(readOpenedReference(next, 1, oldKey), undefined);
  assert.doesNotMatch(await renderOpened(next, oldKey), /新版目录说明|已授权原目录说明|来源原页/);
  assert.match(renderCitationForms(next)[2], /新版目录说明/);

  const search = searchProjection();
  const key = savedReferenceKey(search, 1);
  assert.ok(key);
  const revoked: ResearchRecord = { ...search, result: { ...search.result,
    runtimeActionReceipts: search.result.runtimeActionReceipts?.map(receipt => ({ ...receipt, status: "cancelled" })) } };
  assert.equal(projectedObjects(revoked), undefined);
  assert.equal(readOpenedReference(revoked, 1, key), undefined);
  assert.doesNotMatch(await renderOpened(revoked, key), /来源原页|唯一已核检索摘要|另一来源/);
});

test("an origin cannot be replaced by a same-URL item, or by an old archive without explicit origin", async () => {
  const original = catalogueProjection();
  const key = savedReferenceKey(original, 1);
  assert.ok(key);
  const notes = original.result.answerNotes!;
  for (const reference of [ref, { ...ref, catalogueOrigin: { operationId: opId, batchId, itemId: "different-id" } }]) {
    const changed = { ...original, result: { ...original.result, answerNotes: { ...notes, references: [reference] } } };
    assert.equal(projectedObjects(changed), undefined);
    assert.equal(savedReferenceKey(changed, 1), undefined);
    assert.doesNotMatch(await renderOpened(changed, key), /来源原页|已授权原目录说明|另一来源的同网址已读正文/);
  }
  const batch = original.result.workspaceDiscovery;
  assert.ok(batch);
  const sameIdWrongSource = { ...original, result: { ...original.result, workspaceDiscovery: {
    ...batch, items: batch.items.map(item => ({ ...item, title: "同 ID 的另一原题名" })),
  } } };
  assert.equal(projectedObjects(sameIdWrongSource), undefined);
  assert.doesNotMatch(await renderOpened(sameIdWrongSource, key), /来源原页|已授权原目录说明|同 ID 的另一原题名/);
});


function legacyCatalogue() {
  const item = { kind: "dataset" as const, id: "legacy-item", title: ref.title, source: "原目录", url: ref.url,
    catalogue: { level: "catalogue-metadata" as const, version: "source-v1", description: "已核的旧目录说明" } };
  const workspaceDiscoveries = [{ operationId: opId, batchId, query: "原目录", complete: true, items: [item] }];
  const record: ResearchRecord = { id, turnId, conversationId, question: "原目录", created: 1, updated: 1,
    result: { message: "〔1〕", workspaceDiscoveries, answerNotes: { ...fixture("", "").result.answerNotes!,
      references: [ref], webSources: [], searches: [] } } };
  const receiptVersion = "a".repeat(64);
  const version = digest(["catalogue-read-v1", id, turnId, conversationId, record.question, record.result.message,
    receiptVersion, [ref], workspaceDiscoveries]);
  return { ...record, catalogueRead: { operationId: opId, batchId, receiptVersion, version } };
}

test("only the current shared4 legacy-read proof enables old directory detail without an anchor or excerpt", async () => {
  const { parseResearchRecord } = await import("../domain/runtime-client");
  const legacy = legacyCatalogue();
  const record = await parseResearchRecord(Response.json(legacy), id);
  const key = savedReferenceKey(record, 1);
  assert.ok(key);
  const html = await renderOpened(record, key);
  assert.match(html, /已核的旧目录说明/);
  assert.doesNotMatch(html, /另一来源的同网址已读正文/);
  assert.equal(projectedObjects(record), undefined);
  for (const changed of [
    { ...legacy, catalogueRead: undefined },
    { ...legacy, catalogueRead: { ...legacy.catalogueRead, receiptVersion: "b".repeat(64) } },
    { ...legacy, result: { ...legacy.result, answerProjectionInvalid: true as const } },
    { ...legacy, result: { ...legacy.result, answerNotes: { ...legacy.result.answerNotes!, webSources: [unrelatedPage] } } },
  ]) {
    const checked = await parseResearchRecord(Response.json(changed), id);
    assert.equal(savedReferenceKey(checked, 1), undefined);
    assert.doesNotMatch(await renderOpened(checked, key), /已核的旧目录说明|来源原页|另一来源/);
  }
});
