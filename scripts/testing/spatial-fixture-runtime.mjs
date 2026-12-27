import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { closeSync, openSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { pipeline } from "node:stream";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const loopback = "127.0.0.1";

export async function availablePort() {
  const listener = createServer().listen(0, loopback);
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return port;
}

export async function discoverySink(port = 0) {
  const server = createHttpServer((_request, response) => {
    response.writeHead(503, { "Content-Type": "application/json" });
    response.end('{"error":"Discovery is outside the spatial fixture."}');
  }).listen(port, loopback);
  await once(server, "listening");
  return {
    url: "http://" + loopback + ":" + server.address().port,
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}

export function launchFixtureProcess(command, args, env, log, monitorListener = false) {
  const fd = openSync(log, "a", 0o600);
  const stdio = monitorListener ? ["ignore", fd, fd, "ipc"] : ["ignore", fd, fd];
  let child;
  try {
    child = spawn(command, args, { env, stdio });
  } finally {
    closeSync(fd);
  }

  let outcome;
  let port;
  if (monitorListener) {
    child.on("message", message => {
      const address = message?.fixturePort;
      if (Number.isInteger(address) && address > 0 && address <= 65_535) port ??= address;
    });
  }
  const closed = new Promise(resolve => {
    function finish(result) {
      outcome = result;
      resolve(result);
    }
    child.once("close", (code, signal) => finish({ code, signal }));
    child.once("error", error => finish({ error: error.message }));
  });

  return {
    pid: child.pid,
    log,
    get port() { return port; },
    assertRunning() {
      if (outcome) throw Error("Fixture process stopped early. See " + log);
    },
    async wait(signal) {
      signal.throwIfAborted();
      let rejectOnAbort;
      const aborted = new Promise((_, reject) => {
        rejectOnAbort = () => reject(signal.reason);
        signal.addEventListener("abort", rejectOnAbort, { once: true });
      });
      try {
        const result = await Promise.race([closed, aborted]);
        if (result.code !== 0) throw Error("Fixture command failed. See " + log);
      } finally {
        signal.removeEventListener("abort", rejectOnAbort);
      }
    },
    async stop() {
      if (outcome) return;
      child.kill("SIGTERM");
      if (await Promise.race([closed, delay(4_000, false, { ref: false })])) return;
      child.kill("SIGKILL");
      if (await Promise.race([closed, delay(2_000, false, { ref: false })])) return;
      throw Error("Fixture process did not close. PID " + child.pid + ". See " + log);
    },
  };
}

export async function waitForFixture(probe, process, signal) {
  const deadline = performance.now() + 15_000;
  while (performance.now() < deadline) {
    signal.throwIfAborted();
    process.assertRunning();
    try {
      if (await probe()) return;
    } catch {
      signal.throwIfAborted();
    }
    await delay(150, undefined, { signal });
  }
  throw Error("Fixture process did not become ready. See " + process.log);
}

export async function startFixtureGarage({ root, output, env, children, ports, signal, recordOwnership, plan }) {
  const command = process.env.ONEEARTH_GARAGE_BIN || "garage";
  const version = execFileSync(command, ["--version"], { env, encoding: "utf8", timeout: 5_000 }).trim();
  const rpcPort = plan?.garageRpc ?? await availablePort();
  const s3Port = plan?.garageS3 ?? await availablePort();
  const garageConfiguredPorts = { rpc: rpcPort, s3: s3Port };
  const config = join(root, "garage.toml");
  writeFileSync(config, [
    "metadata_dir = " + JSON.stringify(join(root, "garage-meta")),
    "data_dir = " + JSON.stringify(join(root, "garage-data")),
    'db_engine = "lmdb"',
    "replication_factor = 1",
    'rpc_bind_addr = "' + loopback + ":" + rpcPort + '"',
    'rpc_public_addr = "' + loopback + ":" + rpcPort + '"',
    'rpc_secret = "' + randomBytes(32).toString("hex") + '"',
    "[s3_api]",
    's3_region = "garage"',
    'api_bind_addr = "' + loopback + ":" + s3Port + '"',
    "",
  ].join("\n"), { mode: 0o600 });

  function garage(...args) {
    signal.throwIfAborted();
    return execFileSync(command, ["-c", config, ...args], {
      env, encoding: "utf8", timeout: 5_000, stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  }

  recordOwnership?.(garageConfiguredPorts);
  const server = launchFixtureProcess(command, ["-c", config, "server"], env, join(output, "garage.log"));
  children.push(server);
  recordOwnership?.(garageConfiguredPorts, server.pid);
  await waitForFixture(() => {
    garage("status");
    return true;
  }, server, signal);
  ports.garageRpc = rpcPort;
  recordOwnership?.(garageConfiguredPorts, server.pid);

  const node = garage("node", "id", "-q").split("@")[0];
  if (!/^[a-f0-9]{16,64}$/u.test(node)) throw Error("Garage did not return the fixture node ID.");
  garage("layout", "assign", "-z", "fixture", "-c", "1GB", node);
  garage("layout", "apply", "--version", "1");
  const suffix = randomBytes(8).toString("hex");
  const bucket = "oneearth-fixture-" + suffix;
  garage("bucket", "create", bucket);
  const key = garage("key", "create", "spatial-fixture");
  const accessKey = /^Key ID:\s*(\S+)/miu.exec(key)?.[1];
  const secretKey = /^Secret key:\s*(\S+)/miu.exec(key)?.[1];
  if (!accessKey || !secretKey) throw Error("Garage did not return the fixture bucket credentials.");
  garage("bucket", "allow", bucket, "--read", "--write", "--key", accessKey);

  const prefix = "spatial-fixture-" + suffix + "/";
  const url = "http://" + loopback + ":" + s3Port;
  return {
    version, bucket, prefix, s3Port,
    env: {
      ONEEARTH_OBJECT_ENDPOINT: url,
      ONEEARTH_OBJECT_BUCKET: bucket,
      ONEEARTH_OBJECT_PREFIX: prefix,
      ONEEARTH_OBJECT_PATH_STYLE: "1",
      AWS_REGION: "garage",
      AWS_ACCESS_KEY_ID: accessKey,
      AWS_SECRET_ACCESS_KEY: secretKey,
      AWS_EC2_METADATA_DISABLED: "true",
    },
  };
}


export async function objectGateway(garagePort, port = 0) {
  const requests = [];
  let rejectWrites = false;
  const server = createHttpServer((incoming, outgoing) => {
    const method = incoming.method;
    const record = method === "PUT" ? { method, path: incoming.url } : null;
    if (record) requests.push(record);
    if (record && rejectWrites) {
      record.status = 403;
      incoming.resume();
      outgoing.writeHead(403, { "Content-Type": "application/xml" });
      outgoing.end("<Error><Code>AccessDenied</Code><Message>Fixture write fault</Message></Error>");
      return;
    }
    const remote = httpRequest({
      hostname: loopback, port: garagePort, method, path: incoming.url, headers: incoming.headers,
    }, response => {
      if (record) record.status = response.statusCode;
      outgoing.writeHead(response.statusCode, response.headers);
      pipeline(response, outgoing, () => {});
    });
    remote.on("error", () => {
      if (record) record.status = 502;
      if (outgoing.headersSent) outgoing.destroy();
      else outgoing.writeHead(502).end();
    });
    pipeline(incoming, remote, () => {});
  }).listen(port, loopback);
  await once(server, "listening");
  return {
    url: "http://" + loopback + ":" + server.address().port,
    requests,
    rejectWrites() { rejectWrites = true; },
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}
