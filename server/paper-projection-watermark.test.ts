import assert from "node:assert/strict";
import test from "node:test";
import {
  derivePaperProjectionWatermark,
  paperProjectionWatermarkSchema,
  paperProjectionWatermarkVersion,
  readPaperProjectionWatermark,
  type PaperProjectionLocalWatermark,
  type PaperProjectionUpstreamWatermark,
} from "./paper-projection-watermark";

const revA = "a".repeat(64);
const localG0: PaperProjectionLocalWatermark = {
  generation: "opaque-gen-0",
  revision: "opaque-rev-0",
  publishedCount: 2,
  versionCount: 2,
  committedAt: "2026-12-13T10:00:00.000Z",
};
const upstreamG0: PaperProjectionUpstreamWatermark = {
  generation: "opaque-gen-0",
  revision: "opaque-rev-0",
  publishedCount: 2,
  versionCount: 2,
  observedAt: "2026-12-13T10:00:01.000Z",
};
const upstreamG1Published: PaperProjectionUpstreamWatermark = {
  generation: "p8-gen-1",
  revision: "p8-rev-1",
  publishedCount: 252,
  versionCount: 253,
  observedAt: "2026-12-13T10:01:00.000Z",
};
const upstreamG2History: PaperProjectionUpstreamWatermark = {
  generation: "opaque-gen-history-2",
  revision: "opaque-rev-0",
  publishedCount: 2,
  versionCount: 3,
  observedAt: "2026-12-13T10:02:00.000Z",
};

test("derivePaperProjectionWatermark covers cold start, current, published lag, history-only lag and unknown states", () => {
  const uninitialized = derivePaperProjectionWatermark({
    local: null, upstream: null, upstreamReachable: null, inFlight: true,
    coverageRevision: revA, lastAttemptAt: "2026-12-13T10:00:00.000Z",
    lastVerifiedAt: null, lastSyncedAt: null, lastError: null,
  });
  assert.equal(uninitialized.schema, paperProjectionWatermarkSchema);
  assert.equal(uninitialized.version, paperProjectionWatermarkVersion);
  assert.equal(uninitialized.syncState, "uninitialized");
  assert.equal(uninitialized.lagKind, "unknown");
  assert.equal(uninitialized.freshness, "unknown");
  assert.equal(uninitialized.coverageRevision, null);
  assert.deepEqual(readPaperProjectionWatermark(uninitialized), uninitialized);

  const unavailable = derivePaperProjectionWatermark({
    local: null, upstream: upstreamG0, upstreamReachable: true, inFlight: false,
    coverageRevision: null, lastAttemptAt: "2026-12-13T10:00:00.000Z",
    lastVerifiedAt: null, lastSyncedAt: null,
    lastError: { code: "PROJECTION_PAGE_FAILED", stage: "page", at: "2026-12-13T10:00:01.000Z" },
  });
  assert.equal(unavailable.syncState, "unavailable");
  assert.equal(unavailable.lagKind, "unknown");
  assert.equal(unavailable.freshness, "unknown");
  assert.deepEqual(readPaperProjectionWatermark(unavailable), unavailable);

  const current = derivePaperProjectionWatermark({
    local: localG0, upstream: upstreamG0, upstreamReachable: true, inFlight: false,
    coverageRevision: revA, lastAttemptAt: "2026-12-13T10:00:01.000Z",
    lastVerifiedAt: "2026-12-13T10:00:01.000Z", lastSyncedAt: "2026-12-13T10:00:00.000Z", lastError: null,
  });
  assert.equal(current.syncState, "current");
  assert.equal(current.lagKind, "none");
  assert.equal(current.freshness, "current");
  assert.deepEqual(readPaperProjectionWatermark(current), current);

  const laggingPublished = derivePaperProjectionWatermark({
    local: localG0, upstream: upstreamG1Published, upstreamReachable: true, inFlight: false,
    coverageRevision: revA, lastAttemptAt: "2026-12-13T10:01:00.000Z",
    lastVerifiedAt: "2026-12-13T10:00:01.000Z", lastSyncedAt: "2026-12-13T10:00:00.000Z",
    lastError: { code: "PROJECTION_PAGE_FAILED", stage: "page", at: "2026-12-13T10:01:00.000Z" },
  });
  assert.equal(laggingPublished.syncState, "lagging");
  assert.equal(laggingPublished.lagKind, "published_changed");
  assert.equal(laggingPublished.freshness, "lagging_published");
  assert.deepEqual(readPaperProjectionWatermark(laggingPublished), laggingPublished);

  const laggingHistory = derivePaperProjectionWatermark({
    local: localG0, upstream: upstreamG2History, upstreamReachable: true, inFlight: false,
    coverageRevision: revA, lastAttemptAt: "2026-12-13T10:02:00.000Z",
    lastVerifiedAt: "2026-12-13T10:00:01.000Z", lastSyncedAt: "2026-12-13T10:00:00.000Z",
    lastError: { code: "PROJECTION_PAGE_FAILED", stage: "page", at: "2026-12-13T10:02:00.000Z" },
  });
  assert.equal(laggingHistory.syncState, "lagging");
  assert.equal(laggingHistory.lagKind, "history_only");
  assert.equal(laggingHistory.freshness, "lagging_history");
  assert.deepEqual(readPaperProjectionWatermark(laggingHistory), laggingHistory);

  // Restarted from DB (committedAt=null, upstreamReachable=null) must stay stale_unknown until verified.
  const coldRestart = derivePaperProjectionWatermark({
    local: { ...localG0, committedAt: null }, upstream: null, upstreamReachable: null, inFlight: false,
    coverageRevision: revA, lastAttemptAt: null, lastVerifiedAt: null, lastSyncedAt: null, lastError: null,
  });
  assert.equal(coldRestart.syncState, "stale_unknown");
  assert.equal(coldRestart.lagKind, "unknown");
  assert.equal(coldRestart.freshness, "unknown");
  assert.equal(coldRestart.local?.committedAt, null);
  assert.deepEqual(readPaperProjectionWatermark(coldRestart), coldRestart);

  // Explicit mid-page generation change or head mismatch restricts as stale_unknown even if upstream were non-null.
  for (const code of ["CATALOG_GENERATION_CHANGED", "GENERATION_HEAD_MISMATCH"] as const) {
    const invalidated = derivePaperProjectionWatermark({
      local: localG0, upstream: upstreamG1Published, upstreamReachable: true, inFlight: false,
      coverageRevision: revA, lastAttemptAt: "2026-12-13T10:03:00.000Z",
      lastVerifiedAt: "2026-12-13T10:00:01.000Z", lastSyncedAt: "2026-12-13T10:00:00.000Z",
      lastError: { code, stage: code === "CATALOG_GENERATION_CHANGED" ? "page" : "head", at: "2026-12-13T10:03:00.000Z" },
    });
    assert.equal(invalidated.syncState, "stale_unknown");
    assert.equal(invalidated.lagKind, "unknown");
    assert.equal(invalidated.freshness, "unknown");
  }
});

