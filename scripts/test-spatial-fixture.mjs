import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { spatialNames } from "./testing/candidate-seatbelt.mjs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { findPgBin, startPgCluster, stopOwnedPgClusters } from "./testing/pg-test-cluster.mjs";
import {
  discoverySink, launchFixtureProcess, objectGateway, startFixtureGarage, waitForFixture,
} from "./testing/spatial-fixture-runtime.mjs";
import {
  fixtureHttp, installPublicationFault, snapshotSpatial, verifySpatialEndpoints, verifySpatialInventory,
  verifyStoredObjects,
} from "./testing/spatial-fixture-verification.mjs";

const { values } = parseArgs({ options: {
  output: { type: "string" },
  serve: { type: "boolean" },
  ports: { type: "string" },
  fault: { type: "string" },
  help: { type: "boolean" },
} });

function assertIsolatedInvocation() {
  if (existsSync(".env")) throw Error("Run the spatial fixture from a checkout without a .env file.");
  for (const key of Object.keys(process.env)) {
    if (/^(?:DATABASE_URL|ONEEARTH_.*_DATABASE_URL|ONEEARTH_CREDENTIALS_FILE|ONEEARTH_USE_EXISTING_ACCESS|ONEEARTH_OBJECT_(?:ENDPOINT|BUCKET|PREFIX)|AWS_(?:ACCESS_KEY_ID|SECRET_ACCESS_KEY|SESSION_TOKEN|PROFILE))$/u.test(key))
      throw Error("Refusing inherited " + key + " in the spatial fixture.");
  }
  if (values.fault && !["object-write", "publication", "startup"].includes(values.fault))
    throw Error("Unknown fixture fault. Use object-write, publication or startup.");
  if (values.serve && values.fault) throw Error("--serve and --fault cannot be combined.");
  if (values.serve && !existsSync("dist/index.html")) throw Error("Run npm run build before --serve.");
}

function checkPortClosed(port) {
  return new Promise(resolveResult => {
    const client = connect(port, "127.0.0.1");
    client.setTimeout(600);
    client.once("connect", () => { client.destroy(); resolveResult(false); });
    client.once("timeout", () => { client.destroy(); resolveResult(false); });
    client.once("error", error => resolveResult(error.code === "ECONNREFUSED"));
  });
}

function pidGone(pid) {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    if (error.code === "ESRCH") return true;
    throw error;
  }
}

