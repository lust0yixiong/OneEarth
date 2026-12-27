import {grant,accessFixture} from "./fixtures/service-grants";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import http from "node:http";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { coveragePublication } from "./coverage-publication";
import type { PaperMapEntry } from "./paper-projection-contract";
import {
  isLoopbackPeer,
  normalizePaperPath,
  paperInternalBodyLimit,
  paperInternalMaxNormalizeItems,
  paperInternalRouter,
  questionAnchorsPath,
} from "./paper-internal";
import {
  GDR284_DS_KEY,
  questionMapMember,
  questionSpatialAnchors,
  questionSpatialAnchorsForPublished,
} from "./question-spatial-anchors";
import { normalizePaperSpace } from "./spatial-paper-normalize";
import {
  assertionDataset,
  datasetWindow,
  normalizePaperSpace as geometryNormalizePaperSpace,
  owningSpatial,
} from "./spatial-dataset-geometry";
import type { AssertionDatasetRow, OfficialAssertionMetadata } from "./assertion-postgres";

const idA = "earthnano:" + "a".repeat(64);
const idB = "earthnano:" + "b".repeat(64);
const idC = "earthnano:" + "c".repeat(64);

function entry(overrides: Partial<PaperMapEntry> & Pick<PaperMapEntry, "id" | "dsKey">): PaperMapEntry {
  return {
    title: "fixture",
    type: "fixture",
    source: "fixture",
    points: [[10, 20]],
    profile: { role: "data", spatial: "coverage", coverage: "fixture" },
    published: true,
    ...overrides,
  };
}

function activate(publication: ReturnType<typeof coveragePublication>, generation: string, revision: string, entries: PaperMapEntry[]) {
  const head = {
    generation, revision,
    publishedCount: entries.filter(row => row.published).length,
    versionCount: entries.length,
  };
  publication.activate({ ...head, entries });
  publication.recordVerified(head, false);
  return head;
}

const fixtureAuth=new Map<number,{normalize:string;anchors:string}>();
async function startApp(publication: ReturnType<typeof coveragePublication>) {
  const app = express();
  app.use(paperInternalRouter(publication));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const normalize=grant("normalize",address.port,"discovery"),anchors=grant("anchors",address.port);
  accessFixture("spatial",normalize,anchors);
  fixtureAuth.set(address.port,{normalize:normalize.token,anchors:anchors.token});
  return {
    port: address.port,
    async close() {
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    },
  };
}

interface RawResponse { status: number; headers: http.IncomingHttpHeaders; body: string }

function request(port: number, path: string, options: {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
} = {}): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: "127.0.0.1", port, path,
      method: options.method ?? "POST",
      headers: {authorization:"Bearer "+fixtureAuth.get(port)![path.includes("normalize")?"normalize":"anchors"],...options.headers},
    }, res => {
      const chunks: Buffer[] = [];
      res.on("data", chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      res.on("end", () => resolve({
        status: res.statusCode ?? 0,
        headers: res.headers,
        body: Buffer.concat(chunks).toString("utf8"),
      }));
    });
    req.on("error", reject);
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

const jsonHeaders = (extra: Record<string, string> = {}) => ({
  "content-type": "application/json", ...extra,
});

