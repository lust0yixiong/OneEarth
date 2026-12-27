import assert from "node:assert/strict";
import { mkdtemp, readFile, readlink, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

export const approvedOrigin = "http://127.0.0.1:21574";

export function approvedUrl(value) {
  try {
    const url = new URL(value);
    return url.origin === approvedOrigin && !url.username && !url.password ? url : undefined;
  } catch { return undefined; }
}

export function guardRequest(url, requestPage, activePage) {
  return !!activePage && requestPage === activePage ? approvedUrl(url) : undefined;
}

export function permitsStatus(status) {
  return Number.isInteger(status) && status >= 200 && (status < 300 || status >= 400) && status <= 599;
}

function report(value) { process.stdout.write(JSON.stringify(value) + "\n"); }
const blocked = ["connection", "proxy-connection", "transfer-encoding", "upgrade", "keep-alive", "te", "trailer"];

function requestHeaders(headers) {
  return Object.fromEntries(Object.entries(headers).filter(([name]) =>
    ![...blocked, "host", "content-length", "proxy-authorization"].includes(name.toLowerCase())));
}

// No proxy, no follow, no browser-side network. Even a same-origin redirect
// is blocked instead of being returned to a client that could follow it.
export function fetchApproved(url, method, headers, body, transport = httpRequest) {
  const target = approvedUrl(url);
  if (!target || !["GET", "HEAD", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"].includes(method))
    return Promise.reject(new Error("blocked"));
  return new Promise((resolve, reject) => {
    const filtered = requestHeaders(headers);
    if (body?.length) filtered["content-length"] = String(body.length);
    const call = transport({ hostname: "127.0.0.1", port: 21574, path: target.pathname + target.search,
      method, headers: filtered, agent: false, signal: AbortSignal.timeout(45000) }, response => {
      if (!permitsStatus(response.statusCode)) { response.destroy(); reject(new Error("blocked")); return; }
      const parts = [];
      let size = 0;
      response.on("error", reject);
      response.on("data", part => {
        size += part.length;
        if (size > 32 * 1024 * 1024) { response.destroy(); reject(new Error("blocked")); return; }
        parts.push(part);
      });
      response.on("end", () => resolve({ status: response.statusCode,
        headers: Object.fromEntries(Object.entries(response.headers).filter(([name, value]) =>
          value !== undefined && ![...blocked, "content-length", "location", "refresh", "link", "alt-svc"].includes(name))
          .map(([name, value]) => [name, Array.isArray(value) ? value.join("\n") : value])),
        body: Buffer.concat(parts),
      }));
    });
    call.on("error", reject);
    call.end(body ?? undefined);
  });
}

const bootstrapMode = scenario => scenario?.bootstrapOnly === "empty" || scenario?.bootstrapOnly === "restored";

async function checkBootstrap(page, scenario, requests) {
  let pageErrors = 0;
  page.on("pageerror", () => { pageErrors++; });

  async function checkFrame(expected) {
    const input = page.getByRole("textbox", { name: "研究问题" });
    await input.waitFor();
    assert.equal(await input.inputValue() === expected, true);
    assert.equal(await input.getAttribute("aria-activedescendant"), null);
    assert.equal(await page.getByRole("option", { selected: true }).count(), 0);
    assert.equal(await page.locator(".v21-geo canvas").count(), 1);
    assert.equal(await page.getByRole("button", { name: "发送或查找", exact: true }).isDisabled(), !expected);
    assert.equal(requests.some(hit => hit.method === "POST" && (hit.path === "/api/ag-ui" || hit.path.endsWith("/actions"))), false);
    assert.equal(pageErrors, 0);
    return input;
  }

  await page.goto(approvedOrigin + "/");
  const input = await checkFrame("");
  if (scenario.bootstrapOnly === "restored") {
    const draft = "首帧回归草稿";
    await input.fill(draft);
    await page.waitForFunction(text => {
      const conversation = sessionStorage.getItem("v21/conversation");
      if (!conversation) return false;
      try { return JSON.parse(sessionStorage.getItem("v21/draft/" + conversation) ?? "null")?.question === text; }
      catch { return false; }
    }, draft);
    await page.reload();
    await checkFrame(draft);
  }
}

async function runCases(browser, scenarios, engine) {
  let passed = true;
  for (const [index, scenario] of scenarios.entries()) {
    let stage = "open";
    let page;
    const requests = [];
    let blockedTraffic = false;
    const context = await browser.newContext({
      viewport: scenario.viewport ?? { width: 1440, height: 900 },
      serviceWorkers: "block", acceptDownloads: false,
      ...(scenario.storageState ? { storageState: scenario.storageState } : {}),
    });
    try {
      if (typeof context.routeWebSocket !== "function") throw Error("guard-unavailable");
      await context.routeWebSocket("**/*", async socket => { blockedTraffic = true; await socket.close(); });
      await context.route("**/*", async route => {
        const request = route.request();
        try {
          const url = guardRequest(request.url(), request.frame().page(), page);
          if (!url) throw Error("blocked");
          const response = await fetchApproved(url.href, request.method(), await request.allHeaders(), request.postDataBuffer());
          await route.fulfill(response);
        } catch {
          blockedTraffic = true;
          await route.abort("blockedbyclient").catch(() => {});
        }
      });
      page = await context.newPage();
      context.on("page", popup => { if (popup !== page) { blockedTraffic = true; void popup.close().catch(() => {}); } });
      page.on("request", request => {
        const url = approvedUrl(request.url());
        if (!url || !url.pathname.startsWith("/api/")) return;
        let body;
        try { body = request.postDataJSON(); } catch { /* A GET does not send a body. */ }
        requests.push({ request, path: url.pathname, method: request.method(), body });
      });
      const match = (path, method = "GET", accept = () => true) => response => {
        const hit = requests.find(entry => entry.request === response.request());
        return hit?.path === path && hit.method === method && accept(hit.body);
      };
      const statuses = {};
      if (bootstrapMode(scenario)) {
        stage = "workspace-bootstrap";
        await checkBootstrap(page, scenario, requests);
        assert.equal(blockedTraffic, false);
        report({ engine, scenario: index + 1, status: "passed", operation: stage });
        continue;
      }
      stage = "selected-products";
      const selected = page.waitForResponse(match("/api/coverage/cells", "POST", body => body?.requireSelection && !body.includeDatasetDois), { timeout: 35000 });
      await Promise.all([selected, page.goto(approvedOrigin + "/?cell=" + scenario.cell)]);
      statuses.selectedProducts = (await selected).status();
      await page.getByRole("heading", { name: "网格概览" }).waitFor();
      assert.equal(await page.locator(".v21-geo canvas").count(), 1);
      assert.equal(await page.getByRole("button", { name: "发送或查找", exact: true }).count(), 1);
      assert.ok(requests.filter(hit => hit.path === "/api/coverage/cells").every(hit => hit.body.cells.length <= 512));
      assert.ok(!requests.some(hit => hit.method === "POST" && (hit.path === "/api/ag-ui" || hit.path.endsWith("/actions"))));
      if (scenario.discoveryQuery) {
        stage = "discovery";
        const input = page.getByRole("textbox", { name: "研究问题" });
        await input.fill(scenario.discoveryQuery);
        const [found] = await Promise.all([page.waitForResponse(match("/api/data-access/search", "POST")), input.press("Enter")]);
        statuses.discovery = found.status();
        assert.ok(!requests.some(hit => hit.path === "/api/ag-ui" || hit.path.endsWith("/actions")));
        if (found.ok()) await page.waitForFunction(() => document.querySelector("textarea[data-workspace-editor]")?.value === "");
        else assert.equal(await input.inputValue(), scenario.discoveryQuery);
        await page.goto(approvedOrigin + "/?cell=" + scenario.cell);
        await page.getByRole("heading", { name: "网格概览" }).waitFor();
      }
      if (scenario.question) {
        stage = "adoption";
        const [adopted] = await Promise.all([
          page.waitForResponse(response => /^\/api\/workspaces\/[^/]+\/actions$/.test(new URL(response.url()).pathname) && response.request().method() === "POST"),
          page.getByRole("button", { name: "采用此网格与时段" }).click(),
        ]);
        statuses.adoption = adopted.status();
        await page.getByRole("button", { name: /已采用/ }).first().waitFor();
        stage = "research";
        const input = page.getByRole("textbox", { name: "研究问题" });
        await input.fill(scenario.question);
        const [started] = await Promise.all([page.waitForResponse(match("/api/ag-ui", "POST"), { timeout: 60000 }), page.getByRole("button", { name: "发送或查找" }).click()]);
        assert.ok(started.ok());
        const wire = started.request().postDataJSON();
        assert.ok(wire.forwardedProps?.oneearth?.submission?.workspaceResearch?.actionId);
        stage = "archive";
        const path = "/api/tasks/" + wire.runId + "/record";
        const archive = requests.some(hit => hit.path === path && hit.method === "GET")
          ? undefined : page.waitForResponse(response => match(path)(response) && response.ok(), { timeout: 60000 });
        if (archive) statuses.archive = (await archive).status();
        await page.getByRole("button", { name: "本轮来源与依据" }).first().waitFor();
        assert.equal(requests.filter(hit => hit.path === "/api/ag-ui" && hit.body?.runId === wire.runId).length, 1);
        if (scenario.followUp) {
          stage = "follow-up";
          await input.fill(scenario.followUp);
          const [continued] = await Promise.all([page.waitForResponse(match("/api/ag-ui", "POST"), { timeout: 60000 }), input.press("Enter")]);
          assert.equal(continued.request().postDataJSON().forwardedProps.oneearth.submission.previousTaskId, wire.runId);
          assert.ok(continued.ok());
          statuses.followUp = continued.status();
        }
      }
      assert.equal(blockedTraffic, false);
      report({ engine, scenario: index + 1, status: "passed", statuses });
    } catch {
      passed = false;
      report({ engine, scenario: index + 1, operation: stage, status: blockedTraffic ? "blocked-traffic" : "failed" });
    } finally { await context.close(); }
  }
  return passed;
}

async function main() {
  let phase = "arguments";
  let wrapperDir;
  try {
    const { values } = parseArgs({ options: { base: { type: "string" }, cases: { type: "string" }, engine: { type: "string" } } });
    if (values.base !== approvedOrigin || !values.cases || (values.engine && !["chromium", "webkit"].includes(values.engine)))
      throw Error("invalid");
    phase = "network-guard";
    // Playwright routes alone cannot intercept every redirect or preconnect.
    // The browser may start only in a separate, empty Linux network namespace.
    if (process.platform !== "linux" || ["DEBUG", "PWDEBUG", "NODE_DEBUG", "NODE_DEBUG_NATIVE"].some(key => process.env[key])) throw Error("unavailable");
    const hostNet = await readlink("/proc/self/ns/net");
    wrapperDir = await mkdtemp(join(tmpdir(), "oe-browser-"));
    const wrapper = join(wrapperDir, "launch");
    const shell = "#!/bin/sh\nexec /usr/bin/unshare --user --map-root-user --net -- /bin/sh -c '\n" +
      'ns=$(/usr/bin/readlink /proc/self/ns/net) || exit 125\n[ "$ns" != "$OE_HOST_NET" ] || exit 125\n' +
      'exec "$@"\n' + "' oneearth \"$OE_BROWSER\" \"$@\"\n";
    await writeFile(wrapper, shell, { mode: 0o700 });
    phase = "approved-cases";
    const scenarios = JSON.parse(await readFile(values.cases, "utf8"));
    if (!Array.isArray(scenarios) || !scenarios.length || scenarios.some(s => !s || s.reloadDuringStream ||
      (s.bootstrapOnly !== undefined ? !bootstrapMode(s) : !/^[0-9a-f]{15}$/.test(s.cell)))) throw Error("invalid");
    phase = "network-guard";
    const playwright = await import("playwright-core");
    for (const name of values.engine ? [values.engine] : ["chromium", "webkit"]) {
      phase = "network-guard";
      const browser = await playwright[name].launch({ executablePath: wrapper, headless: true,
        env: { ...process.env, OE_HOST_NET: hostNet, OE_BROWSER: playwright[name].executablePath() } });
      try {
        phase = "approved-cases";
        if (!await runCases(browser, scenarios, name)) process.exitCode = 1;
      } finally { await browser.close(); }
    }
  } catch {
    report({ operation: phase, status: "refused" });
    process.exitCode = 1;
  } finally {
    if (wrapperDir) await rm(wrapperDir, { recursive: true, force: true }).catch(() => {});
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await main();