test("readPaperProjectionWatermark rejects incompatible versions, forged freshness and malformed fields", () => {
  const valid = derivePaperProjectionWatermark({
    local: localG0, upstream: upstreamG1Published, upstreamReachable: true, inFlight: false,
    coverageRevision: revA, lastAttemptAt: "2026-12-13T10:01:00.000Z",
    lastVerifiedAt: "2026-12-13T10:00:01.000Z", lastSyncedAt: "2026-12-13T10:00:00.000Z",
    lastError: { code: "PROJECTION_PAGE_FAILED", stage: "page", at: "2026-12-13T10:01:00.000Z" },
  });
  assert.equal(readPaperProjectionWatermark(undefined), null);
  assert.equal(readPaperProjectionWatermark(null), null);
  assert.equal(readPaperProjectionWatermark({ ...valid, version: 2 }), null);
  assert.equal(readPaperProjectionWatermark({ ...valid, schema: "oneearth.spatial.paper-projection-watermark/2" }), null);
  // Forged freshness claiming current while local != upstream must be rejected.
  assert.equal(readPaperProjectionWatermark({ ...valid, syncState: "current", lagKind: "none", freshness: "current" }), null);
  // Local present without 64-hex coverageRevision or empty opaque identifier must be rejected.
  assert.equal(readPaperProjectionWatermark({ ...valid, coverageRevision: null }), null);
  assert.equal(readPaperProjectionWatermark({ ...valid, local: { ...localG0, generation: "   " } }), null);
  // Unknown fixed error category must be rejected.
  assert.equal(readPaperProjectionWatermark({ ...valid, lastError: { code: "RAW_SQL_ERROR", stage: "page", at: "2026-12-13T10:01:00.000Z" } }), null);
  // Extra error fields (such as raw message) are stripped if validated.
  const stripped = readPaperProjectionWatermark({ ...valid, lastError: { ...valid.lastError!, message: "secret internal detail" } });
  assert.ok(stripped);
  assert.equal("message" in (stripped.lastError ?? {}), false);
});

