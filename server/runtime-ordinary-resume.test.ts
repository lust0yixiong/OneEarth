import test from "node:test";
import assert from "node:assert/strict";
import express, {type NextFunction, type Request, type Response} from "express";
import {Pool} from "pg";
import {createWriteStream} from "node:fs";
import {finished as finishedStream} from "node:stream/promises";
import {setTimeout as delay} from "node:timers/promises";
import {isRuntimeStep} from "./runtime-step";
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import {once} from "node:events";
import {createHash, randomUUID} from "node:crypto";
import {mkdir,mkdtemp,writeFile,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {openTaskStore,workTasks,type TaskStore} from "./task-store";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeWorkerRunner} from "./runtime-worker-runner";
import {closeRuntimeModelCapacity} from "./runtime-model-capacity";
import type {RuntimeServices,RuntimeTurnInput} from "./runtime-turn";
import {emptyFilters} from "../src/domain/spatial";
import {discoveryRequestFingerprint} from "./discovery-request-fingerprint";
import type {PaperRecord} from "../src/domain/paper-record";
const fixture=process.env.ONEEARTH_RUNTIME_TEST_DATABASE_URL;
const paper:PaperRecord={id:"earthnano:"+"a".repeat(64),dsKey:"doi:10.9999/controlled",papers:1,paperTitle:"Controlled publication",studyContext:"",points:[],need:{product:"Controlled authorized material",name:"Dataset",type:"Dataset",source:"文献资料",status:"Published",detail:"Controlled catalogue metadata only",profile:{role:"data",spatial:"coverage",coverage:"world",access:"Public",limitation:"Only catalogue metadata"},tabs:[{kind:"table",label:"论文用法（本页）",rows:[["paper","use","x","","paper-id","dataset-id"]]}]}};
const plan={action:"search",goal:"查找已授权的资料",evidenceNeed:"discover",targets:[],reason:"需要实际材料",clarification:null,researchIntent:{purpose:"查找已授权的资料",task:"查找已授权的资料",region:null,time:null,months:[]},conversationContext:"查找已授权的资料",evidenceGap:"需要实际来源记录"};
function input():RuntimeTurnInput{return {query:"查找已授权的资料",conversationId:randomUUID(),turnId:randomUUID(),history:[],config:{executor:"codex",model:"gpt-6-luna"},context:{filters:emptyFilters(),caseId:null,selection:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"controlled"}}};}

async function installFixedModel(dir: string, log: string) {
 const cli=`#!${process.execPath}\nimport fs from 'node:fs';import {createHash} from 'node:crypto';let prompt='';for await(const part of process.stdin)prompt+=part;let kind='plan',answer=${JSON.stringify(plan)};
if(prompt.includes('"remainingModelCalls"')&&prompt.includes('"exactReadTargets"')){kind='evidence';answer={action:'answer',targets:[],gap:null,clarification:null,reason:'已有材料足够给目录层答复'};}
else if(prompt.includes('calculationRequests')&&prompt.includes('sections')){kind='answer';let value;try{value=JSON.parse(prompt.slice(prompt.lastIndexOf('\\n')+1));}catch{}const ref=value?.catalogue?.[0]?.ref||'S1';answer={message:'已取得受控目录记录。['+ref+']',sections:[],limitation:'仅目录元数据，未读取原始文件。',followUp:'',researchNotes:[],calculationRequests:[]};}
fs.appendFileSync(${JSON.stringify(log)},JSON.stringify({kind,hash:createHash('sha256').update(prompt).digest('hex')})+'\\n');process.stdout.write(JSON.stringify(answer));`;
 await writeFile(path.join(dir,"codex"),cli,{mode:0o700});
}

const modes = ["accepted-restart", "lost-accepted", "missing-resend", "unknown-no-resend", "cancel-after-accept"] as const;
type Mode = (typeof modes)[number];
type Method = "post" | "lookup" | "get" | "cancel";
type Attempt = {method: Method; id?: string; outcome: number | "response-lost"; state?: string; envelopeSha256?: string};
const recoveryToken = "controlled-recovery-token-".repeat(2);

