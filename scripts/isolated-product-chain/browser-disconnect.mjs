import assert from "node:assert/strict";
import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {chromium, webkit} from "playwright-core";
import {startDisconnectRelay} from "./browser-disconnect-relay.mjs";
import {openQuestion, questionControls} from "./browser-entry.mjs";
import {compareRawRequests, rawRequestSnapshot} from "./browser-request-snapshots.mjs";

const normal = {name: "normal", query: "开发浏览器：为地表温度研究整理两批数据资料，解释各自原出处。", count: 2};
const disconnected = {name: "disconnect", query: "开发浏览器断流：为地表温度研究找一批资料，解释原出处。", count: 1};
const control = "http://127.0.0.1:11905";
const operationKey = "x-oneearth-operation-key";
const chatUrl = "/api/ag-ui";

async function fixture(path, body) {
  const response = await fetch(control + "/control/" + path, {
    ...(body === undefined ? {} : {
      method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body),
    }),
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200, "Fixture control: " + path);
  return response.json();
}

async function waitFor(read, label, timeout = 30000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await read();
    if (result) return result;
    await delay(75);
  }
  throw Error("Timed out waiting for " + label);
}

// Read a clone of the response in the browser. The product keeps its original
// stream and receives unmodified frames. This probe keeps only first-frame IDs.
function observeFirstFrame() {
  const fetchFromPage = window.fetch.bind(window);
  window.fetch = async (input, options) => {
    const response = await fetchFromPage(input, options);
    if (options?.method === "POST" && new URL(response.url).pathname === "/api/ag-ui" &&
        response.headers.get("content-type")?.split(";")[0] === "text/event-stream") {
      const reader = response.clone().body.getReader();
      void (async () => {
        const decoder = new TextDecoder();
        let pending = "";
        try {
          while (pending.length < 65536) {
            const {done, value} = await reader.read();
            if (done) return;
            pending += decoder.decode(value, {stream: true});
            const frames = pending.split(/\r?\n\r?\n/u);
            pending = frames.pop();
            for (const frame of frames) {
              const data = frame.split(/\r?\n/u).filter(line => line.startsWith("data:"));
              if (!data.length) continue;
              const {type, runId, threadId} = JSON.parse(data.map(line => line.slice(5)).join("\n"));
              window.oneEarthDisconnectFirstFrame ??= {type, runId, threadId, at: Date.now()};
              if (type === "RUN_FINISHED" || type === "RUN_ERROR") {
                window.oneEarthDisconnectTerminalFrame = {type, runId, threadId};
                return;
              }
            }
          }
        } catch {
          // A malformed or absent first frame fails the test's explicit wait.
        } finally {
          void reader.cancel().catch(() => {});
        }
      })();
    }
    return response;
  };
}

function identityOf(record) {
  return {runId: record.id, threadId: record.conversationId, turnId: record.turnId};
}

function discoveryFacts(state, runId) {
  return state.submissions.filter(row => row.runId === runId).map(row => ({
    operationId: row.operationId, requestId: row.requestId, remoteId: row.remoteId,
    query: row.input.query, item: row.item.id, url: row.item.url,
  }));
}

function modelFacts(state, runId) {
  return state.modelCalls.filter(row => row.runId === runId).map(row => ({
    ordinal: row.ordinal, phase: row.decision?.kind,
  }));
}

async function checkVisibleBatches(message, batches) {
  const records = message.locator("details[data-batch-id][data-operation-id]");
  assert.equal(await records.count(), batches.length);
  for (const row of batches) {
    const detail = records.and(message.locator(
      `[data-batch-id="${row.batchId}"][data-operation-id="${row.operationId}"]`));
    assert.equal(await detail.count(), 1);
    if (await detail.getAttribute("open") === null) await detail.locator("summary").click();
    const links = await detail.locator("a[href]").evaluateAll(nodes => nodes.map(node => node.href));
    for (const item of row.items) assert.equal(links.filter(url => url === item.url).length, 1);
  }
}

