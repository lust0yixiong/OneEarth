import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
const url = new URL(process.env.ONEEARTH_URL || "http://127.0.0.1:5894/");
assert.equal(url.hostname, "127.0.0.1");
assert.ok(url.port && url.port !== "5174", "Use a separate development instance");
const output = ".local/shell-check";
await mkdir(output, { recursive: true });
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" },
);
const widths = [1440, 390, 320, 768, 1024];
const withModel = process.argv.includes("--with-model");
try {
  for (const width of widths) {
    const height = width === 320 ? 690 : width === 390 ? 844 : width === 768 ? 1024 : 900;
    const p = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    const shot = async (file) => {
      await p.evaluate(() => document.fonts.ready);
      await p.screenshot({ path: output + "/" + file + "-" + width + ".png" });
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    };
    const click = async (selector) => p.locator(selector).first().click();
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(16000);
    try {
      await p.goto(url.href, { waitUntil: "domcontentloaded" });
      await p.waitForFunction(
        () =>
          document.querySelector("#atlas")?.width > 300 &&
          document.querySelector(".globe-stage canvas+canvas"),
      );
      if (width === 1440 || width === 390) {
        await p.waitForSelector("#grid-card.auto", { timeout: 26000 });
        await shot("home");
        const more=p.locator('[aria-controls="oe-home-questions"]');
        const original=await (await p.request.get(new URL("/api/settings/chat-home",url).href)).json();
        await more.click();
        const options=p.locator("#oe-home-questions button");
        if(original.questions.length){
          await options.first().waitFor();
          assert.deepEqual(await options.allTextContents(),original.questions);
          await shot("recommended");
          await options.first().click();
          assert.equal(await p.locator("#ask textarea").inputValue(),original.questions[0]);
          await p.locator("#ask textarea").fill("");
        }else await more.click();
      }
      await click(".oe-examples button");
      const total = p.locator(".oe-hour-chart .rain-label b").last();
      await total.waitFor();
      await p.waitForTimeout(500);
      assert.equal(await total.innerText(), "17.10 mm");
      await shot("region");
      await click('.oe-hour-chart [aria-label^="16:00"]');
      assert.equal(await p.locator("input[aria-label=显示时段]").inputValue(), "16");
      await click(".rain-presets button:last-child");
      assert.equal(await total.innerText(), "14.47 mm");
      await shot("point");
      await p.selectOption("[aria-label=计算方法]", "threshold");
      assert.equal(await total.innerText(), "5.60 mm");
      await p.selectOption("[aria-label=计算方法]", "manual");
      for (const h of [14, 15, 16]) await p.locator('[aria-label="手选 ' + h + ':00"]').check();
      assert.equal(await total.innerText(), "11.81 mm");
      await click(".rain-presets button:first-child");
      assert.equal(await total.innerText(), "11.81 mm");
      if (width === 1440 || width === 320) await shot("decision");
      await click(".rain-decision button:last-of-type");
      assert.equal(await total.innerText(), "11.81 mm");
      await click(".rain-presets button:first-child");
      await click(".rain-decision button:first-of-type");
      assert.equal(await total.innerText(), "17.10 mm");
      await click(".rain-presets button:last-child");
      await click(".rain-decision button:first-of-type");
      assert.equal(await total.innerText(), "11.81 mm");
      await click('[aria-label="在画布中打开"]');
      assert.equal(await p.locator("#oe-stage .oe-hour-chart input:checked").count(), 3);
      await click('#oe-stage [aria-label="返回对话"]');
      assert.equal(await total.innerText(), "11.81 mm");
      await p.fill("#chat-question-input", "保留此草稿");
      assert.equal(await p.locator('[aria-label="研究视图"]').count(),0);
      for(const action of ["放大地图视图","显示对话","放大对话视图","恢复研究视图"])
        await click('[aria-label="'+action+'"]');
      const dock=await p.locator("#oe-composer").boundingBox();
      assert.ok(dock && Math.abs(dock.x+dock.width/2-width/2)<2);
      assert.ok((await p.locator(".hourly-map").boundingBox()).y<dock.y);
      await click('[aria-label="OneEarth 首页"]');
      await click('.oe-start nav button:has-text("继续研究")');
      assert.equal(await p.inputValue("#chat-question-input"), "保留此草稿");
      await click(".rain-presets button:first-child");
      await click(".rain-decision button:nth-of-type(2)");
      assert.equal(await total.innerText(), "17.10 mm");
      await click(".rain-presets button:last-child");
      assert.equal(await total.innerText(), "14.47 mm");
      assert.deepEqual(errors, []);
      if (width === 1440 && withModel) {
        await click(".rain-presets button:first-child");
        await click('[aria-label="查看图表"]');
        for (const [i, q] of [
          "取降水量最大的三个小时，算累计值。简短说明时段、范围和来源。",
          "换成这个格点，按刚才的方法再算一次。",
        ].entries()) {
          if (i) await click(".rain-presets button:last-child");
          await p.fill("#chat-question-input", q);
          await p.keyboard.press("Enter");
          const reply = p.locator(".message.assistant").nth(i);
          await reply.waitFor({ timeout: 180000 });
          await p.waitForTimeout(1200);
          await shot("answer" + i);
          assert.match(await reply.locator(".oe-turn-actions").count() ? await reply.evaluate(el=>{const copy=el.cloneNode(true);copy.querySelectorAll(".result-frame").forEach(r=>r.remove());return copy.textContent}) : await reply.innerText(), i ? /14\.47/ : /17\.1/);
        }
        const evidence=p.locator('.result-frame[aria-label="计算依据 · 逐时降水"]:not(.in-stage)');
        await evidence.nth(1).waitFor();
        await evidence.nth(1).locator('[aria-label="展开"]').click();
        assert.match(await evidence.nth(1).innerText(),/14\.47/);
        await evidence.first().locator('[aria-label="在画布中打开"]').click();
        const proof=p.locator("#oe-stage .oe-calculation");
        await proof.getByText("重新计算",{exact:true}).click();
        await proof.getByText(/已按本轮选区复算 1 次/).waitFor();
        assert.match(await proof.innerText(),/17\.10/);
        await proof.getByText("查看全部 24 小时").click();
        assert.equal(await proof.locator("tbody tr").count(),24);
        assert.equal(await proof.locator("tbody tr[data-counted=true]").count(),3);
        await proof.getByText("回看选区").click();
        await click(".hourly-restore");
        assert.equal(await total.innerText(), "17.10 mm");
        await p.locator(".hourly-restore").last().click();
        assert.equal(await total.innerText(), "14.47 mm");
      }
      console.log(width, "pass");
    } finally {
      await p.close();
    }
  }
} finally {
  await browser.close();
}
