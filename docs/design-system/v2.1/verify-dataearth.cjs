// OneEarth V2.1 · Live DataEarth Chrome 159 E2E Verification Gate
// Supports both folder mode (`node verify-dataearth.cjs`) and single-file (`node verify-dataearth.cjs --single`).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');

const ROOT = __dirname;
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SINGLE = process.argv.includes('--single');
const fullIdx = process.argv.indexOf('--full');
const FULL_FILE = fullIdx >= 0 ? path.resolve(process.argv[fullIdx + 1]) : null;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8'
};

function startServer() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
      if (FULL_FILE && urlPath === '/__full.html') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        fs.createReadStream(FULL_FILE).pipe(res);
        return;
      }
      const abs = path.resolve(ROOT, '.' + urlPath);
      if (!abs.startsWith(ROOT) || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      const ext = path.extname(abs).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(abs).pipe(res);
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => resolve({ server: srv, port: srv.address().port }));
  });
}

async function launchChrome() {
  const port = 9300 + Math.floor(Math.random() * 400);
  const userDataDir = `/tmp/oe-v21-de-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const proc = spawn(CHROME, [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    '--headless=new',
    '--disable-gpu-sandbox',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1440,900',
    'about:blank'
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
        const d = msg.params.exceptionDetails;
        this.errors.push(d?.exception?.description || d?.text || JSON.stringify(d));
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry?.level === 'error') {
        this.errors.push(msg.params.entry.text);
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
  async navigate(url, waitMs = 350, { awaitDataReady = true } = {}) {
    await this.send('Page.navigate', { url });
    await this.waitLoad();
    if (awaitDataReady) {
      await this.eval(`window.OEDataEarth?.ready ? window.OEDataEarth.ready : true`);
    }
    if (waitMs) await sleep(waitMs);
  }
  waitLoad() {
    return new Promise(resolve => {
      const check = async () => {
        try {
          const rs = await this.eval('document.readyState');
          if (rs === 'complete') return resolve();
        } catch {}
        setTimeout(check, 80);
      };
      setTimeout(check, 100);
    });
  }
  async setViewport(width, height, mobile = false, scale = 1) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: scale, mobile
    });
    await sleep(160);
  }
  async realClick(selector) {
    const pt = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } : null;
    })()`);
    assert(pt, 'realClick target missing or zero-size: ' + selector);
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
    await sleep(30);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
    await sleep(120);
  }
  close() { try { this.ws.close(); } catch {} }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const { server, port } = await startServer();
  const basePath = FULL_FILE ? '/__full.html' : (SINGLE ? '/OneEarth-V2.1.html' : '/preview/app.html');
  const baseUrl = `http://127.0.0.1:${port}${basePath}`;
  const fileUrl = 'file://' + encodeURI(FULL_FILE || path.join(ROOT, SINGLE ? 'OneEarth-V2.1.html' : 'preview/app.html'));
  const { proc, wsUrl, userDataDir } = await launchChrome();
  const cdp = new CDP(wsUrl);
  const results = [];
  const pass = (name, detail = '') => { results.push({ name, detail }); console.log(`  PASS · ${name}${detail ? ' — ' + detail : ''}`); };

  try {
    await cdp.ready;
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');
    await cdp.setViewport(1440, 900);

    // 1. Offline file:// double-click smoke check (unique full snapshot + default landing globe + 2,477-cell 0-discrepancy!)
    await cdp.navigate(fileUrl, 300);
    const fileOk = await cdp.eval(`(() => {
      const a = window.OEDataEarth?.adapter;
      const g = window.OEDataEarth?.globe;
      let cellMismatch = 0;
      const allIds = window.h3 ? window.h3.getRes0Cells().flatMap(id => window.h3.cellToChildren(id, 2)) : [];
      for (const row of (a?.tier1?.cells || [])) {
        const cid = allIds[row[0]];
        const recs = a.cellRecords.get(cid) || [];
        const uniqDois = new Set(recs.map(r => r.doi)).size;
        if (uniqDois !== row[2] || recs.length !== row[4]) cellMismatch++;
      }
      return {
        ready: !!window.OEDataEarth && !!window.OEApp && !!window.OEGlobe,
        stage: document.body.dataset.stage,
        mode: a?.mode,
        loadState: a?.loadState,
        totalItems: a?.items?.length || 0,
        totalCatalog: a?.catalog?.length || 0,
        tier1Cells: a?.tier1?.cells?.length || 0,
        cellMismatch
      };
    })()`);
    assert(fileOk.ready, 'file:// failed to initialize OEDataEarth/OEApp/OEGlobe');
    assert.equal(fileOk.stage, 'landing', 'Default no-query entry must open directly on Landing globe, got ' + fileOk.stage);
    assert.equal(fileOk.mode, 'full-snapshot', 'Must run in unique full-snapshot mode, got ' + fileOk.mode);
    assert.equal(fileOk.loadState, 'ready');
    assert.equal(fileOk.totalCatalog, 65679, 'Expected 65,679 catalog DOIs');
    assert.equal(fileOk.totalItems, 21726, 'Expected 21,726 located records');
    assert.equal(fileOk.tier1Cells, 2477, 'Expected 2,477 center cells');
    assert.equal(fileOk.cellMismatch, 0, 'Center cell DOI/record mismatch vs map stats: ' + fileOk.cellMismatch);
    assert.equal(cdp.errors.length, 0, 'file:// console errors: ' + cdp.errors.join('; '));
    pass('Offline file:// full-snapshot load + 2,477-cell 0-discrepancy', `stage=landing, DOIs=65,679, recs=21,726, cells=2,477, mismatch=0`);

    // 1b. Cold-start deep-link routing gate (P0-1 + P0-7: zero reopen needed, no 0/32 or missing dual-end comparison!)
    await cdp.navigate(`${baseUrl}?view=questions`, 250);
    const qCold = await cdp.eval(`({ open: !!document.getElementById('questionDialog')?.open, count: document.querySelectorAll('#questionList button').length, tab: document.querySelector('[data-kind="questions"]')?.textContent })`);
    assert(qCold.open && qCold.count === 32 && qCold.tab === '论文关联 · 32', 'Cold-start ?view=questions failed: ' + JSON.stringify(qCold));

    await cdp.navigate(`${baseUrl}?view=cases`, 250);
    const cCold = await cdp.eval(`({ open: !!document.getElementById('questionDialog')?.open, count: document.querySelectorAll('#questionList button').length, tab: document.querySelector('[data-kind="questions"]')?.textContent })`);
    assert(cCold.open && cCold.count === 78 && cCold.tab === '论文关联 · 32', 'Cold-start ?view=cases failed: ' + JSON.stringify(cCold));

    await cdp.navigate(`${baseUrl}?q=ERA5`, 250);
    const qEra5 = await cdp.eval(`window.OEDataEarth.getDebugState()`);
    assert(qEra5.active && qEra5.viewKind === 'search' && qEra5.visCount === 707, 'Cold-start ?q=ERA5 expected 707, got ' + JSON.stringify(qEra5));

    await cdp.navigate(`${baseUrl}?cell=823cd7fffffffff`, 250);
    const cellCold = await cdp.eval(`({ st: window.OEDataEarth.getDebugState(), dois: new Set((window.OEDataEarth.adapter.cellRecords.get('823cd7fffffffff')||[]).map(r=>r.doi)).size, head: document.getElementById('deExploreHead')?.textContent || '' })`);
    assert(cellCold.st.active && cellCold.st.viewKind === 'cell' && cellCold.st.visCount === 24 && cellCold.dois === 24 && cellCold.head.includes('24 个 DOI'), 'Cold-start ?cell=823cd7fffffffff failed: ' + JSON.stringify(cellCold));

    await cdp.navigate(`${baseUrl}?de=era5`, 250);
    const era5Cold = await cdp.eval(`({ st: window.OEDataEarth.getDebugState(), hasCmpCard: !!document.querySelector('.rc-comparison-geo'), eps: [...document.querySelectorAll('.rc-cmp-ep')].length })`);
    assert(era5Cold.st.active && era5Cold.st.viewKind === 'arc' && era5Cold.st.visCount === 223 && era5Cold.hasCmpCard && era5Cold.eps === 2 && era5Cold.st.arcEndpoints?.idA === 935 && era5Cold.st.arcEndpoints?.idB === 911, 'Cold-start ?de=era5 missing dual-end comparison 935/911: ' + JSON.stringify(era5Cold));
    pass('Cold-start deep links (P0-1 + P0-7)', '?view=questions=32, ?view=cases=78+32, ?q=ERA5=707, ?cell=823cd7=24 DOI, ?de=era5=223+cmp(935,911)');

    // 2. Unattended Landing #goldCallout (D1 + D2) + True 37px Visible Gap + Live Preview + Empty Submit Guard
    await cdp.navigate(baseUrl, 400);
    // Wait for opening reveal + unattended callout (zero mouse movement!)
    let c1 = null;
    for (let i = 0; i < 40; i++) {
      c1 = await cdp.eval(`(() => {
        const el = document.getElementById('goldCallout');
        const desk = document.getElementById('desk');
        const h1 = document.querySelector('.app-hero h1');
        const slot = document.querySelector('.app-hero-slot');
        const cr = el ? el.getBoundingClientRect() : null;
        const dr = desk ? desk.getBoundingClientRect() : null;
        const hr = h1 ? h1.getBoundingClientRect() : null;
        const overlap = cr && dr ? Math.max(0, Math.min(cr.right, dr.right) - Math.max(cr.left, dr.left)) * Math.max(0, Math.min(cr.bottom, dr.bottom) - Math.max(cr.top, dr.top)) : -1;
        return {
          stage: document.body.dataset.stage,
          visible: !!el && el.classList.contains('visible') && !el.hidden,
          text: el?.textContent?.trim() || '',
          qk: window.OEDataEarth?.getDebugState?.()?.callout?.qk || '',
          tealArcCount: window.OEDataEarth?.getDebugState?.()?.callout?.tealArcCount || 0,
          activeEl: document.activeElement?.id || document.activeElement?.tagName,
          overlap,
          heroGap: slot ? getComputedStyle(slot).marginTop : '',
          visibleGap: (dr && hr) ? Math.round(dr.top - hr.bottom) : -1
        };
      })()`);
      if (c1.visible && c1.text.length > 6 && c1.qk) break;
      await sleep(250);
    }
    assert.equal(c1.stage, 'landing');
    assert(c1.visible && c1.text.length > 6, 'Unattended #goldCallout did not appear: ' + JSON.stringify(c1));
    assert.notEqual(c1.activeEl, 'goldCallout', '#goldCallout must never steal focus');
    assert.equal(c1.overlap, 0, '#goldCallout overlaps #desk: ' + c1.overlap);
    assert.equal(c1.heroGap, '37px', 'Landing hero gap must be 37px, got ' + c1.heroGap);
    assert(Math.abs(c1.visibleGap - 37) <= 1, 'Landing desktop visible gap (desk.top - h1.bottom) must be 37px, got ' + c1.visibleGap);
    assert(c1.tealArcCount >= 1, 'Landing lightweight teal shared-DOI background arcs missing: tealArcCount=' + c1.tealArcCount);

    // Wait for automatic rotation (~7.5s) with ZERO mouse movement
    let c2 = c1;
    for (let i = 0; i < 36; i++) {
      await sleep(300);
      c2 = await cdp.eval(`({ qk: window.OEDataEarth?.getDebugState?.()?.callout?.qk || '', text: document.getElementById('goldCallout')?.textContent?.trim() || '', visible: document.getElementById('goldCallout')?.classList.contains('visible') })`);
      if (c2.visible && c2.qk && c2.qk !== c1.qk) break;
    }
    assert(c2.qk && c2.qk !== c1.qk, `Callout did not rotate automatically (stayed at ${c1.qk})`);

    // Hover #goldCallout -> shows unified #grid-card.is-de detail; typing hides callout; clearing restores
    await cdp.eval(`document.getElementById('goldCallout').dispatchEvent(new MouseEvent('pointerenter', { bubbles: true }))`);
    await sleep(120);
    const hoverCard = await cdp.eval(`(() => { const el = document.getElementById('grid-card'); return !!el && el.classList.contains('is-de') && el.classList.contains('visible'); })()`);
    assert(hoverCard, 'Hovering #goldCallout did not reveal unified #grid-card.is-de detail');
    await cdp.eval(`document.getElementById('goldCallout').dispatchEvent(new MouseEvent('pointerleave', { bubbles: true }))`);

    await cdp.eval(`(() => { const i = document.getElementById('askInput'); i.value = 'ERA5'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(180);
    const typingPreview = await cdp.eval(`({
      calloutHidden: !document.getElementById('goldCallout')?.classList.contains('visible'),
      sugText: document.getElementById('suggestions')?.textContent || '',
      sugVisible: !document.getElementById('suggestions')?.hidden,
      liveCard: document.getElementById('grid-card')?.dataset?.livePreview === 'true' ? (document.getElementById('grid-card')?.textContent || '') : ''
    })`);
    assert(typingPreview.calloutHidden, 'Typing in #askInput did not hide #goldCallout');
    assert(typingPreview.sugVisible && typingPreview.sugText.includes('707'), 'Landing typing ERA5 missing coherent 707 suggestion: ' + JSON.stringify(typingPreview));
    assert(typingPreview.liveCard.includes('707'), 'Landing typing ERA5 missing live preview card: ' + JSON.stringify(typingPreview));

    // Keyboard navigation on Landing #suggestions (ArrowDown x2 -> active option + aria-activedescendant, Escape -> collapse)
    const sugKbd = await cdp.eval(`(() => {
      const i = document.getElementById('askInput');
      i.focus();
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      const activeId = i.getAttribute('aria-activedescendant');
      const btns = [...document.querySelectorAll('#suggestions button')].map(b => ({ id: b.id, sel: b.classList.contains('selected'), aria: b.getAttribute('aria-selected'), text: b.textContent.trim().slice(0, 30) }));
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      const afterEsc = { hidden: !!document.getElementById('suggestions')?.hidden, activeId: i.getAttribute('aria-activedescendant') };
      return { activeId, btns, afterEsc };
    })()`);
    assert(sugKbd.activeId === 'de-sug-1' && sugKbd.btns[1]?.sel && sugKbd.btns[1]?.aria === 'true' && sugKbd.afterEsc.hidden && !sugKbd.afterEsc.activeId, 'Landing #suggestions ArrowDown/Escape keyboard nav failed: ' + JSON.stringify(sugKbd));

    await cdp.eval(`(() => { const i = document.getElementById('askInput'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    let restoredAfterClear = false;
    for (let i = 0; i < 20; i++) {
      restoredAfterClear = await cdp.eval(`(() => {
        const el = document.getElementById('goldCallout');
        const sug = document.getElementById('suggestions');
        if (!el || !el.classList.contains('visible') || el.hidden) return false;
        const cs = getComputedStyle(el);
        return cs.visibility !== 'hidden' && Number(cs.opacity) > 0 && !!sug?.hidden;
      })()`);
      if (restoredAfterClear) break;
      await sleep(100);
    }
    assert(restoredAfterClear, 'Clearing #askInput did not restore visible #goldCallout and hide #suggestions');

    // Reduced-motion static callout check
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await sleep(250);
    const reducedVisible = await cdp.eval(`document.getElementById('goldCallout')?.classList.contains('visible')`);
    assert(reducedVisible, '#goldCallout disappeared under prefers-reduced-motion');
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });

    // Click #goldCallout -> opens exact golden group
    await cdp.eval(`document.getElementById('goldCallout').click()`);
    await sleep(250);
    const fromCallout = await cdp.eval(`window.OEDataEarth.getDebugState()`);
    assert(fromCallout.active && fromCallout.viewKind === 'arc' && fromCallout.visCount >= 2, 'Clicking #goldCallout did not open golden multi-material group');
    pass('Landing unattended #goldCallout (D1/D2)', `rotated ${c1.qk.slice(0, 8)}->${c2.qk.slice(0, 8)}, 0px overlap, 37px gap, click->${fromCallout.visCount} recs`);

    // 2b. Unified Landing Globe H3 cell click -> opens DataEarth (NOT legacy #network)
    await cdp.eval(`document.getElementById('replay').click()`);
    await sleep(300);
    await cdp.eval(`window.OEGlobe.finishOpening(); window.OEGlobe.setPaused(true); window.OEGlobe.flyTo(114, 23, 1, 0);`);
    await sleep(150);
    const cellScreenPt = await cdp.eval(`(() => {
      const pt = window.OEGlobe.screenPoint(113.5, 22.5);
      return pt ? { x: Math.round(pt[0]), y: Math.round(pt[1]) } : null;
    })()`);
    assert(cellScreenPt, 'Could not project populated Pearl River Delta cell on Landing globe');
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cellScreenPt.x, y: cellScreenPt.y, button: 'left', clickCount: 1 });
    await sleep(40);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cellScreenPt.x, y: cellScreenPt.y, button: 'left', clickCount: 1 });
    await sleep(280);
    const fromCellClick = await cdp.eval(`({
      de: window.OEDataEarth.getDebugState(),
      hasLegacyNet: !!document.getElementById('network'),
      hasLegacyMatch: !!document.getElementById('match')
    })`);
    assert(fromCellClick.de.active && (fromCellClick.de.viewKind === 'cell' || fromCellClick.de.viewKind === 'arc') && !fromCellClick.hasLegacyNet && !fromCellClick.hasLegacyMatch, 'Landing H3 cell click did not route into DataEarth cleanly: ' + JSON.stringify(fromCellClick));
    const projTest = await cdp.eval(`(() => {
      const p = window.OEGlobe.project(114, 23);
      const u = p ? window.OEGlobe.unproject(p[0], p[1]) : null;
      return { p, u, hasSetHeat: typeof window.OEGlobe.setHeatLayer === 'function' };
    })()`);
    assert(Array.isArray(projTest.p) && Array.isArray(projTest.u) && Math.abs(projTest.u[0] - 114) < 2 && Math.abs(projTest.u[1] - 23) < 2 && projTest.hasSetHeat, 'Cesium-ready OEGlobe project/unproject/setHeatLayer check failed: ' + JSON.stringify(projTest));
    pass('Unified Landing globe click + Cesium-ready OEGlobe seam', `clicked (${cellScreenPt.x},${cellScreenPt.y}) -> DataEarth ${fromCellClick.de.viewKind} (${fromCellClick.de.visCount} recs), 0 legacy #network/#match, project/unproject round-trip OK, tealArcs=${c1.tealArcCount}`);

    // 2c. Fast Landing search within <4.47s opening reveal must finishOpening() & hide satellite under-canvas (no dual-globe split!)
    await cdp.eval(`document.getElementById('replay').click()`);
    await sleep(180);
    const fastSearch = await cdp.eval(`(() => {
      const inp = document.getElementById('askInput');
      inp.value = '台风山竹';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('send')?.click();
      const under = document.getElementById('atlas')?.previousElementSibling;
      return {
        opening: window.OEGlobe.getCamera().opening,
        underVis: under ? under.style.visibility : null,
        visCount: window.OEDataEarth.getDebugState().visCount
      };
    })()`);
    assert(fastSearch.opening === false && fastSearch.underVis === 'hidden' && fastSearch.visCount === 5, 'Fast Landing search failed to finishOpening / hide under-canvas: ' + JSON.stringify(fastSearch));

    // 3. Iceland 820777fffffffff same-cell shared-DOI entry-scope protection (+ deep-link opening=false / under hidden check)
    await cdp.navigate(`${baseUrl}?de=iceland`, 450);
    const iceOpenChk = await cdp.eval(`(() => {
      const under = document.getElementById('atlas')?.previousElementSibling;
      return { opening: window.OEGlobe.getCamera().opening, underVis: under ? under.style.visibility : null };
    })()`);
    assert(iceOpenChk.opening === false && iceOpenChk.underVis === 'hidden', 'Deep-link ?de=iceland left opening/under-canvas visible: ' + JSON.stringify(iceOpenChk));
    const iceCell = await cdp.eval(`(() => {
      const btn = document.querySelector('[data-cmd="openDoiCompare"]');
      if (btn) btn.click();
      return window.OEDataEarth.getDebugState();
    })()`);
    assert(iceCell.arcActive && iceCell.arcScoped && iceCell.visCount === 2, 'Iceland compare failed scope lock: ' + JSON.stringify(iceCell));
    assert.equal(iceCell.arcEndpoints.cellA, '820777fffffffff');
    assert.equal(iceCell.arcEndpoints.cellB, '820777fffffffff');
    const iceExpanded = await cdp.eval(`(() => { document.querySelector('[data-cmd="expandArcToGlobal"]').click(); return window.OEDataEarth.getDebugState(); })()`);
    assert(!iceExpanded.arcScoped && iceExpanded.visCount === 38, 'Iceland expand to global failed: ' + iceExpanded.visCount);
    const iceShrunk = await cdp.eval(`(() => { document.querySelector('[data-cmd="shrinkArcToScope"]').click(); return window.OEDataEarth.getDebugState(); })()`);
    assert(iceShrunk.arcScoped && iceShrunk.visCount === 2, 'Iceland shrink back failed: ' + iceShrunk.visCount);
    pass('Iceland 820777fffffffff entry-scope lock', '2 same-cell (9398&9429) <-> 38 global <-> 2');

    // 4. ERA5 Alaska entry-scope protection + nextDoiPair + keyboard ArrowLeft/ArrowRight/Escape
    await cdp.navigate(`${baseUrl}?de=alaska`, 450);
    const alaSearch = await cdp.eval(`window.OEDataEarth.getDebugState()`);
    assert(alaSearch.visCount >= 7, 'ERA5 Alaska expected >=7 records, got ' + alaSearch.visCount);
    const alaCmp = await cdp.eval(`(() => {
      const btn = document.querySelector('[data-cmd="openDoiCompare"][data-key="10.24381/cds.adbb2d47"]') || document.querySelector('[data-cmd="openDoiCompare"]');
      btn.click();
      const s0 = window.OEDataEarth.getDebugState();
      const pairs = [s0.arcEndpoints];
      for (let i = 0; i < 3; i++) {
        document.querySelector('[data-cmd="nextDoiPair"]')?.click();
        pairs.push(window.OEDataEarth.getDebugState().arcEndpoints);
      }
      // Keyboard ArrowRight / Enter / ArrowLeft / Enter / Escape test
      const epA = document.querySelector('.rc-cmp-ep[data-side="A"]');
      epA?.focus();
      epA?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      const focB = document.activeElement?.dataset?.side;
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      const sideRight = window.OEDataEarth.state.activeArc?.focusedSide;
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      const sideLeft = window.OEDataEarth.state.activeArc?.focusedSide;
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const sideEsc = window.OEDataEarth.state.activeArc?.focusedSide;

      document.querySelector('[data-cmd="expandArcToGlobal"]').click();
      const exp = window.OEDataEarth.getDebugState();
      document.querySelector('[data-cmd="shrinkArcToScope"]').click();
      const shr = window.OEDataEarth.getDebugState();
      return { s0, pairs, focB, sideRight, sideLeft, sideEsc, exp, shr };
    })()`);
    assert(alaCmp.s0.arcScoped && alaCmp.s0.visCount === 7, 'ERA5 Alaska compare not scoped to 7');
    for (const p of alaCmp.pairs) {
      assert.notEqual(p.idA, 935, '935 leaked into ERA5 Alaska scoped compare');
      assert.notEqual(p.idB, 935, '935 leaked into ERA5 Alaska scoped compare');
    }
    assert.equal(alaCmp.sideRight, 'B');
    assert.equal(alaCmp.sideLeft, 'A');
    assert.equal(alaCmp.sideEsc, null);
    assert(!alaCmp.exp.arcScoped && alaCmp.exp.visCount === 223, 'ERA5 expand to global expected 223, got ' + alaCmp.exp.visCount);
    assert(alaCmp.shr.arcScoped && alaCmp.shr.visCount === 7, 'ERA5 shrink back expected 7, got ' + alaCmp.shr.visCount);
    pass('ERA5 Alaska entry-scope & keyboard linkage', '7 scoped (0x935 leak) <-> 223 global, ArrowRight/Left/Esc OK');

    // 5. Same-cell shared-DOI grids entry-scope sweep (8 extra in slice mode; ALL 321+ grids in full-snapshot mode!)
    if (FULL_FILE) {
      for (let i = 0; i < 60; i++) {
        if (await cdp.eval(`window.OEDataEarth?.adapter?.mode === 'full-snapshot'`)) break;
        await sleep(250);
      }
    }
    const extraSameCells = await cdp.eval(`(() => {
      const adapter = window.OEDataEarth.adapter;
      const isFull = adapter.mode === 'full-snapshot';
      const byCell = new Map();
      for (const r of adapter.items) {
        if (!r.grid) continue;
        if (!byCell.has(r.grid)) byCell.set(r.grid, []);
        byCell.get(r.grid).push(r);
      }
      const checked = [];
      let totalSameCellGrids = 0;
      for (const [grid, recs] of byCell.entries()) {
        const counts = new Map();
        for (const r of recs) counts.set(r.doi, (counts.get(r.doi) || 0) + 1);
        const shared = [...counts.entries()].find(([, n]) => n >= 2);
        if (!shared) continue;
        totalSameCellGrids++;
        if (!isFull && grid === '820777fffffffff') continue;
        const [doi] = shared;
        const scopedIds = recs.filter(r => r.doi === doi).map(r => r.id);
        window.OEDataEarth.openArc({ doi, scopedIds, scopeLabel: '网格 ' + grid });
        const st = window.OEDataEarth.getDebugState();
        checked.push({ grid, scoped: st.arcScoped, same: st.arcEndpoints?.cellA === grid && st.arcEndpoints?.cellB === grid });
        if (!isFull && checked.length >= 8) break;
      }
      return { isFull, totalSameCellGrids, checked };
    })()`);
    const minExpected = extraSameCells.isFull ? 321 : 8;
    assert(extraSameCells.checked.length >= minExpected, `Expected >= ${minExpected} same-cell shared-DOI grids, found ${extraSameCells.checked.length}`);
    for (const row of extraSameCells.checked) assert(row.scoped && row.same, 'Same-cell scope failed for ' + JSON.stringify(row));
    pass(extraSameCells.isFull ? 'Full-snapshot ALL same-cell shared-DOI grids' : 'Additional 8 same-cell shared-DOI grids', `${extraSameCells.checked.length}/${extraSameCells.checked.length} locked to cell (total grids=${extraSameCells.totalSameCellGrids})`);

    // 6. Typhoon Mangkhut (5 -> gold 2 -> cell 32 preserving returnSearch + 22 vs 32 Canvas parity)
    await cdp.navigate(`${baseUrl}?de=mangkhut`, 450);
    const mang = await cdp.eval(`(() => {
      const sSearch = window.OEDataEarth.getDebugState();
      document.querySelector('[data-cmd="goldGroup"]').click();
      const sGold = window.OEDataEarth.getDebugState();
      document.querySelector('[data-cmd="openCellFromSearch"]').click();
      const sCell = window.OEDataEarth.getDebugState();
      // Open Canvas from ResourceList card (scoped 22)
      document.querySelector('.rl-card [data-cmd="openRlCanvas"]').click();
      const cScoped = window.OEDataEarth.getDebugState();
      // Close Canvas and open from bottom-left #source (full 32)
      document.querySelector('[data-cmd="backObj"]').click();
      document.querySelector('#source [data-cmd="toggleSources"]').click();
      const cFull = window.OEDataEarth.getDebugState();
      // Check cross-page continuation (.rl-cont) on page 2 of Mangkhut cell or multi-material group!
      document.querySelector('[data-cmd="rlPage"][data-key="2"]')?.click();
      const p2Cont = document.querySelectorAll('#objectStage .rl-cont').length;
      // Return to search
      document.querySelector('[data-cmd="backObj"]').click();
      document.querySelector('[data-cmd="returnToSearch"]').click();
      const sBack = window.OEDataEarth.getDebugState();
      return { sSearch, sGold, sCell, cScoped, cFull, p2Cont, sBack };
    })()`);
    assert.equal(mang.sSearch.visCount, 5);
    assert.equal(mang.sGold.visCount, 2);
    assert.equal(mang.sGold.returnSearch?.count, 5);
    assert.equal(mang.sCell.visCount, 32);
    assert.equal(mang.sCell.returnSearch?.count, 5);
    assert.equal(mang.cScoped.objStack[0]?.scopedCount, 22, 'Card canvas scope expected 22, got ' + JSON.stringify(mang.cScoped.objStack));
    assert.equal(mang.cFull.objStack[0]?.scopedCount, null, 'Bottom-left canvas should show full 32');
    assert.equal(mang.sBack.visCount, 5);
    pass('Typhoon Mangkhut 5->2->32 & Canvas scope parity', `card=22, #source=32, returnSearch=5 preserved`);

    // 7. Hurricane Florence by-question grouping + dedicated cross-page .rl-cont continuation test
    await cdp.navigate(`${baseUrl}?de=florence`, 450);
    const flor = await cdp.eval(`(() => {
      const checkGrouped = sort => {
        window.OEDataEarth.state.rlSort = sort;
        const sel = document.getElementById('deRlSortSelect');
        if (sel) { sel.value = sort; sel.dispatchEvent(new Event('change', { bubbles: true })); }
        const items = [...document.querySelectorAll('.rl-card .rl-item')];
        const i64 = items.findIndex(e => e.dataset.recHover === '64');
        const i19 = items.findIndex(e => e.dataset.recHover === '19193');
        const adjacent = i64 >= 0 && i19 >= 0 && Math.abs(i64 - i19) === 1;
        const secondEl = items[Math.max(i64, i19)];
        const grouped = adjacent && secondEl?.classList.contains('is-group-member') && !secondEl?.querySelector('.rl-title');
        const bothHaveTitle = i64 >= 0 && i19 >= 0 && !!items[i64]?.querySelector('.rl-title') && !!items[i19]?.querySelector('.rl-title');
        return { grouped, bothHaveTitle, count: items.length };
      };
      // Dedicated cross-page continuation test on OEResourceListQ.renderCanvas with a real multi-material group crossing pageSize boundary
      const adapter = window.OEDataEarth.adapter;
      const bigGroup = [...adapter.qMap.values()].find(arr => arr.length >= 6);
      const savedSort = window.OEDataEarth.state.rlSort;
      window.OEDataEarth.state.rlSort = 'default';
      const p2Res = window.OEResourceListQ.renderCanvas({
        cur: { page: 2, pageSize: 3, filterText: '' },
        contextBase: bigGroup, visSet: null, isScopedCanvas: false,
        adapter, state: window.OEDataEarth.state,
        svgIcon: () => '', iconBtn: () => '',
        hasInStudySet: () => false, recordVisibleInYear: () => true
      });
      window.OEDataEarth.state.rlSort = savedSort;
      return {
        def: checkGrouped('default'),
        date: checkGrouped('date'),
        field: checkGrouped('field'),
        flat: checkGrouped('flat_date'),
        contInP2: p2Res.html.includes('rl-cont') && p2Res.html.includes('续'),
        bigGroupLen: bigGroup.length
      };
    })()`);
    assert(flor.def.grouped && flor.date.grouped && flor.field.grouped, '64 & 19193 must stay grouped in default/date/field: ' + JSON.stringify(flor));
    assert(!flor.flat.grouped && flor.flat.bothHaveTitle, 'flat_date must flatten rows: ' + JSON.stringify(flor.flat));
    assert(flor.contInP2, 'Cross-page .rl-cont continuation marker did not render on page 2');
    pass('Florence by-question grouping & cross-page .rl-cont', `grouped(default/date/field), flat_date split OK, cont=${flor.contInP2} (n=${flor.bigGroupLen})`);

    // 8. Verified Chinese search & guardrails
    const zh = await cdp.eval(`(() => {
      const ids = q => { window.OEDataEarth.openSearch(q); return window.OEDataEarth.adapter.items.filter(window.OEDataEarth.adapter.makeMatcher(q) ? (x => window.OEDataEarth.adapter.makeMatcher(q)(x.text)) : (()=>false)).map(x => x.id); };
      const visIds = q => { window.OEDataEarth.openSearch(q); return [...document.querySelectorAll('[data-rec-hover]')].map(e => Number(e.dataset.recHover)); };
      return {
        q1: visIds('陆别站'),
        q2: visIds('陆别站 TCCON 观测'),
        q3: visIds('Rikubetsu'),
        q4: visIds('TCCON'),
        q5: visIds('OCO-2'),
        hokkaido: visIds('北海道'),
        mars: (() => { window.OEDataEarth.openSearch('ERA5 火星'); return window.OEDataEarth.getDebugState().visCount; })()
      };
    })()`);
    for (const k of ['q1', 'q2', 'q3', 'q4', 'q5']) assert(zh[k].includes(4205), `${k} missed 4205: ${JSON.stringify(zh[k])}`);
    assert(!zh.hokkaido.includes(8553), '北海道 must be decoupled from 8553');
    assert.equal(zh.mars, 0, 'ERA5 火星 must return 0 results');
    pass('Verified Chinese search & negative guardrails', '5 queries->4205, 北海道!=8553, ERA5 火星=0');

    // 8b. P1-1 Empty Submit Guard + P1-3 Hangzhou Temp/Precip + DataEarth Curated Task Switch + Reload Draft Recovery
    const p1Chk = await cdp.eval(`(() => {
      window.OEApp.enterLanding(false);
      let submits = 0;
      const ask = document.getElementById('ask');
      const onSub = () => submits++;
      ask.addEventListener('submit', onSub);
      const inp = document.getElementById('askInput'), send = document.getElementById('send');
      inp.value = 'ERA5'; inp.dispatchEvent(new Event('input', { bubbles: true }));
      send.click();
      const afterSubmit = { val: inp.value, disabled: send.disabled, submits, vis: window.OEDataEarth.getDebugState().visCount };
      const eraMatchEl = document.querySelector('[data-curated-match]');
      const eraMatchKind = eraMatchEl?.getAttribute('data-match-kind') || '';
      const eraHasPrimaryCta = !!eraMatchEl?.querySelector('.oe-primary');
      send.click();
      inp.focus();
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const afterSecondClick = { submits, vis: window.OEDataEarth.getDebugState().visCount };
      ask.removeEventListener('submit', onSub);

      // Hangzhou Temp + Precip (lists both Haina datasets with respective registered years, no auto intersection)
      window.OEDataEarth.openSearch('杭州 气温 降水');
      const hzText = document.getElementById('studyScroll')?.textContent || '';
      const hzHasBoth = hzText.includes('杭州市降水量分布') && hzText.includes('杭州市逐日近地表气温') && hzText.includes('2000–2018') && hzText.includes('2018–2020');

      // Curated task switch card when typing "跨境干旱" inside DataEarth (direct match -> strong CTA)
      window.OEDataEarth.openSearch('跨境干旱');
      const directEl = document.querySelector('[data-curated-match="1414"]');
      const directKind = directEl?.getAttribute('data-match-kind') || '';
      const switchBtn = document.querySelector('[data-cmd="openCuratedTask"][data-key="1414"]');
      const hasSwitch = !!switchBtn;
      switchBtn?.click();
      const switchedTask = window.OEApp.state.taskId;
      return { afterSubmit, afterSecondClick, eraMatchKind, eraHasPrimaryCta, hzHasBoth, directKind, hasSwitch, switchedTask };
    })()`);
    assert(p1Chk.afterSubmit.val === '' && p1Chk.afterSubmit.disabled === true && p1Chk.afterSubmit.submits === 1 && p1Chk.afterSecondClick.submits === 1, 'P1-1 empty submit/Enter guard failed: ' + JSON.stringify(p1Chk));
    assert(p1Chk.eraMatchKind === 'example' && !p1Chk.eraHasPrimaryCta, 'ERA5 task mention must be low-priority example, got: ' + JSON.stringify(p1Chk));
    assert(p1Chk.hzHasBoth, 'P1-3 Hangzhou temp+precip failed to list both datasets with years');
    assert(p1Chk.directKind === 'direct' && p1Chk.hasSwitch && p1Chk.switchedTask === '1414', 'P1-3 curated task switch failed: ' + JSON.stringify(p1Chk));

    // P0-10a: ?q=ERA5 -> search 台风山竹 -> draft -> reload -> MUST restore 台风山竹 (5) + draft (NOT ERA5 707!)
    await cdp.navigate(`${baseUrl}?q=ERA5`, 250);
    await cdp.eval(`(() => { window.OEDataEarth.handleSubmit('台风山竹', null); const i = document.getElementById('askInput'); i.value = '仅对台风山竹继续'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(120);
    await cdp.send('Page.reload', {});
    await cdp.waitLoad();
    await cdp.eval(`window.OEDataEarth?.ready`);
    await sleep(220);
    const p010a = await cdp.eval(`({ st: window.OEDataEarth.getDebugState(), val: document.getElementById('askInput')?.value, disabled: document.getElementById('send')?.disabled })`);
    assert(p010a.st.active && p010a.st.viewKind === 'search' && p010a.st.searchTerm === '台风山竹' && p010a.st.visCount === 5 && p010a.val === '仅对台风山竹继续' && !p010a.disabled, 'P0-10a reload mis-bound draft to ERA5: ' + JSON.stringify(p010a));

    // P0-10b: Landing (no query) -> search 台风山竹 -> draft -> reload -> MUST stay on 台风山竹 (NOT reset to Landing!)
    await cdp.navigate(baseUrl, 250);
    await cdp.eval(`(() => { window.OEDataEarth.handleSubmit('台风山竹', null); const i = document.getElementById('askInput'); i.value = '保留山竹草稿'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(120);
    await cdp.send('Page.reload', {});
    await cdp.waitLoad();
    await cdp.eval(`window.OEDataEarth?.ready`);
    await sleep(220);
    const p010b = await cdp.eval(`({ stage: document.body.dataset.stage, st: window.OEDataEarth.getDebugState(), val: document.getElementById('askInput')?.value })`);
    assert(p010b.stage === 'study' && p010b.st.active && p010b.st.searchTerm === '台风山竹' && p010b.st.visCount === 5 && p010b.val === '保留山竹草稿', 'P0-10b Landing->Study reload lost study context: ' + JSON.stringify(p010b));

    // P0-10c: ?de=mangkhut -> open #source -> check item -> draft -> reload -> preserves selection + canvas stack + draft; then carrySelected -> reload -> preserves carriedRefs + draft
    await cdp.navigate(`${baseUrl}?de=mangkhut`, 250);
    await cdp.eval(`(() => { document.querySelector('#source [data-cmd="toggleSources"]').click(); document.querySelector('#objectStage [data-pick]').click(); const i = document.getElementById('askInput'); i.value = '使用勾选项继续'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(120);
    await cdp.send('Page.reload', {});
    await cdp.waitLoad();
    await cdp.eval(`window.OEDataEarth?.ready`);
    await sleep(220);
    const p010c1 = await cdp.eval(`({ st: window.OEDataEarth.getDebugState(), sel: window.OEDataEarth.state.selectedIds.size, val: document.getElementById('askInput')?.value })`);
    assert(p010c1.sel === 1 && p010c1.st.objStack[0]?.view === 'sources' && p010c1.val === '使用勾选项继续', 'P0-10c1 reload lost selection/canvas stack: ' + JSON.stringify(p010c1));

    await cdp.eval(`(() => { document.querySelector('[data-cmd="carrySelected"]').click(); const i = document.getElementById('askInput'); i.value = '跟进这条引用'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(120);
    await cdp.send('Page.reload', {});
    await cdp.waitLoad();
    await cdp.eval(`window.OEDataEarth?.ready`);
    await sleep(220);
    const p010c2 = await cdp.eval(`({ st: window.OEDataEarth.getDebugState(), val: document.getElementById('askInput')?.value })`);
    assert(p010c2.st.carriedRefs.length === 1 && p010c2.val === '跟进这条引用', 'P0-10c2 reload lost carriedRefs: ' + JSON.stringify(p010c2));

    // P0-10d: Fresh link navigation must follow new URL cleanly without leaking old draft
    await cdp.navigate(`${baseUrl}?de=era5`, 250);
    const p010d = await cdp.eval(`({ st: window.OEDataEarth.getDebugState(), val: document.getElementById('askInput')?.value })`);
    assert(p010d.st.viewKind === 'arc' && p010d.st.visCount === 223 && p010d.val === '', 'P0-10d new link leaked old session/draft: ' + JSON.stringify(p010d));
    pass('P0-10 Reload restore + P1-1 Empty Enter + P1-3 Hangzhou/跨境干旱/ERA5 example', 'same-tab reload restores task/selection/refs/canvas/draft, new link clean, empty Enter blocked, ERA5=example, 跨境干旱=direct #1414');

    // P0-11: Transient 1st-attempt decompression failure -> retry recovers original ?q=ERA5 (707 hits)
    const p011Script = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const DS = window.DecompressionStream;
        window.__oeDecompressTries = 0;
        window.DecompressionStream = class extends DS {
          constructor(fmt) {
            window.__oeDecompressTries++;
            if (window.__oeDecompressTries === 1) throw new Error('temporary failure, first attempt only');
            super(fmt);
          }
        };
      })();`
    });
    await cdp.navigate(`${baseUrl}?q=ERA5&p011=1`, 200, { awaitDataReady: false });
    for (let i = 0; i < 40; i++) {
      const st = await cdp.eval(`window.OEDataEarth?.adapter?.loadState`);
      if (st === 'error') break;
      await sleep(150);
    }
    await sleep(450); // allow sibling 4 blobs to finish unpacking before retry
    const p011Err = await cdp.eval(`({ state: window.OEDataEarth.adapter.loadState, status: document.querySelector('[data-de-status]')?.dataset?.deStatus, tries: window.__oeDecompressTries })`);
    assert(p011Err.state === 'error' && p011Err.status === 'error', 'P0-11 did not enter error state on transient failure: ' + JSON.stringify(p011Err));
    await cdp.eval(`document.querySelector('[data-cmd="retrySnapshot"]').click()`);
    for (let i = 0; i < 60; i++) {
      const st = await cdp.eval(`window.OEDataEarth?.adapter?.loadState`);
      if (st === 'ready') break;
      await sleep(150);
    }
    await sleep(220);
    const p011Ok = await cdp.eval(`({ st: window.OEDataEarth.getDebugState(), tries: window.__oeDecompressTries })`);
    if (p011Script?.identifier) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: p011Script.identifier });
    assert(p011Ok.st.loadState === 'ready' && p011Ok.st.viewKind === 'search' && p011Ok.st.searchTerm === 'ERA5' && p011Ok.st.visCount === 707 && p011Ok.tries >= 10, 'P0-11 retry failed to recover ERA5 707: ' + JSON.stringify(p011Ok));
    pass('P0-11 Transient decompression failure & retry', `error->retry recovered ?q=ERA5 (vis=${p011Ok.st.visCount}, decompressCalls=${p011Ok.tries})`);

    // P0-12: Leaving to Landing (or switching A->B) during loading cancels stale pending route
    const p012Script = await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        const origJson = Response.prototype.json;
        Response.prototype.json = async function(...args) {
          const v = await origJson.apply(this, args);
          if (v && Array.isArray(v.records) && v.records.length === 21726) {
            await new Promise(r => { window.__oeReleaseFull = r; });
          }
          return v;
        };
      })();`
    });
    // 12a: Loading ?q=ERA5 -> click 返回全球 -> release full -> MUST remain on landing!
    await cdp.navigate(`${baseUrl}?q=ERA5&p012=a`, 120, { awaitDataReady: false });
    for (let i = 0; i < 60; i++) {
      if (await cdp.eval(`typeof window.__oeReleaseFull === 'function'`)) break;
      await sleep(120);
    }
    await cdp.eval(`document.querySelector('[data-cmd="home"]').click()`);
    await sleep(180);
    const p012Mid = await cdp.eval(`document.body.dataset.stage`);
    assert.equal(p012Mid, 'landing', 'P0-12a did not return to landing while loading');
    await cdp.eval(`window.__oeReleaseFull()`);
    await cdp.eval(`window.OEDataEarth?.ready`);
    await sleep(260);
    const p012End = await cdp.eval(`({ stage: document.body.dataset.stage, active: window.OEDataEarth.isActive() })`);
    assert(p012End.stage === 'landing' && !p012End.active, 'P0-12a stale pendingRoute hijacked landing after ready: ' + JSON.stringify(p012End));

    // 12b: Loading A (?q=ERA5) -> submit B (台风山竹) -> release full -> MUST display ONLY B (台风山竹, 5)!
    await cdp.navigate(`${baseUrl}?q=ERA5&p012=b`, 120, { awaitDataReady: false });
    for (let i = 0; i < 60; i++) {
      if (await cdp.eval(`typeof window.__oeReleaseFull === 'function'`)) break;
      await sleep(120);
    }
    await cdp.eval(`window.OEDataEarth.handleSubmit('台风山竹', null)`);
    await sleep(120);
    await cdp.eval(`window.__oeReleaseFull()`);
    await cdp.eval(`window.OEDataEarth?.ready`);
    await sleep(260);
    const p012b = await cdp.eval(`window.OEDataEarth.getDebugState()`);
    if (p012Script?.identifier) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: p012Script.identifier });
    assert(p012b.active && p012b.viewKind === 'search' && p012b.searchTerm === '台风山竹' && p012b.visCount === 5, 'P0-12b A->B during loading did not show only B: ' + JSON.stringify(p012b));
    pass('P0-12 Cancel stale pendingRoute during loading', 'return-to-landing stayed landing; A(ERA5)->B(台风山竹) rendered only B(5)');

    // 9. Catalog (117 ERA5 DOIs / 95 unmapped / year 2000) & storage isolation
    const cat = await cdp.eval(`(() => {
      window.OEDataEarth.openCatalog('ERA5');
      const { hits, mappedCnt } = window.OEDataEarth.adapter.getCatalogHits(window.OEDataEarth.state);
      const unmapped = hits.length - mappedCnt;
      const y2000 = hits.filter(c => c[2] === 2000).length;
      const yMin = hits.filter(c => c[2] > 0).reduce((m, c) => Math.min(m, c[2]), 9999);
      // Save first dataset into Study Set and check storage key prefix
      document.querySelector('[data-cmd="saveDataset"]')?.click();
      const keys = Object.keys(localStorage);
      return {
        total: hits.length, mapped: mappedCnt, unmapped, y2000, yMin,
        hasV21Key: keys.some(k => k.startsWith('oneearth/v2.1/')),
        hasV20Key: keys.some(k => k.startsWith('oneearth/v2.0/'))
      };
    })()`);
    assert(cat.total === 117 && cat.unmapped === 95, 'ERA5 catalog counts off: ' + JSON.stringify(cat));
    assert(cat.hasV21Key && !cat.hasV20Key, 'Storage isolation failed: ' + JSON.stringify(cat));
    pass('ERA5 Catalog & v2.1 storage isolation', `DOIs=${cat.total}, mapped=${cat.mapped}, unmapped=${cat.unmapped}, yMin=${cat.yMin}, isolated=true`);

    // 10. DataEarth <-> V2.0 Case 1414 <-> V2.0 Study <-> Landing interop
    const interop = await cdp.eval(`(() => {
      window.OEDataEarth.openScenario('mangkhut');
      const a = document.body.hasAttribute('data-de-active');
      window.OEApp.openTask('1414');
      const b = !document.body.hasAttribute('data-de-active') && window.OEApp.state.taskId === '1414';
      window.OEDataEarth.openScenario('alaska');
      const c = document.body.hasAttribute('data-de-active') && window.OEDataEarth.getDebugState().visCount === 16;
      window.OEApp.enterLanding(false);
      const d = !document.body.hasAttribute('data-de-active') && document.body.dataset.stage === 'landing';
      return { a, b, c, d };
    })()`);
    assert(interop.a && interop.b && interop.c && interop.d, 'Interop transition failed: ' + JSON.stringify(interop));
    pass('DataEarth <-> V2.0 1414 <-> Landing interop', '0 state leaks');

    // 10b. Haina Data Hub 446 Fusion + 05A Canvas + Access Filters
    const hainaChk = await cdp.eval(`(() => {
      const total = window.OEDataEarth.adapter.hainaList.length;
      window.OEDataEarth.openSearch('海纳数据枢纽');
      const allRows = document.querySelectorAll('.de-haina-card .rl-item').length;
      document.querySelector('[data-cmd="setHainaAccess"][data-key="Public"]')?.click();
      const openCount = window.OEDataEarth.adapter.searchHaina('海纳数据枢纽', { access: 'Public' }).length;
      document.querySelector('[data-cmd="setHainaAccess"][data-key=""]')?.click();
      document.querySelector('[data-cmd="openHaina"]')?.click();
      const portalHref = document.querySelector('#objectStage a[href*="cn.zero2x.org/data-hub"]')?.href || '';
      const sheetHead = document.querySelector('#objectStage .de-sheet-head b')?.textContent || '';
      return { total, allRows, openCount, portalHref, sheetHead };
    })()`);
    // D6: Real mouse click on saveHaina must toast "海纳实体数据" (NOT "论文依据")
    await cdp.realClick('#objectStage .de-sheet-head [data-cmd="saveHaina"]');
    const d6Toast = await cdp.eval(`document.getElementById('appNotice')?.textContent?.trim() || ''`);
    assert(d6Toast.includes('海纳实体数据') && !d6Toast.includes('论文依据'), 'D6 Haina save toast mismatch: ' + d6Toast);
    assert.equal(hainaChk.total, 446, 'Expected 446 Haina datasets, got ' + hainaChk.total);
    assert(hainaChk.allRows >= 20 && hainaChk.openCount > 0 && hainaChk.portalHref.includes('cn.zero2x.org/data-hub'), 'Haina fusion check failed: ' + JSON.stringify(hainaChk));
    pass('Haina Data Hub 446 fusion + D6 toast', `total=${hainaChk.total}, open=${hainaChk.openCount}, 05A sheet="${hainaChk.sheetHead}", toast="${d6Toast}"`);

    // 10c. 32 Paper-Linked Studies Unified Light DOM (?study=) + In-Place Multi-Turn Directory Follow-Up Q&A
    const firstStudyKey = await cdp.eval(`window.OEDataEarth.adapter.studies32[0].key`);
    await cdp.navigate(`${baseUrl}?study=${encodeURIComponent(firstStudyKey)}`, 350);
    const s32OpenChk = await cdp.eval(`(() => {
      const under = document.getElementById('atlas')?.previousElementSibling;
      return { opening: window.OEGlobe.getCamera().opening, underVis: under ? under.style.visibility : null };
    })()`);
    assert(s32OpenChk.opening === false && s32OpenChk.underVis === 'hidden', 'Deep-link ?study= left opening/under-canvas visible: ' + JSON.stringify(s32OpenChk));
    const s32Chk = await cdp.eval(`(() => {
      const res = document.getElementById('resources');
      const hasShadow = !!res?.shadowRoot;
      const items = res ? res.querySelectorAll('.rl-item').length : 0;
      const expected = window.OEApp.state.directory?.items?.length || 0;
      document.querySelector('#resources [data-cmd="openStudy32Item"]')?.click();
      const objOpen = !document.getElementById('objectStage')?.hidden;
      const accessChip = document.querySelector('[data-cmd="study32Draft"][data-key="这份资料如何申请访问？"]');
      const hasAccessChip = !!accessChip;
      // Draft protection: existing user draft must NOT be overwritten
      const inp = document.getElementById('askInput');
      inp.value = '保留草稿';
      accessChip?.click();
      const draftProtected = inp.value === '保留草稿';
      inp.value = '';
      accessChip?.click();
      const draftFilled = inp.value === '这份资料如何申请访问？';
      // Submit first turn via REAL Composer #send button, then 3 more in-place turns (coverage, count, out-of-scope)
      document.getElementById('send')?.click();
      window.OEDataEarth.handleSubmit('这份资料的网格覆盖范围如何？');
      window.OEDataEarth.handleSubmit('当前筛选有多少份资料？');
      window.OEDataEarth.handleSubmit('火星大气压是多少？');
      const turns = [...document.querySelectorAll('[data-study32-turn]')].map(el => ({
        q: el.querySelector('.st-q')?.textContent || '',
        a: el.querySelector('.st-a')?.textContent || '',
        hasGlobalFallback: !!el.querySelector('[data-cmd="runQuery"]')
      }));
      // Edit previous question button restores last question to input
      document.querySelector('[data-cmd="editStudy32Prev"]')?.click();
      const editedPrev = inp.value;
      inp.value = '';
      return {
        taskId: window.OEApp.state.taskId,
        viewKind: window.OEDataEarth.state.viewKind,
        deActive: document.body.hasAttribute('data-de-active'),
        hasShadow, items, expected, objOpen, hasAccessChip, draftProtected, draftFilled, turns, editedPrev
      };
    })()`);
    assert(s32Chk.taskId === 'catalog' && s32Chk.viewKind === 'study32' && s32Chk.deActive && !s32Chk.hasShadow && s32Chk.items === s32Chk.expected && s32Chk.items > 0 && s32Chk.objOpen, 'Unified Light DOM 32-study check failed: ' + JSON.stringify(s32Chk));
    assert(s32Chk.hasAccessChip && s32Chk.draftProtected && s32Chk.draftFilled, 'study32 follow-up chip or draft protection failed: ' + JSON.stringify(s32Chk));
    assert.equal(s32Chk.turns.length, 4, 'Expected 4 in-place study32 follow-up turns, got ' + s32Chk.turns.length);
    assert(s32Chk.turns[0].a.includes('向提供方核实'), 'Access follow-up answer mismatch: ' + s32Chk.turns[0].a);
    assert(s32Chk.turns[1].a.includes('网格') && s32Chk.turns[1].a.includes('无法确认实测覆盖'), 'Coverage follow-up answer mismatch: ' + s32Chk.turns[1].a);
    assert(s32Chk.turns[2].a.includes('份资料') && s32Chk.turns[2].a.includes('可定位'), 'Count follow-up answer mismatch: ' + s32Chk.turns[2].a);
    assert(s32Chk.turns[3].a.includes('离线目录没有足够的信息') && s32Chk.turns[3].hasGlobalFallback, 'Out-of-scope fallback mismatch: ' + JSON.stringify(s32Chk.turns[3]));
    assert.equal(s32Chk.editedPrev, '火星大气压是多少？', 'editStudy32Prev failed: ' + s32Chk.editedPrev);

    // D4 / D5 / D7 / D8: Real-mouse CDP regression checks on 20-item study32 (studies32[13])
    const forestKey = await cdp.eval(`window.OEDataEarth.adapter.studies32[13].key`);
    await cdp.navigate(`${baseUrl}?study=${encodeURIComponent(forestKey)}`, 350);
    // D4: Real click bottom-left "专题资料" button -> aria-pressed must toggle true -> false
    await cdp.realClick('#source [data-cmd="toggleSources"]');
    const d4Open = await cdp.eval(`({
      pressed: document.querySelector('#source [data-cmd="toggleSources"]')?.getAttribute('aria-pressed'),
      view: window.OEDataEarth.state.objStack.at(-1)?.view,
      rows: document.querySelectorAll('#objectStage .rc-item').length
    })`);
    assert(d4Open.pressed === 'true' && d4Open.view === 'study32-canvas' && d4Open.rows === 20, 'D4 study32 sources aria-pressed/canvas failed: ' + JSON.stringify(d4Open));
    await cdp.realClick('#source [data-cmd="toggleSources"]');
    const d4Closed = await cdp.eval(`document.querySelector('#source [data-cmd="toggleSources"]')?.getAttribute('aria-pressed')`);
    assert.equal(d4Closed, 'false', 'D4 study32 sources aria-pressed did not reset to false');
    // D5 / D7: Spatial tray brush & '+' menu brush must be disabled in study32 (0 global brush leak)
    await cdp.realClick('[data-de-tray="spatial"]');
    const d5TrayDisabled = await cdp.eval(`!!document.querySelector('#panel [data-cmd="brush"]')?.disabled`);
    await cdp.realClick('[data-de-tray="spatial"]');
    await cdp.realClick('#appAdd');
    const d7MenuDisabled = await cdp.eval(`!!document.querySelector('.app-add-menu [data-cmd="brush"]')?.disabled`);
    await cdp.realClick('#appAdd');
    assert(d5TrayDisabled && d7MenuDisabled, `D5/D7 brush must be disabled in study32: tray=${d5TrayDisabled}, menu=${d7MenuDisabled}`);
    // D8: Mobile 390x844 real click on "依据" tab in study32 -> must open 20-item study32-canvas (NOT 1,356 global sources!)
    await cdp.setViewport(390, 844, true, 1);
    await cdp.navigate(`${baseUrl}?study=${encodeURIComponent(forestKey)}`, 350);
    await cdp.realClick('#appMobViews button[data-mview="sources"]');
    const d8Mob = await cdp.eval(`({
      view: window.OEDataEarth.state.objStack.at(-1)?.view,
      title: document.querySelector('#objectStage .de-sheet-head b')?.textContent || '',
      rows: document.querySelectorAll('#objectStage .rc-item').length,
      tabLabel: document.getElementById('appMobSrc')?.textContent?.trim() || ''
    })`);
    assert(d8Mob.view === 'study32-canvas' && d8Mob.title.includes('专题资料清单') && d8Mob.rows === 20 && d8Mob.tabLabel === '依据', 'D8 mobile study32 依据 tab failed: ' + JSON.stringify(d8Mob));
    await cdp.setViewport(1440, 900, false, 1);
    pass('32 paper-linked studies in unified Light DOM + in-place Q&A + D4/D5/D7/D8 real-click', `${s32Chk.items} rows, 4 in-place turns, D4 pressed OK, D5/D7 brush disabled, D8 mobile 20-row study32-canvas OK`);

    // 11. 7 Breakpoints + Zoom levels (100% / 150% / 200% / 250%)
    await cdp.navigate(`${baseUrl}?de=alaska`, 350);
    const bps = [[1440, 900, false], [1024, 768, false], [900, 720, false], [781, 720, false], [390, 844, true], [320, 568, true], [690, 390, true]];
    for (const [w, h, mob] of bps) {
      await cdp.setViewport(w, h, mob, 1);
      const ov = await cdp.eval(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
      assert(ov.sw <= ov.iw + 1, `Horizontal overflow at ${w}x${h}: scrollWidth=${ov.sw} > innerWidth=${ov.iw}`);
    }
    for (const z of [1, 1.5, 2, 2.5]) {
      const ew = Math.round(1440 / z), eh = Math.round(900 / z);
      await cdp.setViewport(ew, eh, ew <= 780, 1);
      const ov = await cdp.eval(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
      assert(ov.sw <= ov.iw + 1, `Overflow at zoom ${z * 100}% (${ew}x${eh}): ${ov.sw} > ${ov.iw}`);
    }
    pass('7 breakpoints & 100-250% zoom', '0px horizontal overflow across all viewports');

    assert.equal(cdp.errors.length, 0, 'Console/page errors detected: ' + cdp.errors.join(' | '));
    console.log(`\nPASS · verify-dataearth (${FULL_FILE ? 'full-snapshot' : (SINGLE ? 'single' : 'folder')}) — ${results.length}/${results.length} checks, 0 console errors`);
  } finally {
    cdp.close();
    try { proc.kill('SIGKILL'); } catch {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 }); } catch {}
  }
})().catch(err => {
  console.error('FAIL · verify-dataearth:', err);
  process.exit(1);
});
