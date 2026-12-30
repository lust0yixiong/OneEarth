import assert from "node:assert/strict";
import test from "node:test";
import { readPublicHomeMaterials, rotatePublishedQuestions } from "./home-rotation";

const catalogue = { generation: "generation", revision: "publication" };
const reference = (n: number, anchor = true) => ({
  questionKey: `question.v1:earthnano:paper-${n}:RQ`, questionVersion: "version-1", title: `question ${n}`,
  catalogue, source: { namespace: "earthnano", revision: null, revisionState: "unknown" },
  label: "论文所列资料", editionLabel: "版次未核", verification: "paper_relation_only",
  ...(anchor && { anchors: [{ kind: "point", point: [10, 20], group: 0 }] }),
});
const page = (rows: ReturnType<typeof reference>[], total: number, nextCursor: string | null, revision = "pool-1") => ({
  questionReferences: rows, questionRotation: { revision, total, nextCursor },
});
const settings = (answer: ReturnType<typeof page>) => ({ ...answer, questions: ["legacy pool"], revision: "a".repeat(64) });

test("settings loads an anchored item from a short first page; pause and one signed cursor control advancement", async () => {
  const controller = new AbortController();
  const paths: string[] = [];
  const shown: string[] = [];
  let ticks = 0;
  const fetcher: typeof fetch = async input => {
    const path = String(input);
    paths.push(path);
    if (path === "/api/chat-home/rotation") return Response.json({}, { status: 400 });
    if (path === "/api/settings/chat-home") return Response.json(settings(page([reference(1)], 2, "cursor+1")));
    assert.equal(path, "/api/chat-home/rotation?cursor=cursor%2B1");
    return Response.json(page([reference(2)], 2, null));
  };
  assert.equal((await fetcher("/api/chat-home/rotation")).status, 400);
  paths.length = 0;
  await rotatePublishedQuestions({ catalogue, signal: controller.signal, fetcher,
    pause: async duration => { assert.equal(duration, 7500); ticks++; }, canAdvance: () => ticks > 2,
    publish: item => { if (item) shown.push(item.title); if (shown.length === 2) controller.abort(); } });
  assert.deepEqual(paths, ["/api/settings/chat-home", "/api/chat-home/rotation?cursor=cursor%2B1"]);
  assert.deepEqual(shown, ["question 1", "question 2"]);
  assert.equal(ticks, 3);
});

test("unanchored entries are skipped; a 409 clears the whole prior rotation before a new settings request", async () => {
  const controller = new AbortController();
  let starts = 0;
  const shown: unknown[] = [];
  await rotatePublishedQuestions({ catalogue, signal: controller.signal, pause: async () => {}, canAdvance: () => true,
    publish: item => shown.push(item?.title),
    fetcher: async input => {
      const path = String(input);
      if (path === "/api/settings/chat-home") {
        starts++;
        return Response.json(settings(starts === 1 ? page([reference(1, false)], 3, "first") : page([reference(4)], 1, null, "new")));
      }
      if (path.endsWith("=first")) return Response.json(page([reference(2)], 3, "old"));
      assert.match(path, /=old$/);
      return Response.json(null, { status: 409 });
    } });
  assert.deepEqual(shown, ["question 2", undefined, "question 4"]);
  assert.equal(starts, 2);
});

test("failed, conflicting, looping and canceled pages cannot populate the old rotation", async () => {
  for (const flavor of ["503", "catalogue", "repeat", "abort", "missing"] as const) {
    const controller = new AbortController();
    const shown: unknown[] = [];
    const queries: string[] = [];
    await rotatePublishedQuestions({ catalogue, signal: controller.signal, pause: async () => {}, canAdvance: () => true,
      publish: item => shown.push(item?.title), fetcher: async input => {
        const path = String(input);
        queries.push(path);
        if (queries.length === 1) return Response.json(flavor === "missing" ? { questions: ["legacy"], revision: "a".repeat(64) } :
          settings(page([reference(1)], 3, "once")));
        if (flavor === "503") return Response.json(null, { status: 503 });
        if (flavor === "abort") controller.abort();
        return Response.json(page([{ ...reference(2), catalogue: flavor === "catalogue" ? { ...catalogue, revision: "other" } : catalogue }],
          3, flavor === "repeat" ? "once" : "again"));
      } });
    assert.deepEqual(shown, flavor === "missing" ? [undefined] : flavor === "abort" ? ["question 1"] : ["question 1", undefined]);
    assert.equal(queries.length, flavor === "missing" ? 1 : 2);
  }
});