async function reopenFromHistory(page, identity, message) {
  const button = name => page.getByRole("button", {name, exact: true});
  await button("开始新对话").click();
  await message.waitFor({state: "detached"});
  const other = await page.evaluate(() => history.state?.oneearthSession);
  assert.ok(other && other !== identity.threadId);
  await button("OneEarth 首页").click();
  await questionControls(page, "home").input.waitFor();
  if (await page.locator(".oe-shell[data-desktop-entry][data-global]").count()) {
    await button("继续研究").click();
    await questionControls(page, "chat").input.waitFor();
  }
  await button("历史会话").click();
  const list = page.getByRole("region", {name: "历史会话列表", exact: true});
  await list.locator(`button[data-session-id="${identity.threadId}"]`).click();
  await list.waitFor({state: "hidden"});
  await message.waitFor();
  const restored = await page.evaluate(() => history.state?.oneearthSession);
  assert.equal(restored, identity.threadId);
  assert.equal(await page.locator(`#message-${identity.runId}`).count(), 1);
  return {other, restored};
}

async function checkBrowser(engine, target, output, {name, query, count}) {
  const disconnect = name === "disconnect";
  const report = {engine: engine.name(), scenario: name, upstream: target.origin, query, browserReads: [], rawSnapshots: {}};
  const relay = await startDisconnectRelay(target);
  report.relay = relay.origin;
  const submissions = [];
  const pageErrors = [];
  let browser;
  let stage = "setup";
  try {
    await fixture("release", {kind: "discovery"});
    await fixture("gates", {discovery: {enabled: disconnect, query: query + " · 第一批"}});
    browser = await engine.launch({
      headless: true,
      ...(engine === chromium ? {
        executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      } : {}),
    });
    report.browserVersion = browser.version();
    const context = await browser.newContext({viewport: {width: 1512, height: 1000}, serviceWorkers: "block"});
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      return url.origin === relay.origin || ["blob:", "data:"].includes(url.protocol)
        ? route.continue() : route.abort();
    });
    await context.addInitScript(observeFirstFrame);
    const page = await context.newPage();
    const readStarts = new WeakMap();
    page.on("pageerror", error => pageErrors.push(error.name));
    page.on("request", request => {
      const path = new URL(request.url()).pathname;
      if (request.method() === "GET" && path.startsWith("/api/tasks/")) readStarts.set(request, Date.now());
      if (request.method() !== "POST" || path !== chatUrl) return;
      const {runId, threadId, messages} = request.postDataJSON();
      submissions.push({identity: {runId, threadId, turnId: messages.at(-1).id}, key: request.headers()[operationKey]});
    });
    page.on("response", response => {
      const path = new URL(response.url()).pathname;
      const startedAt = readStarts.get(response.request());
      if (startedAt !== undefined) {
        report.browserReads.push({path, status: response.status(), startedAt, at: Date.now()});
      }
    });

    stage = "open the submission page";
    const form = await openQuestion(page, relay.origin + "/" + target.search);
    report.entry = form.entry;
    await form.input.fill(query);
    assert.equal(submissions.length, 0);
    report.rawSnapshots.beforeSubmit = rawRequestSnapshot(await fixture("state"));
    await form.send.click();
    stage = "receive genuine SSE";
    const original = await waitFor(() => submissions[0], "the original browser POST");
    const {identity, key} = original;
    assert.ok(key && Object.values(identity).every(id => typeof id === "string" && id));
    report.identity = identity;
    const path = "/api/tasks/" + encodeURIComponent(identity.runId);
    const readOriginal = async (suffix = "") => {
      const response = await fetch(target.origin + path + suffix, {
        headers: {[operationKey]: key}, signal: AbortSignal.timeout(5000),
      });
      assert.equal(response.status, 200, "Protected original " + suffix);
      return response.json();
    };
    await page.waitForFunction(() => !!window.oneEarthDisconnectFirstFrame);
    report.firstFrame = await page.evaluate(() => window.oneEarthDisconnectFirstFrame);
    assert.equal(report.firstFrame.type, "RUN_STARTED");
    assert.equal(report.firstFrame.runId, identity.runId);
    assert.equal(report.firstFrame.threadId, identity.threadId);
    if (disconnect) {
      stage = "wait for the held discovery";
      const held = await waitFor(async () => {
        const state = await fixture("state");
        return state.submissions.find(row => row.runId === identity.runId && row.gateHeld &&
          state.gates.discovery.heldRemoteIds.includes(row.remoteId));
      }, "the original run's held discovery task");
      const pending = await readOriginal();
      assert.deepEqual(identityOf(pending), identity);
      assert.ok(["queued", "running"].includes(pending.status), "The held run must be nonterminal");
      report.beforeCut = {status: pending.status, operationId: held.operationId, remoteId: held.remoteId};

      stage = "cut TCP and observe browser recovery GET before gate release";
      report.cut = await relay.cutOnce();
      assert.ok(report.cut.socketClosed && report.cut.at >= report.firstFrame.at);
      const readAfterCut = (suffix = "") => report.browserReads.find(row =>
        row.startedAt >= report.cut.at && row.path === path + suffix && row.status === 200);
      report.firstRecovery = await waitFor(() => readAfterCut(), "browser GET of the original task");
      await fixture("release", {kind: "discovery"});
      report.releasedAt = Date.now();
      report.recoveryArchive = await waitFor(() => readAfterCut("/record"), "browser GET of the original archive", 90000);
      assert.equal(await page.evaluate(() => window.oneEarthDisconnectTerminalFrame), undefined);
    } else {
      await page.waitForFunction(() => !!window.oneEarthDisconnectTerminalFrame, undefined, {timeout: 90000});
      report.terminalFrame = await page.evaluate(() => window.oneEarthDisconnectTerminalFrame);
      assert.equal(report.terminalFrame.type, "RUN_FINISHED");
      assert.equal(report.terminalFrame.runId, identity.runId);
      assert.equal(report.terminalFrame.threadId, identity.threadId);
    }

    stage = "recover the original archive, operations and source links";
    const message = page.locator(`#message-${identity.runId}[data-runtime-phase="complete"]`);
    await message.waitFor({timeout: 90000});
    const record = await readOriginal("/record");
    const inventory = await readOriginal("/operations");
    assert.deepEqual(identityOf(record), identity);
    assert.equal(record.question, query);
    assert.equal(inventory.runId, identity.runId);
    assert.equal(inventory.conversationId, identity.threadId);
    const batches = record.result.workspaceDiscoveries.map(row => ({
      operationId: row.operationId, batchId: row.batchId,
      items: row.items.map(item => ({id: item.id, url: item.url})),
    }));
    assert.equal(batches.length, count);
    assert.deepEqual(inventory.operations.map(row => row.operationId).sort(),
      batches.map(row => row.operationId).sort());
    await checkVisibleBatches(message, batches);
    report.batches = batches;

    stage = "cold refresh in the original browser context";
    const beforeReload = await fixture("state");
    report.rawSnapshots.beforeReload = rawRequestSnapshot(beforeReload);
    report.reloadedAt = Date.now();
    await page.reload();
    await message.waitFor({timeout: 30000});
    report.reloadArchive = await waitFor(() => report.browserReads.find(row =>
      row.startedAt >= report.reloadedAt && row.path === path + "/record" && row.status === 200),
    "browser GET of the original archive after reload");
    assert.equal(await page.evaluate(() => history.state?.oneearthSession), identity.threadId);
    await checkVisibleBatches(message, batches);
    assert.equal(await page.locator(`#message-${identity.runId}`).count(), 1);
    assert.deepEqual(identityOf(await readOriginal("/record")), identity);
    assert.deepEqual((await readOriginal("/operations")).operations.map(row => row.operationId).sort(),
      batches.map(row => row.operationId).sort());
    await delay(1600);
    const after = await fixture("state");
    report.rawSnapshots.afterReload = rawRequestSnapshot(after);
    const discoveries = discoveryFacts(after, identity.runId);
    const model = modelFacts(after, identity.runId);
    Object.assign(report, {discoveries, model});
    report.rawVerification = compareRawRequests(report.rawSnapshots, discoveryFacts(beforeReload, identity.runId), identity.runId, count);
    await page.screenshot({path: join(output, engine.name() + "-" + name + "-restored.png")});
    stage = "verify raw request snapshots and accepted identities";
    assert.deepEqual(report.rawVerification.issues, []);
    assert.equal(submissions.length, 1);
    assert.equal(relay.submissions(), 1);
    assert.deepEqual(discoveryFacts(beforeReload, identity.runId), discoveries);
    assert.deepEqual(modelFacts(beforeReload, identity.runId), model);
    assert.deepEqual(model.map(row => row.phase), ["operations", "answer"]);
    assert.deepEqual(discoveries.map(row => row.query).sort(), ["第一批", "第二批"].slice(0, count).map(suffix => query + " · " + suffix).sort());
    for (const field of ["operationId", "requestId", "remoteId"]) {
      assert.ok(discoveries.every(row => row[field]));
      assert.equal(new Set(discoveries.map(row => row[field])).size, count);
    }
    for (const batch of batches) {
      const found = discoveries.find(row => row.operationId === batch.operationId);
      assert.ok(found);
      assert.deepEqual(batch.items, [{id: found.item, url: found.url}]);
    }

    stage = "reopen the original thread through landing page history";
    report.history = await reopenFromHistory(page, identity, message);
    await checkVisibleBatches(message, batches);
    await delay(1600);
    const afterHistory = rawRequestSnapshot(await fixture("state"));
    report.rawSnapshots.afterHistory = afterHistory;
    assert.deepEqual(afterHistory, {...report.rawSnapshots.afterReload, at: afterHistory.at});
    assert.equal(submissions.length, 1);
    assert.equal(relay.submissions(), 1);
    assert.deepEqual(pageErrors, []);
    report.passed = true;
    return identity.runId;
  } finally {
    report.stage = stage;
    report.postCount = relay.submissions();
    report.pageErrorCount = pageErrors.length;
    // The gate is shared. Always release pending fixture work before resetting it.
    try {
      await fixture("release", {kind: "discovery"});
      await fixture("gates", {discovery: {enabled: false}});
    } finally {
      try {
        await browser?.close();
      } finally {
        await relay.close();
        await writeFile(join(output, engine.name() + "-" + name + ".json"), JSON.stringify(report, null, 2) + "\n");
      }
    }
  }
}

export async function runBrowserDisconnect() {
  const output = process.env.ONEEARTH_PRODUCT_BROWSER_EVIDENCE;
  assert.ok(output, "Choose an evidence directory explicitly");
  const target = new URL(process.env.ONEEARTH_PRODUCT_URL ?? "http://127.0.0.1:11904");
  assert.equal(target.origin, "http://127.0.0.1:11904");
  assert.ok(target.href === target.origin + "/" || target.href === target.origin + "/?view=chat");
  await mkdir(output, {recursive: true});
  const runIds = [];
  const errors = [];
  for (const engine of [chromium, webkit]) {
    for (const scenario of [normal, disconnected]) {
      try {
        runIds.push(await checkBrowser(engine, target, output, scenario));
      } catch (error) {
        errors.push(new Error(engine.name() + " " + scenario.name, {cause: error}));
      }
    }
  }
  if (errors.length) throw new AggregateError(errors, "Dual-browser TCP disconnect regression failed");
  assert.equal(new Set(runIds).size, 4, "Each clean browser scenario must have its own original run");
  console.log(JSON.stringify({passed: true, output, runIds}));
}
