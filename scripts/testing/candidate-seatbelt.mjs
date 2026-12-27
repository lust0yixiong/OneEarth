// Orchestration imports only Node built-ins; package and product code runs in sandboxed children.
import assert from "node:assert/strict";
import {execFile, execFileSync} from "node:child_process";
import {randomBytes} from "node:crypto";
import {once} from "node:events";
import {realpathSync, writeFileSync} from "node:fs";
import {createServer} from "node:net";
import {createServer as createHttpServer} from "node:http";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
import {promisify} from "node:util";
import {closeServers, withListeners} from "./candidate-gates.mjs";

export const sandbox = "/usr/bin/sandbox-exec";
const run = promisify(execFile);
const forbidden = new Set([5174, 5433, 5474, 5475, 5476, 11906]);
export const spatialNames = ["postgres", "garageRpc", "garageS3", "objectGateway", "discoverySink",
  "spatialInitial", "workbenchInitial", "spatial", "workbench"];

function endpoints(ports, side) {
  assert.equal(new Set(ports).size, ports.length);
  return ports.map(port => {
    assert.ok(Number.isSafeInteger(port) && port <= 65535 && !forbidden.has(port) &&
      (port >= 49152 || [11904,11905,11907].includes(port)), "Unsafe fixture port");
    return '(' + side + ' tcp "localhost:' + port + '")';
  });
}

export function policyFor(ports, {socketRoot, bindPorts = [], browser = false} = {}) {
  const outbound = endpoints(ports, "remote");
  const bind = endpoints(bindPorts, "local");
  if (socketRoot) {
    const root = realpathSync(socketRoot);
    assert.match(root, /^\/private\/tmp\/oneearth-(?:candidate|v12-seatbelt)-[A-Za-z0-9]+(?:\/socket)?$/u);
    outbound.push('(remote unix-socket (subpath "' + root + '"))');
    bind.push('(local unix-socket (subpath "' + root + '"))');
  }
  if (browser) {
    // Chrome creates its own profile singleton under Darwin's per-user temp
    // directory, independently of TMPDIR. Permit only binding that socket.
    const temp = realpathSync(execFileSync("/usr/bin/getconf", ["DARWIN_USER_TEMP_DIR"], {encoding:"utf8",env:{}}).trim());
    assert.match(temp, new RegExp("^/private/var/folders/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/T$","u"));
    bind.push('(local unix-socket (regex #"^' + temp + '/com[.]google[.]Chrome[.][a-zA-Z0-9]+/SingletonSocket$"))');
  }
  return '(version 1) (allow default) (deny network-outbound) (deny network-bind)' +
    (outbound.length ? ' (allow network-outbound ' + outbound.join(" ") + ')' : "") +
    (bind.length ? ' (allow network-bind ' + bind.join(" ") + ')' : "");
}

export function candidateGit(cwd, args) {
  return execFileSync(sandbox, ["-p", policyFor([]), "git", "--no-optional-locks", "-c", "core.fsmonitor=false", ...args],
    {cwd, env:{PATH:process.env.PATH}, encoding:"utf8", timeout:5000}).trim();
}

async function listen(servers, receive, requested = 0) {
  const server = createServer(receive).listen(requested, "127.0.0.1");
  servers.push(server);
  await once(server, "listening");
  const port = server.address().port;
  assert.ok(requested ? port === requested : port >= 49152 && port !== 56578);
  return port;
}

// The early check only needs the browser endpoint. Reacquire that exact
// endpoint first when reserving the full plan; never fall back to port 0.
export function reserveSpatialWorkbench(cleanupErrors) {
  return reserve(["workbench"], 0, cleanupErrors);
}

export function reserveSpatialPorts(workbench, cleanupErrors) {
  if (workbench === undefined) return reserve(spatialNames, 0, cleanupErrors);
  assert.ok(Number.isSafeInteger(workbench) && workbench >= 49152 && workbench <= 65535 && workbench !== 56578);
  return reserve(["workbench", ...spatialNames.filter(k => k !== "workbench")], workbench, cleanupErrors);
}

async function reserve(keys, workbench, cleanupErrors = []) {
  const servers = [];
  const plan = {};
  try {
    for (const key of keys) plan[key] = await listen(servers, peer => peer.destroy(), key === "workbench" ? workbench : 0);
    return {plan, release: key => closeServers(key ? [servers[keys.indexOf(key)]] : servers)};
  } catch (error) {
    try { await closeServers(servers); }
    catch (cleanup) { cleanupErrors.push(cleanup.message); }
    throw error;
  }
}

