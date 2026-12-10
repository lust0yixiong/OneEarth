import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, closeSync, constants, existsSync, mkdirSync, openSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";
import { webkit } from "playwright-core";
import { findPgBin, pgCommand } from "./testing/pg-test-cluster.mjs";

const { values } = parseArgs({ options: {
  help: { type: "boolean" }, output: { type: "string" }, sha: { type: "string" }, tree: { type: "string" },
} });
if (values.help) {
  console.log("Usage: node scripts/test-candidate.mjs --output NEW_DIRECTORY [--sha SHA] [--tree TREE]");
  process.exit(0);
}
assert.ok(values.output, "Supply a new evidence directory with --output.");
const root = fileURLToPath(new URL("../", import.meta.url));
const output = resolve(values.output);
mkdirSync(output);

const interrupt = new AbortController();
const children = [];
const report = { startedAt: new Date().toISOString(), steps: {}, errors: [], cleanupErrors: [], passed: false };
const onTerm = () => interrupt.abort(Error("SIGTERM"));
const onInt = () => interrupt.abort(Error("SIGINT"));
process.on("SIGTERM", onTerm);
process.on("SIGINT", onInt);

const readJson = path => JSON.parse(readFileSync(path, "utf8"));
const sha256 = path => createHash("sha256").update(readFileSync(path)).digest("hex");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", timeout: 5_000 }).trim();

function launch(name, command, args, env) {
  interrupt.signal.throwIfAborted();
  const log = join(output, name + ".log");
  const fd = openSync(log, "wx", 0o600);
  let child;
  try {
    child = spawn(command, args, { cwd: root, env, detached: true, stdio: ["ignore", fd, fd] });
  } finally {
    closeSync(fd);
  }
  const result = { name, command, args, log, pid: child.pid };
  report.steps[name] = result;
  const active = { child, result };
  active.done = new Promise(resolveResult => {
    child.once("error", error => {
      result.error = error.message;
      resolveResult(result);
    });
    child.once("close", (exit, signal) => {
      Object.assign(result, { exit, signal });
      resolveResult(result);
    });
  });
  children.push(active);
  return active;
}

function finished(step) {
  return Object.hasOwn(step.result, "exit") || Object.hasOwn(step.result, "error");
}

async function waitFor(test, timeout, label) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    interrupt.signal.throwIfAborted();
    if (test()) return;
    await delay(100, undefined, { signal: interrupt.signal });
  }
  throw Error(label + " timed out.");
}

async function waitForSuccess(step, timeout) {
  await waitFor(() => finished(step), timeout, step.result.name);
  assert.equal(step.result.exit, 0, step.result.name + " failed. See " + step.result.log);
}

async function settle(step, milliseconds) {
  const timer = new AbortController();
  try {
    return await Promise.race([step.done, delay(milliseconds, undefined, { signal: timer.signal })]);
  } finally {
    timer.abort();
  }
}

