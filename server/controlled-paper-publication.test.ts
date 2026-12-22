import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {postgis} from "@electric-sql/pglite-postgis";
import {coveragePublication,synchronizeSpatialPaperPublication} from "./coverage-publication";
import type {PaperProjectionResult} from "./paper-projection-contract";
import {prepareAuthorizedBatch, type AuthorizedBatch} from "./authorized-paper-batch";
import {queryPaperCatalog} from "./discovery-material-operations";
import {paperCatalogAccess} from "./paper-catalog-access";
import {createQuestionBindingIndex} from "./question-publication-bindings";
import {publicListedNameDigest,publicListedUsageIdentityDigest} from "./discovery-question-membership-public-listed";
import {curatedQuestionKeyFor} from "./discovery-question-membership-curated";
import {fetchSpatialPaperUpdate, type ProjectionQuery} from "./spatial-paper-sync";
import {spatialPaperStore} from "./spatial-paper-store";
import {questionSpatialAnchorsForPublished} from "./question-spatial-anchors";
import type {Pool, PoolClient} from "pg";
import {validPaperRecord, type PaperRecord} from "../src/domain/paper-record";
import {
  ControlledPublicationError,
  publishAuthorizedCatalogChange,
  readCompleteAuthorizedCatalog,
} from "./controlled-paper-publication";
import {
  inspectPaperCatalog,
  postgresPaperCatalog,
} from "./postgres-paper-catalog";

function memoryPool(db: PGlite): Pool {
  const query = async (textOrConfig: string | {text: string; values?: unknown[]}, values?: unknown[]) => {
    const text = typeof textOrConfig === "string" ? textOrConfig : textOrConfig.text;
    const params = typeof textOrConfig === "string" ? values : textOrConfig.values;
    if (params === undefined && text.includes(";") && text.includes("CREATE TABLE")) {
      await db.exec(text);
      return {rows: [], rowCount: 0, command: "", oid: 0, fields: []};
    }
    const result = await db.query(text, params as never);
    return {
      rows: result.rows,
      rowCount: result.affectedRows || result.rows.length,
      command: (result as {command?: string}).command ?? "",
      oid: 0,
      fields: (result as {fields?: unknown[]}).fields ?? [],
    };
  };
  const client = {query, release() {}} as unknown as PoolClient;
  return {
    connect: async () => client,
    query,
    end: async () => {},
  } as unknown as Pool;
}

function record(dsKey: string, idTag: string, versionTag: string): PaperRecord {
  const id = idTag.length === 64 ? idTag : idTag.repeat(64);
  return {
    id: "earthnano:" + id,
    dsKey,
    papers: 1,
    paperTitle: "Fixture paper " + versionTag,
    studyContext: "",
    points: [[10, 20]],
    need: {
      name: "数据集",
      product: "Fixture product " + versionTag,
      type: "fixture",
      detail: "fixture " + versionTag,
      status: "",
      source: "文献资料",
      datasetId: dsKey,
      profile: {role: "data", spatial: "coverage", coverage: "fixture", access: "fixture", limitation: ""},
      tabs: [{
        kind: "table",
        label: "论文用法（本页）",
        columns: [],
        rows: [["", "", "", "", "paper-" + idTag, "dataset-" + idTag]],
      }],
    },
  };
}

const optionalExtension = JSON.parse(
  '{"questionPublication":{"licenseSummary":"minimal permitted summary","sourceVersion":"pub-v1","authorizationRevision":"auth-v1"}}',
);
function withOptionalExtension(base: PaperRecord, value: unknown = optionalExtension): PaperRecord {
  return Object.assign({}, base, value);
}

async function rejectsCode(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof ControlledPublicationError, String(error));
    assert.equal(error.code, code);
    return true;
  });
}

