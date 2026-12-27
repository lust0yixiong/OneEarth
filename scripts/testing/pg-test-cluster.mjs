import { accessSync, constants, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { delimiter, dirname, join, resolve } from "node:path";
import { once } from "node:events";

const required = ["initdb", "pg_ctl", "createdb", "postgres"];

export function findPgBin() {
  const explicit = process.env.ONEEARTH_A2A_TEST_PG_BIN;
  const detected = explicit === undefined && spawnSync("pg_config", ["--bindir"], { encoding: "utf8", timeout: 3000 });
  const dirs = explicit === undefined
    ? [detected.status === 0 && detected.stdout.trim(), ...(process.env.PATH ?? "").split(delimiter)]
    : [explicit];
  const found = dirs.filter(Boolean).map(dir => resolve(dir)).find(dir => required.every(name => {
    try {
      accessSync(join(dir, name), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  }));
  if (!found) throw Error("PostgreSQL binaries are required. Set ONEEARTH_A2A_TEST_PG_BIN to a bin directory containing initdb, pg_ctl, createdb and postgres.");
  return found;
}

async function freePort() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  return port;
}

export function pgCommand(bin, env, tool, args) {
  return execFileSync(join(bin, tool), args, { env, timeout: 30_000, stdio: ["ignore", "pipe", "pipe"], encoding: "utf8" });
}

export async function startPgCluster(bin, root, env, reservedPort) {
  const data = join(root, "db");
  const log = join(root, "postgres.log");
  const passwordFile = join(root, "password");
  const user = "oneearth_fixture";
  const password = randomBytes(24).toString("hex");
  writeFileSync(passwordFile, `${password}\n`, { mode: 0o600 });
  pgCommand(bin, env, "initdb", ["-D", data, "-U", user, "--auth-local=trust", "--auth-host=scram-sha-256",
    `--pwfile=${passwordFile}`, "--no-locale", "--encoding=UTF8"]);
  for (let attempt = 0; attempt < 3; attempt++) {
    const port = reservedPort ?? await freePort();
    try {
      pgCommand(bin, env, "pg_ctl", ["-D", data, "-l", log, "-t", "10", "-w", "start",
        "-o", `-h 127.0.0.1 -p ${port} -k ${root}`]);
      return {
        port,
        version: pgCommand(bin, env, "postgres", ["--version"]).trim(),
        database() {
          const name = `oneearth_pg_test_${randomBytes(8).toString("hex")}`;
          pgCommand(bin, env, "createdb", ["-h", root, "-p", String(port), "-U", user, name]);
          return { name, url: `postgresql://${user}:${password}@127.0.0.1:${port}/${name}` };
        },
      };
    } catch (error) {
      if (reservedPort !== undefined || !existsSync(log) || !readFileSync(log, "utf8").includes("Address already in use") || attempt === 2) throw error;
      stopPgCluster(bin, env, data);
    }
  }
}

function stopPgCluster(bin, env, data) {
  const status = spawnSync(join(bin, "pg_ctl"), ["status", "-D", data], { env, timeout: 10_000, stdio: "ignore" });
  if (status.status === 3) return;
  if (status.status !== 0) throw Error(`Could not inspect an owned PostgreSQL cluster: ${data}`);
  try {
    pgCommand(bin, env, "pg_ctl", ["-D", data, "-t", "8", "-w", "stop", "-m", "fast"]);
  } catch {
    pgCommand(bin, env, "pg_ctl", ["-D", data, "-t", "5", "-w", "stop", "-m", "immediate"]);
  }
}

export function stopOwnedPgClusters(bin, env, root) {
  const errors = [];
  for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (item.name !== "postmaster.pid" || !item.isFile()) continue;
    const data = dirname(join(item.parentPath, item.name));
    if (!existsSync(join(data, "PG_VERSION"))) continue;
    try {
      stopPgCluster(bin, env, data);
    } catch (error) {
      errors.push(error.message);
    }
  }
  if (errors.length) throw Error(errors.join("\n"));
}
