import assert from "node:assert/strict";
import {candidateGit, isolatedNode, reserveSpatialWorkbench, sandbox, verifiedPolicy, verifyBrowsers, spatialBrowserChecks} from "./testing/candidate-seatbelt.mjs";
import {acceptPreflight, beforeTask, closeServers, enterCandidate, v12Options, withCleanup} from "./testing/candidate-gates.mjs";
import {spawn, execFileSync} from "node:child_process";
import {createHash, randomBytes} from "node:crypto";
import {once} from "node:events";
import {accessSync, constants, existsSync, mkdirSync, mkdtempSync, openSync, closeSync,
  readFileSync, realpathSync, writeFileSync, rmSync} from "node:fs";
import {createServer} from "node:net";
import {homedir} from "node:os";
import {basename, dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {setTimeout as delay} from "node:timers/promises";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const values = v12Options(process.argv.slice(2));
assert.ok(values.output, "Choose a new output directory with --output");
const output = resolve(values.output);
if (values["test-nested-denial"]) {
  // The negative test writes only to its new child of root(t), never to a lock path.
  assert.equal(basename(output), "nested");
  assert.match(realpathSync(dirname(output)), new RegExp("^/private/tmp/oneearth-candidate-[A-Za-z0-9]+$","u"));
}
mkdirSync(output); // Existing output is always rejected, preserving its evidence.
const report = {phase: "preflight", passed: false, errors: [], cleanupErrors: [], commands: [], stages: []};
const children = [];
const ports = [11904, 11905, 11906, 11907, 56578];
const lock = "/tmp/oneearth-v12-fixed-ports.lock";
let lockOwned = false;
let scratch;
let bin;
let isolatedEnv;
let socketPolicy;
function pgCommand(tool, args) {
  return execFileSync(sandbox, ["-p", socketPolicy, join(bin, tool), ...args],
    {env: isolatedEnv, timeout:30000, stdio:"pipe"});
}
let interrupted;
const abort = new AbortController();
const stop = signal => {interrupted = signal; abort.abort(Error(signal));};
const onTerm = () => stop("SIGTERM");
const onInt = () => stop("SIGINT");
process.on("SIGTERM", onTerm);
process.on("SIGINT", onInt);
const save = () => writeFileSync(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
function processes() {
  return execFileSync("/bin/ps", ["-axo", "pid=,ppid=,lstart="], {encoding: "utf8", timeout: 3000})
    .trim().split("\n").map(line => {
      const [, pid, ppid, born] = /^\s*(\d+)\s+(\d+)\s+(.+)$/u.exec(line);
      return {pid: Number(pid), ppid: Number(ppid), born};
    });
}
function rememberChildren(child, all = processes()) {
  // Never rediscover descendants through a dead/reused root or overwrite identity.
  if (child.outcome || child.child.exitCode !== null || child.child.signalCode !== null) return;
  const rootRow = all.find(row => row.pid === child.pid);
  if (!rootRow || (child.rootIdentity && !sameProcess(child.rootIdentity, all))) return;
  child.rootIdentity ??= rootRow;
  const owned = new Set([child.pid]);
  let changed;
  do {
    changed = false;
    for (const row of all) if (owned.has(row.ppid) && !owned.has(row.pid)) {
      const previous = child.owned.get(row.pid);
      if (previous && previous.born !== row.born) continue;
      owned.add(row.pid); changed = true;
    }
  } while (changed);
  for (const row of all) if (owned.has(row.pid) && !child.owned.has(row.pid)) child.owned.set(row.pid, row);
}
function sameProcess(row, all) {
  return all.some(current => current.pid === row.pid && current.born === row.born);
}
async function closeChild(child) {
  rememberChildren(child);
  const signalOwned = signal => {
    const all = processes();
    child.signals ??= [];
    child.signals.push(signal);
    for (const row of [...child.owned.values()].reverse()) if (sameProcess(row, all)) {
      try {process.kill(row.pid, signal);} catch (error) {if (error.code !== "ESRCH") throw error;}
    }
  };
  signalOwned("SIGTERM");
  let all = processes();
  for (let i = 0; i < 40 && [...child.owned.values()].some(row => sameProcess(row, all)); i++) {
    await delay(100); all = processes();
  }
  if ([...child.owned.values()].some(row => sameProcess(row, all))) signalOwned("SIGKILL");
  for (let i = 0; i < 20 && [...child.owned.values()].some(row => sameProcess(row, all)); i++) {
    await delay(100); all = processes();
  }
  child.cleanup = [...child.owned.values()].every(row => !sameProcess(row, all));
  Object.assign(report.commands.find(command => command.pid === child.pid), {
    cleanup: child.cleanup, outcome: child.outcome, signals: child.signals, ownedPids: [...child.owned.keys()],
  });
  if (!child.cleanup) throw Error("Owned process did not exit: " + child.pid);
}
function launch(label, args, env) {
  abort.signal.throwIfAborted();
  const fd = openSync(join(output, label + ".log"), "wx", 0o600);
  let child;
  try {child = spawn(sandbox, args, {cwd: root, env, detached: true, stdio: ["ignore", fd, fd]});}
  finally {closeSync(fd);}
  const item = {pid: child.pid, child, owned: new Map(), outcome: undefined};
  item.closed = new Promise(done => {
    child.once("error", error => {item.outcome = {error: error.code}; done();});
    child.once("close", (code, signal) => {item.outcome = {code, signal}; done();});
  });
  children.push(item);
  report.commands.push({label, pid: child.pid, args});
  rememberChildren(item);
  return item;
}
async function waitUntil(probe, label, timeout, child) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    abort.signal.throwIfAborted();
    for (const owned of children) rememberChildren(owned);
    if (child?.outcome) throw Error(label + " exited: " + JSON.stringify(child.outcome));
    if (await probe()) return;
    if (child) rememberChildren(child);
    await delay(100);
  }
  throw Error(label + " timed out");
}
async function checkFree(port) {
  const listener = createServer();
  await withCleanup(async () => {
    await new Promise((yes, no) => {
      listener.once("error", no);
      listener.listen(port, "127.0.0.1", yes);
    }).catch(error => { throw Error("external-port-occupied: " + port + " (" + error.code + ")"); });
  }, () => closeServers([listener]), report.cleanupErrors);
}
async function cleanupSelfTest(offline) {
  const control = spawn(sandbox, ["-p", offline, process.execPath, "-e", "setInterval(()=>{},1000)"], {detached:true, stdio:"ignore", env:{PATH:process.env.PATH}});
  const controlRow = processes().find(row => row.pid === control.pid);
  assert.ok(controlRow);
  try {
    const cooperative = launch("cooperative", ["-p", offline, process.execPath, "-e", "setInterval(()=>{},1000)"], {PATH:process.env.PATH});
    await waitUntil(() => cooperative.owned.size > 0, "Cooperative handshake", 3000, cooperative);
    await closeChild(cooperative);
    assert.deepEqual(cooperative.signals, ["SIGTERM"]);
    children.splice(children.indexOf(cooperative),1);
    const code = `const {spawn}=require('node:child_process');process.on('SIGTERM',()=>{});spawn(process.execPath,['-e',"process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],{stdio:'ignore'});setInterval(()=>{},1000);`;
    const stubborn = launch("stubborn", ["-p", offline, process.execPath, "-e", code], {PATH:process.env.PATH});
    await waitUntil(() => {rememberChildren(stubborn); return stubborn.owned.size >= 2;}, "Stubborn child handshake", 5000, stubborn);
    await delay(300); // Child has installed its TERM handler.
    const size = stubborn.owned.size;
    const simulatedReuse = processes().map(row => row.pid === stubborn.pid ? {...row, born:"foreign-reused-root"} : row);
    simulatedReuse.push({pid:control.pid, ppid:stubborn.pid, born:controlRow.born});
    rememberChildren(stubborn, simulatedReuse);
    assert.equal(stubborn.owned.size, size);
    assert.equal(stubborn.owned.has(control.pid), false);
    await closeChild(stubborn);
    assert.deepEqual(stubborn.signals, ["SIGTERM", "SIGKILL"]);
    assert.equal(sameProcess(controlRow, processes()), true, "Foreign control was harmed");
    report.cleanupSelfTest = {cooperativeTermOnly:true, stubbornRemoved:true, controlSurvived:true, reusedRootRejected:true, signals:stubborn.signals};
    children.splice(children.indexOf(stubborn),1);
  } finally {
    if (sameProcess(controlRow, processes())) control.kill("SIGTERM");
    await Promise.race([once(control,"close"), delay(2000)]);
    assert.equal(sameProcess(controlRow, processes()), false, "Control cleanup failed");
  }
}
async function main() {
  assert.equal(process.platform, "darwin", "This adapter requires macOS Seatbelt");
  accessSync("/usr/bin/sandbox-exec", constants.X_OK);
  assert.equal(existsSync(join(root, ".env")), false, "Product .env is forbidden");
  const forbidden = ["DATABASE_URL", "PGHOST", "PGPORT", "PGDATABASE", "PGUSER", "PGPASSWORD",
    "ONEEARTH_CREDENTIALS_FILE", "ONEEARTH_USE_EXISTING_ACCESS", "ONEEARTH_RUNTIME_DATABASE_URL",
    "ONEEARTH_DISCOVERY_DATABASE_URL", "ONEEARTH_SPATIAL_DATABASE_URL"];
  assert.ok(!forbidden.some(name => process.env[name] !== undefined), "Inherited product/PG configuration is forbidden");
  return enterCandidate(values, report, () => candidateGit(root, ["rev-parse", "HEAD"]), runCandidate);
}