async function run() {
  assertIsolatedInvocation();
  const bin = findPgBin();
  const output = values.output === undefined
    ? mkdtempSync("/tmp/oneearth-spatial-fixture-results-") : resolve(values.output);
  mkdirSync(output, { recursive: true });
  if (readdirSync(output).length) throw Error("Choose an empty spatial fixture output directory.");

  const controller = new AbortController();
  const signal = controller.signal;
  let interrupted;
  function interrupt(name) {
    interrupted ??= name;
    controller.abort(Error("Spatial fixture stopped by " + name));
  }
  const onInt = () => interrupt("SIGINT");
  const onTerm = () => interrupt("SIGTERM");
  process.on("SIGINT", onInt);
  process.on("SIGTERM", onTerm);

  const plan = values.ports === undefined ? undefined : JSON.parse(values.ports);
  if (plan !== undefined) {
    assert.deepEqual(Object.keys(plan).sort(), [...spatialNames].sort());
    assert.equal(new Set(Object.values(plan)).size, spatialNames.length);
    assert.ok(Object.values(plan).every(p => Number.isSafeInteger(p) && p >= 49152 && p <= 65535 && p !== 56578));
  }
  const root = mkdtempSync(join(plan ? tmpdir() : "/tmp", "oneearth-sp-fixture-"));
  const temporary = join(root, "tmp");
  const home = join(root, "home");
  const children = [];
  const listeners = [];
  const ports = {};
  const report = { output, root, ports, fault: values.fault ?? null, phase: "resources",
    errors: [], cleanupErrors: [], verificationPassed: false };
  const baseEnv = { PATH: process.env.PATH, HOME: home, TMPDIR: temporary, NODE_ENV: "production" };
  let gateway;
  let pgPid;
  let garagePid;
  let garageConfiguredPorts;
  function recordResources() {
    const resources = {
      runnerPid: process.pid, root, ports, postgresData: join(root, "db"),
      garageConfig: join(root, "garage.toml"), childPids: children.map(child => child.pid).filter(Boolean),
      postgresPid: pgPid, garagePid, garageConfiguredPorts, postgres: report.postgres, garage: report.garage,
    };
    const target = join(output, "owned-resources.json");
    const pending = target + ".tmp";
    writeFileSync(pending, JSON.stringify(resources, null, 2) + "\n", { mode: 0o600 });
    renameSync(pending, target);
  }

  try {
    recordResources();
    for (const dir of ["tmp", "home", "input", "spatial", "workbench"]) mkdirSync(join(root, dir), { mode: 0o700 });
    const cluster = await startPgCluster(bin, root, baseEnv, plan?.postgres);
    ports.postgres = cluster.port;
    pgPid = Number(readFileSync(join(root, "db/postmaster.pid"), "utf8").split("\n")[0]);
    const spatialDb = cluster.database();
    const runtimeDb = cluster.database();
    report.postgres = { version: cluster.version, spatialDatabase: spatialDb.name, runtimeDatabase: runtimeDb.name };
    recordResources();

    const garage = await startFixtureGarage({
      root, output, env: baseEnv, children, ports, signal, plan,
      recordOwnership(configuredPorts, pid) {
        garageConfiguredPorts = configuredPorts;
        garagePid = pid;
        recordResources();
      },
    });
    report.garage = { version: garage.version, bucket: garage.bucket, prefix: garage.prefix };
    await verifyStoredObjects(garage, { objects: [] }, signal);
    ports.garageS3 = garage.s3Port;
    gateway = await objectGateway(garage.s3Port, plan?.objectGateway);
    listeners.push(gateway);
    ports.objectGateway = Number(new URL(gateway.url).port);
    const discovery = await discoverySink(plan?.discoverySink);
    listeners.push(discovery);
    ports.discoverySink = Number(new URL(discovery.url).port);

    recordResources();
    const serviceEnv = {
      ...baseEnv,
      ONEEARTH_DATA_DIR: join(root, "input"),
      ONEEARTH_DISCOVERY_URL: discovery.url,
    };
    const spatialEnv = {
      ...serviceEnv, ...garage.env,
      ONEEARTH_OBJECT_ENDPOINT: gateway.url,
      ONEEARTH_SPATIAL_DATABASE_URL: spatialDb.url,
      ONEEARTH_STATE_DIR: join(root, "spatial"),
      ONEEARTH_SPATIAL_PORT: "0",
      ONEEARTH_ROLE: "spatial",
    };

    function launch(file, parameters, env, name, monitorListener = false) {
      signal.throwIfAborted();
      const imports = ["--import", "tsx"];
      if (monitorListener) imports.push("--import", fileURLToPath(new URL("./testing/spatial-fixture-listener.mjs", import.meta.url)));
      const child = launchFixtureProcess(process.execPath, [...imports, file, ...parameters],
        env, join(output, name + ".log"), monitorListener);
      children.push(child);
      recordResources();
      return child;
    }
    async function seed(name) {
      const child = launch("scripts/seed-spatial.ts", ["--fixture"], {
        ...spatialEnv, ONEEARTH_ROLE: "seed",
        ONEEARTH_SPATIAL_FIXTURE_REPORT: join(output, name + "-manifest.json"),
      }, name);
      try {
        await child.wait(AbortSignal.any([signal, AbortSignal.timeout(80_000)]));
      } catch (error) {
        await child.stop();
        throw error;
      }
      assert.ok(existsSync(join(output, name + "-manifest.json")), "Missing seed manifest.");
    }
    async function startService(file, env, name, portName) {
      if (plan) env = {...env, [env.ONEEARTH_ROLE === "spatial" ? "ONEEARTH_SPATIAL_PORT" : "PORT"]: String(plan[portName])};
      const child = launch(file, [], env, name, true);
      let origin;
      await waitForFixture(async () => {
        if (child.port === undefined) return false;
        if (plan && child.port !== plan[portName]) return false;
        if (!origin) {
          ports[portName] = child.port;
          recordResources();
          origin = "http://127.0.0.1:" + child.port;
        }
        const response = await fixtureHttp(origin, "/api/health", signal);
        await response.arrayBuffer();
        return response.ok;
      }, child, signal);
      return { child, origin };
    }
    function startWorkbench(spatialUrl, name, portName) {
      return startService("server/index.ts", {
        ...serviceEnv, ONEEARTH_ROLE: "workbench", PORT: "0", ONEEARTH_HOST: "127.0.0.1",
        ONEEARTH_RUNTIME_DATABASE_URL: runtimeDb.url, ONEEARTH_SPATIAL_URL: spatialUrl,
        ONEEARTH_STATE_DIR: join(root, "workbench"), ONEEARTH_DIST_DIR: resolve("dist"),
      }, name, portName);
    }

    report.phase = "seed";
    await seed("first-seed");
    const first = await snapshotSpatial(spatialDb.url);
    const firstPuts = gateway.requests.length;

    report.phase = "repeat-seed";
    if (values.fault === "object-write") gateway.rejectWrites();
    if (values.fault === "publication") await installPublicationFault(spatialDb.url);
    if (values.fault === "object-write" || values.fault === "publication") {
      let failure;
      try { await seed("fault-seed"); } catch (error) { failure = error; }
      signal.throwIfAborted();
      assert.ok(failure, "Expected the selected seed fault to fail.");
      assert.deepEqual(await snapshotSpatial(spatialDb.url), first, "Fault changed the previously published index.");
      report.faultPreservedPublishedIndex = true;
      throw failure;
    }

    await seed("repeat-seed");
    const repeated = await snapshotSpatial(spatialDb.url);
    assert.deepEqual(repeated, first);
    report.seed = {
      layers: first.layers.length, routes: first.objects.length,
      firstPutRequests: firstPuts, repeatPutRequests: gateway.requests.length - firstPuts,
      uniqueGarageObjects: await verifyStoredObjects(garage, first, signal),
    };
    writeFileSync(join(output, "spatial-index.json"), JSON.stringify(first, null, 2) + "\n");

    report.phase = "spatial-start";
    const spatialStartEnv = { ...spatialEnv };
    if (values.fault === "startup") spatialStartEnv.ONEEARTH_SPATIAL_DATABASE_URL += "_missing";
    const spatial = await startService("server/spatial-service.ts", spatialStartEnv, "spatial", "spatialInitial");
    if (values.fault === "startup") throw Error("Expected the spatial startup fault to fail.");

    report.phase = "verify-inventory";
    const representatives = await verifySpatialInventory(spatial.origin, first, signal);
    report.phase = "workbench-start";
    const workbench = await startWorkbench(spatial.origin, "workbench", "workbenchInitial");

    report.phase = "verify-http";
    await verifySpatialEndpoints(spatial.origin, workbench.origin, first, representatives, signal);
    await workbench.child.stop();
    await spatial.child.stop();
    report.phase = "spatial-restart";
    const restarted = await startService("server/spatial-service.ts", spatialEnv, "spatial-restarted", "spatial");
    const restartedWorkbench = await startWorkbench(restarted.origin, "workbench-restarted", "workbench");
    report.http = await verifySpatialEndpoints(restarted.origin, restartedWorkbench.origin, first, representatives, signal);
    if (plan) assert.deepEqual(ports, plan);
    report.verificationPassed = true;

    if (values.serve) {
      report.phase = "serving-browser";
      const readyInfo = { ...report.http, pid: process.pid, output };
      writeFileSync(join(output, "ready.json"), JSON.stringify(readyInfo, null, 2) + "\n");
      console.log(JSON.stringify(readyInfo));
      await Promise.race([restartedWorkbench.child.wait(signal), restarted.child.wait(signal)]);
      throw Error("A fixture service exited during browser verification.");
    }
    report.phase = "complete";
  } catch (error) {
    report.errors.push(error.message);
  } finally {
    async function clean(action) {
      try { await action(); } catch (error) { report.cleanupErrors.push(error.message); }
    }
    for (const child of children.toReversed()) await clean(() => child.stop());
    for (const listener of listeners.toReversed()) await clean(() => listener.close());
    await clean(() => stopOwnedPgClusters(bin, baseEnv, root));
    report.pids = [pgPid, ...children.map(child => child.pid)].filter(Boolean);
    await clean(() => {
      assert.ok(report.pids.every(pidGone), "A fixture process is still running.");
    });
    // Closing the owned handles and processes confirms release; the OS can reuse a port before this observation.
    report.portChecks = {};
    for (const [name, port] of Object.entries(ports)) report.portChecks[name] = await checkPortClosed(port);
    report.garageConfiguredPorts = garageConfiguredPorts;
    if (!report.cleanupErrors.length) await clean(() => rmSync(root, { recursive: true, force: true }));
    report.cleanup = !report.cleanupErrors.length && !existsSync(root);
    report.interrupted = interrupted ?? null;
    report.putRequests = gateway?.requests ?? [];
    writeFileSync(join(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
    process.off("SIGINT", onInt);
    process.off("SIGTERM", onTerm);
  }

  console.log("Spatial fixture evidence: " + output);
  for (const error of [...report.errors, ...report.cleanupErrors]) console.error(error);
  process.exitCode = interrupted ? (interrupted === "SIGINT" ? 130 : 143)
    : Number(!report.verificationPassed || report.errors.length > 0 || !report.cleanup);
}

if (values.help) {
  console.log("npm run test:spatial:fixture -- [--output EMPTY_DIRECTORY] [--serve] [--fault object-write|publication|startup]");
} else {
  try {
    await run();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