test("controlled paper publication lifecycle stays atomic, traceable, and isolated from query heat", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const pool = memoryPool(db);
  const papers = await postgresPaperCatalog(pool);
  await papers.initializeEmpty();

  const legacy = record("doi:legacy", "1", "legacy-v1");
  const replaced = await papers.replaceCatalog([legacy], {
    source: "legacy fixture",
    sourceTotal: 1,
    filteredOut: 0,
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(replaced.publishedCount, 1);
  assert.equal((await papers.page("", 10)).records[0].id, legacy.id);
  assert.equal((await papers.status()).source, "legacy fixture");

  const before = await papers.status();
  const A = withOptionalExtension(record("doi:alpha", "2", "alpha-v1"));
  assert.equal(validPaperRecord(A), true);
  const added = await publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: before.generation, revision: before.revision},
    sourceVersion: "source-v1",
    authorizationRevision: "auth-v1",
    publishedAt: "2026-02-01T00:00:00.000Z",
    additions: [A],
  });
  assert.equal(added.state, "published");
  assert.deepEqual(added.added, [{dsKey: A.dsKey, id: A.id}]);
  assert.equal(added.publishedCount, 2);
  assert.equal(added.versionCount, 2);
  assert.notEqual(added.head.revision, before.revision);
  assert.notEqual(added.head.generation, before.generation);

  const complete = await readCompleteAuthorizedCatalog(pool);
  assert.equal(complete.scope, "local-published-catalog");
  assert.equal(complete.upstreamComplete, false);
  assert.equal(complete.complete, true);
  assert.deepEqual(complete.head, added.head);
  assert.equal(complete.sourceVersion, "source-v1");
  assert.equal(complete.authorizationRevision, "auth-v1");
  assert.equal(complete.updatedAt, "2026-02-01T00:00:00.000Z");
  assert.equal(complete.records.length, 2);
  const controlledA = complete.records.find(row => row.dsKey === A.dsKey)!;
  assert.equal(controlledA.controlled, true);
  assert.equal(controlledA.sourceVersion, "source-v1");
  assert.equal(controlledA.authorizationRevision, "auth-v1");
  assert.equal(controlledA.publishedAt, "2026-02-01T00:00:00.000Z");
  assert.deepEqual(controlledA.record, A);
  const legacyRow = complete.records.find(row => row.dsKey === legacy.dsKey)!;
  assert.equal(legacyRow.controlled, false);
  assert.equal(legacyRow.sourceVersion, null);
  assert.equal(legacyRow.authorizationRevision, null);
  assert.deepEqual(legacyRow.record, legacy);
  assert.deepEqual(complete.revocations, []);
  assert.deepEqual(complete.restorations, []);

  // store.page/getMany/exportSnapshot preserve complete stored records, including unknown caller fields.
  assert.deepEqual((await papers.getMany([A.id]))[0], A);
  assert.deepEqual((await papers.page("", 10)).records.find(row => row.id === A.id), A);
  assert.deepEqual((await papers.exportSnapshot()).records.find(row => row.id === A.id), A);

  // Public catalogue metadata never exposes controlled metadata; legacy shape is retained.
  const assertPublicCatalog = (catalog: Record<string, unknown>) => {
    for (const key of ["controlledPublication", "sourceVersion", "authorizationRevision", "revocations", "restorations"]) {
      assert.equal(Object.prototype.hasOwnProperty.call(catalog, key), false, key);
    }
  };
  const publicStatus = await papers.status();
  assertPublicCatalog(publicStatus as unknown as Record<string, unknown>);
  const publicPage = await papers.page("", 10);
  assertPublicCatalog(publicPage.catalog as unknown as Record<string, unknown>);
  const inspected = await inspectPaperCatalog(pool);
  assert.equal(inspected.initialized, true);
  assertPublicCatalog((inspected as {catalog?: Record<string, unknown>}).catalog!);
  const exported = await papers.exportSnapshot();
  assertPublicCatalog(exported.catalog as unknown as Record<string, unknown>);
  const head = await papers.projectionHead();
  assert.deepEqual(Object.keys(head).sort(), ["generation", "operation", "publishedCount", "revision", "versionCount"]);
  const projection = await papers.projectionPage(added.head.generation, "", 10);
  assert.equal(projection.operation, "page");
  assert.ok(projection.operation === "page");
  assert.deepEqual(Object.keys(projection.entries[0]).sort(),
    ["dsKey", "id", "points", "profile", "published", "source", "title", "type"]);
  assert.equal((projection.entries.find(entry => entry.id === A.id))?.published, true);
  assert.equal((projection.entries.find(entry => entry.id === legacy.id))?.published, true);

  // Expected-head mismatch and invalid/missing targets cause no writes or head movement.
  const stable = await papers.status();
  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: stable.generation, revision: stable.revision + "-wrong"},
    sourceVersion: "source-v2",
    authorizationRevision: "auth-v2",
    additions: [record("doi:never", "3", "never")],
  }), "HEAD_MISMATCH");
  assert.deepEqual(await papers.status(), stable);

  const invalidRecord = {...record("doi:bad", "4", "bad"), papers: 0};
  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: stable.generation, revision: stable.revision},
    sourceVersion: "source-v2",
    authorizationRevision: "auth-v2",
    additions: [invalidRecord as PaperRecord],
  }), "INVALID_REQUEST");
  assert.deepEqual(await papers.status(), stable);

  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: stable.generation, revision: stable.revision},
    sourceVersion: "source-v2",
    authorizationRevision: "auth-v2",
    changes: [{dsKey: "doi:missing", record: record("doi:missing", "5", "missing")}],
  }), "MISSING_TARGET");
  assert.deepEqual(await papers.status(), stable);

  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: stable.generation, revision: stable.revision},
    sourceVersion: "source-v2",
    authorizationRevision: "auth-v2",
    additions: [record("doi:other", "6", "other")],
    revocations: [{dsKey: "doi:not-present"}],
  }), "MISSING_TARGET");
  assert.deepEqual(await papers.status(), stable);

  // Mid-transaction failure after planning: addition + conflicting archived content ID rolls back everything.
  const conflicting = {...legacy, paperTitle: "changed content under same content ID"};
  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: stable.generation, revision: stable.revision},
    sourceVersion: "source-v2",
    authorizationRevision: "auth-v2",
    additions: [record("doi:rollback", "7", "rollback")],
    changes: [{dsKey: legacy.dsKey, record: conflicting}],
  }), "CONFLICT");
  assert.deepEqual(await papers.status(), stable);
  assert.equal((await papers.page("", 10)).records.some(row => row.dsKey === "doi:rollback"), false);
  assert.deepEqual((await papers.getMany([legacy.id]))[0], legacy);

  // Version change: same dsKey, new content ID.
  const current = await papers.status();
  const A2 = withOptionalExtension(record("doi:alpha", "8", "alpha-v2"), {
    questionPublication: {licenseSummary: "minimal permitted summary v2", sourceVersion: "pub-v2", authorizationRevision: "auth-v1"},
  });
  const changed = await publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: current.generation, revision: current.revision},
    sourceVersion: "source-v2",
    authorizationRevision: "auth-v1",
    publishedAt: "2026-02-02T00:00:00.000Z",
    changes: [{dsKey: A.dsKey, expectedCurrentId: A.id, record: A2}],
  });
  assert.equal(changed.state, "published");
  assert.deepEqual(changed.changed, [{
    dsKey: A.dsKey,
    previousId: A.id,
    id: A2.id,
    contentChanged: true,
    previousSourceVersion: "source-v1",
    sourceVersion: "source-v2",
    previousAuthorizationRevision: "auth-v1",
    authorizationRevision: "auth-v1",
  }]);
  assert.equal(changed.versionCount, 3);
  assert.deepEqual((await papers.getMany([A2.id]))[0], A2);
  assert.equal((await papers.page("", 10)).records.some(row => row.id === A.id), false);
  const delta = await papers.projectionPage(changed.head.generation, "", 10, added.head.generation);
  assert.ok(delta.operation === "page");
  assert.deepEqual(delta.entries.map(entry => [entry.id, entry.published]).sort(), [[A.id, false], [A2.id, true]].sort());

  // Same-ID/same-content authorization provenance change still advances generation and revision.
  const beforeAuth = await papers.status();
  const authorizationChange = await publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: beforeAuth.generation, revision: beforeAuth.revision},
    sourceVersion: "source-v3",
    authorizationRevision: "auth-v2",
    publishedAt: "2026-02-03T00:00:00.000Z",
    changes: [{dsKey: A.dsKey, expectedCurrentId: A2.id, record: A2}],
  });
  assert.equal(authorizationChange.state, "published");
  assert.equal(authorizationChange.changed[0].contentChanged, false);
  assert.equal(authorizationChange.versionCount, beforeAuth.versionCount);
  assert.notEqual(authorizationChange.head.generation, beforeAuth.generation);
  assert.notEqual(authorizationChange.head.revision, beforeAuth.revision);
  const authDelta = await papers.projectionPage(authorizationChange.head.generation, "", 10, beforeAuth.generation);
  assert.ok(authDelta.operation === "page");
  assert.deepEqual(authDelta.entries.map(entry => [entry.id, entry.published]), [[A2.id, true]]);
  const authComplete = await readCompleteAuthorizedCatalog(pool);
  const authRecord = authComplete.records.find(row => row.dsKey === A.dsKey)!;
  assert.equal(authRecord.sourceVersion, "source-v3");
  assert.equal(authRecord.authorizationRevision, "auth-v2");
  assert.equal(authRecord.publishedAt, "2026-02-03T00:00:00.000Z");
  assert.equal(authComplete.sourceVersion, "source-v3");
  assert.equal(authComplete.authorizationRevision, "auth-v2");

  // A true no-op change is reported unchanged without moving the head.
  const beforeNoop = await papers.status();
  const noop = await publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: beforeNoop.generation, revision: beforeNoop.revision},
    sourceVersion: "source-v3",
    authorizationRevision: "auth-v2",
    changes: [{dsKey: A.dsKey, expectedCurrentId: A2.id, record: A2}],
  });
  assert.equal(noop.state, "unchanged");
  assert.deepEqual(noop.changed, []);
  assert.deepEqual(noop.unchanged, [{dsKey: A.dsKey, reason: "already-current"}]);
  assert.deepEqual(await papers.status(), beforeNoop);

  // Ordinary query heat cannot overwrite an authoritative controlled record even with a newer stamp.
  const beforeHeat = await papers.status();
  const heatStamp = await papers.beginLookup();
  const forgedHeat = record(A.dsKey, "9", "heat");
  await papers.publishLookup([forgedHeat], heatStamp);
  assert.deepEqual(await papers.status(), beforeHeat);
  assert.deepEqual((await papers.getMany([A2.id]))[0], A2);
  assert.equal((await papers.getMany([forgedHeat.id])).length, 0);

  // Ordinary lookup for an unrelated non-controlled key remains compatible.
  const publicStamp = await papers.beginLookup();
  const ordinary = record("doi:ordinary", "a", "ordinary");
  await papers.publishLookup([ordinary], publicStamp);
  const afterHeat = await papers.status();
  assert.notEqual(afterHeat.generation, beforeHeat.generation);
  assert.equal((await papers.getMany([ordinary.id]))[0].dsKey, ordinary.dsKey);

  // Explicit revocation writes a persistent dsKey tombstone, removes current, keeps archived version.
  const beforeRevoke = await papers.status();
  const revoked = await publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: beforeRevoke.generation, revision: beforeRevoke.revision},
    sourceVersion: "source-v4",
    authorizationRevision: "auth-v3",
    publishedAt: "2026-02-04T00:00:00.000Z",
    revocations: [{dsKey: A.dsKey, expectedId: A2.id, reason: "fixture revocation"}],
  });
  assert.equal(revoked.state, "published");
  assert.deepEqual(revoked.revoked, [{dsKey: A.dsKey, id: A2.id}]);
  assert.equal(revoked.publishedCount, beforeRevoke.publishedCount - 1);
  const afterRevokeComplete = await readCompleteAuthorizedCatalog(pool);
  assert.equal(afterRevokeComplete.records.some(row => row.dsKey === A.dsKey), false);
  assert.deepEqual(afterRevokeComplete.revocations, [{
    dsKey: A.dsKey,
    id: A2.id,
    revokedAt: "2026-02-04T00:00:00.000Z",
    sourceVersion: "source-v4",
    authorizationRevision: "auth-v3",
    reason: "fixture revocation",
  }]);
  assert.equal((await papers.getMany([A2.id]))[0].id, A2.id);
  assert.equal((await papers.page("", 10)).records.some(row => row.dsKey === A.dsKey), false);

  // Revocation replay and new-ID lookup replay cannot revive or archive the revoked key.
  const afterRevokeHead = await papers.status();
  const revokeReplayStamp = await papers.beginLookup();
  await papers.publishLookup([A2], revokeReplayStamp);
  const revokedAlternative = record(A.dsKey, "b", "revoked-alt");
  await papers.publishLookup([revokedAlternative], revokeReplayStamp);
  assert.deepEqual(await papers.status(), afterRevokeHead);
  assert.equal((await papers.getMany([revokedAlternative.id])).length, 0);
  assert.equal((await readCompleteAuthorizedCatalog(pool)).records.some(row => row.dsKey === A.dsKey), false);

  // Controlled additions/changes cannot resurrect a tombstoned key.
  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: afterRevokeHead.generation, revision: afterRevokeHead.revision},
    sourceVersion: "source-v5",
    authorizationRevision: "auth-v4",
    additions: [A2],
  }), "REVOKED_TARGET");
  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: afterRevokeHead.generation, revision: afterRevokeHead.revision},
    sourceVersion: "source-v5",
    authorizationRevision: "auth-v4",
    changes: [{dsKey: A.dsKey, record: A2}],
  }), "REVOKED_TARGET");
  assert.deepEqual(await papers.status(), afterRevokeHead);

  // Restoration checks tombstone identity and a different authorization revision.
  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: afterRevokeHead.generation, revision: afterRevokeHead.revision},
    sourceVersion: "source-v5",
    authorizationRevision: "auth-v3",
    restorations: [{dsKey: A.dsKey, expectedRevokedId: A2.id, record: A2}],
  }), "CONFLICT");
  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: afterRevokeHead.generation, revision: afterRevokeHead.revision},
    sourceVersion: "source-v5",
    authorizationRevision: "auth-v4",
    restorations: [{dsKey: A.dsKey, expectedRevokedId: legacy.id, record: A2}],
  }), "CONFLICT");
  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: afterRevokeHead.generation, revision: afterRevokeHead.revision},
    sourceVersion: "source-v5",
    authorizationRevision: "auth-v4",
    restorations: [{dsKey: "doi:no-tombstone", expectedRevokedId: A2.id, record: record("doi:no-tombstone", "c", "x")}],
  }), "MISSING_TARGET");
  assert.deepEqual(await papers.status(), afterRevokeHead);

  const restored = await publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: afterRevokeHead.generation, revision: afterRevokeHead.revision},
    sourceVersion: "source-v5",
    authorizationRevision: "auth-v4",
    publishedAt: "2026-02-05T00:00:00.000Z",
    restorations: [{dsKey: A.dsKey, expectedRevokedId: A2.id, record: A2}],
  });
  assert.equal(restored.state, "published");
  assert.deepEqual(restored.restored, [{dsKey: A.dsKey, previousRevokedId: A2.id, id: A2.id}]);
  assert.equal(restored.versionCount, afterRevokeHead.versionCount);
  assert.notEqual(restored.head.generation, afterRevokeHead.generation);
  assert.notEqual(restored.head.revision, afterRevokeHead.revision);
  const restoredComplete = await readCompleteAuthorizedCatalog(pool);
  assert.equal(restoredComplete.records.filter(row => row.dsKey === A.dsKey).length, 1);
  assert.equal(restoredComplete.records.find(row => row.dsKey === A.dsKey)?.controlled, true);
  assert.equal(restoredComplete.revocations.length, 1);
  assert.equal(restoredComplete.revocations[0].restoredAt, "2026-02-05T00:00:00.000Z");
  assert.equal(restoredComplete.revocations[0].restorationAuthorizationRevision, "auth-v4");
  assert.deepEqual((await papers.getMany([A2.id]))[0], A2);
  assert.deepEqual(restoredComplete.restorations, [{
    dsKey: A.dsKey,
    revokedId: A2.id,
    restoredId: A2.id,
    restoredAt: "2026-02-05T00:00:00.000Z",
    sourceVersion: "source-v5",
    authorizationRevision: "auth-v4",
  }]);

  // After restoration ordinary lookup still cannot overwrite the controlled key.
  const restoredHead = await papers.status();
  const afterRestoreHeat = await papers.beginLookup();
  await papers.publishLookup([record(A.dsKey, "d", "after-restore")], afterRestoreHeat);
  assert.deepEqual(await papers.status(), restoredHead);
  assert.equal((await papers.getMany([A2.id]))[0].id, A2.id);

  // Re-revocation after restoration adds a new active tombstone and retains restored history.
  const reRevoked = await publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: restoredHead.generation, revision: restoredHead.revision},
    sourceVersion: "source-v6",
    authorizationRevision: "auth-v5",
    publishedAt: "2026-02-06T00:00:00.000Z",
    revocations: [{dsKey: A.dsKey, expectedId: A2.id, reason: "second revocation"}],
  });
  assert.equal(reRevoked.state, "published");
  const reRevokedComplete = await readCompleteAuthorizedCatalog(pool);
  assert.equal(reRevokedComplete.records.some(row => row.dsKey === A.dsKey), false);
  assert.equal(reRevokedComplete.revocations.length, 2);
  assert.equal(reRevokedComplete.revocations[0].restoredAt, "2026-02-05T00:00:00.000Z");
  assert.equal(reRevokedComplete.revocations[1].id, A2.id);
  assert.equal(reRevokedComplete.revocations[1].revokedAt, "2026-02-06T00:00:00.000Z");
  assert.equal(reRevokedComplete.revocations[1].restoredAt, undefined);
  assert.equal(reRevokedComplete.restorations.length, 1);
  const reRevokeHead = await papers.status();
  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: reRevokeHead.generation, revision: reRevokeHead.revision},
    sourceVersion: "source-v6",
    authorizationRevision: "auth-v5",
    restorations: [{dsKey: A.dsKey, expectedRevokedId: A2.id, record: A2}],
  }), "CONFLICT");
  const repeatRevoke = await publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: reRevokeHead.generation, revision: reRevokeHead.revision},
    sourceVersion: "source-v6",
    authorizationRevision: "auth-v5",
    revocations: [{dsKey: A.dsKey, expectedId: A2.id}],
  });
  assert.equal(repeatRevoke.state, "unchanged");
  assert.deepEqual(repeatRevoke.unchanged, [{dsKey: A.dsKey, reason: "already-revoked"}]);
  assert.deepEqual(await papers.status(), reRevokeHead);

  // Once controlled state is enabled, old full replacement/sync paths reject without writes.
  const protectedBefore = await papers.status();
  await assert.rejects(
    papers.replaceCatalog([legacy], {
      source: "old replacement", sourceTotal: 1, filteredOut: 0, updatedAt: "2026-03-01T00:00:00.000Z",
    }),
    /受控发布已启用/,
  );
  assert.deepEqual(await papers.status(), protectedBefore);
  const assertionLike = {...legacy, assertionCatalogKind: "metadata-with-usage" as const, dsKey: "doi:assertion"};
  await assert.rejects(
    papers.publishAssertionMetadata([assertionLike], {
      metadataSha: "a".repeat(64),
      updatedAt: "2026-03-01T00:00:00.000Z",
    }),
    /受控发布已启用/,
  );
  assert.deepEqual(await papers.status(), protectedBefore);
  await assert.rejects(
    papers.importDiscoveryHistory(),
    /已经初始化/,
  );
  assert.deepEqual(await papers.status(), protectedBefore);

  const finalComplete = await readCompleteAuthorizedCatalog(pool);
  assert.equal(finalComplete.complete, true);
  assert.equal(finalComplete.scope, "local-published-catalog");
  assert.equal(finalComplete.upstreamComplete, false);
  assert.equal(finalComplete.records.length, finalComplete.head.publishedCount);
  assert.equal(finalComplete.records.every(row =>
    typeof row.dsKey === "string" && typeof row.id === "string" && row.record.id === row.id &&
    row.record.dsKey === row.dsKey), true);
  for (const catalog of [
    await papers.status(),
    (await papers.page("", 10)).catalog,
    (await inspectPaperCatalog(pool) as {catalog: Record<string, unknown>}).catalog,
    (await papers.exportSnapshot()).catalog,
  ]) {
    for (const key of ["controlledPublication", "sourceVersion", "authorizationRevision", "revocations", "restorations"]) {
      assert.equal(Object.prototype.hasOwnProperty.call(catalog, key), false, key);
    }
  }
  const protectedHead = await papers.status();
  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: protectedHead.generation, revision: protectedHead.revision + "-stale"},
    sourceVersion: "source-v7",
    authorizationRevision: "auth-v6",
    restorations: [{dsKey: A.dsKey, expectedRevokedId: A2.id, record: A2}],
  }), "HEAD_MISMATCH");
  assert.deepEqual(await papers.status(), protectedHead);
  await rejectsCode(publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: protectedHead.generation, revision: protectedHead.revision},
    sourceVersion: "source-v7",
    authorizationRevision: "",
    revocations: [{dsKey: A.dsKey}],
  }), "INVALID_REQUEST");
});