test("normalizePaperSpace preserves all baseline DataCite examples and module re-exports", () => {
  assert.equal(geometryNormalizePaperSpace, normalizePaperSpace);
  const a = normalizePaperSpace({
    values: [{
      value: {
        raw_kind: "geoLocations",
        places: ["Alaska"],
        points: [["69.251", "-53.51"], [null, 20], ["", 2], [130, 40], [10, 200]],
      },
    }],
  });
  assert.deepEqual(a.points, [[-53.51, 69.251]]);
  assert.equal(a.area, undefined);
  assert.equal(a.coverage, "1 个官方坐标 · Alaska");
  assert.equal(a.world, false);
  assert.equal(a.broad, false);

  const b = normalizePaperSpace({ values: [{ value: { raw_kind: "geoLocations", bbox: ["110", "40", "130", "55"] } }] });
  assert.equal(b.area?.type, "MultiPolygon");
  assert.deepEqual(b.area?.bbox, [110, 40, 130, 55]);
  assert.equal(b.coverage, "官方边界框（西、南、东、北）110, 40, 130, 55");
  assert.equal(b.world, false);
  assert.equal(b.broad, false);

  const c = normalizePaperSpace({ values: [{ value: { bbox: [-180, -90, 180, 90] } }] });
  assert.equal(c.area, undefined);
  assert.equal(c.coverage, "官方元数据标注全球范围");
  assert.equal(c.world, true);
  assert.equal(c.broad, true);

  const d = normalizePaperSpace({ values: [{ value: { bbox: [-180, -90, 180, -60] } }] });
  assert.equal(d.area?.type, "MultiPolygon");
  assert.deepEqual(d.area?.bbox, [-180, -90, 180, -60]);
  assert.equal(d.coverage, "官方边界框（西、南、东、北）-180, -90, 180, -60");
  assert.equal(d.world, false);
  assert.equal(d.broad, true);

  const e = normalizePaperSpace({ values: [{ value: { bbox: [130, 40, 110, 55] } }] });
  assert.deepEqual(e.points, []);
  assert.equal(e.area, undefined);
  assert.equal(e.coverage, "官方元数据未提供可定位范围");
  assert.equal(e.world, false);
  assert.equal(e.broad, false);

  const f = normalizePaperSpace({
    places: [],
    values: [
      {
        value: {
          raw_kind: "other",
          points: [[10, 20]],
          bbox: [0, 0, 10, 10],
          places: [],
        },
      },
      { value: { bbox: [-10, -10, 0, 0] } },
    ],
  });
  assert.deepEqual(f.points, []);
  assert.equal(f.area?.type, "MultiPolygon");
  assert.equal(f.area?.coordinates.length, 2);
  assert.equal(f.coverage, "官方边界框（西、南、东、北）0, 0, 10, 10 · 官方边界框（西、南、东、北）-10, -10, 0, 0");

  const g = normalizePaperSpace({ values: [{ value: { places: ["Alaska"] } }] });
  assert.deepEqual(g.points, []);
  assert.equal(g.area, undefined);
  assert.equal(g.coverage, "Alaska");
  const fWithLabel = normalizePaperSpace({
    values: [
      { value: { raw_kind: "other", points: [[10, 20]], bbox: [0, 0, 10, 10] } },
      { value: { bbox: [-10, -10, 0, 0], places: ["X"] } },
    ],
  });
  assert.equal(fWithLabel.coverage, "官方边界框（西、南、东、北）0, 0, 10, 10 · 官方边界框（西、南、东、北）-10, -10, 0, 0 · X");
});

