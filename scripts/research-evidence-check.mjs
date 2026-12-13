import assert from "node:assert/strict";
import { chromium } from "playwright-core";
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
const records = [
  {
    caseObservation: {
      kind: "awc-metar",
      id: "ZSPD",
      snapshotId: "01a1db03-1200-4010-8001-12efa0e431fe",
      observedAt: Date.UTC(2020, 1, 12, 14),
      point: [121.8, 31.1],
      stationName: "浦东",
      weather: "",
      temperatureC: null,
      windKnots: 0,
      storm: false,
      sourceUrl: "https://aviationweather.gov/api/data/metar?ids=ZSPD&format=json",
    },
  },
  {
    layerObservation: {
      kind: "imerg-cell",
      datasetId: "nasa:imerg-monthly",
      revision: "a".repeat(64),
      month: "2024-07",
      row: 650,
      column: 2850,
      tileRevision: "b".repeat(64),
      point: [105.05, 24.95],
      sourceUrl:
        "https://osdf-director.osg-htc.org/ncar/gdex/d736000/gpm_3imergm_v07/2024/3B-MO.MS.MRG.3IMERG.20240701-S000000-E235959.07.V07B.HDF5",
      value: 0,
      unit: "mm/day",
      run: "Final",
      productVersion: "V07B",
      complete: true,
      through: "2024-07-31",
    },
  },
];
try {
  for (const [i, record] of records.entries()) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(9000);
    let requests = 0;
    await p.route("**/api/ag-ui", (r) => {
      requests++;
      return nativeChatFixture(r, {
        response: {
          ...record,
          message: "核对该记录中的零值和缺测字段。",
          answerNotes: { references: [], sources: [], reviewed: 0, elapsedMs: 1, executor: "UI fixture" },
        },
      });
    });
    await p.goto(url.href);
    await p.fill("#ask textarea", i ? "回看原图层的月降水值" : "查看这条站点记录");
    await p.press("#ask textarea", "Enter");
    const el = p.locator('[data-object="EvidenceView"]').first();
    await el.waitFor();
    await p.locator('[data-inline="EvidenceView"]').click();
    await p.locator(".oe-inline-preview button").last().click();
    const visible = p.locator('#oe-stage [data-object="EvidenceView"]');
    await visible.waitFor();
    assert.match(await visible.innerText(), i ? /0 mm\/day/ : /气温 原记录未提供 · 风速 0 kt/);
    await p.screenshot({ path: folder + "/observation-" + i + ".png" });
    await visible.locator('[aria-label="返回对话"]').click();
    assert.equal(await el.getAttribute("data-form"), "compact");
    assert.deepEqual(errors, []);
    assert.equal(requests, 1);
    console.log("PASS", Object.keys(record)[0], "Inline → Canvas → Compact");
    await p.close();
  }
} finally {
  await b.close();
}