test("legacy publication APIs remain compatible before controlled publication is enabled", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const pool = memoryPool(db);
  const papers = await postgresPaperCatalog(pool);
  await papers.initializeEmpty();
  const legacy = record("doi:legacy", "1", "legacy-v1");
  const replaced = await papers.replaceCatalog([legacy], {
    source: "legacy fixture", sourceTotal: 1, filteredOut: 0, updatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(replaced.publishedCount, 1);
  const stale = await papers.beginLookup();
  const fresh = await papers.beginLookup();
  const newer = record("doi:legacy", "2", "legacy-v2");
  await papers.publishLookup([newer], fresh);
  await papers.publishLookup([legacy], stale);
  assert.deepEqual((await papers.page("", 10)).records.map(row => row.id), [newer.id]);

  const assertion = {
    ...record("doi:assertion", "3", "assertion-v1"),
    assertionCatalogKind: "metadata-with-usage" as const,
  };
  const published = await papers.publishAssertionMetadata([assertion], {
    metadataSha: "a".repeat(64),
    updatedAt: "2026-02-01T00:00:00.000Z",
  });
  assert.equal(published.state, "published");
  assert.equal((await papers.status()).source, "public.ds_meta");
  assert.deepEqual((await papers.getMany([assertion.id]))[0], assertion);
  for (const catalog of [(await papers.status()), (await papers.page("", 10)).catalog, (await papers.exportSnapshot()).catalog]) {
    const keys = Object.keys(catalog as unknown as Record<string, unknown>);
    for (const key of ["controlledPublication", "sourceVersion", "authorizationRevision", "revocations", "restorations"]) {
      assert.equal(keys.includes(key), false, key);
    }
  }
  const replacementAgain = await papers.replaceCatalog([legacy], {
    source: "legacy fixture", sourceTotal: 1, filteredOut: 0, updatedAt: "2026-03-01T00:00:00.000Z",
  });
  assert.equal(replacementAgain.publishedCount, 1);
});

test("complete authorized snapshot returns every current record without truncation", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const pool = memoryPool(db);
  const papers = await postgresPaperCatalog(pool);
  await papers.initializeEmpty();
  const head = await papers.status();
  const total = 260;
  const records = Array.from({length: total}, (_, index) => record(
    `doi:bulk-${String(index).padStart(3, "0")}`,
    createHash("sha256").update(`bulk-${index}`).digest("hex"),
    `bulk-v${index}`,
  ));
  const published = await publishAuthorizedCatalogChange(pool, {
    expectedHead: {generation: head.generation, revision: head.revision},
    sourceVersion: "source-bulk",
    authorizationRevision: "auth-bulk",
    additions: records,
  });
  assert.equal(published.state, "published");
  assert.equal(published.publishedCount, total);
  assert.equal(published.versionCount, total);
  const complete = await readCompleteAuthorizedCatalog(pool);
  assert.equal(complete.scope, "local-published-catalog");
  assert.equal(complete.upstreamComplete, false);
  assert.equal(complete.records.length, total);
  assert.equal(new Set(complete.records.map(row => row.dsKey)).size, total);
  assert.equal(complete.records.every(row => row.controlled), true);
  assert.deepEqual(complete.records.map(row => row.dsKey).sort(), records.map(row => row.dsKey).sort());
  const firstPage = await papers.page("", 250);
  assert.equal(firstPage.records.length, 250);
  assert.ok(firstPage.nextCursor);
  assert.equal(firstPage.total, total);
  const keys = Object.keys(firstPage.catalog as unknown as Record<string, unknown>);
  for (const key of ["controlledPublication", "sourceVersion", "authorizationRevision", "revocations", "restorations"]) {
    assert.equal(keys.includes(key), false, key);
  }
  const secondPage = await papers.page(firstPage.nextCursor!, 250);
  assert.equal(secondPage.records.length, total - 250);
  assert.equal(secondPage.nextCursor, null);
  assert.equal(new Set([...firstPage.records, ...secondPage.records].map(row => row.id)).size, total);
});