test("migrated geometry module keeps baseline assertionDataset, owningSpatial and datasetWindow semantics", () => {
  const row: AssertionDatasetRow = {
    ds_key: "doi:10.test/dataset", title: "A dataset", version: "v2", publisher: "Publisher", abstract: "Data description",
    extent_geographic_bbox: [120, 30, 122, 32], extent_temporalelement: "2013-06-01/2021-09-30",
    online_resources: [], paper_id: "paper-1", paper_doi: "10.test/paper", n_papers: 2,
    dataset_id: "D1", usage_paper_id: "paper-1", paper_title: "Scientific study", role_function: "Observed variable",
    variables: "temperature", study_context: "A study in Alaska",
    questions: [{ paperId: "paper-1", rqId: "RQ1", datasetId: "D1", paperTitle: "Scientific study", question: "How does it change?" }],
    official: [],
  };
  const mapped = assertionDataset(row);
  assert.ok(mapped.record);
  assert.equal(mapped.record.assertionCatalogKind, "metadata-with-usage");
  assert.equal(mapped.record.need.profile?.area?.bbox?.join(","), "120,30,122,32");
  assert.deepEqual(mapped.record.need.profile?.years, [2013, 2021]);
  assert.deepEqual(mapped.record.need.profile?.utcWindow, [Date.UTC(2013, 5, 1), Date.UTC(2021, 9, 1)]);
  assert.equal(mapped.record.need.profile?.coverage, "数据集元数据范围 120, 30, 122, 32 · 覆盖时段 2013-06-01/2021-09-30");
  assert.deepEqual(mapped.record.researchQuestions, row.questions);
  assert.equal(mapped.record.need.tabs.some(tab => tab.label.includes("研究问题")), true);

  const standalone = assertionDataset({ ...row, usage_paper_id: null }).record!;
  assert.equal(standalone.assertionCatalogKind, "metadata-only");
  assert.equal(standalone.papers, 0);
  assert.equal(standalone.paperTitle, "");
  assert.deepEqual(standalone.researchQuestions, []);
  assert.ok(standalone.need.tabs.every(tab => tab.label !== "论文用法（本页）"));

  const source: OfficialAssertionMetadata = {
    source: "repository-a", title: "Original metadata title", version: "V1", publisher: "Research archive",
    year: 2025, landing: "https://example.org/catalogue",
    spatial: JSON.stringify([{ raw_kind: "geoLocations", points: [[45, 110]] }]),
    temporal: JSON.stringify([{ date_type: "Collected", begin: "2022", end: "2022" }]),
  };
  const sourceB: OfficialAssertionMetadata = {
    ...source, source: "repository-b", title: "Alternate wording", version: "V2",
    landing: "https://example.org/archive?signature=private",
    spatial: JSON.stringify([{ raw_kind: "geoLocations", points: [[45, 111]] }]),
    temporal: JSON.stringify([{ date_type: "Collected", begin: "2023", end: "2023" }]),
  };
  const raw = {
    ...row, rich_metadata: false, title: null, abstract: null, version: null, publisher: null,
    usage_paper_id: null, dataset_id: null, extent_geographic_bbox: null, extent_temporalelement: null,
    official: [sourceB, source, sourceB],
  };
  const result = assertionDataset(raw);
  assert.ok(result.record);
  assert.equal(result.record.need.product, source.title);
  assert.deepEqual(result.record.points, []);
  assert.equal(result.record.need.profile?.utcWindow, undefined);
  assert.ok(result.issues.includes("不同来源的空间范围不一致，分别保留声明，未合并为覆盖范围"));
  assert.ok(result.issues.includes("不同来源的时间覆盖声明不一致，分别保留声明，未合并为覆盖时段"));
  const notes = result.record.need.tabs.find(tab => tab.label === "断言源元数据（各来源原字段）")!;
  assert.deepEqual(notes.rows?.map(cells => [cells[0], cells[3]]), [["repository-a", "V1"], ["repository-b", "V2"]]);
  assert.doesNotMatch(JSON.stringify(notes), /signature=private/);
  assert.equal(assertionDataset({ ...raw, official: [sourceB, source] }).record?.id, result.record.id);

  const timing = assertionDataset({ ...raw, official: [source] }).record!;
  assert.deepEqual(timing.need.profile?.years, [2022, 2022]);
  assert.deepEqual(timing.points, [[110, 45]]);

  const conflicting = assertionDataset({
    ...row,
    extent_geographic_bbox: [17.9696, -89.7048, 46.2339, -66.7987],
    official: [{ source: "datacite", spatial: JSON.stringify([{ raw_kind: "geoLocations", points: [[45.762439, -122.330317]] }]), temporal: null }],
  });
  assert.equal(conflicting.record?.need.profile?.area, undefined);
  assert.deepEqual(conflicting.record?.points, [[-122.330317, 45.762439]]);
  assert.ok(conflicting.issues.includes("数据集边界框与官方坐标不一致，保留官方坐标，边界框待核"));

  const invalidExtent = assertionDataset({ ...row, extent_geographic_bbox: [10, 20, 10, 30], official: [] });
  assert.ok(invalidExtent.issues.includes("数据集范围字段无效，未用于网格着色"));
  assert.equal(invalidExtent.record?.need.profile?.area, undefined);

  assert.equal(datasetWindow("2025-01-28", [{ source: "datacite", spatial: null, temporal: JSON.stringify([{ begin: "2025-01-28", date_type: "Issued" }]) }]), undefined);
  assert.equal(datasetWindow("2021-09-30/2013-06-01", []), undefined);
  assert.equal(datasetWindow("2025-02-30", []), undefined);
  assert.deepEqual(datasetWindow("2021-03-01T00:00:00Z/2021-03-01T01:00:00Z", []), [Date.UTC(2021, 2, 1), Date.UTC(2021, 2, 1, 1) + 1]);

  const longCoverage = "https://example.org/data?token=secret " + "a".repeat(1100);
  const longSource: OfficialAssertionMetadata = {
    source: "s", spatial: JSON.stringify([{ raw_kind: "geoLocations", places: [longCoverage], points: [[10, 20]] }]), temporal: null,
  };
  const longIssues: string[] = [];
  const longSpatial = owningSpatial([longSource], longIssues);
  const rawCoverage = normalizePaperSpace({ values: [{ value: { raw_kind: "geoLocations", places: [longCoverage], points: [[10, 20]] } }] }).coverage;
  assert.equal(longIssues.length, 0);
  assert.ok(longSpatial.coverage.startsWith("1 个官方坐标 · [未展示受限地址] "));
  assert.ok(longSpatial.coverage.endsWith("…（有界摘录；源字段 SHA-256 " + createHash("sha256").update(rawCoverage).digest("hex") + "）"));
  assert.doesNotMatch(longSpatial.coverage, /token=secret/);

  const manyPoints = Array.from({ length: 1001 }, (_, index) => [(index - 500) / 10, 10] as [number, number]);
  const overflowIssues: string[] = [];
  const overflow = owningSpatial([{ source: "s", spatial: JSON.stringify([{ raw_kind: "geoLocations", points: manyPoints }]), temporal: null }], overflowIssues);
  assert.deepEqual(overflow.points, []);
  assert.deepEqual(overflowIssues, ["源空间字段超出目录几何上限，保留来源字段的有界摘录"]);
});