async function isolateDatabase(dsn: string, cleanups: Array<() => Promise<void>>) {
 const url = new URL(dsn);
 assert.ok(["postgres:", "postgresql:"].includes(url.protocol));
 assert.equal(url.hostname, "127.0.0.1");
 assert.ok(url.port, "Specify the isolated PostgreSQL port explicitly");
 assert.ok(!url.search, "Use a direct test DSN without connection overrides");
 assert.match(url.pathname, /^\/oneearth_[a-z0-9_]*test(?:_[a-z0-9_]+)?$/u);
 const admin = new Pool({connectionString: dsn, connectionTimeoutMillis: 3000, query_timeout: 4000});
 cleanups.push(() => admin.end());
 const database = "oneearth_worker_test_" + randomUUID().replaceAll("-", "");
 await admin.query("CREATE DATABASE " + database);
 cleanups.push(async () => {
  await admin.query("DROP DATABASE " + database);
  assert.equal((await admin.query("SELECT 1 FROM pg_database WHERE datname=$1", [database])).rowCount, 0);
 });
 url.pathname = "/" + database;
 return {dsn: url.href, database};
}

function discoveryFixture(mode: Mode, recordAttempt: (attempt: Attempt) => void) {
 const app = express();
 const attempts: Attempt[] = [];
 const postAttempts = new WeakMap<object, Attempt>();
 const envelopes: Record<string, any>[] = [];
 const remoteId = randomUUID(), contextId = randomUUID();
 const routeErrors: string[] = [];
 let ready = false, accepted = false, acceptances = 0, stops = 0;
 const material = {plan: {dataQuestion: plan.goal, questionMode: "preserve", paper: {region: [], facets: []}, web: [],
  researchIntent: plan.researchIntent, conversationContext: plan.conversationContext, hainaQueries: [], paperQueries: [], webQueries: []},
  papers: [paper], haina: [], searches: [], sourceStatus: [{source: "文献资料", status: "done", count: 1}], issues: []};
 const remoteState = () => stops ? "TASK_STATE_CANCELED" : ready ? "TASK_STATE_COMPLETED" : "TASK_STATE_WORKING";
 const task = () => ({id: remoteId, contextId, status: {state: remoteState()}, artifacts: ready ? [{artifactId: "actual-result",
  parts: [{data: {kind: "oneearth.discovery.event.v1", event: {seq: 1, result: material}}}]}] : []});
 const observe = (method: Method, res: Response, id?: string) => {
  const attempt: Attempt = {method, id, outcome: "response-lost"};
  attempts.push(attempt);
  res.once("finish", () => { attempt.outcome = res.statusCode; });
  res.once("close", () => recordAttempt(attempt));
  return attempt;
 };
 const parseMessage = express.json({type: "application/a2a+json", verify(req, _res, bytes) {
  postAttempts.get(req)!.envelopeSha256 = createHash("sha256").update(bytes).digest("hex");
 }});
 app.post("/message:send", (req, res, next) => {
  postAttempts.set(req, observe("post", res));
  next();
 }, parseMessage, (req, res) => {
  const attempt = postAttempts.get(req)!;
  attempt.id = req.body?.message?.messageId;
  envelopes.push(req.body);
  assert.equal(req.body.configuration.returnImmediately, true);
  assert.equal(req.body.message.parts[0].data.kind, "oneearth.discovery.request.v1");
  if (envelopes.length === 1 && ["lost-accepted", "missing-resend", "unknown-no-resend"].includes(mode)) {
   if (mode !== "missing-resend") { accepted = true; acceptances++; }
   res.destroy();
   return;
  }
  if (accepted) { res.sendStatus(409); return; }
  accepted = true;
  acceptances++;
  attempt.state = remoteState();
  res.type("application/a2a+json").json({task: task()});
 });
 app.get("/internal/discovery-delegations/:id", (req, res) => {
  const attempt = observe("lookup", res, String(req.params.id));
  const original = envelopes[0]?.message;
  assert.equal(attempt.id, original?.messageId);
  const data = original.parts[0].data;
  assert.equal(req.get("x-oneearth-request-fingerprint"), discoveryRequestFingerprint(data.kind, data.input));
  assert.equal(req.get("authorization"), "Bearer " + recoveryToken);
  if (mode === "unknown-no-resend") { res.status(404).json({error: "ordinary not found"}); return; }
  if (accepted) res.json({taskId: remoteId, idempotentReplay: true});
  else res.status(404).json({code: "DELEGATION_NOT_FOUND", idempotentReplay: true});
 });
 app.get("/tasks/:id", (req, res) => {
  const attempt = observe("get", res, String(req.params.id));
  if (!accepted || attempt.id !== remoteId) { res.sendStatus(404); return; }
  attempt.state = remoteState();
  res.type("application/a2a+json").json(task());
 });
 app.post(/^\/tasks\/([^/]+):cancel$/, (req, res) => {
  const attempt = observe("cancel", res, req.params[0]);
  if (!accepted || attempt.id !== remoteId) { res.sendStatus(404); return; }
  if (!stops) stops++;
  attempt.state = remoteState();
  res.type("application/a2a+json").json(task());
 });
 app.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
  routeErrors.push(error.message);
  res.sendStatus(500);
 });
 return {app, attempts, envelopes, remoteId, contextId, routeErrors,
  sideEffects: () => ({acceptances, stops}), release: () => { ready = true; }};
}

