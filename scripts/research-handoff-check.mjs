import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { nativeChatSubmission } from "./read-native-chat.mjs";
import { nativeChatFixture } from "./native-chat-fixture.mjs";
import { mkdir } from "node:fs/promises";
const url = new URL(process.env.ONEEARTH_URL || "http://127.0.0.1:5894/");
assert.equal(url.hostname, "127.0.0.1");
assert.ok(url.port && url.port !== "5174");
const folder = process.env.ONEEARTH_EVIDENCE_DIR || ".local/handoff";
await mkdir(folder, { recursive: true });
const b = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" },
);
try {
  for (const width of [1440, 390, 320, 768, 1024]) {
    const p = await b.newPage({ viewport: { width, height: width < 600 ? 844 : 900 } });
    const requests = [],
      errors = [];
    p.setDefaultTimeout(8500);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/api/ag-ui", (r) => {
      requests.push(
        nativeChatSubmission(r.request()).forwardedProps.oneearth.submission.context.browserTurnFrame,
      );
      return nativeChatFixture(r, {
        response: {
          message: "已收到选区。",
          answerNotes: { references: [], sources: [], reviewed: 0, elapsedMs: 1, executor: "UI fixture" },
        },
      });
    });
    try {
      await p.goto(url.href);
      await p.locator(".oe-examples button").first().click();
      const send = async (value) => {
        const box = p.locator("#chat-question-input");
        await box.fill(value);
        await box.press("Enter");
      };
      const click = async (label) =>
        p
          .locator('[aria-label="' + label + '"]:visible')
          .first()
          .click();
      await p.locator(".oe-hour-chart svg").first().waitFor();
      await send("把这张图换成折线图");
      await p.locator(".oe-hour-chart polyline").waitFor();
      assert.equal(requests.length, 0);
      await send("查看数据表");
      await p.locator(".oe-hour-chart table").waitFor();
      assert.equal(requests.length, 0);
      await click("在画布中打开");
      const table = p.locator("#oe-stage [data-object=DataTable]");
      const method = table.getByLabel("计算方法");
      assert.equal(await method.inputValue(), "top");
      const sum = () => table.locator(".rain-label").last().locator("b").innerText();
      const original = await sum();
      await click("选择第 14 行");
      await click("选择第 16 行");
      assert.equal(await sum(), original);
      await p.screenshot({ path: folder + "/selection-" + width + ".png" });
      await send("用选中的行绘图");
      await p.locator("#oe-stage [data-object=Chart] polyline").waitFor();
      assert.equal(await p.locator("#oe-stage [data-object=Chart] g[role=button]").count(), 2);
      assert.equal(requests.length, 0);
      await send("查看数据表");
      await table.waitFor();
      const reply = p.waitForResponse("**/api/ag-ui");
      await send("分析选中的两行");
      await reply;
      assert.equal(requests[0].hourly.method, "manual");
      assert.deepEqual(requests[0].hourly.hours, [13, 15]);
      assert.equal(requests[0].presentation.views[0].kind, "DataTable");
      assert.equal(requests[0].presentation.views[0].form, "canvas");
      assert.equal(await method.inputValue(), "top");
      await click("返回对话");
      await p.locator(".rain-presets button:last-child").first().click();
      await p.locator(".oe-hour-chart").waitFor();
      await click("在画布中打开");
      assert.equal(await table.locator('input[aria-label^="选择第"]:checked').count(), 0);
      assert.deepEqual(errors, []);
      console.log(
        width,
        "PASS 2 selected hours; original aggregate retained; selection cleared after cell change",
      );
    } catch (e) {
      await p.screenshot({ path: folder + "/issue-" + width + ".png" });
      throw e;
    } finally {
      await p.close();
    }
  }
} finally {
  await b.close();
}
