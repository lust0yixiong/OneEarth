import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { isNativeChatSubmission, nativeChatSubmission } from "./read-native-chat.mjs";
import { nativeChatFixture } from "./native-chat-fixture.mjs";
import { fixturePdf } from "./research-pdf-fixture.mjs";
const base = process.env.ONEEARTH_URL || "http://127.0.0.1:5274",
  publicUrl = "https://example.org/oneearth-preview-fixture",
  webUrl = "https://example.org/oneearth-web-fixture",
  fileUrl = "/api/source-preview/files/" + "a".repeat(64) + ".pdf",
  pdf = fixturePdf();
assert.equal(new URL(base).hostname, "127.0.0.1");
assert.ok(new URL(base).port && new URL(base).port !== "5174");
const output = process.env.ONEEARTH_EVIDENCE_DIR || ".local/object-check";
if (output) await mkdir(output, { recursive: true });
const title = "观测高度与不确定度说明",
  webTitle = "观测资料目录";
const refs = [
  { kind: "web", title, url: publicUrl },
  { kind: "web", title: webTitle, url: webUrl },
];
refs.push({ kind: "asset", id: "Q05-1", title: "OISST v2.1 · 日海表温度", source: "NOAA NCEI" });
const reply = {
  message:
    "资料中的不确定度需要核对。〔1〕\n出版方网页另见对应条目。〔2〕海表温度数据另列。〔3〕\n\n**折线图（降水量）**\n\n~~~\n6 |  ●\n5 | ●\n4 |   ●\n~~~\n\n**数据表**\n\n| 时刻 | 降水量 (mm) |\n| --- | --- |\n| 13:00 | 5.2 |\n| 14:00 | 5.8 |\n| 15:00 | 4.8 |",
  answerNotes: {
    references: refs,
    webSources: refs.slice(0, 2).map((ref) => ({ ...ref, snippet: "公开样例。" })),
    sources: [{ id: "Q05-1", reason: "核对版本" }],
    reviewed: 3,
    elapsedMs: 1,
    executor: "UI fixture",
  },
};
const b = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
try {
  for (const width of [1440, 390, 320, 768, 1024]) {
    const p = await b.newPage({ viewport: { width, height: width < 600 ? 844 : 900 }, deviceScaleFactor: 1 });
    p.setDefaultTimeout(11000);
    const errors = [],
      ranges = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/api/source-preview/check", (route) =>
      route.fulfill({ json: { url: route.request().postDataJSON().url, disposition: "preview" } }),
    );
    await p.route("**/api/ag-ui", (route) => nativeChatFixture(route, { response: reply }));
    let failing = false;
    const replacement = fileUrl.replace("a".repeat(64), "b".repeat(64));
    let activeFile = fileUrl;
    await p.route(webUrl, (r) =>
      r.fulfill({
        contentType: "text/html; charset=utf-8",
        body: "<!doctype html><meta charset=utf-8><article>数据目录按观测时间组织，样例有独立的版本标识。</article>",
      }),
    );
    await p.route("**/api/source-preview", (r) =>
      r.fulfill(
        r.request().postDataJSON().url === webUrl
          ? {
              json: {
                kind: "html",
                title: webTitle,
                label: "网页正文",
                paragraphs: ["数据目录按观测时间组织，样例有独立的版本标识。"],
                links: [],
                pdfLinks: [],
                url: webUrl,
                originalUrl: webUrl,
                canEmbed: true,
                fetchedAt: new Date().toISOString(),
                truncated: false,
              },
            }
          : failing
            ? { status: 502, json: { error: "来源站点返回 HTTP 403。" } }
            : {
                json: {
                  kind: "pdf",
                  range: true,
                  fileUrl: activeFile,
                  originalUrl: publicUrl,
                  url: publicUrl,
                  title: "Fixture PDF",
                  fetchedAt: new Date().toISOString(),
                  bytes: pdf.length,
                },
              },
      ),
    );
    for (const file of [fileUrl, replacement])
      await p.route("**" + file, async (r) => {
        const m = r
          .request()
          .headers()
          .range?.match(/bytes=(\d+)-(\d+)/);
        assert.ok(m);
        const start = Number(m[1]),
          end = Number(m[2]);
        ranges.push([start, end]);
        await r.fulfill({
          status: 206,
          headers: {
            "Content-Type": "application/pdf",
            "Content-Range": `bytes ${start}-${end}/${pdf.length}`,
            "Accept-Ranges": "bytes",
          },
          body: pdf.subarray(start, end + 1),
        });
      });
    await p.goto(base);
    await p.locator("#ask textarea").fill("先画折线图，再给出表格");
    await p.locator("#ask textarea").press("Enter");
    await p.locator(".oe-answer-footer").waitFor();
    const root = p.locator(".message.assistant").last(),
      draft = p.locator("#chat-question-input");
    await draft.fill("比较这几项的时间范围");
    const btn = (el, name) => el.getByRole("button", { name, exact: true });
    const card = (k) => root.locator('[data-object="' + k + '"]').first();
    const capture = async (k, form) => {
      await p.waitForTimeout(140);
      const target =
        form === "inline"
          ? p.locator(".oe-inline-preview")
          : form === "canvas"
            ? p.locator('#oe-stage [data-object="' + k + '"]')
            : card(k);
      await target.waitFor();
      if (form !== "inline") {
        assert.equal(await target.getAttribute("data-form"), form);
        if (form !== "canvas")
          await target.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
        const stats = await target.evaluate((el) =>
          [...el.querySelectorAll(":scope > header,:scope > footer")].map((e) => [
            e.tagName,
            Math.round(e.getBoundingClientRect().height),
            e.scrollWidth - e.clientWidth,
          ]),
        );
        assert.deepEqual(
          stats.map((r) => r[1]),
          form === "expanded" ? [48, 40] : [48],
          k + " " + form,
        );
        assert.ok(
          stats.every(([, h, d]) => d <= 1),
          k + " " + form + " horizontal overflow",
        );
      }
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(await draft.inputValue(), "比较这几项的时间范围");
      await p.screenshot({ path: output + "/" + k + "-" + form + "-" + width + ".png" });
    };
    async function check(k) {
      const el = card(k);
      await el.waitFor();
      const id = await el.getAttribute("data-object-id");
      const link = root.locator('[data-inline="' + k + '"]').first();
      await link.evaluate((e) => e.scrollIntoView({ block: "center", behavior: "instant" }));
      await p.waitForTimeout(240);
      await link.click();
      await capture(k, "inline");
      await p.keyboard.press("Escape");
      if ((await el.getAttribute("data-form")) === "expanded") await btn(el, "收起").click();
      await capture(k, "compact");
      await btn(el, "展开").click();
      if (k === "DocumentView") await el.locator("canvas[data-page]").first().waitFor();
      await capture(k, "expanded");
      await btn(el, "在画布中打开").click();
      const stage = p.locator('#oe-stage [data-object="' + k + '"]');
      if (k === "DocumentView") await stage.locator("canvas[data-page]").first().waitFor();
      await capture(k, "canvas");
      if (k === "DocumentView") {
        await stage.locator(".pdf-text summary").click();
        await stage.getByLabel("查找本页摘录").fill("height");
        assert.equal(await stage.locator(".pdf-text mark").count(), 1);
        await stage.getByLabel("定位页码").fill("2");
        await stage.getByLabel("定位页码").press("Enter");
        await stage.locator('canvas[data-page="2"]').waitFor();
        await stage.getByLabel("查找本页摘录").fill("uncertainty");
        await stage.locator(".pdf-text mark").waitFor();
        await stage.locator(".pdf-text p").evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el.querySelector("mark"));
          window.getSelection().removeAllRanges();
          window.getSelection().addRange(range);
          el.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
        });
        await btn(stage, "使用选中文字").click();
        await btn(stage, "引用所选文字").waitFor();
        assert.equal(await draft.inputValue(), "比较这几项的时间范围");
        await btn(stage, "使用本页摘录").click();
      }
      if (k === "DataTable" && width === 1440) {
        await btn(stage, "筛选与列").click();
        await stage.getByLabel("数值下限").fill("5");
        assert.equal(await stage.locator("tbody tr").count(), 2);
        const pending = p.waitForEvent("download");
        await btn(stage, "下载数据表 CSV").click();
        const download = await pending;
        const csv = await (await import("node:fs/promises")).readFile(await download.path(), "utf8");
        assert.match(csv, /5.8/);
        assert.doesNotMatch(csv, /4.8/);
        await btn(stage, "清除筛选").click();
      }
      if (k === "ResourceList" && width === 1440) {
        await stage.getByLabel("筛选关联资料").fill("OISST");
        assert.equal(await stage.locator(".oe-item").count(), 1);
        await stage.locator(".oe-item").first().click();
        await p.locator("#oe-stage [data-object=DatasetView] [aria-label=返回]").click();
        assert.equal(await stage.getByLabel("筛选关联资料").inputValue(), "OISST");
        await draft.fill("查看第一份数据集");
        await draft.press("Enter");
        await p.locator("#oe-stage [data-object=DatasetView]").waitFor();
        await draft.fill("返回列表");
        await draft.press("Enter");
        assert.equal(await stage.getByLabel("筛选关联资料").inputValue(), "OISST");
        await draft.fill("比较这几项的时间范围");
        await btn(stage, "清空筛选").click();
      }
      assert.equal(await stage.getAttribute("data-object-id"), id);
      await btn(stage, "返回对话").click();
      await el.locator("footer").first().waitFor();
      console.log(width, k, "PASS");
    }
    await check("Chart");
    await check("DataTable");
    await check("ResourceList");
    const choose = async (label) =>
      card("ResourceList").locator(".oe-item").filter({ hasText: label }).first().click();
    await choose("OISST");
    await check("DatasetView");
    await btn(card("DatasetView"), "返回").click();
    await choose(title);
    await check("EvidenceView");
    await btn(card("EvidenceView"), "预览网页").click();
    await check("DocumentView");
    await btn(card("DocumentView"), "返回").click();
    await btn(card("EvidenceView"), "返回").click();
    await choose(webTitle);
    await btn(card("EvidenceView"), "预览网页").click();
    await card("WebView")
      .getByText(/数据目录按观测时间/)
      .first()
      .waitFor();
    await check("WebView");
    assert.deepEqual(errors, []);
    await p.close();
  }
} finally {
  await b.close();
}
