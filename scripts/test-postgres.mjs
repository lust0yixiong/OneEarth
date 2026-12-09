import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { basename, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { optionalPgTestCases, pendingPgTestCases, pgTestCases } from "./testing/pg-test-cases.mjs";
import { findPgBin, startPgCluster, stopOwnedPgClusters } from "./testing/pg-test-cluster.mjs";
import { validatePgTestDsnEnvironment } from "./testing/pg-test-dsn.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const gatePattern = /process\.env\.(ONEEARTH_(?:[A-Z0-9_]+_TEST_DATABASE_URL|A2A_TEST_PG_BIN))\b/gu;
const binaryGate = "ONEEARTH_A2A_TEST_PG_BIN";
const forwardedEnv = { PATH: process.env.PATH, LANG: "C", LC_ALL: "C" };
let interrupted;
let activeTest;
function signalGroup(pid, signal) {
  if (!pid) return false;
  try {
    process.kill(-pid, signal);
    return true;
  } catch (error) {
    if (error.code === "ESRCH") return false;
    throw error;
  }
}

function signalTest(test, signal) {
  if (!test || test.killSent) return false;
  try {
    const sent = signalGroup(test.pid, signal);
    if (signal === "SIGKILL" && sent) test.killSent = true;
    return sent;
  } catch (error) {
    test.signalErrors.push(`${signal}: ${error.message}`);
    return false;
  }
}

async function settleGroup(test) {
  if (signalTest(test, "SIGTERM")) {
    // macOS Seatbelt can deny signal 0 even when termination is permitted.
    await delay(1000);
    signalTest(test, "SIGKILL");
  }
  if (test.killSent) await delay(100);
}

function checkRegistry() {
  for (const entry of readdirSync(join(repo, "server"))) {
    if (!entry.endsWith(".test.ts")) continue;
    const file = `server/${entry}`;
    const source = readFileSync(join(repo, file), "utf8");
    const declared = [...new Set([...source.matchAll(gatePattern)].map(match => match[1]))].sort();
    if (JSON.stringify(declared) !== JSON.stringify(pgTestCases[file] ?? [])) {
      throw Error(`PostgreSQL test inventory is stale for ${file}. Update scripts/testing/pg-test-cases.mjs.`);
    }
  }
  for (const file of Object.keys(pgTestCases)) {
    if (!existsSync(join(repo, file))) throw Error(`Registered PostgreSQL test file is missing: ${file}`);
  }
}

function parseTap(tap) {
  const totals = {};
  for (const name of ["tests", "pass", "fail", "cancelled", "skipped", "todo"]) {
    const match = tap.match(new RegExp(`^# ${name} (\\d+)$`, "mu"));
    if (!match) return null;
    totals[name] = Number(match[1]);
  }
  return totals;
}

async function runFile(file, env, logPath) {
  const child = spawn(process.execPath, ["--import", "./scripts/test-legacy-executor.mjs", "--import", "tsx",
    "--test", "--test-reporter=tap", "--test-concurrency=1", file], {
    cwd: repo, env, detached: true, stdio: ["ignore", "pipe", "pipe"],
  });
  const output = [];
  for (const stream of [child.stdout, child.stderr]) stream.on("data", chunk => output.push(chunk));
  const test = { pid: child.pid, killSent: false, signalErrors: [] };
  let closeDeadline;
  let escalation;
  let stopWaiting;
  const closeExpired = new Promise(resolve => { stopWaiting = resolve; });

  function hardStop() {
    if (closeDeadline !== undefined) return;
    signalTest(test, "SIGKILL");
    closeDeadline = setTimeout(() => stopWaiting(null), 1000);
  }

  test.requestStop = () => {
    if (escalation !== undefined || closeDeadline !== undefined) return;
    signalTest(test, "SIGTERM");
    escalation = setTimeout(hardStop, 1000);
  };
  activeTest = test;

  let timedOut = false;
  const timeLimit = setTimeout(() => {
    timedOut = true;
    hardStop();
  }, 90_000);
  let exit;
  let signal;
  let spawnError;
  let closeMissing = false;
  try {
    const closed = await Promise.race([once(child, "close"), closeExpired]);
    if (closed) [exit, signal] = closed;
    else closeMissing = true;
  } catch (error) {
    spawnError = error.message;
  } finally {
    clearTimeout(timeLimit);
    clearTimeout(escalation);
    clearTimeout(closeDeadline);
    activeTest = undefined;
    if (closeMissing) {
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
    }
    await settleGroup(test);
  }
  const tap = Buffer.concat(output).toString("utf8");
  writeFileSync(logPath, tap);
  const counts = parseTap(tap);
  const skips = [...tap.matchAll(/^\s*ok \d+ - (.+?) # SKIP(?: (.*))?$/gmu)].map(match => ({
    test: match[1], reason: match[2] || "The test did not report a skip reason.",
  }));
  const error = spawnError || (timedOut ? "File exceeded its 90-second limit." : signal ? `File stopped by ${signal}.` : undefined);
  const unexpectedSkips = skips.filter(({ test, reason }) => optionalPgTestCases[file]?.[test] !== reason);
  const cleanupErrors = [...test.signalErrors];
  if (closeMissing) cleanupErrors.push("Did not observe the test process close after SIGKILL.");
  const cleanupError = cleanupErrors.length ? cleanupErrors.join("; ") : undefined;
  const passed = !error && !cleanupError && exit === 0 && counts?.tests > 0 && !counts.fail && !counts.cancelled && !counts.todo &&
    counts.skipped === skips.length && !unexpectedSkips.length;
  return { file, result: passed ? "passed" : "failed", exit, signal, error, cleanupError, signalErrors: test.signalErrors, counts, skips, unexpectedSkips, log: logPath };
}

