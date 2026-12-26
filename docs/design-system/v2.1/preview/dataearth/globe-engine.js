/* OneEarth V2.1 · Unified GeoView DataEarth Overlay & Landing Engine (window.OEDataEarthGlobe)
 * Engine-agnostic upper GeoView layer built on window.OEGlobe primitives (project / unproject / setHeatLayer):
 *   - Single authoritative H3 R2 heat grid (EarthNano 2,477 cells + Haina Data Hub 830 cells) via OEGlobe.setHeatLayer
 *   - Landing Mode: lightweight teal shared-DOI background arcs + rotating golden multi-material network
 *     + GeoView · Callout (#goldCallout, zero mouse move, ~7.5s rotation, 8-dir avoidance, never steals focus)
 *     + unified #grid-card.is-de hover (EarthNano DOIs + Haina Data Hub counts + teal/gold arc previews)
 *   - DataEarth Study Mode: focused cell highlights (incl. 32 paper-linked studies & Haina datasets),
 *     golden multi-material network / teal shared-DOI arcs with 2D capsule collision avoidance + leader lines,
 *     amber dashed study bbox + teal dotted catalog bbox, and context-scoped box-select brush.
 */
(() => {
  'use strict';

  const rad = Math.PI / 180;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));

  function toVector(lat, lon) {
    const p = Math.cos(lat * rad);
    return [p * Math.cos(lon * rad), p * Math.sin(lon * rad), Math.sin(lat * rad)];
  }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function slerp(a, b, t) {
    const d = clamp(dot(a, b), -1, 1), th = Math.acos(d);
    if (th < 1e-4) return a;
    const s = Math.sin(th), w1 = Math.sin((1 - t) * th) / s, w2 = Math.sin(t * th) / s;
    return [a[0] * w1 + b[0] * w2, a[1] * w1 + b[1] * w2, a[2] * w1 + b[2] * w2];
  }
  function vecToLonLat(v) {
    const n = Math.hypot(v[0], v[1], v[2]) || 1;
    return [Math.atan2(v[1] / n, v[0] / n) / rad, Math.asin(clamp(v[2] / n, -1, 1)) / rad];
  }
  function rectOverlapArea(a, b) {
    const ox = Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l));
    const oy = Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
    return ox * oy;
  }
  function distPointToSeg(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-6) return Math.hypot(px - ax, py - ay);
    const t = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function createGlobeLayer({ adapter, onOpenGold, onOpenCell, onOpenDoiArc, onBrushDone, getState, getContextBase, getVisible, getFocusCellIds }) {
    const stage = document.getElementById('stage');
    const atlas = document.getElementById('atlas');
    const overlay = document.getElementById('deOverlay');
    const callout = document.getElementById('goldCallout');
    const deCard = document.getElementById('grid-card');
    const brushBanner = document.getElementById('deBrushBanner');
    const desk = document.getElementById('desk');
    const askInput = document.getElementById('askInput');
    if (!stage || !atlas || !overlay) return null;
    const g = overlay.getContext('2d');
    if (!g) return null;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const embeddedNarrow = window.parent !== window && window.innerWidth < 780;

    // Resolve Canvas 2D colors strictly from official OneEarth CSS tokens
    const rootStyle = getComputedStyle(document.documentElement);
    const tok = (name, fallback) => rootStyle.getPropertyValue(name).trim() || fallback;
    const CLR = {
      ink: tok('--oe-ink', 'rgb(19 51 84)'),
      paper: tok('--oe-paper', 'rgb(255 255 255)'),
      primary: tok('--oe-primary', 'rgb(8 115 118)'),
      focus: tok('--oe-focus', 'rgb(18 111 145)'),
      gold: tok('--oe-gold', 'rgb(214 138 47)'),
      arc: tok('--oe-arc', 'rgb(196 130 54)'),
      covFallback: tok('--oe-coverage-3', 'rgb(95 192 162)')
    };

    // Build H3 R2 cell table fusing EarthNano tier1 + Haina Data Hub 446 physical holdings
    const allCellIds = window.h3 ? window.h3.getRes0Cells().flatMap(id => window.h3.cellToChildren(id, 2)) : [];
    const byId = new Map();
    const byIndex = [];
    const populated = [];

    for (let i = 0; i < allCellIds.length; i++) {
      const id = allCellIds[i];
      const [lat, lon] = window.h3.cellToLatLng(id);
      const hainaEntries = adapter.hainaByCell?.get(id) || [];
      const cell = {
        idx: i, id, lat, lon, center: toVector(lat, lon),
        I: 0, band: -1, dois: 0, papers: 0, recs: 0,
        baseI: 0, baseDois: 0, basePapers: 0, baseRecs: 0,
        hainaCount: hainaEntries.length,
        label: '', yArr: [], bboxDois: 0
      };
      byId.set(id, cell);
      byIndex.push(cell);
    }
    for (const row of adapter.tier1.cells || []) {
      const c = byIndex[row[0]];
      if (!c) continue;
      c.baseI = row[1]; c.baseDois = row[2]; c.basePapers = row[3]; c.baseRecs = row[4];
      c.label = row[9] || ''; c.yArr = row[10] || [];
      c.I = c.baseI; c.dois = c.baseDois; c.papers = c.basePapers; c.recs = c.baseRecs;
      c.band = adapter.bandForIntensity(c.I);
      populated.push(c);
    }
    // Include Haina-only cells with a quiet low band so all 830 Haina cells stay discoverable on the globe
    for (const c of byIndex) {
      if (c.band < 0 && c.hainaCount > 0) {
        c.band = Math.min(18, 2 + Math.round(Math.log1p(c.hainaCount) * 4));
        populated.push(c);
      }
    }
    for (const [idx, cnt] of adapter.tier1.bboxLayer || []) {
      if (byIndex[idx]) byIndex[idx].bboxDois = cnt;
    }

    // Build cross-cell golden multi-material question groups & lightweight teal shared-DOI background arcs
    let crossCellGoldGroups = [];
    let sharedDoiArcs = [];

    function rebuildGoldGroups() {
      const out = [];
      for (const [qk, recs] of adapter.qMap.entries()) {
        const uniqCells = [...new Set(recs.map(r => r.grid).filter(Boolean))];
        const uniqDois = new Set(recs.map(r => r.doi));
        if (uniqCells.length < 2 || uniqDois.size < 2) continue;
        const cells = uniqCells.map(id => byId.get(id)).filter(Boolean);
        if (cells.length < 2) continue;
        const verified = !!adapter.VERIFIED_Q_TITLES[qk];
        let sx = 0, sy = 0, sz = 0;
        for (const c of cells) { sx += c.center[0]; sy += c.center[1]; sz += c.center[2]; }
        const n = Math.hypot(sx, sy, sz) || 1;
        out.push({
          qk, recs, cells, doisCount: uniqDois.size, verified,
          title: adapter.summarizeQuestionZh(recs[0]).text,
          center: [sx / n, sy / n, sz / n],
          leadId: recs[0].id
        });
      }
      out.sort((a, b) => Number(b.verified) - Number(a.verified) || b.doisCount - a.doisCount || a.leadId - b.leadId);
      crossCellGoldGroups = out;

      // Build calm cross-cell shared-DOI pairs for Landing lightweight teal background arcs
      const teal = [];
      for (const [doi, recs] of adapter.doiMap.entries()) {
        const byPaper = new Map();
        for (const r of recs) { if (r.grid && !byPaper.has(r.p)) byPaper.set(r.p, r); }
        const reps = [...byPaper.values()];
        if (reps.length < 2) continue;
        // Pick one clean cross-cell pair with moderate angular separation (not too tiny, not antipodal)
        let bestPair = null, bestScore = -1;
        const limit = Math.min(reps.length, 14);
        for (let i = 0; i < limit; i++) {
          const cA = byId.get(reps[i].grid);
          if (!cA) continue;
          for (let j = i + 1; j < limit; j++) {
            if (reps[i].grid === reps[j].grid) continue;
            const cB = byId.get(reps[j].grid);
            if (!cB) continue;
            const cosAng = dot(cA.center, cB.center);
            if (cosAng < 0.15 || cosAng > 0.96) continue;
            const vBonus = (adapter.VERIFIED_RECS[reps[i].id] ? 3 : 0) + (adapter.VERIFIED_RECS[reps[j].id] ? 3 : 0);
            const sepScore = 1 - Math.abs(cosAng - 0.65);
            const score = vBonus + sepScore + Math.min(2, reps.length * 0.15);
            if (score > bestScore) { bestScore = score; bestPair = { doi, recA: reps[i], recB: reps[j], cA, cB, paperCount: reps.length, title: adapter.shortDatasetTitle(reps[i]), score }; }
          }
        }
        if (bestPair) teal.push(bestPair);
      }
      teal.sort((a, b) => b.score - a.score || b.paperCount - a.paperCount);
      sharedDoiArcs = teal.slice(0, 64);
    }
    rebuildGoldGroups();

    // Push single authoritative H3 R2 heat bands to OEGlobe base engine
    function pushHeatBands(focusIds = null, visible = true) {
      const bands = new Map();
      for (const c of populated) {
        if (c.band >= 0) bands.set(c.id, c.band);
      }
      window.OEGlobe?.setHeatLayer?.({ visible, bands, focusIds, dimAlpha: 0.28 });
    }
    pushHeatBands(null, true);

    // Landing Callout & Hover State
    const ROTATE_MS = 7500;
    let landingState = { qk: null, startedAt: 0, idx: 0 };
    let calloutHovered = false;
    let calloutFocused = false;
    let calloutVisible = false;
    let calloutText = '';
    let calloutQk = '';
    let activeStudyActive = false;
    let brushing = false;
    let brushStart = null;
    let lastCam = null;
    let landingGoldHit = null;
    let landingTealHits = [];
    let landingPreview = null; // { cellIds: Set, query, recCount, gridCount, hainaCount, loading }
    let hoveredLandingArc = null;

    function recomputeYearBands() {
      const st = getState();
      for (const c of populated) {
        if (st.spatialMode === 'bbox') {
          c.band = adapter.bandForBboxCount(c.bboxDois);
          continue;
        }
        if (st.year === 2026 && !st.singleYear) {
          c.I = c.baseI; c.dois = c.baseDois; c.papers = c.basePapers; c.recs = c.baseRecs;
        } else {
          const yIdx = clamp(st.year - 2000, 0, 26);
          const arr = c.yArr || [];
          let I = 0, dois = 0;
          if (st.singleYear) {
            const slot = arr.find(v => v[0] === yIdx);
            if (slot) { I = slot[1]; dois = slot[2]; }
          } else {
            for (const v of arr) { if (v[0] <= yIdx) { I += v[1]; dois += v[2]; } }
          }
          c.I = I; c.dois = dois;
        }
        c.band = c.I > 0
          ? adapter.bandForIntensity(c.I)
          : (c.hainaCount > 0 && st.year === 2026 && !st.singleYear ? Math.min(18, 2 + Math.round(Math.log1p(c.hainaCount) * 4)) : -1);
      }
      syncHeatLayer();
    }

    function syncHeatLayer() {
      if (!activeStudyActive) {
        pushHeatBands(null, true);
        return;
      }
      const st = getState();
      const focusIds = typeof getFocusCellIds === 'function' ? getFocusCellIds() : null;
      pushHeatBands(focusIds, st.showLayer !== false);
    }

    function hideCallout() {
      if (!callout) return;
      calloutVisible = false;
      callout.classList.remove('visible');
      callout.hidden = true;
      callout.setAttribute('aria-hidden', 'true');
      callout.tabIndex = -1;
    }

    function hideDeCard() {
      if (!deCard || !deCard.classList.contains('is-de')) return;
      deCard.className = 'grid-card';
      deCard.style.transform = '';
      deCard.setAttribute('aria-hidden', 'true');
    }

    function placeDeCardAt(tx, ty) {
      if (!deCard) return;
      const sBox = stage.getBoundingClientRect();
      const cw = deCard.offsetWidth || 280, ch = deCard.offsetHeight || 110;
      const x = clamp(tx, 10, Math.max(10, sBox.width - cw - 10));
      const y = clamp(ty, 10, Math.max(10, sBox.height - ch - 10));
      deCard.style.transform = '';
      deCard.style.left = `${Math.round(x)}px`;
      deCard.style.top = `${Math.round(y)}px`;
    }

    function showGoldDetailCard(group, anchorPt = null) {
      if (!deCard || !group) return;
      deCard.className = 'grid-card is-de visible is-arc-gold';
      deCard.setAttribute('aria-hidden', 'false');
      deCard.innerHTML = `
        <b>同一研究问题 · 多资料组合</b>
        <div class="gc-note">${adapter.esc(group.title)}</div>
        <div class="gc-row"><span>${group.doisCount} 个 DOI · ${group.cells.length} 个研究区中心网格</span></div>
        <div class="gc-hint">点击查看该问题的完整资料与地图 →</div>`;
      if (anchorPt) {
        placeDeCardAt(anchorPt.x + 14, anchorPt.y - 24);
      } else if (callout) {
        const sBox = stage.getBoundingClientRect();
        const cBox = callout.getBoundingClientRect();
        const ch = deCard.offsetHeight || 110;
        const relL = cBox.left - sBox.left, relT = cBox.top - sBox.top, relB = cBox.bottom - sBox.top;
        const ty = (relB + 8 + ch > sBox.height - 12) ? Math.max(10, relT - ch - 8) : relB + 8;
        placeDeCardAt(relL, ty);
      }
    }

    function showTealArcCard(arc, pt) {
      if (!deCard || !arc) return;
      const rA = adapter.extractRegionPeriodZh(arc.recA).region;
      const rB = adapter.extractRegionPeriodZh(arc.recB).region;
      const h = adapter.hainaByDoi?.get(adapter.clean(arc.doi));
      deCard.className = 'grid-card is-de visible is-arc-doi';
      deCard.setAttribute('aria-hidden', 'false');
      deCard.innerHTML = `
        <b>跨区共用同一数据产品</b>
        <div class="gc-note">${adapter.esc(arc.title)}</div>
        <div class="gc-row"><span>${adapter.esc(rA)} ↔ ${adapter.esc(rB)} · ${arc.paperCount} 篇论文共用${h ? ' · 海纳数据枢纽' : ''}</span></div>
        <div class="gc-hint">点击进入双端对照与原文依据 →</div>`;
      placeDeCardAt(pt.x + 14, pt.y - 24);
    }

    function pickLandingGroup(cam, now) {
      if (!crossCellGoldGroups.length) return null;
      const camVec = toVector(cam.lat, cam.lon);
      const visible = crossCellGoldGroups.filter(gr => gr.cells.filter(c => dot(c.center, camVec) > 0.14).length >= 2);
      if (!visible.length) return null;

      const verifiedVis = visible.filter(v => v.verified);
      const pool = verifiedVis.length >= 2 ? verifiedVis : visible;
      const cur = pool.find(v => v.qk === landingState.qk);
      if (cur && (calloutHovered || calloutFocused || reducedMotion.matches || (now - landingState.startedAt) < ROTATE_MS)) {
        return cur;
      }
      if (cur && pool.length > 1) {
        const idx = pool.indexOf(cur);
        const next = pool[(idx + 1) % pool.length];
        landingState = { qk: next.qk, startedAt: now, idx: (idx + 1) % pool.length };
        return next;
      }
      const first = pool[0];
      landingState = { qk: first.qk, startedAt: now, idx: 0 };
      return first;
    }

    // Engine-agnostic projection helper (calls OEGlobe.project directly — ready for Cesium!)
    function projectPoint(cam, lon, lat) {
      if (typeof cam.project === 'function') return cam.project(lon, lat);
      const camVec = toVector(cam.lat, cam.lon);
      if (dot(toVector(lat, lon), camVec) < -0.02) return null;
      const pt = cam.projection?.([lon, lat]);
      return pt ? [pt[0], pt[1]] : null;
    }

    function drawArc(ctx2, cam, cA, cB, { stroke, width = 2, alpha = 1, dash = null, lift = 0.08, glow = null, outPts = null }) {
      const steps = 26;
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const v = slerp(cA.center, cB.center, t);
        const [lon, lat] = vecToLonLat(v);
        const p = projectPoint(cam, lon, lat);
        if (!p) continue;
        const elev = Math.sin(Math.PI * t) * lift * cam.radius * cam.camZoom;
        const dx = p[0] - cam.cx, dy = p[1] - cam.cy;
        const d = Math.hypot(dx, dy) || 1;
        pts.push([p[0] + (dx / d) * elev, p[1] + (dy / d) * elev]);
      }
      if (pts.length < 2) return null;
      if (outPts) outPts.push(pts);
      ctx2.save();
      ctx2.globalAlpha = alpha;
      ctx2.lineCap = 'round'; ctx2.lineJoin = 'round';
      if (glow) {
        ctx2.strokeStyle = glow; ctx2.lineWidth = width + 3.5;
        ctx2.beginPath(); pts.forEach((p, i) => (i ? ctx2.lineTo(p[0], p[1]) : ctx2.moveTo(p[0], p[1]))); ctx2.stroke();
      }
      ctx2.strokeStyle = stroke; ctx2.lineWidth = width;
      if (dash) ctx2.setLineDash(dash);
      ctx2.beginPath(); pts.forEach((p, i) => (i ? ctx2.lineTo(p[0], p[1]) : ctx2.moveTo(p[0], p[1]))); ctx2.stroke();
      ctx2.restore();
      return pts[Math.floor(pts.length / 2)];
    }

    function placeLandingCallout(cam, group, anchors) {
      if (!callout || !group) { hideCallout(); return; }
      if (calloutText !== group.title || calloutQk !== group.qk) {
        calloutText = group.title;
        calloutQk = group.qk;
        callout.dataset.qk = group.qk;
        callout.dataset.leadId = String(group.leadId);
        callout.innerHTML = `<span class="gc-dot" aria-hidden="true"></span><span class="gc-q">${adapter.esc(group.title)}</span>`;
      }
      callout.hidden = false;
      callout.setAttribute('aria-hidden', 'false');
      callout.tabIndex = 0;

      const sBox = stage.getBoundingClientRect();
      const dBox = desk ? desk.getBoundingClientRect() : null;
      const cw = callout.offsetWidth || 260;
      const ch = callout.offsetHeight || 50;
      const ax = anchors.mid ? anchors.mid[0] : cam.cx;
      const ay = anchors.mid ? anchors.mid[1] : cam.cy - 40;

      const deskLocal = dBox && dBox.width > 0 ? {
        l: dBox.left - sBox.left - 8, t: dBox.top - sBox.top - 8,
        r: dBox.right - sBox.left + 8, b: dBox.bottom - sBox.top + 8
      } : null;

      const obstacles = (anchors.pts || []).map(p => ({ l: p[0] - 18, t: p[1] - 18, r: p[0] + 18, b: p[1] + 18 }));
      const dirs = [
        [0, -ch - 18], [0, 20], [-cw - 16, -ch / 2], [18, -ch / 2],
        [-cw * 0.75, -ch - 16], [cw * 0.15, -ch - 16], [-cw * 0.75, 18], [cw * 0.15, 18]
      ];
      let best = { x: clamp(ax - cw / 2, 10, Math.max(10, cam.width - cw - 10)), y: clamp(ay - ch - 18, 12, Math.max(12, cam.height - ch - 12)), score: Infinity };
      for (const [dx, dy] of dirs) {
        const x = clamp(ax + dx - (dx === 0 ? cw / 2 : 0), 10, Math.max(10, cam.width - cw - 10));
        const y = clamp(ay + dy, 12, Math.max(12, cam.height - ch - 12));
        const box = { l: x, t: y, r: x + cw, b: y + ch };
        let pen = 0;
        if (deskLocal) pen += rectOverlapArea(box, deskLocal) * 100;
        for (const ob of obstacles) pen += rectOverlapArea(box, ob) * 12;
        if (dy < 0) pen -= 40;
        if (pen < best.score) best = { x, y, score: pen };
      }
      callout.style.transform = `translate3d(${Math.round(best.x)}px,${Math.round(best.y)}px,0)`;
      callout.classList.add('visible');
      calloutVisible = true;
      if (calloutHovered || calloutFocused) showGoldDetailCard(group);
    }

    function drawBboxOnGlobe(ctx2, cam, bbox, { stroke, fill, dash, label, placedLabels }) {
      if (!Array.isArray(bbox) || bbox.length !== 4 || !window.geo || !cam.projection) return;
      const [w, s, e, n] = bbox;
      const coords = [[w, s], [e, s], [e, n], [w, n], [w, s]];
      const ring = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [coords] } };
      if (window.geo.geoArea(ring) > 2 * Math.PI) coords.reverse();
      const path = new Path2D();
      window.geo.geoPath(cam.projection, path)(ring);
      ctx2.save();
      ctx2.fillStyle = fill; ctx2.fill(path);
      ctx2.strokeStyle = 'rgba(255,255,255,0.88)'; ctx2.lineWidth = 3; ctx2.stroke(path);
      ctx2.strokeStyle = stroke; ctx2.lineWidth = 1.65;
      if (dash) ctx2.setLineDash(dash);
      ctx2.stroke(path);
      ctx2.restore();
      if (label) {
        const topPt = projectPoint(cam, (w + e) / 2, n);
        if (topPt) {
          ctx2.save();
          ctx2.font = '600 12px Inter, "Noto Sans SC", sans-serif';
          const tw = ctx2.measureText(label).width + 12;
          const th = 20;
          let lx = clamp(topPt[0] - tw / 2, 8, Math.max(8, cam.width - tw - 8));
          let ly = clamp(topPt[1] - th - 6, 8, Math.max(8, cam.height - th - 8));
          for (const shift of [0, 26, -24, 48, -46]) {
            const cy = clamp(ly + shift, 8, Math.max(8, cam.height - th - 8));
            const box = { l: lx, t: cy, r: lx + tw, b: cy + th };
            if (!placedLabels.some(p => rectOverlapArea(box, p) > 0)) { ly = cy; placedLabels.push(box); break; }
          }
          ctx2.lineWidth = 3.5; ctx2.strokeStyle = CLR.paper; ctx2.fillStyle = stroke;
          ctx2.textBaseline = 'middle'; ctx2.textAlign = 'center';
          ctx2.strokeText(label, lx + tw / 2, ly + th / 2);
          ctx2.fillText(label, lx + tw / 2, ly + th / 2);
          ctx2.restore();
        }
      }
    }

    function drawCapsulesWithAvoidance(ctx2, cam, nodes, placedLabels) {
      ctx2.save();
      ctx2.font = '600 12px Inter, "Noto Sans SC", sans-serif';
      for (const nd of nodes) {
        const p = projectPoint(cam, nd.lon, nd.lat);
        if (!p) continue;
        ctx2.beginPath(); ctx2.arc(p[0], p[1], nd.isSingle ? 8 : 5.5, 0, Math.PI * 2);
        ctx2.fillStyle = nd.color; ctx2.fill();
        ctx2.lineWidth = 2; ctx2.strokeStyle = CLR.paper; ctx2.stroke();

        const tw = ctx2.measureText(nd.label).width + 16;
        const th = 22;
        const offsets = [
          [0, -26], [tw * 0.55 + 10, -14], [-tw * 0.55 - 10, -14],
          [0, 24], [tw * 0.55 + 10, 18], [-tw * 0.55 - 10, 18],
          [0, -50], [tw * 0.75 + 14, -36], [-tw * 0.75 - 14, -36], [0, 48]
        ];
        let best = { x: clamp(p[0] - tw / 2, 8, cam.width - tw - 8), y: clamp(p[1] - 26 - th / 2, 8, cam.height - th - 8), moved: false };
        for (const [ox, oy] of offsets) {
          const x = clamp(p[0] + ox - tw / 2, 8, Math.max(8, cam.width - tw - 8));
          const y = clamp(p[1] + oy - th / 2, 8, Math.max(8, cam.height - th - 8));
          const box = { l: x - 2, t: y - 2, r: x + tw + 2, b: y + th + 2 };
          if (!placedLabels.some(b => rectOverlapArea(box, b) > 0)) {
            best = { x, y, moved: Math.hypot(x + tw / 2 - p[0], y + th / 2 - p[1]) > 22 };
            placedLabels.push(box);
            break;
          }
        }
        if (best.moved) {
          ctx2.beginPath(); ctx2.moveTo(p[0], p[1]); ctx2.lineTo(best.x + tw / 2, best.y + th / 2);
          ctx2.strokeStyle = nd.color; ctx2.lineWidth = 1.2; ctx2.stroke();
        }
        ctx2.fillStyle = 'rgba(255,255,255,0.96)';
        ctx2.strokeStyle = nd.color; ctx2.lineWidth = 1.4;
        ctx2.beginPath(); ctx2.roundRect(best.x, best.y, tw, th, 11); ctx2.fill(); ctx2.stroke();
        ctx2.fillStyle = CLR.ink; ctx2.textAlign = 'center'; ctx2.textBaseline = 'middle';
        ctx2.fillText(nd.label, best.x + tw / 2, best.y + th / 2 + 0.5);
      }
      ctx2.restore();
    }

    function onDraw(rawCam) {
      const cam = { ...rawCam, lon: rawCam.lon ?? rawCam.view?.lon ?? 0, lat: rawCam.lat ?? rawCam.view?.lat ?? 0 };
      lastCam = cam;
      const dpr = cam.pixelRatio || 1;
      const wPx = Math.round(cam.width * dpr), hPx = Math.round(cam.height * dpr);
      if (overlay.width !== wPx || overlay.height !== hPx) { overlay.width = wPx; overlay.height = hPx; }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, cam.width, cam.height);
      landingTealHits = [];

      const stageMode = document.body.dataset.stage;
      const hasOpenModal = !!document.querySelector('dialog[open]');
      const isTyping = !!(askInput && askInput.value.trim());

      // === MODE 1: UNIFIED LANDING (Lightweight Teal Shared-DOI Background Arcs + Golden Multi-Material Network & Callout) ===
      if (stageMode === 'landing' && !activeStudyActive) {
        landingGoldHit = null;
        if (embeddedNarrow || cam.opening || cam.dragging || hasOpenModal || isTyping || cam.studyOverlay || cam.camZoom > 1.15) {
          hideCallout();
          if (isTyping && landingPreview && !cam.dragging && !hasOpenModal) {
            // Draw crisp highlight rings on matching front-hemisphere cells during Landing live preview
            if (landingPreview.cellIds?.size) {
              const camVec = toVector(cam.lat, cam.lon);
              g.save();
              for (const cid of landingPreview.cellIds) {
                const c = byId.get(cid);
                if (!c || dot(c.center, camVec) < 0.08) continue;
                const pt = projectPoint(cam, c.lon, c.lat);
                if (!pt) continue;
                g.beginPath();
                g.arc(pt[0], pt[1], 3.4, 0, Math.PI * 2);
                g.fillStyle = CLR.primary;
                g.fill();
                g.lineWidth = 1.2;
                g.strokeStyle = CLR.paper;
                g.stroke();
              }
              g.restore();
            }
            return;
          }
          if (!calloutHovered) hideDeCard();
          return;
        }
        const now = performance.now();
        const camVec = toVector(cam.lat, cam.lon);
        const grp = pickLandingGroup(cam, now);
        const goldCellIds = new Set((grp?.cells || []).map(c => c.id));

        // 1a. Lightweight teal shared-DOI background arcs (max 5 well-spaced front-hemisphere arcs)
        const usedTealCells = new Set();
        let tealDrawn = 0;
        for (const arc of sharedDoiArcs) {
          if (tealDrawn >= 5) break;
          if (goldCellIds.has(arc.cA.id) || goldCellIds.has(arc.cB.id)) continue;
          if (usedTealCells.has(arc.cA.id) || usedTealCells.has(arc.cB.id)) continue;
          if (dot(arc.cA.center, camVec) < 0.22 || dot(arc.cB.center, camVec) < 0.22) continue;
          const isHot = hoveredLandingArc?.kind === 'teal' && hoveredLandingArc.arc.doi === arc.doi;
          const ptsOut = [];
          const mid = drawArc(g, cam, arc.cA, arc.cB, {
            stroke: CLR.primary,
            width: isHot ? 2.2 : 1.3,
            alpha: isHot ? 0.94 : 0.36,
            lift: 0.068,
            glow: isHot ? 'rgba(8,115,118,0.22)' : 'rgba(255,255,255,0.62)',
            outPts: ptsOut
          });
          if (mid && ptsOut.length) {
            for (const c of [arc.cA, arc.cB]) {
              const ep = projectPoint(cam, c.lon, c.lat);
              if (ep) {
                g.save();
                g.globalAlpha = isHot ? 0.95 : 0.55;
                g.beginPath(); g.arc(ep[0], ep[1], isHot ? 4 : 2.6, 0, Math.PI * 2);
                g.fillStyle = CLR.primary; g.fill();
                g.lineWidth = 1.4; g.strokeStyle = CLR.paper; g.stroke();
                g.restore();
              }
            }
            landingTealHits.push({ arc, polylines: ptsOut });
            usedTealCells.add(arc.cA.id); usedTealCells.add(arc.cB.id);
            tealDrawn++;
          }
        }

        // 1b. Foreground rotating golden multi-material network + #goldCallout
        if (!grp) { hideCallout(); return; }
        const visCells = grp.cells.filter(c => dot(c.center, camVec) > 0.12);
        if (visCells.length < 2) { hideCallout(); return; }

        const hub = visCells[0];
        let bestMid = null;
        const pts = [];
        const arcPolylines = [];
        for (const c of visCells) {
          const p = projectPoint(cam, c.lon, c.lat);
          if (p) pts.push(p);
        }
        const goldHot = calloutHovered || calloutFocused || hoveredLandingArc?.kind === 'gold';
        for (let i = 1; i < visCells.length; i++) {
          const mid = drawArc(g, cam, hub, visCells[i], {
            stroke: CLR.arc, width: goldHot ? 2.7 : 2.3, alpha: 0.98, lift: 0.088,
            glow: 'rgba(214,138,47,0.28)', outPts: arcPolylines
          });
          if (mid && !bestMid) bestMid = mid;
        }
        for (const p of pts) {
          g.save();
          g.beginPath(); g.arc(p[0], p[1], goldHot ? 5.6 : 5, 0, Math.PI * 2);
          g.fillStyle = CLR.gold; g.fill();
          g.lineWidth = 2; g.strokeStyle = CLR.paper; g.stroke();
          g.restore();
        }
        landingGoldHit = { group: grp, pts, arcPolylines };
        placeLandingCallout(cam, grp, { mid: bestMid || pts[0], pts });
        return;
      }

      // Not landing: hide landing callout immediately
      landingGoldHit = null;
      hoveredLandingArc = null;
      hideCallout();

      // === MODE 2: DATARARTH STUDY MODE (Focus Overlays Only — Heat Grid Rendered Once by OEGlobe Base!) ===
      if (!activeStudyActive || stageMode !== 'study') return;

      const st = getState();
      const vis = getVisible();
      const placedLabels = [];

      // 1. Active Arc / Golden Network overlays
      if (st.viewKind === 'arc' && st.activeArc && vis.length > 0) {
        const arc = st.activeArc;
        if (arc.kind === 'joint') {
          const cellGroups = [];
          const seen = new Map();
          for (const r of vis) {
            if (!seen.has(r.grid)) {
              const cell = byId.get(r.grid);
              if (cell) { const entry = { cell, recs: [] }; seen.set(r.grid, entry); cellGroups.push(entry); }
            }
            seen.get(r.grid)?.recs.push(r);
          }
          if (cellGroups.length > 1) {
            const hub = cellGroups[0].cell;
            for (let i = 1; i < cellGroups.length; i++) {
              drawArc(g, cam, hub, cellGroups[i].cell, {
                stroke: CLR.arc, width: 2.5, lift: 0.08, glow: 'rgba(214,138,47,0.25)'
              });
            }
          }
          const nodes = cellGroups.map(({ cell, recs }, idx) => ({
            lon: cell.lon, lat: cell.lat,
            label: cellGroups.length === 1 ? `同格 · ${recs.length}份` : `${String.fromCharCode(65 + idx)} · ${recs.length}份`,
            color: CLR.gold, isSingle: cellGroups.length === 1
          }));
          drawCapsulesWithAvoidance(g, cam, nodes, placedLabels);
        } else if (arc.kind === 'doi') {
          const recA = arc.recA, recB = arc.recB;
          const hasA = recA && vis.some(r => r.id === recA.id);
          const hasB = recB && vis.some(r => r.id === recB.id);
          const sameCell = hasA && hasB && recA.grid === recB.grid;
          const totalPapers = new Set(vis.map(r => r.p)).size;
          if (sameCell) {
            const cell = byId.get(recA.grid);
            if (cell) {
              drawCapsulesWithAvoidance(g, cam, [{
                lon: cell.lon, lat: cell.lat,
                label: `同格 ${totalPapers} 篇 · A/B`,
                color: CLR.primary, isSingle: true
              }], placedLabels);
            }
          } else {
            const cA = hasA ? byId.get(recA.grid) : null;
            const cB = hasB ? byId.get(recB.grid) : null;
            if (cA && cB) {
              drawArc(g, cam, cA, cB, { stroke: CLR.primary, width: 2.6, lift: 0.09, glow: 'rgba(8,115,118,0.22)' });
            }
            const nodes = [];
            if (cA) nodes.push({ lon: cA.lon, lat: cA.lat, label: `A · ${adapter.extractRegionPeriodZh(recA).region}`, color: CLR.primary, isSingle: false });
            if (cB) nodes.push({ lon: cB.lon, lat: cB.lat, label: `B · ${adapter.extractRegionPeriodZh(recB).region}`, color: CLR.focus, isSingle: false });
            drawCapsulesWithAvoidance(g, cam, nodes, placedLabels);
          }
        }
      }

      // 2. Selected / Located Record Study Bbox (Amber dashed) & Catalog Bbox (Teal dotted)
      const focusRec = (st.locatedRecId != null ? adapter.recById.get(st.locatedRecId) : null) || st.selectedRec || (vis.length > 0 && st.viewKind === 'search' ? vis[0] : null);
      if (focusRec && vis.some(r => r.id === focusRec.id)) {
        if (st.showStudyBbox && Array.isArray(focusRec.r[1])) {
          drawBboxOnGlobe(g, cam, focusRec.r[1], {
            stroke: CLR.gold, fill: 'rgba(214,138,47,0.10)', dash: [6, 4],
            label: '论文研究区外包框示意', placedLabels
          });
        }
        const catBox = adapter.getCatalogBbox(focusRec.doi);
        if (st.showCatalogBbox && catBox) {
          drawBboxOnGlobe(g, cam, catBox, {
            stroke: CLR.focus, fill: 'rgba(18,111,145,0.07)', dash: [2, 3],
            label: 'DOI 目录登记范围', placedLabels
          });
        }
      }
    }

    // Engine-agnostic picking via OEGlobe.unproject (ready for Cesium camera.pickEllipsoid!)
    function cellAtPoint(pt) {
      if (!window.h3) return null;
      const lonLat = window.OEGlobe?.unproject?.(pt.x, pt.y);
      if (!lonLat) return null;
      return byId.get(window.h3.latLngToCell(lonLat[1], lonLat[0], 2)) || null;
    }

    function hitLandingArc(pt, tol) {
      if (landingGoldHit && landingGoldHit.group) {
        const hitNode = landingGoldHit.pts.some(p => Math.hypot(pt.x - p[0], pt.y - p[1]) <= tol);
        const hitArc = !hitNode && landingGoldHit.arcPolylines.some(poly => {
          for (let i = 1; i < poly.length; i++) {
            if (distPointToSeg(pt.x, pt.y, poly[i - 1][0], poly[i - 1][1], poly[i][0], poly[i][1]) <= tol) return true;
          }
          return false;
        });
        if (hitNode || hitArc) return { kind: 'gold', group: landingGoldHit.group };
      }
      for (const item of landingTealHits) {
        const hit = item.polylines.some(poly => {
          for (let i = 1; i < poly.length; i++) {
            if (distPointToSeg(pt.x, pt.y, poly[i - 1][0], poly[i - 1][1], poly[i][0], poly[i][1]) <= tol) return true;
          }
          return false;
        });
        if (hit) return { kind: 'teal', arc: item.arc };
      }
      return null;
    }

    function showCellHoverCard(c, pt) {
      if (!deCard || !c) return;
      const st = getState();
      const cnt = st.spatialMode === 'bbox' ? c.bboxDois : c.dois;
      const parts = [];
      if (cnt > 0) parts.push(`${adapter.fmt(cnt)} 个 DOI`);
      if (c.hainaCount > 0) parts.push(`海纳数据枢纽 ${adapter.fmt(c.hainaCount)} 份`);
      deCard.className = 'grid-card is-de visible';
      deCard.setAttribute('aria-hidden', 'false');
      deCard.innerHTML = `
        <b>${adapter.esc(c.label || '研究区中心网格')}</b>
        <div class="gc-coord">${adapter.coordsText(c.lat, c.lon)} · ${c.id.slice(0, 9)}</div>
        <div class="gc-row"><span>${parts.join(' · ') || '暂无定位数据'}</span></div>
        <div class="gc-hint">点击按科研问题浏览本网格 →</div>`;
      placeDeCardAt(pt.x + 14, pt.y - 20);
    }

    function onHover(pt) {
      if (!activeStudyActive && document.body.dataset.stage === 'landing') {
        const arcHit = hitLandingArc(pt, 12);
        const prevKey = hoveredLandingArc ? (hoveredLandingArc.kind + ':' + (hoveredLandingArc.arc?.doi || hoveredLandingArc.group?.qk)) : '';
        const nextKey = arcHit ? (arcHit.kind + ':' + (arcHit.arc?.doi || arcHit.group?.qk)) : '';
        hoveredLandingArc = arcHit;
        atlas.classList.toggle('on-link', !!arcHit);
        if (prevKey !== nextKey) window.OEGlobe?.redraw?.();
        if (arcHit) {
          if (arcHit.kind === 'gold') showGoldDetailCard(arcHit.group, pt);
          else showTealArcCard(arcHit.arc, pt);
          return;
        }
        const c = cellAtPoint(pt);
        if (c && (c.dois > 0 || c.bboxDois > 0 || c.hainaCount > 0)) {
          showCellHoverCard(c, pt);
        } else if (!calloutHovered && !calloutFocused) {
          hideDeCard();
        }
        return;
      }
      if (!activeStudyActive) return;
      const c = cellAtPoint(pt);
      if (!c || (!c.dois && !c.bboxDois && !c.hainaCount)) { hideDeCard(); return; }
      showCellHoverCard(c, pt);
    }

    function onLeave() {
      hoveredLandingArc = null;
      atlas.classList.remove('on-link');
      if (!calloutHovered && !calloutFocused) hideDeCard();
    }

    function onLandingClick(pt, isTouch) {
      if (document.body.dataset.stage !== 'landing') return false;
      const arcHit = hitLandingArc(pt, isTouch ? 24 : 15);
      if (arcHit) {
        calloutHovered = false; calloutFocused = false; hoveredLandingArc = null;
        hideDeCard(); hideCallout();
        if (arcHit.kind === 'gold' && onOpenGold) onOpenGold(arcHit.group.recs[0]);
        else if (arcHit.kind === 'teal' && onOpenDoiArc) onOpenDoiArc({ doi: arcHit.arc.doi, pairIds: [arcHit.arc.recA.id, arcHit.arc.recB.id] });
        return true;
      }
      const c = cellAtPoint(pt);
      if (c && (c.dois > 0 || c.bboxDois > 0 || c.hainaCount > 0 || (adapter.cellRecords.get(c.id)?.length || 0) > 0)) {
        calloutHovered = false; calloutFocused = false;
        hideDeCard(); hideCallout();
        if (onOpenCell) onOpenCell(c);
        return true;
      }
      return false;
    }

    function onClick(pt) {
      const c = cellAtPoint(pt);
      if (c && (c.dois > 0 || c.bboxDois > 0 || c.hainaCount > 0 || (adapter.cellRecords.get(c.id)?.length || 0) > 0)) {
        hideDeCard();
        onOpenCell(c);
      }
    }

    // Callout events
    if (callout) {
      callout.addEventListener('pointerenter', () => {
        if (!calloutVisible) return;
        calloutHovered = true;
        window.OEGlobe?.setPaused?.(true);
        const grp = crossCellGoldGroups.find(x => x.qk === calloutQk);
        if (grp) showGoldDetailCard(grp);
      });
      callout.addEventListener('pointerleave', () => {
        calloutHovered = false;
        if (!calloutFocused) {
          hideDeCard();
          if (document.body.dataset.stage === 'landing') window.OEGlobe?.setPaused?.(false);
        }
      });
      callout.addEventListener('focus', () => {
        if (!calloutVisible) return;
        calloutFocused = true;
        window.OEGlobe?.setPaused?.(true);
        const grp = crossCellGoldGroups.find(x => x.qk === calloutQk);
        if (grp) showGoldDetailCard(grp);
      });
      callout.addEventListener('blur', () => {
        calloutFocused = false;
        if (!calloutHovered) {
          hideDeCard();
          if (document.body.dataset.stage === 'landing') window.OEGlobe?.setPaused?.(false);
        }
      });
      callout.addEventListener('click', () => {
        const grp = crossCellGoldGroups.find(x => x.qk === calloutQk);
        calloutHovered = false; calloutFocused = false;
        hideDeCard(); hideCallout();
        if (grp && onOpenGold) onOpenGold(grp.recs[0]);
      });
    }

    // Context-scoped Box-Select Brush on #atlas (uses engine-agnostic OEGlobe.project!)
    function cancelBrush() {
      if (brushStart && atlas.hasPointerCapture?.(brushStart.pointerId)) {
        try { atlas.releasePointerCapture(brushStart.pointerId); } catch {}
      }
      brushStart = null; brushing = false;
      document.body.removeAttribute('data-de-brushing');
      if (brushBanner) brushBanner.hidden = true;
      document.getElementById('deBrushRect')?.remove();
      syncHooks();
    }
    function startBrush(baseCount) {
      if (brushing) { cancelBrush(); return false; }
      brushing = true;
      document.body.setAttribute('data-de-brushing', '');
      if (brushBanner) {
        brushBanner.textContent = `拖框筛选当前 ${adapter.fmt(baseCount)} 条结果中的可见点位 · Esc 取消`;
        brushBanner.hidden = false;
      }
      syncHooks();
      return true;
    }
    function pointOnAtlas(e) {
      const box = atlas.getBoundingClientRect();
      return { x: (e.clientX - box.left) * (lastCam?.width || box.width) / (box.width || 1), y: (e.clientY - box.top) * (lastCam?.height || box.height) / (box.height || 1) };
    }
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) {
      atlas.addEventListener(ev, e => {
        if (!brushing) return;
        e.preventDefault(); e.stopImmediatePropagation();
        if (ev === 'pointerdown' && !brushStart) {
          if (e.button !== 0) return;
          brushStart = { ...pointOnAtlas(e), pointerId: e.pointerId };
          atlas.setPointerCapture?.(e.pointerId);
          const rect = document.createElement('div'); rect.id = 'deBrushRect'; rect.hidden = true; document.body.append(rect);
          return;
        }
        if (!brushStart || e.pointerId !== brushStart.pointerId) return;
        if (ev === 'pointercancel' || ev === 'lostpointercapture') { cancelBrush(); return; }
        const p = pointOnAtlas(e);
        if (ev === 'pointermove') {
          const rect = document.getElementById('deBrushRect'), box = atlas.getBoundingClientRect();
          if (!rect) return;
          rect.hidden = false;
          rect.style.left = (box.left + Math.min(brushStart.x, p.x)) + 'px';
          rect.style.top = (box.top + Math.min(brushStart.y, p.y)) + 'px';
          rect.style.width = Math.abs(p.x - brushStart.x) + 'px';
          rect.style.height = Math.abs(p.y - brushStart.y) + 'px';
        } else if (ev === 'pointerup') {
          const l = Math.min(brushStart.x, p.x), t = Math.min(brushStart.y, p.y);
          const r = Math.max(brushStart.x, p.x), b = Math.max(brushStart.y, p.y);
          cancelBrush();
          if (r - l < 6 || b - t < 6) return;
          const candidates = getContextBase();
          const hits = new Set();
          if (lastCam) {
            for (const x of candidates) {
              const pt = projectPoint(lastCam, x.lon, x.lat);
              if (pt && pt[0] >= l && pt[0] <= r && pt[1] >= t && pt[1] <= b) hits.add(x.id);
            }
          }
          if (onBrushDone) onBrushDone(hits, candidates.length);
        }
      }, { capture: true, passive: false });
    }

    function syncHooks() {
      window.OEGlobe?.setDataEarthHooks?.({
        active: activeStudyActive,
        brushing,
        onDraw,
        onHover,
        onLeave,
        onClick,
        onLandingClick
      });
    }
    syncHooks();

    askInput?.addEventListener('input', () => {
      if (!activeStudyActive && document.body.dataset.stage === 'landing') window.OEGlobe?.redraw?.();
    });

    const rotTimer = setInterval(() => {
      if (!activeStudyActive && document.body.dataset.stage === 'landing' && !document.hidden) {
        window.OEGlobe?.redraw?.();
      }
    }, 500);

    function setLandingPreview(preview) {
      landingPreview = preview || null;
      if (activeStudyActive || document.body.dataset.stage !== 'landing') return;
      if (landingPreview) {
        hideCallout();
        pushHeatBands(landingPreview.cellIds?.size ? landingPreview.cellIds : null, true);
        if (deCard) {
          const headline = landingPreview.loading
            ? `正在载入“${adapter.esc(landingPreview.query)}”实时分布…`
            : landingPreview.recCount > 0
              ? `“${adapter.esc(landingPreview.query)}”`
              : (landingPreview.hainaCount > 0 ? `“${adapter.esc(landingPreview.query)}” · 海纳实体数据` : `“${adapter.esc(landingPreview.query)}”`);
          const stat = landingPreview.loading
            ? '全量快照解压中'
            : landingPreview.recCount > 0
              ? `${adapter.fmt(landingPreview.recCount)} 命中`
              : (landingPreview.hainaCount > 0 ? `${adapter.fmt(landingPreview.hainaCount)} 份` : '0 命中');
          const sub = landingPreview.loading
            ? '完成后同步显示研究关联与网格分布'
            : landingPreview.recCount > 0
              ? `${adapter.fmt(landingPreview.recCount)} 条关联 · ${adapter.fmt(landingPreview.gridCount)} 个网格${landingPreview.hainaCount ? ` · 海纳 ${adapter.fmt(landingPreview.hainaCount)} 份` : ''} · 点击进入结果集`
              : (landingPreview.hainaCount > 0
                ? `海纳数据枢纽命中 ${adapter.fmt(landingPreview.hainaCount)} 份本地实体数据 · 点击查看`
                : '当前全量快照未命中已定位研究 · 回车查看建议或目录');
          deCard.className = 'grid-card is-de auto visible';
          deCard.dataset.livePreview = 'true';
          deCard.setAttribute('aria-hidden', 'false');
          deCard.innerHTML = `<div class="auto-line"><span>${headline}</span><strong>${stat}</strong></div><div class="gc-note">${sub}</div>`;
          const stageW = stage.clientWidth || 500;
          const stageH = stage.clientHeight || 500;
          const x = clamp(Math.round(stageW * 0.5 - 150), 12, Math.max(12, stageW - 320));
          const y = clamp(Math.round(stageH * 0.16), 14, Math.max(14, stageH - 110));
          deCard.style.transform = `translate(${x}px, ${y}px)`;
        }
        if (landingPreview.cellIds?.size && !landingPreview.loading) {
          const cs = [...landingPreview.cellIds].map(id => byId.get(id)).filter(Boolean);
          if (cs.length) {
            let sx = 0, sy = 0, sz = 0;
            for (const c of cs) { sx += c.center[0]; sy += c.center[1]; sz += c.center[2]; }
            const [lon, lat] = vecToLonLat([sx, sy, sz]);
            window.OEGlobe?.flyTo?.(lon, lat, 1.06, 520);
          }
        }
      } else {
        pushHeatBands(null, true);
        if (deCard?.dataset.livePreview) {
          delete deCard.dataset.livePreview;
          hideDeCard();
        }
      }
      window.OEGlobe?.redraw?.();
    }

    return {
      byId, populated, rebuildGoldGroups, recomputeYearBands, syncHeatLayer, setLandingPreview,
      setActive(flag) {
        activeStudyActive = !!flag;
        if (!flag) { landingPreview = null; cancelBrush(); hideDeCard(); pushHeatBands(null, true); }
        else { landingPreview = null; if (deCard?.dataset.livePreview) { delete deCard.dataset.livePreview; hideDeCard(); } syncHeatLayer(); }
        syncHooks();
        window.OEGlobe?.redraw?.();
      },
      startBrush, cancelBrush,
      isBrushing: () => brushing,
      getCalloutInfo: () => ({ visible: calloutVisible, text: calloutText, qk: calloutQk, tealArcCount: landingTealHits.length }),
      forceRotateLanding() {
        landingState.startedAt = 0;
        window.OEGlobe?.redraw?.();
      },
      frameRecords(recs) {
        if (!recs?.length) { window.OEGlobe?.flyTo?.(110, 28, 1.0, 620); return; }
        let sx = 0, sy = 0, sz = 0;
        for (const r of recs) { const v = toVector(r.lat, r.lon); sx += v[0]; sy += v[1]; sz += v[2]; }
        const [lon, lat] = vecToLonLat([sx, sy, sz]);
        const cells = new Set(recs.map(r => r.grid)).size;
        window.OEGlobe?.flyTo?.(lon, lat, cells <= 1 ? 2.4 : cells <= 4 ? 1.85 : 1.25, 720);
      },
      frameCells(cellIds) {
        const cs = (cellIds || []).map(id => byId.get(id)).filter(Boolean);
        if (!cs.length) { window.OEGlobe?.flyTo?.(110, 28, 1.0, 620); return; }
        let sx = 0, sy = 0, sz = 0;
        for (const c of cs) { sx += c.center[0]; sy += c.center[1]; sz += c.center[2]; }
        const [lon, lat] = vecToLonLat([sx, sy, sz]);
        window.OEGlobe?.flyTo?.(lon, lat, cs.length <= 1 ? 2.35 : cs.length <= 6 ? 1.75 : 1.15, 720);
      },
      destroy() { clearInterval(rotTimer); }
    };
  }

  window.OEDataEarthGlobe = { createGlobeLayer };
})();
