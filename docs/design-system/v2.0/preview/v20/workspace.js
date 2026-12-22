(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = x => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // --- 1. Real H3 Data Globe with hit-testing (reuses landing/h3.js, geo.js, kit/atlas-v18.js, landing/snapshot.js) ---
  const canvas = $('#wsGlobe');
  const ctx = canvas.getContext('2d');
  const snapshot = landingSnapshot['coverage-data'];
  const land = landingSnapshot['land-data'];
  const palette = OEAtlas.palette;
  const proj = geo.geoOrthographic().clipAngle(90).precision(0.6);
  const pathGen = geo.geoPath(proj, ctx);
  const res = 2;

  const placeList = [
    { name: '杭州及周边', lat: 30.25, lon: 120.16, suggest: 'rain', suggestLabel: '长三角逐时降水' },
    { name: '中国华北', lat: 37, lon: 116, suggest: 'grace', suggestLabel: '华北 GRACE 地下水' },
    { name: '青藏高原', lat: 32, lon: 88 },
    { name: '东海及周边', lat: 29, lon: 126 },
    { name: '中国东北', lat: 46, lon: 124 },
    { name: '日本附近', lat: 36, lon: 140 },
    { name: '北海', lat: 56, lon: 3 },
    { name: '欧洲西部', lat: 48, lon: 4 },
    { name: '北美东部', lat: 43, lon: -80 },
    { name: '澳大利亚中部', lat: -24, lon: 135 },
    { name: '亚马孙流域', lat: -5, lon: -63 },
    { name: '南部非洲', lat: -27, lon: 25 }
  ];
  const placeByCell = new Map(placeList.map(p => [h3.latLngToCell(p.lat, p.lon, res), p]));

  const allCells = h3.getRes0Cells().flatMap(id => h3.cellToChildren(id, res));
  const cellMap = new Map();
  const cells = allCells.map(id => {
    const row = snapshot.cells[id];
    if (!row || !row[3].length) return null;
    const outline = h3.cellToBoundary(id, true);
    const geometry = { type: 'Polygon', coordinates: [outline] };
    if (geo.geoArea(geometry) > 2 * Math.PI) outline.reverse();
    const [lat, lon] = h3.cellToLatLng(id);
    const n = row[3].length;
    const band = Math.min(palette.length - 1, Math.floor(Math.log2(n + 1)));
    const place = placeByCell.get(id) || null;
    const cell = { id, geometry, count: n, band, ids: row[3], lat, lon, place };
    cellMap.set(id, cell);
    return cell;
  }).filter(Boolean);

  let rot = { lon: 105, lat: 25 };
  let targetRot = null;
  let highlightBox = null;
  let hoveredCell = null;
  let selectedCell = null;
  let selectedAdopted = false;
  let dragging = null;
  let dragMoved = false;
  let lastAmbient = 0;

  function cellLabel(cell) {
    if (!cell) return '';
    if (cell.place?.name) return cell.place.name;
    return `${Math.abs(cell.lon).toFixed(1)}°${cell.lon >= 0 ? 'E' : 'W'} ${Math.abs(cell.lat).toFixed(1)}°${cell.lat >= 0 ? 'N' : 'S'}`;
  }

  function drawGlobe() {
    const wrap = $('#wsGlobeWrap');
    const prevW = canvas.style.width, prevH = canvas.style.height;
    canvas.style.width = canvas.style.height = '100%';
    const r = wrap.getBoundingClientRect();
    if (!r.width || !r.height) { canvas.style.width = prevW; canvas.style.height = prevH; return; }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.max(120, Math.floor(Math.min(r.width, r.height)));
    if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
      canvas.width = canvas.height = size * dpr;
    }
    canvas.style.width = canvas.style.height = size + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.setLineDash([]);
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2, cy = size / 2, radius = size * 0.46;
    proj.scale(radius).translate([cx, cy]).rotate([-rot.lon, -rot.lat, 0]);

    // Ocean sphere
    const grad = ctx.createRadialGradient(cx - radius * 0.25, cy - radius * 0.28, radius * 0.1, cx, cy, radius);
    grad.addColorStop(0, '#eef7fb');
    grad.addColorStop(0.72, '#d9ebf3');
    grad.addColorStop(1, '#bdd6e5');
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.fillStyle = grad; ctx.fill();
    ctx.strokeStyle = '#c4d8e4'; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();

    // Land
    if (land) {
      ctx.beginPath();
      const features = land.features || (Array.isArray(land) ? land : [land]);
      for (const f of features) pathGen(f);
      ctx.fillStyle = '#f4f7f5'; ctx.fill();
      ctx.strokeStyle = '#adc2cf'; ctx.lineWidth = 0.7; ctx.stroke();
    }

    // Coverage hexes
    for (const c of cells) {
      ctx.beginPath(); pathGen(c.geometry);
      ctx.fillStyle = palette[c.band];
      ctx.globalAlpha = selectedCell?.id === c.id ? 0.82 : hoveredCell?.id === c.id ? 0.72 : 0.50;
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Highlighted study box (normalize winding for d3-geo so horizon never gets stroked!)
    if (highlightBox && !selectedCell) {
      const { w, e, s, n } = highlightBox;
      const ringCoords = [[w, s], [e, s], [e, n], [w, n], [w, s]];
      const ring = { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ringCoords] } };
      if (geo.geoArea(ring) > 2 * Math.PI) ringCoords.reverse();
      ctx.save();
      ctx.beginPath(); pathGen(ring);
      ctx.fillStyle = 'rgb(8 115 118 / 12%)'; ctx.fill();
      ctx.setLineDash([6, 4]); ctx.strokeStyle = '#087376'; ctx.lineWidth = 2; ctx.stroke();
      ctx.restore();
    }

    // Selected H3 cell (amber dashed = preview / solid teal = adopted!)
    if (selectedCell) {
      ctx.save();
      ctx.beginPath(); pathGen(selectedCell.geometry);
      ctx.fillStyle = selectedAdopted ? 'rgb(8 115 118 / 24%)' : 'rgb(214 138 47 / 20%)';
      ctx.fill();
      if (!selectedAdopted) ctx.setLineDash([5, 3]);
      ctx.strokeStyle = selectedAdopted ? '#087376' : '#b47412';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.restore();
    }

    // Hovered H3 cell outline (subtle crisp deep blue)
    if (hoveredCell && hoveredCell.id !== selectedCell?.id) {
      ctx.save();
      ctx.beginPath(); pathGen(hoveredCell.geometry);
      ctx.strokeStyle = '#114186';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    const coordEl = $('#wsGeoCoord');
    coordEl.textContent = `${Math.abs(rot.lon).toFixed(1)}°${rot.lon >= 0 ? 'E' : 'W'} ${Math.abs(rot.lat).toFixed(1)}°${rot.lat >= 0 ? 'N' : 'S'}`;
    coordEl.hidden = /[EW]\s+\d/.test($('#wsGeoLabel').textContent);
  }

  function flyTo(lon, lat, label, box) {
    targetRot = { lon, lat };
    highlightBox = box || null;
    if (label) $('#wsGeoLabel').textContent = label;
    const step = () => {
      if (!targetRot) return;
      const dx = targetRot.lon - rot.lon, dy = targetRot.lat - rot.lat;
      if (reducedMotion.matches || Math.hypot(dx, dy) < 0.25) {
        rot = { ...targetRot }; targetRot = null; drawGlobe(); return;
      }
      rot.lon += dx * 0.16; rot.lat += dy * 0.16; drawGlobe();
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function hitTestCell(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left, y = clientY - rect.top;
    const inv = proj.invert([x, y]);
    if (!inv || !Number.isFinite(inv[0]) || !Number.isFinite(inv[1])) return null;
    const [lon, lat] = inv;
    const cx = rect.width / 2, cy = rect.height / 2, radius = Math.min(rect.width, rect.height) * 0.46;
    if (Math.hypot(x - cx, y - cy) > radius) return null;
    const id = h3.latLngToCell(lat, lon, res);
    return cellMap.get(id) || null;
  }

  function updateHoverPill(cell, clientX, clientY) {
    const pill = $('#wsGeoHover');
    if (!cell) { pill.hidden = true; canvas.classList.remove('is-hover'); return; }
    canvas.classList.add('is-hover');
    pill.textContent = `${cellLabel(cell)} · ${cell.count} 条目录线索`;
    if (typeof clientX === 'number' && typeof clientY === 'number') {
      const wr = $('#wsGlobeWrap').getBoundingClientRect();
      const px = Math.max(12, Math.min(wr.width - 210, clientX - wr.left));
      const py = Math.max(48, Math.min(wr.height - 20, clientY - wr.top));
      pill.style.left = px + 'px';
      pill.style.top = py + 'px';
    }
    pill.hidden = false;
  }

  // Ambient calm breathing rotation on Act 0 (stops when interacting / active / reduced motion)
  function ambientTick(ts) {
    if (state.stage === 'home' && !dragging && !hoveredCell && !targetRot && !reducedMotion.matches && document.visibilityState === 'visible') {
      if (lastAmbient && ts - lastAmbient < 120) {
        rot.lon = ((rot.lon + (ts - lastAmbient) * 0.0022 + 540) % 360) - 180;
        drawGlobe();
      }
      lastAmbient = ts;
    } else {
      lastAmbient = 0;
    }
    requestAnimationFrame(ambientTick);
  }

  canvas.addEventListener('pointerdown', e => {
    targetRot = null;
    dragMoved = false;
    dragging = { x: e.clientX, y: e.clientY, lon: rot.lon, lat: rot.lat };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (dragging) {
      const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
      if (Math.hypot(dx, dy) > 4) dragMoved = true;
      rot.lon = dragging.lon - dx * 0.28;
      rot.lat = Math.max(-75, Math.min(75, dragging.lat + dy * 0.28));
      drawGlobe();
      return;
    }
    const cell = hitTestCell(e.clientX, e.clientY);
    if (cell) updateHoverPill(cell, e.clientX, e.clientY);
    if (cell?.id !== hoveredCell?.id) {
      hoveredCell = cell;
      if (!cell) updateHoverPill(null);
      drawGlobe();
    }
  });
  canvas.addEventListener('pointerup', e => {
    const wasDrag = dragMoved;
    dragging = null;
    if (!wasDrag) {
      const cell = hitTestCell(e.clientX, e.clientY);
      if (cell) selectGridCell(cell);
    }
  });
  canvas.addEventListener('pointerleave', () => {
    if (hoveredCell) { hoveredCell = null; updateHoverPill(null); drawGlobe(); }
  });
  window.addEventListener('resize', drawGlobe);

  // --- 2. Unified State (Home = Empty Workbench, Multi-turn, Preview vs Adopted) ---
  const state = {
    stage: 'home',   // 'home' | 'active'
    mode: null,      // 'study' | 'discovery'
    taskId: 'rain',  // 'rain' | 'grace' | 'bench'
    right: 'globe',  // 'globe' | 'sources'
    mview: 'chat',   // mobile single-view
    asTable: false,
    cursor: 16,
    rackOpen: false,
    query: '',
    facet: 'all',
    turns: []        // [{ kind: 'result'|'followup', taskId, question, ... }]
  };

  const dock = $('#wsDock');
  const heroSlot = $('#wsHeroSlot');
  const ask = $('#wsAsk');
  const send = $('#wsSend');

  function syncSend() { send.disabled = !ask.value.trim(); }
  ask.addEventListener('input', syncSend);

  // Pure translate + width FLIP animation (keeps circular buttons & text crisp — ZERO scaleX distortion!)
  function flipComposer(nextParent, afterMove) {
    const hadFocus = document.activeElement === ask;
    const before = dock.getBoundingClientRect();
    afterMove();
    if (dock.parentElement !== nextParent) nextParent.append(dock);
    if (reducedMotion.matches || !before.width || !before.height) {
      if (hadFocus) ask.focus({ preventScroll: true });
      return;
    }
    const after = dock.getBoundingClientRect();
    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (Math.hypot(dx, dy) < 2 && Math.abs(before.width - after.width) < 2) {
      if (hadFocus) ask.focus({ preventScroll: true });
      return;
    }
    // Pin exact start rect (accounting for active mode's translateX(-50%) centering!)
    const isNowActive = state.stage === 'active';
    dock.style.transition = 'none';
    dock.style.transform = isNowActive ? `translate(calc(-50% + ${dx}px), ${dy}px)` : `translate(${dx}px, ${dy}px)`;
    dock.style.width = `${before.width}px`;
    dock.getBoundingClientRect(); // force layout
    dock.style.transition = 'transform 340ms cubic-bezier(.22, 1, .36, 1), width 340ms cubic-bezier(.22, 1, .36, 1)';
    dock.style.transform = '';
    dock.style.width = `${after.width}px`;
    const clear = () => { dock.style.transition = ''; dock.style.transform = ''; dock.style.width = ''; };
    dock.addEventListener('transitionend', clear, { once: true });
    setTimeout(clear, 400);
    if (hadFocus) ask.focus({ preventScroll: true });
  }

  function setStage(s) {
    const prev = state.stage;
    state.stage = s;
    const isAct = s === 'active';
    const nextParent = isAct ? document.body : heroSlot;
    const applyDom = () => {
      document.body.dataset.stage = s;
      $('#wsHero').hidden = isAct;
      $('#wsStream').hidden = !isAct;
      $('#wsNew').hidden = !isAct;
      $('#wsGeoChip').hidden = !isAct;
      $('#wsGeoTools').hidden = !isAct;
      $('#wsMobileViews').hidden = !isAct;
      $('#wsSourceStatus').hidden = !isAct;
      $('#wsGeoStatus').hidden = !isAct;
      ask.placeholder = isAct ? '继续提问…' : '你想研究什么？';
      $('#wsAdd').hidden = !isAct;
      if (!isAct) $('#wsRack').hidden = true;
      syncSend();
    };
    if (prev !== s) flipComposer(nextParent, applyDom);
    else { applyDom(); if (dock.parentElement !== nextParent) nextParent.append(dock); }

    if (!isAct) {
      state.mode = null; state.right = 'globe'; state.rackOpen = false;
      state.turns = []; selectedCell = null; selectedAdopted = false;
      hoveredCell = null; updateHoverPill(null);
      if (typeof suggest !== 'undefined') suggest.hidden = true;
      document.body.dataset.right = 'globe';
      $('#wsGlobeWrap').hidden = false;
      $('#wsSourcesPanel').hidden = true;
      $('#wsMobSrc').hidden = true;
      flyTo(105, 25, '视野中心 · 中国', null);
      reportAct();
    }
    requestAnimationFrame(drawGlobe);
  }

  function setRight(r) {
    state.right = r;
    document.body.dataset.right = r;
    $('#wsGlobeWrap').hidden = r !== 'globe';
    $('#wsSourcesPanel').hidden = r !== 'sources';
    $('#wsGeoStatus').hidden = state.stage !== 'active' || r !== 'globe';
    if (window.innerWidth <= 740 && window.innerHeight > 430) {
      state.mview = r === 'sources' ? 'sources' : 'chat';
      document.body.dataset.mview = state.mview;
      syncMobileTabs();
    }
    const btn = $('#wsSourceStatus button');
    if (btn) btn.setAttribute('aria-pressed', String(r === 'sources'));
    if (r === 'globe') requestAnimationFrame(drawGlobe);
    reportAct();
  }

  function syncMobileTabs() {
    document.querySelectorAll('#wsMobileViews button').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.mview === state.mview));
    });
  }

  function reportAct() {
    let act = 'home';
    if (state.stage === 'active') {
      if (state.mode === 'discovery') act = 'discovery';
      else if (state.taskId === 'grace') act = 'grace';
      else if (state.right === 'sources') act = 'sources';
      else act = 'study';
    }
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({
          oeStageReport: act,
          oePreview: !!selectedCell && !selectedAdopted
        }, '*');
      }
    } catch (_) {}
  }

  // Real study tasks from IIFE-wrapped study-data.js
  const taskById = id => window.wsTasks.find(t => t.id === id);

  function fmtVal(r, v) {
    if (!Number.isFinite(v)) return '缺测';
    const d = r.digits ?? 2;
    return r.unit === '%' ? v.toFixed(d) + '%' : `${v.toFixed(d)} ${r.unit}`;
  }

  function renderResultPlot(r, taskId) {
    if (state.asTable) {
      return `<div class="ws-table-wrap"><table class="ws-table">
        <thead><tr><th>${esc(r.axis)}</th><th>读数 · ${esc(r.unit)}</th></tr></thead>
        <tbody>${r.values.map((v, i) => {
          const ok = Number.isFinite(v);
          return `<tr class="${i === state.cursor ? 'is-cur' : ''} ${ok ? '' : 'is-miss'}" data-row-idx="${i}"><td>${esc(r.labels[i])}</td><td>${ok ? v.toFixed(r.digits ?? 2) : '缺测'}</td></tr>`;
        }).join('')}</tbody>
      </table></div>`;
    }
    if (r.chart === 'line') {
      const W = 420, H = 136, PL = 34, PR = 10, PT = 10, PB = 22;
      const [yMin, yMax] = r.domain || [Math.min(...r.values.filter(Number.isFinite)), Math.max(...r.values.filter(Number.isFinite))];
      const sx = i => PL + (i / Math.max(1, r.values.length - 1)) * (W - PL - PR);
      const sy = v => PT + (1 - (v - yMin) / Math.max(1e-6, yMax - yMin)) * (H - PT - PB);
      let d = '', penDown = false;
      r.values.forEach((v, i) => {
        if (!Number.isFinite(v)) { penDown = false; return; }
        d += `${penDown ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)} `;
        penDown = true;
      });
      const ticks = [0, 12, 24, r.values.length - 1];
      return `<div class="ws-line-wrap"><svg class="ws-line-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(r.title)}">
        <line x1="${PL}" y1="${sy(yMax)}" x2="${W - PR}" y2="${sy(yMax)}" stroke="#dbe5eb" stroke-width="1"/>
        <line x1="${PL}" y1="${sy((yMin + yMax) / 2)}" x2="${W - PR}" y2="${sy((yMin + yMax) / 2)}" stroke="#eef3f6" stroke-width="1" stroke-dasharray="3 3"/>
        <line x1="${PL}" y1="${sy(yMin)}" x2="${W - PR}" y2="${sy(yMin)}" stroke="#dbe5eb" stroke-width="1"/>
        <text x="${PL - 6}" y="${sy(yMax) + 4}" text-anchor="end" font-size="10" fill="#506779">${yMax}</text>
        <text x="${PL - 6}" y="${sy((yMin + yMax) / 2) + 4}" text-anchor="end" font-size="10" fill="#506779">${Math.round((yMin + yMax) / 2)}</text>
        <text x="${PL - 6}" y="${sy(yMin) + 4}" text-anchor="end" font-size="10" fill="#506779">${yMin}</text>
        <path d="${d}" fill="none" stroke="#087376" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        ${r.values.map((v, i) => Number.isFinite(v) ? `<circle cx="${sx(i).toFixed(1)}" cy="${sy(v).toFixed(1)}" r="${i === state.cursor ? 4.5 : 2}" fill="${i === state.cursor ? '#b47412' : '#087376'}" stroke="${i === state.cursor ? '#133354' : 'none'}" stroke-width="1.2" data-idx="${i}" style="cursor:pointer"/>` : '').join('')}
        ${ticks.map(i => `<text x="${sx(i).toFixed(1)}" y="${H - 4}" text-anchor="${i === 0 ? 'start' : i === r.values.length - 1 ? 'end' : 'middle'}" font-size="10" fill="#506779">${esc(r.short?.[i] || r.labels[i])}</text>`).join('')}
      </svg></div>`;
    }
    const isBench = taskId === 'bench';
    const maxAbs = Math.max(...r.values.filter(Number.isFinite).map(Math.abs)) || 1;
    return `<div class="ws-bars" role="group" aria-label="${esc(r.title)}">
      ${r.values.map((v, i) => {
        const ok = Number.isFinite(v);
        const pct = ok ? Math.max(4, Math.round(Math.abs(v) / maxAbs * 100)) : 0;
        const showLbl = isBench ? true : (i % 4 === 0 || i === r.values.length - 1);
        const lbl = showLbl ? (isBench ? (r.short?.[i] || r.labels[i]) : r.labels[i].slice(0, 2)) : '';
        return `<button type="button" class="ws-bar-col ${isBench ? 'is-wide' : ''} ${ok ? '' : 'missing'}" data-idx="${i}" aria-pressed="${i === state.cursor}" ${ok ? '' : 'disabled'} aria-label="${esc(r.labels[i] + ' ' + fmtVal(r, v))}">${ok ? `<i style="height:${pct}%"></i>` : ''}<span>${esc(lbl)}</span></button>`;
      }).join('')}
    </div>`;
  }

  function renderStudy(taskId, opts = {}) {
    const task = taskById(taskId);
    const r = task.results[0];
    state.mode = 'study';
    state.taskId = taskId;
    selectedCell = null;
    selectedAdopted = false;
    hoveredCell = null;
    updateHoverPill(null);
    if (opts.resetTurns !== false) {
      state.turns = [{ kind: 'result', taskId, question: r.question }];
    }
    if (state.cursor < 0 || state.cursor >= r.values.length || !Number.isFinite(r.values[state.cursor])) {
      state.cursor = Number.isFinite(r.focus) ? r.focus : r.values.findIndex(Number.isFinite);
    }
    const isRain = taskId === 'rain';
    const isBench = taskId === 'bench';
    const curVal = r.values[state.cursor];

    // Multi-turn stream rendering (Turn 1 result + any appended Turn 2 follow-ups!)
    $('#wsStream').innerHTML = state.turns.map((t, ti) => {
      const isLast = ti === state.turns.length - 1;
      if (t.kind === 'followup') {
        const fu = r.followUp || {};
        return `<article class="ws-turn">
          <div class="ws-turn-kicker"><span>追问 · ${esc(r.scope)}</span><span>第 ${ti + 1} 轮</span></div>
          <div class="ws-q">${esc(t.question)}</div>
          <div class="ws-a">${esc(r.response || fu.explain || '')}
            <button type="button" class="ws-evidence-chip" data-open-ev aria-pressed="${state.right === 'sources'}"><svg class="ws-ico-sm"><use href="#ws-doc"/></svg>依据</button>
          </div>
          ${fu.display ? `<div class="ws-followup-card">
            <span style="font:var(--oe-meta);color:var(--oe-muted)">${esc(fu.title || '')}</span>
            <b>${esc(fu.display)}</b>
            <small>${esc(fu.explain || '')}${fu.method ? ' · ' + esc(fu.method) : ''}</small>
          </div>` : ''}
          ${isLast ? `<div class="ws-follow"><button type="button" class="ws-edit-btn" id="wsEditQ"><svg class="ws-ico-sm"><use href="#ws-edit"/></svg>编辑上一问</button></div>` : ''}
        </article>`;
      }
      return `<article class="ws-turn">
        <div class="ws-turn-kicker"><span>${esc(r.scope)} · 演示样本</span><span>第 ${ti + 1} 轮</span></div>
        <div class="ws-q">${esc(t.question)}</div>
        <div class="ws-a">${esc(r.answer).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')}
          <button type="button" class="ws-evidence-chip" data-open-ev aria-pressed="${state.right === 'sources'}"><svg class="ws-ico-sm"><use href="#ws-doc"/></svg>依据</button>
        </div>
        <section class="ws-card">
          <header class="ws-card-head">
            <svg class="ws-ico-sm" style="color:var(--oe-primary)"><use href="#ws-chart"/></svg>
            <b>${esc(r.title)}</b><span>· ${esc(r.unit)}</span>
            <button type="button" class="ws-card-tool" id="wsToggleFmt" aria-pressed="${state.asTable}"><svg class="ws-ico-sm"><use href="#${state.asTable ? 'ws-chart' : 'ws-table'}"/></svg>${state.asTable ? '图表' : '表格'}</button>
          </header>
          <div class="ws-card-mark"><span>${esc(r.subtitle || r.scope)}</span><strong><span>${esc(r.labels[state.cursor])}</span>${esc(fmtVal(r, curVal))}</strong></div>
          ${renderResultPlot(r, taskId)}
          <footer class="ws-card-foot"><span>${esc(r.source)}</span><span>版本 ${esc(r.version)}</span></footer>
        </section>
        ${isLast ? `<div class="ws-follow">
          ${r.prompt ? `<button type="button" class="ws-chip" id="wsFollowPrompt">${esc(r.prompt)} <svg class="ws-ico-sm"><use href="#ws-up-right"/></svg></button>` : ''}
          <button type="button" class="ws-edit-btn" id="wsEditQ"><svg class="ws-ico-sm"><use href="#ws-edit"/></svg>编辑上一问</button>
        </div>` : ''}
      </article>`;
    }).join('');

    // Scroll newest turn smoothly into view on follow-up
    if (opts.scrollBottom) {
      const s = $('#wsStream');
      requestAnimationFrame(() => { s.scrollTop = s.scrollHeight; });
    }

    // Bottom-left Conversation status
    const matCount = r.materials?.length || 4;
    $('#wsSourceStatus').innerHTML = `<button type="button" id="wsSrcStatusBtn" aria-pressed="${state.right === 'sources'}"><svg class="ws-ico-sm"><use href="#ws-doc"/></svg><span>本轮来源与依据 · ${matCount}</span><svg class="ws-ico-sm"><use href="#ws-chev-right"/></svg></button>`;

    // Bottom-right GeoView status
    $('#wsGeoStatus').dataset.preview = 'false';
    $('#wsGeoStatus').dataset.adopted = isBench ? 'false' : 'true';
    $('#wsGeoStatus').innerHTML = isRain
      ? `<div style="display:flex;justify-content:space-between"><b>小时降水 · mm</b><span>${esc(r.labels[state.cursor])}</span></div><div class="ws-legend-bar"></div><div class="ws-legend-ticks"><span>0</span><span>3.5</span><span>7</span></div>`
      : `<div style="display:flex;justify-content:space-between"><b>当前范围</b><strong>${esc(r.scope)}</strong></div><div style="display:flex;justify-content:space-between;color:var(--oe-muted)"><span>${esc(r.labels[state.cursor])}</span><strong style="color:var(--oe-primary)">${esc(fmtVal(r, curVal))}</strong></div>`;

    // Composer Rack (active conditions ONLY — no empty drawer!)
    $('#wsRack').hidden = false;
    $('#wsRackHead').innerHTML = `
      <button type="button" class="ws-tab" id="wsTabTime" aria-expanded="${state.rackOpen}"><svg class="ws-ico-sm"><use href="${isBench ? '#ws-chart' : '#ws-clock'}"/></svg>${esc(isRain ? r.labels[state.cursor] : (r.short?.[state.cursor] || r.labels[state.cursor]))}<svg class="ws-ico-sm"><use href="#ws-chev-down"/></svg></button>
      <button type="button" class="ws-tab" id="wsTabScope"><svg class="ws-ico-sm"><use href="#ws-pin"/></svg>${esc(r.scope)}</button>
    `;
    $('#wsRackPanel').hidden = !state.rackOpen;
    if (state.rackOpen) {
      $('#wsRackPanel').innerHTML = `<span>当前项：<b>${esc(r.labels[state.cursor])}</b></span><input type="range" min="0" max="${r.values.length - 1}" value="${state.cursor}" id="wsSlider" style="flex:1;min-width:120px">`;
      $('#wsSlider').oninput = e => {
        const next = +e.target.value;
        if (Number.isFinite(r.values[next])) { state.cursor = next; renderStudy(taskId, { resetTurns: false }); }
      };
    }

    // Sources panel (in-place on the right lane — real evidenceSummary & honest tones!)
    const claim = r.evidenceSummary || {};
    const maxBar = claim.indices?.length ? Math.max(...claim.indices.map(idx => Number.isFinite(r.values[idx]) ? Math.abs(r.values[idx]) : 0), 1) : 1;
    const barsHtml = isRain && claim.bars && claim.indices ? claim.indices.map((idx, j) => `
      <div><span>${esc(claim.labels?.[j] || r.labels[idx])}</span><i><em style="width:${Math.round(r.values[idx] / maxBar * 100)}%"></em></i><strong>${r.values[idx].toFixed(r.digits ?? 2)}</strong></div>
    `).join('') : '';
    $('#wsSourcesPanel').innerHTML = `
      <header class="ws-sp-head"><b>来源与依据 · ${esc(r.scope)}</b><button type="button" class="ws-card-tool" id="wsBackGlobe"><svg class="ws-ico-sm"><use href="#ws-globe"/></svg>返回地球</button></header>
      <div class="ws-sp-body">
        <div class="ws-sp-summary">
          <div>
            <div style="font:var(--oe-meta);color:var(--oe-muted)">${esc(claim.title || r.title)}</div>
            <strong>${esc(claim.display || fmtVal(r, curVal))}</strong>
            <small style="color:var(--oe-muted)">${esc(claim.context || r.scope)} · ${esc(r.version)}</small>
          </div>
          ${barsHtml
            ? `<div class="ws-sp-bars">${barsHtml}<small style="text-align:right;color:var(--oe-muted)">单位 · ${esc(r.unit)}</small></div>`
            : `<div class="ws-sp-explain">${esc(claim.explain || r.method)}</div>`}
        </div>
        ${claim.method ? `<div class="ws-sp-method">${esc(claim.method)}</div>` : ''}
        ${(r.materials || []).map(m => `
          <div class="ws-sp-item">
            <div class="ws-sp-item-top">
              <strong>${m.number ? `[${m.number}] ` : ''}${esc(m.title)}</strong>
              <span class="ws-sp-pill" data-tone="${esc(m.tone || (m.used ? 'ok' : 'neutral'))}">${esc(m.state || (m.used ? '已采用' : '仅条目'))}</span>
            </div>
            <small class="ws-sp-item-meta">${esc(m.desc || r.source)}${m.meta ? ' · ' + esc(m.meta) : ''}</small>
          </div>
        `).join('')}
      </div>
    `;

    // Wire events
    $('#wsToggleFmt')?.addEventListener('click', () => { state.asTable = !state.asTable; renderStudy(taskId, { resetTurns: false }); });
    document.querySelectorAll('[data-open-ev]').forEach(b => {
      b.onclick = () => setRight(state.right === 'sources' ? 'globe' : 'sources');
    });
    $('#wsSrcStatusBtn').onclick = () => setRight(state.right === 'sources' ? 'globe' : 'sources');
    $('#wsBackGlobe').onclick = () => setRight('globe');
    $('#wsTabTime').onclick = () => { state.rackOpen = !state.rackOpen; renderStudy(taskId, { resetTurns: false }); };
    const focusGeo = () => {
      if (isRain) flyTo(120.5, 31, '长三角 · 示意范围', { w: 118, e: 123, s: 29, n: 33 });
      else if (taskId === 'grace') flyTo(116.5, 38.5, '华北 · 示意范围', { w: 112, e: 120, s: 35, n: 42 });
      else flyTo(105, 25, '非空间任务 · 全球视野', null);
    };
    $('#wsTabScope').onclick = () => { setRight('globe'); focusGeo(); };
    $('#wsEditQ')?.addEventListener('click', () => {
      const lastQ = state.turns[state.turns.length - 1]?.question || r.question;
      ask.value = lastQ; syncSend(); ask.focus();
    });
    // Honest UX: suggestion chip fills draft -> user chooses to send -> Turn 2 appends!
    $('#wsFollowPrompt')?.addEventListener('click', () => {
      ask.value = r.prompt; syncSend(); ask.focus();
    });
    document.querySelectorAll('.ws-bar-col[data-idx], .ws-line-svg circle[data-idx]').forEach(b => {
      b.onclick = () => { state.cursor = +b.dataset.idx; renderStudy(taskId, { resetTurns: false }); };
    });

    $('#wsMobSrc').hidden = false;
    setRight(state.right);
    focusGeo();
  }

  function fmtRow(i) {
    const raw = snapshot.names[i];
    const title = Array.isArray(raw) ? raw[0] : String(raw || '').split(',')[0];
    const kind = Array.isArray(raw) ? (raw[1] || '数据线索') : (String(raw || '').includes(',') ? String(raw).split(',').slice(1).join(' · ') : '目录线索');
    return { i, title, kind, key: snapshot.keys[i] || '', located: true };
  }

  function selectGridCell(cell) {
    if (typeof hideSuggest === 'function') hideSuggest();
    selectedCell = cell;
    selectedAdopted = false;
    hoveredCell = null;
    updateHoverPill(null);
    state.facet = 'all';
    if (state.stage === 'home') setStage('active');
    renderDiscovery(`${cellLabel(cell)} · 网格线索`, cell);
    drawGlobe();
  }

  function renderDiscovery(query, cell = null) {
    state.mode = 'discovery';
    state.query = query;
    let fullList;
    if (cell) {
      fullList = cell.ids.slice(0, 12).map(fmtRow);
    } else {
      const lower = query.toLowerCase();
      const hits = snapshot.names.map((_, i) => fmtRow(i))
        .filter(x => /气温|温度|china|中国/.test(lower) ? /气温|temperature|temp/i.test(x.title) : x.title.toLowerCase().includes(lower))
        .slice(0, 8);
      fullList = hits.length ? hits : snapshot.names.slice(0, 5).map((_, i) => fmtRow(i));
    }
    const locatedList = fullList.filter(x => x.located);
    const list = state.facet === 'located' ? locatedList : fullList;
    const isCell = !!cell;
    const isAdopted = isCell && selectedAdopted;

    $('#wsStream').innerHTML = `
      <div class="ws-disc-head">
        <h2>${esc(query)}</h2>
        <div class="ws-disc-meta">
          <b>${isCell ? `该 H3 网格含 ${cell.count} 条目录线索` : fullList.length + ' 条目录线索 · 可用性待核'}</b>
          <span>${isCell ? cellLabel(cell) : '近似范围 · 中国'}</span>
        </div>
        ${isCell ? `
        <div class="ws-scope-banner" data-adopted="${isAdopted}">
          <span>${isAdopted ? `已采用网格范围：<b>${esc(cellLabel(cell))}</b>` : `预览范围（未采用）：<b>${esc(cellLabel(cell))}</b>`}</span>
          <div class="ws-scope-actions">
            ${isAdopted ? '' : '<button type="button" class="ws-btn-sm primary" id="wsAdoptCell">采用此网格</button>'}
            <button type="button" class="ws-btn-sm" id="wsClearCell">清除</button>
          </div>
        </div>` : ''}
        <div class="ws-facets">
          <button type="button" data-facet="all" aria-pressed="${state.facet === 'all'}">全部 ${fullList.length}</button>
          <button type="button" data-facet="located" aria-pressed="${state.facet === 'located'}">可定位 ${locatedList.length}</button>
        </div>
      </div>
      ${list.map(x => `
        <div class="ws-row">
          <b>${esc(x.title)}</b>
          <small>${esc([x.kind, x.key || '仅题录'].filter(Boolean).join(' · '))}</small>
          <div class="ws-row-actions">
            ${cell?.place?.suggest
              ? `<button type="button" class="ws-link-btn" data-open-task="${cell.place.suggest}">查看「${esc(cell.place.suggestLabel)}」示例 ↗</button>`
              : '<button type="button" class="ws-link-btn" data-open-task="rain">在工作台查看示例 ↗</button>'}
          </div>
        </div>
      `).join('')}
      <div class="ws-follow" style="margin-top:14px">
        <button type="button" class="ws-edit-btn" id="wsEditDisc"><svg class="ws-ico-sm"><use href="#ws-edit"/></svg>修改问题</button>
      </div>
    `;

    $('#wsRack').hidden = false;
    $('#wsRackHead').innerHTML = `<button type="button" class="ws-tab" data-preview="${!isAdopted}"><svg class="ws-ico-sm"><use href="#ws-pin"/></svg>${esc(isCell ? cellLabel(cell) : '中国（近似）')}${isAdopted ? '' : ' · 预览'}</button>`;
    $('#wsRackPanel').hidden = true;
    $('#wsSourceStatus').innerHTML = `<button type="button" id="wsSrcHint" aria-pressed="false" disabled style="cursor:default"><svg class="ws-ico-sm"><use href="#ws-doc"/></svg><span>目录线索 · ${isCell ? cell.count : fullList.length} 条</span></button>`;
    $('#wsGeoStatus').dataset.preview = isAdopted ? 'false' : 'true';
    $('#wsGeoStatus').dataset.adopted = isAdopted ? 'true' : 'false';
    $('#wsGeoStatus').innerHTML = isAdopted
      ? `<div style="display:flex;justify-content:space-between"><span style="color:var(--oe-primary);font-weight:600">当前网格范围</span><strong>${esc(cellLabel(cell))}</strong></div><small style="color:var(--oe-muted)">已按 H3 网格筛选 ${cell.count} 条线索</small>`
      : `<div style="display:flex;justify-content:space-between"><span style="color:var(--oe-pending);font-weight:600">预览范围</span><strong>${esc(isCell ? cellLabel(cell) : '中国')}</strong></div><small style="color:var(--oe-muted)">${isCell ? '点击「采用此网格」正式筛选' : '网格为目录定位，不代表实测覆盖'}</small>`;
    $('#wsMobSrc').hidden = true;

    $('#wsEditDisc').onclick = () => { ask.value = query; syncSend(); ask.focus(); };
    $('#wsAdoptCell')?.addEventListener('click', () => { selectedAdopted = true; renderDiscovery(query, cell); drawGlobe(); reportAct(); });
    $('#wsClearCell')?.addEventListener('click', () => { selectedCell = null; selectedAdopted = false; renderDiscovery('2019 年中国气温', null); drawGlobe(); reportAct(); });
    document.querySelectorAll('.ws-facets button[data-facet]').forEach(b => {
      b.onclick = () => { state.facet = b.dataset.facet; renderDiscovery(query, cell); };
    });
    document.querySelectorAll('[data-open-task]').forEach(b => {
      b.onclick = () => {
        const tid = b.dataset.openTask;
        state.cursor = tid === 'rain' ? 16 : tid === 'grace' ? 30 : 1;
        state.asTable = tid === 'grace';
        state.right = 'globe';
        renderStudy(tid);
      };
    });

    setRight('globe');
    if (cell) flyTo(cell.lon, cell.lat, `${isAdopted ? '已采用' : '预览'} · ${cellLabel(cell)}`, null);
    else flyTo(105, 35, '近似筛选 · 中国', { w: 74, e: 135, s: 18, n: 53 });
  }

  function launch(q) {
    const text = (q || '').trim();
    if (!text) return;
    if (typeof hideSuggest === 'function') hideSuggest();
    ask.value = ''; syncSend();

    // Check if user submitted a follow-up question in the active study task!
    if (state.stage === 'active' && state.mode === 'study') {
      const curTask = taskById(state.taskId);
      const r = curTask?.results[0];
      if (r && r.prompt && (text === r.prompt || /占全天|缺测|对照/.test(text))) {
        state.turns.push({ kind: 'followup', question: text });
        renderStudy(state.taskId, { resetTurns: false, scrollBottom: true });
        return;
      }
    }

    setStage('active');
    if (/降水|长三角|rain/i.test(text)) { state.cursor = 16; state.asTable = false; renderStudy('rain'); }
    else if (/grace|地下水|华北/i.test(text)) { state.cursor = 30; state.asTable = true; renderStudy('grace'); }
    else if (/模型|评估|准确率|bench/i.test(text)) { state.cursor = 1; state.asTable = false; renderStudy('bench'); }
    else { selectedCell = null; selectedAdopted = false; renderDiscovery(text, null); }
    reportAct();
  }

  send.onclick = () => launch(ask.value);
  ask.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && !e.shiftKey) { e.preventDefault(); launch(ask.value); }
  });
  // Focus-only suggestions dropdown for the spotless Frame 0 home screen
  const suggest = document.createElement('div');
  suggest.id = 'wsSuggest';
  suggest.className = 'ws-suggest';
  suggest.hidden = true;
  suggest.setAttribute('role', 'listbox');
  suggest.innerHTML = `
    <button type="button" role="option" data-starter="rain"><span>长三角逐时降水</span><small>工作台示例</small></button>
    <button type="button" role="option" data-starter="grace"><span>华北 GRACE 地下水</span><small>缺测与表格</small></button>
    <button type="button" role="option" data-starter="bench"><span>模型评估对照</span><small>分类对比</small></button>
    <button type="button" role="option" data-starter="temp"><span>2019 年中国气温</span><small>目录线索</small></button>
  `;
  $('#wsDock .oe-composer').append(suggest);

  function hideSuggest() { suggest.hidden = true; ask.setAttribute('aria-expanded', 'false'); }
  function maybeShowSuggest() {
    if (state.stage === 'home' && !ask.value.trim()) {
      suggest.hidden = false;
      ask.setAttribute('aria-expanded', 'true');
    } else {
      hideSuggest();
    }
  }
  ask.setAttribute('aria-controls', 'wsSuggest');
  ask.setAttribute('aria-expanded', 'false');
  ask.addEventListener('focus', maybeShowSuggest);
  ask.addEventListener('input', () => {
    if (ask.value.trim()) hideSuggest();
    else maybeShowSuggest();
  });
  ask.addEventListener('blur', () => { setTimeout(() => { if (!suggest.contains(document.activeElement)) hideSuggest(); }, 120); });
  ask.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !suggest.hidden) { e.stopPropagation(); hideSuggest(); }
  });
  suggest.addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-starter]');
    if (!b) return;
    e.preventDefault(); // keep focus transition crisp
    hideSuggest();
    const map = { rain: '长三角逐时降水', grace: '华北 GRACE 地下水', bench: '模型评估对照', temp: '2019 年中国气温' };
    launch(map[b.dataset.starter]);
  });

  document.querySelectorAll('[data-starter]').forEach(b => {
    if (suggest.contains(b)) return;
    b.onclick = () => {
      const map = { rain: '长三角逐时降水', grace: '华北 GRACE 地下水', bench: '模型评估对照', temp: '2019 年中国气温' };
      launch(map[b.dataset.starter]);
    };
  });
  $('#wsHome').onclick = () => setStage('home');
  $('#wsNew').onclick = () => { $('#wsAddMenu')?.setAttribute('hidden', ''); setStage('home'); };
  $('#wsResetGlobe').onclick = () => {
    selectedCell = null; selectedAdopted = false;
    flyTo(105, 25, '视野中心 · 中国', null);
    drawGlobe();
  };

  // Composer "+" opens a compact sample/reset popover
  const addMenu = document.createElement('div');
  addMenu.id = 'wsAddMenu';
  addMenu.className = 'ws-add-menu';
  addMenu.hidden = true;
  addMenu.setAttribute('role', 'menu');
  addMenu.innerHTML = `
    <button type="button" role="menuitem" data-pick="rain"><span>长三角逐时降水</span><small>柱状图</small></button>
    <button type="button" role="menuitem" data-pick="grace"><span>华北 GRACE 地下水</span><small>缺测表</small></button>
    <button type="button" role="menuitem" data-pick="bench"><span>模型评估对照</span><small>分类柱</small></button>
    <button type="button" role="menuitem" data-pick="temp"><span>2019 年中国气温</span><small>目录</small></button>
    <hr>
    <button type="button" role="menuitem" data-pick="home"><span>回到首屏起点</span></button>
  `;
  $('#wsDock .oe-composer').append(addMenu);
  $('#wsAdd').onclick = e => {
    e.stopPropagation();
    const open = addMenu.hidden;
    addMenu.hidden = !open;
    $('#wsAdd').setAttribute('aria-expanded', String(open));
  };
  addMenu.addEventListener('click', e => {
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    addMenu.hidden = true;
    $('#wsAdd').setAttribute('aria-expanded', 'false');
    const p = b.dataset.pick;
    if (p === 'home') setStage('home');
    else launch({ rain: '长三角逐时降水', grace: '华北 GRACE 地下水', bench: '模型评估对照', temp: '2019 年中国气温' }[p]);
  });
  document.addEventListener('click', e => {
    if (!addMenu.hidden && !e.target.closest('#wsDock')) {
      addMenu.hidden = true;
      $('#wsAdd').setAttribute('aria-expanded', 'false');
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !addMenu.hidden) {
      addMenu.hidden = true;
      $('#wsAdd').setAttribute('aria-expanded', 'false');
    }
  });

  document.querySelectorAll('#wsMobileViews button').forEach(b => {
    b.onclick = () => {
      state.mview = b.dataset.mview;
      document.body.dataset.mview = state.mview;
      syncMobileTabs();
      if (state.mview === 'sources') setRight('sources');
      else if (state.mview === 'globe') { state.right = 'globe'; $('#wsGlobeWrap').hidden = false; $('#wsSourcesPanel').hidden = true; requestAnimationFrame(drawGlobe); }
    };
  });

  function applyAct(act) {
    if (act === 'discovery') { state.facet = 'all'; selectedCell = null; selectedAdopted = false; launch('2019 年中国气温'); }
    else if (act === 'study') { state.right = 'globe'; setStage('active'); state.cursor = 16; state.asTable = false; renderStudy('rain'); }
    else if (act === 'sources') { state.right = 'sources'; setStage('active'); state.cursor = 16; state.asTable = false; renderStudy('rain'); }
    else if (act === 'grace') { state.right = 'globe'; setStage('active'); state.cursor = 30; state.asTable = true; renderStudy('grace'); }
    else if (act === 'bench') { state.right = 'globe'; setStage('active'); state.cursor = 1; state.asTable = false; renderStudy('bench'); }
    else { setStage('home'); }
    reportAct();
  }

  window.addEventListener('message', e => {
    if (e.data && typeof e.data.oeAct === 'string') applyAct(e.data.oeAct);
  });

  // Hide redundant brand header when embedded inside root index.html iframe
  if (window.parent && window.parent !== window) {
    document.body.dataset.embedded = 'true';
  }

  // Boot from optional ?act= param (defaults to Frame 0: Home = Empty Workbench)
  const initAct = new URLSearchParams(location.search).get('act');
  if (initAct) applyAct(initAct);
  else setStage('home');
  requestAnimationFrame(drawGlobe);
  requestAnimationFrame(ambientTick);
})();
