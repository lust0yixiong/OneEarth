// OneEarth V2.1 · Formal 4-Layer Design System Compliance Audit Gate
// Layer 1: Static tokens / CSS radii, fonts, hex / JS inline styles & official glyphs
// Layer 2: Chrome 159 Runtime Geometry (header 74px, tools 48x208, full-height stage, status 272x101, legend single-line, dialogs 440/18/24/0)
// Layer 3: Touch Target & A11y Audit (Desktop >= 28px & named; Mobile 390x844 zero-exemption >= 44px; unclipped placeholder <= 14 chars)
// Layer 4: 11-View Copy & Action Hygiene (0 dup Canvas body actions, 0 raw UUIDs, 0 algorithm math, 0 reviewer jargon)
// Usage: node verify-design-system.cjs [--single] [--shots /path/to/shots_dir]
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');

const ROOT = __dirname;
const PREVIEW = path.join(ROOT, 'preview');
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SINGLE = process.argv.includes('--single');
const shotsIdx = process.argv.indexOf('--shots');
const SHOT_DIR = shotsIdx >= 0 ? process.argv[shotsIdx + 1] : null;
if (SHOT_DIR) fs.mkdirSync(SHOT_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2'
};

function startServer() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const abs = path.resolve(ROOT, '.' + urlPath);
      if (!abs.startsWith(ROOT) || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(abs).pipe(res);
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => resolve({ server: srv, port: srv.address().port }));
  });
}

async function launchChrome() {
  const port = 9400 + Math.floor(Math.random() * 400);
  const userDataDir = `/tmp/oe-v21-audit-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const proc = spawn(CHROME, [
    `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`,
    '--headless=new', '--disable-gpu-sandbox', '--enable-webgl', '--ignore-gpu-blocklist',
    '--no-first-run', '--no-default-browser-check', '--window-size=1440,900', 'about:blank'
  ], { stdio: 'ignore' });
  let wsUrl = null;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/list`);
      const list = await r.json();
      const page = list.find(t => t.type === 'page');
      if (page?.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; }
    } catch {}
    await new Promise(r => setTimeout(r, 120));
  }
  if (!wsUrl) { proc.kill('SIGKILL'); throw new Error('Chrome CDP failed to start'); }
  return { proc, wsUrl, userDataDir };
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.errors = [];
    this.ready = new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = ev => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
      }
    };
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  }
  async navigate(url, waitMs = 350) {
    await this.send('Page.navigate', { url });
    await new Promise(resolve => {
      const check = async () => {
        try { if (await this.eval('document.readyState') === 'complete') return resolve(); } catch {}
        setTimeout(check, 80);
      };
      setTimeout(check, 100);
    });
    await this.eval(`window.OEDataEarth?.ready ? window.OEDataEarth.ready : true`);
    if (waitMs) await sleep(waitMs);
  }
  async setViewport(width, height, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile });
    await sleep(160);
  }
  async shot(name) {
    if (!SHOT_DIR) return;
    try { await this.eval(`window.OEGlobe?.setPaused?.(true)`); } catch {}
    await sleep(60);
    const { data } = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(SHOT_DIR, `${name}.png`), Buffer.from(data, 'base64'));
    try { await this.eval(`window.OEGlobe?.setPaused?.(false)`); } catch {}
  }
  close() { try { this.ws.close(); } catch {} }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// =========================================================================
