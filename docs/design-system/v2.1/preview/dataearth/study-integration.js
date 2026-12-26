/* OneEarth V2.1 · DataEarth Study Integration Bridge (window.OEDataEarth)
 * Connects OEDataEarthAdapter + OEDataEarthGlobe + OEResourceListQ (05A.3) + OEComparisonGeo (05A.2)
 * cleanly into V2.0's single-document app.html WITHOUT mutating V2.0's 78 cases / 32 studies / 5 tasks.
 * Storage namespace: oneearth/v2.1/de-studyset/ (isolated from V2.0).
 */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const STUDY_SET_PREFIX = 'oneearth/v2.1/de-studyset/';
  const STUDY_SET_INDEX_KEY = 'oneearth/v2.1/de-studyset-index';
  const DE_SESSION_KEY = 'oneearth:v2.1:resume:session:' + location.pathname;

  const ICONS_FALLBACK = {
    info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v6m0-10v.4',
    close: 'M6 6l12 12M6 18 18 6',
    check: 'M5 13l4 4L19 7',
    home: 'M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z'
  };

  function boot() {
    if (!window.OEDataEarthAdapter || !window.OEResourceListQ || !window.OEComparisonGeo || !window.OEDataEarthGlobe) return;

    const adapter = window.OEDataEarthAdapter.createAdapter();
    const RL = window.OEResourceListQ;
    const CMP = window.OEComparisonGeo;
    const { esc, fmt, clean, clamp, doiLink, trimClean, formatQuote, coordsText, bboxText, ROLES, REASONS, VERIFIED_RECS } = adapter;

    // Fetch official kit/icons.json paths from OEIcons (exposed in app.html or inline kit icons)
    let ICONS = window.OE_ICONS || {};
    function glyphPath(glyph) {
      return ICONS[glyph]?.path || ICONS_FALLBACK[glyph] || ICONS_FALLBACK.info;
    }
    function svgIcon(glyph, cls = 'oe-icon') {
      return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${esc(glyphPath(glyph))}"/></svg>`;
    }
    function iconBtn(cmd, glyph, label, key = '', extra = '', cls = '') {
      return `<button type="button" class="oe-action-icon ${cls}" data-cmd="${cmd}" data-key="${esc(key)}" data-glyph="${glyph}" data-tip="${esc(label)}" aria-label="${esc(label)}" title="${esc(label)}" ${extra}>${svgIcon(glyph)}</button>`;
    }

    const body = document.body;
    const studyScroll = $('#studyScroll');
    const getObjectStage = () => $('#objectStage');
    const sourceCard = $('#source');
    const legendCard = $('#legend');
    const desk = $('#desk');
    const rack = $('#rack');
    const tabsEl = $('#tabs');
    const collapseBox = $('#collapseBox');
    const panel = $('#panel');
    const askInput = $('#askInput');
    const suggestionsEl = $('#suggestions');
    const addBtn = $('#appAdd');
    const toolsEl = $('#tools');
    const noticeEl = $('#appNotice');
    const geoInfoDialog = $('#geoInfo');
    const mobSrcBtn = $('#appMobSrc');
    const mobile = matchMedia('(max-width: 780px)');

    let toastTimer = null;
    function toast(msg, ms = 2200) {
      if (!noticeEl) return;
      noticeEl.textContent = msg;
      noticeEl.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { noticeEl.hidden = true; }, ms);
    }

    const state = {
      active: false,
      viewKind: 'search',       // 'search' | 'cell' | 'arc' | 'catalog' | 'study32'
      searchTerm: '',
      returnSearch: null,       // { term, count }
      activeCell: null,
      activeArc: null,
      activeStudy32: null,
      study32FocusIdx: -1,
      study32HainaOnly: false,
      study32Turns: [],
      hainaOnly: false,
      hainaAccess: '',
      hainaFocusId: null,
      selectedRec: null,
      locatedRecId: null,
      peekRecId: null,
      inlinePeek: null,
      year: 2026,
      singleYear: false,
      playingYears: false,
      playTimer: null,
      spatialMode: 'center',    // 'center' | 'bbox'
      showLayer: true,
      showStudyBbox: true,
      showCatalogBbox: true,
      geoDetailOpen: false,
      openTray: null,           // null | 'time' | 'spatial' | 'scope'
      brushIds: null,
      topicFilter: -1,
      rlSort: 'default',
      rlCollapsed: false,
      cmpCollapsed: false,
      foldedCards: new Set(),
      listLimit: 30,
      unmappedOnly: false,
      selectedIds: new Set(),
      carriedRefs: [],
      refMode: 'in_refs',       // 'in_refs' | 'global_context'
      studySetTaskKey: '',
      studySet: [],
      reuseKeys: new Set(),
      undoDrop: null,
      objStack: [],
      objWide: false,
      maxMap: false,
      zoom: 1,
      mview: 'left',
      savedScroll: 0,
      addMenuOpen: false
    };

    const scopeRegistry = new Map();
    let scopeSeq = 0;
    function registerRlScope(payload) {
      const id = 'rl_' + (++scopeSeq);
      scopeRegistry.set(id, payload);
      return id;
    }
    const doiScopeRegistry = new Map();
    let doiScopeSeq = 0;
    function registerDoiScope(payload) {
      const id = 'ds_' + (++doiScopeSeq);
      doiScopeRegistry.set(id, payload);
      return id;
    }

    let lastRlRecords = [];

    // ---- Task-isolated persistent Study Set (namespace: oneearth/v2.1/de-studyset/) ----
    function getCurrentTask() {
      if (state.viewKind === 'study32' && state.activeStudy32) {
        return { key: 'study32:' + state.activeStudy32.key, label: state.activeStudy32.title.slice(0, 28) };
      }
      if (state.viewKind === 'cell' && state.activeCell) {
        return { key: 'cell:' + state.activeCell.id, label: '网格 ' + (state.activeCell.label || state.activeCell.id.slice(0, 9)) };
      }
      if (state.viewKind === 'arc' && state.activeArc) {
        const k = clean(state.activeArc.doi || state.activeArc.qk || 'pair');
        return { key: 'arc:' + k, label: state.activeArc.doi ? '对照 ' + state.activeArc.doi : '同问题多资料网络' };
      }
      if (state.viewKind === 'catalog') {
        const q = clean(state.searchTerm);
        return { key: 'catalog:' + (q || 'all'), label: state.searchTerm ? '目录“' + state.searchTerm + '”' : '完整目录' };
      }
      const q = clean(state.searchTerm);
      if (q) return { key: 'search:' + q, label: '检索“' + state.searchTerm + '”' };
      return { key: 'global', label: '全球分布' };
    }
    function loadStudySetForTask(taskKey) {
      try { const raw = JSON.parse(localStorage.getItem(STUDY_SET_PREFIX + taskKey) || '[]'); return Array.isArray(raw) ? raw : []; } catch { return []; }
    }
    function loadStudySetIndex() {
      try { const raw = JSON.parse(localStorage.getItem(STUDY_SET_INDEX_KEY) || '{}'); return raw && typeof raw === 'object' ? raw : {}; } catch { return {}; }
    }
    function saveStudySet() {
      const task = getCurrentTask();
      try {
        localStorage.setItem(STUDY_SET_PREFIX + task.key, JSON.stringify(state.studySet));
        const idx = loadStudySetIndex();
        if (state.studySet.length > 0) idx[task.key] = { label: task.label, count: state.studySet.length };
        else delete idx[task.key];
        localStorage.setItem(STUDY_SET_INDEX_KEY, JSON.stringify(idx));
      } catch {}
    }
    function syncTaskStudySet() {
      const task = getCurrentTask();
      if (state.studySetTaskKey !== task.key) {
        state.studySetTaskKey = task.key;
        state.studySet = loadStudySetForTask(task.key);
        state.reuseKeys.clear();
        state.undoDrop = null;
      }
    }
    function hasInStudySet(kind, key) {
      return state.studySet.some(it => it.kind === kind && it.key === key);
    }
    const studyKindLabel = kind => kind === 'haina' ? '海纳实体数据' : (kind === 'dataset' ? '数据集' : '论文依据');
    function addToStudySet(item) {
      syncTaskStudySet();
      if (hasInStudySet(item.kind, item.key)) { pushObjectView({ view: 'collection' }); return; }
      state.studySet.push(item);
      state.undoDrop = null;
      saveStudySet();
      toast(`已收藏${studyKindLabel(item.kind)}到当前任务研究集`);
      renderAll(true);
    }
    function exportStudySetCsv() {
      const task = getCurrentTask();
      const enc = v => '"' + String(v ?? '').replaceAll('"', '""') + '"';
      const rows = [['任务', '类型', '标识', '标题', '说明'], ...state.studySet.map(it => [task.label, studyKindLabel(it.kind), it.key, it.title, it.sub])];
      const blob = new Blob(['\uFEFF' + rows.map(r => r.map(enc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'OneEarth-研究集.csv'; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      toast('已导出研究集 CSV');
    }

    // ---- Filtering & Context Records ----
    function recordVisibleInYear(x) {
      if (state.spatialMode === 'bbox') return true;
      return state.singleYear ? x.year === state.year : x.year <= state.year;
    }
    function isRefScopeActive() {
      return state.carriedRefs.length > 0 && state.refMode === 'in_refs';
    }
    function recordMatchesCarriedRefs(x) {
      if (!state.carriedRefs.length) return true;
      return state.carriedRefs.some(ref =>
        (Array.isArray(ref.recIds) && ref.recIds.includes(x.id)) ||
        (ref.doi && clean(ref.doi) === clean(x.doi))
      );
    }
    function getContextBaseRecords() {
      let pool = [];
      if (state.viewKind === 'cell' && state.activeCell) {
        pool = (adapter.cellRecords.get(state.activeCell.id) || []).slice();
      } else if (state.viewKind === 'arc' && state.activeArc) {
        if (state.activeArc.kind === 'joint') {
          pool = (adapter.qMap.get(state.activeArc.qk) || []).slice();
        } else if (Array.isArray(state.activeArc.scopedIds) && state.activeArc.scopedIds.length) {
          const s = new Set(state.activeArc.scopedIds);
          pool = (adapter.doiMap.get(state.activeArc.doi) || []).filter(r => s.has(r.id));
        } else {
          pool = (adapter.doiMap.get(state.activeArc.doi) || []).slice();
        }
      } else if (state.viewKind === 'catalog' || state.viewKind === 'study32') {
        pool = [];
      } else {
        const src = isRefScopeActive() ? adapter.items.filter(recordMatchesCarriedRefs) : adapter.items;
        const m = state.searchTerm ? adapter.makeMatcher(state.searchTerm) : () => true;
        pool = src.filter(x => m(x.text));
      }
      return pool.filter(x => recordVisibleInYear(x) && (state.topicFilter < 0 || x.topic === state.topicFilter));
    }
    function getVisibleRecords() {
      const base = getContextBaseRecords();
      if (!state.brushIds) return base;
      return base.filter(x => state.brushIds.has(x.id));
    }

    function getFocusCellIds() {
      if (state.viewKind === 'study32' && state.activeStudy32) {
        if (state.study32FocusIdx >= 0) {
          const it = state.activeStudy32.items[state.study32FocusIdx];
          if (it?.cells?.length) return new Set(it.cells);
        }
        return state.activeStudy32.markCells?.length ? new Set(state.activeStudy32.markCells) : null;
      }
      if (state.hainaFocusId) {
        const h = adapter.hainaById?.get(String(state.hainaFocusId));
        if (h?.cells?.length) return new Set(h.cells);
      }
      if (state.viewKind === 'cell' && state.activeCell) {
        return new Set([state.activeCell.id]);
      }
      if (state.viewKind === 'catalog') return null;
      const vis = getVisibleRecords();
      const ids = new Set(vis.map(r => r.grid).filter(Boolean));
      if (state.viewKind === 'search' && state.searchTerm && (state.hainaOnly || adapter.isHainaQuery?.(state.searchTerm) || !ids.size)) {
        for (const h of adapter.searchHaina(state.searchTerm, { access: state.hainaAccess })) {
          for (const cid of h.cells) ids.add(cid);
        }
      }
      return ids.size && (state.searchTerm || state.activeArc || state.brushIds || isRefScopeActive() || state.hainaOnly) ? ids : null;
    }

    // ---- Initialize Living Globe Overlay Layer ----
    const globe = window.OEDataEarthGlobe.createGlobeLayer({
      adapter,
      getState: () => state,
      getContextBase: getContextBaseRecords,
      getVisible: getVisibleRecords,
      getFocusCellIds,
      onOpenGold: rec => openGold(rec),
      onOpenCell: cell => openCell(cell),
      onOpenDoiArc: opts => openArc(opts),
      onBrushDone(hits, total) {
        state.brushIds = hits;
        state.listLimit = 30;
        if (state.selectedRec && !hits.has(state.selectedRec.id)) state.selectedRec = null;
        if (state.locatedRecId != null && !hits.has(state.locatedRecId)) state.locatedRecId = null;
        if (state.maxMap) { state.maxMap = false; body.removeAttribute('data-max-map'); }
        renderAll(false);
        const hitDois = new Set([...hits].map(id => adapter.recById.get(id)?.doi).filter(Boolean)).size;
        toast(hits.size ? `框选命中 ${fmt(hits.size)} / ${fmt(total)} 条关联（${fmt(hitDois)} 个 DOI）` : `框选范围 0 / ${fmt(total)} 条命中（已清除旧范围与连线）`);
      }
    });

    function addMap(m, k, v) { if (!m.has(k)) m.set(k, []); m.get(k).push(v); }
    function pickRepresentativeRecords(list, maxN = 4) {
      const out = [], seenPaper = new Set(), seenGrid = new Set();
      const scored = [...list].sort((a, b) => {
        const sa = (VERIFIED_RECS[a.id] ? 6 : 0) + (a.story ? 4 : 0) + (a.r[18] ? 2 : 0) + (a.r[17] ? 1 : 0);
        const sb = (VERIFIED_RECS[b.id] ? 6 : 0) + (b.story ? 4 : 0) + (b.r[18] ? 2 : 0) + (b.r[17] ? 1 : 0);
        return sb - sa;
      });
      for (const x of scored) {
        if (seenPaper.has(x.p)) continue;
        if (out.length < maxN && (!seenGrid.has(x.grid) || scored.length <= maxN * 2)) {
          out.push(x); seenPaper.add(x.p); seenGrid.add(x.grid);
        }
        if (out.length >= maxN) break;
      }
      for (const x of scored) { if (out.length >= maxN) break; if (!out.includes(x)) out.push(x); }
      return out;
    }

    function pickBestPair(list, pairIdx = 0) {
      const byPaper = new Map();
      for (const r of list) { if (!byPaper.has(r.p)) byPaper.set(r.p, r); }
      const reps = [...byPaper.values()];
      if (reps.length < 2) return [reps[0] || list[0] || null, list[1] || null];
      // Prefer cross-cell pair if available, else same-cell pair strictly inside `list`!
      const pairs = [];
      for (let i = 0; i < reps.length; i++) {
        for (let j = i + 1; j < reps.length; j++) {
          const same = reps[i].grid === reps[j].grid;
          const vScore = (VERIFIED_RECS[reps[i].id] ? 2 : 0) + (VERIFIED_RECS[reps[j].id] ? 2 : 0);
          pairs.push([reps[i], reps[j], (same ? 0 : 5) + vScore]);
        }
      }
      pairs.sort((a, b) => b[2] - a[2] || a[0].id - b[0].id);
      const chosen = pairs[pairIdx % pairs.length];
      return [chosen[0], chosen[1]];
    }

    function buildMergedRefsFromRecIds(recIds) {
      const byDoi = new Map();
      for (const id of recIds) {
        const x = adapter.recById.get(Number(id));
        if (!x) continue;
        const dk = clean(x.doi);
        if (!byDoi.has(dk)) byDoi.set(dk, { doi: x.doi, recs: [] });
        const bucket = byDoi.get(dk);
        if (!bucket.recs.some(r => r.id === x.id)) bucket.recs.push(x);
      }
      const refs = [];
      for (const [dk, { doi, recs }] of byDoi.entries()) {
        const dsName = trimClean(adapter.shortDatasetTitle(recs[0]), 24);
        const places = [...new Set(recs.map(r => adapter.extractRegionPeriodZh(r).region).filter(Boolean))];
        const label = recs.length > 1
          ? `${dsName} · ${places.slice(0, 2).join('、')}${places.length > 2 ? '等' : ''}（合并 ${recs.length} 条关联）`
          : `${dsName}（依据 #${recs[0].id}）`;
        refs.push({ key: 'doi:' + dk, kind: 'evidence', doi, recId: recs[0].id, recIds: recs.map(r => r.id), paperIds: [...new Set(recs.map(r => r.p))], places, label });
      }
      return refs;
    }

    // ---- Enter / Leave DataEarth Mode cleanly inside app.html ----
    function enterDataEarthShell(taskId = 'de', directory = null) {
      if (!state.active) {
        // Leave any active V2.0 case cleanly via OEApp
        window.OEApp?.enterDataEarth?.(taskId, directory);
        state.active = true;
        body.setAttribute('data-de-active', '');
        body.dataset.stage = 'study';
        syncViewport();
        body.removeAttribute('data-reading');
        body.removeAttribute('data-rc-panel');
        body.removeAttribute('data-sources');
        body.removeAttribute('data-wide');
        body.removeAttribute('data-list-canvas');
        body.dataset.right = 'spatial';
        body.dataset.mview = state.mview;

        // Move #desk into docked position & show study chrome
        if (desk && desk.parentElement !== body) body.appendChild(desk);
        if ($('#appHero')) $('#appHero').hidden = true;
        if ($('#appCases')) $('#appCases').hidden = true;
        if ($('#appBackGlobe')) $('#appBackGlobe').hidden = true;
        if ($('#appAbout')) $('#appAbout').hidden = true;
        if ($('#appManualLink')) $('#appManualLink').hidden = true;
        if ($('#evidenceStage')) $('#evidenceStage').hidden = true;
        if ($('#stage')) $('#stage').hidden = false;
        if (studyScroll) studyScroll.hidden = false;
        if ($('#appMobSrc')) $('#appMobSrc').hidden = false;
        if (addBtn) addBtn.hidden = false;
        if (rack) rack.hidden = false;
        if (sourceCard) sourceCard.hidden = false;
        if (legendCard) legendCard.hidden = false;
        if (toolsEl) toolsEl.hidden = mobile.matches;
        if (askInput) {
          askInput.placeholder = '查找研究区、问题或 DOI…';
          askInput.parentElement?.classList.add('oe-writing');
          askInput.parentElement?.dispatchEvent(new Event('oe-stage'));
        }
        if (desk) desk.dataset.composerWidth = state.openTray ? 'expanded' : 'compact';
        window.OEGlobe?.finishOpening?.();
        window.OEGlobe?.clearStudyOverlay?.();
        globe?.setActive(true);
        requestAnimationFrame(() => window.OEGlobe?.resize?.());
      } else if (window.OEApp?.state) {
        window.OEApp.state.stage = 'study';
        window.OEApp.state.taskId = taskId;
        window.OEApp.state.directory = directory;
      }
    }

    function leave() {
      cancelPendingRoute();
      if (!state.active) return;
      stopYearPlayback();
      closeAddMenu();
      globe?.setActive(false);
      state.active = false;
      state.activeStudy32 = null;
      state.study32FocusIdx = -1;
      state.study32Turns = [];
      state.hainaFocusId = null;
      state.objStack = [];
      state.objWide = false;
      state.openTray = null;
      state.maxMap = false;
      body.removeAttribute('data-de-active');
      body.removeAttribute('data-de-panel');
      body.removeAttribute('data-de-brushing');
      body.removeAttribute('data-max-map');
      const objectStage = getObjectStage();
      if (objectStage) { objectStage.hidden = true; objectStage.innerHTML = ''; }
      const gc = $('#grid-card');
      if (gc?.classList.contains('is-de')) { gc.className = 'grid-card'; gc.style.transform = ''; gc.setAttribute('aria-hidden', 'true'); }
      if ($('#deBrushBanner')) $('#deBrushBanner').hidden = true;
      if (tabsEl) tabsEl.innerHTML = '';
      if (panel) { panel.hidden = true; panel.innerHTML = ''; }
      if (collapseBox) collapseBox.innerHTML = '';
      if (sourceCard) sourceCard.contentSignature = null;
      if (legendCard) legendCard.contentSignature = null;
    }

    function stopYearPlayback() {
      if (state.playTimer) { clearInterval(state.playTimer); state.playTimer = null; }
      state.playingYears = false;
    }
    function closeAddMenu() {
      state.addMenuOpen = false;
      addBtn?.setAttribute('aria-expanded', 'false');
      $('.app-add-menu')?.remove();
    }

    let routeSeq = 0;
    let pendingRoute = null; // { seq, label, fn }
    let loadingLabel = '';

    function cancelPendingRoute() {
      routeSeq++;
      pendingRoute = null;
      loadingLabel = '';
    }

    function clearComposerInput() {
      if (!askInput) return;
      askInput.value = '';
      askInput.style.height = '';
      askInput.removeAttribute('aria-activedescendant');
      askInput.dispatchEvent(new Event('input', { bubbles: true }));
      window.OEApp?.syncSend?.();
      if (suggestionsEl) { suggestionsEl.hidden = true; suggestionsEl.replaceChildren(); }
      sugIdx = -1;
      globe?.setLandingPreview?.(null);
      askInput.blur();
    }

    const INHERITED_TASK_MATCHERS = [
      { id: 'rain', label: '逐时降水', re: /逐时降水|长三角.*降水/ },
      { id: 'nwp', label: '西北太平洋', re: /西北太平洋/ },
      { id: 'grace', label: 'GRACE 地下水', re: /GRACE|地下水|华北.*距平/i },
      { id: 'bench', label: '模型评估', re: /模型评估/ },
      { id: 'audit', label: '资料清点', re: /资料清点/ }
    ];

    function findCuratedTask(term) {
      const q = String(term || '').trim();
      if (!q) return null;
      const cases = window.OE20Cases || {};
      const qClean = q.replace(/^#/, '');
      if (Object.prototype.hasOwnProperty.call(cases, qClean)) {
        return { id: qClean, label: cases[qClean].label, q: cases[qClean].q, kind: 'case', matchKind: 'direct' };
      }
      const qLow = q.toLowerCase();
      // Pass 1: Direct task/case match (exact label, unique label substring >= 3 chars, or exact full question)
      for (const [id, c] of Object.entries(cases)) {
        if (c.label === q || c.q === q || (q.length >= 2 && c.label.toLowerCase() === qLow)) {
          return { id, label: c.label, q: c.q, kind: 'case', matchKind: 'direct' };
        }
      }
      if (q.length >= 3) {
        const labelHits = Object.entries(cases).filter(([, c]) => c.label.toLowerCase().includes(qLow));
        if (labelHits.length === 1) {
          const [id, c] = labelHits[0];
          return { id, label: c.label, q: c.q, kind: 'case', matchKind: 'direct' };
        }
      }
      for (const t of INHERITED_TASK_MATCHERS) {
        if (t.re.test(q)) return { id: t.id, label: t.label, q: t.label, kind: 'task', matchKind: 'direct' };
      }
      // Pass 2: Body-only data mention (low-priority example, NOT a strong switch banner)
      if (q.length >= 3) {
        for (const [id, c] of Object.entries(cases)) {
          if (c.q.toLowerCase().includes(qLow)) {
            return { id, label: c.label, q: c.q, kind: 'case', matchKind: 'example' };
          }
        }
      }
      return null;
    }

    function deferUntilReady(label, fn) {
      if (adapter.loadState === 'loading' || adapter.loadState === 'error') {
        const seq = ++routeSeq;
        enterDataEarthShell('de', null);
        state.viewKind = adapter.loadState === 'error' ? 'error' : 'loading';
        loadingLabel = label || (adapter.loadState === 'error' ? '全量数据快照加载失败' : '正在载入数据地球全量快照');
        pendingRoute = { seq, label: loadingLabel, fn };
        renderAll(false);
        return true;
      }
      cancelPendingRoute();
      return false;
    }

    // ---- View Openers ----
    function openSearch(term, { preserveRefs = true } = {}) {
      const cleanTerm = String(term || '').trim();
      if (deferUntilReady(cleanTerm ? `检索“${cleanTerm}”` : '全球已定位研究分布', () => openSearch(cleanTerm, { preserveRefs }))) return;
      enterDataEarthShell('de', null);
      state.viewKind = 'search';
      state.searchTerm = cleanTerm;
      state.returnSearch = null;
      state.activeCell = null;
      state.activeArc = null;
      state.activeStudy32 = null;
      state.study32FocusIdx = -1;
      state.study32Turns = [];
      state.hainaOnly = adapter.isHainaQuery?.(state.searchTerm) || false;
      state.hainaAccess = '';
      state.hainaFocusId = null;
      state.brushIds = null;
      state.locatedRecId = null;
      state.peekRecId = null;
      state.inlinePeek = null;
      state.selectedIds.clear();
      state.objStack = [];
      state.listLimit = 30;
      if (!preserveRefs) state.carriedRefs = [];
      renderAll(false);
      const vis = getVisibleRecords();
      if (vis.length && !state.hainaOnly) globe?.frameRecords(vis);
      else {
        const hh = state.searchTerm ? adapter.searchHaina(state.searchTerm) : [];
        const hCells = [...new Set(hh.flatMap(h => h.cells))];
        if (hCells.length) globe?.frameCells(hCells);
        else window.OEGlobe?.flyTo?.(110, 28, 1.0, 620);
      }
    }

    function openCell(cell, { fromSearch = false } = {}) {
      const cellId = typeof cell === 'string' ? cell : cell?.id;
      if (deferUntilReady(`网格 ${cellId || ''}`, () => openCell(cell, { fromSearch }))) return;
      enterDataEarthShell('de', null);
      if (fromSearch && state.viewKind === 'search' && state.searchTerm) {
        state.returnSearch = { term: state.searchTerm, count: getVisibleRecords().length };
      } else if (!fromSearch) {
        state.returnSearch = null;
      }
      state.viewKind = 'cell';
      state.activeCell = typeof cell === 'string' ? globe?.byId.get(cell) : cell;
      state.activeArc = null;
      state.activeStudy32 = null;
      state.study32FocusIdx = -1;
      state.study32Turns = [];
      state.hainaOnly = false;
      state.hainaAccess = '';
      state.hainaFocusId = null;
      state.brushIds = null;
      state.locatedRecId = null;
      state.peekRecId = null;
      state.selectedIds.clear();
      state.objStack = [];
      state.listLimit = 30;
      renderAll(false);
      if (state.activeCell) window.OEGlobe?.flyTo?.(state.activeCell.lon, state.activeCell.lat, 2.35, 720);
    }

    function openStudy32(key) {
      const study = adapter.getStudy32(key);
      if (!study) {
        toast('未找到这条资料，请检查链接。');
        return false;
      }
      cancelPendingRoute();
      const qDlg = $('#questionDialog');
      if (qDlg?.open) qDlg.close();
      enterDataEarthShell('catalog', study);
      state.viewKind = 'study32';
      state.activeStudy32 = study;
      state.study32FocusIdx = -1;
      state.study32HainaOnly = false;
      state.study32Turns = [];
      state.activeCell = null;
      state.activeArc = null;
      state.hainaOnly = false;
      state.hainaAccess = '';
      state.hainaFocusId = null;
      state.brushIds = null;
      state.locatedRecId = null;
      state.peekRecId = null;
      state.inlinePeek = null;
      state.objStack = [];
      clearComposerInput();
      if (window.parent !== window) {
        window.parent.postMessage({ oeStudy: study.key, title: study.title }, '*');
      }
      renderAll(false);
      globe?.frameCells?.(study.markCells);
      return true;
    }

    function getActiveStudy32Item() {
      const study = state.activeStudy32;
      if (!study) return null;
      if (state.study32FocusIdx >= 0 && study.items[state.study32FocusIdx]) {
        return study.items[state.study32FocusIdx];
      }
      const cur = currentObj();
      if (cur?.view === 'haina' && cur.hainaId) {
        return study.items.find(it => it.haina?.hainaId === String(cur.hainaId)) || null;
      }
      if (cur?.view === 'study32-item' && cur.itemIdx != null) {
        return study.items[Number(cur.itemIdx)] || null;
      }
      if (cur?.view === 'dataset' && cur.doi) {
        return study.items.find(it => it.doi && clean(it.doi) === clean(cur.doi)) || null;
      }
      return null;
    }

    function replyStudy32(q) {
      const study = state.activeStudy32;
      if (!study) return;
      const text = String(q || '').trim();
      if (!text) return;
      const shown = state.study32HainaOnly ? study.items.filter(it => it.haina) : study.items;
      const focused = getActiveStudy32Item();
      const qNorm = clean(text);
      let target = focused;
      if (!target && qNorm.length >= 3) {
        const matched = shown.filter(it =>
          (it.doi && qNorm.includes(clean(it.doi))) ||
          (it.haina?.hainaId && qNorm.includes(clean(it.haina.hainaId))) ||
          (it.title.length >= 4 && qNorm.includes(clean(it.title)))
        );
        if (matched.length === 1) target = matched[0];
      }
      const hainaCnt = shown.filter(it => it.haina).length;
      const locatedCnt = shown.filter(it => it.cells.length > 0).length;
      let answer = '';
      let offerGlobalSearch = false;

      if (/许可|权限|申请|获取|下载|访问/.test(text)) {
        if (target) {
          const h = target.haina;
          const extra = [
            h ? `海纳编号 ${h.hainaId}` : '',
            h?.sizeLabel ? `体量 ${h.sizeLabel}` : '',
            h?.license ? `许可 ${h.license}` : '',
            target.doi ? `DOI ${target.doi}` : ''
          ].filter(Boolean).join('，');
          answer = `${target.channel} · ${target.state}${extra ? `（${extra}）` : ''}。${h ? '可在海纳实体存储详情进入海纳数据枢纽核对申请流程，' : ''}实际访问和复用权限需向提供方核实。`;
        } else {
          const pubH = shown.filter(it => it.haina?.access === 'Public').length;
          const limH = shown.filter(it => it.haina?.access === 'Limited').length;
          const doiOnly = shown.filter(it => !it.haina && it.doi).length;
          const citeOnly = shown.length - hainaCnt - doiOnly;
          const parts = [];
          if (pubH) parts.push(`${pubH} 份海纳标称公开`);
          if (limH) parts.push(`${limH} 份海纳需申请`);
          if (doiOnly) parts.push(`${doiOnly} 份为 DOI 线索`);
          if (citeOnly) parts.push(`${citeOnly} 份仅含文献题录`);
          answer = `当前专题共 ${shown.length} 份资料：${parts.join('、') || '状态待核'}。点击任意资料名或先定位单条资料可查看具体访问渠道与申请说明；实际访问和复用权限需向提供方核实。`;
        }
      } else if (/网格|覆盖|定位|范围|空间|位置/.test(text)) {
        if (target) {
          answer = target.coverage || (target.cells.length ? `目录近似定位到 ${target.cells.length} 个网格。` : '当前目录没有定位信息。');
          answer += ' 仅凭目录无法确认实测覆盖。';
        } else {
          const cellSet = new Set();
          for (const it of shown) for (const c of it.cells) cellSet.add(c);
          answer = `当前筛选 ${shown.length} 份资料中，${locatedCnt} 份已定位，合计覆盖 ${cellSet.size} 个 H3 R2 网格。仅凭目录近似定位无法确认实测覆盖。`;
        }
      } else if (/年份|时段|时间/.test(text)) {
        if (target) {
          answer = target.span
            ? `当前目录登记年份为 ${target.span}${target.haina?.yearSource ? `（来源：${target.haina.yearSource}）` : ''}。实际观测时段需向提供方核实。`
            : '当前目录快照未单列该资料的年份范围，可查看详情或原发布页核对。';
        } else {
          const withSpan = shown.filter(it => it.span);
          answer = withSpan.length
            ? `当前筛选 ${shown.length} 份资料中，${withSpan.length} 份带有登记年份：${withSpan.slice(0, 3).map(it => `${trimClean(it.title, 22)}（${it.span}）`).join('、')}${withSpan.length > 3 ? '等' : ''}。`
            : `当前筛选 ${shown.length} 份资料在离线快照中未单列年份范围，可点击资料名核对目录或 DOI 详情。`;
        }
      } else if (/多少份|几份|哪些资料|资料数量|清单|海纳/.test(text)) {
        answer = `当前筛选有 ${shown.length} 份资料，其中 ${locatedCnt} 份可定位${hainaCnt ? `，${hainaCnt} 份收录于海纳数据枢纽本地实体存储` : ''}。`;
      } else if (/论文|原文|出处|引用|doi/i.test(text)) {
        answer = `来源论文：《${study.paperTitle}》${study.paperDoi ? `（DOI ${study.paperDoi}）` : '（当前快照未提供论文 DOI）'}。可展开上方「来源论文与原文研究问题」核对原文。`;
      } else {
        answer = '离线目录没有足够的信息回答这个问题。可以查看资料详情，核对来源、定位和访问条件。';
        offerGlobalSearch = true;
      }

      state.study32Turns.push({
        q: text,
        answer,
        context: target ? trimClean(target.title, 42) : (state.study32HainaOnly ? '海纳数据枢纽筛选' : study.title),
        focusIdx: state.study32FocusIdx,
        offerGlobalSearch
      });
      renderAll(true);
      if (studyScroll) studyScroll.scrollTop = studyScroll.scrollHeight;
    }

    function openGold(rec, { fromSearch = false } = {}) {
      if (!rec) return;
      if (deferUntilReady('多资料研究问题网络', () => openGold(rec, { fromSearch }))) return;
      enterDataEarthShell('de', null);
      state.activeStudy32 = null; state.study32FocusIdx = -1; state.study32Turns = []; state.hainaFocusId = null;
      if (fromSearch && state.viewKind === 'search' && state.searchTerm) {
        state.returnSearch = { term: state.searchTerm, count: getVisibleRecords().length };
      }
      const group = (adapter.qMap.get(rec.q) || [rec]).filter(recordVisibleInYear);
      let maxOverlap = 0;
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          maxOverlap = Math.max(maxOverlap, adapter.bboxOverlapRatio(group[i].r[1], group[j].r[1]));
        }
      }
      state.viewKind = 'arc';
      state.activeArc = { kind: 'joint', qk: rec.q, recA: group[0] || rec, overlap: maxOverlap > 0.35 };
      state.activeCell = null;
      state.brushIds = null;
      state.locatedRecId = null;
      state.selectedRec = group[0] || rec;
      state.objStack = [];
      renderAll(false);
      globe?.frameRecords(group);
    }

    function openArc({ doi, scopedIds = null, scopeLabel = '', returnCtx = null, pairIds = null } = {}) {
      if (deferUntilReady(`共用数据对照 ${doi || ''}`, () => openArc({ doi, scopedIds, scopeLabel, returnCtx, pairIds }))) return;
      enterDataEarthShell('de', null);
      state.activeStudy32 = null; state.study32FocusIdx = -1; state.study32Turns = []; state.hainaFocusId = null;
      const globalList = (adapter.doiMap.get(doi) || []).filter(r => recordVisibleInYear(r) && (state.topicFilter < 0 || r.topic === state.topicFilter));
      const pool = Array.isArray(scopedIds) && scopedIds.length ? globalList.filter(r => scopedIds.includes(r.id)) : globalList;
      let recA = null, recB = null;
      if (Array.isArray(pairIds) && pairIds.length === 2) {
        recA = pool.find(r => r.id === pairIds[0]) || adapter.recById.get(pairIds[0]);
        recB = pool.find(r => r.id === pairIds[1]) || adapter.recById.get(pairIds[1]);
      }
      if (!recA || !recB) {
        if (doi === '10.24381/cds.adbb2d47' && !scopedIds && pool.some(r => r.id === 935) && pool.some(r => r.id === 911)) {
          recA = pool.find(r => r.id === 935); recB = pool.find(r => r.id === 911);
        } else {
          [recA, recB] = pickBestPair(pool, 0);
        }
      }
      state.viewKind = 'arc';
      state.activeArc = {
        kind: 'doi', doi,
        recA, recB,
        cellA: recA ? globe?.byId.get(recA.grid) : null,
        cellB: recB ? globe?.byId.get(recB.grid) : null,
        scopedIds: Array.isArray(scopedIds) && scopedIds.length ? [...scopedIds] : null,
        scopeLabel: scopeLabel || '',
        savedScopeIds: null, savedScopeLabel: '',
        returnCtx: returnCtx || null,
        focusedSide: null, pairIdx: 0, expandAll: false
      };
      state.activeCell = null;
      state.brushIds = null;
      state.locatedRecId = null;
      state.selectedRec = recA;
      state.objStack = [];
      renderAll(false);
      globe?.frameRecords([recA, recB].filter(Boolean));
    }

    function openCatalog(term = state.searchTerm, { unmappedOnly = false } = {}) {
      if (deferUntilReady('完整 DOI 资源目录', () => openCatalog(term, { unmappedOnly }))) return;
      enterDataEarthShell('de', null);
      state.activeStudy32 = null; state.study32FocusIdx = -1; state.study32Turns = []; state.hainaFocusId = null;
      state.viewKind = 'catalog';
      state.searchTerm = String(term || '').trim();
      state.unmappedOnly = !!unmappedOnly;
      state.activeCell = null;
      state.activeArc = null;
      state.brushIds = null;
      state.objStack = [];
      state.listLimit = 30;
      renderAll(false);
      window.OEGlobe?.flyTo?.(110, 28, 1.0, 620);
    }

    // ---- 05A DataTable Renderers ----
    function renderSameQuestionTable(group, { allowExpandCell = false } = {}) {
      const lead = group[0];
      const qz = adapter.summarizeQuestionZh(lead);
      const cell = globe?.byId.get(lead.grid);
      const sameCell = new Set(group.map(x => x.grid)).size === 1;
      const cellTotal = cell ? (adapter.cellRecords.get(cell.id) || []).filter(recordVisibleInYear).length : 0;
      const showExpandCell = allowExpandCell && sameCell && cell && cellTotal > group.length;
      const cardKey = 'sq:' + lead.q;
      const folded = state.foldedCards.has(cardKey);
      const cardTitle = `同一研究问题的数据组合（${group.length} 份资料）`;
      const tblScopeId = registerRlScope({ ids: group.map(x => x.id), title: cardTitle });

      const rowsHtml = folded ? '' : group.map(x => {
        const rt = adapter.getResourceType(x.doi);
        const sw = adapter.isSoftwarePrimaryObs(x);
        const savedEv = hasInStudySet('evidence', String(x.id));
        const isFoc = state.locatedRecId === x.id;
        return `
          <tr data-rec-hover="${x.id}" class="${isFoc ? 'rc-focus' : ''}">
            <td data-label="资料与作用">
              <button type="button" class="rc-name" data-cmd="openEvidence" data-key="${x.id}">${esc(adapter.shortDatasetTitle(x))}</button>
              <small>${esc(x.r[12] || '资料')} · ${esc(adapter.summarizeUsageZh(x))} · ${x.year} 发布${sw ? ' · 待核查 (Software)' : ''}</small>
            </td>
            <td data-label="关键变量">
              ${esc(adapter.summarizeVarsZh(x))}
              <small>${esc(rt || 'Dataset')} · ${esc(x.doi)}</small>
            </td>
            <td class="col-act">
              ${iconBtn('openEvidence', 'paper', '核查原文依据', String(x.id))}
              ${iconBtn('focusRec', 'pin', isFoc ? '取消地图定位' : '在地球定位并对照外包框', String(x.id), `aria-pressed="${isFoc}"`)}
              ${iconBtn('saveEvidence', 'bookmark', savedEv ? '已收藏，查看研究集' : '收藏论文依据', String(x.id), `aria-pressed="${savedEv}"`, savedEv ? 'is-saved' : '')}
            </td>
          </tr>`;
      }).join('');

      return `
        <section class="oe-object-card de-card ${folded ? 'is-folded' : ''}" aria-label="${esc(cardTitle)}" data-card-key="${esc(cardKey)}">
          <div class="oe-object-head de-card-head">
            <div class="oe-object-lead de-card-lead">${svgIcon('table')}<b>${esc(cardTitle)}</b>${svgIcon('check', 'oe-icon oe-object-done st-done')}</div>
            <div class="oe-object-acts de-card-acts">
              ${iconBtn('cardFold', folded ? 'chevron-down' : 'chevron-up', folded ? '展开表格' : '收起表格', cardKey, `aria-expanded="${!folded}"`)}
              ${iconBtn('openRlCanvas', 'open-canvas', '在操作画布中打开（检索、勾选与分页）', tblScopeId)}
            </div>
          </div>
          ${folded ? '' : `
            <div class="de-card-ctrl">
              <span>${sameCell ? '同格多资料聚合' : '跨格多资料网络'} · ${group.length} 份资料</span>
              <div class="de-card-ctrl-acts">
                <button type="button" class="rc-link de-link-gold de-link-tight" data-cmd="goldGroup" data-key="${lead.id}">查看该问题的完整资料与地图 →</button>
                ${showExpandCell ? `<button type="button" class="oe-btn" data-cmd="openCellFromSearch" data-key="${esc(cell.id)}">浏览整格（${fmt(cellTotal)} 条） →</button>` : ''}
              </div>
            </div>
            <div class="de-card-q">${esc(qz.text)}<small>${qz.isZhSummary ? `中文概述（${esc(qz.rqId)}，参考）` : `研究问题（${esc(qz.rqId)}）`} · 论文：${esc(lead.r[9])}</small></div>
            <div class="oe-table-wrap">
              <table class="de-table">
                <colgroup><col class="col-q"><col><col class="col-act"></colgroup>
                <thead><tr><th>资料与作用</th><th>关键变量与标识</th><th class="col-act">操作</th></tr></thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
            <footer class="oe-object-foot">
              <span>来源　EarthNano 断言库</span>
              <div class="oe-object-foot-acts de-foot-acts">
                ${iconBtn('copyRl', 'copy', '复制当前表格资料', tblScopeId)}
                ${iconBtn('exportRl', 'download', '导出当前表格 CSV', tblScopeId)}
              </div>
            </footer>`}
        </section>`;
    }

    function renderRepresentativeTable(rows, heading, badgeText, actionHtml = '') {
      const cardKey = 'rep:' + heading;
      const folded = state.foldedCards.has(cardKey);
      const tblScopeId = registerRlScope({ ids: rows.map(x => x.id), title: heading });
      const trs = folded ? '' : rows.map(x => {
        const qz = adapter.summarizeQuestionZh(x);
        const sw = adapter.isSoftwarePrimaryObs(x), savedEv = hasInStudySet('evidence', String(x.id)), isFoc = state.locatedRecId === x.id;
        return `
          <tr data-rec-hover="${x.id}" class="${isFoc ? 'rc-focus' : ''}">
            <td data-label="论文中的科研问题">
              <button type="button" class="rc-name" data-cmd="openEvidence" data-key="${x.id}">${esc(qz.text)}</button>
              <small>${esc(adapter.extractRegionPeriodZh(x).region)} · ${esc(x.r[10] || 'RQ')}（记录 #${x.id}${qz.isZhSummary ? ' · 中文概述（参考）' : ''}）</small>
            </td>
            <td data-label="数据与作用">
              ${esc(adapter.shortDatasetTitle(x))}
              <small>${esc(adapter.summarizeUsageZh(x))}${sw ? ' · 待核查 (Software)' : ''}</small>
            </td>
            <td data-label="关键变量">${esc(adapter.summarizeVarsZh(x))}</td>
            <td class="col-act">
              ${iconBtn('openEvidence', 'paper', '核查原文依据', String(x.id))}
              ${iconBtn('focusRec', 'pin', isFoc ? '取消定位' : '定位地球', String(x.id), `aria-pressed="${isFoc}"`)}
              ${iconBtn('saveEvidence', 'bookmark', savedEv ? '已收藏，查看研究集' : '收藏论文依据', String(x.id), `aria-pressed="${savedEv}"`, savedEv ? 'is-saved' : '')}
            </td>
          </tr>`;
      }).join('');
      return `
        <section class="oe-object-card de-card ${folded ? 'is-folded' : ''}" aria-label="${esc(heading)}" data-card-key="${esc(cardKey)}">
          <div class="oe-object-head de-card-head">
            <div class="oe-object-lead de-card-lead">${svgIcon('table')}<b>${esc(heading)}</b>${svgIcon('check', 'oe-icon oe-object-done st-done')}</div>
            <div class="oe-object-acts de-card-acts">
              ${iconBtn('cardFold', folded ? 'chevron-down' : 'chevron-up', folded ? '展开表格' : '收起表格', cardKey, `aria-expanded="${!folded}"`)}
              ${iconBtn('openRlCanvas', 'open-canvas', '在操作画布中打开（检索、勾选与分页）', tblScopeId)}
            </div>
          </div>
          ${folded ? '' : `
            <div class="de-card-ctrl">
              <span>${esc(badgeText || `代表性示例 · ${rows.length} 项`)}</span>
              ${actionHtml ? `<div class="de-card-ctrl-acts">${actionHtml}</div>` : ''}
            </div>
            <div class="oe-table-wrap">
              <table class="de-table">
                <colgroup><col class="col-q-rep"><col class="col-ds-rep"><col><col class="col-act"></colgroup>
                <thead><tr><th>论文中的科研问题</th><th>数据与作用</th><th>关键变量</th><th class="col-act">操作</th></tr></thead>
                <tbody>${trs}</tbody>
              </table>
            </div>
            <footer class="oe-object-foot">
              <span>来源　EarthNano 断言库</span>
              <div class="oe-object-foot-acts de-foot-acts">
                ${iconBtn('copyRl', 'copy', '复制当前表格资料', tblScopeId)}
                ${iconBtn('exportRl', 'download', '导出当前表格 CSV', tblScopeId)}
              </div>
            </footer>`}
        </section>`;
    }

    function renderSelectionBar(baseLen, visLen, extraHtml = '') {
      const brushChip = state.brushIds
        ? `<button type="button" class="de-pill is-filter-chip" data-cmd="clearBrush">地图框选 ${fmt(visLen)} / ${fmt(baseLen)} ×</button>` : '';
      if (!brushChip && !extraHtml) return '';
      return `<div class="de-bar">${brushChip}${extraHtml}</div>`;
    }

    function renderInlinePeekBox() {
      if (!state.inlinePeek) return '';
      if (state.inlinePeek.recId != null) {
        const x = adapter.recById.get(state.inlinePeek.recId); if (!x) return '';
        const rp = adapter.extractRegionPeriodZh(x);
        return `
          <aside class="rl-peek" role="region" aria-label="临时预览">
            <div class="rl-peek-head"><b>${esc(adapter.shortDatasetTitle(x))}</b>${iconBtn('dismissInline', 'close', '收起预览')}</div>
            <div>${esc(adapter.summarizeUsageZh(x))}</div>
            <div class="de-ep-meta">${esc(rp.region)}${rp.period ? ' · ' + esc(rp.period) : ''} · ${x.year} 年发布 · ${esc(x.doi)}</div>
            <div class="rl-peek-acts">
              <button type="button" class="rc-link de-link-tight" data-cmd="openEvidence" data-key="${x.id}">${svgIcon('paper')} 核对原文</button>
              <button type="button" class="rc-link de-link-tight" data-cmd="openDataset" data-key="${esc(x.doi)}">${svgIcon('database')} 目录详情</button>
            </div>
          </aside>`;
      }
      if (state.inlinePeek.doi) {
        const m = adapter.metaObject(state.inlinePeek.doi);
        return `
          <aside class="rl-peek" role="region" aria-label="临时预览">
            <div class="rl-peek-head"><b>${esc(m.title)}</b>${iconBtn('dismissInline', 'close', '收起预览')}</div>
            <div class="de-ep-meta">${esc(m.publisher || '发布机构未列')} · ${m.year ? m.year + ' 年发布 · ' : ''}${esc(m.doi)}</div>
            <div class="rl-peek-acts">
              <button type="button" class="rc-link de-link-tight" data-cmd="openDataset" data-key="${esc(m.doi)}">${svgIcon('database')} 目录详情</button>
              <button type="button" class="rc-link de-link-tight" data-cmd="openDoiCompare" data-key="${esc(m.doi)}">${svgIcon('link')} 双端对照与地图联动 →</button>
            </div>
          </aside>`;
      }
      return '';
    }

    function renderHainaCard(entries, { heading, showAccessFilter = false } = {}) {
      const cardKey = 'haina:' + heading;
      const folded = state.foldedCards.has(cardKey);
      const shown = entries.slice(0, state.listLimit);
      const accessBar = showAccessFilter ? `
        <div class="de-card-ctrl">
          <span>本地实体存储 · ${fmt(entries.length)} 份数据集</span>
          <div class="de-card-ctrl-acts">
            <button type="button" class="de-pill" data-cmd="setHainaAccess" data-key="" aria-pressed="${state.hainaAccess === ''}">全部</button>
            <button type="button" class="de-pill" data-cmd="setHainaAccess" data-key="Public" aria-pressed="${state.hainaAccess === 'Public'}">标称公开</button>
            <button type="button" class="de-pill" data-cmd="setHainaAccess" data-key="Limited" aria-pressed="${state.hainaAccess === 'Limited'}">需申请</button>
          </div>
        </div>` : `<div class="de-card-ctrl"><span>海纳数据枢纽本地实体存储 · ${fmt(entries.length)} 份</span></div>`;
      const rowsHtml = folded ? '' : shown.map(h => {
        const isFoc = state.hainaFocusId === h.hainaId;
        const savedH = hasInStudySet('haina', h.hainaId);
        const subParts = [
          h.doi ? h.doi : '',
          `海纳编号 ${h.hainaId}`,
          h.coverage ? trimClean(h.coverage, 56) : ''
        ].filter(Boolean).join(' · ');
        return `
          <article class="rl-item ${isFoc ? 'is-located' : ''}" data-haina-id="${esc(h.hainaId)}">
            <div class="rl-item-body">
              <div class="rl-q">
                <button type="button" class="rl-title" data-cmd="openHaina" data-key="${esc(h.hainaId)}">${esc(h.shortTitle)}</button>
              </div>
              <div class="rl-rbody">
                <div class="rl-desc">
                  <div class="rl-meta">
                    <span class="de-badge de-badge-haina">海纳数据枢纽</span>
                    <span class="de-badge de-badge-muted">${esc(h.accessLabel)}</span>
                    ${h.isObjectStorage ? '<span>对象存储</span>' : ''}
                    ${h.sizeLabel ? `<span>${esc(h.sizeLabel)}</span>` : ''}
                    ${h.spanLabel ? `<span>${esc(h.spanLabel)}</span>` : ''}
                    <span>${h.cells.length ? `${h.cells.length} 格` : '未定位'}</span>
                  </div>
                  <p class="rl-role">${esc(subParts)}</p>
                </div>
                <div class="rl-acts">
                  ${iconBtn('openHaina', 'hard-drive', '查看海纳实体存储详情', h.hainaId)}
                  ${h.cells.length ? iconBtn('focusHaina', 'pin', isFoc ? '取消地球定位' : '在地球定位网格覆盖', h.hainaId, `aria-pressed="${isFoc}"`) : ''}
                  ${iconBtn('saveHaina', 'bookmark', savedH ? '已收藏，查看研究集' : '收藏海纳数据集', h.hainaId, `aria-pressed="${savedH}"`, savedH ? 'is-saved' : '')}
                </div>
              </div>
            </div>
          </article>`;
      }).join('');
      return `
        <section class="oe-object-card de-card de-haina-card ${folded ? 'is-folded' : ''}" aria-label="${esc(heading)}" data-card-key="${esc(cardKey)}">
          <div class="oe-object-head de-card-head">
            <div class="oe-object-lead de-card-lead">${svgIcon('hard-drive')}<b>${esc(heading)}</b>${svgIcon('check', 'oe-icon oe-object-done st-done')}</div>
            <div class="oe-object-acts de-card-acts">
              ${iconBtn('cardFold', folded ? 'chevron-down' : 'chevron-up', folded ? '展开列表' : '收起列表', cardKey, `aria-expanded="${!folded}"`)}
            </div>
          </div>
          ${folded ? '' : `
            ${accessBar}
            <div class="rl-results">${rowsHtml || '<div class="de-info">当前访问条件下无海纳数据集。</div>'}</div>
            ${entries.length > state.listLimit ? `<div class="rl-more-bar"><button type="button" class="oe-btn" data-cmd="more">显示更多（剩余 ${fmt(entries.length - state.listLimit)} 份）</button></div>` : ''}
            <footer class="oe-object-foot">
              <span>来源　海纳数据枢纽（实体存储快照）</span>
              <div class="oe-object-foot-acts de-foot-acts">
                ${iconBtn('exportHaina', 'download', '导出海纳数据集 CSV')}
              </div>
            </footer>`}
        </section>`;
    }

    // ---- Stream View Renderers (Study32 / Search / Cell / Gold / Arc / Catalog) ----
    function renderStream() {
      scopeRegistry.clear();
      doiScopeRegistry.clear();
      let headHtml = '', bodyHtml = '';

      const rlDeps = {
        adapter, state, svgIcon, iconBtn, registerRlScope, hasInStudySet, recordVisibleInYear
      };

      if (state.viewKind === 'loading') {
        headHtml = `
          <div class="de-exp-head">
            <div class="de-exp-crumbs">
              <span>全量离线快照载入中</span>
              <span class="de-exp-crumbs-acts"><button type="button" class="rc-link" data-cmd="home">${svgIcon('home')} 返回全球</button></span>
            </div>
            <h2>${esc(loadingLabel || '正在载入数据地球全量快照')}</h2>
          </div>`;
        bodyHtml = `<div class="de-info" data-de-status="loading" role="status" aria-live="polite"><strong>正在载入全量 EarthNano 快照（65,679 个目录 DOI · 21,726 条定位关联 · 2,477 个中心网格）…</strong><br>解压完成后将自动展示完整研究问题、双端对照与网格明细。</div>`;
      } else if (state.viewKind === 'error') {
        headHtml = `
          <div class="de-exp-head">
            <div class="de-exp-crumbs">
              <span>离线数据快照加载失败</span>
              <span class="de-exp-crumbs-acts"><button type="button" class="rc-link" data-cmd="home">${svgIcon('home')} 返回全球</button></span>
            </div>
            <h2>${esc(loadingLabel || '未能载入全量数据快照')}</h2>
          </div>`;
        bodyHtml = `<div class="de-info" data-de-status="error" role="alert"><strong>全量数据快照加载失败（非检索零命中）</strong><br>${esc(adapter.loadError || '请检查离线快照文件是否完整。')}<div class="de-info-acts"><button type="button" class="oe-btn oe-primary" data-cmd="retrySnapshot">重新载入全量快照</button><button type="button" class="oe-btn" data-cmd="home">返回首屏</button></div></div>`;
      } else if (state.viewKind === 'study32' && state.activeStudy32) {
        const study = state.activeStudy32;
        const hainaCnt = study.items.filter(it => it.haina).length;
        const shownItems = state.study32HainaOnly ? study.items.filter(it => it.haina) : study.items;
        const hainaBtn = hainaCnt > 0
          ? `<button type="button" class="de-pill" data-cmd="toggleStudy32Haina" aria-pressed="${state.study32HainaOnly}">仅看海纳数据枢纽（${fmt(hainaCnt)}）</button>` : '';
        const fitBtn = study.markCells.length
          ? `<button type="button" class="rc-link" data-cmd="center">${svgIcon('center')} 定位专题网格</button>` : '';
        headHtml = `
          <div class="de-exp-head">
            <div class="de-exp-crumbs">
              <span>论文专题资料目录 · 32 专题</span>
              <span class="de-exp-crumbs-acts"><button type="button" class="rc-link" data-cmd="home">${svgIcon('home')} 返回全球</button></span>
            </div>
          </div>`;
        const rowsHtml = shownItems.map(it => {
          const origIdx = study.items.indexOf(it);
          const isFoc = state.study32FocusIdx === origIdx;
          const saved = it.haina ? hasInStudySet('haina', it.haina.hainaId) : hasInStudySet('dataset', it.doi || `s32:${study.key}:${origIdx}`);
          return `
            <article class="rl-item ${isFoc ? 'is-located' : ''}" data-s32-idx="${origIdx}">
              <div class="rl-item-body">
                <div class="rl-q">
                  <button type="button" class="rl-title" data-cmd="openStudy32Item" data-key="${origIdx}">${esc(it.title)}</button>
                </div>
                <div class="rl-rbody">
                  <div class="rl-desc">
                    <div class="rl-meta">
                      ${it.haina ? '<span class="de-badge de-badge-haina">海纳数据枢纽</span>' : `<span class="de-badge de-badge-catalog">${esc(it.channel)}</span>`}
                      <span class="de-badge de-badge-muted">${esc(it.state)}</span>
                      ${it.span ? `<span>${esc(it.span)}</span>` : ''}
                      <span>${it.cells.length ? `${it.cells.length} 格` : '未定位'}</span>
                    </div>
                    <p class="rl-role">${esc(it.specs)}</p>
                  </div>
                  <div class="rl-acts">
                    ${iconBtn('openStudy32Item', it.haina ? 'hard-drive' : 'database', it.haina ? '查看海纳实体存储详情' : '查看资料详情', String(origIdx))}
                    ${it.cells.length ? iconBtn('focusStudy32Item', 'pin', isFoc ? '取消定位' : '在地球定位该资料网格', String(origIdx), `aria-pressed="${isFoc}"`) : ''}
                    ${iconBtn('saveStudy32Item', 'bookmark', saved ? '已收藏，查看研究集' : '收藏该资料', String(origIdx), `aria-pressed="${saved}"`, saved ? 'is-saved' : '')}
                  </div>
                </div>
              </div>
            </article>`;
        }).join('');
        bodyHtml = `
          <article class="st-turn" data-catalog-turn>
            <h3 class="de-study32-title">${esc(study.title)}</h3>
            <div class="de-exp-stats">
              <span><strong>${fmt(study.items.length)}</strong> 份资料</span>
              <span><strong>${fmt(study.located)}</strong> 份已定位</span>
              <span><strong>${fmt(study.markCount)}</strong> 个网格</span>
              ${hainaCnt ? `<span>海纳数据枢纽 <strong>${fmt(hainaCnt)}</strong> 份</span>` : ''}
            </div>
            ${(hainaBtn || fitBtn) ? `<div class="de-bar">${hainaBtn}${fitBtn}</div>` : ''}
            <p class="st-a">该研究问题关联 <strong>${fmt(study.items.length)}</strong> 份资料（<strong>${fmt(study.located)}</strong> 份已定位至 <strong>${fmt(study.markCount)}</strong> 个网格${hainaCnt ? `，其中 <strong>${fmt(hainaCnt)}</strong> 份位于海纳数据枢纽本地实体存储` : ''}）。点击资料名查看详情或访问实体存储，点击定位查看网格分布。</p>
            <details class="origin">
              <summary>来源论文与原文研究问题 ▾</summary>
              <p>${esc(study.paperTitle)}</p>
              <p>${esc(study.questionRaw)}</p>
              ${study.paperDoi ? `<p><a target="_blank" rel="noreferrer" href="https://doi.org/${esc(study.paperDoi)}">https://doi.org/${esc(study.paperDoi)}</a></p>` : '<p class="de-ep-meta">当前快照未提供论文 DOI。</p>'}
            </details>
          </article>
          <section id="resources" class="oe-object-card de-card rl-card" aria-label="${esc(study.title)} 关联资料">
            <div class="oe-object-head de-card-head">
              <div class="oe-object-lead de-card-lead">${svgIcon('source-list')}<b>关联资料清单（${fmt(shownItems.length)} 份）</b>${svgIcon('check', 'oe-icon oe-object-done st-done')}</div>
              <div class="oe-object-acts de-card-acts">
                ${iconBtn('openStudy32Canvas', 'open-canvas', '在操作画布中打开专题资料清单')}
              </div>
            </div>
            <div class="rl-results">${rowsHtml}</div>
            <footer class="oe-object-foot">
              <span>来源　OneEarth 专题资料与海纳数据枢纽（${esc(study.date)}）</span>
              <div class="oe-object-foot-acts de-foot-acts">
                ${iconBtn('exportStudy32', 'download', '导出本专题资料 CSV')}
              </div>
            </footer>
          </section>`;
        const activeItem = getActiveStudy32Item();
        if (state.study32Turns.length) {
          bodyHtml += state.study32Turns.map((t, i) => `
            <article class="st-turn" data-study32-turn="${i}">
              <div class="st-kicker"><span>${esc(t.context)}</span><span>离线目录追问 · 第 ${i + 1} 轮</span></div>
              <div class="st-q">${esc(t.q)}</div>
              <p class="st-a">${esc(t.answer)}</p>
              ${t.offerGlobalSearch ? `<div class="de-info-acts"><button type="button" class="oe-btn" data-cmd="runQuery" data-key="${esc(t.q)}">改用全库检索“${esc(trimClean(t.q, 24))}” →</button></div>` : ''}
            </article>`).join('');
        }
        const askedForFocus = new Set(state.study32Turns.filter(t => t.focusIdx === state.study32FocusIdx).map(t => t.q));
        const followPrompts = [
          activeItem ? '这份资料如何申请访问？' : (study.items.length === 1 ? '这份资料如何申请访问？' : '这些资料如何申请访问？'),
          activeItem ? '这份资料的网格覆盖范围如何？' : '这些资料的网格覆盖范围如何？',
          '当前筛选有多少份资料？'
        ].filter(p => !askedForFocus.has(p));
        if (followPrompts.length || state.study32Turns.length) {
          bodyHtml += `
            <div class="st-follow" aria-label="推荐追问">
              ${followPrompts.map(p => `<button type="button" class="st-chip" data-cmd="study32Draft" data-key="${esc(p)}">${esc(p)}${svgIcon('arrow-up-right')}</button>`).join('')}
              ${state.study32Turns.length ? iconBtn('editStudy32Prev', 'edit', '编辑上一问') : ''}
            </div>`;
        }
      } else if (state.viewKind === 'catalog') {
        const { hits, mappedCnt, missingYearExcluded, yearActive } = adapter.getCatalogHits(state);
        const yrDesc = state.spatialMode === 'bbox' ? '全时段（2000–2026）'
          : (state.singleYear ? `${state.year} 单年发布` : (state.year < 2026 ? `截至 ${state.year} 年发布` : '2000–2026 全部发布年'));
        headHtml = `
          <div class="de-exp-head">
            <div class="de-exp-crumbs">
              <span>完整 DOI 资源目录（${fmt(adapter.tier1.meta.catalogDois || hits.length)} 条）· ${esc(yrDesc)}</span>
              <span class="de-exp-crumbs-acts"><button type="button" class="rc-link" data-cmd="home">${svgIcon('home')} 返回全球</button></span>
            </div>
            <h2>${state.searchTerm ? '目录检索：“' + esc(state.searchTerm) + '”' : '全部 DOI 资源目录'}</h2>
            <div class="de-exp-stats">
              <span><strong>${fmt(hits.length)}</strong> 个目录 DOI</span>
              <span>其中 <strong>${fmt(mappedCnt)}</strong> 个可定位上图</span>
              <span><strong>${fmt(hits.length - mappedCnt)}</strong> 个未上图</span>
            </div>
          </div>
          <div class="de-bar">
            <button type="button" class="de-pill" data-cmd="toggleUnmapped" aria-pressed="${state.unmappedOnly}">仅看未上图</button>
            <button type="button" class="de-pill" data-cmd="switchSearch">切回已定位研究</button>
          </div>`;
        let prefix = '';
        if (yearActive) prefix += `<div class="de-info">已按目录 <strong>DOI 发布年（${esc(yrDesc)}）</strong>筛选目录条目${missingYearExcluded ? `；另有 ${fmt(missingYearExcluded)} 条目录记录发布年未列，未计入该年份筛选` : ''}。</div>`;
        if (state.unmappedOnly) prefix += `<div class="de-info">当前仅显示<strong>未上图目录 DOI</strong>（无研究区定位坐标，地图仅保留全球背景）。</div>`;
        if (!hits.length) {
          bodyHtml = prefix + `<div class="de-info"><strong>当前条件下目录命中 0 个 DOI</strong><br>${yearActive ? `当前发布年筛选（${esc(yrDesc)}）下无符合条件的目录条目。` : '请尝试简化检索词或取消“仅看未上图”。'}${yearActive ? '<div class="de-info-acts"><button type="button" class="oe-btn" data-cmd="jumpYear" data-key="2026">恢复至 2026 年全部目录</button></div>' : ''}</div>`;
        } else {
          const catTitle = state.unmappedOnly ? `未上图目录 DOI（${fmt(hits.length)}）` : `DOI 资源目录（${fmt(hits.length)}）`;
          const rows = hits.slice(0, state.listLimit).map(d => {
            const recs = adapter.doiMap.get(d[0]), rt = adapter.getResourceType(d[0]), savedDs = hasInStudySet('dataset', d[0]);
            return `
              <article class="de-entry">
                <div class="de-entry-top">
                  <span class="de-badge ${recs ? 'de-badge-evidence' : 'de-badge-muted'}">${recs ? `可定位 · ${recs.length} 条关联` : '未上图 · ' + (REASONS[d[3]] || '原因待核')}</span>
                  ${rt ? `<span class="de-badge ${rt === 'Software' ? 'de-badge-warn' : 'de-badge-catalog'}">${esc(rt)}</span>` : ''}
                  <span class="de-entry-sub">${d[2] ? d[2] + ' 年发布' : '发布年未列'}</span>
                </div>
                <button type="button" class="de-entry-title" data-cmd="openDataset" data-key="${esc(d[0])}">${esc(d[1])}</button>
                <div class="de-entry-foot">
                  <span class="de-entry-sub">${doiLink(d[0])}</span>
                  <span class="de-entry-icons">
                    ${iconBtn('openDataset', 'database', '打开目录详情', d[0])}
                    ${iconBtn('saveDataset', 'bookmark', savedDs ? '已收藏数据集，查看研究集' : '收藏数据集到研究集', d[0], '', savedDs ? 'is-saved' : '')}
                    ${recs ? iconBtn('openDoiCompare', 'pin', '在地球查看分布', d[0]) : ''}
                  </span>
                </div>
              </article>`;
          }).join('');
          bodyHtml = prefix + `
            <section class="oe-object-card de-card cat-card" aria-label="${esc(catTitle)}">
              <div class="oe-object-head de-card-head">
                <div class="oe-object-lead de-card-lead">${svgIcon('database')}<b>${esc(catTitle)}</b>${svgIcon('check', 'oe-icon oe-object-done st-done')}</div>
                <div class="oe-object-acts de-card-acts">${iconBtn('toggleSources', 'open-canvas', '在操作画布中打开完整目录清单')}</div>
              </div>
              <div class="cat-results">${rows}</div>
              ${hits.length > state.listLimit ? `<div class="cat-more-bar"><button type="button" class="oe-btn" data-cmd="more">显示更多（剩余 ${fmt(hits.length - state.listLimit)} 条）</button></div>` : ''}
              <footer class="oe-object-foot">
                <span>来源　OneEarth DOI 资源目录</span>
                <div class="oe-object-foot-acts de-foot-acts">${iconBtn('toggleSources', 'source-list', '打开目录结果清单')}</div>
              </footer>
            </section>`;
        }
      } else if (state.viewKind === 'arc' && state.activeArc?.kind === 'joint') {
        const arc = state.activeArc;
        const base = getContextBaseRecords(), rows = getVisibleRecords();
        const cellMap = new Map();
        for (const r of rows) addMap(cellMap, r.grid, r);
        const gs = [...cellMap.entries()].map(([cid, group]) => ({ cell: globe?.byId.get(cid), group }));
        const x = arc.recA || rows[0] || base[0];
        const qz = adapter.summarizeQuestionZh(x);
        const uniqDois = new Set(rows.map(r => r.doi)).size;
        const singleCell = gs.length === 1 ? gs[0].cell : null;
        const singleCellTotal = singleCell ? (adapter.cellRecords.get(singleCell.id) || []).filter(recordVisibleInYear).length : 0;
        const extraBtns = `<button type="button" class="rc-link de-link-gold" data-cmd="goldFit">${svgIcon('center')} 定位整组</button>`
          + (singleCell && singleCellTotal > rows.length ? `<button type="button" class="oe-btn" data-cmd="openCellFromSearch" data-key="${esc(singleCell.id)}">浏览该网格（${fmt(singleCellTotal)} 条） →</button>` : '');

        headHtml = `
          <div class="de-exp-head">
            <div class="de-exp-crumbs">
              <span class="de-crumb-gold">研究问题　/　多资料网络</span>
              <span class="de-exp-crumbs-acts">
                ${state.returnSearch?.term ? `<button type="button" class="rc-link" data-cmd="returnToSearch">← 返回检索“${esc(state.returnSearch.term)}”</button>` : ''}
                <button type="button" class="rc-link" data-cmd="home">${svgIcon('home')} 返回全球</button>
              </span>
            </div>
            <h2>${esc(qz.text)}</h2>
            <div class="de-exp-stats">
              <span>1 篇论文 · ${esc(x?.r?.[10] || 'RQ')}</span>
              <span><strong>${fmt(uniqDois)}</strong> 个 DOI</span>
              <span><strong>${fmt(gs.length)}</strong> 个研究区中心网格</span>
            </div>
          </div>
          ${renderSelectionBar(base.length, rows.length, extraBtns)}`;

        if (!base.length) {
          bodyHtml = `<div class="de-info"><strong>当前发布年筛选下 0 条命中</strong><br>请将发布年滑块调回至资料发布年（如 ${x?.year || 2018} 年及以后）。<div class="de-info-acts"><button type="button" class="oe-btn oe-primary" data-cmd="jumpYear" data-key="2026">恢复至 2026 年全时段</button></div></div>`;
        } else if (!rows.length && state.brushIds) {
          bodyHtml = `<div class="de-info"><strong>框选范围内 0 / ${fmt(base.length)} 条命中</strong><br>左下「本轮依据 · ${fmt(base.length)}」仍保留整组记录。<div class="de-info-acts"><button type="button" class="oe-btn oe-primary" data-cmd="clearBrush">清除地图框选，恢复 ${fmt(base.length)} 条</button></div></div>`;
        } else {
          const lead = arc.overlap && gs.length > 1
            ? `<div class="de-guard"><strong>外包框高度重叠警示</strong>该研究问题下各资料的研究区外包框高度重叠，金色连线仅反映外包框中心偏移与同问题资料组合，<strong>绝不能解释为物理传输路径</strong>。</div>`
            : `<section class="st-turn"><p class="st-a">${gs.length > 1 ? `金色连线表示同一论文、同一研究问题（${esc(x.r[10])}）下的多资料组合；地图胶囊 A–${String.fromCharCode(64 + gs.length)} 对应研究区中心网格，线条不代表物理路径或实测覆盖。` : `该研究问题下的 ${rows.length} 份资料落在同一研究区中心网格，已在地球合并为<strong>单个聚合节点</strong>。`}</p></section>`;
          const goldCardKey = 'gold:' + (arc.qk || x?.q || 'cur');
          const goldFolded = state.foldedCards.has(goldCardKey);
          const goldTitle = `同一研究问题下的全部资料（${rows.length} 份）`;
          const goldScopeId = registerRlScope({ ids: rows.map(r => r.id), title: goldTitle });
          const trs = goldFolded ? '' : gs.map(({ group }, i) => {
            const letter = gs.length === 1 ? '同格' : String.fromCharCode(65 + i);
            return group.map(r => {
              const isLoc = state.locatedRecId === r.id, savedEv = hasInStudySet('evidence', String(r.id)), rp = adapter.extractRegionPeriodZh(r);
              return `
                <tr data-rec-hover="${r.id}" class="${isLoc ? 'rc-focus' : ''}">
                  <td data-label="网格"><strong>${letter}</strong></td>
                  <td data-label="资料与角色">
                    <button type="button" class="rc-name" data-cmd="openEvidence" data-key="${r.id}">${esc(adapter.shortDatasetTitle(r))}</button>
                    <small>${esc(r.r[12] || '资料')} · ${esc(ROLES[r.r[16]] || '用途待核')}${rp.region ? ' · ' + esc(rp.region) : ''}${rp.period ? '（' + esc(rp.period) + '）' : ''} · ${r.year} 发布${adapter.isSoftwarePrimaryObs(r) ? ' · 待核查 (Software)' : ''}</small>
                    <small class="de-usage-copy">${esc(adapter.summarizeUsageZh(r))}</small>
                  </td>
                  <td class="col-act">
                    ${iconBtn('openDataset', 'database', '目录详情', r.doi)}
                    ${iconBtn('focusRec', 'pin', isLoc ? '取消定位' : '定位资料', String(r.id), `aria-pressed="${isLoc}"`)}
                    ${iconBtn('saveEvidence', 'bookmark', savedEv ? '已收藏，查看研究集' : '收藏依据', String(r.id), `aria-pressed="${savedEv}"`, savedEv ? 'is-saved' : '')}
                  </td>
                </tr>`;
            }).join('');
          }).join('');
          bodyHtml = `${lead}
            <section class="oe-object-card de-card ${goldFolded ? 'is-folded' : ''}" aria-label="${esc(goldTitle)}" data-card-key="${esc(goldCardKey)}">
              <div class="oe-object-head de-card-head">
                <div class="oe-object-lead de-card-lead">${svgIcon('table')}<b>${esc(goldTitle)}</b>${svgIcon('check', 'oe-icon oe-object-done st-done')}</div>
                <div class="oe-object-acts de-card-acts">
                  ${iconBtn('cardFold', goldFolded ? 'chevron-down' : 'chevron-up', goldFolded ? '展开表格' : '收起表格', goldCardKey, `aria-expanded="${!goldFolded}"`)}
                  ${iconBtn('openRlCanvas', 'open-canvas', '在操作画布中打开（检索、勾选与分页）', goldScopeId)}
                </div>
              </div>
              ${goldFolded ? '' : `
                <div class="de-card-ctrl"><span>${gs.length === 1 ? '同格聚合节点' : `${gs.length} 个研究区中心网格`} · ${qz.isZhSummary ? '中文概述（参考）' : '原问题'}</span></div>
                <div class="de-card-q">${esc(x.r[9])}<small>${x.r[8] ? '论文 DOI：' + doiLink(x.r[8]) : '论文 DOI 未列'} · ${esc(x.r[10] || 'RQ')}</small></div>
                <div class="oe-table-wrap">
                  <table class="de-table">
                    <colgroup><col class="col-grid"><col><col class="col-act"></colgroup>
                    <thead><tr><th>网格</th><th>资料、地点与具体作用</th><th class="col-act">操作</th></tr></thead>
                    <tbody>${trs}</tbody>
                  </table>
                </div>
                <footer class="oe-object-foot">
                  <span>来源　EarthNano 断言库 · 点击资料名核查原文双出处</span>
                  <div class="oe-object-foot-acts de-foot-acts">
                    ${iconBtn('copyRl', 'copy', '复制本组资料清单', goldScopeId)}
                    ${iconBtn('exportRl', 'download', '导出本组 CSV', goldScopeId)}
                  </div>
                </footer>`}
            </section>`;
        }
      } else if (state.viewKind === 'arc' && state.activeArc?.kind === 'doi') {
        const arc = state.activeArc;
        const cmpDeps = { adapter, state, getContextBaseRecords, getVisibleRecords, recordVisibleInYear, svgIcon, iconBtn, hasInStudySet, rlRenderer: RL };
        const { m, base, vis, totalCells, totalPapers, globalPapers, isScoped, canShrink, pairEndpoints } = CMP.getContext(arc, cmpDeps);
        const backBtn = arc.returnCtx
          ? `<button type="button" class="de-pill" data-cmd="returnFromArc">← ${esc(arc.returnCtx.label)}</button>`
          : (state.returnSearch ? `<button type="button" class="de-pill" data-cmd="returnToSearch">← 返回检索“${esc(state.returnSearch.term)}”</button>` : '');
        const scopeToggleBtn = isScoped
          ? `<button type="button" class="oe-btn oe-primary" data-cmd="expandArcToGlobal">扩展到全库 ${fmt(globalPapers)} 篇 →</button>`
          : (canShrink ? `<button type="button" class="de-pill" data-cmd="shrinkArcToScope">回到${esc(arc.savedScopeLabel || '原范围')}（${fmt(arc.savedScopeIds.length)} 条）</button>` : '');
        headHtml = `
          <div class="de-exp-head">
            <div class="de-exp-crumbs">
              <span>不同研究共用同一 DOI${isScoped && arc.scopeLabel ? ' · ' + esc(arc.scopeLabel) : ''}</span>
              <span class="de-exp-crumbs-acts"><button type="button" class="rc-link" data-cmd="home">${svgIcon('home')} 返回全球</button></span>
            </div>
            <h2>${esc(m?.title || arc.doi)}</h2>
            <div class="de-exp-stats">
              ${arc.doi ? `<span>${doiLink(arc.doi)}</span>` : ''}
              <span><strong>${fmt(totalPapers)}</strong> 篇论文${isScoped ? `（全库 ${fmt(globalPapers)} 篇）` : ''}</span>
              <span><strong>${fmt(totalCells)}</strong> 个网格</span>
              ${m?.year ? `<span>发布年 <strong>${m.year}</strong></span>` : ''}
            </div>
          </div>
          ${renderSelectionBar(base.length, vis.length, backBtn + scopeToggleBtn)}`;

        if (!base.length) {
          const pubYr = m?.year || arc.recA?.year || 2018;
          bodyHtml = `<div class="de-info"><strong>当前发布年筛选下无命中记录</strong><br>该资源发布于 <strong>${pubYr} 年</strong>。<div class="de-info-acts"><button type="button" class="oe-btn oe-primary" data-cmd="jumpYear" data-key="${pubYr}">调至 ${pubYr} 年恢复查看</button></div></div>`;
        } else if (!vis.length && state.brushIds) {
          bodyHtml = `<div class="de-info"><strong>框选范围内 0 / ${fmt(base.length)} 条命中（地图连线与外包框已清空）</strong><br>左下「本轮依据 · ${fmt(base.length)}」仍保留本轮全部关联。<div class="de-info-acts"><button type="button" class="oe-btn oe-primary" data-cmd="clearBrush">清除地图框选，恢复 ${fmt(base.length)} 条</button></div></div>`;
        } else {
          const catNote = m?.bbox ? `目录登记范围：${bboxText(m.bbox)}。` : '目录未登记外包框，地图虚线框为各论文研究区示意。';
          const scopeSent = isScoped
            ? `当前保留入口范围（<strong>${esc(arc.scopeLabel || '局部范围')}</strong>，共 ${fmt(totalPapers)} 篇论文、${fmt(base.length)} 条关联；全库共 ${fmt(globalPapers)} 篇）。`
            : `全部 ${fmt(base.length)} 条关联均指向该目录记录。`;
          const spatialSent = totalCells === 1
            ? '所对照研究位于<strong>同一研究区中心网格</strong>，已在地图合并为单个聚合节点。'
            : '<strong>两地之间没有从这些记录推导出的物理传播关系</strong>。';
          bodyHtml += `<section class="st-turn"><p class="st-a">以下两项来自<strong>不同论文</strong>，关联仅基于共用同一数据产品（DOI <code>${esc(arc.doi)}</code>，<strong>${m?.year || ''} 年发布</strong>，非论文观测年份）；${spatialSent}${scopeSent}（${catNote}）</p></section>`;
          if (pairEndpoints.length) bodyHtml += CMP.renderCard(arc, { ...cmpDeps, canvas: false });
          if (arc.doi === '10.24381/cds.adbb2d47' && !state.brushIds && !isScoped && !state.cmpCollapsed) {
            bodyHtml += `
              <div class="de-bar is-inline">
                <span class="de-ep-meta">切换对照端点：</span>
                <button type="button" class="de-pill" data-cmd="era5Pair" data-key="935,911" aria-pressed="${arc.recA?.id === 935 && arc.recB?.id === 911}">中国沿海海雾 ↔ 阿拉斯加北极风暴</button>
                <button type="button" class="de-pill" data-cmd="era5Pair" data-key="938,930" aria-pressed="${arc.recA?.id === 938 && arc.recB?.id === 930}">吕宋台风滑坡 ↔ 德国湾风暴潮</button>
                <button type="button" class="de-pill" data-cmd="era5Pair" data-key="947,1081" aria-pressed="${arc.recA?.id === 947 && arc.recB?.id === 1081}">华北土壤干旱 ↔ 华东热浪</button>
              </div>`;
          }
          const others = state.brushIds ? vis : vis.filter(x => x.id !== arc.recA?.id && x.id !== arc.recB?.id);
          if (others.length > 0) {
            const showList = state.brushIds || arc.expandAll;
            bodyHtml += `
              <div class="de-section-label">
                <span>${state.brushIds ? `框选命中 ${fmt(vis.length)} 条关联（${fmt(base.length)} 条子集）` : `该产品其余 ${fmt(others.length)} 条研究关联`}</span>
                ${state.brushIds ? '' : `<button type="button" class="rc-link" data-cmd="toggleExpandArc">${arc.expandAll ? '收起其余列表' : `展开全部 ${fmt(vis.length)} 条 →`}</button>`}
              </div>`;
            if (showList) {
              const res = RL.renderCard(others, { ...rlDeps, title: state.brushIds ? `框选命中的研究资料（${fmt(vis.length)} 条）` : `该产品其余研究资料（${fmt(others.length)} 条）` });
              lastRlRecords = res.sorted;
              bodyHtml += res.html;
            }
          }
        }
      } else if (state.viewKind === 'cell' && state.activeCell) {
        const cell = state.activeCell, base = getContextBaseRecords(), vis = getVisibleRecords();
        const cellHaina = adapter.hainaByCell?.get(cell.id) || [];
        const uniqDois = new Set(vis.map(x => x.doi)).size, uniqPapers = new Set(vis.map(x => x.p)).size;
        const byQ = new Map(); for (const x of vis) addMap(byQ, x.q, x);
        const combos = [...byQ.values()].filter(arr => new Set(arr.map(x => x.doi)).size >= 2).sort((a, b) => b.length - a.length);
        const comboIds = new Set(combos.flat().map(x => x.id));
        const singles = vis.filter(x => !comboIds.has(x.id));
        const restByDoi = new Map(); for (const x of singles) addMap(restByDoi, x.doi, x);
        const restShared = [...restByDoi.entries()].filter(([, arr]) => new Set(arr.map(r => r.p)).size >= 2)
          .map(([doi, arr]) => ({ doi, papers: new Set(arr.map(r => r.p)).size, title: adapter.shortDatasetTitle(arr[0]) }));
        const backBtn = state.returnSearch ? `<button type="button" class="oe-btn oe-primary" data-cmd="returnToSearch">← 返回原检索“${esc(state.returnSearch.term)}”（${fmt(state.returnSearch.count)} 条）</button>` : '';
        const hainaBtn = cellHaina.length > 0 ? `<button type="button" class="de-pill" data-cmd="toggleHainaOnly" aria-pressed="${state.hainaOnly}">仅看海纳数据枢纽（${fmt(cellHaina.length)}）</button>` : '';
        headHtml = `
          <div class="de-exp-head">
            <div class="de-exp-crumbs">
              <span>整格范围 · H3 网格 <span class="num">${esc(cell.id)}</span></span>
              <span class="de-exp-crumbs-acts"><button type="button" class="rc-link" data-cmd="home">${svgIcon('home')} 返回全球</button></span>
            </div>
            <h2>${esc((cell.label || '研究区中心网格') + ' · 整格浏览')}</h2>
            <div class="de-exp-stats">
              <span><strong>${fmt(uniqDois)}</strong> 个 DOI</span>
              <span><strong>${fmt(uniqPapers)}</strong> 篇论文</span>
              <span><strong>${fmt(vis.length)}</strong> 条关联</span>
              ${cellHaina.length ? `<span>海纳数据枢纽 <strong>${fmt(cellHaina.length)}</strong> 份</span>` : ''}
              <span>${coordsText(cell.lat, cell.lon)}</span>
            </div>
          </div>
          ${renderSelectionBar(base.length, vis.length, backBtn + hainaBtn)}`;
        if (state.returnSearch) bodyHtml += `<div class="de-info">当前已切换为<strong>整格范围</strong>（网格 ${esc(cell.id)}，共 ${fmt(vis.length)} 条关联），包含该网格内所有学科与论文，不再限于原检索“${esc(state.returnSearch.term)}”（${fmt(state.returnSearch.count)} 条）。</div>`;
        if (state.hainaOnly && cellHaina.length) {
          bodyHtml += renderHainaCard(cellHaina, { heading: `${cell.label || '当前网格'} · 海纳数据枢纽实体数据（${fmt(cellHaina.length)} 份）` });
        } else if (!vis.length && !cellHaina.length) {
          bodyHtml += `<div class="de-info">当前年份或筛选条件下，该网格无匹配记录。${state.topicFilter >= 0 ? '<div class="de-info-acts"><button type="button" class="oe-btn oe-primary" data-cmd="resetTopic">恢复全部学科</button></div>' : ''}</div>`;
        } else {
          if (combos.length) {
            bodyHtml += `<div class="de-section-label"><span>同一研究问题下的数据组合 · ${combos.length} 项研究</span><span class="de-badge de-badge-gold">同格多资料组合</span></div>`;
            for (const g of combos) bodyHtml += renderSameQuestionTable(g, { allowExpandCell: false });
          }
          if (restShared.length > 0) {
            const sd0 = restShared[0];
            const scopedCellRecs = vis.filter(r => r.doi === sd0.doi);
            const scopedPapers = new Set(scopedCellRecs.map(r => r.p)).size;
            const cellScopeId = registerDoiScope({ doi: sd0.doi, recIds: scopedCellRecs.map(r => r.id), scopeLabel: `网格 ${cell.label || cell.id.slice(0, 9)} 内` });
            bodyHtml += `
              <div class="de-info">
                <span class="de-badge de-badge-evidence">同格跨论文共用同一数据</span>
                本网格内 <strong>${esc(sd0.title)}</strong>（<code>${esc(sd0.doi)}</code>）被 ${scopedPapers} 篇不同论文共用${restShared.length > 1 ? `（另含 ${restShared.length - 1} 个共用 DOI）` : ''}。
                <div class="de-info-acts"><button type="button" class="oe-btn" data-cmd="openDoiCompare" data-key="${esc(sd0.doi)}" data-scope="${cellScopeId}">${svgIcon('link')} 查看共用对照（${scopedPapers} 篇） →</button></div>
              </div>`;
          }
          if (singles.length) {
            const res = RL.renderCard(singles, { ...rlDeps, title: combos.length ? '同一网格中的其他研究' : (cell.label ? `${cell.label} · 研究资料` : '同一网格中的其他研究') });
            lastRlRecords = res.sorted;
            bodyHtml += res.html;
          }
          if (cellHaina.length) {
            bodyHtml += renderHainaCard(cellHaina, { heading: `本网格海纳数据枢纽实体数据（${fmt(cellHaina.length)} 份）` });
          }
        }
      } else {
        // Search view (Progressive Disclosure: 科研问题 → 数据关系 → 原文证据 + 海纳实体存储)
        const base = getContextBaseRecords(), vis = getVisibleRecords();
        const uniqD = new Set(vis.map(x => x.doi)).size, uniqP = new Set(vis.map(x => x.p)).size;
        const catHits = state.searchTerm ? adapter.getCatalogHits(state).hits.length : 0;
        const hainaAll = state.searchTerm ? adapter.searchHaina(state.searchTerm) : adapter.hainaList;
        const hainaHits = state.searchTerm ? adapter.searchHaina(state.searchTerm, { access: state.hainaAccess }) : (state.hainaOnly ? adapter.searchHaina('', { access: state.hainaAccess }) : []);
        const catBtn = catHits > 0 ? `<button type="button" class="de-pill" data-cmd="switchCatalog">完整 DOI 目录（${fmt(catHits)}）</button>` : '';
        const hainaBtn = hainaAll.length > 0 ? `<button type="button" class="de-pill" data-cmd="toggleHainaOnly" aria-pressed="${state.hainaOnly}">海纳数据枢纽（${fmt(hainaAll.length)}）</button>` : '';
        headHtml = `
          <div class="de-exp-head">
            <div class="de-exp-crumbs">
              <span>研究与数据检索${isRefScopeActive() ? ' · 已限引用范围' : ''}${state.hainaOnly ? ' · 海纳数据枢纽' : ''}</span>
              <span class="de-exp-crumbs-acts"><button type="button" class="rc-link" data-cmd="home">${svgIcon('home')} 返回全球</button></span>
            </div>
            <h2>${state.searchTerm ? '“' + esc(state.searchTerm) + '”' : (state.hainaOnly ? '海纳数据枢纽本地实体存储' : '全球已定位研究分布')}</h2>
            <div class="de-exp-stats">
              <span><strong>${fmt(uniqP)}</strong> 篇论文</span>
              <span><strong>${fmt(uniqD)}</strong> 个可定位 DOI</span>
              <span><strong>${fmt(vis.length)}</strong> 条关联</span>
              ${hainaAll.length ? `<span>海纳数据枢纽 <strong>${fmt(hainaAll.length)}</strong> 份</span>` : ''}
            </div>
          </div>
          ${renderSelectionBar(base.length, vis.length, catBtn + hainaBtn)}`;

        if (state.carriedRefs.length > 0) {
          const refCnt = state.carriedRefs.length;
          const totalLinked = state.carriedRefs.reduce((a, r) => a + (r.recIds?.length || 1), 0);
          bodyHtml += state.refMode === 'in_refs'
            ? `<div class="de-info"><strong>当前检索范围：仅在 ${refCnt} 份已引用资料内检索</strong>（涵盖 ${totalLinked} 条研究关联：${state.carriedRefs.map(r => esc(r.label)).join('；')}）。<div class="de-info-acts"><button type="button" class="oe-btn" data-cmd="setRefMode" data-key="global_context">改为全库检索（保留引用作追问背景）</button><button type="button" class="rc-link" data-cmd="clearRefs">清除引用</button></div></div>`
            : `<div class="de-info"><strong>已保留 ${refCnt} 份引用作为追问背景</strong>（${totalLinked} 条关联），当前在<strong>全库范围</strong>内检索。<div class="de-info-acts"><button type="button" class="oe-btn" data-cmd="setRefMode" data-key="in_refs">改为仅在已引用资料内检索</button><button type="button" class="rc-link" data-cmd="clearRefs">清除引用</button></div></div>`;
        }

        const curatedMatch = state.searchTerm ? findCuratedTask(state.searchTerm) : null;
        if (curatedMatch) {
          if (curatedMatch.matchKind === 'direct') {
            bodyHtml += `<div class="de-info" data-curated-match="${esc(curatedMatch.id)}" data-match-kind="direct"><span class="de-badge de-badge-evidence">已收录评测样例</span> 当前工作台已收录与“${esc(state.searchTerm)}”对应的研究任务：<strong>${esc(curatedMatch.label)}</strong>${curatedMatch.kind === 'case' ? `（#${esc(curatedMatch.id)}）` : ''}。<div class="de-info-acts"><button type="button" class="oe-btn oe-primary" data-cmd="openCuratedTask" data-key="${esc(curatedMatch.id)}">切换到“${esc(curatedMatch.label)}”研究任务 →</button></div></div>`;
          } else {
            bodyHtml += `<div class="de-info de-info-subtle" data-curated-match="${esc(curatedMatch.id)}" data-match-kind="example">使用该数据的研究示例：<strong>${esc(curatedMatch.label)}</strong>${curatedMatch.kind === 'case' ? `（#${esc(curatedMatch.id)}）` : ''} <button type="button" class="rc-link" data-cmd="openCuratedTask" data-key="${esc(curatedMatch.id)}">查看示例 →</button></div>`;
          }
        }

        if (state.hainaOnly) {
          bodyHtml += `<section class="st-turn"><p class="st-a">海纳数据枢纽共收录 <strong>${fmt(adapter.hainaList.length)}</strong> 份本地实体数据集（含对象存储与登记年份）。当前条件下命中 <strong>${fmt(hainaHits.length)}</strong> 份${state.searchTerm ? `（关键词“${esc(state.searchTerm)}”）` : ''}；点击数据集名称查看实体存储、体量、登记年份与海纳门户入口。</p></section>`;
          bodyHtml += renderHainaCard(hainaHits, { heading: state.searchTerm ? `“${state.searchTerm}” · 海纳数据枢纽实体数据（${fmt(hainaHits.length)} 份）` : `海纳数据枢纽实体数据（${fmt(hainaHits.length)} 份）`, showAccessFilter: true });
        } else if (!vis.length) {
          if (state.brushIds && base.length > 0) {
            bodyHtml += `<div class="de-info"><strong>框选范围内 0 / ${fmt(base.length)} 条命中</strong><br>左下「本轮依据 · ${fmt(base.length)}」仍保留本轮全部关联。<div class="de-info-acts"><button type="button" class="oe-btn oe-primary" data-cmd="clearBrush">清除地图框选，恢复 ${fmt(base.length)} 条</button></div></div>`;
          } else if (hainaHits.length > 0 && !isRefScopeActive()) {
            bodyHtml += `<section class="st-turn"><p class="st-a">EarthNano 论文断言库未命中“${esc(state.searchTerm)}”，但在<strong>海纳数据枢纽本地实体存储</strong>中命中 <strong>${fmt(hainaHits.length)}</strong> 份数据集（各条登记年份与访问条件见下方清单）。</p></section>`;
            bodyHtml += renderHainaCard(hainaHits, { heading: `“${state.searchTerm}” · 海纳数据枢纽实体数据（${fmt(hainaHits.length)} 份）`, showAccessFilter: true });
          } else {
            const parsed = adapter.parseQuery(state.searchTerm);
            const failed = parsed.clauses.filter(c => !adapter.items.some(x => c.variants.some(v => x.text.includes(v))));
            const diag = isRefScopeActive()
              ? `已在 ${state.carriedRefs.length} 份已引用资料内按“${esc(state.searchTerm)}”检索，未找到匹配记录。`
              : failed.length
                ? `未找到包含 <strong>${failed.map(c => '“' + esc(c.raw) + '”').join('、')}</strong> 的研究记录，可尝试仅检索基础词或换用英文关键词。`
                : `未找到与“${esc(state.searchTerm)}”匹配的已定位研究记录。`;
            const baseFallback = failed.length && parsed.clauses.length > failed.length
              ? parsed.clauses.filter(c => !failed.includes(c)).map(c => c.raw).join(' ') : '';
            bodyHtml += `<div class="de-info" data-de-status="empty"><strong>未命中已定位研究记录</strong><br>${diag}<div class="de-info-acts">
              ${state.topicFilter >= 0 ? '<button type="button" class="oe-btn oe-primary" data-cmd="resetTopic">恢复全部学科</button>' : ''}
              ${isRefScopeActive() ? `<button type="button" class="oe-btn oe-primary" data-cmd="setRefMode" data-key="global_context">改为全库检索“${esc(state.searchTerm)}”</button>` : ''}
              ${baseFallback ? `<button type="button" class="oe-btn" data-cmd="runQuery" data-key="${esc(baseFallback)}">仅检索基础词 “${esc(baseFallback)}”</button>` : ''}
              ${catHits ? `<button type="button" class="oe-btn" data-cmd="switchCatalog">在完整目录查看 ${fmt(catHits)} 个匹配 DOI →</button>` : ''}
            </div></div>`;
          }
        } else {
          const byQ = new Map(), byDoi = new Map();
          for (const x of vis) { addMap(byQ, x.q, x); addMap(byDoi, x.doi, x); }
          const combos = [...byQ.values()].filter(arr => new Set(arr.map(x => x.doi)).size >= 2).sort((a, b) => b.length - a.length);
          const sharedProducts = [...byDoi.entries()].map(([doi, list]) => ({
            doi, list, papers: new Set(list.map(r => r.p)).size, cells: new Set(list.map(r => r.grid)).size
          })).filter(p => p.papers >= 2 && p.cells >= 2).sort((a, b) => b.list.length - a.list.length);

          if (state.searchTerm && !state.brushIds) {
            const topProduct = sharedProducts[0];
            const isProductLead = topProduct && topProduct.list.length >= 4 && (topProduct.list.length >= vis.length * 0.25 || vis.length >= 120);
            if (isProductLead) {
              const roleCounts = new Map();
              for (const x of vis) { const r = ROLES[x.r[16]] || '其他用途'; roleCounts.set(r, (roleCounts.get(r) || 0) + 1); }
              const topRoles = [...roleCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([r]) => r).join('、');
              const inlineProd = `<button type="button" class="rc-inline" data-cmd="inlineDoi" data-key="${esc(topProduct.doi)}" aria-expanded="${state.inlinePeek?.doi === topProduct.doi}">${esc(adapter.shortDatasetTitle(topProduct.list[0]))}</button>`;
              bodyHtml += `<section class="st-turn"><p class="st-a">检索“${esc(state.searchTerm)}”共命中 <strong>${fmt(vis.length)}</strong> 条研究关联（${fmt(uniqP)} 篇论文、${fmt(uniqD)} 个可定位 DOI）。不同研究主要将其用作${esc(topRoles)}；其中 ${inlineProd} 被 <strong>${fmt(topProduct.papers)}</strong> 篇论文跨 ${fmt(topProduct.cells)} 个网格共用。以下先列出有依据的<strong>代表性科研问题示例</strong>，全部材料见下方列表与左下「本轮依据」。</p>${renderInlinePeekBox()}</section>`;
              const reps = pickRepresentativeRecords(topProduct.list, 3);
              const topScopeId = registerDoiScope({ doi: topProduct.doi, recIds: topProduct.list.map(r => r.id), scopeLabel: `检索“${state.searchTerm}”内` });
              const compareBtn = `<button type="button" class="oe-btn oe-primary" data-cmd="openDoiCompare" data-key="${esc(topProduct.doi)}" data-scope="${topScopeId}">${svgIcon('link')} 双端对照与地图联动（${fmt(topProduct.papers)} 篇） →</button>`;
              bodyHtml += renderRepresentativeTable(reps, `代表性问题示例 · 不同研究共用 ${adapter.shortDatasetTitle(topProduct.list[0])}`, `不同研究共用同一 DOI · ${fmt(topProduct.papers)} 篇`, compareBtn);
              if (combos.length > 0 && vis.length < 400) bodyHtml += renderSameQuestionTable(combos[0], { allowExpandCell: true });
            } else if (combos.length > 0) {
              const leadGroup = combos[0], qz = adapter.summarizeQuestionZh(leadGroup[0]);
              const inlineMembers = leadGroup.slice(0, 4).map(x => `<button type="button" class="rc-inline" data-cmd="inlineRec" data-key="${x.id}" aria-expanded="${state.inlinePeek?.recId === x.id}">${esc(adapter.shortDatasetTitle(x))}</button>`).join(' 与 ') + (leadGroup.length > 4 ? ` 等 ${leadGroup.length} 份资料` : '');
              const otherCount = vis.length - leadGroup.length;
              bodyHtml += `<section class="st-turn"><p class="st-a"><strong>${esc(qz.text)}</strong> 该问题（${esc(leadGroup[0].r[10])}）在同一研究下组合使用了 ${inlineMembers}。${otherCount > 0 ? `此外，本轮检索还命中同主题的其余 ${fmt(otherCount)} 条关联（共 ${fmt(uniqP)} 篇论文、${fmt(vis.length)} 条关联）。` : ''}</p>${renderInlinePeekBox()}</section>`;
              bodyHtml += renderSameQuestionTable(leadGroup, { allowExpandCell: true });
              if (sharedProducts.length > 0) {
                const sp = sharedProducts[0];
                const spScopeId = registerDoiScope({ doi: sp.doi, recIds: sp.list.map(r => r.id), scopeLabel: `检索“${state.searchTerm}”内` });
                bodyHtml += `<div class="de-info"><span class="de-badge de-badge-evidence">不同研究共用同一 DOI</span> 检索结果中 <strong>${esc(adapter.shortDatasetTitle(sp.list[0]))}</strong>（${esc(sp.doi)}）被 ${fmt(sp.papers)} 篇论文跨 ${fmt(sp.cells)} 个网格共用。<div class="de-info-acts"><button type="button" class="oe-btn" data-cmd="openDoiCompare" data-key="${esc(sp.doi)}" data-scope="${spScopeId}">${svgIcon('link')} 进入双端对照与地图联动（${fmt(sp.papers)} 篇） →</button></div></div>`;
              }
            } else {
              const reps = pickRepresentativeRecords(vis, Math.min(vis.length, 4));
              const leadQ = adapter.summarizeQuestionZh(reps[0]);
              const inlineFirst = `<button type="button" class="rc-inline" data-cmd="inlineRec" data-key="${reps[0].id}" aria-expanded="${state.inlinePeek?.recId === reps[0].id}">${esc(adapter.shortDatasetTitle(reps[0]))}</button>`;
              const anyShared = [...byDoi.values()].some(arr => new Set(arr.map(r => r.p)).size >= 2);
              bodyHtml += `<section class="st-turn"><p class="st-a"><strong>${esc(leadQ.text)}</strong> 检索“${esc(state.searchTerm)}”共命中 ${fmt(uniqP)} 篇论文、${fmt(uniqD)} 个 DOI、${fmt(vis.length)} 条关联（以 ${inlineFirst} 等为代表）。${anyShared ? '其中存在跨论文共用同一 DOI 的关联，可点击下方资料核查。' : '这些记录分属不同论文与不同 DOI。'}</p>${renderInlinePeekBox()}</section>`;
            }
          }
          const res = RL.renderCard(vis, { ...rlDeps, title: state.searchTerm ? `“${state.searchTerm}” · 按科研问题浏览` : '全球已定位研究资料' });
          lastRlRecords = res.sorted;
          bodyHtml += res.html;
          if (state.searchTerm && hainaHits.length > 0 && !state.brushIds) {
            bodyHtml += renderHainaCard(hainaHits, { heading: `海纳数据枢纽相关实体数据（${fmt(hainaHits.length)} 份）`, showAccessFilter: true });
          }
        }
      }

      if (studyScroll) {
        studyScroll.innerHTML = `<div class="de-explore" id="deExplore"><div id="deExploreHead">${headHtml}</div><div id="deFeed">${bodyHtml}</div></div>`;
      }
    }

    // ---- Object Canvas (#objectStage: 05A single 48px head, zero outer foot, zero duplicated body actions) ----
    function currentObj() { return state.objStack.at(-1) || null; }
    function pushObjectView(entry) {
      const top = currentObj();
      if (!top && studyScroll) state.savedScroll = studyScroll.scrollTop;
      const curDoc = getObjectStage()?.querySelector('.de-doc');
      if (top && curDoc) top.scrollTop = curDoc.scrollTop;
      if (top && top.view === entry.view && top.recId === entry.recId && top.doi === entry.doi && top.hainaId === entry.hainaId && top.itemIdx === entry.itemIdx) return;
      const defaults = entry.view === 'sources' ? { page: 1, pageSize: 50, filterText: '', mode: state.viewKind === 'catalog' ? 'catalog' : 'study' } : {};
      state.objStack.push({ ...defaults, ...entry, scrollTop: 0 });
      if (entry.recId != null && adapter.recById.has(Number(entry.recId))) state.selectedRec = adapter.recById.get(Number(entry.recId));
      if (mobile.matches) { state.mview = 'sources'; body.dataset.mview = 'sources'; }
      renderObjectCanvas(false);
      updateStatusCards();
      syncMobileViews();
    }
    function popObjectView() {
      if (!state.objStack.length) return;
      if (state.objWide) { state.objWide = false; renderObjectCanvas(true); requestAnimationFrame(() => window.OEGlobe?.resize?.()); return; }
      state.objStack.pop();
      if (!state.objStack.length && mobile.matches && state.mview === 'sources') { state.mview = 'left'; body.dataset.mview = 'left'; }
      renderObjectCanvas(false);
      if (!state.objStack.length && studyScroll) studyScroll.scrollTop = state.savedScroll || 0;
      updateStatusCards();
      syncMobileViews();
      requestAnimationFrame(() => window.OEGlobe?.resize?.());
    }

    function renderObjectCanvas(preserveScroll = false) {
      const objectStage = getObjectStage();
      if (!objectStage) return;
      const cur = currentObj();
      if (!cur || (mobile.matches && state.mview !== 'sources')) {
        objectStage.hidden = true;
        body.removeAttribute('data-de-panel');
        return;
      }
      const prevScroll = preserveScroll ? (objectStage.querySelector('.de-doc')?.scrollTop || 0) : (cur.scrollTop || 0);
      objectStage.hidden = false;
      body.dataset.dePanel = state.objWide ? 'wide' : 'side';

      const depth = state.objStack.length;
      const isCatSources = cur.view === 'sources' && cur.mode === 'catalog';
      const isScopedCanvas = cur.view === 'sources' && !isCatSources && Array.isArray(cur.scopeIds) && cur.scopeIds.length > 0;
      const cmpDeps = { adapter, state, getContextBaseRecords, getVisibleRecords, recordVisibleInYear, svgIcon, iconBtn, hasInStudySet, rlRenderer: RL };
      const cmpCtx = cur.view === 'comparison' && state.activeArc ? CMP.getContext(state.activeArc, cmpDeps) : null;
      const titles = {
        sources: isCatSources ? '目录结果清单' : (isScopedCanvas ? (cur.scopeTitle || '研究资料清单') : '本轮依据'),
        comparison: cmpCtx ? `双端对照 · ${cmpCtx.shortTitle}` : '双端对照与地图联动',
        evidence: '原文依据核查', dataset: 'DOI 目录详情', collection: '研究集',
        haina: '海纳实体存储详情',
        'study32-canvas': state.activeStudy32 ? `专题资料清单 · ${state.activeStudy32.items.length} 份` : '专题资料清单',
        'study32-item': '专题资料详情'
      };
      const headGlyphs = {
        sources: 'source-list', comparison: 'split-compare', evidence: 'paper',
        dataset: 'database', collection: 'bookmark', haina: 'hard-drive',
        'study32-canvas': 'source-list', 'study32-item': 'database'
      };
      const backLabel = depth > 1 ? '返回上一级' : '返回对话';
      const backGlyph = depth > 1 ? 'home' : 'return-to-chat';
      const crumb = depth > 1 ? `<span class="oe-object-crumb de-crumb">${state.objStack.slice(0, -1).map(s => titles[s.view]).join(' › ')} ›</span>` : '';

      let content = '';
      if (cur.view === 'comparison') {
        content = state.activeArc ? (CMP.renderCard(state.activeArc, { ...cmpDeps, canvas: true }) || '<div class="de-info">当前筛选条件下无可对照的端点。</div>') : '<div class="de-info">当前未打开双端对照。</div>';
      } else if (cur.view === 'sources') {
        if (cur.mode === 'catalog') {
          const { hits } = adapter.getCatalogHits(state);
          const filterQ = clean(cur.filterText || '');
          const filtered = filterQ ? hits.filter(d => d[4].includes(filterQ)) : hits;
          const pageSize = cur.pageSize || 50, totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
          cur.page = clamp(cur.page || 1, 1, totalPages);
          const start = (cur.page - 1) * pageSize, slice = filtered.slice(start, start + pageSize);
          content = `
            <div class="de-list-tools">
              <input type="search" class="de-list-search" id="deRcListFilter" value="${esc(cur.filterText || '')}" placeholder="筛选当前 ${fmt(hits.length)} 个目录 DOI…" aria-label="筛选目录结果">
              <span class="de-ep-meta">第 ${cur.page} / ${totalPages} 页 · 共 ${fmt(filtered.length)} 个 DOI</span>
            </div>
            ${slice.map((d, idx) => {
              const gIdx = start + idx + 1, recs = adapter.doiMap.get(d[0]), savedDs = hasInStudySet('dataset', d[0]);
              return `<div class="rc-item" data-row-idx="${gIdx}"><span class="rc-item-idx">#${gIdx}</span><div class="rc-item-body"><button type="button" class="de-entry-title" data-cmd="openDataset" data-key="${esc(d[0])}">${esc(d[1])}</button><small>${esc(d[0])} · ${d[2] ? d[2] + ' 年发布' : '发布年未列'} · ${recs ? `可定位（${recs.length} 条）` : '未上图 · ' + (REASONS[d[3]] || '原因待核')}</small></div>${iconBtn('saveDataset', 'bookmark', savedDs ? '已收藏，查看研究集' : '收藏数据集', d[0], '', savedDs ? 'is-saved' : '')}</div>`;
            }).join('') || '<div class="de-info">当前筛选下无目录条目。</div>'}
            ${totalPages > 1 ? `<div class="de-pager"><span>显示 #${start + 1}–#${Math.min(start + slice.length, filtered.length)} / 共 ${fmt(filtered.length)} 条</span><div class="de-pager-btns"><button type="button" class="oe-btn" data-cmd="srcPage" data-key="1" ${cur.page <= 1 ? 'disabled' : ''}>首页</button><button type="button" class="oe-btn" data-cmd="srcPage" data-key="${cur.page - 1}" ${cur.page <= 1 ? 'disabled' : ''}>上一页</button><button type="button" class="oe-btn" data-cmd="srcPage" data-key="${cur.page + 1}" ${cur.page >= totalPages ? 'disabled' : ''}>下一页</button><button type="button" class="oe-btn" data-cmd="srcPage" data-key="${totalPages}" ${cur.page >= totalPages ? 'disabled' : ''}>末页 (#${fmt(filtered.length)})</button></div></div>` : ''}`;
        } else {
          const contextBase = getContextBaseRecords();
          const visSet = state.brushIds ? new Set(getVisibleRecords().map(x => x.id)) : null;
          const res = RL.renderCanvas({ cur, contextBase, visSet, isScopedCanvas, adapter, state, svgIcon, iconBtn, hasInStudySet, recordVisibleInYear });
          lastRlRecords = res.filtered;
          content = res.html;
        }
      } else if (cur.view === 'evidence') {
        const x = adapter.recById.get(Number(cur.recId));
        if (!x) content = '<p>未找到该依据记录。</p>';
        else {
          const m = adapter.metaObject(x.doi), ex = adapter.extraMap.get(String(x.id)), sw = adapter.isSoftwarePrimaryObs(x);
          const savedDs = hasInStudySet('dataset', x.doi), qz = adapter.summarizeQuestionZh(x);
          const hasRqQuote = Boolean(String(x.r[15] || '').trim()), hasUsageQuote = Boolean(ex && String(ex[4] || '').trim());
          const sameP = hasUsageQuote && ex[2] && ex[2] === x.r[13];
          content = `
            <div class="de-doc-badges">
              <span class="de-badge de-badge-catalog">${esc(m.resourceType || 'Dataset')} · ${x.year} 年发布</span>
              <span class="de-badge de-badge-evidence">${esc(ROLES[x.r[16]] || '其他用途')}</span>
              <span class="de-badge de-badge-schematic">外包框仅作示意（非实测）</span>
              ${sw ? '<span class="de-badge de-badge-warn">待核查 · Software 资源</span>' : ''}
            </div>
            <h2>${esc(x.r[9])}</h2>
            ${sw ? `<div class="de-guard"><strong>资源类型与抽取角色不一致 · 待核查</strong>该 DOI（<code>${esc(x.doi)}</code>，发布方：${esc(m.publisher || '未知')}）目录资源类型为 <strong>Software</strong>，但抽取角色为 <strong>主要观测来源</strong>。保留原文出处供人工核查，不自动认定为实测观测数据。</div>` : ''}
            <section class="de-ev-block" aria-label="研究问题与问题出处">
              <div class="de-ev-head"><h3>1. 研究问题与问题出处</h3><span class="de-badge de-badge-muted">问题标识 ${esc(x.r[10] || '未列')}</span></div>
              ${qz.isZhSummary ? `<p><strong>中文概述（参考）：</strong>${esc(qz.text)}</p><p class="de-ep-meta"><strong>原文研究问题：</strong>${esc(x.r[11] || '未收录英文原问题')}</p>` : `<p><strong>研究问题：</strong>${esc(x.r[11] || qz.text)}</p>`}
              ${hasRqQuote ? `<blockquote class="de-quote" lang="en"><small>问题原文出处 · ${esc(x.r[14] || '章节未列')}（段落 ${esc(x.r[13] || '未列')}）</small>${formatQuote(x.r[15])}</blockquote>` : '<div class="de-info">未收录该研究问题的原文摘录段落。</div>'}
            </section>
            <section class="de-ev-block" aria-label="数据用途与用途出处">
              <div class="de-ev-head"><h3>2. 数据用途与用途出处</h3><span class="de-badge de-badge-catalog">${esc(x.r[12] || '资料实体')}</span><span class="de-badge de-badge-evidence">${esc(ROLES[x.r[16]] || '其他用途')}</span></div>
              <p><strong>${esc(x.r[6])}</strong>（${doiLink(x.doi)}）</p>
              ${VERIFIED_RECS[x.id]?.use ? `<p><strong>中文用途概述：</strong>${esc(VERIFIED_RECS[x.id].use)}</p>` : ''}
              <p><strong>数据用途说明：</strong>${esc(x.r[17] || '未提供用途说明')}</p>
              ${VERIFIED_RECS[x.id]?.note ? `<div class="de-info">${esc(VERIFIED_RECS[x.id].note)}</div>` : ''}
              <p class="de-ep-meta"><strong>关键变量：</strong>${esc(x.r[18] || '未提取变量清单')}　｜　<strong>研究步骤：</strong>${esc(x.r[19] || '未列')}</p>
              ${hasUsageQuote ? `<blockquote class="de-quote" lang="en"><small>数据用途原文出处 · ${esc(ex[3] || '章节未列')}（段落 ${esc(ex[2] || '未列')}${sameP ? ' · 与问题出处同段' : ''}）</small>${formatQuote(ex[4])}</blockquote>` : '<div class="de-info">未收录独立的数据用途原文段落，请核对上方研究问题出处与用途说明。</div>'}
            </section>
            <details class="ep-details" open>
              <summary>3. 文献身份与四维时空口径对照 ▾</summary>
              <dl>
                <dt>论文 DOI</dt><dd>${x.r[8] ? doiLink(x.r[8]) : '未提供论文 DOI'}</dd>
                <dt>数据集 DOI 与发布年</dt><dd>${doiLink(x.doi)}（<strong>${x.year} 年发布</strong>，非观测时段）</dd>
                <dt>具体站点 / 子区域</dt><dd>${esc(adapter.extractRegionPeriodZh(x).region)}（中心 ${coordsText(x.lat, x.lon)} · 网格 ${esc(x.grid)}）</dd>
                <dt>论文分析时段</dt><dd>${esc(adapter.extractRegionPeriodZh(x).period || '未单列分析时段')}</dd>
                <dt>论文外包框示意</dt><dd>${bboxText(x.r[1])} <span class="de-badge de-badge-schematic">琥珀虚线 · 非实测</span></dd>
                <dt>DOI 目录范围</dt><dd>${m.bbox ? bboxText(m.bbox) + ' <span class="de-badge de-badge-catalog">目录登记范围</span>' : '目录未提供外包框'}</dd>
                <dt>原始时空记录</dt><dd>${esc(x.r[23] || '未记录')}</dd>
                <dt>记录编号</dt><dd>记录 #${x.id}</dd>
              </dl>
            </details>
            <div class="de-doc-actions">
              <button type="button" class="oe-btn oe-primary" data-cmd="openDataset" data-key="${esc(x.doi)}">${svgIcon('database')} 查看数据目录详情</button>
              <button type="button" class="oe-btn" data-cmd="saveDataset" data-key="${esc(x.doi)}">${svgIcon('bookmark')} ${savedDs ? '已收藏数据集' : '收藏该数据集'}</button>
            </div>`;
        }
      } else if (cur.view === 'haina') {
        const h = adapter.hainaById?.get(String(cur.hainaId));
        if (!h) {
          content = '<div class="de-info">未找到该海纳数据集记录。</div>';
        } else {
          const linkedRecs = h.doi ? (adapter.doiMap.get(h.doi) || []).filter(recordVisibleInYear) : [];
          content = `
            <div class="de-doc-badges">
              <span class="de-badge de-badge-haina">海纳数据枢纽</span>
              <span class="de-badge de-badge-catalog">${esc(h.accessLabel)}</span>
              <span class="de-badge de-badge-muted">${h.isObjectStorage ? '对象存储' : '本地实体存储'}</span>
              ${h.sizeLabel ? `<span class="de-badge de-badge-muted">${esc(h.sizeLabel)}</span>` : ''}
            </div>
            <h2>${esc(h.title)}</h2>
            <dl>
              <dt>海纳编号</dt><dd>${esc(h.hainaId)}</dd>
              <dt>数据体量</dt><dd>${esc(h.sizeLabel || '未列')}</dd>
              <dt>访问条件</dt><dd>${esc(h.accessLabel)}</dd>
              <dt>登记年份</dt><dd>${esc(h.spanLabel || '未列')}${h.yearSource ? `（来源：${esc(h.yearSource)}）` : ''}</dd>
              <dt>网格覆盖</dt><dd>${h.cells.length ? `${fmt(h.cells.length)} 个 H3 R2 网格${h.coverage ? ' · ' + esc(h.coverage) : ''}` : (esc(h.coverage) || '未定位')}</dd>
              <dt>关联 DOI</dt><dd>${h.doi ? doiLink(h.doi) : '未登记 DOI'}</dd>
              <dt>来源与许可</dt><dd>${esc([h.source, h.license, h.version ? 'v' + h.version : ''].filter(Boolean).join(' · ') || '未列')}</dd>
              <dt>更新日期</dt><dd>${esc(h.updated || '未列')}</dd>
            </dl>
            ${h.description ? `<h3>数据集简介</h3><p>${esc(h.description)}</p>` : ''}
            <div class="de-doc-actions">
              <a class="oe-btn oe-primary" target="_blank" rel="noreferrer" href="${esc(h.url)}">在海纳数据枢纽查看 ↗</a>
              ${h.doi ? `<button type="button" class="oe-btn" data-cmd="openDataset" data-key="${esc(h.doi)}">${svgIcon('database')} 查看 DOI 目录</button>` : ''}
              ${linkedRecs.length >= 2 ? `<button type="button" class="oe-btn" data-cmd="openDoiCompare" data-key="${esc(h.doi)}">${svgIcon('link')} 双端对照（${fmt(linkedRecs.length)} 条）</button>` : ''}
            </div>`;
        }
      } else if (cur.view === 'study32-canvas' && state.activeStudy32) {
        const study = state.activeStudy32;
        const fq = clean(cur.filterText || '');
        const rows = study.items.map((it, idx) => ({ it, idx })).filter(({ it }) => !fq || clean(it.title + ' ' + it.doi + ' ' + it.specs + ' ' + it.channel).includes(fq));
        content = `
          <div class="de-list-tools">
            <input type="search" class="de-list-search" id="deRcListFilter" value="${esc(cur.filterText || '')}" placeholder="筛选当前 ${fmt(study.items.length)} 份专题资料…" aria-label="筛选专题资料">
            <span class="de-ep-meta">命中 ${fmt(rows.length)} / ${fmt(study.items.length)} 份</span>
          </div>
          ${rows.map(({ it, idx }) => {
            const isFoc = state.study32FocusIdx === idx;
            const saved = it.haina ? hasInStudySet('haina', it.haina.hainaId) : hasInStudySet('dataset', it.doi || `s32:${study.key}:${idx}`);
            return `
              <div class="rc-item">
                <span class="rc-item-idx">#${idx + 1}</span>
                <div class="rc-item-body">
                  <button type="button" class="de-entry-title" data-cmd="openStudy32Item" data-key="${idx}">${esc(it.title)}</button>
                  <small>${it.haina ? '海纳数据枢纽' : esc(it.channel)} · ${esc(it.state)}${it.span ? ' · ' + esc(it.span) : ''} · ${it.cells.length ? it.cells.length + ' 格' : '未定位'} · ${esc(it.specs)}</small>
                </div>
                ${it.cells.length ? iconBtn('focusStudy32Item', 'pin', isFoc ? '取消定位' : '定位网格', String(idx), `aria-pressed="${isFoc}"`) : ''}
                ${iconBtn('saveStudy32Item', 'bookmark', saved ? '已收藏，查看研究集' : '收藏资料', String(idx), `aria-pressed="${saved}"`, saved ? 'is-saved' : '')}
              </div>`;
          }).join('') || '<div class="de-info">当前筛选条件下无匹配资料。</div>'}`;
      } else if (cur.view === 'study32-item' && state.activeStudy32) {
        const it = state.activeStudy32.items[Number(cur.itemIdx)];
        if (!it) {
          content = '<div class="de-info">未找到该专题资料记录。</div>';
        } else {
          content = `
            <div class="de-doc-badges">
              <span class="de-badge de-badge-catalog">${esc(it.channel)}</span>
              <span class="de-badge de-badge-muted">${esc(it.state)}</span>
            </div>
            <h2>${esc(it.title)}</h2>
            <dl>
              <dt>所属专题</dt><dd>${esc(state.activeStudy32.title)}</dd>
              <dt>关联 DOI</dt><dd>${it.doi ? doiLink(it.doi) : '未登记 DOI'}</dd>
              <dt>空间定位</dt><dd>${it.cells.length ? `${fmt(it.cells.length)} 个 H3 R2 网格` : '当前快照未提供空间定位'}</dd>
              <dt>规格说明</dt><dd>${esc(it.specs)}</dd>
            </dl>
            <div class="de-info">该资料来自论文引用专题目录；如存在 DOI 可通过上方链接核对原始发布页面。</div>`;
        }
      } else if (cur.view === 'dataset') {
        const m = adapter.metaObject(cur.doi);
        const recs = (adapter.doiMap.get(cur.doi) || []).filter(recordVisibleInYear);
        const haina = adapter.hainaByDoi?.get(clean(m.doi));
        content = `
          <div class="de-doc-badges">
            <span class="de-badge de-badge-catalog">DOI 目录记录</span>
            ${m.resourceType ? `<span class="de-badge ${m.resourceType === 'Software' ? 'de-badge-warn' : 'de-badge-catalog'}">${esc(m.resourceType)}</span>` : ''}
            ${m.year ? `<span class="de-badge de-badge-muted">${m.year} 年发布</span>` : '<span class="de-badge de-badge-muted">发布年未列</span>'}
            ${haina ? '<span class="de-badge de-badge-haina">海纳本地实体存储</span>' : ''}
          </div>
          <h2>${esc(m.title)}</h2>
          <p>${doiLink(m.doi)}</p>
          <dl>
            <dt>发布机构</dt><dd>${esc(m.publisher || '未记录')}</dd>
            <dt>版本与格式</dt><dd>${esc(m.version || '未列')} · ${esc(m.format || '未列')}</dd>
            <dt>资源类型</dt><dd>${esc(m.resourceType || '未列')}</dd>
            <dt>目录时间字段</dt><dd>${esc(m.temporal || '未列')}（分辨率：${esc(m.temporalRes || '未列')}）</dd>
            <dt>空间分辨率</dt><dd>${esc(m.spatialRes || '未列')}</dd>
            <dt>目录登记范围</dt><dd>${m.bbox ? bboxText(m.bbox) + ' <span class="de-badge de-badge-catalog">目录登记范围</span>' : '目录未提供外包框'}</dd>
            <dt>当前年份关联</dt><dd>${recs.length ? `${new Set(recs.map(r => r.p)).size} 篇论文 · ${new Set(recs.map(r => r.grid)).size} 个网格` : `0 条（${m.studies ? '当前年份筛选外' : REASONS[m.reasonIdx] || '未上图'}）`}</dd>
          </dl>
          ${haina ? `<div class="de-info"><strong>海纳数据枢纽本地实体存储</strong> · 海纳编号 ${esc(haina.hainaId)} · ${esc(haina.accessLabel)}${haina.sizeLabel ? ' · ' + esc(haina.sizeLabel) : ''}${haina.spanLabel ? ' · ' + esc(haina.spanLabel) : ''}<div class="de-info-acts"><button type="button" class="oe-btn" data-cmd="openHaina" data-key="${esc(haina.hainaId)}">${svgIcon('hard-drive')} 查看海纳实体存储详情</button></div></div>` : ''}
          ${recs.length >= 2 ? `<div class="de-doc-actions-sm"><button type="button" class="oe-btn oe-primary" data-cmd="openDoiCompare" data-key="${esc(m.doi)}">${svgIcon('link')} 双端对照与地图联动（${fmt(recs.length)} 条）</button></div>` : ''}
          ${m.abstract ? `<h3>目录简介</h3><p>${esc(m.abstract)}</p>` : ''}
          <div class="de-info">目录元数据仅反映 DOI 注册信息；数据产品实测覆盖与观测实值须向发布方核实。</div>`;
      } else if (cur.view === 'collection') {
        syncTaskStudySet();
        const task = getCurrentTask(), dsItems = state.studySet.filter(it => it.kind === 'dataset' || it.kind === 'haina'), evItems = state.studySet.filter(it => it.kind === 'evidence');
        const checkedCnt = state.reuseKeys.size;
        const otherTasks = Object.entries(loadStudySetIndex()).filter(([k, v]) => k !== task.key && v.count > 0);
        const renderEntry = it => {
          const uid = it.kind + ':' + it.key;
          const badgeCls = it.kind === 'haina' ? 'de-badge-haina' : (it.kind === 'dataset' ? 'de-badge-catalog' : 'de-badge-evidence');
          const badgeTxt = it.kind === 'haina' ? '海纳实体数据' : (it.kind === 'dataset' ? '数据集' : '论文依据');
          const openBtn = it.kind === 'evidence'
            ? iconBtn('openEvidence', 'paper', '查看原文依据', String(it.recId))
            : (it.kind === 'haina' ? iconBtn('openHaina', 'hard-drive', '查看海纳实体存储详情', it.hainaId || it.key) : iconBtn('openDataset', 'database', '查看目录详情', it.doi));
          return `<div class="de-set-entry"><div class="de-set-main"><label><input type="checkbox" data-reuse="${esc(uid)}" ${state.reuseKeys.has(uid) ? 'checked' : ''}><span>${esc(it.title)}</span></label><small><span class="de-badge ${badgeCls}">${badgeTxt}</span> · ${esc(it.sub)}</small></div>${openBtn}${iconBtn('dropStudyItem', 'trash', '从研究集移除', uid)}</div>`;
        };
        content = `
          <p class="de-ep-meta">当前任务<strong>「${esc(task.label)}」</strong>研究集共 <strong>${state.studySet.length}</strong> 项（数据集 ${dsItems.length} · 论文依据 ${evItems.length}）。勾选后点击「带入追问」可选择在引用内检索或保留作追问背景。</p>
          ${state.studySet.length ? '' : '<div class="de-info">当前研究集为空。可在列表、原文依据或目录详情中分别收藏数据集与论文依据。</div>'}
          ${dsItems.length ? `<h3>已收藏数据集（${dsItems.length}）</h3>${dsItems.map(renderEntry).join('')}` : ''}
          ${evItems.length ? `<h3>已收藏论文依据（${evItems.length}）</h3>${evItems.map(renderEntry).join('')}` : ''}
          ${state.undoDrop ? `<div class="de-doc-actions-sm"><button type="button" class="oe-btn" data-cmd="undoDrop">撤销移除：${esc(state.undoDrop.title.slice(0, 32))}</button></div>` : ''}
          ${state.studySet.length ? `<div class="de-doc-actions"><button type="button" class="oe-btn oe-primary" data-cmd="carryFromStudySet" ${checkedCnt ? '' : 'disabled'}>带入追问 · ${checkedCnt}</button></div>` : ''}
          ${otherTasks.length ? `<details class="ep-details de-gap-lg"><summary>其他研究任务的收藏（${otherTasks.length} 个任务） ▾</summary><div class="de-doc-stack">${otherTasks.map(([, v]) => `<div class="de-ep-meta">• ${esc(v.label)}：<strong>${v.count}</strong> 项</div>`).join('')}</div></details>` : ''}`;
      }

      let headExclusive = '';
      if (cur.view === 'sources' && !isCatSources) headExclusive = iconBtn('copyRl', 'copy', '复制当前资料清单') + iconBtn('exportRl', 'download', '导出当前资料 CSV');
      else if (cur.view === 'comparison' && state.activeArc) headExclusive = (cmpCtx?.hasGenericNext ? iconBtn('nextDoiPair', 'arrow-left-right', '换一对研究对照') : '') + iconBtn('copyCmp', 'copy', '复制当前双端对照摘要') + iconBtn('exportCmp', 'download', '导出当前对照 CSV');
      else if (cur.view === 'evidence' && cur.recId != null) {
        const savedEv = hasInStudySet('evidence', String(cur.recId)), isLoc = state.locatedRecId === Number(cur.recId);
        headExclusive = iconBtn('focusRec', 'pin', isLoc ? '取消定位' : '定位地球', String(cur.recId), `aria-pressed="${isLoc}"`) + iconBtn('saveEvidence', 'bookmark', savedEv ? '已收藏，查看研究集' : '收藏论文依据', String(cur.recId), `aria-pressed="${savedEv}"`, savedEv ? 'is-saved' : '');
      } else if (cur.view === 'dataset' && cur.doi) {
        const savedDs = hasInStudySet('dataset', cur.doi);
        headExclusive = iconBtn('saveDataset', 'bookmark', savedDs ? '已收藏，查看研究集' : '收藏数据集', cur.doi, `aria-pressed="${savedDs}"`, savedDs ? 'is-saved' : '');
      } else if (cur.view === 'haina' && cur.hainaId) {
        const h = adapter.hainaById?.get(String(cur.hainaId));
        const isFoc = state.hainaFocusId === String(cur.hainaId);
        const savedH = hasInStudySet('haina', String(cur.hainaId));
        headExclusive = (h?.cells?.length ? iconBtn('focusHaina', 'pin', isFoc ? '取消定位' : '定位网格覆盖', h.hainaId, `aria-pressed="${isFoc}"`) : '') + iconBtn('saveHaina', 'bookmark', savedH ? '已收藏，查看研究集' : '收藏海纳数据集', String(cur.hainaId), `aria-pressed="${savedH}"`, savedH ? 'is-saved' : '');
      } else if (cur.view === 'study32-canvas' && state.activeStudy32) {
        headExclusive = iconBtn('exportStudy32', 'download', '导出本专题资料 CSV');
      } else if (cur.view === 'collection' && state.studySet.length) {
        headExclusive = iconBtn('exportStudySet', 'download', '导出研究集 CSV');
      }

      objectStage.innerHTML = `
        <div class="oe-object-sheet de-sheet" tabindex="-1">
          <div class="oe-object-head de-sheet-head">
            ${svgIcon(headGlyphs[cur.view] || 'source-list')}
            ${crumb}<b>${esc(titles[cur.view])}</b>
            ${svgIcon('check', 'oe-icon oe-object-done de-sheet-done')}
            <span class="oe-object-spacer de-sheet-spacer"></span>
            ${headExclusive}
            ${headExclusive ? '<span class="oe-object-sep de-sheet-sep" aria-hidden="true"></span>' : ''}
            ${iconBtn('toggleObjWide', state.objWide ? 'minimize' : 'maximize', state.objWide ? '还原与地球并排' : '放大画布')}
            ${iconBtn('backObj', backGlyph, backLabel)}
          </div>
          <div class="oe-object-doc de-doc">${content}</div>
        </div>`;
      const newDoc = objectStage.querySelector('.de-doc');
      if (newDoc) newDoc.scrollTop = prevScroll || 0;
      const filterEl = $('#deRcListFilter');
      if (filterEl) {
        filterEl.addEventListener('input', e => {
          cur.filterText = e.target.value; cur.page = 1; cur.scrollTop = 0;
          const pos = e.target.selectionStart;
          renderObjectCanvas(false);
          const next = $('#deRcListFilter');
          if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch {} }
        });
      }
    }

    // ---- Above-Bar Control Rack (#rack) & Status Cards (#source, #legend) & #tools ----
    function setTray(name) {
      state.openTray = state.openTray === name ? null : name;
      if (panel) panel.hidden = !state.openTray;
      if (desk) desk.dataset.composerWidth = state.openTray ? 'expanded' : 'compact';
      renderRack();
    }
    function renderRack() {
      if (!state.active || !tabsEl || !panel || !collapseBox) return;
      const isBbox = state.spatialMode === 'bbox';
      const yrShort = isBbox ? '全时段' : (state.singleYear ? `${state.year}单年` : (state.year === 2000 ? '截至2000' : `2000–${state.year}`));
      const yrLong = isBbox ? ' 2000–2026' : (state.singleYear ? '发布' : '发布年');
      const spShort = isBbox ? '外包框示意' : '中心 · 2,477格';
      const refCnt = state.carriedRefs.length;
      let scopeLabel = '', scopeAccent = false;
      if (refCnt > 0) { scopeLabel = `引用 ${refCnt} 项${state.refMode === 'in_refs' ? ' · 限内' : ' · 背景'}`; scopeAccent = true; }
      else if (state.brushIds) { scopeLabel = `框选 ${fmt(getVisibleRecords().length)} 条`; scopeAccent = true; }
      else if (state.viewKind === 'study32' && state.activeStudy32) scopeLabel = `专题 ${fmt(state.activeStudy32.items.length)} 份`;
      else if (state.viewKind === 'cell' && state.activeCell) scopeLabel = `整格 ${fmt(getVisibleRecords().length)} 条`;
      else if (state.viewKind === 'catalog') scopeLabel = `目录 ${fmt(adapter.getCatalogHits(state).hits.length)}`;
      else if (state.viewKind === 'arc' && state.activeArc) scopeLabel = state.activeArc.kind === 'joint' ? '多资料网络' : (state.activeArc.scopedIds ? `双端对照 · ${fmt(getVisibleRecords().length)}条` : '双端对照');
      else if (state.hainaOnly) scopeLabel = '海纳数据枢纽';
      else if (state.searchTerm) scopeLabel = `“${state.searchTerm}”`;

      tabsEl.innerHTML = `
        <button type="button" class="de-chip is-priority ${isBbox ? 'is-warn' : ''}" data-de-tray="time" aria-expanded="${state.openTray === 'time'}">${svgIcon('clock')}<span>${esc(yrShort)}<em class="de-chip-long">${esc(yrLong)}</em></span></button>
        <button type="button" class="de-chip ${isBbox ? 'is-warn' : ''}" data-de-tray="spatial" aria-expanded="${state.openTray === 'spatial'}">${svgIcon('grid')}<span>${esc(spShort)}</span></button>
        ${scopeLabel ? `<button type="button" class="de-chip ${scopeAccent ? 'is-priority is-accent' : ''}" data-de-tray="scope" aria-expanded="${state.openTray === 'scope'}">${svgIcon(refCnt ? 'quote' : 'pin')}<span>${esc(scopeLabel)}</span></button>` : ''}`;
      collapseBox.innerHTML = iconBtn('toggleRack', state.openTray ? 'chevron-down' : 'chevron-up', state.openTray ? '收起上方操作区' : '展开上方操作区');
      if (desk) desk.dataset.composerWidth = state.openTray ? 'expanded' : 'compact';

      if (!state.openTray) { panel.hidden = true; panel.innerHTML = ''; return; }
      panel.hidden = false;
      if (state.openTray === 'time') {
        const dis = isBbox, h27 = adapter.tier1.hist27 || [], yIdx = clamp(state.year - 2000, 0, Math.max(0, h27.length - 1));
        const cur = h27[yIdx] || [0, 0, 0, 0];
        const doisN = dis ? adapter.tier1.meta.locatedDois : (state.singleYear ? cur[2] : cur[0]);
        const papersN = dis ? adapter.tier1.meta.locatedPapers : (state.singleYear ? cur[3] : cur[1]);
        const maxS = Math.max(1, ...h27.map(v => v[2] || 0));
        const bars = h27.map((v, i) => {
          const cls = dis ? '' : (i === yIdx ? 'now' : (state.singleYear || i > yIdx ? 'future' : ''));
          const pct = v[2] ? Math.max(6, Math.round(100 * v[2] / maxS)) : 0;
          return `<i class="${cls}" style="height:${pct}%"></i>`;
        }).join('');
        panel.innerHTML = `
          <div class="de-time-panel">
            <div class="de-time-top">
              <button type="button" class="de-time-play" data-cmd="playYears" data-glyph="${state.playingYears ? 'pause' : 'play'}" aria-label="${state.playingYears ? '暂停按发布年播放' : '按数据集发布年播放'}" ${dis ? 'disabled' : ''}>${svgIcon(state.playingYears ? 'pause' : 'play')}</button>
              <div class="de-time-stat">${dis ? `全时段 2000–2026<small>· ${fmt(doisN)} DOI · ${fmt(papersN)} 篇论文</small>` : `${state.singleYear ? state.year + ' 年' : '截至 ' + state.year + ' 年'} · ${fmt(doisN)} DOI<small>· ${fmt(papersN)} 篇论文</small>`}</div>
              <button type="button" class="de-pill" data-cmd="toggleSingleYear" aria-pressed="${state.singleYear}" ${dis ? 'disabled' : ''}>${state.singleYear ? '单年' : '累计'}</button>
            </div>
            <div class="de-time-plot">
              <div id="deBars" class="${dis ? 'is-disabled' : ''}">${bars}</div>
              <input id="deYearSlider" type="range" min="2000" max="2026" step="1" value="${state.year}" aria-label="数据集发布年份" ${dis ? 'disabled' : ''}>
              <div class="de-time-ticks"><span>2000</span><span>2013</span><span>2026</span></div>
            </div>
            <div class="de-time-caveat">
              <span>${dis ? '<strong>全时段示意（2000–2026）</strong>：外包框示意铺格不支持逐年筛选，切回“研究区中心”即可按发布年筛选' : '按<strong>数据集 DOI 发布年</strong>统计（非论文发表年，非观测时段）'}</span>
              <span>${dis ? '' : '跨年份保持固定标尺'}</span>
            </div>
          </div>`;
        const sl = $('#deYearSlider');
        if (sl) sl.addEventListener('input', e => { stopYearPlayback(); state.year = Number(e.target.value); globe?.recomputeYearBands(); renderAll(true); });
      } else if (state.openTray === 'spatial') {
        panel.innerHTML = `
          <div class="de-spatial-panel">
            <div class="de-spatial-row">
              <span class="de-ep-meta"><strong>底层聚合口径</strong></span>
              <div class="de-seg-group" role="group" aria-label="空间聚合口径">
                <button type="button" data-cmd="setSpatialMode" data-key="center" aria-pressed="${state.spatialMode === 'center'}">研究区中心（默认 · 2,477 格）</button>
                <button type="button" data-cmd="setSpatialMode" data-key="bbox" aria-pressed="${state.spatialMode === 'bbox'}">外包框示意铺格（全时段 · 5,473 格）</button>
              </div>
            </div>
            <div class="de-spatial-row">
              <label class="de-check-line"><input type="checkbox" data-de-check="studyBbox" ${state.showStudyBbox ? 'checked' : ''}><i class="de-swatch-dash"></i> 论文外包框示意（非实测）</label>
              <label class="de-check-line"><input type="checkbox" data-de-check="catalogBbox" ${state.showCatalogBbox ? 'checked' : ''}><i class="de-swatch-cat"></i> DOI 目录登记范围</label>
            </div>
            <div class="de-spatial-row">
              <span class="de-ep-meta">${state.spatialMode === 'bbox' ? '全时段（2000–2026）示意铺格，仅作聚合口径对照。' : '按论文研究区中心落格，DOI 去重与跨格降权，支持按数据集发布年筛选。'}</span>
              <button type="button" class="oe-btn" data-cmd="brush" ${state.viewKind === 'catalog' || state.viewKind === 'study32' || state.hainaOnly ? 'disabled' : ''}>${svgIcon('box-select')} ${globe?.isBrushing() ? '取消框选' : '框选当前结果'}</button>
            </div>
          </div>`;
      } else if (state.openTray === 'scope') {
        const base = getContextBaseRecords(), vis = getVisibleRecords();
        let summary = '当前为全球范围。';
        if (state.viewKind === 'study32' && state.activeStudy32) summary = `当前专题：${state.activeStudy32.title}（${fmt(state.activeStudy32.items.length)} 份资料 · ${fmt(state.activeStudy32.markCount)} 个定位网格）`;
        else if (state.viewKind === 'cell' && state.activeCell) summary = `当前范围：整格 ${state.activeCell.id}（${state.activeCell.label || '研究区中心网格'} · ${fmt(vis.length)} 条关联）`;
        else if (state.viewKind === 'arc' && state.activeArc) summary = `当前范围：${state.activeArc.kind === 'joint' ? '同一研究问题 · 多资料网络' : '共用 DOI 双端对照 ' + (state.activeArc.doi || '')}（${fmt(vis.length)} / ${fmt(base.length)} 条关联）`;
        else if (state.viewKind === 'catalog') { const h = adapter.getCatalogHits(state); summary = `当前范围：完整 DOI 目录（${fmt(h.hits.length)} 个目录 DOI，其中 ${fmt(h.mappedCnt)} 个可定位）`; }
        else if (state.hainaOnly) summary = `当前范围：海纳数据枢纽实体存储（共 ${fmt(adapter.hainaList.length)} 份）`;
        else if (state.searchTerm) summary = `当前检索：“${state.searchTerm}”（${fmt(vis.length)} 条关联）`;
        const refsHtml = state.carriedRefs.length ? `<div class="de-ref-chips">${state.carriedRefs.map(r => `<button type="button" class="de-ref-chip" data-cmd="removeRef" data-key="${esc(r.key)}">${esc(r.label)} ×</button>`).join('')}</div><div class="de-spatial-row"><span class="de-ep-meta"><strong>引用使用方式</strong></span><div class="de-seg-group" role="group" aria-label="引用检索作用域"><button type="button" data-cmd="setRefMode" data-key="in_refs" aria-pressed="${state.refMode === 'in_refs'}">在已引用内检索</button><button type="button" data-cmd="setRefMode" data-key="global_context" aria-pressed="${state.refMode === 'global_context'}">全库检索（仅作追问背景）</button></div></div>` : '';
        panel.innerHTML = `<div class="de-spatial-panel"><div class="de-ep-meta">${esc(summary)}</div>${refsHtml}<div class="de-spatial-row"><div class="de-scope-btns">${state.returnSearch ? `<button type="button" class="oe-btn oe-primary" data-cmd="returnToSearch">← 返回原检索“${esc(state.returnSearch.term)}”（${fmt(state.returnSearch.count)} 条）</button>` : ''}<button type="button" class="oe-btn" data-cmd="center">${svgIcon('center')} 居中定位</button>${state.carriedRefs.length ? `<button type="button" class="oe-btn" data-cmd="clearRefs">${svgIcon('close')} 清除引用</button>` : ''}${state.brushIds ? `<button type="button" class="oe-btn" data-cmd="clearBrush">${svgIcon('close')} 清除框选</button>` : ''}<button type="button" class="oe-btn" data-cmd="clearScope">${svgIcon('home')} 清除范围</button></div></div></div>`;
      }
    }

    function updateStatusCards() {
      if (!state.active) return;
      syncTaskStudySet();
      const isCatalog = state.viewKind === 'catalog', cur = currentObj();
      const bgCells = state.spatialMode === 'bbox' ? (adapter.tier1.meta.bboxCells || 5473) : (globe?.populated.filter(c => c.band >= 0).length || 2477);
      let srcLabel = '本轮依据', srcCount = 0, focusDetail = '', tickMid = '';
      if (state.viewKind === 'loading') {
        srcLabel = '正在载入'; srcCount = 0;
        focusDetail = '全量快照解压中…';
        tickMid = `全球背景 ${fmt(bgCells)} 格 · 载入中`;
      } else if (state.viewKind === 'error') {
        srcLabel = '加载失败'; srcCount = 0;
        focusDetail = '快照加载异常';
        tickMid = `全球背景 ${fmt(bgCells)} 格 · 加载失败`;
      } else if (state.viewKind === 'study32' && state.activeStudy32) {
        const st32 = state.activeStudy32;
        srcLabel = '专题资料'; srcCount = st32.items.length;
        focusDetail = `${fmt(st32.items.length)} 份资料 · ${fmt(st32.markCount)} 格`;
        tickMid = `专题 ${fmt(st32.markCount)} 格 · 背景 ${fmt(bgCells)} 格`;
      } else if (isCatalog) {
        const { hits, mappedCnt } = adapter.getCatalogHits(state);
        srcLabel = state.unmappedOnly ? '未上图目录' : '目录结果'; srcCount = hits.length;
        focusDetail = `${fmt(hits.length)} 个目录 DOI（${fmt(mappedCnt)} 个可定位）`;
        tickMid = state.unmappedOnly || mappedCnt === 0 ? `未上图 ${fmt(hits.length)} · 背景 ${fmt(bgCells)} 格` : `目录 ${fmt(hits.length)} · 可定位 ${fmt(mappedCnt)}`;
      } else if (state.hainaOnly) {
        const hh = state.viewKind === 'cell' && state.activeCell
          ? (adapter.hainaByCell.get(state.activeCell.id) || [])
          : adapter.searchHaina(state.searchTerm, { access: state.hainaAccess });
        const hCells = new Set(hh.flatMap(h => h.cells)).size;
        srcLabel = '海纳数据'; srcCount = hh.length;
        focusDetail = `${fmt(hh.length)} 份海纳实体数据 · ${fmt(hCells)} 格`;
        tickMid = `海纳 ${fmt(hh.length)} 份 · 背景 ${fmt(bgCells)} 格`;
      } else {
        const base = getContextBaseRecords(), vis = getVisibleRecords();
        const hitCells = new Set(vis.map(x => x.grid)).size;
        const hasFocus = !!(state.searchTerm || state.activeCell || state.activeArc || state.brushIds || isRefScopeActive());
        srcCount = base.length;
        focusDetail = hasFocus ? `${fmt(vis.length)} 条 · ${fmt(hitCells)} 格${state.brushIds ? '（框选）' : ''}` : '全部已定位研究';
        tickMid = hasFocus ? `本轮 ${fmt(vis.length)} 条 · 背景 ${fmt(bgCells)} 格` : `全球背景 ${fmt(bgCells)} 格`;
      }
      if (sourceCard && window.viewStatus) {
        window.viewStatus(sourceCard, 'Conversation', [
          `<button type="button" class="oe-content-action" data-cmd="toggleCollection" aria-pressed="${cur?.view === 'collection'}">${svgIcon('bookmark')}<span class="lbl">研究集</span><span class="oe-count">· ${fmt(state.studySet.length)}</span>${svgIcon('next')}</button>`,
          `<button type="button" class="oe-content-action" data-cmd="toggleSources" aria-pressed="${cur?.view === 'sources' || cur?.view === 'study32-canvas'}">${svgIcon('source-list')}<span class="lbl">${esc(srcLabel)}</span><span class="oe-count">${state.viewKind === 'loading' ? '· …' : (state.viewKind === 'error' ? '· !' : '· ' + fmt(srcCount))}</span>${svgIcon('next')}</button>`
        ]);
      }
      if (legendCard && window.viewStatus) {
        const detail = state.geoDetailOpen ? `<div class="oe-map-detail"><div><span>全球背景</span><strong>${state.spatialMode === 'bbox' ? '外包框示意 · 5,473 格' : `研究区中心 · ${fmt(bgCells)} 格`}</strong></div><div><span>${isCatalog ? '目录筛选' : '本轮命中'}</span><strong>${focusDetail}</strong></div><div><span>年份口径</span><strong>${state.spatialMode === 'bbox' ? '全时段（2000–2026）' : (state.singleYear ? state.year + ' 单年发布' : '截至 ' + state.year + ' 年发布')}</strong></div></div>` : '';
        const toggleBtn = iconBtn('geoDetail', state.geoDetailOpen ? 'chevron-down' : 'chevron-up', state.geoDetailOpen ? '收起地图状态' : '展开地图状态', '', `aria-expanded="${state.geoDetailOpen}"`);
        const infoBtn = iconBtn('legendInfo', 'info', '图例与空间语义');
        const ramp = `<div class="oe-legend"><div class="oe-legend-head"><b class="oe-legend-title">${state.spatialMode === 'bbox' ? '外包框示意铺格（非实测）' : '研究区中心聚集度'}</b>${infoBtn}${toggleBtn}</div><div class="strip de-legend-strip"></div><div class="tick"><span>低</span><span>${tickMid}</span><span>高</span></div></div>`;
        const hiddenLayer = `<div class="oe-layer-state">${svgIcon('data')}<span>网格分布已隐藏</span><button type="button" class="rc-link" data-cmd="toggleLayer">显示</button>${toggleBtn}</div>`;
        window.viewStatus(legendCard, 'GeoView', [detail, state.showLayer ? ramp : hiddenLayer]);
      }
    }

    function syncTools() {
      if (!state.active || !toolsEl) return;
      toolsEl.hidden = mobile.matches;
      body.toggleAttribute('data-max-map', !!state.maxMap);
      toolsEl.innerHTML = [
        iconBtn('maxMap', state.maxMap ? 'minimize' : 'maximize', state.maxMap ? '恢复工作台' : '最大化地图', '', `aria-pressed="${state.maxMap}"`),
        iconBtn('toggleLayer', 'data', state.showLayer ? '隐藏网格分布' : '显示网格分布', '', `aria-pressed="${state.showLayer}"`),
        iconBtn('center', 'center', '恢复研究视野'),
        iconBtn('zoomIn', 'plus', '放大地图', '', state.zoom >= 5.5 ? 'disabled' : ''),
        iconBtn('zoomOut', 'minus', '缩小地图', '', state.zoom <= 0.95 ? 'disabled' : '')
      ].join('');
    }

    function syncViewport() {
      body.toggleAttribute('data-fused', !mobile.matches);
      $('#appDivider').hidden = mobile.matches;
      $('#appMobViews').hidden = !mobile.matches;
    }

    // Keep the active object and the selected tab in sync across the split breakpoint.
    mobile.addEventListener('change', () => {
      if (!state.active) return;
      syncViewport();
      if (mobile.matches) {
        state.maxMap = false;
        state.mview = state.objStack.length ? 'sources' : 'left';
      }
      syncMobileViews();
      renderObjectCanvas(true);
      syncTools();
      window.OEGlobe?.resize?.();
    });

    function syncMobileViews() {
      if (!state.active) return;
      const hasObj = state.objStack.length > 0;
      if (mobSrcBtn) mobSrcBtn.textContent = hasObj && !['sources', 'study32-canvas'].includes(currentObj()?.view) ? '画布' : '依据';
      $$('#appMobViews button[data-mview]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mview === state.mview)));
      body.dataset.mview = state.mview;
    }

    function renderAll(preserveScroll = false) {
      if (!state.active) return;
      const scTop = preserveScroll && studyScroll ? studyScroll.scrollTop : 0;
      renderStream();
      renderObjectCanvas(preserveScroll);
      renderRack();
      updateStatusCards();
      syncTools();
      syncMobileViews();
      if (studyScroll && preserveScroll) studyScroll.scrollTop = scTop;
      globe?.syncHeatLayer?.();
      window.OEGlobe?.redraw?.();
    }

    // ---- Unified Command Dispatcher ----
    function runCmd(cmd, key, targetEl) {
      if (cmd === 'home') { leave(); window.OEApp?.enterLanding?.(false); return; }
      if (cmd === 'cardFold') {
        if (state.foldedCards.has(key)) state.foldedCards.delete(key); else state.foldedCards.add(key);
        renderAll(true); return;
      }
      if (cmd === 'rlFold') { state.rlCollapsed = !state.rlCollapsed; renderAll(true); return; }
      if (cmd === 'cmpFold') { state.cmpCollapsed = !state.cmpCollapsed; renderAll(true); return; }
      if (cmd === 'openRlCanvas') {
        const sc = scopeRegistry.get(key);
        pushObjectView({ view: 'sources', scopeIds: sc?.ids || null, scopeTitle: sc?.title || '研究资料清单' });
        return;
      }
      if (cmd === 'openCmpCanvas') { pushObjectView({ view: 'comparison' }); return; }
      if (cmd === 'expandCanvasScope') {
        const cur = currentObj(); if (cur) { cur.scopeIds = null; cur.scopeTitle = '本轮依据'; cur.page = 1; renderObjectCanvas(false); }
        return;
      }
      if (cmd === 'toggleSources') {
        if (state.viewKind === 'study32') {
          if (currentObj()?.view === 'study32-canvas') { state.objStack = []; renderObjectCanvas(false); updateStatusCards(); syncMobileViews(); }
          else { state.objStack = []; pushObjectView({ view: 'study32-canvas', filterText: '' }); }
          return;
        }
        if (currentObj()?.view === 'sources') { state.objStack = []; renderObjectCanvas(false); updateStatusCards(); syncMobileViews(); }
        else { state.objStack = []; pushObjectView({ view: 'sources' }); }
        return;
      }
      if (cmd === 'toggleStudy32Haina') { state.study32HainaOnly = !state.study32HainaOnly; renderAll(true); return; }
      if (cmd === 'openStudy32Canvas') { pushObjectView({ view: 'study32-canvas', filterText: '' }); return; }
      if (cmd === 'openStudy32Item' && state.activeStudy32) {
        const idx = Number(key), it = state.activeStudy32.items[idx];
        if (!it) return;
        state.study32FocusIdx = idx;
        renderStream();
        globe?.syncHeatLayer?.();
        window.OEGlobe?.redraw?.();
        if (it.haina) pushObjectView({ view: 'haina', hainaId: it.haina.hainaId });
        else if (it.doi && (adapter.dsMap.has(it.doi) || adapter.doiMap.has(it.doi))) pushObjectView({ view: 'dataset', doi: it.doi });
        else pushObjectView({ view: 'study32-item', itemIdx: idx });
        return;
      }
      if (cmd === 'study32Draft') {
        if (!askInput) return;
        if (askInput.value.trim()) { toast('已保留草稿，请先处理当前输入'); return; }
        askInput.value = key;
        askInput.dispatchEvent(new Event('input', { bubbles: true }));
        askInput.focus();
        toast('已填入追问草稿，可修改后发送');
        return;
      }
      if (cmd === 'editStudy32Prev') {
        if (!askInput) return;
        if (askInput.value.trim()) { toast('已保留草稿，请先处理当前输入'); return; }
        const lastQ = state.study32Turns.at(-1)?.q || '';
        if (!lastQ) return;
        askInput.value = lastQ;
        askInput.dispatchEvent(new Event('input', { bubbles: true }));
        askInput.focus();
        return;
      }
      if (cmd === 'focusStudy32Item' && state.activeStudy32) {
        const idx = Number(key), it = state.activeStudy32.items[idx];
        state.study32FocusIdx = state.study32FocusIdx === idx ? -1 : idx;
        if (state.study32FocusIdx >= 0 && it?.cells?.length) globe?.frameCells(it.cells);
        else globe?.frameCells(state.activeStudy32.markCells);
        renderAll(true); return;
      }
      if (cmd === 'saveStudy32Item' && state.activeStudy32) {
        const idx = Number(key), it = state.activeStudy32.items[idx];
        if (!it) return;
        if (it.haina) {
          addToStudySet({ kind: 'haina', key: it.haina.hainaId, hainaId: it.haina.hainaId, doi: it.haina.doi, title: it.haina.shortTitle, sub: `海纳编号 ${it.haina.hainaId} · ${it.haina.accessLabel}${it.haina.sizeLabel ? ' · ' + it.haina.sizeLabel : ''}` });
        } else {
          const dk = it.doi || `s32:${state.activeStudy32.key}:${idx}`;
          addToStudySet({ kind: 'dataset', key: dk, doi: it.doi || dk, title: it.title, sub: `${it.channel} · ${it.state}` });
        }
        return;
      }
      if (cmd === 'exportStudy32' && state.activeStudy32) {
        const rows = [['序号', '资料标题', '来源渠道', '访问状态', '登记年份', '定位网格数', 'DOI', '海纳编号']];
        state.activeStudy32.items.forEach((it, idx) => rows.push([idx + 1, it.title, it.channel, it.state, it.span, it.cells.length, it.doi, it.haina?.hainaId || '']));
        const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'oneearth-study-resources.csv'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        toast(`已导出 ${state.activeStudy32.items.length} 份专题资料 CSV`); return;
      }
      if (cmd === 'toggleHainaOnly') {
        state.hainaOnly = !state.hainaOnly;
        renderAll(false);
        if (state.hainaOnly) {
          const hh = state.viewKind === 'cell' && state.activeCell
            ? (adapter.hainaByCell.get(state.activeCell.id) || [])
            : adapter.searchHaina(state.searchTerm, { access: state.hainaAccess });
          const cids = [...new Set(hh.flatMap(h => h.cells))];
          if (cids.length) globe?.frameCells(cids);
        }
        return;
      }
      if (cmd === 'openHainaBrowse') { openSearch('海纳数据枢纽', { preserveRefs: false }); return; }
      if (cmd === 'setHainaAccess') { state.hainaAccess = key; renderAll(true); return; }
      if (cmd === 'openHaina') { pushObjectView({ view: 'haina', hainaId: key }); return; }
      if (cmd === 'focusHaina') {
        state.hainaFocusId = state.hainaFocusId === key ? null : key;
        const h = adapter.hainaById?.get(String(key));
        if (state.hainaFocusId && h?.cells?.length) globe?.frameCells(h.cells);
        renderAll(true); return;
      }
      if (cmd === 'saveHaina') {
        const h = adapter.hainaById?.get(String(key));
        if (!h) return;
        addToStudySet({ kind: 'haina', key: h.hainaId, hainaId: h.hainaId, doi: h.doi, title: h.shortTitle, sub: `海纳编号 ${h.hainaId} · ${h.accessLabel}${h.sizeLabel ? ' · ' + h.sizeLabel : ''}` });
        return;
      }
      if (cmd === 'exportHaina') {
        const hh = state.viewKind === 'cell' && state.activeCell
          ? (adapter.hainaByCell.get(state.activeCell.id) || [])
          : adapter.searchHaina(state.searchTerm, { access: state.hainaAccess });
        const rows = [['海纳编号', '数据集标题', '访问条件', '体量', '登记年份', '网格数', 'DOI', '海纳门户地址']];
        hh.forEach(h => rows.push([h.hainaId, h.title, h.accessLabel, h.sizeLabel, h.spanLabel, h.cells.length, h.doi, h.url]));
        const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'oneearth-haina-datasets.csv'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
        toast(`已导出 ${hh.length} 份海纳数据集 CSV`); return;
      }
      if (cmd === 'toggleCollection') {
        if (currentObj()?.view === 'collection') { state.objStack = []; renderObjectCanvas(false); updateStatusCards(); syncMobileViews(); }
        else { state.objStack = []; pushObjectView({ view: 'collection' }); }
        return;
      }
      if (cmd === 'openEvidence') { pushObjectView({ view: 'evidence', recId: Number(key) }); return; }
      if (cmd === 'openDataset') { pushObjectView({ view: 'dataset', doi: key }); return; }
      if (cmd === 'backObj') { popObjectView(); return; }
      if (cmd === 'toggleObjWide') { state.objWide = !state.objWide; renderObjectCanvas(true); requestAnimationFrame(() => window.OEGlobe?.resize?.()); return; }
      if (cmd === 'peekRec') { const id = Number(key); state.peekRecId = state.peekRecId === id ? null : id; renderAll(true); return; }
      if (cmd === 'dismissPeek') { state.peekRecId = null; renderAll(true); return; }
      if (cmd === 'inlineRec') { const id = Number(key); state.inlinePeek = state.inlinePeek?.recId === id ? null : { recId: id }; renderAll(true); return; }
      if (cmd === 'inlineDoi') { state.inlinePeek = state.inlinePeek?.doi === key ? null : { doi: key }; renderAll(true); return; }
      if (cmd === 'dismissInline') { state.inlinePeek = null; renderAll(true); return; }
      if (cmd === 'focusRec') {
        const id = Number(key);
        state.locatedRecId = state.locatedRecId === id ? null : id;
        const rec = adapter.recById.get(id);
        if (state.locatedRecId != null && rec) { state.selectedRec = rec; window.OEGlobe?.flyTo?.(rec.lon, rec.lat, 2.3, 680); }
        renderAll(true); return;
      }
      if (cmd === 'focusEndpoint' && state.activeArc) {
        state.activeArc.focusedSide = state.activeArc.focusedSide === key ? null : key;
        const rec = key === 'A' ? state.activeArc.recA : state.activeArc.recB;
        if (state.activeArc.focusedSide && rec) { state.selectedRec = rec; window.OEGlobe?.flyTo?.(rec.lon, rec.lat, 2.2, 680); }
        renderAll(true); return;
      }
      if (cmd === 'saveEvidence') {
        const x = adapter.recById.get(Number(key)); if (!x) return;
        addToStudySet({ kind: 'evidence', key: String(x.id), recId: x.id, doi: x.doi, title: adapter.summarizeQuestionZh(x).text, sub: `${adapter.shortDatasetTitle(x)} · ${x.year} · ${x.doi}` });
        return;
      }
      if (cmd === 'saveDataset') {
        const m = adapter.metaObject(key);
        addToStudySet({ kind: 'dataset', key: m.doi, doi: m.doi, title: m.title, sub: `${m.resourceType || 'Dataset'} · ${m.year || '年份未列'} · ${m.doi}` });
        return;
      }
      if (cmd === 'dropStudyItem') {
        syncTaskStudySet();
        const idx = state.studySet.findIndex(it => (it.kind + ':' + it.key) === key);
        if (idx >= 0) { state.undoDrop = state.studySet.splice(idx, 1)[0]; state.reuseKeys.delete(key); saveStudySet(); renderAll(true); }
        return;
      }
      if (cmd === 'undoDrop' && state.undoDrop) {
        state.studySet.push(state.undoDrop); state.undoDrop = null; saveStudySet(); renderAll(true); return;
      }
      if (cmd === 'exportStudySet') { exportStudySetCsv(); return; }
      if (cmd === 'goldGroup') { const rec = adapter.recById.get(Number(key)); if (rec) openGold(rec, { fromSearch: state.viewKind === 'search' }); return; }
      if (cmd === 'goldFit') { globe?.frameRecords(getVisibleRecords()); return; }
      if (cmd === 'openCellFromSearch') { openCell(key, { fromSearch: true }); return; }
      if (cmd === 'returnToSearch' && state.returnSearch) { openSearch(state.returnSearch.term); return; }
      if (cmd === 'openDoiCompare') {
        const scopeId = targetEl?.dataset?.scope;
        const sc = scopeId ? doiScopeRegistry.get(scopeId) : null;
        const returnCtx = state.viewKind === 'cell' && state.activeCell
          ? { kind: 'cell', cellId: state.activeCell.id, label: `返回网格 ${state.activeCell.label || state.activeCell.id.slice(0, 9)}` }
          : (state.viewKind === 'search' && state.searchTerm
            ? { kind: 'search', term: state.searchTerm, label: `返回检索“${state.searchTerm}”` } : null);
        openArc({ doi: key, scopedIds: sc?.recIds || null, scopeLabel: sc?.scopeLabel || '', returnCtx });
        return;
      }
      if (cmd === 'returnFromArc' && state.activeArc?.returnCtx) {
        const rc = state.activeArc.returnCtx;
        if (rc.kind === 'cell') openCell(rc.cellId);
        else if (rc.kind === 'search') openSearch(rc.term);
        return;
      }
      if (cmd === 'expandArcToGlobal' && state.activeArc) {
        state.activeArc.savedScopeIds = state.activeArc.scopedIds;
        state.activeArc.savedScopeLabel = state.activeArc.scopeLabel;
        state.activeArc.scopedIds = null;
        state.activeArc.scopeLabel = '';
        state.activeArc.pairIdx = 0;
        renderAll(false); globe?.frameRecords(getVisibleRecords()); return;
      }
      if (cmd === 'shrinkArcToScope' && state.activeArc?.savedScopeIds) {
        state.activeArc.scopedIds = state.activeArc.savedScopeIds;
        state.activeArc.scopeLabel = state.activeArc.savedScopeLabel;
        state.activeArc.savedScopeIds = null;
        const vis = getVisibleRecords();
        const [a, b] = pickBestPair(vis, 0);
        state.activeArc.recA = a; state.activeArc.recB = b;
        state.activeArc.cellA = a ? globe?.byId.get(a.grid) : null;
        state.activeArc.cellB = b ? globe?.byId.get(b.grid) : null;
        renderAll(false); globe?.frameRecords([a, b].filter(Boolean)); return;
      }
      if (cmd === 'nextDoiPair' && state.activeArc) {
        const vis = getVisibleRecords();
        state.activeArc.pairIdx = (state.activeArc.pairIdx || 0) + 1;
        const [a, b] = pickBestPair(vis, state.activeArc.pairIdx);
        state.activeArc.recA = a; state.activeArc.recB = b;
        state.activeArc.cellA = a ? globe?.byId.get(a.grid) : null;
        state.activeArc.cellB = b ? globe?.byId.get(b.grid) : null;
        state.activeArc.focusedSide = null;
        renderAll(true); globe?.frameRecords([a, b].filter(Boolean)); return;
      }
      if (cmd === 'era5Pair' && state.activeArc) {
        const [idA, idB] = key.split(',').map(Number);
        const a = adapter.recById.get(idA), b = adapter.recById.get(idB);
        if (a && b) {
          state.activeArc.recA = a; state.activeArc.recB = b;
          state.activeArc.cellA = globe?.byId.get(a.grid); state.activeArc.cellB = globe?.byId.get(b.grid);
          state.activeArc.focusedSide = null;
          renderAll(true); globe?.frameRecords([a, b]);
        }
        return;
      }
      if (cmd === 'toggleExpandArc' && state.activeArc) { state.activeArc.expandAll = !state.activeArc.expandAll; renderAll(true); return; }
      if (cmd === 'switchCatalog') { openCatalog(state.searchTerm, { unmappedOnly: false }); return; }
      if (cmd === 'openCatalogAll') { openCatalog('', { unmappedOnly: false }); return; }
      if (cmd === 'switchSearch') { openSearch(state.searchTerm); return; }
      if (cmd === 'toggleUnmapped') { state.unmappedOnly = !state.unmappedOnly; renderAll(false); return; }
      if (cmd === 'runQuery') { openSearch(key); return; }
      if (cmd === 'openCuratedTask' && key) { leave(); window.OEApp?.openTask?.(key); return; }
      if (cmd === 'retrySnapshot') {
        const pr = pendingRoute;
        const retrySeq = pr ? pr.seq : ++routeSeq;
        state.viewKind = 'loading';
        renderAll(false);
        adapter.retryLoad().then(ok => {
          if (retrySeq !== routeSeq) return;
          if (ok) {
            globe?.rebuildGoldGroups();
            globe?.syncHeatLayer?.();
            if (pendingRoute && pendingRoute.seq === retrySeq) {
              const fn = pendingRoute.fn;
              pendingRoute = null;
              loadingLabel = '';
              fn();
            } else if (state.active) {
              renderAll(false);
            }
          } else if (state.active) {
            state.viewKind = 'error';
            renderAll(false);
          }
        });
        return;
      }
      if (cmd === 'more') { state.listLimit += 30; renderAll(true); return; }
      if (cmd === 'srcPage') { const cur = currentObj(); if (cur) { cur.page = Number(key); cur.scrollTop = 0; renderObjectCanvas(false); } return; }
      if (cmd === 'resetRlFilter') { const cur = currentObj(); if (cur) { cur.filterText = ''; cur.page = 1; renderObjectCanvas(false); } return; }
      if (cmd === 'resetTopic') { state.topicFilter = -1; renderAll(false); return; }
      if (cmd === 'rlSelectPage') {
        $$('#objectStage [data-pick]').forEach(cb => state.selectedIds.add(Number(cb.dataset.pick)));
        renderObjectCanvas(true); return;
      }
      if (cmd === 'cmpSelectPair' && state.activeArc) {
        if (state.activeArc.recA) state.selectedIds.add(state.activeArc.recA.id);
        if (state.activeArc.recB) state.selectedIds.add(state.activeArc.recB.id);
        renderObjectCanvas(true); return;
      }
      if (cmd === 'clearSelection') { state.selectedIds.clear(); renderObjectCanvas(true); return; }
      if (cmd === 'saveSelected') {
        let added = 0;
        for (const id of state.selectedIds) {
          const x = adapter.recById.get(id);
          if (x && !hasInStudySet('evidence', String(x.id))) {
            state.studySet.push({ kind: 'evidence', key: String(x.id), recId: x.id, doi: x.doi, title: adapter.summarizeQuestionZh(x).text, sub: `${adapter.shortDatasetTitle(x)} · ${x.year} · ${x.doi}` });
            added++;
          }
        }
        saveStudySet(); toast(added ? `已将 ${added} 条依据加入研究集` : '所选依据已在研究集中'); renderAll(true); return;
      }
      if (cmd === 'carrySelected') {
        const refs = buildMergedRefsFromRecIds([...state.selectedIds]);
        if (!refs.length) return;
        for (const r of refs) {
          const ex = state.carriedRefs.find(e => e.key === r.key);
          if (ex) { ex.recIds = [...new Set([...(ex.recIds || []), ...r.recIds])]; ex.label = buildMergedRefsFromRecIds(ex.recIds)[0]?.label || ex.label; }
          else state.carriedRefs.push(r);
        }
        state.selectedIds.clear(); state.objStack = []; state.openTray = 'scope';
        renderAll(false); toast(`已带入 ${refs.length} 份引用（同 DOI 自动合并）`); return;
      }
      if (cmd === 'carryFromStudySet') {
        const recIds = [];
        for (const uid of state.reuseKeys) {
          const it = state.studySet.find(x => (x.kind + ':' + x.key) === uid);
          if (it?.recId != null) recIds.push(it.recId);
          else if (it?.doi) { const r = adapter.doiMap.get(it.doi)?.[0]; if (r) recIds.push(r.id); }
        }
        const refs = buildMergedRefsFromRecIds(recIds);
        if (!refs.length) return;
        state.carriedRefs = refs; state.reuseKeys.clear(); state.objStack = []; state.openTray = 'scope';
        renderAll(false); toast(`已从研究集带入 ${refs.length} 份引用`); return;
      }
      if (cmd === 'removeRef') { state.carriedRefs = state.carriedRefs.filter(r => r.key !== key); renderAll(false); return; }
      if (cmd === 'clearRefs') { state.carriedRefs = []; renderAll(false); return; }
      if (cmd === 'setRefMode') { state.refMode = key; renderAll(false); return; }
      if (cmd === 'copyRl' || cmd === 'exportRl') {
        const sc = key ? scopeRegistry.get(key) : null;
        const list = sc ? sc.ids.map(id => adapter.recById.get(id)).filter(Boolean) : lastRlRecords;
        RL.exportRecords(list, cmd === 'copyRl', adapter, toast); return;
      }
      if (cmd === 'copyCmp' || cmd === 'exportCmp') {
        CMP.exportComparison(state.activeArc, cmd === 'copyCmp', adapter, toast, RL.exportRecords); return;
      }
      if (cmd === 'toggleRack') { setTray(state.openTray ? null : 'time'); return; }
      if (cmd === 'toggleSingleYear') { state.singleYear = !state.singleYear; globe?.recomputeYearBands(); renderAll(true); return; }
      if (cmd === 'playYears') {
        if (state.playingYears) { stopYearPlayback(); renderRack(); return; }
        state.playingYears = true; if (state.year >= 2026) state.year = 2000;
        renderRack();
        state.playTimer = setInterval(() => {
          state.year++;
          if (state.year > 2026) { state.year = 2026; stopYearPlayback(); }
          globe?.recomputeYearBands(); renderAll(true);
        }, 420);
        return;
      }
      if (cmd === 'setSpatialMode') {
        state.spatialMode = key; if (key === 'bbox') stopYearPlayback();
        globe?.recomputeYearBands(); renderAll(true); return;
      }
      if (cmd === 'brush') {
        if (state.viewKind === 'catalog') { toast('目录视图不支持地图框选'); return; }
        if (state.viewKind === 'study32') { toast('专题目录视图不支持地图框选'); return; }
        if (state.hainaOnly) { toast('海纳实体数据视图不支持地图框选'); return; }
        globe?.startBrush(getContextBaseRecords().length); renderRack(); return;
      }
      if (cmd === 'clearBrush') { state.brushIds = null; renderAll(false); return; }
      if (cmd === 'clearScope') {
        state.searchTerm = ''; state.activeCell = null; state.activeArc = null; state.activeStudy32 = null; state.study32FocusIdx = -1; state.study32Turns = [];
        state.hainaOnly = false; state.hainaAccess = ''; state.hainaFocusId = null;
        state.brushIds = null; state.carriedRefs = []; state.viewKind = 'search'; state.openTray = null;
        renderAll(false); window.OEGlobe?.flyTo?.(110, 28, 1.0, 620); return;
      }
      if (cmd === 'jumpYear') { state.year = Number(key) || 2026; state.singleYear = false; globe?.recomputeYearBands(); renderAll(false); return; }
      if (cmd === 'geoDetail') { state.geoDetailOpen = !state.geoDetailOpen; updateStatusCards(); return; }
      if (cmd === 'legendInfo' && geoInfoDialog) {
        const bodyP = geoInfoDialog.querySelector('p');
        if (bodyP) {
          bodyP.innerHTML = `<strong>研究区中心聚集度（默认 · 2,477 格）</strong>：按每篇论文的研究区中心落入全球六边形网格；格内按数据集 DOI 去重，并对跨多格的大范围数据适度降权。色阶采用固定对数标尺，跨年份切换保持统一刻度。<br><br><strong>数据关系与范围线</strong>：<br>• <strong>金色连线 / 聚合节点</strong>：同一研究问题下的多资料组合；跨格以字母标记研究区，同格合并为单点，不表示物理传输路径。<br>• <strong>青绿实线 / 聚合节点</strong>：不同论文共用同一数据产品（DOI），不表示两地存在物理传播关系；默认保留入口范围，可按需扩展至全库。<br>• <strong>琥珀虚线 / 青蓝点划线</strong>：分别为论文研究区外包框示意与 DOI 目录登记范围（如有），均不等同于产品实测覆盖。`;
        }
        geoInfoDialog.showModal(); return;
      }
      if (cmd === 'toggleLayer') { state.showLayer = !state.showLayer; globe?.syncHeatLayer?.(); updateStatusCards(); syncTools(); window.OEGlobe?.redraw?.(); return; }
      if (cmd === 'maxMap') { state.maxMap = !state.maxMap; syncTools(); requestAnimationFrame(() => window.OEGlobe?.resize?.()); return; }
      if (cmd === 'center') {
        if (state.viewKind === 'loading' || state.viewKind === 'error') return;
        if (state.viewKind === 'study32' && state.activeStudy32) { globe?.frameCells?.(state.activeStudy32.markCells); return; }
        if (state.hainaFocusId) { const h = adapter.hainaById?.get(state.hainaFocusId); if (h?.cells?.length) { globe?.frameCells?.(h.cells); return; } }
        if (state.hainaOnly) {
          const hh = adapter.searchHaina(state.searchTerm, { access: state.hainaAccess });
          const cids = [...new Set(hh.flatMap(h => h.cells))];
          if (cids.length) { globe?.frameCells?.(cids); return; }
        }
        globe?.frameRecords(getVisibleRecords()); return;
      }
      if (cmd === 'zoomIn') { state.zoom = clamp(state.zoom * 1.32, 0.9, 6); window.OEGlobe?.setZoom?.(state.zoom); syncTools(); return; }
      if (cmd === 'zoomOut') { state.zoom = clamp(state.zoom / 1.32, 0.9, 6); window.OEGlobe?.setZoom?.(state.zoom); syncTools(); return; }
    }

    // ---- Scoped Event Listeners (Active ONLY when state.active === true!) ----
    document.addEventListener('click', e => {
      if (!state.active) return;
      const trayBtn = e.target.closest?.('[data-de-tray]');
      if (trayBtn) { e.stopImmediatePropagation(); setTray(trayBtn.dataset.deTray); return; }

      const cmdEl = e.target.closest?.('[data-cmd]');
      if (cmdEl && (cmdEl.closest('#studyScroll,#objectStage,#rack,#source,#legend,#tools,.app-add-menu'))) {
        e.stopImmediatePropagation();
        closeAddMenu();
        runCmd(cmdEl.dataset.cmd, cmdEl.dataset.key || '', cmdEl);
        return;
      }
      if (e.target.closest?.('#appAdd')) {
        e.preventDefault(); e.stopImmediatePropagation();
        if (state.addMenuOpen) { closeAddMenu(); return; }
        state.addMenuOpen = true;
        addBtn?.setAttribute('aria-expanded', 'true');
        const menu = document.createElement('div');
        menu.className = 'app-add-menu'; menu.setAttribute('role', 'menu');
        const noBrush = state.viewKind === 'catalog' || state.viewKind === 'study32' || state.hainaOnly;
        menu.innerHTML = `
          <button type="button" role="menuitem" data-cmd="brush" ${noBrush ? 'disabled' : ''}>${svgIcon('box-select')}<span>框选当前结果中的研究区</span></button>
          <button type="button" role="menuitem" data-cmd="toggleCollection">${svgIcon('bookmark')}<span>打开当前任务研究集</span></button>
          <button type="button" role="menuitem" data-cmd="openHainaBrowse">${svgIcon('hard-drive')}<span>浏览海纳数据枢纽实体数据</span><small>${fmt(adapter.hainaList.length)}</small></button>
          <button type="button" role="menuitem" data-cmd="openCatalogAll">${svgIcon('database')}<span>浏览完整 DOI 目录</span><small>${fmt(adapter.tier1.meta.catalogDois || adapter.catalog.length)}</small></button>
          <button type="button" role="menuitem" data-cmd="clearScope">${svgIcon('replay')}<span>重置筛选回到全球分布</span></button>`;
        $('#ask')?.appendChild(menu);
        return;
      }
      const mobBtn = e.target.closest?.('#appMobViews button[data-mview]');
      if (mobBtn) {
        e.stopImmediatePropagation();
        switchMobileView(mobBtn.dataset.mview);
        return;
      }
      if (state.addMenuOpen && !e.target.closest?.('#appAdd,.app-add-menu')) closeAddMenu();
    }, true);

    document.addEventListener('change', e => {
      if (!state.active) return;
      const t = e.target;
      if (t.id === 'deTopicSelect') { state.topicFilter = Number(t.value); renderAll(false); return; }
      if (t.id === 'deRlSortSelect') { state.rlSort = t.value; renderAll(true); return; }
      if (t.dataset?.pick != null) {
        const id = Number(t.dataset.pick);
        if (t.checked) state.selectedIds.add(id); else state.selectedIds.delete(id);
        renderObjectCanvas(true); return;
      }
      if (t.dataset?.reuse != null) {
        if (t.checked) state.reuseKeys.add(t.dataset.reuse); else state.reuseKeys.delete(t.dataset.reuse);
        renderObjectCanvas(true); return;
      }
      if (t.dataset?.deCheck === 'studyBbox') { state.showStudyBbox = t.checked; window.OEGlobe?.redraw?.(); return; }
      if (t.dataset?.deCheck === 'catalogBbox') { state.showCatalogBbox = t.checked; window.OEGlobe?.redraw?.(); return; }
    });

    document.addEventListener('keydown', e => {
      if (!state.active) return;
      if (e.key === 'Escape' && globe?.isBrushing()) { e.preventDefault(); globe.cancelBrush(); renderRack(); return; }
      if (e.key === 'Escape' && state.openTray && !document.querySelector('dialog[open]')) { e.preventDefault(); setTray(null); return; }
      CMP.handleKeydown(e, {
        state,
        onFocusSide(side, inCanvas) {
          if (!state.activeArc) return;
          state.activeArc.focusedSide = side;
          const rec = side === 'A' ? state.activeArc.recA : state.activeArc.recB;
          if (rec) { state.selectedRec = rec; window.OEGlobe?.flyTo?.(rec.lon, rec.lat, 2.2, 680); }
          renderAll(true);
          const root = inCanvas ? getObjectStage() : studyScroll;
          root?.querySelector(`.rc-cmp-ep[data-side="${side}"]`)?.focus({ preventScroll: true });
        },
        onClearSide() {
          if (!state.activeArc) return;
          state.activeArc.focusedSide = null;
          renderAll(true);
        }
      });
    });

    // ---- Scenarios & URL Parameter Deep Links ----
    function openScenario(name) {
      if (deferUntilReady(`专题“${name}”`, () => openScenario(name))) return;
      if (name === 'pamir') {
        const r = adapter.qMap.get('d3bbb11a-773c-4b4c-9923-dfb843d0128c|RQ1')?.[0];
        if (r) openGold(r);
      } else if (name === 'east-asia') {
        const r = adapter.qMap.get('6e87e949-a801-4bc6-af3b-6667e9728a71|RQ1')?.[0];
        if (r) openGold(r);
      } else if (name === 'mangkhut') {
        openSearch('台风山竹');
      } else if (name === 'era5') {
        openArc({ doi: '10.24381/cds.adbb2d47', pairIds: [935, 911] });
      } else if (name === 'alaska') {
        openSearch('ERA5 Alaska');
      } else if (name === 'florence') {
        openSearch('Florence');
      } else if (name === 'iceland') {
        openCell('820777fffffffff');
      } else if (name === 'rikubetsu') {
        openSearch('陆别站');
      }
    }

    function handleSubmit(q, scope) {
      const text = String(q || '').trim();
      if (!text) {
        window.OEApp?.syncSend?.();
        return false;
      }
      const exactStudy = adapter.studies32.find(t => t.title.toLowerCase() === text.toLowerCase());
      if (exactStudy) {
        openStudy32(exactStudy.key);
        clearComposerInput();
        return true;
      }
      if (state.active) {
        if (state.viewKind === 'study32' && state.activeStudy32) {
          replyStudy32(text);
          clearComposerInput();
          return true;
        }
        openSearch(text, { preserveRefs: true });
        clearComposerInput();
        return true;
      }
      if (!scope) {
        openSearch(text, { preserveRefs: false });
        clearComposerInput();
        return true;
      }
      return false;
    }

    function handleUrlParams(params) {
      if (params.has('study')) {
        const ok = openStudy32(params.get('study'));
        if (!ok && params.get('task')) window.OEApp?.openTask?.(params.get('task'));
        return true;
      }
      const de = params.get('de') || params.get('scenario');
      const q = params.get('q');
      const cell = params.get('cell');
      if (de) { openScenario(de); return true; }
      if (cell) { openCell(cell); return true; }
      if (q) { openSearch(q); return true; }
      return false;
    }

    // ---- Landing Live Preview & Suggestions (Single-Engine, Full-Snapshot Coherent + Arrow/Enter/Esc Keyboard) ----
    let sugIdx = -1;
    function setSugActive(nextIdx) {
      if (!suggestionsEl || suggestionsEl.hidden) {
        sugIdx = -1;
        askInput?.removeAttribute('aria-activedescendant');
        return;
      }
      const btns = $$('button[data-sug-act]', suggestionsEl);
      if (!btns.length) {
        sugIdx = -1;
        askInput?.removeAttribute('aria-activedescendant');
        return;
      }
      sugIdx = nextIdx;
      btns.forEach((b, i) => {
        const active = i === sugIdx;
        b.classList.toggle('selected', active);
        b.setAttribute('aria-selected', String(active));
      });
      if (sugIdx >= 0 && btns[sugIdx]) {
        askInput?.setAttribute('aria-activedescendant', btns[sugIdx].id);
        btns[sugIdx].scrollIntoView?.({ block: 'nearest' });
      } else {
        askInput?.removeAttribute('aria-activedescendant');
      }
    }

    function renderSuggestions(rows) {
      if (!suggestionsEl) return;
      suggestionsEl.setAttribute('role', 'listbox');
      suggestionsEl.innerHTML = rows.map((r, i) =>
        `<button type="button" id="de-sug-${i}" role="option" aria-selected="false" data-sug-act="${esc(r.act)}" data-sug-val="${esc(r.val)}"><span>${r.label}</span><small>${r.meta}</small></button>`
      ).join('');
      suggestionsEl.hidden = rows.length === 0;
      sugIdx = -1;
      askInput?.removeAttribute('aria-activedescendant');
    }

    function updateLandingLivePreview() {
      if (state.active || body.dataset.stage !== 'landing' || !askInput) return;
      const q = askInput.value.trim();
      if (!q) {
        if (suggestionsEl) { suggestionsEl.hidden = true; suggestionsEl.replaceChildren(); }
        sugIdx = -1;
        askInput.removeAttribute('aria-activedescendant');
        globe?.setLandingPreview?.(null);
        return;
      }
      if (adapter.loadState === 'loading') {
        globe?.setLandingPreview?.({ query: q, loading: true, cellIds: new Set() });
        renderSuggestions([{ act: 'search', val: q, label: `查找“${esc(q)}”`, meta: '全量快照载入中…' }]);
        return;
      }
      if (adapter.loadState === 'error') {
        globe?.setLandingPreview?.(null);
        renderSuggestions([{ act: 'search', val: q, label: `查找“${esc(q)}”`, meta: '快照加载异常' }]);
        return;
      }
      const m = adapter.makeMatcher(q);
      const recs = adapter.items.filter(x => m(x.text));
      const cellIds = new Set(recs.map(r => r.grid).filter(Boolean));
      const catHits = adapter.getCatalogHits({ searchTerm: q }).hits.length;
      const hainaHits = adapter.searchHaina(q);
      if (!cellIds.size && hainaHits.length) {
        for (const h of hainaHits) for (const cid of h.cells) cellIds.add(cid);
      }
      const curated = findCuratedTask(q);
      globe?.setLandingPreview?.({ query: q, loading: false, cellIds, recCount: recs.length, gridCount: cellIds.size, hainaCount: hainaHits.length });
      if (suggestionsEl) {
        const rows = [];
        rows.push({
          act: 'search', val: q,
          label: `查找“${esc(q)}”`,
          meta: recs.length ? `${fmt(recs.length)} 条关联 · ${fmt(cellIds.size)} 格` : (hainaHits.length ? `海纳 ${fmt(hainaHits.length)} 份` : '0 条关联')
        });
        if (catHits > 0) {
          rows.push({ act: 'catalog', val: q, label: `在完整 DOI 目录查找“${esc(q)}”`, meta: `${fmt(catHits)} 个 DOI` });
        }
        if (hainaHits.length > 0 && recs.length > 0) {
          rows.push({ act: 'haina', val: q, label: '海纳数据枢纽实体数据', meta: `${fmt(hainaHits.length)} 份` });
        }
        if (curated) {
          rows.push({
            act: 'task', val: curated.id,
            label: curated.matchKind === 'direct' ? `打开研究样例：${esc(curated.label)}` : `使用该数据的研究示例：${esc(curated.label)}`,
            meta: curated.kind === 'case' ? `${curated.matchKind === 'example' ? '示例 · ' : ''}#${esc(curated.id)}` : '继承任务'
          });
        }
        renderSuggestions(rows);
      }
    }

    function executeSuggestionBtn(btn) {
      if (!btn) return;
      const act = btn.dataset.sugAct, val = btn.dataset.sugVal || '';
      if (act === 'catalog') { openCatalog(val); clearComposerInput(); }
      else if (act === 'haina') { openSearch(val, { preserveRefs: false }); state.hainaOnly = true; renderAll(false); clearComposerInput(); }
      else if (act === 'task') { clearComposerInput(); window.OEApp?.openTask?.(val); }
      else { handleSubmit(val, null); }
    }

    askInput?.addEventListener('input', updateLandingLivePreview);
    askInput?.addEventListener('keydown', e => {
      if (state.active || !suggestionsEl || suggestionsEl.hidden) return;
      const btns = $$('button[data-sug-act]', suggestionsEl);
      if (!btns.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSugActive(sugIdx < 0 ? 0 : (sugIdx + 1) % btns.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSugActive(sugIdx <= 0 ? btns.length - 1 : sugIdx - 1);
        return;
      }
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && !e.shiftKey && sugIdx >= 0 && btns[sugIdx]) {
        e.preventDefault();
        e.stopImmediatePropagation();
        executeSuggestionBtn(btns[sugIdx]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        suggestionsEl.hidden = true;
        suggestionsEl.replaceChildren();
        sugIdx = -1;
        askInput.removeAttribute('aria-activedescendant');
      }
    }, true);
    suggestionsEl?.addEventListener('click', e => {
      const btn = e.target.closest?.('button[data-sug-act]');
      if (!btn) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      executeSuggestionBtn(btn);
    });
    $('#grid-card')?.addEventListener('click', e => {
      const gc = e.currentTarget;
      if (gc?.dataset.livePreview === 'true' && askInput?.value.trim()) {
        e.stopImmediatePropagation();
        handleSubmit(askInput.value.trim(), null);
      }
    });

    // ---- Same-Tab Reload Full Session Persistence (Task + Filters + Selection + Refs + Canvas Stack + Context-Bound Draft) ----
    const embedded = window.parent !== window;

    function computeDeContextKey(d) {
      if (!d) return '';
      return [
        d.viewKind || '',
        d.searchTerm || '',
        d.activeCellId || '',
        d.activeArc?.kind || '',
        d.activeArc?.doi || d.activeArc?.qk || '',
        d.study32Key || '',
        d.hainaOnly ? '1' : '0'
      ].join('|');
    }

    function serializeDeState() {
      if (!state.active || state.viewKind === 'loading' || state.viewKind === 'error') return null;
      const d = {
        viewKind: state.viewKind,
        searchTerm: state.searchTerm,
        returnSearch: state.returnSearch ? { ...state.returnSearch } : null,
        activeCellId: state.activeCell?.id || null,
        activeArc: state.activeArc ? {
          kind: state.activeArc.kind,
          qk: state.activeArc.qk || null,
          recAId: state.activeArc.recA?.id ?? null,
          recBId: state.activeArc.recB?.id ?? null,
          overlap: !!state.activeArc.overlap,
          doi: state.activeArc.doi || null,
          scopedIds: Array.isArray(state.activeArc.scopedIds) ? [...state.activeArc.scopedIds] : null,
          scopeLabel: state.activeArc.scopeLabel || '',
          savedScopeIds: Array.isArray(state.activeArc.savedScopeIds) ? [...state.activeArc.savedScopeIds] : null,
          savedScopeLabel: state.activeArc.savedScopeLabel || '',
          returnCtx: state.activeArc.returnCtx ? { ...state.activeArc.returnCtx } : null,
          focusedSide: state.activeArc.focusedSide || null,
          pairIdx: state.activeArc.pairIdx || 0,
          expandAll: !!state.activeArc.expandAll
        } : null,
        study32Key: state.activeStudy32?.key || null,
        study32FocusIdx: state.study32FocusIdx,
        study32HainaOnly: !!state.study32HainaOnly,
        study32Turns: Array.isArray(state.study32Turns) ? state.study32Turns.map(t => ({ ...t })) : [],
        hainaOnly: !!state.hainaOnly,
        hainaAccess: state.hainaAccess || '',
        hainaFocusId: state.hainaFocusId || null,
        year: state.year,
        singleYear: !!state.singleYear,
        spatialMode: state.spatialMode,
        showLayer: !!state.showLayer,
        showStudyBbox: !!state.showStudyBbox,
        showCatalogBbox: !!state.showCatalogBbox,
        brushIds: state.brushIds ? [...state.brushIds] : null,
        topicFilter: state.topicFilter,
        rlSort: state.rlSort,
        unmappedOnly: !!state.unmappedOnly,
        listLimit: state.listLimit,
        selectedIds: [...state.selectedIds],
        carriedRefs: state.carriedRefs.map(r => ({ ...r, recIds: Array.isArray(r.recIds) ? [...r.recIds] : [] })),
        refMode: state.refMode,
        openTray: state.openTray,
        objStack: state.objStack.map(s => ({ ...s })),
        objWide: !!state.objWide,
        mview: state.mview
      };
      d.contextKey = computeDeContextKey(d);
      return d;
    }

    window.addEventListener('pagehide', () => {
      if (embedded) return;
      try {
        const deSnap = serializeDeState();
        if (!deSnap) { sessionStorage.removeItem(DE_SESSION_KEY); return; }
        sessionStorage.setItem(DE_SESSION_KEY, JSON.stringify({
          entryUrl: location.pathname + location.search,
          deActive: true,
          draft: askInput?.value || '',
          draftContextKey: deSnap.contextKey,
          de: deSnap
        }));
      } catch {}
    });

    function applyReloadSession(snap) {
      const d = snap?.de;
      if (!d) return false;
      if (d.viewKind !== 'study32' && deferUntilReady('恢复当前研究任务', () => {
        if (!applyReloadSession(snap)) {
          if (!handleUrlParams(pendingParams)) { leave(); window.OEApp?.enterLanding?.(false); }
        }
      })) return true;

      let restoredArc = null;
      let restoredCell = null;
      let restoredStudy = null;

      if (d.viewKind === 'study32') {
        restoredStudy = d.study32Key ? adapter.getStudy32(d.study32Key) : null;
        if (!restoredStudy) {
          if (snap.draft) toast('原专题未能匹配，已跳过旧草稿以避免错配');
          return false;
        }
      } else if (d.viewKind === 'cell') {
        restoredCell = d.activeCellId ? globe?.byId.get(d.activeCellId) : null;
        if (!restoredCell) {
          if (snap.draft) toast('原网格视图未能匹配，已跳过旧草稿以避免错配');
          return false;
        }
      } else if (d.viewKind === 'arc' && d.activeArc) {
        const a = d.activeArc;
        if (a.kind === 'joint') {
          const recA = (a.recAId != null ? adapter.recById.get(a.recAId) : null) || (a.qk ? adapter.qMap.get(a.qk)?.[0] : null);
          if (!recA) {
            if (snap.draft) toast('原专题网络未能匹配，已跳过旧草稿以避免错配');
            return false;
          }
          restoredArc = { kind: 'joint', qk: a.qk || recA.q, recA, overlap: !!a.overlap };
        } else {
          const recA = a.recAId != null ? adapter.recById.get(a.recAId) : null;
          const recB = a.recBId != null ? adapter.recById.get(a.recBId) : null;
          if (!a.doi || (!recA && !recB)) {
            if (snap.draft) toast('原双端对照未能匹配，已跳过旧草稿以避免错配');
            return false;
          }
          restoredArc = {
            kind: 'doi', doi: a.doi, recA, recB,
            cellA: recA ? globe?.byId.get(recA.grid) : null,
            cellB: recB ? globe?.byId.get(recB.grid) : null,
            scopedIds: Array.isArray(a.scopedIds) ? [...a.scopedIds] : null,
            scopeLabel: a.scopeLabel || '',
            savedScopeIds: Array.isArray(a.savedScopeIds) ? [...a.savedScopeIds] : null,
            savedScopeLabel: a.savedScopeLabel || '',
            returnCtx: a.returnCtx ? { ...a.returnCtx } : null,
            focusedSide: a.focusedSide || null,
            pairIdx: a.pairIdx || 0,
            expandAll: !!a.expandAll
          };
        }
      } else if (d.viewKind !== 'search' && d.viewKind !== 'catalog') {
        if (snap.draft) toast('原研究视图未能匹配，已跳过旧草稿以避免错配');
        return false;
      }

      enterDataEarthShell(d.viewKind === 'study32' ? 'catalog' : 'de', restoredStudy);
      state.viewKind = d.viewKind;
      state.searchTerm = d.searchTerm || '';
      state.returnSearch = d.returnSearch ? { ...d.returnSearch } : null;
      state.activeCell = restoredCell;
      state.activeArc = restoredArc;
      state.activeStudy32 = restoredStudy;
      state.study32FocusIdx = Number.isInteger(d.study32FocusIdx) ? d.study32FocusIdx : -1;
      state.study32HainaOnly = !!d.study32HainaOnly;
      state.study32Turns = Array.isArray(d.study32Turns) ? d.study32Turns.map(t => ({ ...t })) : [];
      state.hainaOnly = !!d.hainaOnly;
      state.hainaAccess = d.hainaAccess || '';
      state.hainaFocusId = d.hainaFocusId || null;
      state.year = Number.isFinite(d.year) ? d.year : 2026;
      state.singleYear = !!d.singleYear;
      state.spatialMode = d.spatialMode === 'bbox' ? 'bbox' : 'center';
      state.showLayer = d.showLayer !== false;
      state.showStudyBbox = d.showStudyBbox !== false;
      state.showCatalogBbox = d.showCatalogBbox !== false;
      state.brushIds = Array.isArray(d.brushIds) ? new Set(d.brushIds) : null;
      state.topicFilter = Number.isFinite(d.topicFilter) ? d.topicFilter : -1;
      state.rlSort = d.rlSort || 'default';
      state.unmappedOnly = !!d.unmappedOnly;
      state.listLimit = Number.isFinite(d.listLimit) ? d.listLimit : 30;
      state.selectedIds = new Set(Array.isArray(d.selectedIds) ? d.selectedIds : []);
      state.carriedRefs = Array.isArray(d.carriedRefs) ? d.carriedRefs.map(r => ({ ...r, recIds: Array.isArray(r.recIds) ? [...r.recIds] : [] })) : [];
      state.refMode = d.refMode === 'global_context' ? 'global_context' : 'in_refs';
      state.openTray = d.openTray || null;
      state.objStack = Array.isArray(d.objStack) ? d.objStack.map(s => ({ ...s })) : [];
      state.objWide = !!d.objWide;
      state.mview = d.mview || 'left';
      state.locatedRecId = null;
      state.peekRecId = null;
      state.inlinePeek = null;

      globe?.recomputeYearBands?.();
      renderAll(false);

      if (d.viewKind === 'study32' && restoredStudy) globe?.frameCells?.(restoredStudy.markCells);
      else if (d.viewKind === 'cell' && restoredCell) window.OEGlobe?.flyTo?.(restoredCell.lon, restoredCell.lat, 2.35, 0);
      else if (d.viewKind === 'arc' && restoredArc) globe?.frameRecords([restoredArc.recA, restoredArc.recB].filter(Boolean));
      else if (d.viewKind === 'search') {
        const vis = getVisibleRecords();
        if (vis.length && !state.hainaOnly) globe?.frameRecords(vis);
      }

      // Context-verified draft restoration: only inject draft when restored context matches saved contextKey
      const currentKey = computeDeContextKey(serializeDeState());
      if (askInput && typeof snap.draft === 'string' && snap.draft.length) {
        if (currentKey && currentKey === snap.draftContextKey) {
          askInput.value = snap.draft;
          askInput.dispatchEvent(new Event('input', { bubbles: true }));
          window.OEApp?.syncSend?.();
        } else {
          toast('研究上下文已变更，未带入旧草稿');
        }
      }
      return true;
    }

    function readReloadSession() {
      if (embedded) return null;
      try {
        const raw = sessionStorage.getItem(DE_SESSION_KEY);
        sessionStorage.removeItem(DE_SESSION_KEY);
        const navType = performance?.getEntriesByType?.('navigation')?.[0]?.type;
        if (!raw || navType !== 'reload') return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.entryUrl !== (location.pathname + location.search)) return null;
        return parsed;
      } catch { return null; }
    }

    function switchMobileView(mv) {
      if (!state.active) return;
      state.mview = mv;
      if (mv === 'sources' && !state.objStack.length) {
        pushObjectView(state.viewKind === 'study32' ? { view: 'study32-canvas', filterText: '' } : { view: 'sources' });
      } else { renderObjectCanvas(true); syncMobileViews(); requestAnimationFrame(() => window.OEGlobe?.resize?.()); }
    }

    const pendingParams = new URLSearchParams(location.search);

    // Unified data-ready lifecycle callback (no fixed delays! Guarded by monotonic routeSeq)
    adapter.onReady(ok => {
      if (ok) {
        globe?.rebuildGoldGroups();
        globe?.syncHeatLayer?.();
        if (pendingRoute) {
          const pr = pendingRoute;
          if (pr.seq === routeSeq) {
            pendingRoute = null;
            loadingLabel = '';
            pr.fn();
          }
        } else if (state.active) {
          renderAll(true);
        } else if (body.dataset.stage === 'landing' && askInput?.value.trim()) {
          updateLandingLivePreview();
        }
      } else if (state.active && state.viewKind !== 'study32') {
        state.viewKind = 'error';
        renderAll(false);
      }
    });

    window.OEDataEarth = {
      adapter, globe, state,
      get ready() { return adapter.ready; },
      isActive: () => state.active,
      leave, openSearch, openCell, openStudy32, openGold, openArc, openCatalog, openScenario,
      openHaina: id => { cancelPendingRoute(); enterDataEarthShell('de', null); pushObjectView({ view: 'haina', hainaId: String(id) }); },
      switchMobileView, handleSubmit, handleUrlParams,
      getDebugState: () => ({
        active: state.active, mode: adapter.mode, loadState: adapter.loadState, loadError: adapter.loadError,
        totalItems: adapter.items.length, totalCatalog: adapter.catalog.length,
        viewKind: state.viewKind,
        searchTerm: state.searchTerm, returnSearch: state.returnSearch,
        study32Key: state.activeStudy32?.key || null,
        study32TurnsCount: state.study32Turns.length,
        hainaCount: adapter.hainaList.length,
        hainaOnly: state.hainaOnly,
        baseCount: getContextBaseRecords().length, visCount: getVisibleRecords().length,
        arcActive: !!state.activeArc, arcScoped: !!state.activeArc?.scopedIds,
        arcEndpoints: state.activeArc ? { idA: state.activeArc.recA?.id, idB: state.activeArc.recB?.id, cellA: state.activeArc.recA?.grid, cellB: state.activeArc.recB?.grid } : null,
        callout: globe?.getCalloutInfo?.(),
        objStack: state.objStack.map(s => ({ view: s.view, page: s.page, scopedCount: s.scopeIds?.length ?? null })),
        studySetCount: state.studySet.length, carriedRefs: state.carriedRefs
      })
    };

    // Synchronously honor deferred ?view=questions / ?view=cases now that adapter.questionIndex() (32 studies) is live!
    if (window.OEApp?._pendingView) {
      const pv = window.OEApp._pendingView;
      window.OEApp._pendingView = null;
      window.OEApp.showQuestions?.(pv);
    }

    // Same-tab reload restores the actual active DataEarth session (task, filters, selection, refs, canvas stack, draft);
    // fresh navigations always follow URL parameters cleanly.
    const reloadSnap = readReloadSession();
    let restoredFromReload = false;
    if (reloadSnap?.deActive && reloadSnap.de) {
      restoredFromReload = applyReloadSession(reloadSnap);
    }
    if (!restoredFromReload) {
      if (pendingParams.has('study')) {
        handleUrlParams(pendingParams);
      } else if (body.dataset.stage === 'landing') {
        handleUrlParams(pendingParams);
      }
    }
  }

  if (document.getElementById('studyScroll')) boot();
  else document.addEventListener('DOMContentLoaded', boot, { once: true });
})();
