import assert from "node:assert/strict";
import test from "node:test";
import type { AccessPage, AccessRow } from "../domain/data-access";
import { parseSetReferences, resolveSetReferences, setCandidates, type SetReference } from "./research-set";

const id = "earthnano:" + "d".repeat(64);
const paper: SetReference = { id, query: "ERA5", section: "clues", version: "1" };
const entity: SetReference = { id: "haina:200", query: "降水", section: "entities", version: null };
function page(refs: SetReference[]): AccessPage {
  return {
    rows: refs.map(ref => ({ asset: { id: ref.id, title: ref.query, version: ref.version } }) as AccessRow),
    counts: { entities: 1, clues: 1, timely: 0 }, page: 0, pages: 1, limit: 60, revision: 1, total: refs.length,
    channels: [], sources: [], types: [], checkedAt: "", catalogues: {
      paper: { state: "ready", revision: "1" }, haina: { state: "ready", revision: "2" },
    },
  };
}

test("study set restores only valid, distinct locators without titles, credentials or payloads", () => {
  assert.deepEqual(parseSetReferences(JSON.stringify([
    paper, { ...paper, title: "old", accessKey: "ignored" }, { ...paper, id: "other" },
    { ...paper, section: "entities" }, { ...entity, section: "clues" }, { ...entity, query: "" },
    { ...entity, section: "timely" }, entity,
  ])), [paper, entity]);
  assert.deepEqual(parseSetReferences("["), []);
});

test("study set candidates require a current catalogue and the requested section", () => {
  const result = page([paper, entity]);
  assert.deepEqual(setCandidates("ERA5", result, "clues").map(c => c.ref), [paper]);
  assert.deepEqual(setCandidates("降水", result, "entities").map(c => c.ref), [entity]);
  assert.deepEqual(setCandidates("ERA5", result, "timely"), []);
  result.catalogues!.paper.state = "stale";
  assert.deepEqual(setCandidates("ERA5", result, "clues"), []);
});

test("study set rechecks exact IDs and editions, keeping separate sections independent", async () => {
  const checked = await resolveSetReferences([paper, entity], new AbortController().signal, async request => {
    assert.equal(request.query, "");
    if (request.section === "clues") {
      assert.deepEqual(request.savedIds, [id]);
      return page([{ ...paper, version: "2" }, entity]);
    }
    assert.deepEqual(request.savedIds, [entity.id]);
    return page([entity]);
  });
  assert.deepEqual([...checked.titles], [[entity.id, entity.query]]);
  const unavailable = await resolveSetReferences([paper, entity], new AbortController().signal, async request => {
    if (request.section === "clues") throw Error("No access");
    return page([entity]);
  });
  assert.ok(unavailable.failed);
  assert.deepEqual([...unavailable.titles], [[entity.id, entity.query]]);
});

test("a late study set reply cannot make a revoked list readable", async () => {
  const lifetime = new AbortController();
  const request = resolveSetReferences([paper], lifetime.signal, async () => {
    lifetime.abort();
    return page([paper]);
  });
  await assert.rejects(request, { name: "AbortError" });
});
