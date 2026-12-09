import assert from "node:assert/strict";
import { appendFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";

const { ONEEARTH_OBSERVATION_FIXTURE_PORT, ONEEARTH_OBSERVATION_FIXTURE_TRANSPORT, DEEPSEEK_API_KEY } = process.env;
const port = Number(ONEEARTH_OBSERVATION_FIXTURE_PORT);
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535);
assert.ok(ONEEARTH_OBSERVATION_FIXTURE_TRANSPORT);
assert.equal(DEEPSEEK_API_KEY, "oneearth-observation-fixture-only");

const requestLoopback = http.request;
const expected = { protocol: "https:", hostname: "api.deepseek.com", port: 443, path: "/responses", method: "POST" };
function record(outcome, transport, details) {
  appendFileSync(ONEEARTH_OBSERVATION_FIXTURE_TRANSPORT, JSON.stringify({ outcome, transport, ...details }) + "\n", { mode: 0o600 });
}
function deny(transport, details) {
  record("denied", transport, details);
  throw Error("Observation fixture blocked outbound " + transport);
}

// Like the isolated product chain, keep the production HTTPS adapter and route its
// one permitted request to a loopback HTTP SSE server.
https.request = (options, callback) => {
  const mismatch = Object.keys(expected).filter(key => options?.[key] !== expected[key]);
  if (options?.headers?.authorization !== "Bearer " + DEEPSEEK_API_KEY) mismatch.push("authorization");
  if (mismatch.length) return deny("https.request", { mismatch });
  record("matched", "https.request", { target: expected, loopbackPort: port });
  return requestLoopback({
    hostname: "127.0.0.1", port, path: "/responses", method: "POST",
    headers: options.headers, signal: options.signal, agent: false,
  }, callback);
};
https.get = () => deny("https.get");
http.request = () => deny("http.request");
http.get = () => deny("http.get");
globalThis.fetch = async () => deny("fetch");
syncBuiltinESMExports();
