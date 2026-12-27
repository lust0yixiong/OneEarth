import {grant,accessFixture} from "./fixtures/service-grants";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  createQuestionAnchorsClient,
  publicQuestionIndex,
  questionAnchorsPath,
  type QuestionAnchorsRequest,
} from "./public-question-index";
import type { PaperRecord } from "../src/domain/paper-record";

const headA = { generation: "gen-1", revision: "rev-1", publishedCount: 1, versionCount: 1 };
const headB = { generation: "gen-1", revision: "rev-2", publishedCount: 1, versionCount: 1 };
const paperHex = "a".repeat(64);
const paperId = "earthnano:" + paperHex;
const dsKey = "doi:10.9999/fixture-dataset";
const questionKey = "question.v1:earthnano:p1:RQ1";

function fixtureRecord(): PaperRecord {
  return {
    id: paperId,
    dsKey,
    papers: 1,
    paperTitle: "Fixture paper",
    studyContext: "",
    points: [[120, 30]],
    researchQuestions: [{
      paperId: "p1",
      rqId: "RQ1",
      datasetId: "D1",
      paperTitle: "Fixture paper",
      question: "Fixture question",
    }],
    need: {
      name: "Dataset",
      product: "Readable Dataset One",
      type: "Dataset",
      source: "文献资料",
      status: "verified",
      detail: "fixture",
      url: "https://doi.org/10.9999/fixture-dataset",
      profile: {
        role: "data",
        spatial: "coverage",
        coverage: "fixture",
        access: "public",
        limitation: "",
      },
      tabs: [{
        kind: "table",
        label: "论文用法（本页）",
        rows: [["fixture", "", "", "", "Fixture paper", "D1"]],
      }],
    },
  } as PaperRecord;
}

type Mode = {
  head: typeof headA;
  record: PaperRecord;
  watermark: Record<string, unknown>;
  anchorPoint: [number, number];
  anchorsStatus?: number;
  anchorsDeferred?: { promise: Promise<void>; resolve: () => void };
  healthDown?: boolean;
  onAnchorsRequest?: (body: QuestionAnchorsRequest) => void;
  onList?: () => void;
};