test("a supplemental name, a different usage, a stale cross-link and an ambiguous version cannot authorize a point",()=>{
  const target=record("doi:10.1234/cross","a","item"),source=record("doi:10.1234/other","b","path");
  const {dsKey}=target;
  const paperId="paper-a",datasetId="dataset-a",rqId="Q2",name=target.need.product;
  const identity={paperId,datasetId,rqId,name,dsKey,sourceId:target.id,taskSha256:"c".repeat(64),questionVersion:"v1"};
  const q={...identity,questionKey:curatedQuestionKeyFor(identity)!,grants:[{
    usageIdentitySha256:publicListedUsageIdentityDigest(paperId,datasetId,dsKey),nameSha256:publicListedNameDigest(name)
  }]};
  const match=(...rows:PaperRecord[])=>{
    const index=createQuestionBindingIndex();
    rows.forEach(row=>index.add(row));
    return index.resolve([q]);
  };
  assert.equal(match(target).questions.length,0);
  source.researchPaths=[{paperId,rqId,question:"Q",paperTitle:"P",steps:[],complete:true,
    members:[{dsKey,datasetId,name,stepIds:[]}]}];
  assert.equal(match(source).metrics.missingKeys,1);
  assert.equal(match(source,target).questions[0].members[0].id,target.id);
  assert.equal(match(target,source,{...target,id:"earthnano:"+"c".repeat(64)}).questions.length,0);
  source.researchPaths[0].members[0].datasetId="wrong";
  assert.equal(match(source,target).questions.length,0);
  source.researchPaths[0].members[0].datasetId=datasetId;
  target.researchQuestions=[{paperId,rqId,datasetId,question:"Q",paperTitle:"P"}];
  const base:AuthorizedBatch={schema:"oneearth.authorized-papers/1",expectedHead:{generation:"g",revision:"r"},
    sourceVersion:"s",authorizationRevision:"a",complete:true,operationCount:1,approvalCount:0,
    operations:[{operation:"add",record:target,spatialApprovals:[]}]};
  const denied=prepareAuthorizedBatch(base).additions[0];
  assert.equal(match(source,denied).questions.length,0);
  const accepted=prepareAuthorizedBatch({...base,approvalCount:1,
    operations:[{operation:"add",record:target,spatialApprovals:[identity]}]}).additions[0];
  assert.deepEqual(match(source,accepted).questions[0].members,[{dsKey,id:accepted.id}]);
  const another=prepareAuthorizedBatch({...base,approvalCount:1,
    operations:[{operation:"add",record:target,spatialApprovals:[{...identity,rqId:"Q3"}]}]}).additions[0];
  assert.equal(match(source,another).questions.length,0);
});