async function startWorker(cwd: string, env: NodeJS.ProcessEnv, workerLog: string, signal: AbortSignal,
 cleanups: Array<() => Promise<void>>) {
 const output = createWriteStream(workerLog, {flags: "a"});
 const child = spawn(process.execPath, ["--import", "./scripts/test-legacy-executor.mjs", "--import", "tsx", "server/runtime-worker.ts"],
  {cwd, env, stdio: ["ignore", "pipe", "pipe"]});
 let outputText = "", launchError: Error | undefined;
 child.once("error", error => { launchError = error; });
 child.stdout.pipe(output, {end: false});
 child.stderr.pipe(output, {end: false});
 child.stdout.on("data", chunk => { outputText = (outputText + chunk).slice(-2000); });
 const closed = new Promise<{code: number | null; signal: NodeJS.Signals | null}>(resolve =>
  child.once("close", (code, exitSignal) => resolve({code, signal: exitSignal})));
 let stopping: Promise<void> | undefined;
 const stop = () => stopping ??= (async () => {
  const stopDeadline = AbortSignal.timeout(5000);
  try {
   const finished = once(child, "close", {signal: stopDeadline}).catch(() => undefined);
   if (child.exitCode === null && child.signalCode === null && !launchError) child.kill("SIGTERM");
   const alreadyExited = child.exitCode !== null || child.signalCode !== null || !!launchError;
   if (!alreadyExited && !await finished) child.kill("SIGKILL");
   const exit = await Promise.race([closed, delay(1500, undefined, {ref: false})]);
   assert.ok(exit, "Worker did not exit after shutdown");
   assert.equal(exit.code, 0, "Worker did not exit cleanly");
  } finally {
   output.end();
   await finishedStream(output);
  }
 })();
 cleanups.push(stop);
 const deadline = performance.now() + 5400;
 while (!outputText.includes("OneEarth runtime worker started")) {
  if (launchError || child.exitCode !== null || child.signalCode !== null || performance.now() >= deadline) {
   assert.fail("Worker did not start; inspect " + workerLog);
  }
  await delay(30, undefined, {signal});
 }
 return {pid: child.pid, stop};
}