test("datasetWindow, owningSpatial and normalizePaperSpace are sync pure exports", () => {
  assert.equal(typeof assertionDataset, "function");
  assert.equal(typeof datasetWindow, "function");
  assert.equal(typeof owningSpatial, "function");
  assert.equal(typeof normalizePaperSpace, "function");
  assert.equal(normalizePaperSpace({ values: [] }).coverage, "官方元数据未提供可定位范围");
});

test("normalize endpoint enforces shell limits and returns exact batch shapes without state", async t => {
  const publication = coveragePublication();
  const app = await startApp(publication);
  t.after(() => app.close());

  const ok = await request(app.port, normalizePaperPath, {
    headers: jsonHeaders(),
    body: JSON.stringify({
      items: [
        { spatial: { values: [] } },
        { spatial: null },
        { spatial: { values: [{ value: { raw_kind: "geoLocations", places: ["Alaska"], points: [["69.251", "-53.51"]] } }] } },
        { spatial: { values: [{ value: { bbox: [0, 0, 10, 10] } }] } },
      ],
    }),
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers["cache-control"], "no-store");
  assert.match(String(ok.headers["content-type"]), /^application\/json; charset=utf-8/i);
  const payload = JSON.parse(ok.body);
  assert.deepEqual(payload.items.map((item: Record<string, unknown>) => Object.keys(item)), [
    ["points", "coverage", "world", "broad"],
    ["points", "coverage", "world", "broad"],
    ["points", "coverage", "world", "broad"],
    ["points", "area", "coverage", "world", "broad"],
  ]);
  assert.equal("area" in payload.items[0], false);
  assert.equal("area" in payload.items[1], false);
  assert.deepEqual(payload.items[2].points, [[-53.51, 69.251]]);
  assert.equal(payload.items[3].area.type, "MultiPolygon");

  const empty = await request(app.port, normalizePaperPath, { headers: jsonHeaders(), body: JSON.stringify({ items: [] }) });
  assert.equal(empty.status, 200);
  assert.deepEqual(JSON.parse(empty.body), { items: [] });

  const cases: { name: string; options: Parameters<typeof request>[2]; status: number; code?: string }[] = [
    { name: "missing content-type", options: { body: JSON.stringify({ items: [] }) }, status: 400, code: "bad_request" },
    { name: "wrong content-type", options: { headers: { "content-type": "text/plain" }, body: JSON.stringify({ items: [] }) }, status: 400, code: "bad_request" },
    { name: "malformed json", options: { headers: jsonHeaders(), body: "{" }, status: 400, code: "bad_request" },
    { name: "missing items", options: { headers: jsonHeaders(), body: "{}" }, status: 400, code: "bad_request" },
    { name: "extra top key", options: { headers: jsonHeaders(), body: JSON.stringify({ items: [], head: {} }) }, status: 400, code: "bad_request" },
    { name: "missing spatial", options: { headers: jsonHeaders(), body: JSON.stringify({ items: [{}] }) }, status: 400, code: "bad_request" },
    { name: "extra item key", options: { headers: jsonHeaders(), body: JSON.stringify({ items: [{ spatial: null, extra: 1 }] }) }, status: 400, code: "bad_request" },
    { name: "too many items", options: { headers: jsonHeaders(), body: JSON.stringify({ items: Array.from({ length: paperInternalMaxNormalizeItems + 1 }, () => ({ spatial: null })) }) }, status: 400, code: "bad_request" },
    { name: "get", options: { method: "GET", headers: jsonHeaders() }, status: 405, code: "method_not_allowed" },
    { name: "proxy header", options: { headers: jsonHeaders({ "x-forwarded-for": "127.0.0.1" }), body: JSON.stringify({ items: [] }) }, status: 403, code: "forbidden" },
    { name: "forwarded header", options: { headers: jsonHeaders({ forwarded: "for=127.0.0.1" }), body: JSON.stringify({ items: [] }) }, status: 403, code: "forbidden" },
    { name: "wrong host", options: { headers: jsonHeaders({ host: "evil.example:" + app.port }), body: JSON.stringify({ items: [] }) }, status: 403, code: "forbidden" },
    { name: "missing host port", options: { headers: jsonHeaders({ host: "localhost" }), body: JSON.stringify({ items: [] }) }, status: 403, code: "forbidden" },
    { name: "trailing slash", options: { headers: jsonHeaders(), body: JSON.stringify({ items: [] }) }, status: 404, code: "not_found" },
    { name: "query string", options: { headers: jsonHeaders(), body: JSON.stringify({ items: [] }) }, status: 404, code: "not_found" },
  ];
  for (const entryCase of cases) {
    const path = entryCase.name === "trailing slash" ? normalizePaperPath + "/"
      : entryCase.name === "query string" ? normalizePaperPath + "?x=1" : normalizePaperPath;
    const reply = await request(app.port, path, entryCase.options);
    assert.equal(reply.status, entryCase.status, entryCase.name);
    assert.equal(reply.headers["cache-control"], "no-store", entryCase.name);
    const parsed = JSON.parse(reply.body);
    assert.equal(parsed.error.code, entryCase.code, entryCase.name);
    assert.equal(typeof parsed.error.message, "string", entryCase.name);
    if (entryCase.status === 405) assert.equal(reply.headers.allow, "POST");
  }

  const hugeContentLength = await request(app.port, normalizePaperPath, {
    headers: jsonHeaders({ "content-length": String(paperInternalBodyLimit + 1) }),
    body: Buffer.alloc(paperInternalBodyLimit + 1, 0x20),
  });
  assert.equal(hugeContentLength.status, 413);
  assert.equal(JSON.parse(hugeContentLength.body).error.code, "payload_too_large");

  const unknown = await request(app.port, "/internal/paper/dataset-spatial", {
    headers: jsonHeaders(), body: JSON.stringify({ items: [] }),
  });
  assert.equal(unknown.status, 404);
  assert.equal(JSON.parse(unknown.body).error.code, "not_found");
});

test("question-anchors uses one fresh same-generation published snapshot and rejects stale heads", async t => {
  const publication = coveragePublication();
  const app = await startApp(publication);
  t.after(() => app.close());

  const entryA = entry({ id: idA, dsKey: "ds-a", points: [[10, 20], [30, 40]] });
  const entryB = entry({ id: idB, dsKey: "ds-b", points: [[-50, 10]] });
  const history = entry({ id: idC, dsKey: "ds-history", points: [[0, 0]], published: false });
  const head1 = activate(publication, "generation-1", "revision-1", [entryA, entryB, history]);

  const body = {
    head: { generation: head1.generation, revision: head1.revision },
    questions: [
      { questionKey: "q1", members: [{ dsKey: "ds-a", id: idA }] },
      { questionKey: "q2", members: [{ dsKey: "ds-a", id: idB }] },
      { questionKey: "q3", members: [{ dsKey: "ds-history", id: idC }] },
      { questionKey: "q4", members: [] },
      { questionKey: "q5", members: [{ dsKey: "ds-b", id: idB }, { dsKey: "ds-a", id: idA }] },
    ],
  };
  const ok = await request(app.port, questionAnchorsPath, { headers: jsonHeaders(), body: JSON.stringify(body) });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers["cache-control"], "no-store");
  assert.match(String(ok.headers["content-type"]), /^application\/json; charset=utf-8/i);
  const parsed = JSON.parse(ok.body);
  assert.deepEqual(Object.keys(parsed), ["head", "questions"]);
  assert.deepEqual(parsed.head, { generation: head1.generation, revision: head1.revision });
  assert.deepEqual(parsed.questions.map((question: { questionKey: string }) => question.questionKey), ["q1", "q2", "q3", "q4", "q5"]);
  assert.equal(parsed.questions[1].anchors.length, 0);
  assert.equal(parsed.questions[2].anchors.length, 0);
  assert.equal(parsed.questions[3].anchors.length, 0);
  const q1 = parsed.questions[0].anchors;
  assert.ok(q1.length >= 1 && q1.length <= 8);
  for (const anchor of q1) {
    assert.deepEqual(Object.keys(anchor), ["point", "kind", "group"]);
    assert.equal(anchor.kind, "point");
    assert.ok(anchor.group >= 0 && anchor.group <= 7);
    assert.ok(Array.isArray(anchor.point) && anchor.point.length === 2);
  }
  const q5 = parsed.questions[4].anchors;
  assert.ok(q5.some((anchor: { point: [number, number] }) => anchor.point[0] === -50 && anchor.point[1] === 10));
  assert.ok(!/earthnano:/.test(ok.body));
  assert.ok(!/ds-a|ds-b/.test(JSON.stringify(parsed.questions.map((question: { anchors: unknown }) => question.anchors))));

  const mismatch = await request(app.port, questionAnchorsPath, {
    headers: jsonHeaders(),
    body: JSON.stringify({ ...body, head: { generation: "generation-1", revision: "revision-old" } }),
  });
  assert.equal(mismatch.status, 409);
  assert.equal(JSON.parse(mismatch.body).error.code, "head_mismatch");

  const anchoredHead1 = JSON.parse(ok.body);
  const entryA2 = entry({ id: idA, dsKey: "ds-a", points: [[-70, 5]] });
  const head2 = activate(publication, "generation-2", "revision-2", [entryA2, entryB, history]);
  const stale = await request(app.port, questionAnchorsPath, { headers: jsonHeaders(), body: JSON.stringify(body) });
  assert.equal(stale.status, 409);
  assert.equal(JSON.parse(stale.body).error.code, "head_mismatch");

  const fresh = await request(app.port, questionAnchorsPath, {
    headers: jsonHeaders(),
    body: JSON.stringify({ head: { generation: head2.generation, revision: head2.revision }, questions: body.questions }),
  });
  assert.equal(fresh.status, 200);
  const freshParsed = JSON.parse(fresh.body);
  assert.notDeepEqual(freshParsed, anchoredHead1);
  assert.ok(freshParsed.questions[0].anchors.some((anchor: { point: [number, number] }) => anchor.point[0] === -70 && anchor.point[1] === 5));

  const malformed: { body: unknown; name: string }[] = [
    { name: "missing head", body: { questions: [] } },
    { name: "extra top", body: { head: { generation: "g", revision: "r" }, questions: [], extra: 1 } },
    { name: "bad head", body: { head: { generation: "", revision: "r" }, questions: [] } },
    { name: "head extra", body: { head: { generation: "g", revision: "r", x: 1 }, questions: [] } },
    { name: "questions not array", body: { head: { generation: "g", revision: "r" }, questions: {} } },
    { name: "duplicate questionKey", body: { head: { generation: "g", revision: "r" }, questions: [{ questionKey: "q", members: [] }, { questionKey: "q", members: [] }] } },
    { name: "question extra key", body: { head: { generation: "g", revision: "r" }, questions: [{ questionKey: "q", members: [], extra: 1 }] } },
    { name: "member extra key", body: { head: { generation: "g", revision: "r" }, questions: [{ questionKey: "q", members: [{ dsKey: "ds", id: "id", extra: 1 }] }] } },
    { name: "member malformed", body: { head: { generation: "g", revision: "r" }, questions: [{ questionKey: "q", members: [{ dsKey: "ds" }] }] } },
    { name: "blank questionKey", body: { head: { generation: "g", revision: "r" }, questions: [{ questionKey: " ", members: [] }] } },
  ];
  for (const item of malformed) {
    const reply = await request(app.port, questionAnchorsPath, { headers: jsonHeaders(), body: JSON.stringify(item.body) });
    assert.equal(reply.status, 400, item.name);
    assert.equal(JSON.parse(reply.body).error.code, "bad_request", item.name);
  }

  const noType = await request(app.port, questionAnchorsPath, { body: JSON.stringify(body) });
  assert.equal(noType.status, 400);
  assert.equal(JSON.parse(noType.body).error.code, "bad_request");
  const get = await request(app.port, questionAnchorsPath, { method: "GET", headers: jsonHeaders() });
  assert.equal(get.status, 405);
  assert.equal(get.headers.allow, "POST");
  const proxied = await request(app.port, questionAnchorsPath, { headers: jsonHeaders({ "x-real-ip": "127.0.0.1" }), body: JSON.stringify(body) });
  assert.equal(proxied.status, 403);
  assert.equal(JSON.parse(proxied.body).error.code, "forbidden");
});

