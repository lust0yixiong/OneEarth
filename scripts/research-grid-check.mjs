import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { getRes0Cells, cellToChildren } from "h3-js";
import { mkdir } from "node:fs/promises";
const url = new URL(process.env.ONEEARTH_URL || "http://127.0.0.1:5894/");
assert.equal(url.hostname, "127.0.0.1");
assert.ok(url.port && url.port !== "5174", "Use a separate development instance");
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" },
);
const output = ".local/shell-check";
await mkdir(output, { recursive: true });
const ids = new Set(getRes0Cells().flatMap((c) => cellToChildren(c, 2)));
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 900 },
      reducedMotion: "reduce",
    });
    const errors = [],
      counts = new Map(),
      details = new Map();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", async (response) => {
      if (!response.ok() || new URL(response.url()).pathname !== "/api/coverage/cells") return;
      const request = response.request().postDataJSON();
      if (request.grid.key !== "h2") return;
      try {
        const data = await response.json();
        let rev = counts.get(data.revision);
        if (!rev) counts.set(data.revision, (rev = new Map()));
        const map = new Map(data.cells);
        for (const id of data.ready) rev.set(id, map.get(id) ?? 0);
        if (request.includeReferences)
          for (const [id, refs] of data.references) details.set(data.revision + id, refs);
      } catch {}
    });
    const shot = async (title) => page.screenshot({ path: output + "/" + title + "-" + width + ".png" });
    try {
      await page.goto(url.href, { waitUntil: "domcontentloaded" });
      const globe = page.locator("#atlas");
      await page.waitForSelector('#atlas[data-coverage-status="ready"]', { timeout: 45000 });
      const rev = await globe.getAttribute("data-coverage-revision");
      assert.match(rev, /^[\da-f]{64}$/);
      assert.equal(await globe.getAttribute("data-coverage-ready"), String(ids.size));
      await page.waitForTimeout(500);
      const map = counts.get(rev);
      assert.deepEqual(new Set(map.keys()), ids);
      const box = await globe.boundingBox();
      const info = page.locator("#grid-card");
      const grid = page.locator("#grid-data-popover");
      for (const wantData of [true, false]) {
        let key, x, y;
        for (const [dx, dy] of [
          [0.118, -0.01],
          [0, 0],
          [0.18, -0.025],
          [0.06, -0.06],
          [0.29, 0.18],
          [0.32, 0.15],
          [0.12, 0.26],
          [-0.36, 0.19],
          [-0.22, -0.2],
          [0.22, -0.24],
          [0.4, 0.12],
        ]) {
          x = box.x + box.width / 2 + dx * Math.min(box.width, box.height);
          y = box.y + box.height / 2 + dy * Math.min(box.width, box.height);
          await page.mouse.move(x, y);
          await page.waitForTimeout(540);
          if (!(await page.locator("#grid-card.visible.manual .atlas-count").count())) continue;
          key = await info.getAttribute("data-grid");
          if (map.get(key) > 0 === wantData) break;
          key = null;
        }
        assert.ok(key, "expected a matching grid cell");
        const n = map.get(key);
        if (n) {
          await page.locator(".atlas-members:not(:empty)").waitFor({ timeout: 9000 });
          assert.ok((await info.innerText()).includes("可定位 " + n + " 种"));
        } else assert.ok((await info.innerText()).includes("暂无可定位"));
        await shot(n ? "grid-hover" : "grid-zero");
        await page.mouse.click(x, y);
        const preview = page.locator(".oe-home-grid");
        await preview.waitFor();
        assert.equal(await preview.getAttribute("data-grid"), key);
        await preview.getByRole("button", { name: "在此范围提问" }).click();
        await page.waitForFunction(
          ([key, rev]) => {
            const g = document.querySelector("#grid-data-popover");
            return (
              g?.dataset.grid === key &&
              g.dataset.revision === rev &&
              g.dataset.indexedCount != null &&
              g.querySelector(".grid-data-scope-summary strong")
            );
          },
          [key, rev],
          { timeout: 18000 },
        );
        await page.waitForTimeout(900);
        assert.equal(Number(await grid.getAttribute("data-indexed-count")), n);
        assert.equal(await page.locator(".oe-index-change").count(), 0);
        const refs = details.get(rev + key);
        assert.equal(refs?.length, n);
        const loaded = await grid
          .locator("[data-asset-id]")
          .evaluateAll((rows) => rows.map((row) => row.dataset.assetId));
        const missing = refs.filter(([, sources]) => !sources.some((id) => loaded.includes(id)));
        console.log({
          width,
          cells: map.size,
          populated: [...map.values()].filter(Boolean).length,
          key,
          n,
          loaded: loaded.length,
          missing: missing.map(([key]) => key),
          line: await grid.locator(".grid-data-scope-summary strong").innerText(),
        });
        await shot(n ? "grid-open" : "grid-empty");
        if (n <= 24) assert.deepEqual(missing, []);
        if(n){
          const el=page.locator('#oe-grid [data-object="ResourceList"]');
          const item=grid.locator("[data-asset-id]").first();
          const first=await item.getAttribute("data-asset-id");
          await el.locator('[aria-label="在画布中打开"]').click();
          const stage=page.locator('#oe-stage [data-object="ResourceList"]');
          await stage.locator('#grid-data-popover').waitFor();
          assert.equal(await item.getAttribute("data-asset-id"),first);
          await stage.locator('[aria-label="返回对话"]').click();
          assert.equal(await item.getAttribute("data-asset-id"),first);
        }
        if (n && width === 1440) {
          const item = grid.locator("[data-asset-id]").first();
          const input = page.locator("#chat-question-input");
          await input.fill("保留草稿");
          await item.dragTo(page.locator(".main-workspace"), { timeout: 7000 });
          await page.locator(".workbench-preview:visible").waitFor({ timeout: 9000 });
          await page.waitForTimeout(380);
          await shot("grid-inspect");
          await page.locator('[aria-label="关闭数据速览"]').first().click();
          const assetId = await item.getAttribute("data-asset-id");
          const title = await item.locator("strong").first().textContent();
          assert.ok(assetId && title);
          await item.dragTo(input, { timeout: 7000 });
          const references = page.locator('#oe-composer [data-tool="references"]');
          await references.waitFor({ timeout: 5000 });
          assert.equal(await references.getAttribute("aria-description"), "1 项");
          if (await references.getAttribute("aria-expanded") !== "true") await references.click();
          const chip = page.locator("#oe-composer .composer-references .scope-chip");
          await chip.waitFor({ timeout: 5000 });
          assert.equal(await chip.count(), 1);
          assert.equal(await chip.locator("summary").getAttribute("title"), title);
          assert.equal((await chip.locator("small").textContent()).split(" · ").at(-1), assetId);
          assert.ok(await chip.getByRole("button", { name: "移除" + title, exact: true }).isVisible());
          assert.equal(await input.inputValue(), "保留草稿");
          assert.equal(await page.locator(".message.user").count(), 0);
          assert.equal(await page.locator("[data-oe-drop]").count(), 0);
          await shot("grid-draft");
        }
        await page.getByRole("button", { name: "OneEarth 首页" }).click();
        await page.waitForSelector('#atlas[data-coverage-status="ready"]');
      }
      assert.deepEqual(errors, []);
      if (!process.argv.includes("--stories")) {
        console.log(width, "published grid verified. Optional research corpus not requested");
        continue;
      }
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.mouse.move(2, 2);
      const auto = page.locator("#grid-card.auto.visible.studyScene");
      await auto.waitFor({ timeout: 45000 });
      await auto.click();
      const list = page.locator(".oe-study");
      await list.locator(".oe-item").first().waitFor();
      await page.waitForTimeout(900);
      await shot("study");
      await list.locator('[aria-label="收起"]').click();
      assert.equal(await list.locator(".oe-item:visible").count(), 0);
      await list.locator('[aria-label="展开"]').click();
      await list.locator('[aria-label="在画布中打开"]').click();
      const stage = page.locator("#oe-stage");
      const candidates = stage.locator(".oe-item");
      const n = await candidates.count();
      let opened = false;
      for (let k = 0; k < n; k++) {
        const item = candidates.nth(k);
        const label = await item.locator("small").innerText();
        if (!/10\.|海纳数据枢纽/.test(label)) continue;
        await item.click();
        await stage
          .locator(".oe-identity")
          .filter({ hasText: /查看当前目录|未找到|暂时无法/ })
          .waitFor({ timeout: 20000 });
        if (await stage.locator(".oe-open-asset").count()) {
          await shot("study-resolved");
          await stage.locator(".oe-open-asset").click();
          const preview = page.locator(".workbench-preview:visible");
          await preview.waitFor();
          await list.locator('.oe-item[aria-current="true"]').waitFor();
          assert.equal(await list.locator(".oe-identity").count(), 0);
          await page.waitForTimeout(800);
          await shot("study-inspect");
          await preview.getByRole("button", { name: "关闭数据速览" }).click();
          assert.equal(await preview.count(), 0);
          await list.locator(".oe-item").nth(k).click();
          await list.locator('[aria-label="引用到提问"]').click({ timeout: 18000 });
          await page.waitForFunction(() => document.querySelector("#oe-composer")?.innerText.trim());
          assert.equal(await page.locator(".message.user").count(), 0);
          await shot("study-draft");
          console.log(width, "study to catalogue and Composer", label.slice(0, 65));
          opened = true;
          break;
        }
        await stage.locator('[aria-label="返回"]').click();
      }
      assert.ok(opened, "expected at least one linked current catalogue record in the opening study");
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