for (const mode of modes) test("ordinary production worker durable A2A: " + mode, {timeout: 25000}, async t => {
 const dir = await mkdtemp(path.join(tmpdir(), "oe-ordinary-resume-"));
 const output = process.env.ONEEARTH_RUNTIME_RESUME_EVIDENCE_DIR
  ? path.join(process.env.ONEEARTH_RUNTIME_RESUME_EVIDENCE_DIR, path.basename(dir) + "-" + mode) : dir;
 const cleanups: Array<() => Promise<void>> = [() => rm(dir, {recursive: true, force: true})];
 const prior = {...process.env};
 let database: string | undefined;
 const pids: number[] = [];
 const observations: unknown[] = [];
 t.after(async () => {
  const errors: unknown[] = [];
  for (const cleanup of cleanups.reverse()) {
   try { await cleanup(); } catch (error) { errors.push(error); }
  }
  for (const key of ["PATH", "ONEEARTH_DISCOVERY_URL", "ONEEARTH_DISCOVERY_RECOVERY_TOKEN", "ONEEARTH_RUNTIME_DATABASE_URL"]) {
   if (prior[key] === undefined) delete process.env[key];
   else process.env[key] = prior[key];
  }
  for (const pid of pids) {
   try {
    process.kill(pid, 0);
    errors.push(Error("Fixture worker still exists: " + pid));
   } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") errors.push(error);
   }
  }
  const summary = {mode, database: database ?? "sqlite", pids, cleanup: errors.length ? "failed" : "complete", observations};
  console.log(JSON.stringify(summary));
  if (output !== dir) await writeFile(path.join(output, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  if (errors.length) throw new AggregateError(errors, "Recovery fixture cleanup failed");
 });
 if (output !== dir) await mkdir(output, {recursive: true});
 const modelLog = path.join(output, "model.ndjson");
 await installFixedModel(dir, modelLog);
 const isolated = fixture && await isolateDatabase(fixture, cleanups);
 if (isolated) {
  database = isolated.database;
  process.env.ONEEARTH_RUNTIME_DATABASE_URL = isolated.dsn;
 } else delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;
 process.env.PATH = dir + path.delimiter + (prior.PATH ?? "");
 process.env.ONEEARTH_DISCOVERY_RECOVERY_TOKEN = recoveryToken;
 const discovery = discoveryFixture(mode, attempt => observations.push({http: {...attempt}}));
 const server = discovery.app.listen(0, "127.0.0.1");
 cleanups.push(async () => {
  server.closeAllConnections();
  if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  assert.equal(server.listening, false);
 });
 await once(server, "listening", {signal: t.signal});
 const address = server.address();
 assert.ok(address && typeof address !== "string");
 process.env.ONEEARTH_DISCOVERY_URL = "http://127.0.0.1:" + address.port;
 observations.push({discoveryPort: address.port, stateDir: dir});

 const open = () => isolated ? postgresTaskStore("runtime") : openTaskStore(path.join(dir, "runtime.sqlite"));
 let tasks: TaskStore = await open(), closed = false, launchCount = 0;
 const closeTasks = async () => { if (!closed) { await tasks.close(); closed = true; } };
 cleanups.push(closeRuntimeModelCapacity, closeTasks);
 const cwd = fileURLToPath(new URL("../", import.meta.url));
 async function start() {
  launchCount++;
  if (isolated) {
   const env = {PATH: process.env.PATH, TMPDIR: dir, ONEEARTH_RUNTIME_DATABASE_URL: isolated.dsn,
    ONEEARTH_DISCOVERY_URL: process.env.ONEEARTH_DISCOVERY_URL, ONEEARTH_DISCOVERY_RECOVERY_TOKEN: recoveryToken,
    ONEEARTH_STATE_DIR: path.join(dir, "worker-state")};
   const worker = await startWorker(cwd, env, path.join(output, "worker-" + launchCount + ".log"), t.signal, cleanups);
   if (worker.pid) pids.push(worker.pid);
   return worker.stop;
  }
  const services = {tasks, push: {latest: () => ({records: []})}, coverage: async () => undefined,
   researchRegionService: {locate: async () => null}, adminBoundaryDir: dir, canonicalCache: new Map()} as unknown as RuntimeServices;
  const runner = runtimeWorkerRunner(services);
  const shutdown = await workTasks(tasks, runner.run, {maintenance: runner.maintenance});
  let stopping: Promise<void> | undefined;
  const stop = () => stopping ??= shutdown();
  cleanups.push(stop);
  return stop;
 }
 const runId = randomUUID();
 assert.equal((await tasks.submit(runId, input())).status, "queued");
 async function until<T>(label: string, sample: () => Promise<T | undefined | false>): Promise<T> {
  const deadline = performance.now() + 5400;
  while (performance.now() < deadline) {
   const value = await sample();
   if (value) return value;
   await delay(30, undefined, {signal: t.signal});
  }
  assert.fail(label + ": " + JSON.stringify({status: (await tasks.get(runId))?.status, attempts: discovery.attempts}));
 }
 const phase = (event: Record<string, any>) => event.runtimePhase?.phase;
 const checkpoint = async () => {
  const saved = await tasks.step?.(runId);
  return isRuntimeStep(saved) ? saved : undefined;
 };
 let stop = await start();
 const expectedTerminal = mode === "unknown-no-resend" ? "failed" : mode === "cancel-after-accept" ? "cancelled" : "complete";
 let originalTerminal: Awaited<ReturnType<TaskStore["terminal"]>>;

 if (mode !== "unknown-no-resend") {
  const parked = await until("Original delegation was not durably parked", async () => {
   const binding = (await checkpoint())?.delegations[0]?.binding;
   if (!binding) return;
   const events = await tasks.events(runId, 0);
   const accepted = events.find(event => event.discoveryBinding?.discoveryId === discovery.remoteId);
   const waiting = accepted && events.find(event => event.seq > accepted.seq && event.workerReleased &&
    phase(event) === "waiting-discovery" && event.runtimePhase?.operation === "discover");
   if (waiting && discovery.attempts.some(attempt => attempt.method === "get" && attempt.state === "TASK_STATE_WORKING")) return {binding, seq: waiting.seq};
  });
  assert.deepEqual([parked.binding.discoveryId, parked.binding.contextId], [discovery.remoteId, discovery.contextId]);
  assert.equal(parked.binding.messageId, discovery.envelopes[0].message.messageId);
  observations.push({parked, runId});
  if (mode === "cancel-after-accept") {
   assert.ok(await tasks.finish(runId, "cancelled", {error: "任务已取消。", code: "cancelled"}));
   originalTerminal = await tasks.terminal(runId);
   await until("Original discovery cancellation was not durably reconciled", async () => {
    const saved = await checkpoint();
    if (!saved?.cancellation?.reconciled) return;
    if (!tasks.runtimeStatus) return true;
    return (await tasks.runtimeStatus(runId)).remoteStops?.some(row =>
     row.discoveryTaskId === discovery.remoteId && row.state === "confirmed" && row.remoteState === "TASK_STATE_CANCELED");
   });
  } else {
   const short = randomUUID();
   assert.equal((await tasks.submit(short, {...input(), query: "把地图移动到 120.2E, 30.3N"})).status, "queued");
   await until("Worker did not finish a second queued task while discovery waited", async () => (await tasks.get(short))?.status === "complete");
   assert.equal((await tasks.get(runId))?.status, "running");
   observations.push({shortTaskId: short, status: "complete"});
   if (mode === "accepted-restart") {
    await stop();
    await closeTasks();
    tasks = await open();
    closed = false;
    stop = await start();
   }
   discovery.release();
  }
 }
 const terminal = await until("Original task did not reach a terminal state", async () => {
  const current = await tasks.get(runId);
  if (current && !["queued", "running"].includes(current.status)) return current;
 });
 assert.equal(terminal.status, expectedTerminal, JSON.stringify(await tasks.terminal(runId)));
 await stop();
 const record = await tasks.terminal(runId);
 assert.ok(record);
 const events = await tasks.events(runId, 0);
 assert.equal(events.filter(event => event.queued).length, 1);
 const terminalEvents = events.filter(event => !event.cancellationReceipt &&
  (expectedTerminal === "complete" ? !!event.result : !!event.error) &&
  (!isolated || phase(event) === expectedTerminal));
 const remoteStops = events.filter(event => event.remoteStop).map(event => ({seq: event.seq, ...event.remoteStop}));
 observations.push({runId, terminalSeq: terminalEvents.map(event => event.seq), remoteStops});
 assert.equal(terminalEvents.length, 1);
 if (isolated && mode === "cancel-after-accept") {
  assert.equal(remoteStops.filter(event => event.state === "confirmed").length, 1);
  assert.equal(remoteStops.at(-1)?.discoveryTaskId, discovery.remoteId);
 }
 const methods = (method: Method) => discovery.attempts.filter(row => row.method === method);
 const replay = mode === "missing-resend";
 const lookup = ["lost-accepted", "missing-resend", "unknown-no-resend"].includes(mode);
 assert.deepEqual(discovery.routeErrors, []);
 assert.deepEqual(discovery.sideEffects(), {acceptances: 1, stops: mode === "cancel-after-accept" ? 1 : 0});
 assert.deepEqual(methods("post").map(row => row.outcome), replay ? ["response-lost", 200] : [lookup ? "response-lost" : 200]);
 assert.deepEqual(methods("lookup").map(row => row.outcome), lookup ? [mode === "lost-accepted" ? 200 : 404] : []);
 assert.deepEqual(methods("cancel").map(({id, outcome, state}) => [id, outcome, state]),
  mode === "cancel-after-accept" ? [[discovery.remoteId, 200, "TASK_STATE_CANCELED"]] : []);
 const posts = methods("post");
 assert.ok(posts.every(row => row.id === discovery.envelopes[0].message.messageId && row.envelopeSha256));
 if (replay) {
  assert.deepEqual(discovery.envelopes[1], discovery.envelopes[0]);
  assert.equal(posts[1].envelopeSha256, posts[0].envelopeSha256);
 }
 assert.ok(methods("get").every(row => row.id === discovery.remoteId && row.outcome === 200));
 assert.ok(methods("lookup").every(row => row.id === discovery.envelopes[0].message.messageId));
 if (mode === "unknown-no-resend") {
  assert.equal(methods("get").length, 0);
  assert.equal((await checkpoint())?.delegations[0]?.binding, undefined);
  assert.match(String(record.error), /未自动重新提交|尚未确认/u);
 } else if (mode === "cancel-after-accept") {
  assert.deepEqual(record, originalTerminal);
 } else {
  assert.ok(methods("get").some(row => row.state === "TASK_STATE_COMPLETED"));
  assert.ok((record.result as {paperRecords?: PaperRecord[]})?.paperRecords?.some(row => row.id === paper.id));
  const fresh = (await checkpoint())?.delegations[0];
  assert.equal(fresh?.binding?.discoveryId, discovery.remoteId);
  assert.equal(fresh?.lastSeq, 1);
 }
 const models = (await readFile(modelLog, "utf8")).trim().split("\n").map(row => JSON.parse(row).kind);
 assert.deepEqual(models, expectedTerminal === "complete" ? ["plan", "evidence", "answer"] : ["plan"]);
 observations.push({runId, status: terminal.status, terminalCount: 1, modelKinds: models,
  sideEffects: discovery.sideEffects(), rawCounts: {post: methods("post").length, lookup: methods("lookup").length, get: methods("get").length, cancel: methods("cancel").length}});
});