test("reviewed batch → current catalog → internal question view → spatial publication and recovery", {timeout:60000}, async t=>{
  const db=new PGlite({extensions:{postgis}});
  t.after(()=>db.close());
  const pool=memoryPool(db);
  const discovery=await postgresPaperCatalog(pool);
  await discovery.initializeEmpty();
  const catalog=paperCatalogAccess(discovery);
  const spatial=await spatialPaperStore(pool);
  const query:ProjectionQuery=async q=>JSON.parse(JSON.stringify(q.operation==="head"?
    await discovery.projectionHead():await discovery.projectionPage(q.generation,q.cursor,q.limit,q.baseGeneration)));
  const signal=new AbortController().signal;
  const sync=async()=>{
    const old=await spatial.readCurrent();
    const change=await fetchSpatialPaperUpdate(query,old,signal);
    assert.ok(change);
    assert.equal(await spatial.publish(change,old?.generation??null),true);
    return (await spatial.readCurrent())!;
  };
  const paperId="paper-a",rqId="RQ2",datasetId="dataset-a";
  const input=record("doi:10.1234/approved","a","one");
  const {dsKey}=input;
  const permission={paperId,rqId,datasetId,dsKey,sourceId:input.id,questionVersion:"v1",taskSha256:"f".repeat(64),name:"verified material"};
  const question={paperId,rqId,questionKey:curatedQuestionKeyFor(permission)!,questionVersion:permission.questionVersion,
    taskSha256:permission.taskSha256,grants:[{usageIdentitySha256:publicListedUsageIdentityDigest(paperId,datasetId,dsKey),
      nameSha256:publicListedNameDigest(permission.name)}]};
  const batch:AuthorizedBatch={schema:"oneearth.authorized-papers/1",expectedHead:await discovery.status(),
    complete:true,sourceVersion:"s1",authorizationRevision:"a1",operationCount:1,approvalCount:1,
    operations:[{operation:"add",record:input,spatialApprovals:[permission]}]};
  assert.throws(()=>prepareAuthorizedBatch({...batch,complete:false} as unknown as AuthorizedBatch));
  assert.throws(()=>prepareAuthorizedBatch({...batch,operationCount:2}));
  assert.throws(()=>prepareAuthorizedBatch({...batch,operations:[{operation:"add",record:input,
    spatialApprovals:[{...permission,datasetId:"wrong"}]}]}));
  const prepared=prepareAuthorizedBatch(batch);
  const saved=await publishAuthorizedCatalogChange(pool,prepared);
  assert.equal(saved.added.length,1);
  assert.equal((await discovery.status()).complete,false);
  const added=prepared.additions[0];
  const snapshot=await sync();
  assert.equal(snapshot.generation,saved.head.generation);
  assert.equal(JSON.stringify(snapshot).includes("questionPublication"),false);
  const listing={operation:"list",view:"question-index",cursor:"",limit:20};
  const bindings=async()=>{
    const index=createQuestionBindingIndex();
    const result=await queryPaperCatalog(catalog,listing,signal);
    const page=result.value as {records:PaperRecord[]};
    for(const r of page.records)index.add(r);
    return index;
  };
  const index=await bindings();
  const req=index.resolve([question]);
  assert.equal(req.metrics.explicitlyBound,1);
  assert.deepEqual(req.questions[0].members,[{dsKey,id:added.id}]);
  const lookup=()=>new Map(snapshot.entries.map(r=>[r.dsKey,r]));
  assert.equal(questionSpatialAnchorsForPublished(saved.head,lookup(),req.questions).questions[0].anchors.length,1);
  for(const other of [{...question,questionVersion:"v2"},{...question,taskSha256:"b".repeat(64)},{...question,grants:[]}]){
    assert.equal(index.resolve([other]).questions.length,0);
  }
  for(const view of ["full","catalog","map","question-index"]){
    assert.ok(!JSON.stringify((await catalog.page({view})).read()).includes("questionPublication"));
  }
  assert.ok(!JSON.stringify(await catalog.batch([added.id])).includes("questionPublication"));
  await assert.rejects(publishAuthorizedCatalogChange(pool,prepared));
  const second=prepareAuthorizedBatch({...batch,expectedHead:saved.head,authorizationRevision:"a2",approvalCount:0,
    operations:[{operation:"change",previousId:added.id,record:input,spatialApprovals:[]}]});
  const changed=await publishAuthorizedCatalogChange(pool,second);
  assert.notEqual(changed.head.generation,saved.head.generation);
  assert.equal((await bindings()).resolve([question]).questions.length,0);
  const delta=await fetchSpatialPaperUpdate(query,snapshot,signal);
  assert.ok(delta);
  await assert.rejects(fetchSpatialPaperUpdate(async(q,s)=>{
    const p=await query(q,s);
    return q.operation==="page"?{...(p as object),entries:[],nextCursor:null}:p;
  },snapshot,signal),/Incomplete paper projection delta/);
  let headReads=0;
  await assert.rejects(fetchSpatialPaperUpdate(async(q,s)=>{
    const p=await query(q,s);
    return q.operation==="head" && ++headReads===2?{...(p as object),generation:"different"}:p;
  },snapshot,signal),/changed during transfer/);
  await assert.rejects(fetchSpatialPaperUpdate(async (q,s)=>{
    if(q.operation==="page")throw Error("page interrupted");
    return query(q,s);
  },snapshot,signal));
  assert.equal((await spatial.readCurrent())?.generation,saved.head.generation);
  const recovered=await sync();
  assert.equal(recovered.generation,changed.head.generation);
  const currentId=second.changes[0].record.id;
  assert.deepEqual(recovered.entries.filter(x=>x.published).map(x=>x.id),[currentId]);
  const removed=prepareAuthorizedBatch({...batch,expectedHead:changed.head,authorizationRevision:"a3",approvalCount:0,
    operations:[{operation:"revoke",dsKey,previousId:currentId}]});
  await publishAuthorizedCatalogChange(pool,removed);
  const after=await sync();
  assert.equal(after.publishedCount,0);
  assert.ok(after.entries.every(x=>!x.published));
  await discovery.publishLookup([input],await discovery.beginLookup());
  assert.equal((await discovery.status()).publishedCount,0);
  const restore=prepareAuthorizedBatch({...batch,expectedHead:await discovery.status(),authorizationRevision:"a4",
    operations:[{operation:"restore",previousId:currentId,record:input,spatialApprovals:[permission]}]});
  await publishAuthorizedCatalogChange(pool,restore);
  assert.equal((await sync()).publishedCount,1);
  assert.equal((await bindings()).resolve([question]).questions[0].members[0].id,restore.restorations[0].record.id);
});