function setup(mode: Mode) {
  const calls: { path: string; kind?: string; body?: QuestionAnchorsRequest }[] = [];
  const previous = {
    fetch: globalThis.fetch,
    discovery: process.env.ONEEARTH_DISCOVERY_URL,
    spatial: process.env.ONEEARTH_SPATIAL_URL,
    grants: process.env.ONEEARTH_PUBLIC_QUESTION_GRANTS,
  };
  process.env.ONEEARTH_DISCOVERY_URL = "http://127.0.0.1:5275";
  process.env.ONEEARTH_SPATIAL_URL = "http://127.0.0.1:5476";
  const responseJson = (value: unknown, headers: Record<string, string> = {}, status = 200) =>
    new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
  const a2a = (data: unknown) => new Response(JSON.stringify({
    message: { role: "ROLE_AGENT", messageId: "message-1", contextId: "context-1", parts: [{ data }] },
  }), { status: 200, headers: { "content-type": "application/a2a+json" } });
  const health = () => responseJson({
    status: "ok",
    service: "spatial",
    paperProjection: {
      generation: mode.head.generation,
      revision: mode.head.revision,
      publishedCount: mode.head.publishedCount,
      versionCount: mode.head.versionCount,
    },
    watermark: mode.watermark,
  }, { "x-oneearth-service": "spatial" });
  const anchors = (body: QuestionAnchorsRequest) => responseJson({
    head: body.head,
    questions: body.questions.map(question => ({
      questionKey: question.questionKey,
      anchors: [{ point: mode.anchorPoint, kind: "point", group: 0 }],
    })),
  }, { "x-oneearth-service": "spatial", "cache-control": "no-store" });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname === "/message:send") {
      const body = JSON.parse(String(init?.body));
      const data = body.message.parts[0].data;
      if (data.kind === "oneearth.paper.projection.query.v1") {
        calls.push({ path: url.pathname, kind: data.kind });
        return a2a({ kind: "oneearth.paper.projection.result.v1", value: { operation: "head", ...mode.head } });
      }
      if (data.kind === "oneearth.paper.query.v1") {
        calls.push({ path: url.pathname, kind: data.kind });
        mode.onList?.();
        return a2a({
          kind: "oneearth.paper.result.v1",
          operation: "list",
          value: {
            records: [mode.record],
            nextCursor: null,
            total: 1,
            cached: false,
            catalog: {
              generation: mode.head.generation,
              revision: mode.head.revision,
              complete: true,
            },
          },
        });
      }
      throw Error("unexpected A2A query");
    }
    if (url.pathname === "/api/health") {
      calls.push({ path: url.pathname });
      if (mode.healthDown) return new Response("unavailable", { status: 503 });
      return health();
    }
    if (url.pathname === questionAnchorsPath) {
      const body = JSON.parse(String(init?.body)) as QuestionAnchorsRequest;
      calls.push({ path: url.pathname, body });
      mode.onAnchorsRequest?.(body);
      if (mode.anchorsDeferred) await mode.anchorsDeferred.promise;
      if (mode.anchorsStatus && mode.anchorsStatus !== 200)
        return responseJson({ error: { code: "unavailable", message: "unavailable" } }, {}, mode.anchorsStatus);
      return anchors(body);
    }
    throw Error("unexpected network path " + url.pathname);
  }) as typeof fetch;
  return {
    calls,
    restore: () => {
      globalThis.fetch = previous.fetch;
      for (const [key, value] of [
        ["ONEEARTH_DISCOVERY_URL", previous.discovery],
        ["ONEEARTH_SPATIAL_URL", previous.spatial],
        ["ONEEARTH_PUBLIC_QUESTION_GRANTS", previous.grants],
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    },
  };
}

function watermark(coverageRevision = "c".repeat(64)): Record<string, unknown> {
  return {
    schema: "oneearth.spatial.paper-projection-watermark/1",
    version: 1,
    syncState: "current",
    lagKind: "none",
    freshness: "current",
    coverageRevision,
    local: { ...headA, committedAt: "2026-12-22T00:00:00.000Z" },
    upstream: { ...headA, observedAt: "2026-12-22T00:00:01.000Z" },
    upstreamReachable: true,
    inFlight: false,
    lastAttemptAt: "2026-12-22T00:00:02.000Z",
    lastVerifiedAt: "2026-12-22T00:00:03.000Z",
    lastSyncedAt: "2026-12-22T00:00:04.000Z",
    lastError: null,
    lastCheckedAt: "check-1",
    durationMs: 12,
  };
}

function grantsFile(records: unknown[] = []) {
  return JSON.stringify({
    catalog: { schema: "oneearth.question-membership.curated-catalog/1", records },
    prefixes: {},
  });
}

test("anchor request carries only exact same-generation dsKey+id and skips unlinked supplements", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "oneearth-114-grants-"));
  try {
    const supplementKey = "question.v1:earthnano:supp:RQ1";
    const file = path.join(dir, "grants.json");
    await writeFile(file, JSON.stringify({
      catalog: {
        schema: "oneearth.question-membership.curated-catalog/1",
        records: [{
          questionKey: supplementKey,
          questionVersion: "supp-version",
          title: "Supplement",
          paperId: "supp",
          rqId: "RQ1",
          taskSha256: "b".repeat(64),
          grants: [],
        }],
      },
      prefixes: { [supplementKey]: "d".repeat(64) },
    }));
    const mode: Mode = {
      head: headA,
      record: fixtureRecord(),
      watermark: watermark(),
      anchorPoint: [120, 30],
    };
    const env = setup(mode);
    try {
      process.env.ONEEARTH_PUBLIC_QUESTION_GRANTS = file;
      const index = publicQuestionIndex();
      const snapshot = await index.entriesSource(new AbortController().signal);
      assert.deepEqual(snapshot.head, { generation: headA.generation, revision: headA.revision });
      assert.equal(snapshot.entries.length, 2);
      const local = snapshot.entries.find(entry => entry.questionKey === questionKey)!;
      assert.deepEqual(local.anchors, [{ point: [120, 30], kind: "point", group: 0 }]);
      const requested = env.calls.filter(call => call.path === questionAnchorsPath);
      assert.equal(requested.length, 1);
      const body = requested[0].body!;
      assert.deepEqual(Object.keys(body).sort(), ["head", "questions"]);
      assert.deepEqual(body.head, { generation: headA.generation, revision: headA.revision });
      assert.equal(body.questions.length, 1);
      assert.equal(body.questions[0].questionKey, questionKey);
      assert.deepEqual(body.questions[0].members, [{ dsKey, id: paperId }]);
      assert.deepEqual(Object.keys(body.questions[0].members[0]).sort(), ["dsKey", "id"]);
      assert.equal("metrics" in body, false);
      assert.equal("title" in body.questions[0], false);
    } finally {
      env.restore();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("details metadata source does not wait for spatial health or anchors", async () => {
  const mode: Mode = {
    head: headA,
    record: fixtureRecord(),
    watermark: watermark(),
    anchorPoint: [120, 30],
  };
  const env = setup(mode);
  try {
    const index = publicQuestionIndex();
    const snapshot = await index.entriesSourceWithoutAnchors();
    assert.equal(snapshot.entries[0].questionKey, questionKey);
    assert.equal("anchors" in snapshot.entries[0], false);
    assert.equal(env.calls.some(call => call.path === "/api/health"), false);
    assert.equal(env.calls.some(call => call.path === questionAnchorsPath), false);
  } finally {
    env.restore();
  }
});

test("cache ignores volatile health fields but invalidates on semantic watermark change", async () => {
  const mode: Mode = {
    head: headA,
    record: fixtureRecord(),
    watermark: watermark(),
    anchorPoint: [120, 30],
  };
  const env = setup(mode);
  try {
    const index = publicQuestionIndex();
    const first = await index.entriesSource();
    assert.equal(env.calls.filter(call => call.path === questionAnchorsPath).length, 1);
    assert.deepEqual(first.entries[0].anchors, [{ point: [120, 30], kind: "point", group: 0 }]);
    mode.watermark = {
      ...mode.watermark,
      lastCheckedAt: "check-2",
      durationMs: 987,
      elapsedMs: 42,
      lastAttemptAt: "2026-12-22T00:00:10.000Z",
      lastVerifiedAt: "2026-12-22T00:00:11.000Z",
    };
    const second = await index.entriesSource();
    assert.equal(env.calls.filter(call => call.path === questionAnchorsPath).length, 1);
    assert.equal(second.revision, first.revision);
    assert.deepEqual(second.entries[0].anchors, first.entries[0].anchors);
    mode.watermark = watermark("e".repeat(64));
    mode.anchorPoint = [121, 31];
    const third = await index.entriesSource();
    assert.equal(env.calls.filter(call => call.path === questionAnchorsPath).length, 2);
    assert.notEqual(third.revision, first.revision);
    assert.deepEqual(third.entries[0].anchors, [{ point: [121, 31], kind: "point", group: 0 }]);
  } finally {
    env.restore();
  }
});

test("license raw content change invalidates base cache even with unchanged head", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "oneearth-114-license-"));
  try {
    const file = path.join(dir, "grants.json");
    const initial = grantsFile();
    await writeFile(file, initial);
    const mode: Mode = {
      head: headA,
      record: fixtureRecord(),
      watermark: watermark(),
      anchorPoint: [120, 30],
    };
    const env = setup(mode);
    try {
      process.env.ONEEARTH_PUBLIC_QUESTION_GRANTS = file;
      const index = publicQuestionIndex();
      const first = await index.entriesSource();
      const listCalls = () => env.calls.filter(call => call.kind === "oneearth.paper.query.v1").length;
      const anchorCalls = () => env.calls.filter(call => call.path === questionAnchorsPath).length;
      assert.equal(listCalls(), 1);
      assert.equal(anchorCalls(), 1);
      await writeFile(file, JSON.stringify(JSON.parse(initial), null, 2) + "\n");
      const second = await index.entriesSource();
      assert.equal(listCalls(), 2);
      assert.equal(anchorCalls(), 2);
      assert.notEqual(second.revision, first.revision);
    } finally {
      env.restore();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("head change during catalog read discards the old read and recovers on the new head", async () => {
  let changed = false;
  const mode: Mode = {
    head: headA,
    record: fixtureRecord(),
    watermark: watermark(),
    anchorPoint: [120, 30],
    onList: () => {
      if (!changed) {
        changed = true;
        mode.head = headB;
      }
    },
  };
  const env = setup(mode);
  try {
    const index = publicQuestionIndex();
    await assert.rejects(() => index.entriesSourceWithoutAnchors());
    const recovered = await index.entriesSourceWithoutAnchors();
    assert.equal(recovered.head.revision, headB.revision);
    assert.equal(recovered.entries[0].questionKey, questionKey);
  } finally {
    env.restore();
  }
});

test("head change during anchor hydration discards the old-generation result", async () => {
  let resolveHold!: () => void;
  const hold = new Promise<void>(resolve => { resolveHold = resolve; });
  const mode: Mode = {
    head: headA,
    record: fixtureRecord(),
    watermark: watermark(),
    anchorPoint: [120, 30],
    anchorsDeferred: { promise: hold, resolve: () => resolveHold() },
  };
  const env = setup(mode);
  try {
    const index = publicQuestionIndex();
    const pending = index.entriesSource();
    for (let attempts = 0; attempts < 100 && env.calls.filter(call => call.path === questionAnchorsPath).length === 0; attempts++) {
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.equal(env.calls.filter(call => call.path === questionAnchorsPath).length, 1);
    mode.head = headB;
    mode.anchorsDeferred = undefined;
    resolveHold();
    const snapshot = await pending;
    assert.equal(snapshot.head.revision, headB.revision);
    assert.deepEqual(snapshot.entries[0].anchors, [{ point: [120, 30], kind: "point", group: 0 }]);
    assert.equal(env.calls.filter(call => call.path === questionAnchorsPath).length, 2);
    assert.equal(snapshot.head.revision === headA.revision, false);
  } finally {
    env.restore();
  }
});

test("watermark change during anchor hydration discards stale anchors and recovers", async () => {
  let resolveHold!: () => void;
  const hold = new Promise<void>(resolve => { resolveHold = resolve; });
  const mode: Mode = {
    head: headA,
    record: fixtureRecord(),
    watermark: watermark(),
    anchorPoint: [120, 30],
    anchorsDeferred: { promise: hold, resolve: () => resolveHold() },
  };
  const env = setup(mode);
  try {
    const index = publicQuestionIndex();
    const pending = index.entriesSource();
    for (let attempts = 0; attempts < 100 && env.calls.filter(call => call.path === questionAnchorsPath).length === 0; attempts++) {
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    mode.watermark = watermark("f".repeat(64));
    mode.anchorsDeferred = undefined;
    mode.anchorPoint = [122, 32];
    resolveHold();
    const snapshot = await pending;
    assert.equal("anchors" in snapshot.entries[0], false);
    const recovered = await index.entriesSource();
    assert.deepEqual(recovered.entries[0].anchors, [{ point: [122, 32], kind: "point", group: 0 }]);
    assert.equal(env.calls.filter(call => call.path === questionAnchorsPath).length, 2);
  } finally {
    env.restore();
  }
});

test("spatial failure keeps fallback snapshot readable and recovers when health returns", async () => {
  const mode: Mode = {
    head: headA,
    record: fixtureRecord(),
    watermark: watermark(),
    anchorPoint: [120, 30],
    healthDown: true,
  };
  const env = setup(mode);
  try {
    const index = publicQuestionIndex();
    const fallback = await index.entriesSource();
    assert.equal(fallback.entries[0].questionKey, questionKey);
    assert.equal("anchors" in fallback.entries[0], false);
    assert.equal(env.calls.some(call => call.path === questionAnchorsPath), false);
    mode.healthDown = false;
    const recovered = await index.entriesSource();
    assert.deepEqual(recovered.entries[0].anchors, [{ point: [120, 30], kind: "point", group: 0 }]);
  } finally {
    env.restore();
  }
});

test("anchors client negative cache is short, variant-scoped and recovers", async () => {
  const previous = {
    spatial: process.env.ONEEARTH_SPATIAL_URL,
    fetch: globalThis.fetch,
  };
  process.env.ONEEARTH_SPATIAL_URL = "http://127.0.0.1:5476";
  let now = 1_000;
  let requests = 0;
  let fail = true;
  const request: QuestionAnchorsRequest = {
    head: { generation: "gen-1", revision: "rev-1" },
    questions: [{ questionKey, members: [{ dsKey, id: paperId }] }],
  };
  const fetchImpl = (async () => {
    requests++;
    const headers = {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-oneearth-service": "spatial",
    };
    if (fail) return new Response(JSON.stringify({ error: { code: "unavailable", message: "unavailable" } }), { status: 503, headers });
    return new Response(JSON.stringify({
      head: request.head,
      questions: [{ questionKey, anchors: [{ point: [120, 30], kind: "point", group: 0 }] }],
    }), { status: 200, headers });
  }) as typeof fetch;
  try {
    const client = createQuestionAnchorsClient({ fetchImpl, now: () => now });
    assert.equal(await client.fetch(request, undefined, { cacheVariant: "variant-1" }), undefined);
    assert.equal(requests, 1);
    assert.equal(await client.fetch(request, undefined, { cacheVariant: "variant-1" }), undefined);
    assert.equal(requests, 1);
    const changed = await client.fetch(request, undefined, { cacheVariant: "variant-2" });
    assert.equal(requests, 2);
    assert.equal(changed, undefined);
    fail = false;
    now += 15_001;
    const recovered = await client.fetch(request, undefined, { cacheVariant: "variant-1" });
    assert.ok(recovered);
    assert.equal(requests, 3);
    assert.deepEqual(recovered?.questions[0].anchors, [{ point: [120, 30], kind: "point", group: 0 }]);
  } finally {
    if (previous.spatial === undefined) delete process.env.ONEEARTH_SPATIAL_URL;
    else process.env.ONEEARTH_SPATIAL_URL = previous.spatial;
    globalThis.fetch = previous.fetch;
  }
});

test("missing or invalid configured license publication fails closed", async () => {
  const mode: Mode = {
    head: headA,
    record: fixtureRecord(),
    watermark: watermark(),
    anchorPoint: [120, 30],
  };
  const env = setup(mode);
  try {
    process.env.ONEEARTH_PUBLIC_QUESTION_GRANTS = "relative/grants.json";
    await assert.rejects(() => publicQuestionIndex().entriesSourceWithoutAnchors());
    process.env.ONEEARTH_PUBLIC_QUESTION_GRANTS = "/nonexistent/oneearth-114-grants.json";
    await assert.rejects(() => publicQuestionIndex().entriesSourceWithoutAnchors());
  } finally {
    env.restore();
  }
});

accessFixture("workbench",grant("index",5275,"workbench","discovery"),grant("head-only",5275,"workbench","discovery"),grant("anchors",5476));