test("readPaperProjectionWatermark returns null for non-string vocabulary members and for payloads that throw when read", () => {
  const valid = derivePaperProjectionWatermark({
    local: localG0, upstream: upstreamG1Published, upstreamReachable: true, inFlight: false,
    coverageRevision: revA, lastAttemptAt: "2026-12-13T10:01:00.000Z",
    lastVerifiedAt: "2026-12-13T10:00:01.000Z", lastSyncedAt: "2026-12-13T10:00:00.000Z",
    lastError: { code: "PROJECTION_PAGE_FAILED", stage: "page", at: "2026-12-13T10:01:00.000Z" },
  });
  // A single-element array spells the same text once coerced; it is not a member of any fixed vocabulary.
  const nonStrings: unknown[] = [
    ["PROJECTION_PAGE_FAILED"], ["page"], [], ["PROJECTION_PAGE_FAILED", "STORE_COMMIT_FAILED"],
    1, 0, true, null, undefined, {}, { toString: () => "PROJECTION_PAGE_FAILED" }, Object.create(null),
    { toString: null }, { [Symbol.toPrimitive]: () => { throw Error("boom"); } }, 1n, Symbol("page"),
  ];
  for (const value of nonStrings) {
    assert.equal(readPaperProjectionWatermark({ ...valid, lastError: { code: value, stage: "page", at: valid.lastError!.at } }), null, "code " + String(typeof value));
    assert.equal(readPaperProjectionWatermark({ ...valid, lastError: { code: "PROJECTION_PAGE_FAILED", stage: value, at: valid.lastError!.at } }), null, "stage " + String(typeof value));
    assert.equal(readPaperProjectionWatermark({ ...valid, lastError: { code: "PROJECTION_PAGE_FAILED", stage: "page", at: value } }), null, "at " + String(typeof value));
  }
  for (const field of ["syncState", "lagKind", "freshness"] as const) {
    for (const value of nonStrings) {
      assert.equal(readPaperProjectionWatermark({ ...valid, [field]: value }), null, field + " " + String(typeof value));
    }
  }
  // The lead's reproduction: the array forms of the real code and stage.
  const leadReproduction = { ...valid, lastError: { code: ["PROJECTION_PAGE_FAILED"], stage: ["page"], at: valid.lastError!.at } };
  assert.equal(readPaperProjectionWatermark(leadReproduction), null);

  // Payloads whose property reads throw are foreign: null, never an exception.
  const throwingGetter = { ...valid };
  Object.defineProperty(throwingGetter, "schema", { get() { throw Error("getter boom"); } });
  assert.equal(readPaperProjectionWatermark(throwingGetter), null);
  const throwingNested = { ...valid, local: { ...localG0, get generation() { throw Error("nested boom"); } } };
  assert.equal(readPaperProjectionWatermark(throwingNested), null);
  const revoked = Proxy.revocable({ ...valid }, {});
  revoked.revoke();
  assert.equal(readPaperProjectionWatermark(revoked.proxy), null);
  const nested = Proxy.revocable({ ...upstreamG1Published }, {});
  const revokedNestedPayload = { ...valid, upstream: nested.proxy };
  nested.revoke();
  assert.equal(readPaperProjectionWatermark(revokedNestedPayload), null);
  // Each field is read exactly once and that same value is both checked and kept.
  let reads = 0;
  const malformedFirst = { ...valid, lastError: { get code() { reads++; return reads === 1 ? ["PROJECTION_PAGE_FAILED"] : "PROJECTION_PAGE_FAILED"; }, stage: "page", at: valid.lastError!.at } };
  assert.equal(readPaperProjectionWatermark(malformedFirst), null);
  assert.equal(reads, 1);
  let singleRead = 0;
  const readOnce = { ...valid, lastError: { get code() { if (++singleRead > 1) throw Error("read twice"); return "PROJECTION_PAGE_FAILED"; }, stage: "page", at: valid.lastError!.at } };
  const fromGetter = readPaperProjectionWatermark(readOnce);
  assert.ok(fromGetter);
  assert.equal(singleRead, 1);
  assert.deepEqual(fromGetter, valid);
  assert.notEqual(fromGetter.lastError, readOnce.lastError, "the result never keeps a live reference to the foreign payload");

  // The valid payload still round-trips, and the accepted error keeps the fixed category.
  const accepted = readPaperProjectionWatermark(valid);
  assert.ok(accepted);
  assert.deepEqual(accepted, valid);
  assert.deepEqual(accepted.lastError, { code: "PROJECTION_PAGE_FAILED", stage: "page", at: valid.lastError!.at });
});
