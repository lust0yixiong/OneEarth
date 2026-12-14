// Offline component check for MapViewport / MapTools:
// covers 1440 split, 800 compact split, 390/320 narrow touch & non-touch, ultra-short row mode,
// keyboard focus retention & Escape handling, resize reset, legend bounds, and pointercancel safety.
// No server, API, network, or product storage is used.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium, webkit } from "playwright-core";

const fixture = String.raw`
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Globe2, Maximize2 } from "lucide-react";
import { MapTools, useMapViewport } from "./src/shell/MapViewport";
import "./src/shell/tokens.css";
import "./src/shell/workspace.css";

const bands = [0.1, 0.5, 1, 2, 4, 8, 12, 20];
const colors = ["#9cdecf", "#63c9b9", "#25ad9b", "#0e8790", "#21669b", "#544995", "#923e88", "#b63464"];

function MapHarness() {
  const [box, setBox] = useState({ width: 720, height: 520 });
  const [preset, setPreset] = useState("box");
  const [clicks, setClicks] = useState(0);
  const [exits, setExits] = useState(0);
  const [focused, setFocused] = useState(false);
  const [outerEscapes, setOuterEscapes] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);

  window.__setBox = setBox;
  window.__setModalOpen = setModalOpen;
  window.__state = () => ({ preset, clicks, exits, focused, outerEscapes });

  useEffect(() => {
    const onEsc = (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) setOuterEscapes((n) => n + 1);
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, []);

  const target = preset === "box" ? { x: 306, y: 259 } : { x: 360, y: 280 };
  const viewport = useMapViewport(588, 630, target);

  return (
    <div className="app oe-shell" data-layout="both" style={{ padding: 0 }}>
      <section
        className="hourly-map"
        aria-label="测试地图视图"
        style={{ width: box.width + "px", height: box.height + "px", margin: 0 }}
      >
        <div className="rain-field map-viewport" style={{ width: "100%", height: "100%" }}>
          <svg
            {...viewport.image}
            preserveAspectRatio="xMidYMid slice"
            role="application"
            aria-label="地图画布"
            tabIndex={0}
            onClick={() => setClicks((n) => n + 1)}
          >
            <rect x="0" y="0" width="588" height="630" fill="#eef5f9" />
            <rect x="240" y="196" width="132" height="126" fill="none" stroke="#133354" strokeWidth="1.5" />
          </svg>
          <div className="rain-presets">
            <button type="button" aria-pressed={preset === "box"} onClick={() => setPreset("box")}>
              框选区
            </button>
            <button type="button" aria-pressed={preset === "shanghai"} onClick={() => setPreset("shanghai")}>
              上海附近
            </button>
          </div>
          <MapTools
            controls={viewport.controls}
            title="图例"
            legend={
              <div className="rain-key">
                <span>小时降水量 · mm</span>
                {bands.map((b, i) => (
                  <span key={b} style={{ borderTopColor: colors[i] }}>
                    {i === bands.length - 1 ? b + "+" : b}
                  </span>
                ))}
              </div>
            }
          >
            <button
              type="button"
              aria-label="放大地图视图"
              title="放大地图视图"
              aria-pressed={focused}
              onClick={() => setFocused((v) => !v)}
            >
              <Maximize2 />
            </button>
            <button
              type="button"
              aria-label="返回数据地球"
              title="返回数据地球"
              onClick={() => setExits((n) => n + 1)}
            >
              <Globe2 />
            </button>
          </MapTools>
        </div>
      </section>
      {modalOpen && (
        <dialog open aria-label="外部浮层">
          <p>外部对话</p>
        </dialog>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<MapHarness />);
`;

const { outputFiles } = await build({
  stdin: { contents: fixture, resolveDir: process.cwd(), loader: "tsx" },
  write: false,
  outdir: "out",
  bundle: true,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
});

const useWebkit = process.env.ONEEARTH_BROWSER === "webkit";
const browser = useWebkit ? await webkit.launch() : await chromium.launch(
  process.env.CHROME_PATH
    ? { executablePath: process.env.CHROME_PATH, headless: true }
    : { executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true },
);