async function stop(step) {
  if (finished(step)) return;
  step.child.kill("SIGTERM");
  if (await settle(step, 60_000)) return;
  step.result.forcedStop = true;
  try {
    process.kill(-step.child.pid, "SIGKILL");
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
  if (!await settle(step, 5_000)) step.child.unref();
  throw Error(step.result.name + " did not report a clean stop.");
}

function checkInputs() {
  report.identity = {
    sha: git("rev-parse", "HEAD"),
    tree: git("rev-parse", "HEAD^{tree}"),
    status: git("status", "--porcelain=v1", "--untracked-files=all"),
  };
  if (values.sha) assert.equal(report.identity.sha, values.sha, "Candidate SHA mismatch.");
  if (values.tree) assert.equal(report.identity.tree, values.tree, "Candidate tree mismatch.");
  assert.equal(report.identity.status, "", "Run the candidate check from a clean committed checkout.");
  assert.equal(process.platform, "darwin", "Candidate browser verification currently requires macOS Seatbelt.");
  accessSync("/usr/bin/sandbox-exec", constants.X_OK);
  assert.equal(process.version, "v" + readFileSync(join(root, ".node-version"), "utf8").trim());
  assert.ok(!existsSync(join(root, ".env")), "The candidate checkout must not contain a product .env file.");
  const unsafe = Object.keys(process.env).find(key => /^(?:PG(?:HOST|PORT|DATABASE|USER|PASSWORD)|DATABASE_URL|ONEEARTH_.*_DATABASE_URL|ONEEARTH_CREDENTIALS_FILE|ONEEARTH_USE_EXISTING_ACCESS|ONEEARTH_OBJECT_(?:ENDPOINT|BUCKET|PREFIX)|AWS_(?:ACCESS_KEY_ID|SECRET_ACCESS_KEY|SESSION_TOKEN|PROFILE))$/u.test(key));
  assert.ok(!unsafe, "Refusing inherited configuration " + unsafe);
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  accessSync(chrome, constants.X_OK);
  accessSync(webkit.executablePath(), constants.X_OK);
  const env = {
    PATH: process.env.PATH, HOME: homedir(), LANG: "C", LC_ALL: "C",
    CHROME_PATH: chrome,
    ONEEARTH_A2A_TEST_PG_BIN: findPgBin(),
    ONEEARTH_GARAGE_BIN: process.env.ONEEARTH_GARAGE_BIN || "garage",
  };
  if (process.env.PLAYWRIGHT_BROWSERS_PATH) env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const pgBin = env.ONEEARTH_A2A_TEST_PG_BIN;
  const shared = pgCommand(pgBin, env, "pg_config", ["--sharedir"]).trim();
  accessSync(join(shared, "extension", "postgis.control"), constants.R_OK);
  report.inputs = {
    node: process.version,
    lockSha256: sha256(join(root, "package-lock.json")),
    pgVersion: pgCommand(pgBin, env, "postgres", ["--version"]).trim(),
    garageVersion: execFileSync(env.ONEEARTH_GARAGE_BIN, ["--version"], { env, encoding: "utf8", timeout: 5_000 }).trim(),
  };
  return env;
}

async function run() {
  const env = checkInputs();
  await waitForSuccess(launch("build", "npm", ["run", "build"], env), 120_000);
  report.inputs.indexSha256 = sha256(join(root, "dist", "index.html"));

  const v12Output = join(output, "v12");
  await waitForSuccess(launch("v12", process.execPath, [
    "scripts/test-v12-seatbelt.mjs", "--output", v12Output,
    "--sha", report.identity.sha, "--tree", report.identity.tree,
  ], env), 310_000);
  report.v12 = readJson(join(v12Output, "report.json"));
  assert.ok(report.v12.passed && report.v12.cleanup && report.v12.stages.length === 4);
  assert.equal(report.v12.identity.sha, report.identity.sha);
  assert.equal(report.v12.identity.tree, report.identity.tree);
  assert.equal(report.v12.inputs.indexSha256, report.inputs.indexSha256);
  const { passed, runs, operations, modelPhases } = report.v12.persistence;
  assert.deepEqual({ passed, runs, operations, modelPhases }, { passed: true, runs: 4, operations: 6, modelPhases: 8 });

  const fixtureOutput = join(output, "spatial");
  const browserOutput = join(output, "spatial-browser");
  mkdirSync(browserOutput);
  const fixture = launch("spatial", process.execPath, ["scripts/test-spatial-fixture.mjs", "--output", fixtureOutput, "--serve"], env);
  const readyPath = join(fixtureOutput, "ready.json");
  await waitFor(() => {
    assert.ok(!finished(fixture), "The spatial fixture stopped before readiness.");
    return existsSync(readyPath);
  }, 180_000, "Spatial fixture readiness");
  assert.equal(readJson(readyPath).pid, fixture.result.pid, "The readiness record does not belong to the running fixture.");
  await waitForSuccess(launch("spatial-browser", process.execPath, [
    "scripts/testing/candidate-spatial-browser.mjs", fixtureOutput, browserOutput, report.inputs.indexSha256,
  ], env), 240_000);
  const browser = readJson(join(browserOutput, "spatial-browser.json"));
  assert.ok(browser.passed && browser.browsers.length === 2 && browser.browsers.every(result => result.scenes.length === 3));

  assert.ok(!finished(fixture), "The spatial fixture stopped before the requested teardown.");
  await stop(fixture);
  const spatial = readJson(join(fixtureOutput, "report.json"));
  assert.equal(fixture.result.exit, 143);
  assert.equal(spatial.interrupted, "SIGTERM");
  assert.deepEqual(spatial.errors, ["Spatial fixture stopped by SIGTERM"]);
  assert.ok(spatial.verificationPassed && spatial.cleanup && !spatial.cleanupErrors.length);
  assert.equal(Object.keys(spatial.portChecks).length, 9);
  assert.ok(Object.values(spatial.portChecks).every(Boolean));
  assert.equal(spatial.seed.layers, 3);
  assert.equal(spatial.seed.routes, 271);
  assert.equal(spatial.seed.uniqueGarageObjects, 266);
  assert.ok(!existsSync(spatial.root));
  report.spatial = { seed: spatial.seed, http: spatial.http, cleanup: spatial.cleanup, portChecks: spatial.portChecks, browser };
  report.inputs.spatialIndexSha256 = sha256(join(fixtureOutput, "spatial-index.json"));
  assert.equal(git("status", "--porcelain=v1", "--untracked-files=all"), "");
  report.passed = true;
}

try {
  await run();
} catch (error) {
  report.errors.push(error.message);
} finally {
  for (const step of children.toReversed()) {
    try {
      await stop(step);
    } catch (error) {
      report.cleanupErrors.push(error.message);
    }
  }
  for (const [name, path] of [["v12", join(output, "v12", "report.json")], ["spatial", join(output, "spatial", "report.json")]]) {
    if (!report.steps[name]) continue;
    try {
      const cleanup = readJson(path);
      assert.ok(cleanup.cleanup && !cleanup.cleanupErrors.length, name + " did not confirm resource cleanup.");
    } catch (error) {
      report.cleanupErrors.push(error.message);
    }
  }
  report.cleanup = report.cleanupErrors.length === 0;
  report.interrupted = interrupt.signal.reason?.message ?? null;
  report.finishedAt = new Date().toISOString();
  const temporary = join(output, "report.tmp");
  writeFileSync(temporary, JSON.stringify(report, null, 2) + "\n");
  renameSync(temporary, join(output, "report.json"));
  process.off("SIGTERM", onTerm);
  process.off("SIGINT", onInt);
}
console.log(JSON.stringify({ output, passed: report.passed, cleanup: report.cleanup, errors: report.errors, cleanupErrors: report.cleanupErrors }));
process.exitCode = report.interrupted === "SIGTERM" ? 143 : report.interrupted === "SIGINT" ? 130
  : Number(!report.passed || !report.cleanup);