test("public materials keep unknown counts and reject false inventory claims", async () => {
  const item = reference(1);
  const selected = { ...item, anchors: undefined };
  const material = { questionKey: selected.questionKey, questionVersion: selected.questionVersion, catalogue, source: selected.source,
    complete: false, members: [], counts: { materials: null, locatedMaterials: null, cells: null },
    paperListedMaterials: [{ name: "paper-listed fixture", versionStatus: "unverified" }] };
  const read = (value: unknown) => readPublicHomeMaterials(selected, AbortSignal.timeout(1000), async () => Response.json(value));
  const valid = await read(material);
  assert.equal(valid.kind, "ready");
  if (valid.kind !== "ready") throw Error("Expected listed names");
  assert.equal(valid.complete, false);
  assert.deepEqual(valid.counts, {});
  for (const invalid of [{ ...material, members: [{}] }, { ...material, complete: true }, { ...material, counts: { ...material.counts, cells: 0 } }])
    assert.equal((await read(invalid)).kind, "unavailable");
});

test("back-facing questions do not leave the opening blank or replace a visible callout", async () => {
  const controller = new AbortController();
  const shown: string[] = [];
  let ticks = 0;
  await rotatePublishedQuestions({ catalogue, signal: controller.signal,
    fetcher: async path => Response.json(String(path).startsWith("/api/settings/")
      ? settings(page([reference(1)], 4, "next")) : page([reference(2), reference(3), reference(4)], 4, null)),
    pause: async () => { ticks++; }, canAdvance: () => ticks > 1,
    inView: question => question.title === "question 2" || question.title === "question 4",
    publish: item => { if (item) shown.push(item.title); if (shown.length === 3) controller.abort(); },
  });
  assert.deepEqual(shown, ["question 2", "question 4", "question 2"]);
  assert.equal(ticks, 3);
});

test("spatial pool snapshots are validated, ranked on screen and withdrawn on conflict", async () => {
  const controller = new AbortController();
  const pools: (readonly { title: string }[])[] = [];
  const shown: (string | undefined)[] = [];
  const first = { ...reference(1), title: "An unfinished question …" };
  let reads = 0;
  await rotatePublishedQuestions({
    catalogue, signal: controller.signal, pause: async () => {}, canAdvance: () => true,
    priority: item => item.title.endsWith("…") ? 0 : 1,
    onPool: list => pools.push(list), publish: item => shown.push(item?.title),
    fetcher: async () => {
      reads++;
      if (reads === 1) return Response.json(settings(page([first], 6, "page-2")));
      if (reads === 2) return Response.json(page([reference(2), reference(3, false)], 6, "page-3"));
      if (reads === 3) return Response.json(page([reference(4, false)], 6, "page-4"));
      if (reads === 4) return Response.json(page([reference(5, false)], 6, "page-5"));
      return Response.json(page([{ ...reference(6), catalogue: { ...catalogue, revision: "later" } }], 6, null));
    },
  });
  assert.deepEqual(pools.map(list => list.map(item => item.title)), [[first.title], [first.title, "question 2"], []]);
  assert.deepEqual(shown, ["question 2", first.title, undefined]);
});

test("the empty hemisphere waits for a visible location and does not publish rear-facing questions", async () => {
  const controller = new AbortController();
  const shown: (string | undefined)[] = [];
  let facing = false;
  await rotatePublishedQuestions({
    catalogue, signal: controller.signal, canAdvance: () => true,
    inView: () => facing, pause: async ms => { assert.equal(ms, 1500); facing = true; },
    publish: item => { shown.push(item?.title); if (item) controller.abort(); },
    fetcher: async () => Response.json(settings(page([reference(1)], 1, null))),
  });
  assert.deepEqual(shown, [undefined, "question 1"]);
});
