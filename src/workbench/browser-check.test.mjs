import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { approvedOrigin, approvedUrl, fetchApproved, guardRequest, permitsStatus } from "./browser-check.mjs";

test("preflight refuses missing and other origins without launching or echoing inputs", () => {
  const runner = new URL("./browser-check.mjs", import.meta.url);
  for (const base of [undefined, "http://localhost:21574", "http://127.0.0.1:5474", "https://127.0.0.1:21574", approvedOrigin + "/extra"]) {
    const child = spawnSync(process.execPath, [runner.pathname, "--cases", "private-input", ...(base ? ["--base", base] : [])], { encoding: "utf8" });
    assert.equal(child.status, 1);
    assert.deepEqual(JSON.parse(child.stdout), { operation: "arguments", status: "refused" });
    assert.equal(child.stderr, "");
  }
});

test("the guarded transport never dispatches foreign requests or follows redirect responses", async () => {
  const own = {}, foreign = {};
  assert.ok(guardRequest(approvedOrigin + "/api/tasks", own, own));
  assert.equal(guardRequest(approvedOrigin, foreign, own), undefined);
  assert.equal(guardRequest(approvedOrigin, undefined, own), undefined);
  assert.equal(guardRequest("http://127.0.0.1:21575", own, own), undefined);
  assert.equal(approvedUrl("http://credential@127.0.0.1:21574"), undefined);
  assert.equal(approvedUrl("ws://127.0.0.1:21574/"), undefined);
  assert.equal(permitsStatus(307), false);
  let calls = 0;
  const mock = (options, listener) => {
    calls++;
    assert.equal(options.hostname, "127.0.0.1");
    assert.equal(options.port, 21574);
    assert.equal(options.agent, false);
    const outbound = new EventEmitter();
    outbound.end = () => listener({ statusCode: 302, headers: { location: "http://127.0.0.1:21575/" }, destroy() {} });
    return outbound;
  };
  await assert.rejects(fetchApproved("http://127.0.0.1:21575/", "GET", {}, null, mock));
  assert.equal(calls, 0);
  await assert.rejects(fetchApproved(approvedOrigin + "/redirect", "GET", {}, null, mock));
  assert.equal(calls, 1);
});