// Only numeric, live, self-owned loopback listeners are probed. No protected or remote target.
const probe = `
  const net = require("node:net");
  const [port, token] = process.argv.slice(1);
  const c = net.connect(Number(port), "127.0.0.1");
  c.setTimeout(2500, () => c.destroy(Error("timeout")));
  c.once("connect", () => c.write(token));
  c.once("data", b => { console.log(b.toString()); c.destroy(); });
  c.once("error", e => { console.log(e.code || "FAILED"); c.destroy(); });
`;

export async function verifiedPolicy(output, name, ports = [], options = {}) {
  const {bindPorts = [], negativePort = 0} = options;
  assert.ok(negativePort === 0 || negativePort === 11906);
  assert.equal(process.platform, "darwin");
  const policy = policyFor(ports, options);
  const servers = [];
  const token = randomBytes(16).toString("hex");
  const receipt = {name, ports, bindPorts, accepted: 0, deniedConnections: 0, passed: false};
  const check = async (profile, port) => {
    const {stdout} = await run(sandbox, ["-p", profile, process.execPath, "-e", probe, String(port), token],
      {env: {PATH: process.env.PATH}, timeout: 6000});
    return stdout.trim();
  };
  return withListeners(servers, receipt, async () => {
    const yes = await listen(servers, peer => {
      peer.setTimeout(2500, () => peer.destroy());
      peer.on("error", () => peer.destroy());
      peer.once("data", data => {
        if (data.toString() === token) receipt.accepted++;
        peer.end("received");
      });
    });
    const no = await listen(servers, peer => { receipt.deniedConnections++; peer.destroy(); }, negativePort);
    assert.ok(!ports.includes(no) && !ports.includes(yes));
    Object.assign(receipt, {positivePort: yes, negativePort: no});
    // The positive control gets one extra endpoint. The actual profile never gets this grant.
    const control = policyFor([...ports, yes], options);
    assert.equal(await check(control, yes), "received");
    assert.equal(receipt.accepted, 1);
    receipt.controlDenied = await check(control, no);
    receipt.actualDenied = await check(policy, no);
    for (const code of [receipt.controlDenied, receipt.actualDenied]) assert.ok(["EPERM","EACCES"].includes(code), "Policy did not deny: " + code);
    assert.equal(receipt.deniedConnections, 0);
    writeFileSync(join(output, name + ".sb"), policy, {flag:"wx"});
    return policy;
  }, () => {
    writeFileSync(join(output, name + "-isolation.json"), JSON.stringify(receipt, null, 2) + "\n", {flag:"wx"});
  });
}

export function isolatedNode(policy, cwd, env, source, args = []) {
  return execFileSync(sandbox, ["-p", policy, process.execPath, "--input-type=module", "-e", source, ...args],
    {cwd, env, timeout: 30000, encoding: "utf8", stdio: ["ignore","pipe","pipe"]}).trim();
}

// Match the live client by both endpoints, before sending the HTTP response.
// A network service launched by another supervisor cannot inherit our policy
// merely because the page's driver is a sandboxed descendant.
function peerOwner(socket, driver) {
  try {
    const inspect = (cmd, args) => execFileSync(cmd, args, {encoding:"utf8",timeout:2500,env:{PATH:"/usr/bin:/bin"}});
    const sockets = inspect("/usr/sbin/lsof", ["-nP","-a","-iTCP:"+socket.remotePort,"-sTCP:ESTABLISHED","-Fpn"]);
    const pair = "n127.0.0.1:" + socket.remotePort + "->127.0.0.1:" + socket.localPort;
    const matches = sockets.split(/^p/mu).filter(block => block.split("\n").includes(pair));
    assert.equal(matches.length,1);
    const pid = Number(matches[0].split("\n")[0]);
    const processes = new Map();
    for (const line of inspect("/bin/ps", ["-axo","pid=,ppid=,comm="]).split("\n")) {
      const match = /^\s*(\d+)\s+(\d+)\s+(.+)$/u.exec(line);
      if (match) processes.set(+match[1],{pid:+match[1],parent:+match[2],program:match[3]});
    }
    const chain = [];
    for (let current = pid; current > 1 && chain.length < 32;) {
      const row = processes.get(current);
      if (!row) break;
      chain.push(row);
      if (current === driver) break;
      current = row.parent;
    }
    const actor = [driver];
    for (const parent of actor) {
      for (const row of processes.values()) if (row.parent === parent && !actor.includes(row.pid)) actor.push(row.pid);
    }
    return {pid,driver,chain,actor:actor.map(id=>processes.get(id)),inherited:chain.at(-1)?.pid === driver};
  } catch { return {driver,inherited:false,error:"could not attribute live connection"}; }
}