test("question-anchors returns 503 unless the publication head is freshly verified", async t => {
  const publication = coveragePublication();
  const app = await startApp(publication);
  t.after(() => app.close());

  const body = JSON.stringify({
    head: { generation: "generation-1", revision: "revision-1" },
    questions: [{ questionKey: "q", members: [] }],
  });
  const cold = await request(app.port, questionAnchorsPath, { headers: jsonHeaders(), body });
  assert.equal(cold.status, 503);
  assert.equal(JSON.parse(cold.body).error.code, "publication_unavailable");

  const entryA = entry({ id: idA, dsKey: "ds-a", points: [[10, 20]] });
  const head = {
    generation: "generation-1", revision: "revision-1", publishedCount: 1, versionCount: 1,
  };
  publication.activate({ ...head, entries: [entryA] });
  const unverified = await request(app.port, questionAnchorsPath, { headers: jsonHeaders(), body });
  assert.equal(unverified.status, 503);
  assert.equal(JSON.parse(unverified.body).error.code, "publication_unavailable");

  publication.recordVerified(head, false);
  const verified = await request(app.port, questionAnchorsPath, { headers: jsonHeaders(), body });
  assert.equal(verified.status, 200);

  publication.recordSyncFailure({
    code: "DISCOVERY_UNREACHABLE", stage: "head", observedHead: null,
  });
  const failed = await request(app.port, questionAnchorsPath, { headers: jsonHeaders(), body });
  assert.equal(failed.status, 503);
  assert.equal(JSON.parse(failed.body).error.code, "publication_unavailable");
});

