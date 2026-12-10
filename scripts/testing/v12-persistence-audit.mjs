import assert from "node:assert/strict";
import {readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {Client} from "pg";

export function comparePersistence(rows, browsers) {
  assert.ok(Array.isArray(rows), "Persisted audit rows are required");
  assert.equal(rows.length, 4, "Exactly four persisted original runs are required");
  assert.equal(browsers.length, 4, "All four browser originals are required");
  const byRun = new Map(rows.map(row => [row.run_id, row]));
  assert.equal(byRun.size, rows.length, "Duplicate persisted run IDs");
  const matched = [];
  const scenarios = new Set();
  let operations = 0;
  let modelPhases = 0;
  for (const {engine, scenario, report} of browsers) {
    assert.ok(["chromium", "webkit"].includes(engine));
    assert.ok(["normal", "disconnect"].includes(scenario));
    assert.equal(report.scenario, scenario);
    assert.equal(report.passed, true);
    assert.equal(scenarios.has(engine + "/" + scenario), false, "Duplicate browser scenario");
    scenarios.add(engine + "/" + scenario);
    const identity = report.identity;
    const row = byRun.get(identity.runId);
    assert.ok(row, "Missing original persisted run: " + identity.runId);
    const expectedOps = new Set(report.batches.map(batch => batch.operationId));
    const count = scenario === "normal" ? 2 : 1;
    assert.equal(row.thread_id, identity.threadId, "Thread identity mismatch");
    assert.equal(row.turn_id, identity.turnId, "Turn identity mismatch");
    assert.equal(row.status, "complete");
    assert.equal(row.task_type, "run");
    assert.equal(row.terminal, true);
    assert.deepEqual([row.started_events, row.finished_events, row.error_events], [1, 1, 0]);
    assert.deepEqual(row.model_phases, [0, 1]);
    assert.equal(row.operations.length, count);
    assert.equal(report.batches.length, count);
    assert.equal(expectedOps.size, count);
    assert.equal(expectedOps.has(undefined), false);
    const persistedOps = new Set(row.operations.filter(item => item.status === "complete").map(item => item.id));
    assert.deepEqual(persistedOps, expectedOps, "Original operation identity/status mismatch");
    matched.push(identity.runId);
    operations += row.operations.length;
    modelPhases += row.model_phases.length;
  }
  assert.equal(new Set(matched).size, 4, "Duplicate browser run IDs");
  assert.deepEqual(new Set(matched), new Set(byRun.keys()), "Persisted/browser runs are not one-to-one");
  assert.equal(operations, 6);
  assert.equal(modelPhases, 8);
  return {passed: true, runs: 4, operations, modelPhases, matchedRunIds: matched};
}

export function readAndComparePersistence(output) {
  // Missing originals must fail, rather than accepting another driver's format.
  const rows = JSON.parse(readFileSync(join(output, "persisted-runs.json"), "utf8"));
  const browsers = [];
  for (const engine of ["chromium", "webkit"]) for (const scenario of ["normal", "disconnect"]) {
    browsers.push({engine, scenario, report: JSON.parse(readFileSync(join(output, "browser", engine + "-" + scenario + ".json"), "utf8"))});
  }
  return comparePersistence(rows, browsers);
}

export async function auditPersistence({output, database, host, port}) {
  const client = new Client({host, port, database, user: "oneearth_fixture",
    connectionTimeoutMillis: 3000, query_timeout: 5000});
  let connected = false;
  try {
    const sql = readFileSync(new URL("./v12-persistence-audit.sql", import.meta.url), "utf8");
    await client.connect(); connected = true;
    // Exact signed read-only SQL; BEGIN/SELECT/COMMIT produces three results.
    const results = await client.query(sql);
    assert.equal(results.length, 3, "Read-only audit SQL result structure changed");
    assert.equal(results[1].rows.length, 1);
    const rows = Object.values(results[1].rows[0])[0];
    writeFileSync(join(output, "persisted-runs.json"), JSON.stringify(rows, null, 2) + "\n");
    const comparison = readAndComparePersistence(output);
    writeFileSync(join(output, "audit-comparison.json"), JSON.stringify(comparison, null, 2) + "\n");
    return comparison;
  } catch (error) {
    writeFileSync(join(output, "audit-comparison.json"), JSON.stringify({passed: false, error: error.message}, null, 2) + "\n");
    throw error;
  } finally {
    if (connected) await client.end();
    else client.end().catch(() => {});
  }
}