function isolatedEnv(root) {
  return { ...forwardedEnv, HOME: root, TMPDIR: root, TMP: root, TEMP: root };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    console.log("Usage: npm run test:pg -- [--list] [--output DIRECTORY] [server/example.test.ts ...]");
    return;
  }
  checkRegistry();
  if (args.length === 1 && args[0] === "--list") {
    console.log(JSON.stringify({ required: Object.keys(pgTestCases).filter(file => !pendingPgTestCases[file]),
      gates: pgTestCases, pending: pendingPgTestCases, optional: optionalPgTestCases }, null, 2));
    return;
  }
  const outputIndex = args.indexOf("--output");
  let output;
  if (outputIndex >= 0) {
    const path = args[outputIndex + 1];
    if (!path || path.startsWith("--")) throw Error("--output needs a directory.");
    output = resolve(path);
    args.splice(outputIndex, 2);
  }
  const files = args.length ? [...new Set(args)] : Object.keys(pgTestCases).filter(file => !pendingPgTestCases[file]);
  for (const file of files) {
    if (!Object.hasOwn(pgTestCases, file)) throw Error(`Not a registered PostgreSQL test: ${file}`);
    if (pendingPgTestCases[file]) throw Error(`${file} is pending: ${pendingPgTestCases[file]}`);
  }
  if (process.platform === "win32") throw Error("The PostgreSQL test runner requires POSIX process groups.");
  if (process.getuid() === 0) throw Error("Run PostgreSQL tests as a non-root user.");
  if (!existsSync(join(repo, "node_modules", "tsx", "package.json"))) throw Error("Install the locked dependencies with npm ci first.");
  if (existsSync(join(repo, ".env"))) throw Error("Run PostgreSQL tests from a checkout without a product .env file.");
  validatePgTestDsnEnvironment(process.env);
  for (const name of Object.keys(process.env)) {
    if (/^(?:DATABASE_URL|ONEEARTH_[A-Z0-9_]+_DATABASE_URL)$/u.test(name) && !name.endsWith("_TEST_DATABASE_URL")) {
      throw Error(`Refusing inherited ${name}. The test runner provisions its own PostgreSQL resources.`);
    }
  }
  const pgBin = findPgBin();
  output ??= mkdtempSync("/tmp/oneearth-pg-results-");
  mkdirSync(output, { recursive: true });
  if (existsSync(join(output, "report.json"))) throw Error("Choose an output directory without a previous report.json.");
  const root = mkdtempSync("/tmp/oneearth-pg-test-");
  const env = isolatedEnv(root);
  const report = { resourceRoot: root, files: [], pending: pendingPgTestCases, optional: optionalPgTestCases, errors: [], cleanup: false, aborted: null };
  const interrupt = signal => {
    interrupted = signal;
    activeTest?.requestStop();
  };
  const onInt = () => interrupt("SIGINT");
  const onTerm = () => interrupt("SIGTERM");
  process.on("SIGINT", onInt);
  process.on("SIGTERM", onTerm);
  console.log(`PostgreSQL test logs: ${output}`);
  try {
    const cluster = await startPgCluster(pgBin, root, env);
    report.postgres = { version: cluster.version, host: "127.0.0.1", port: cluster.port };
    for (const file of files) {
      if (interrupted) break;
      const caseRoot = mkdtempSync(join(root, "case-"));
      const caseEnv = isolatedEnv(caseRoot);
      const gates = pgTestCases[file];
      const database = gates.some(gate => gate !== binaryGate) ? cluster.database() : undefined;
      for (const gate of gates) caseEnv[gate] = gate === binaryGate ? pgBin : database.url;
      const result = await runFile(file, caseEnv, join(output, basename(file, ".test.ts") + ".tap"));
      report.files.push({ ...result, database: database?.name, gates });
      if (result.cleanupError) report.errors.push(`Could not stop test processes for ${file}: ${result.cleanupError}`);
      stopOwnedPgClusters(pgBin, env, caseRoot);
      rmSync(caseRoot, { recursive: true, force: true });
      const counts = result.counts ? `${result.counts.pass} passed, ${result.counts.fail} failed, ${result.counts.skipped} skipped` : "no TAP summary";
      console.log(`${result.result === "passed" ? "PASS" : "FAIL"} ${file} (${counts})`);
      for (const skip of result.skips) console.log(`  SKIP ${skip.test}: ${skip.reason}`);
      if (result.result === "failed") console.log(`  ${result.error ?? "See TAP log."} ${result.log}`);
    }
  } catch (error) {
    report.errors.push(error.message);
  } finally {
    try {
      stopOwnedPgClusters(pgBin, env, root);
      rmSync(root, { recursive: true, force: true });
      report.cleanup = !report.files.some(file => file.cleanupError);
    } catch (error) {
      report.errors.push(`Could not clean test resources in ${root}: ${error.message}`);
    }
    report.aborted = interrupted ?? null;
    const totals = { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0, todo: 0 };
    for (const file of report.files) {
      if (file.counts) for (const field of Object.keys(totals)) totals[field] += file.counts[field];
    }
    report.totals = totals;
    report.expectedFiles = files.length;
    report.failedFiles = report.files.filter(file => file.result === "failed").length;
    const success = report.files.length === files.length && !report.failedFiles && !report.errors.length && !interrupted;
    writeFileSync(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
    for (const error of report.errors) console.error(error);
    for (const [file, reason] of Object.entries(report.pending)) console.log(`PENDING ${file}: ${reason}`);
    console.log(`${report.files.length}/${files.length} files finished, ${report.failedFiles} failed. ${totals.pass} passed, ${totals.fail} failed, ${totals.cancelled} cancelled, ${totals.skipped} skipped, ${totals.todo} todo.`);
    console.log(`PostgreSQL cleanup: ${report.cleanup ? "complete" : "failed"}. Report: ${join(output, "report.json")}`);
    process.exitCode = success ? 0 : interrupted === "SIGINT" ? 130 : interrupted ? 143 : 1;
    process.off("SIGINT", onInt);
    process.off("SIGTERM", onTerm);
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