async function runCandidate(sha) {
  const readGit = args => candidateGit(root, args);
  const tree = readGit(["rev-parse", "HEAD^{tree}"]);
  report.identity = {sha, tree, expectedSha: values.sha ?? null, expectedTree: values.tree ?? null,
    worktreeStatus: readGit(["status", "--porcelain=v1", "--untracked-files=all"]),
    candidateStatus: "worktree-trial; not a clean integrated candidate"};
  if (values.sha !== undefined) assert.equal(sha, values.sha, "Git HEAD differs from --sha expectation");
  if (values.tree !== undefined) assert.equal(tree, values.tree, "Git tree differs from --tree expectation");
  const offline = await verifiedPolicy(output, "offline");
  if (values["cleanup-self-test"]) {await cleanupSelfTest(offline); report.passed = true; return;}
  assert.match(sha, /^[a-f0-9]{40}$/u); assert.match(tree, /^[a-f0-9]{40}$/u);
  assert.ok(existsSync(join(root, "dist/index.html")), "Build this candidate before running");
  bin = isolatedNode(offline, root, {PATH: process.env.PATH,
    ONEEARTH_A2A_TEST_PG_BIN: process.env.ONEEARTH_A2A_TEST_PG_BIN},
    'import {findPgBin} from "./scripts/testing/pg-test-cluster.mjs"; console.log(findPgBin())');
  const chrome = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  accessSync(chrome, constants.X_OK);
  const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(homedir(), "Library/Caches/ms-playwright");
  // Serialize all users of these fixed ports without touching a stale/foreign lock.
  try {mkdirSync(lock); lockOwned = true;}
  catch (error) {throw Error("fixture-lock-held: " + lock + " (" + error.code + ")");}
  writeFileSync(join(lock, "owner.json"), JSON.stringify({pid: process.pid, output}));
  for (const port of ports) await checkFree(port);
  report.inputs = {sha, tree, node: process.version, platform: process.platform, chrome,
    browsers, pg: execFileSync(sandbox, ["-p", offline, join(bin,"postgres"), "--version"],
      {env:{PATH:process.env.PATH},encoding:"utf8",timeout:5000}).trim(),
    lockSha256: createHash("sha256").update(readFileSync(join(root, "package-lock.json"))).digest("hex"),
    indexSha256: createHash("sha256").update(readFileSync(join(root, "dist/index.html"))).digest("hex")};
  scratch = mkdtempSync("/tmp/oneearth-v12-seatbelt-");
  for (const name of ["home", "tmp", "socket", "state", "data"]) mkdirSync(join(scratch, name));
  report.owned = {scratch, ports};
  isolatedEnv = {PATH: process.env.PATH, HOME: join(scratch, "home"), TMPDIR: join(scratch, "tmp")};
  report.phase = "isolation"; save();
  const policy = await verifiedPolicy(output, "controller", [56578,11904,11905], {bindPorts:[11904,11905],negativePort:11906});
  const browserPorts = [11904,11905,11907];
  const browserPolicy = await verifiedPolicy(output, "browser", browserPorts, {browser:true,bindPorts:[11907],negativePort:11906});
  socketPolicy = await verifiedPolicy(output, "database", [], {socketRoot:join(scratch,"socket"),bindPorts:[56578]});
  const browserEnv = {...isolatedEnv, CHROME_PATH:chrome, PLAYWRIGHT_BROWSERS_PATH:browsers};
  // Both real-engine checks must finish under the fixed-port lock before initdb.
  const proof = await beforeTask({
    reserve:reserveSpatialWorkbench, signal:abort.signal, cleanupErrors:report.cleanupErrors,
    spatial:spatialBrowserChecks(output, browserEnv),
    task:() => verifyBrowsers(output, "task", browserEnv, browserPorts, 11907, [11907]),
    taskPolicy:browserPolicy,
  });
  if (acceptPreflight(report, proof, abort.signal, values.preflight)) return;
  abort.signal.throwIfAborted();
  report.phase = "postgres"; save();
  pgCommand("initdb", ["-D", join(scratch, "pg"), "-U", "oneearth_fixture",
    "-A", "trust", "--no-locale", "--encoding=UTF8"]);
  pgCommand("pg_ctl", ["-D", join(scratch, "pg"), "-l", join(output, "postgres.log"),
    "-t", "10", "-w", "start", "-o", "-h 127.0.0.1 -p 56578 -k " + join(scratch, "socket")]);
  const database = "oneearth_product_chain_test_" + randomBytes(6).toString("hex");
  report.owned.database = database;
  report.owned.pgPid = Number(readFileSync(join(scratch, "pg/postmaster.pid"), "utf8").split("\n")[0]);
  pgCommand("createdb", ["-h", join(scratch, "socket"), "-p", "56578", "-U", "oneearth_fixture", database]);
  const evidence = join(output, "controller"); mkdirSync(evidence);
  const env = {...isolatedEnv, NODE_ENV: "production", PORT: "11904", ONEEARTH_HOST: "127.0.0.1",
    ONEEARTH_STATE_DIR: join(scratch, "state"), ONEEARTH_DATA_DIR: join(scratch, "data"),
    ONEEARTH_DIST_DIR: join(root, "dist"),
    ONEEARTH_RUNTIME_DATABASE_URL: "postgresql://oneearth_fixture@127.0.0.1:56578/" + database,
    ONEEARTH_DISCOVERY_URL: "http://127.0.0.1:11905", ONEEARTH_SPATIAL_URL: "http://127.0.0.1:11905",
    ONEEARTH_PRODUCT_FIXTURE: "loopback-only", DEEPSEEK_API_KEY: "ONEEARTH_PRODUCT_FIXTURE_ONLY",
    ONEEARTH_DISCOVERY_RECOVERY_TOKEN: "fixture-only-" + randomBytes(24).toString("hex"),
    ONEEARTH_PRODUCT_EVIDENCE: evidence, ONEEARTH_PRODUCT_TREE: tree,
    ONEEARTH_PRODUCT_DIST_SHA: report.inputs.indexSha256};
  report.phase = "controller-startup"; save();
  const controller = launch("controller-process", ["-p", policy, process.execPath, "--import", "tsx",
    "scripts/isolated-product-chain/controller.mjs"], env);
  await waitUntil(async () => {
    if (!existsSync(join(evidence, "manifest.json"))) return false;
    try {
      return isolatedNode(policy, root, isolatedEnv,
        'const r=await fetch("http://127.0.0.1:11904/api/health",{redirect:"error",signal:AbortSignal.timeout(1000)}); console.log(r.ok)') === "true";
    } catch {return false;}
  }, "Controller readiness", 60000, controller);
  report.manifest = JSON.parse(readFileSync(join(evidence, "manifest.json"), "utf8"));
  report.phase = "browser"; save();
  const browserEvidence = join(output, "browser"); mkdirSync(browserEvidence);
  const browser = launch("browser", ["-p", browserPolicy, process.execPath,
    "scripts/isolated-product-chain/browser.mjs", "--disconnect"], {
    ...browserEnv,
    ONEEARTH_PRODUCT_URL: "http://127.0.0.1:11904", ONEEARTH_PRODUCT_BROWSER_EVIDENCE: browserEvidence,
  });
  await waitUntil(() => !!browser.outcome, "Four browser scenarios", 180000);
  report.browserExit = browser.outcome;
  assert.equal(browser.outcome.code, 0, "Browser runner failed");
  for (const engine of ["chromium", "webkit"]) for (const scene of ["normal", "disconnect"]) {
    const result = JSON.parse(readFileSync(join(browserEvidence, engine + "-" + scene + ".json")));
    assert.equal(result.passed, true);
    assert.deepEqual(result.rawVerification.issues, []);
    report.stages.push({engine, scene, runId: result.identity.runId, passed: true});
  }
  report.phase = "persistence-audit"; save();
  report.persistence = JSON.parse(isolatedNode(socketPolicy, root, isolatedEnv,
    'import {auditPersistence} from "./scripts/testing/v12-persistence-audit.mjs"; console.log(JSON.stringify(await auditPersistence(JSON.parse(process.argv[1]))))',
    [JSON.stringify({output,database,host:join(scratch,"socket"),port:56578})]));
  report.passed = true;
}
try {await main();}
catch (error) {report.errors.push(error.message);}
finally {
  for (const child of children.toReversed()) {
    try {await closeChild(child);} catch (error) {report.cleanupErrors.push(error.message);}
  }
  if (scratch) {
    if (socketPolicy) try {
      isolatedNode(socketPolicy, root, isolatedEnv,
        'import {stopOwnedPgClusters} from "./scripts/testing/pg-test-cluster.mjs"; stopOwnedPgClusters(process.argv[1],process.env,process.argv[2])',
        [bin,scratch]);
    } catch (error) {report.cleanupErrors.push(error.message);}
    report.postcheck = {};
    for (const port of ports) {
      try {await checkFree(port); report.postcheck[port] = true;}
      catch {report.postcheck[port] = false; report.cleanupErrors.push("Port remains occupied: " + port);}
    }
    if (!report.cleanupErrors.length) rmSync(scratch, {recursive: true});
    report.scratchRemoved = !existsSync(scratch);
  }
  if (lockOwned) {
    const owner = JSON.parse(readFileSync(join(lock, "owner.json"), "utf8"));
    if (owner.pid === process.pid && owner.output === output && !report.cleanupErrors.length) {
      rmSync(lock, {recursive: true});
      report.lockReleased = true;
    }
    else if (owner.pid === process.pid && owner.output === output) report.lockReleased = false;
    else report.cleanupErrors.push("Lock ownership changed");
  }
  report.cleanup = report.cleanupErrors.length === 0;
  report.interrupted = interrupted ?? null;
  if (!report.cleanup || report.interrupted) report.passed = false;
  report.phase = "finished";
  save();
  process.off("SIGTERM", onTerm); process.off("SIGINT", onInt);
}
console.log(JSON.stringify({output, passed: report.passed, cleanup: report.cleanup, errors: report.errors}));
process.exitCode = interrupted === "SIGTERM" ? 143 : interrupted === "SIGINT" ? 130
  : Number(!report.passed || !report.cleanup);