test("GDR 284 disputed east-longitude point is quarantined without mutating records or leaking IDs", () => {
  const original = [[115, 43], [50, 10]];
  const record = {
    id: "earthnano:" + "d".repeat(64),
    dsKey: GDR284_DS_KEY,
    points: original,
    need: { profile: { role: "data" as const, spatial: "coverage" as const, coverage: "fixture", access: "", limitation: "" } },
  };
  const isolated = questionMapMember(record);
  assert.deepEqual(isolated.points, [[50, 10]]);
  assert.deepEqual(original, [[115, 43], [50, 10]]);
  assert.deepEqual(questionSpatialAnchors([record]).map(anchor => anchor.point), [[50, 10]]);

  const onlyBad = questionSpatialAnchors([{ ...record, points: [[115, 43]] }]);
  assert.deepEqual(onlyBad, []);

  const published = new Map([
    [GDR284_DS_KEY, { id: record.id, dsKey: GDR284_DS_KEY, points: [[115, 43]], profile: { role: "data", spatial: "coverage", coverage: "fixture", access: "", limitation: "" }, published: true }],
  ]);
  const response = questionSpatialAnchorsForPublished(
    { generation: "g", revision: "r" },
    published,
    [{ questionKey: "gdr", members: [{ dsKey: GDR284_DS_KEY, id: record.id }] }],
  );
  assert.deepEqual(response, { head: { generation: "g", revision: "r" }, questions: [{ questionKey: "gdr", anchors: [] }] });
});

test("anchor selection keeps deterministic groups, at most eight points and valid point-only shape", () => {
  assert.equal(isLoopbackPeer("127.0.0.1"), true);
  assert.equal(isLoopbackPeer("::1"), true);
  assert.equal(isLoopbackPeer("::ffff:127.0.0.1"), true);
  assert.equal(isLoopbackPeer("10.0.0.1"), false);
  const records = [
    { dsKey: "ds-1", id: idA, points: Array.from({ length: 12 }, (_, index) => [index * 5 - 30, 10]) },
    { dsKey: "ds-2", id: idB, points: [[100, -20]] },
  ];
  const anchors = questionSpatialAnchors(records);
  assert.ok(anchors.length > 0 && anchors.length <= 8);
  assert.equal(new Set(anchors.map(anchor => anchor.group)).size <= 2, true);
  assert.ok(anchors.every(anchor => anchor.kind === "point"));
  assert.deepEqual(questionSpatialAnchors(records), anchors);
});