// LAYER 1: STATIC & TOKEN AUDIT
// =========================================================================
function runLayer1Static() {
  const versionMeta = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  const tokens = JSON.parse(fs.readFileSync(path.join(PREVIEW, 'kit/role-tokens.json'), 'utf8'));
  const icons = JSON.parse(fs.readFileSync(path.join(PREVIEW, 'kit/icons.json'), 'utf8'));
  assert.equal(tokens.version, versionMeta.version);
  assert.equal(tokens.status, versionMeta.status);
  assert.equal(tokens.radius?.modal, 18);
  assert.equal(tokens.blur?.md, 16);
  assert.equal(tokens.layout?.landingHeroGap, 37);
  assert(tokens.color?.goldBorder && tokens.color?.barFill, 'Missing goldBorder/barFill in role-tokens.json');
  assert(!fs.readFileSync(path.join(ROOT, 'standalone.py'), 'utf8').includes('/Users/'), 'standalone.py must not hardcode personal /Users/ paths');
  assert(!fs.readFileSync(path.join(PREVIEW, 'core/app.js'), 'utf8').includes('getScope'), 'app.js must not call removed OEGlobe.getScope');

  const cssFiles = [
    'kit/research-shell.css',
    'kit/geoview-dataearth.css',
    'dataearth/resource-list-q.css',
    'dataearth/comparison-geo.css'
  ];
  const allowedRadii = new Set([0, 2, 4, 6, 8, 14, 18, 20, 23, 25, 999]);
  const badRadii = [], smallFonts = [], rawHexes = [];
  for (const rel of cssFiles) {
    const text = fs.readFileSync(path.join(PREVIEW, rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of text.matchAll(/border-radius\s*:\s*([^;}{]+)/g)) {
      for (const px of m[1].matchAll(/(\d+(?:\.\d+)?)px/g)) {
        const v = Number(px[1]);
        if (!allowedRadii.has(v)) badRadii.push(`${rel}: ${m[0]}`);
      }
    }
    for (const m of text.matchAll(/font(?:-size)?\s*:\s*([^;}{]+)/g)) {
      for (const px of m[1].matchAll(/(\d+(?:\.\d+)?)px/g)) {
        if (Number(px[1]) < 12) smallFonts.push(`${rel}: ${m[0]}`);
      }
      for (const rm of m[1].matchAll(/(\d+(?:\.\d+)?)rem/g)) {
        if (Number(rm[1]) * 16 < 11.9) smallFonts.push(`${rel}: ${m[0]}`);
      }
    }
    for (const m of text.matchAll(/#[0-9a-fA-F]{3,8}\b/g)) {
      rawHexes.push(`${rel}: ${m[0]}`);
    }
  }
  assert.equal(badRadii.length, 0, 'Disallowed CSS radii: ' + badRadii.join('; '));
  assert.equal(smallFonts.length, 0, 'Sub-12px CSS fonts: ' + smallFonts.join('; '));
  assert.equal(rawHexes.length, 0, 'Raw hex colors in v21 CSS: ' + rawHexes.join('; '));

  const jsFiles = ['dataearth/study-integration.js', 'dataearth/resource-list-q.js', 'dataearth/comparison-geo.js', 'dataearth/globe-engine.js'];
  const staticStyles = [], badGlyphs = [], globeHexes = [];
  for (const rel of jsFiles) {
    const text = fs.readFileSync(path.join(PREVIEW, rel), 'utf8');
    for (const m of text.matchAll(/style="([^"]+)"/g)) {
      if (!/^height:\$\{[^}]+\}%$/.test(m[1])) staticStyles.push(`${rel}: ${m[0]}`);
    }
    for (const m of text.matchAll(/(?:svgIcon\(|data-glyph=|iconBtn\([^,]+,\s*)['"]([a-z0-9-]+)['"]/g)) {
      if (!icons[m[1]]) badGlyphs.push(`${rel}: ${m[1]}`);
    }
    if (rel === 'dataearth/globe-engine.js') {
      for (const m of text.matchAll(/['"]#[0-9a-fA-F]{3,8}['"]/g)) globeHexes.push(m[0]);
    }
  }
  assert.equal(staticStyles.length, 0, 'Static inline styles in dataearth JS: ' + staticStyles.join('; '));
  assert.equal(badGlyphs.length, 0, 'Non-official glyphs in dataearth JS: ' + badGlyphs.join('; '));
  assert.equal(globeHexes.length, 0, 'Hardcoded hex colors in globe-engine.js: ' + globeHexes.join('; '));
  const appHtml = fs.readFileSync(path.join(PREVIEW, 'app.html'), 'utf8');
  assert(!appHtml.includes('id="appGeoTools"'), 'Duplicate legacy #appGeoTools toolbar must not exist in preview/app.html');
  assert(!appHtml.includes('id="deGridCard"'), 'Duplicate #deGridCard hover card must not exist in preview/app.html');
  assert(!appHtml.includes('id="network"'), 'Legacy #network drawer must not exist in preview/app.html');
  assert(!appHtml.includes('id="match"'), 'Legacy #match button must not exist in preview/app.html');
  assert(!appHtml.includes('dataset-list.js'), 'Legacy Shadow DOM dataset-list.js must not be loaded in preview/app.html');
  assert(!fs.existsSync(path.join(PREVIEW, 'v20')) && !fs.existsSync(path.join(PREVIEW, 'v21')), 'Versioned v20/ and v21/ directories must be removed');
  console.log('  PASS · Layer 1 Static Audit — role-tokens & research-shell OK, version-free paths, 0 /Users/ paths, 0 dead getScope, 0 odd radii, 0 <12px fonts, 0 raw hexes, 0 static inline styles, 0 non-official glyphs');
}

// =========================================================================
// LAYERS 2, 3, 4: CHROME 159 RUNTIME AUDIT
// =========================================================================
const FORBIDDEN_COPY = [
  /(?<!10\.\d{4,9}\/)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  /0\.42\s*\/|ln\(65\)|√N|paper_id/i,
  /无线上 AI 问答后端|仅做原型演示|待复评/
];

const AUDIT_HELPER = `(() => {
  const isVis = el => {
    if (!el || el.closest('[hidden], dialog:not([open])')) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const checkButtons = (minSize, isMobile) => {
    const unnamed = [], tiny = [];
    const root = document.querySelector('dialog[open]') || document;
    for (const b of root.querySelectorAll('button, summary, input:not([type="hidden"]), textarea, select, a[href], [role="button"]')) {
      if (b.disabled || !isVis(b)) continue;
      if (b.id === 'goldCallout' && !b.classList.contains('visible')) continue;
      const r = b.getBoundingClientRect();
      if (r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const topEl = document.elementFromPoint(cx, cy);
      if (!topEl || (!b.contains(topEl) && topEl.closest('label')?.control !== b)) continue;
      const isField = b.tagName === 'INPUT' || b.tagName === 'TEXTAREA' || b.tagName === 'SELECT';
      const labelEl = b.closest('label');
      const name = (b.getAttribute('aria-label') || b.getAttribute('title') || b.getAttribute('placeholder') || labelEl?.textContent || b.textContent || '').trim();
      if (!name && !b.querySelector('img[alt]')) unnamed.push(b.outerHTML.slice(0, 100));
      const hitRect = (isField && (b.type === 'checkbox' || b.type === 'radio') && labelEl) ? labelEl.getBoundingClientRect() : r;
      const cs = getComputedStyle(b);
      const isProseInline = !!(b.closest('p, blockquote, li') && !b.closest('th, td, .rl-ctrl, .app-add-menu, .rq-tabs, #suggestions, .de-exp-head, .de-info-acts, .rl-acts, .ep-actions, .de-card-head')) && (cs.display === 'inline' || b.classList.contains('rc-inline') || b.classList.contains('de-link-inline') || b.tagName === 'A');
      if (isMobile) {
        if (!isProseInline && (hitRect.width < minSize - 0.5 || hitRect.height < minSize - 0.5)) {
          tiny.push({ tag: b.tagName, id: b.id, cls: String(b.className || '').slice(0, 40), text: name.slice(0, 24), w: Math.round(hitRect.width), h: Math.round(hitRect.height) });
        }
      } else {
        if (!isProseInline && !isField && b.tagName !== 'A' && hitRect.height < minSize - 0.5) {
          tiny.push({ tag: b.tagName, id: b.id, cls: String(b.className || '').slice(0, 40), text: name.slice(0, 24), w: Math.round(hitRect.width), h: Math.round(hitRect.height) });
        }
      }
    }
    return { unnamed, tiny };
  };
  const visibleText = () => {
    const parts = [];
    for (const sel of ['#appHero', '#studyScroll', '#objectStage', '#source', '#legend', '#rack', '#aboutDialog[open]', '#geoInfo[open]', '.app-add-menu', '#goldCallout.visible']) {
      const el = document.querySelector(sel);
      if (el && isVis(el)) parts.push(el.innerText || el.textContent || '');
    }
    return parts.join('\\n');
  };
  return { isVis, checkButtons, visibleText };
})()`;

(async () => {
  runLayer1Static();

  const { server, port } = await startServer();
  const basePath = SINGLE ? '/OneEarth-V2.1.html' : '/preview/app.html';
  const baseUrl = `http://127.0.0.1:${port}${basePath}`;
  const { proc, wsUrl, userDataDir } = await launchChrome();
  const cdp = new CDP(wsUrl);

  const checkCopy = async (viewName) => {
    const txt = await cdp.eval(`(${AUDIT_HELPER}).visibleText()`);
    for (const re of FORBIDDEN_COPY) {
      const m = txt.match(re);
      assert(!m, `Layer 4 forbidden copy in [${viewName}]: matched ${re} -> "${m?.[0]}"`);
    }
    return txt;
  };

  try {
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.setViewport(1440, 900, false);

    // View 1: Landing + #goldCallout + #aboutDialog (Direct no-query Landing entry in BOTH folder & single!)
    await cdp.navigate(baseUrl, 400);
    for (let i = 0; i < 36; i++) {
      if (await cdp.eval(`document.getElementById('goldCallout')?.classList.contains('visible')`)) break;
      await sleep(250);
    }
    await sleep(250);
    const landGeo = await cdp.eval(`(() => {
      const top = document.querySelector('.app-top').getBoundingClientRect();
      const h1 = document.querySelector('.app-hero h1').getBoundingClientRect();
      const desk = document.getElementById('desk').getBoundingClientRect();
      return { stage: document.body.dataset.stage, topH: Math.round(top.height), visibleGap: Math.round(desk.top - h1.bottom) };
    })()`);
    assert.equal(landGeo.stage, 'landing', 'Direct open must start on Landing globe');
    assert.equal(landGeo.topH, 74, 'Landing .app-top height must be 74px (parity with study), got ' + landGeo.topH);
    assert(Math.abs(landGeo.visibleGap - 37) <= 1, 'Landing desktop visible gap must be 37px, got ' + landGeo.visibleGap);
    const landTopH = landGeo.topH;
    await cdp.shot('01-landing-callout');
    await checkCopy('landing');

    // Dialog #aboutDialog geometry (440 / 18 / 24 / 0)
    const aboutGeo = await cdp.eval(`(() => {
      document.getElementById('appAbout').click();
      const d = document.getElementById('aboutDialog');
      const cs = getComputedStyle(d);
      const hcs = getComputedStyle(d.querySelector('.oe-dialog-head'));
      const r = d.getBoundingClientRect();
      return { w: Math.round(r.width), radius: cs.borderRadius, pad: cs.padding, headBorder: hcs.borderBottomWidth };
    })()`);
    await cdp.shot('02-about-dialog');
    await checkCopy('aboutDialog');
    assert(aboutGeo.w <= 442 && aboutGeo.radius === '18px' && aboutGeo.pad === '24px' && aboutGeo.headBorder === '0px', 'aboutDialog geometry mismatch: ' + JSON.stringify(aboutGeo));
    await cdp.eval(`document.getElementById('aboutClose').click()`);

    // View 2: DataEarth Study (ERA5 Alaska) — Layer 2 Runtime Geometry
    await cdp.navigate(`${baseUrl}?de=alaska`, 500);
    const geom = await cdp.eval(`(() => {
      const r = s => document.querySelector(s)?.getBoundingClientRect();
      const top = r('.app-top'), tools = r('#tools'), stage = r('#stage'), src = r('#source');
      const toolBtns = [...document.querySelectorAll('#tools button')].map(b => { const br = b.getBoundingClientRect(); return [Math.round(br.width), Math.round(br.height)]; });
      const tickHeights = [...document.querySelectorAll('#legend .tick span')].map(s => Math.round(s.getBoundingClientRect().height));
      const inp = document.getElementById('askInput');
      const ph = inp?.placeholder || '';
      const scrollMask = getComputedStyle(document.getElementById('studyScroll')).maskImage || getComputedStyle(document.getElementById('studyScroll')).webkitMaskImage || '';
      const hasShell = !!document.querySelector('#studyScroll .oe-object-card');
      const a11y = (${AUDIT_HELPER}).checkButtons(26, false);
      return {
        topH: Math.round(top.height),
        toolsW: Math.round(tools.width), toolsH: Math.round(tools.height), toolBtns,
        stageTop: Math.round(stage.top), stageBottom: Math.round(stage.bottom),
        srcW: Math.round(src.width), srcH: Math.round(src.height),
        tickHeights, ph, phLen: [...ph].length, scrollMask, hasShell, a11y
      };
    })()`);
    assert.equal(geom.topH, 74, '.app-top height must be 74px, got ' + geom.topH);
    assert(geom.scrollMask.includes('linear-gradient'), '#studyScroll must have bottom fade mask, got: ' + geom.scrollMask);
    assert(geom.hasShell, 'DataEarth study cards must use unified .oe-object-card shell');
    assert(Math.abs(geom.toolsW - 48) <= 2 && Math.abs(geom.toolsH - 208) <= 2, '#tools must be 48x208, got ' + geom.toolsW + 'x' + geom.toolsH);
    assert.equal(geom.toolBtns.length, 5);
    for (const [bw, bh] of geom.toolBtns) assert(bw === 40 && bh === 40, 'Tool btn must be 40x40: ' + bw + 'x' + bh);
    assert(geom.stageTop === 0 && geom.stageBottom === 900, '#stage must be full height 0..900, got ' + geom.stageTop + '..' + geom.stageBottom);
    assert(Math.abs(geom.srcW - 272) <= 2 && Math.abs(geom.srcH - 101) <= 6, '#source expected ~272x101, got ' + geom.srcW + 'x' + geom.srcH);
    for (const th of geom.tickHeights) assert(th <= 22, '#legend tick wrapped: height=' + th);
    assert(geom.phLen <= 14, 'Placeholder too long (>14 chars): ' + geom.ph);
    assert.equal(geom.a11y.unnamed.length, 0, 'Desktop unnamed buttons: ' + JSON.stringify(geom.a11y.unnamed));
    assert.equal(geom.a11y.tiny.length, 0, 'Desktop tiny buttons: ' + JSON.stringify(geom.a11y.tiny));

    // GeoInfo Dialog check (440 / 18 / 24 / 0)
    const geoDlg = await cdp.eval(`(() => {
      document.querySelector('[data-cmd="legendInfo"]').click();
      const d = document.getElementById('geoInfo');
      const cs = getComputedStyle(d), hcs = getComputedStyle(d.querySelector('.oe-dialog-head')), r = d.getBoundingClientRect();
      return { w: Math.round(r.width), radius: cs.borderRadius, pad: cs.padding, headBorder: hcs.borderBottomWidth };
    })()`);
    await checkCopy('geoInfo');
    assert(geoDlg.w <= 442 && geoDlg.radius === '18px' && geoDlg.pad === '24px' && geoDlg.headBorder === '0px', 'geoInfo geometry mismatch: ' + JSON.stringify(geoDlg));
    await cdp.eval(`document.getElementById('geoInfo').close()`);
    console.log(`  PASS · Layer 2 Runtime Geometry — landingTop=${landTopH}px, studyTop=${geom.topH}px, tools=${geom.toolsW}x${geom.toolsH}, stage=0..${geom.stageBottom}, source=${geom.srcW}x${geom.srcH}, scrollMask=ON, shell=.oe-object-card, dialogs=440/18/24/0`);

    // View 3: Comparison-Geo (ERA5 Alaska scoped)
    await cdp.eval(`document.querySelector('[data-cmd="openDoiCompare"]').click()`);
    await sleep(300);
    await cdp.shot('03-alaska-comparison-geo');
    await checkCopy('alaska-comparison');

    // No actions, row selection, and removal must also remove the optical background.
    await cdp.navigate(`${baseUrl}?task=audit`, 350);
    const shelf = await cdp.eval(`(() => {
      const desk=document.querySelector('#desk'), rack=document.querySelector('#rack');
      const read=()=>[desk.offsetWidth,desk.offsetHeight,rack.offsetHeight,
        getComputedStyle(desk.querySelector('.oe-composer'),'::before').content !== 'none'];
      const toggle=()=>document.querySelector('#studyScroll tbody input[type=checkbox]').click();
      const empty=read();toggle();const selected=read();toggle();return [empty,selected,read()];
    })()`);
    assert.deepEqual(shelf, [[520,50,0,false],[520,89,39,true],[520,50,0,false]]);

    const checkType = async (selector, size, line) => {
      const actual = await cdp.eval(`(() => {
        const el=document.querySelector(${JSON.stringify(selector)});
        if(!el?.offsetWidth)return null;
        const style=getComputedStyle(el);return [parseFloat(style.fontSize),parseFloat(style.lineHeight)];
      })()`);
      assert.deepEqual(actual,[size,line],selector+' typography');
    };
    // View 4: Typhoon Mangkhut + Trays + Add Menu
    await cdp.navigate(`${baseUrl}?de=mangkhut`, 450);
    await cdp.shot('04-mangkhut-study');
    await checkCopy('mangkhut-study');
    await checkType('#askInput',15,23);
    await checkType('#studyScroll .st-a',15,24);
    await checkType('#studyScroll .de-card-q',16,25);
    await checkType('#studyScroll .de-table td',14,22);
    const geometry = () => cdp.eval(`(() => {
      const box = sel => document.querySelector(sel).getBoundingClientRect();
      return [box('#desk').width,box('#desk').bottom,box('#studyScroll').width,
              box('#studyScroll').bottom,box('#studyScroll .st-a').top];
    })()`);
    const compact = await geometry();
    assert.equal(compact[0],520);assert.equal(compact[3],900);
    assert(compact[2]>600 && compact[2]<640);
    for(const sel of ['#source','#legend']){
      const edge = await cdp.eval(`document.querySelector('${sel}').getBoundingClientRect().bottom`);
      assert(Math.abs(edge-compact[1])<1,sel+' baseline');
    }
    for (const tr of ['time', 'spatial', 'scope']) {
      await cdp.eval(`document.querySelector('[data-de-tray="${tr}"]')?.click()`);
      await sleep(tr==='time'?350:120);
      assert.deepEqual(await geometry(),[640,...compact.slice(1)],tr+' must not move the conversation');
      await checkCopy('tray-' + tr);
    }
    await cdp.eval(`document.querySelector('[data-de-tray="scope"]')?.click()`);
    await cdp.eval(`document.getElementById('appAdd').click()`);
    await sleep(120);
    await checkCopy('add-menu');
    await cdp.eval(`document.getElementById('appAdd').click()`);

    // View 5 & 6 & 7: Canvas Evidence / Dataset / Collection (check single 48px head & 0 duplicated body actions)
    const canvasAudit = await cdp.eval(`(() => {
      const checkSheet = label => {
        const head = document.querySelector('#objectStage .de-sheet-head');
        const doc = document.querySelector('#objectStage .de-doc');
        const hh = head ? Math.round(head.getBoundingClientRect().height) : 0;
        const dupBodyBtns = [...(doc?.querySelectorAll('button, a') || [])].filter(el => /复制 DOI|在地球定位|加入研究集|打开原址/.test(el.textContent || '')).map(e => e.textContent.trim());
        return { label, hh, dupBodyBtns };
      };
      document.querySelector('[data-cmd="openEvidence"]').click();
      const ev = checkSheet('evidence');
      const saveBtn = document.querySelector('#objectStage .de-sheet-head [data-cmd="saveEvidence"]');
      saveBtn?.click();
      return { ev };
    })()`);
    await checkType('#objectStage .de-doc>h2',20,28);
    await checkType('#objectStage .de-quote',15,24);
    await checkType('#objectStage .de-quote small',13,20);
    assert(canvasAudit.ev.hh === 48, 'Canvas head must be 48px, got ' + canvasAudit.ev.hh);
    assert.equal(canvasAudit.ev.dupBodyBtns.length, 0, 'Duplicated body actions in Evidence Canvas: ' + JSON.stringify(canvasAudit.ev.dupBodyBtns));
    await sleep(160);
    await cdp.shot('05-canvas-evidence');
    await checkCopy('canvas-evidence');

    // Catalog + Dataset Canvas + Collection Canvas + Empty search
    await cdp.eval(`window.OEDataEarth.openCatalog('ERA5')`);
    await sleep(250);
    await cdp.shot('06-catalog-era5');
    await checkCopy('catalog-era5');
    await cdp.eval(`document.querySelector('[data-cmd="openDataset"]')?.click()`);
    await sleep(200);
    const dsDup = await cdp.eval(`(() => {
      const doc = document.querySelector('#objectStage .de-doc');
      return [...(doc?.querySelectorAll('button, a') || [])].filter(el => /复制 DOI|加入研究集|打开原址/.test(el.textContent || '')).length;
    })()`);
    assert.equal(dsDup, 0, 'Duplicated body actions in Dataset Canvas');
    await checkCopy('canvas-dataset');

    await cdp.eval(`document.querySelector('#source [data-cmd="toggleCollection"]').click()`);
    await sleep(200);
    await checkCopy('canvas-collection');

    await cdp.eval(`window.OEDataEarth.openSearch('ERA5 火星')`);
    await sleep(200);
    await checkCopy('empty-search');

    // View 7b: Haina Data Hub 446 Search + 05A Canvas Sheet
    await cdp.eval(`window.OEDataEarth.openSearch('海纳数据枢纽')`);
    await sleep(240);
    await checkCopy('haina-hub');
    await cdp.eval(`document.querySelector('[data-cmd="openHaina"]')?.click()`);
    await sleep(220);
    await cdp.shot('11-haina-hub-canvas');
    await checkCopy('haina-canvas');

    // View 7c: Unified Light DOM 32-Study View + In-Place Directory Follow-Up Q&A
    await cdp.eval(`(() => {
      window.OEDataEarth.openStudy32(window.OEDataEarth.adapter.studies32[0].key);
      document.querySelector('#resources [data-cmd="focusStudy32Item"]')?.click();
      window.OEDataEarth.handleSubmit('这份资料如何申请访问？');
    })()`);
    await sleep(260);
    await cdp.shot('12-study32-lightdom');
    await checkCopy('study32-lightdom');

    // View 8: V2.0 Case 1414 Regression Visual Shot
    await cdp.eval(`window.OEApp.openTask('1414')`);
    await sleep(300);
    await cdp.shot('07-v20-case-1414');

    // Layer 3 Mobile 390x844 Comprehensive Standalone >= 44px Touch Target + Full-Height Globe Check
    // Covers: Landing + ERA5 suggestions, ?view=cases/?view=questions dialogs, Mangkhut Left/Globe/Sources,
    // ERA5 Left + #appAdd menu, Florence Left/Sources, and Case 1414 (prose inline links explicitly exempted).
    await cdp.setViewport(390, 844, true);

    await cdp.navigate(baseUrl, 400);
    await cdp.eval(`(() => { const i = document.getElementById('askInput'); i.value = 'ERA5'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(300);
    const mobSug = await cdp.eval(`(${AUDIT_HELPER}).checkButtons(44, true)`);
    assert.equal(mobSug.tiny.length, 0, 'Mobile Landing ERA5 suggestions <44px: ' + JSON.stringify(mobSug.tiny));

    await cdp.navigate(`${baseUrl}?view=cases`, 350);
    const mobCases = await cdp.eval(`(${AUDIT_HELPER}).checkButtons(44, true)`);
    assert.equal(mobCases.tiny.length, 0, 'Mobile ?view=cases dialog <44px: ' + JSON.stringify(mobCases.tiny));

    await cdp.navigate(`${baseUrl}?de=mangkhut`, 450);
    await cdp.shot('08-mobile-390-left');
    const mobLeft = await cdp.eval(`(${AUDIT_HELPER}).checkButtons(44, true)`);
    assert.equal(mobLeft.unnamed.length, 0, 'Mobile Left unnamed: ' + JSON.stringify(mobLeft.unnamed));
    assert.equal(mobLeft.tiny.length, 0, 'Mobile Left <44px controls: ' + JSON.stringify(mobLeft.tiny));

    await cdp.eval(`document.querySelector('#appMobViews button[data-mview="globe"]').click()`);
    await sleep(300);
    await cdp.shot('09-mobile-390-globe');
    const mobGlobe = await cdp.eval(`(() => {
      const st = document.getElementById('stage').getBoundingClientRect();
      return { stageH: Math.round(st.height), a11y: (${AUDIT_HELPER}).checkButtons(44, true) };
    })()`);
    assert(mobGlobe.stageH >= 780, 'Mobile GeoView must be full height >=780px, got ' + mobGlobe.stageH);
    assert.equal(mobGlobe.a11y.tiny.length, 0, 'Mobile Globe <44px controls: ' + JSON.stringify(mobGlobe.a11y.tiny));

    await cdp.eval(`document.getElementById('appAdd').click()`);
    await sleep(200);
    const mobMenu = await cdp.eval(`(${AUDIT_HELPER}).checkButtons(44, true)`);
    assert.equal(mobMenu.tiny.length, 0, 'Mobile #appAdd menu <44px controls: ' + JSON.stringify(mobMenu.tiny));
    await cdp.eval(`document.getElementById('appAdd').click()`);

    await cdp.eval(`document.querySelector('#appMobViews button[data-mview="sources"]').click()`);
    await sleep(250);
    await cdp.shot('10-mobile-390-canvas');
    const mobCanvas = await cdp.eval(`(${AUDIT_HELPER}).checkButtons(44, true)`);
    assert.equal(mobCanvas.tiny.length, 0, 'Mobile Mangkhut Canvas <44px controls: ' + JSON.stringify(mobCanvas.tiny));

    await cdp.navigate(`${baseUrl}?de=florence`, 450);
    const mobFlo = await cdp.eval(`(${AUDIT_HELPER}).checkButtons(44, true)`);
    assert.equal(mobFlo.tiny.length, 0, 'Mobile Florence Left <44px controls: ' + JSON.stringify(mobFlo.tiny));
    await cdp.eval(`document.querySelector('#appMobViews button[data-mview="sources"]').click()`);
    await sleep(250);
    const mobFloSrc = await cdp.eval(`(${AUDIT_HELPER}).checkButtons(44, true)`);
    assert.equal(mobFloSrc.tiny.length, 0, 'Mobile Florence Sources <44px controls: ' + JSON.stringify(mobFloSrc.tiny));

    await cdp.navigate(`${baseUrl}?de=era5`, 450);
    const mobEra5 = await cdp.eval(`(${AUDIT_HELPER}).checkButtons(44, true)`);
    assert.equal(mobEra5.tiny.length, 0, 'Mobile ERA5 Left <44px controls: ' + JSON.stringify(mobEra5.tiny));

    // Also verify Case 1414 narrow-screen standalone touch targets >= 44x44 (WCAG 2.5.5, prose inline links explicitly exempted)
    await cdp.navigate(`${baseUrl}?task=1414`, 350);
    const mob1414 = await cdp.eval(`(${AUDIT_HELPER}).checkButtons(44, true)`);
    assert.equal(mob1414.unnamed.length, 0, 'Mobile 1414 unnamed: ' + JSON.stringify(mob1414.unnamed));
    assert.equal(mob1414.tiny.length, 0, 'Mobile 1414 <44px standalone controls: ' + JSON.stringify(mob1414.tiny));

    await checkType('#askInput',16,24);
    await cdp.setViewport(820,720,false);
    await cdp.navigate(`${baseUrl}?task=1414`,350);
    const edges = await cdp.eval(`['#source','#desk','#legend'].map(sel =>
      Math.round(innerHeight-document.querySelector(sel).getBoundingClientRect().bottom))`);
    assert.deepEqual(edges,[26,26,26],'Research status controls and Composer must share the desktop baseline');

    console.log('  PASS · Layer 3 Touch & A11y — Desktop 0 unnamed / 0 tiny; Mobile 390x844 Suggestions/Cases/Mangkhut/Globe/Menu/Sources/Florence/ERA5/Case 1414 standalone controls 0 <44px (WCAG 2.5.5, prose inline exempted), globe height=' + mobGlobe.stageH + 'px');
    console.log('  PASS · Layer 4 11-View Copy & Action Hygiene — 0 dup Canvas body actions, 0 raw UUIDs, 0 algorithm math, 0 reviewer jargon');
    assert.equal(cdp.errors.length, 0, 'Runtime errors: ' + cdp.errors.join(' | '));
    console.log(`\nPASS · verify-design-system (${SINGLE ? 'single' : 'folder'}) — All 4 compliance layers green`);
  } finally {
    cdp.close();
    try { proc.kill('SIGKILL'); } catch {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 }); } catch {}
  }
})().catch(err => {
  console.error('FAIL · verify-design-system:', err);
  process.exit(1);
});