const asset = (ext) => outputFiles.find((f) => f.path.endsWith(ext)).text;

async function openHarness(viewport, hasTouch = false) {
  const page = await browser.newPage({ viewport, hasTouch, offline: !useWebkit, serviceWorkers:"block" });
  await page.route("**/*", route=>route.abort());
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error(error.message);
  });
  await page.setContent(
    '<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font-family:sans-serif}</style><div id="root"></div>',
  );
  await page.addStyleTag({ content: asset(".css") });
  await page.addScriptTag({ content: asset(".js") });
  await page.locator(".map-viewport").waitFor();
  return { page, errors };
}

function inside(a, b, tol = 1) {
  return a.x >= b.x - tol && a.y >= b.y - tol && a.x + a.width <= b.x + b.width + tol && a.y + a.height <= b.y + b.height + tol;
}

function disjoint(a, b, gap = 0) {
  return (
    a.x + a.width <= b.x - gap ||
    b.x + b.width <= a.x - gap ||
    a.y + a.height <= b.y - gap ||
    b.y + b.height <= a.y - gap
  );
}

try {
  // 1. Wide split-screen (1440x900, map pane 720x520): inline tools, zoom keyboard focus retention, drag & pointercancel
  {
    const { page, errors } = await openHarness({ width: 1440, height: 900 }, false);
    const vp = await page.locator(".map-viewport").boundingBox();
    const cam = await page.locator(".map-camera").boundingBox();
    const scale = await page.locator(".map-scale").boundingBox();
    const presets = await page.locator(".rain-presets").boundingBox();
    assert.equal(await page.locator(".map-more").isVisible(), false);
    assert.equal(await page.locator(".map-scale > button").isVisible(), false);
    assert.ok(inside(cam, vp) && inside(scale, vp) && inside(presets, vp));
    assert.ok(disjoint(cam, scale, 4), "wide split camera and legend must not overlap");
    assert.ok(disjoint(cam, presets, 4), "wide split camera and presets must not overlap");

    const svg = page.locator(".map-viewport > svg");
    const homeVb = await svg.getAttribute("viewBox");

    // Keyboard zoom to max (zoom=3) -> focus transfers from disabled + to - (never drops to body)
    const zoomIn = page.getByRole("button", { name: "放大地图", exact: true });
    const zoomOut = page.getByRole("button", { name: "缩小地图", exact: true });
    await zoomIn.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("Enter");
    assert.equal(await zoomIn.isDisabled(), true);
    assert.equal(await zoomOut.evaluate((el) => document.activeElement === el), true, "focus shifts to zoom-out at max zoom");

    // Keyboard zoom back to min (zoom=1) -> focus transfers from disabled - to +
    for (let i = 0; i < 4; i++) await page.keyboard.press("Enter");
    assert.equal(await zoomOut.isDisabled(), true);
    assert.equal(await zoomIn.evaluate((el) => document.activeElement === el), true, "focus shifts to zoom-in at min zoom");
    assert.equal(await svg.getAttribute("viewBox"), homeVb);

    // Drag pan changes viewBox and suppresses click; pointercancel does not swallow the next click
    await page.getByRole("button", { name: "回到研究范围", exact: true }).click();
    const locatedVb = await svg.getAttribute("viewBox");
    assert.notEqual(locatedVb, homeVb);
    const svgBox = await svg.boundingBox();
    const cx = svgBox.x + svgBox.width / 2,
      cy = svgBox.y + svgBox.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 36, cy + 18, { steps: 5 });
    await page.mouse.up();
    assert.notEqual(await svg.getAttribute("viewBox"), locatedVb);
    assert.equal((await page.evaluate(() => window.__state())).clicks, 0, "drag pan must not fire map click");

    // Simulate pointercancel mid-drag and verify subsequent click still registers
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 28, cy + 14, { steps: 3 });
    await svg.evaluate((el) => {
      el.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1, isPrimary: true, bubbles: true }));
    });
    await page.mouse.up();
    assert.equal((await page.evaluate(() => window.__state())).clicks, 0, "cancelled pan cannot select");
    await page.mouse.click(cx, cy);
    assert.equal((await page.evaluate(() => window.__state())).clicks, 1, "tap after pointercancel must still click");

    assert.deepEqual(errors, []);
    await page.close();
  }

  // 2. Compact split-screen (800x700 non-touch): 44px targets at <=900px, zero collision at 440x360 and ultra-short 440x195, modal Escape respect
  {
    const { page, errors } = await openHarness({ width: 800, height: 700 }, false);
    await page.evaluate(() => window.__setBox({ width: 440, height: 360 }));
    await page.waitForTimeout(40);
    const vp = await page.locator(".map-viewport").boundingBox();
    const cam = await page.locator(".map-camera").boundingBox();
    const scale = await page.locator(".map-scale").boundingBox();
    assert.equal(await page.locator(".map-more").isVisible(), true, "440x360 folds extras to avoid legend collision");
    assert.ok(inside(cam, vp) && inside(scale, vp));
    assert.ok(disjoint(cam, scale, 4), "440x360 camera and expanded legend do not overlap");
    for (const sel of [".map-more", '[aria-label="放大地图"]', '[aria-label="缩小地图"]', ".rain-presets button"]) {
      const b = await page.locator(sel).first().boundingBox();
      assert.ok(b.height >= 44, `<=900px non-touch ${sel} height=${b.height} >= 44`);
    }

    // Open extras, open external modal -> Escape must NOT close map extras while external dialog is open
    const more = page.getByRole("button", { name: "更多地图工具", exact: true });
    await more.click();
    assert.equal(await more.getAttribute("aria-expanded"), "true");
    await page.evaluate(() => window.__setModalOpen(true));
    await page.locator("dialog[open]").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await more.getAttribute("aria-expanded"), "true", "modal dialog blocks MapTools Escape hijack");
    await page.evaluate(() => window.__setModalOpen(false));
    await page.locator("dialog").waitFor({state:"detached"});
    await page.keyboard.press("Escape");
    assert.equal(await more.getAttribute("aria-expanded"), "false");
    assert.equal(await more.evaluate((el) => document.activeElement === el), true, "Escape returns focus to map-more");

    // Ultra-short split-screen (440x195): row mode, extras stay inside viewport, Escape dismisses
    await page.evaluate(() => window.__setBox({ width: 440, height: 195 }));
    await page.waitForTimeout(40);
    const shortVp = await page.locator(".map-viewport").boundingBox();
    const shortCam = await page.locator(".map-camera").boundingBox();
    assert.ok(shortCam.width > shortCam.height, "ultra-short camera switches to horizontal row");
    await more.click();
    const extrasBox = await page.locator(".map-extras").boundingBox();
    assert.ok(inside(extrasBox, shortVp), "ultra-short extras stay inside viewport");
    for (const [width,height] of [[320,113],[320,96],[234,120]]) {
      await page.evaluate(([width,height])=>window.__setBox({width,height}),[width,height]);
      await page.waitForFunction(([w,h])=>{const el=document.querySelector(".map-viewport");return el.clientWidth===w && el.clientHeight===h},[width,height]);
      const viewport=await page.locator(".map-viewport").boundingBox();
      const buttons=page.locator(".map-extras button");
      assert.equal(await buttons.count(),4);
      for(const b of await buttons.all()){
        assert.ok(inside(await b.boundingBox(),viewport), "map tool fits "+width+"×"+height);
        await b.click({trial:true});
      }
    }
    await page.keyboard.press("Escape");
    assert.equal(await more.getAttribute("aria-expanded"), "false");

    assert.deepEqual(errors, []);
    await page.close();
  }

  // 3. Narrow 390x844 (non-touch + resize-to-wide reset regression) and 320x568 (touch)
  for (const [label, width, height, hasTouch] of [
    ["narrow-390-mouse", 390, 844, false],
    ["narrow-320-touch", 320, 568, true],
  ]) {
    const { page, errors } = await openHarness({ width, height }, hasTouch);
    await page.evaluate(([w, h]) => window.__setBox({ width: w, height: Math.min(360, Math.round(h * 0.55)) }), [width, height]);
    await page.waitForTimeout(40);

    const vp = await page.locator(".map-viewport").boundingBox();
    const more = page.getByRole("button", { name: "更多地图工具", exact: true });
    const legendBtn = page.getByRole("button", { name: "图例", exact: true });
    assert.equal(await more.isVisible(), true, `${label} shows map-more`);
    assert.equal(await legendBtn.isVisible(), true, `${label} shows collapsed legend trigger`);

    for (const sel of [".map-more", '[aria-label="放大地图"]', '[aria-label="缩小地图"]', ".map-scale > button", ".rain-presets button"]) {
      const b = await page.locator(sel).first().boundingBox();
      assert.ok(b.height >= 44 && b.width >= 44, `${label} ${sel} touch target ${b.width}x${b.height} >= 44`);
    }

    // Open extras -> inside viewport, unobstructed, activating button closes and returns focus to map-more
    await more.click();
    const extrasBox = await page.locator(".map-extras").boundingBox();
    assert.ok(inside(extrasBox, vp), `${label} extras stay inside viewport`);
    const locateBtn = page.getByRole("button", { name: "回到研究范围", exact: true });
    const locateBox = await locateBtn.boundingBox();
    assert.ok(locateBox.height >= 44 && locateBox.width >= 44, `${label} extras button >= 44`);
    assert.equal(
      await locateBtn.evaluate((el) => {
        const b = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
      }),
      true,
      `${label} locate button unobstructed`,
    );
    await locateBtn.click();
    assert.equal(await more.getAttribute("aria-expanded"), "false");
    assert.equal(await more.evaluate((el) => document.activeElement === el), true, `${label} focus returns to map-more after action`);

    // Open legend -> inside viewport, all 9 spans visible, Escape closes and returns focus to legend trigger
    await legendBtn.click();
    assert.equal(await legendBtn.getAttribute("aria-expanded"), "true");
    const scaleBox = await page.locator(".map-scale").boundingBox();
    assert.ok(inside(scaleBox, vp), `${label} expanded legend stays inside viewport`);
    assert.equal(await page.locator(".rain-key span").count(), 9);
    assert.equal(await page.locator(".rain-key").isVisible(), true);
    await page.keyboard.press("Escape");
    assert.equal(await legendBtn.getAttribute("aria-expanded"), "false");
    assert.equal(await legendBtn.evaluate((el) => document.activeElement === el), true, `${label} Escape returns focus to legend trigger`);

    // Resize-to-wide regression (390 -> 1440): open state resets, no double border, Escape NOT swallowed
    if (width === 390) {
      await more.click();
      assert.equal(await more.getAttribute("aria-expanded"), "true");
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.evaluate(() => window.__setBox({ width: 720, height: 520 }));
      await page.waitForFunction(() => document.querySelector(".map-extras")?.getAttribute("data-open") === "false");
      const extrasBorder = await page.locator(".map-extras").evaluate((el) => getComputedStyle(el).boxShadow);
      assert.equal(extrasBorder, "none", "wide view extras must not retain floating box-shadow");
      const escBefore = (await page.evaluate(() => window.__state())).outerEscapes;
      await page.keyboard.press("Escape");
      const escAfter = (await page.evaluate(() => window.__state())).outerEscapes;
      assert.equal(escAfter, escBefore + 1, "Escape must propagate after resizing from compact to wide");
    }

    assert.deepEqual(errors, []);
    await page.close();
  }

  console.log(
    JSON.stringify({
      ok: true,
      checked: ["split-1440", "split-compact-440x360", "split-short-440x195", "narrow-390-mouse", "narrow-320-touch", "short-menu-bounds", "resize-reset", "zoom-focus-handoff", "modal-escape", "pointercancel"],
    }),
  );
} finally {
  await browser.close();
}