// A two-version swap has the same published and archived totals on both sides.
// Drive real discovery pagination, the PostGIS store and the live memory view.
for(const mode of ["legacy","legacy-truncated","missing-pair","two-pages"] as const){
  test("equal-count replacement: "+mode,{timeout:60000},async t=>{
    const db=new PGlite({extensions:{postgis}});
    t.after(()=>db.close());
    const pool=memoryPool(db);
    const catalog=await postgresPaperCatalog(pool);
    await catalog.initializeEmpty();
    const spatial=await spatialPaperStore(pool);
    const state=coveragePublication();
    const signal=new AbortController().signal;
    const query:ProjectionQuery=async input=>input.operation==="head"
      ?catalog.projectionHead()
      :catalog.projectionPage(input.generation,input.cursor,1,input.baseGeneration);
    const dsKey="doi:10.1234/swap", old=record(dsKey,"a","old"), next=record(dsKey,"b","new");
    await catalog.publishLookup([old],await catalog.beginLookup());
    await catalog.archiveRecords([next]);
    await synchronizeSpatialPaperPublication(spatial,state,query,signal);
    const before=(await spatial.readCurrent())!;
    assert.deepEqual(before.entries.filter(e=>e.published).map(e=>e.id),[old.id]);
    await catalog.publishLookup([next],await catalog.beginLookup());
    const target=await catalog.status();
    assert.notEqual(target.generation,before.generation);
    assert.equal(target.versionCount,before.versionCount);
    assert.equal(target.publishedCount,before.publishedCount);
    const requests:string[]=[];
    const exchange:ProjectionQuery=async(input,s)=>{
      const response=await query(input,s) as PaperProjectionResult;
      if(input.operation==="head" || response.operation==="head"){requests.push("head");return response;}
      assert.equal(input.generation,target.generation);
      if(!input.baseGeneration){
        requests.push("full");
        return mode==="legacy-truncated"?{...response,nextCursor:null}:response;
      }
      assert.equal(input.baseGeneration,before.generation);
      requests.push("delta");
      assert.equal(response.deltaTotal,input.cursor?undefined:2);
      if(mode==="two-pages")return response;
      const {deltaTotal,...page}=response;
      return {...page,...(mode==="missing-pair"?{deltaTotal}:{}),entries:[],nextCursor:null};
    };
    const attempt=synchronizeSpatialPaperPublication(spatial,state,exchange,signal);
    if(mode==="missing-pair"||mode==="legacy-truncated"){
      await assert.rejects(attempt,/incomplete/i);
      assert.deepEqual(requests,mode==="missing-pair"?["head","delta"]:["head","delta","full"]);
      assert.deepEqual(await spatial.readCurrent(),before);
      assert.equal(state.head()?.generation,before.generation);
      assert.notEqual(state.anchorPublication(target).state,"ready");
      await synchronizeSpatialPaperPublication(spatial,state,query,signal);
    }else{
      await attempt;
      assert.deepEqual(requests,mode==="legacy"?["head","delta","full","full","head"]:["head","delta","delta","head"]);
    }
    const saved=(await spatial.readCurrent())!;
    assert.equal(saved.generation,target.generation);
    assert.deepEqual(saved.entries.filter(e=>e.published).map(e=>e.id),[next.id]);
    const active=state.anchorPublication(target);
    assert.ok(active.state==="ready");
    assert.equal(active.published.get(dsKey)?.id,next.id);
    assert.notEqual(state.anchorPublication(before).state,"ready");
  });
}
