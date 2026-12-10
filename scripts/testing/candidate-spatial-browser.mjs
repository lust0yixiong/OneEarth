import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, webkit } from "playwright-core";

const [fixtureDir, output, expectedIndexSha] = process.argv.slice(2);
assert.ok(fixtureDir && output && expectedIndexSha, "Supply the fixture directory, evidence directory and expected index SHA-256.");
const ready = JSON.parse(await readFile(join(fixtureDir, "ready.json"), "utf8"));
const origin = new URL(ready.workbenchUrl);
assert.equal(origin.protocol, "http:");
assert.equal(origin.hostname, "127.0.0.1");
assert.ok(origin.port && !["5174", "5433", "5474", "5475", "5476"].includes(origin.port));
const index = await fetch(origin, { redirect: "error", signal: AbortSignal.timeout(10_000) });
assert.equal(index.status, 200);
const indexSha = createHash("sha256").update(Buffer.from(await index.arrayBuffer())).digest("hex");
assert.equal(indexSha, expectedIndexSha);

const root = "/visualizations/haina";
const c40 = root + "/1846639/";
const forest = root + "/1846764/";
const canvas = 'canvas[data-painted="true"]';
const report = { origin: origin.origin, indexSha, browsers: [], passed: false };

async function runScene(browser, name, scene, query, pathPrefix, verifyScene) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    serviceWorkers: "block",
  });
  const data = { scene, blockedRequests: [], pageErrors: [], responses: [] };
  try {
    await context.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin === origin.origin || url.protocol === "blob:" || url.protocol === "data:") return route.continue();
      data.blockedRequests.push(url.origin);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.on("pageerror", error => data.pageErrors.push(error.message));
    page.on("response", response => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith(pathPrefix)) {
        data.responses.push({ path, status: response.status(), service: response.headers()["x-oneearth-service"] });
      }
    });
    await page.goto(new URL(query, origin).href, { waitUntil: "domcontentloaded" });
    await page.locator(canvas).waitFor();
    await verifyScene(page, data);
    await page.screenshot({ path: join(output, scene + "-" + name + ".png"), timeout: 10_000 });
    assert.deepEqual(data.blockedRequests, []);
    assert.deepEqual(data.pageErrors, []);
    assert.ok(data.responses.length > 0 && data.responses.every(response => response.status === 200 && response.service === "spatial"));
    data.passed = true;
    return data;
  } finally {
    await writeFile(join(output, scene + "-" + name + ".json"), JSON.stringify(data, null, 2) + "\n");
    await context.close();
  }
}

function observed(data, path) {
  assert.ok(data.responses.some(response => response.path === path && response.status === 200 && response.service === "spatial"), "Missing spatial response " + path);
}

async function verifyImerg(page, data) {
  await page.waitForFunction(() => document.querySelector('canvas[data-painted="true"]')?.dataset.rainLoading === "false");
  assert.equal(await page.getByLabel("降水年份", { exact: true }).inputValue(), "2024");
  const tiles = new Set(data.responses.filter(response => response.path.endsWith(".bin.gz")).map(response => response.path));
  assert.equal(tiles.size, 36);
  data.tiles = [...tiles].sort();
}

async function verifyC40(page, data) {
  await page.locator(".c40-legend-bar").waitFor();
  const city = page.getByLabel("C40 城市", { exact: true });
  await page.waitForFunction(() => document.querySelector('select[aria-label="C40 城市"] option:checked')?.textContent === "上海");
  await page.waitForFunction(() => performance.getEntriesByType("resource").some(entry => new URL(entry.name).pathname.endsWith("/1846639/shanghai.webp")));
  data.initialCity = await city.locator("option:checked").innerText();
  const next = page.waitForResponse(response => new URL(response.url()).pathname === c40 + "beijing.webp");
  await city.selectOption("beijing-chn");
  const response = await next;
  assert.equal(await response.finished(), null);
  data.switchedCity = await city.locator("option:checked").innerText();
  assert.equal(data.switchedCity, "北京");
  observed(data, c40 + "shanghai.webp");
  observed(data, c40 + "beijing.webp");
}

async function verifyForest(page, data) {
  await page.getByText("大兴安岭森林 · 嵌入 PCA", { exact: true }).waitFor();
  const timeline = page.getByRole("group", { name: "森林嵌入时间轴" });
  await timeline.getByRole("button", { name: "选择森林日期，当前 2023-07-15" }).waitFor();
  await page.waitForFunction(() => performance.getEntriesByType("resource").some(entry => new URL(entry.name).pathname.endsWith("/1846764/20230715.webp")));
  const next = page.waitForResponse(response => new URL(response.url()).pathname === forest + "20230815.webp");
  await timeline.getByRole("button", { name: "下一时相", exact: true }).click();
  const response = await next;
  assert.equal(await response.finished(), null);
  await timeline.getByRole("button", { name: "选择森林日期，当前 2023-08-15" }).waitFor();
  observed(data, forest + "20230715.webp");
  observed(data, forest + "20230815.webp");
}

try {
  for (const [name, engine] of [["chromium", chromium], ["webkit", webkit]]) {
    const browser = await engine.launch({
      executablePath: name === "chromium" ? process.env.CHROME_PATH : undefined,
      headless: true,
      timeout: 30_000,
    });
    const result = { name, version: browser.version(), scenes: [] };
    report.browsers.push(result);
    try {
      result.scenes.push(await runScene(browser, name, "imerg", "/?viz=rain&rainYear=2024&rainMonth=7", "/precip-data/", verifyImerg));
      result.scenes.push(await runScene(browser, name, "c40", "/?viz=c40", c40, verifyC40));
      result.scenes.push(await runScene(browser, name, "forest", "/?viz=forest", forest, verifyForest));
    } finally {
      await browser.close();
    }
  }
  report.passed = true;
} catch (error) {
  report.error = error.message;
  throw error;
} finally {
  await writeFile(join(output, "spatial-browser.json"), JSON.stringify(report, null, 2) + "\n");
}