// The allow/deny ports swap between two fresh processes. No routing, proxy or
// product code is installed. A page error on its own never counts as a denial.
async function browserControl() {
  const [name, positive, negative, nonce] = process.argv.slice(1);
  const engine = (await import("playwright-core"))[name];
  const browser = await engine.launch({headless:true, timeout:15000,
    executablePath:name === "chromium" ? process.env.CHROME_PATH : undefined});
  try {
    const result = {engine:name, version:browser.version()};
    for (const [role, port] of [["positive",positive], ["negative",negative]]) {
      const page = await browser.newPage({serviceWorkers:"block"});
      try {
        const response = await page.goto("http://127.0.0.1:" + port + "/" + nonce,
          {waitUntil:"domcontentloaded",timeout:5000});
        result[role] = {status:response.status(), matched:(await response.text()) === nonce};
      } catch (error) {
        result[role] = {error:error.message.split("\n")[0]};
      } finally { await page.close(); }
    }
    console.log(JSON.stringify(result));
  } finally { await browser.close(); }
}

export function spatialBrowserChecks(output, env) {
  return {
    policy: port => verifiedPolicy(output, "spatial-browser", [port], {browser:true}),
    engines: port => verifyBrowsers(output, "spatial", env, [port], port),
  };
}

export async function verifyBrowsers(output, name, env, ports, positivePort, bindPorts = []) {
  const servers = [];
  const rows = [];
  const report = {passed:false, rows};
  let active;
  return withListeners(servers, report, async () => {
    assert.ok(ports.includes(positivePort));
    const actual = policyFor(ports, {bindPorts,browser:true});
    const controls = [];
    // Occupy every granted port before launching a real engine. Do not expose
    // any product server during this proof, including the other task endpoints.
    for (const port of [...ports, 0]) {
      const stats = {connections:0, requests:0};
      const server = createHttpServer((req, res) => {
        stats.requests++;
        if (active && req.url === "/" + active.nonce) {
          active.peers.push({port:req.socket.localPort,...peerOwner(req.socket, active.driver)});
        }
        res.writeHead(200, {"Content-Type":"text/plain", "Cache-Control":"no-store", Connection:"close"});
        res.end(req.url.slice(1));
      });
      server.on("connection", () => stats.connections++);
      servers.push(server);
      server.listen(port, "127.0.0.1");
      await once(server, "listening");
      if (port === positivePort || port === 0) controls.push({port:server.address().port, stats});
    }
    for (const engine of ["chromium","webkit"]) {
      for (const [yes,no] of [controls,[...controls].reverse()]) {
        const policy = policyFor(ports.map(p => p === positivePort ? yes.port : p), {bindPorts,browser:true});
        const nonce = randomBytes(16).toString("hex");
        const before = [yes.stats.requests, no.stats.requests, no.stats.connections];
        const child = run(sandbox, ["-p",policy,process.execPath,"--input-type=module","-e",
          "await (" + browserControl.toString() + ")()",engine,String(yes.port),String(no.port),nonce],
          {cwd:fileURLToPath(new URL("../../",import.meta.url)),env,timeout:45000});
        active = {driver:child.child.pid,nonce,peers:[]};
        const {stdout} = await child;
        const result = JSON.parse(stdout);
        const row = {...result, policy, peers:active.peers, allowed:yes.port, forbidden:no.port,
          accepted:yes.stats.requests-before[0], deniedRequests:no.stats.requests-before[1],
          deniedConnections:no.stats.connections-before[2]};
        const denied = result.negative.error ?? "";
        const permissionError = engine === "chromium" ? /net::ERR_(?:NETWORK_)?ACCESS_DENIED\b/u.test(denied)
          : /NSPOSIXErrorDomain\s+Code=(?:1|13)\b/u.test(denied);
        active = undefined;
        row.passed = result.engine === engine && result.positive.status === 200 && result.positive.matched &&
          row.peers.some(p=>p.port===yes.port) && row.peers.every(p=>p.inherited) &&
          row.accepted >= 1 && row.deniedConnections === 0 && row.deniedRequests === 0 && permissionError;
        rows.push(row);
      }
    }
    const failed = rows.filter(r=>!r.passed).map(r=>r.engine);
    if (failed.length) throw Error("Browser isolation unverified: " + [...new Set(failed)].join(", "));
    return actual;
  }, () => {
    writeFileSync(join(output, name+"-browser-control.json"), JSON.stringify(report,null,2)+"\n", {flag:"wx"});
  });
}
