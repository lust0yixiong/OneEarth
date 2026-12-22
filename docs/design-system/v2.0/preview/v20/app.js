/* OneEarth V2.0 · Single-Document Unified App Controller
 * Connects the REAL OneEarth-12 zooming globe (window.OEGlobe), REAL OE primitives (kit/activity/core.js),
 * REAL study tasks (v20/study-tasks.js), AND the real ECS 5474 Q1 Northwest Pacific case (2026-12-19).
 * Zero iframe, zero double top bar, zero fake time-series numbers.
 */
(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = x => OE.text(x);
  const icon = (id, cls = 'app-ico-sm') => `<svg class="${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;

  if (window.parent !== window) document.body.dataset.embedded = 'true';

  const rawTasks = window.OEStudyData?.tasks || [];
  const taskMap = new Map(rawTasks.map(t => [t.id, t]));

  // Real ECS 5474 Q1 case (http://10.202.27.64:5474/ · 2026-12-19 capture).
  // Strictly preserves real verification statuses — NO synthetic SST/Chl-a series invented!
  const NWP_CASE = {
    id: 'nwp',
    title: '西北太平洋',
    isAuditCase: true,
    question: '研究西北太平洋2020—2023年的海表温度、叶绿素和海色变化，可以找到哪些卫星与其他资料？说明变量、版本和入口。',
    scope: '西北太平洋',
    period: '2020—2023 年',
    bboxText: '示意范围 WGS84 · 120.0000 / 10.0000 / 180.0000 / 50.0000',
    sourceTag: '海温与海色案例（2026-12-19）',
    receipt: '6 项操作受限 · 48 份材料 · 24 条次文献索引 · 0 条次去重核定目录',
    answer: '本轮已读回执可确认 **JAXA/RIKEN LORA** 与 **GHRSST ACSPO v2.81** 两条海表温度（SST）候选入口；海色方面仅核到论文引用的 **MODIS Aqua / SeaWiFS R2018.0**（使用止于 2020 年），**2021—2023 年卫星海色/叶绿素入口尚未核实**。',
    followUpPrompt: '如何补齐 2021—2023 年海色与覆盖核验？',
    followUpAnswer: '优先核查 3 条原件节点：先读 JAXA LORA 的 Coverage/Resolution 四节，再核对 GHRSST 记录 `10.25921/d8ef-8597` 的 variable 与 time coverage，最后在 NASA Ocean Color 检索覆盖 2021—2023 年的 Level-3 日 Chl-a 产品版本说明。',
    followUpCard: {
      title: '继续条件（原件核验门槛）',
      big: '≥1 SST + ≥1 海色',
      note: '至少一个海表温度产品与一个叶绿素/海色产品被原件确认覆盖西北太平洋 2020—2023，且变量、版本与入口可追。'
    },
    gaps: [
      '2021—2023 年卫星海色/叶绿素产品入口尚未核实',
      'LORA 的西北太平洋精确时空覆盖范围未核实',
      'GHRSST 记录的变量名（sea surface temperature）与起止时间未在已读节选中展开',
      '现场航次资料多为单航次或短时段，不能单独支撑全区四年变化'
    ],
    products: [
      {
        id: 'lora', group: 'sst', tone: 'ok', state: '已读节选',
        name: 'JAXA/RIKEN LORA（LETKF-based Ocean Research Analysis）',
        kind: '区域同化（AMSR2 / Himawari + 现场）',
        vars: '日均集合平均/离散度、混合层温盐收支项（SST 候选）',
        version: 'Ver.1.0（2023-03-31）',
        span: '1 天间隔 · 覆盖未核',
        res: '区域高分辨率',
        url: 'https://eolp.jaxa.jp/research/LETKF-based_Ocean_Research_Analysis_LORA.html',
        note: 'Product Summary 已读；非纯卫星观测，未列出完整基本变量清单。'
      },
      {
        id: 'ghrsst', group: 'sst', tone: 'ok', state: '已读节选',
        name: 'GHRSST NOAA/STAR ACSPO v2.81 L3S Daily (GDS v2)',
        kind: 'LEO 卫星 SST 候选',
        vars: '未在节选中展开 SST 变量名',
        version: 'v2.81 / GDS v2',
        span: '发布 2024-01-22 · 起止未核',
        res: '0.02° · 日',
        url: 'https://catalog.data.gov/harvest_record/8855e4ef-a487-45bf-b7e5-78a27dafaebf/raw',
        doi: '10.25921/d8ef-8597',
        note: '记录标识已核，需进一步读取原记录确认 variable 与 time coverage。'
      },
      {
        id: 'modis', group: 'color', tone: 'warn', state: '仅至 2020',
        name: 'MODIS Aqua / SeaWiFS 标准日 Level-3 Chl-a',
        kind: '卫星海色（NASA GSFC Ocean Color）',
        vars: 'Chl-a',
        version: 'R2018.0（论文引用）',
        span: 'SeaWiFS 1997–2002；MODIS 2003–2020',
        res: '9 km / 4 km · 日',
        url: 'http://oceancolor.gsfc.nasa.gov/',
        note: '来自已读论文 Satellite Data 节；不能直接证明 2021—2023 可用，亦非版本声明。'
      },
      {
        id: 'jamstec', group: 'insitu', tone: 'neutral', state: '仅摘要',
        name: 'JAMSTEC 西太平洋热带/亚热带航次',
        kind: '现场/航次（DOI 线索）',
        vars: 'Chlorophyll 等',
        version: '2023 发布',
        span: '单航次线索 · 覆盖未核',
        res: '站点/走航',
        url: 'https://www.jamstec.go.jp/datadoi/doi/10.17596/0003816.html',
        doi: '10.17596/0003816',
        note: '仅检索摘要〔22〕，尚未读取原件。'
      },
      {
        id: 'pangaea', group: 'insitu', tone: 'neutral', state: '仅摘要',
        name: 'PANGAEA R/V Legend 西太平洋 CTD 与 POC',
        kind: '现场/航次（DOI 线索）',
        vars: 'CTD、Chl-a 剖面、POC 通量',
        version: 'DOI 记录',
        span: '2023 年 7—8 月',
        res: '剖面',
        url: 'https://doi.pangaea.de/10.1594/PANGAEA.989247',
        doi: '10.1594/PANGAEA.989247',
        note: '尚未读取原件；仅短时段航次。'
      },
      {
        id: 'norc', group: 'insitu', tone: 'neutral', state: '仅摘要',
        name: '青岛海洋科学资料共享服务中心 NORC2022-09',
        kind: '现场/航次后处理',
        vars: '温盐密、营养盐、叶绿素 a 等',
        version: 'NORC2022-09',
        span: '2022 年春季',
        res: '航次站位',
        url: 'https://www.nsfcodc.cn/database/metadataservices-detail-81234.htm',
        note: '仅检索摘要，尚未核对下载权限与覆盖。'
      },
      {
        id: 'glodap', group: 'insitu', tone: 'neutral', state: '仅摘要',
        name: 'GLODAPv2.2023 全球瓶采数据集',
        kind: '瓶采汇总',
        vars: '温盐、叶绿素等',
        version: 'v2.2023',
        span: '1972—2021（缺 2022–2023）',
        res: '全球瓶采',
        url: 'https://digital.csic.es/dspace-oai/request?verb=GetRecord&metadataPrefix=oai_dc&identifier=oai:digital.csic.es:10261/355403',
        note: '仅覆盖至 2021 年，来自〔23〕摘要。'
      },
      {
        id: 'argo', group: 'argo', tone: 'neutral', state: '仅摘要',
        name: '全球 Argo Data Repository',
        kind: '浮标/次表层背景',
        vars: '温盐深及生物地球化学剖面',
        version: '持续更新',
        span: '1995 年至今',
        res: '离散剖面',
        url: 'https://doi.org/10.17882/42182',
        doi: '10.17882/42182',
        note: '用于次表层海洋背景，不是卫星 SST 或海色产品。'
      },
      {
        id: 'zenodo', group: 'argo', tone: 'neutral', state: '仅摘要',
        name: 'Zenodo 17403089（Roemmich-Gilson Argo 子集）',
        kind: '网格次表层温度',
        vars: 'TEMP（°C）',
        version: '记录 17403089',
        span: '2010—2023 · 120°E–180°, 10°S–50°N',
        res: '网格剖面',
        url: 'https://zenodo.org/records/17403089',
        note: '次表层温度背景，不是表层卫星 SST。'
      },
      {
        id: 'iapv4', group: 'argo', tone: 'neutral', state: '仅摘要',
        name: 'IAPv4 海洋温度/热含量（1—2000 m）',
        kind: '格点分析产品',
        vars: '温度 / 热含量',
        version: 'V1',
        span: '1940 年至今 · 月',
        res: '1° × 1°',
        url: 'https://doi.org/10.57760/sciencedb.01avr',
        doi: '10.57760/sciencedb.01avr',
        note: '上层海洋背景资料，非卫星海色。'
      },
      {
        id: 'fy3e', group: 'sst', tone: 'neutral', state: '仅题录',
        name: 'FY-3E MERSI-LL 西北太平洋高分辨率海表温度反演',
        kind: '方法文献题录〔3〕',
        vars: 'SST 反演方法',
        version: '文献题录',
        span: '未核',
        res: '—',
        url: '',
        note: '仅为题录引用，不是可直接获取的数据入口。'
      }
    ],
    materials: [
      { group: 'data', tone: 'ok', state: '已读节选', title: 'JAXA/RIKEN LORA Ver.1.0（Product Summary）', desc: '同化 AMSR2、Himawari 与现场观测，1 天间隔区域高分辨率分析，2023-03-31 起可用。', meta: 'eolp.jaxa.jp · 覆盖待核', used: true },
      { group: 'data', tone: 'ok', state: '已读节选', title: 'GHRSST NOAA/STAR ACSPO v2.81 0.02° L3S Daily', desc: 'DOI 10.25921/d8ef-8597，GDS v2，发布 2024-01-22；节选未展开 SST 变量名与起止时间。', meta: 'catalog.data.gov · SST 候选', used: true },
      { group: 'paper', tone: 'warn', state: '部分依据', title: '已读论文 Satellite Data 节 · MODIS Aqua / SeaWiFS R2018.0', desc: '1997—2020 标准日 L3 Chl-a（SeaWiFS 9 km，MODIS Aqua 4 km）；止于 2020 年。', meta: 'pdfs.semanticscholar.org · 非版本声明', used: true },
      { group: 'web', tone: 'neutral', state: '仅摘要', title: 'JAMSTEC DOI 10.17596/0003816 · 西太平洋航次〔22〕', desc: '2023 年发布热带/亚热带航次，摘要含 Chlorophyll 等。', meta: 'jamstec.go.jp · 未读原件', used: false },
      { group: 'web', tone: 'neutral', state: '仅摘要', title: 'PANGAEA 10.1594/PANGAEA.989247 · R/V Legend', desc: '2023 年 7—8 月西太平洋 CTD 与 POC 通量，含 Chl-a 剖面。', meta: 'doi.pangaea.de · 未读原件', used: false },
      { group: 'web', tone: 'neutral', state: '仅摘要', title: 'NORC2022-09 青岛海洋科学资料共享服务中心', desc: '2022 年春季西太平洋航次温盐密、营养盐、叶绿素 a 后处理数据。', meta: 'nsfcodc.cn · 未读原件', used: false },
      { group: 'web', tone: 'neutral', state: '仅摘要', title: 'GLODAPv2.2023〔23〕', desc: '全球 1972—2021 年瓶采温盐与叶绿素，缺 2022—2023 年。', meta: 'digital.csic.es · 未读原件', used: false },
      { group: 'data', tone: 'neutral', state: '仅摘要', title: '全球 Argo Data Repository (10.17882/42182)', desc: '1995 至今温盐深与 BGC 剖面；次表层背景。', meta: 'doi.org · 未读原件', used: false },
      { group: 'data', tone: 'neutral', state: '仅摘要', title: 'Zenodo 17403089 · 西北太平洋次表层温度 TEMP', desc: '120°E–180°、10°S–50°N，2010—2023 年 Roemmich-Gilson Argo 源。', meta: 'zenodo.org · 未读原件', used: false },
      { group: 'data', tone: 'neutral', state: '仅摘要', title: 'IAPv4 海洋温度/热含量 V1', desc: '1°×1°、1—2000 m、月、1940 至今。', meta: 'sciencedb.01avr · 未读原件', used: false },
      { group: 'paper', tone: 'neutral', state: '仅题录', title: 'FY-3E MERSI-LL 西北太平洋高分辨率海表温度反演〔3〕', desc: '方法文献题录，非数据入口。', meta: '题录索引 · 24 条次文献候选之一', used: false }
    ],
    receipts: {
      find_materials: { title: 'find_materials 文献与目录渠道', status: '部分完成', detail: '1 批目录记录，0 条次（去重核定 0 项），另有 24 条次文献索引。' },
      read_passages: { title: '原文节选核读', status: '3 条已读', detail: 'LORA 产品摘要、GHRSST 记录标题、论文 Satellite Data 节；其余仅摘要或题录。' },
      restrictions: { title: '受限操作', status: '6 项受限', detail: '2021—2023 卫星海色产品入口及 LORA/GHRSST 精确覆盖未完成核验。' }
    }
  };

  // Spatial camera & overlay specs rendered directly on the ONE zooming OneEarth-12 globe
  const GLOBE_SPECS = {
    rain_0: {
      lon: 120.2, lat: 31.45, zoom: 6.2,
      bbox: [118.4436, 30.2895, 121.8410, 32.9973],
      showField: true, diverges: false,
      legendTitle: '演示降水分布 · mm',
      colors: ['#e6f3f6', '#83c2ce', '#268ea0', '#0d5e72', '#133354'],
      stops: [[0, 'rgba(13,94,114,0.84)'], [0.35, 'rgba(38,142,160,0.60)'], [0.7, 'rgba(131,194,206,0.28)'], [1, 'rgba(230,243,246,0)']],
      cities: [['南京', 118.78, 32.06], ['杭州', 120.15, 30.28], ['上海', 121.47, 31.23], ['苏州', 120.58, 31.30], ['南通', 120.89, 31.98], ['盐城', 120.16, 33.35], ['宁波', 121.55, 29.87], ['嘉兴', 120.75, 30.75], ['合肥', 117.28, 31.86], ['湖州', 120.09, 30.89]]
    },
    rain_1: {
      lon: 121.58, lat: 31.14, zoom: 8.6,
      bbox: [121.4949, 31.0190, 121.7385, 31.2290],
      showField: true, diverges: false,
      legendTitle: '演示降水分布 · mm',
      colors: ['#e6f3f6', '#83c2ce', '#268ea0', '#0d5e72', '#133354'],
      stops: [[0, 'rgba(13,94,114,0.88)'], [0.35, 'rgba(38,142,160,0.64)'], [0.7, 'rgba(131,194,206,0.32)'], [1, 'rgba(230,243,246,0)']],
      cities: [['上海', 121.47, 31.23], ['浦东', 121.54, 31.22], ['松江', 121.23, 31.03], ['嘉兴', 120.75, 30.75]]
    },
    grace_0: {
      lon: 116.0, lat: 37.0, zoom: 4.8,
      bbox: [114.0, 34.9885, 118.0, 39.0115],
      showField: true, diverges: true,
      legendTitle: '地下水距平（演示）· mm',
      colors: ['#8c3c28', '#d07d57', '#f0f5f7', '#5aa2b3', '#0e4f70'],
      stops: [[0, 'rgba(140,60,40,0.82)'], [0.42, 'rgba(208,125,87,0.44)'], [0.78, 'rgba(240,245,247,0.16)'], [1, 'rgba(240,245,247,0)']],
      cities: [['北京', 116.4, 39.9], ['石家庄', 114.51, 38.04], ['太原', 112.55, 37.87], ['济南', 117.12, 36.65], ['天津', 117.2, 39.08], ['郑州', 113.62, 34.75], ['青岛', 120.38, 36.07], ['保定', 115.46, 38.87]]
    },
    nwp: {
      lon: 150.0, lat: 28.5, zoom: 2.35,
      bbox: [120.0, 10.0, 180.0, 50.0],
      showField: false, diverges: false,
      legendTitle: '资料聚集热度（无 SST 栅格）',
      colors: ['#e5f3f2', '#64ada6', '#1e777d', '#133354'],
      cities: [['青岛', 120.38, 36.07], ['上海', 121.47, 31.23], ['东京', 139.69, 35.69], ['那霸', 127.68, 26.21], ['马尼拉', 120.98, 14.6], ['关岛', 144.79, 13.44]]
    }
  };

  // App state
  const state = {
    stage: 'landing', // 'landing' | 'discovery' | 'study'
    taskId: 'rain',
    picks: {},
    result: null,
    index: 0,
    view: 'bar',      // 'bar' | 'line' | 'table'
    turns: [],        // study conversation turns
    rows: [],         // checked row indices (or product ids for nwp)
    pin: null,        // pinned reading snapshot
    preview: null,    // stage 116 region preview: { taskId, regionIdx, label }
    layerOn: true,
    geoOpen: true, zoom: 1, maxMap:false,
    sourcesOpen: false,
    sourceCat: 'all',
    sourceQuery: '',
    nwpGroup: 'all',
    nwpTurn2: false,
    openTab: null,    // active Composer rack panel tab id
    addMenuOpen: false,
    mview: 'left',    // 'left' | 'globe' | 'sources'
    playing: false,
    playTimer: null,
    editingPrompt: false,
    splitPct: 44
  };

  const els = {
    top: $('.app-top'),
    cases: $('#appCases'),
    mobViews: $('#appMobViews'),
    mobSrc: $('#appMobSrc'),
    backGlobe: $('#appBackGlobe'),
    hero: $('#appHero'),
    heroSlot: $('#appHeroSlot'),
    network: $('#network'),
    studyScroll: $('#studyScroll'),
    divider: $('#appDivider'),
    stage: $('#stage'),
    geoTools: $('#appGeoTools'),
    toggleLayer: $('#appToggleLayer'),
    centerScope: $('#appCenterScope'),
    zoomOut: $('#appZoomOut'),
    evidenceStage: $('#evidenceStage'),
    source: $('#source'),
    legend: $('#legend'),
    desk: $('#desk'),
    rack: $('#rack'),
    tabs: $('#tabs'),
    collapseBox: $('#collapseBox'),
    panel: $('#panel'),
    addBtn: $('#appAdd'),
    input: $('#askInput'),
    send: $('#send'),
    suggestions: $('#suggestions'),
    notice: $('#appNotice'),
    replay: $('#replay')
  };

  function setComposerWidth(open){
    if(state.stage!=='study'){
      delete els.desk.dataset.composerWidth;
      return;
    }
    els.desk.dataset.composerWidth=open?'expanded':'compact';
  }
  const research=window.attachResearch({setComposerWidth,el:els,state,cardShell:productMarkup,icon,toast,syncSend,download:downloadText,closeMenu:closeAddMenu,openTask,syncGeo:syncGeoTools});
  // Helper toast
  let toastTimer = null;
  function toast(msg, ms = 2200) {
    els.notice.textContent = msg;
    els.notice.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.notice.hidden = true; }, ms);
  }

  function syncSend() {
    const hasScope = !!(window.OEGlobe?.getScope?.());
    els.input.parentElement.dispatchEvent(new Event('oe-preview'));
    els.send.disabled = !els.input.value.trim() && !hasScope;
  }

  function hideSuggest() {
    els.suggestions.hidden = true;
    els.suggestions.replaceChildren();
  }

  function closeAddMenu() {
    state.addMenuOpen = false;
    els.addBtn.setAttribute('aria-expanded', 'false');
    $('.app-add-menu')?.remove();
  }

  function stopPlay() {
    if (state.playTimer) { clearInterval(state.playTimer); state.playTimer = null; }
    state.playing = false;
  }

  // Pure translate+width FLIP for the single Composer instance (#desk)
  function moveComposer(toStage) {
    const before = els.desk.getBoundingClientRect();
    const wasDocked = els.desk.parentElement === document.body;

    if (toStage === 'landing') {
      if (els.desk.parentElement !== els.heroSlot) els.heroSlot.appendChild(els.desk);
      els.addBtn.hidden = true;
      els.rack.hidden = true;
      els.panel.hidden = true;
    } else {
      if (els.desk.parentElement !== document.body) document.body.appendChild(els.desk);
      els.addBtn.hidden = false;
    }

    document.body.dataset.stage = toStage;
    setComposerWidth(false);
    els.input.parentElement.dispatchEvent(new Event('oe-stage'));
    els.desk.style.transition = 'none';
    els.desk.style.transform = '';
    els.desk.style.width = '';
    const after = els.desk.getBoundingClientRect();

    // Only animate when rects are meaningfully distinct and reduced motion is off
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dx = before.left - after.left;
    const dy = before.top - after.top;
    if (!reduced && before.width > 0 && after.width > 0 && (Math.abs(dx) > 4 || Math.abs(dy) > 4 || Math.abs(before.width - after.width) > 4)) {
      const targetIsDocked = toStage !== 'landing';
      const isMobile = matchMedia('(max-width: 780px)').matches;
      const startTransform = (targetIsDocked && !isMobile)
        ? `translate(calc(-50% + ${dx.toFixed(1)}px), ${dy.toFixed(1)}px)`
        : `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
      const endTransform = (targetIsDocked && !isMobile) ? 'translateX(-50%)' : 'translate(0px, 0px)';
      els.desk.style.transform = startTransform;
      els.desk.style.width = `${before.width.toFixed(1)}px`;
      void els.desk.offsetWidth;
      els.desk.style.transition = 'transform 380ms cubic-bezier(.22,1,.36,1), width 380ms cubic-bezier(.22,1,.36,1)';
      els.desk.style.transform = endTransform;
      els.desk.style.width = `${after.width.toFixed(1)}px`;
      const done = () => {
        els.desk.style.transition = '';
        els.desk.style.transform = '';
        els.desk.style.width = '';
      };
      setTimeout(done, 410);
    } else if (wasDocked !== (toStage !== 'landing')) {
      els.desk.style.transition = '';
    }
  }

  const narrowView = matchMedia('(max-width: 780px)');
  const aboutButton = $('#appAbout');
  const aboutDialog = $('#aboutDialog');
  aboutButton.addEventListener('click', () => aboutDialog.showModal());
  $('#aboutClose').addEventListener('click', () => aboutDialog.close());

  function syncLandingHeader() {
    const desktopLanding = state.stage === 'landing' && !narrowView.matches;
    aboutButton.hidden = state.stage !== 'landing';
    $('#appManualLink').hidden = true;
    if (state.stage !== 'landing' && aboutDialog.open) aboutDialog.close();
    if (state.stage === 'landing') {
      els.input.placeholder = desktopLanding ? '在Nano上开展地学数据工作' : '你想研究什么？';
    }
  }
  narrowView.addEventListener('change', () => {applyStageVisibility(); if(state.stage==='study')renderAllStudy()});

  function applyStageVisibility() {
    const st = state.stage;
    els.hero.hidden = st !== 'landing';
    els.network.hidden = st !== 'discovery';
    els.studyScroll.hidden = st !== 'study';
    els.divider.hidden = st !== 'study';
    els.cases.hidden = true;
    els.mobViews.hidden = st === 'landing';
    els.backGlobe.hidden = st === 'landing' || isCatalog();
    syncGeoTools();
    if(st==='study'&&!narrowView.matches){
      els.cases.hidden=els.backGlobe.hidden=$('#appManualLink').hidden=true;
    }
    els.evidenceStage.hidden = !(st === 'study' && state.sourcesOpen);
    els.stage.hidden = (st === 'study' && state.sourcesOpen);
    els.source.hidden = st !== 'study';
    els.legend.hidden = st !== 'study' || state.sourcesOpen;
    els.mobSrc.hidden = st !== 'study';
    document.body.dataset.mview = state.mview;
    document.body.dataset.right = state.sourcesOpen ? 'sources' : document.body.hasAttribute('data-reading') ? 'conversation' : 'spatial';
    syncLandingHeader();
    if (st !== 'landing') {
      els.input.placeholder = st === 'discovery' ? '按地名、数据名称或 DOI 继续找…'
        : '继续追问，或切换条件…';
    }
    syncSend();
    requestAnimationFrame(() => window.OEGlobe?.resize?.());
  }

  function enterLanding(resetGlobe = false) {
    research.leave();
    stopPlay();
    hideSuggest();
    closeAddMenu();
    resetCanvas();
    state.stage = 'landing';
    state.zoom=1;state.maxMap=false;
    state.sourcesOpen = false;
    state.preview = null;
    state.openTab = null;
    state.mview = 'left';
    els.input.value = '';
    if (window.OEGlobe?.clearScope) window.OEGlobe.clearScope();
    if (window.OEGlobe?.isNetworkOpen?.()) window.OEGlobe.exitNetwork(true);
    moveComposer('landing');
    applyStageVisibility();
    notifyView('earth');
    if (resetGlobe) {
      window.OEGlobe?.replay?.();
    } else if (window.OEGlobe?.fadeOutAndFlyHome) {
      window.OEGlobe.fadeOutAndFlyHome(110, 28, 760);
    } else {
      window.OEGlobe?.clearStudyOverlay?.();
      window.OEGlobe?.flyTo?.(110, 28, 1.0, 780);
    }
    els.input.value = '';
    syncSend();
  }

  function enterDiscovery() {
    research.leave();
    stopPlay();
    hideSuggest();
    closeAddMenu();
    state.stage = 'discovery';
    state.sourcesOpen = false;
    state.preview = null;
    state.mview = 'left';
    moveComposer('discovery');
    applyStageVisibility();
    window.OEGlobe?.clearStudyOverlay?.();
    window.OEGlobe?.flyTo?.(110, 28, 1.0, 560);
    els.rack.hidden = true;
    els.panel.hidden = true;
  }

  // Globe overlay synchronization
  function isCatalog() {
    return state.stage === 'study' && state.taskId === 'catalog';
  }

  function openCatalogStudy(directory) {
    research.leave();
    stopPlay();
    hideSuggest();
    closeAddMenu();
    resetCanvas();
    Object.assign(state, {
      directory, stage: 'study', taskId: 'catalog', result: null, openTab: null,
      turns: [{q:directory.browse?null:directory.title,browse:directory.browse}], rows: [], preview: null, pin: null,
      layerOn: true, geoOpen: true, sourcesOpen: false, sourceCat: 'all', sourceQuery: '', mview: 'left'
    });
    if(directory.row){
      els.input.value='';
      state.maxMap=false;
      if(window.parent!==window)window.parent.postMessage({oeStudy:directory.key,title:directory.title},'*');
    }
    if(!directory.browse)els.input.value = '';
    else if(!els.input.value.trim())els.input.placeholder='继续追问，或切换条件…';
    els.studyScroll.replaceChildren();
    moveComposer('study');
    applyStageVisibility();
    renderAllStudy();
    els.studyScroll.scrollTop = 0;
    if(!directory.browse)els.input.focus({preventScroll:true});
  }

  function resumeCatalog() {
    state.stage = 'study';
    moveComposer('study');
    applyStageVisibility();
    renderAllStudy();
  }

  function visibleRecords() {
    const d = state.directory;
    return d.items;
  }

  function selectMaterial(rec, filter) {
    if (state.sourcesOpen) toggleSources(false);
    if (!state.layerOn) {
      state.layerOn = true;
      OEGlobe.showCatalogMarks(true);
    }
    state.openTab = null;
    OEGlobe.selectCatalog(rec, filter);
    renderAllStudy();
  }

  function catalogReply(q) {
    const d = state.directory, rec = d.focus, m = rec?.material;
    const rows = visibleRecords();
    let answer;
    if (m && /许可|权限|申请|获取|下载|访问/.test(q)) {
      answer = m.channel + ' · ' + m.state + '。实际访问和复用权限需向提供方核实。';
    } else if (m && /网格|覆盖|定位|范围/.test(q)) {
      answer = m.coverage || (rec.cells.length ? '目录近似定位到 ' + rec.cells.length + ' 个网格。' : '当前目录没有定位信息。');
      answer += ' 仅凭目录无法确认实测覆盖。';
    } else if (/多少份|几份|哪些资料/.test(q)) {
      answer = '当前筛选有 ' + rows.length + ' 份资料，其中 ' + rows.filter(r=>r.cells.length).length + ' 份可定位。';
    } else {
      answer = '离线目录没有足够的信息回答这个问题。可以查看资料详情，核对来源、定位和访问条件。';
    }
    state.turns.push({q, answer, context:m?.title || d.filter.name});
    els.input.value = '';
    syncSend();
    renderStudyStream();
    els.studyScroll.scrollTop = els.studyScroll.scrollHeight;
  }

  function renderCatalogStream() {
    const d=state.directory, records=d.items, count=records.length;
    const located=records.filter(r=>r.cells.length).length;
    if (!els.studyScroll.querySelector('[data-catalog-turn]')) {
      const heading=d.row?'研究问题':d.grid?'网格资料':'资料发现';
      const citation=d.row?`<details class="origin"><summary>研究问题原文与论文</summary>
        <p>${esc(d.row[4])}</p><p>${esc(d.row[3])}</p>${d.row[5]?`<a target="_blank" rel="noopener" href="https://doi.org/${esc(d.row[5])}">论文 DOI ${esc(d.row[5])} ↗</a>`:'<p>当前快照未提供论文 DOI。</p>'}</details>`:'';
      els.studyScroll.innerHTML=`<article class="st-turn" data-catalog-turn>
        <div class="st-kicker"><span>${heading} · ${esc(d.scopeLabel)}</span><span>目录快照 · ${esc(d.date)}</span></div>
        ${d.browse?`<h3>${esc(d.title)}</h3>`:`<div class="st-q">${esc(d.title)}</div>`}
        ${citation}
        <p class="st-a">${count?`找到 <strong>${count} 份资料</strong>，其中 ${located} 份可定位。`:
          d.grid?'当前快照中，这个网格还没有可定位的资料。可点选其他网格，或在此范围提问。':'离线目录未匹配。可换用地名、数据集名称或 DOI 查找。'}
        </p>
        <div id="resources"></div>
      </article>`;
      if(count) state.list=mountDiscovery($('#resources'),$('#objectStage'),records,d.row?'关联数据集':d.grid?'网格内数据集':d.title+' · 数据集',{
        note:toast,modal,download:evidenceHost.download,
        layout(big,paired){
          document.body.toggleAttribute('data-list-canvas',big);
          document.body.toggleAttribute('data-pair',paired);
          $('#objectStage').hidden=!big;
          els.stage.hidden=big&&!paired;
          els.legend.hidden=big&&!paired;
          if(!big||paired)requestAnimationFrame(()=>OEGlobe.resize());
        },
        geo(rec,group,visible){
          if(!visible||state.directory!==d)return;
          OEGlobe.focusDataset(rec,group);
          renderStatusCards();syncGeoTools();
          if (state.openTab==='record')renderRack();
        }
      });
    }
    const root=els.studyScroll.querySelector('[data-catalog-turn]');
    root.querySelector('.st-follow')?.remove();
    while(root.nextElementSibling) root.nextElementSibling.remove();
    for(const t of state.turns.slice(1)) {
      els.studyScroll.insertAdjacentHTML('beforeend',`<article class="st-turn">
        <div class="st-kicker">${esc(t.context)}</div><div class="st-q">${esc(t.q)}</div><p class="st-a">${esc(t.answer)}</p>
      </article>`);
    }
    els.studyScroll.lastElementChild.insertAdjacentHTML('beforeend',`<div class="st-follow">
      ${d.grid?'<button class="st-chip" type="button" data-ask-here>在此范围提问 '+icon('oe-pin')+'</button>':''}
      ${d.focus?'<button type="button" class="st-chip" data-draft="这份资料如何申请访问？">这份资料如何申请访问？'+icon('oe-up-r')+'</button>':''}
      ${state.turns.at(-1).q?toolIcon('edit','编辑上一问','id="editPrevBtn"'):''}</div>`);
  }

  // work1440 source (r3): Kit toolbar, numeric palette/scale and status.
  // Keep these bindings local to the desktop workbench and the existing camera.
  function geoStatus(host,{r,i,x,spec,label,colors,ticks,diverges,empty}){
 const s={...state,layer:state.layerOn};
 const visible=s.layer,open=s.geoOpen
 host.toggleAttribute('data-scope-preview',!!s.preview)
 const available=Number.isFinite(x),status=empty||(r.values.length?'缺测':'无匹配记录')
 const value=empty?'':available?OE.format(r,x):status
 const details=open?'<div class="oe-map-detail" id="mapDetail"><div>'+ico('pin')+'<span>'+(s.preview?'预览范围':empty?'示意范围':'当前范围')+'</span><strong>'+esc(r.scope)+'</strong></div><div>'+ico('clock')+'<span>'+esc(r.labels[i]||r.axis||'当前读数')+'</span><strong>'+esc(value)+'</strong></div></div>':''
 const toggle=btn('geoToggle',open?'chevron-down':'chevron-up',open?'收起地图状态':'展开地图状态','','aria-expanded="'+!!open+'"')
 const bar=available?'<div class="strip" data-diverging="'+diverges+'" style="background:linear-gradient(90deg,'+colors.join(',')+')"></div><div class="tick">'+ticks.map(t=>'<span>'+t+'</span>').join('')+'</div>':
  '<div class="oe-legend-empty">'+status+' · 不显示色标</div>'
 const scale='<div class="oe-legend" data-available="'+available+'" aria-label="'+(available?'演示色标，非观测数据':status+'，不显示数值色标')+'"><div class="oe-legend-head"><b class="oe-legend-title">'+label+'</b>'+btn('legendInfo','info','图例说明')+toggle+'</div>'+bar+'</div>'
 const hidden='<div class="oe-layer-state">'+ico('data')+'<span>分布已隐藏</span>'+btn('restoreLayer','eye','显示地图分布','显示')+toggle+'</div>'
 viewStatus(host,'GeoView',[details,visible||empty?scale:hidden])
}

  function studyField() {
    const spec=taskMap.get(state.taskId)?.map, r=state.result, i=state.index;
    if (!spec?.path || !r || narrowView.matches) return null;
 const x=r.values[i]
 const diverges=spec.palette==='diverging', count=diverges?7:8
 const peak=Number.isFinite(spec.scaleMax)&&spec.scaleMax>0?spec.scaleMax:Math.max(1,...r.values.filter(Number.isFinite).map(Math.abs))
 const d=Number.isFinite(x)?Math.min(1,Math.abs(x)/peak):0
 const col=j=>'var(--oe-'+(diverges?'div':'seq')+'-'+j+')'
 const shade=j=>diverges?4+Math.sign(Number.isFinite(x)?x:0)*Math.max(0,Math.round(d*3)-j):Math.max(1,Math.round(1+d*7)-j)

 const stops=[0,.27,.54,.75,1].map((offset,j)=>({offset,level:shade(j),opacity:[.93,.85,.76,.53,0][j]}))
  const tokens=getComputedStyle($('#legend'))
  const color=level=>tokens.getPropertyValue('--oe-'+(diverges?'div':'seq')+'-'+level).trim()
  const field={d,stops:stops.map(({offset,level,opacity})=>[offset,color(level)+Math.round(255*opacity).toString(16).padStart(2,'0')]) }
 
 let colors=Array.from({length:count},(_,i)=>col(i+1))

 const ticks=diverges?[-peak,0,peak]:[0,+(peak/2).toFixed(2),peak]
 const label=(state.preview?"预览 · ":"")+esc(spec.title.replace("演示",""))+"示意"+(r.unit?'<span> · '+esc(r.unit)+'</span>':'')

  return {...field, legend:{r,i,x,spec,label,colors,ticks,diverges}};
 }

  function syncGeoTools(){
    const desktop = !narrowView.matches && state.stage==='study';
    document.body.toggleAttribute('data-fused',desktop);
    // Follow study's data-map branch. Catalogue and geographic cases own a GeoView too.
    const reading=desktop && !isCatalog() && !getCurrentSpec() && !taskMap.get(state.taskId)?.map;
    document.body.toggleAttribute('data-reading',reading);
    if(!desktop || state.sourcesOpen) state.maxMap=false;
    document.body.toggleAttribute('data-max-map',!!state.maxMap);
    const tools=$('#tools');
    tools.hidden=!desktop||reading||state.sourcesOpen;
    els.geoTools.hidden=desktop||state.stage!=='study'||state.sourcesOpen;
    if(tools.hidden)return;
    const maxi=state.maxMap;
    const active=tools.contains(document.activeElement)?document.activeElement.id:null;
    const layer=research.active()?'显示或隐藏空间参考':isCatalog()?'显示目录定位':'显示分布';
    const available=research.active()?!!research.spec():isCatalog()?!!state.directory.markCount:!!getCurrentSpec()?.showField;
    tools.innerHTML=btn('mapMax',maxi?'minimize':'maximize',maxi?'恢复工作台':'最大化地图')
      +btn('layer','data',layer,'','aria-pressed="'+state.layerOn+'" '+(available?'':'disabled'))
      +btn('center','center','恢复研究视野')
      +btn('zin','plus','放大地图','',state.zoom>=2?'disabled':'')
      +btn('zout','minus','缩小地图','',state.zoom<=1?'disabled':'');
    if(active)$( '#' + (active==='zin'&&state.zoom>=2?'zout':active==='zout'&&state.zoom<=1?'zin':active))?.focus({preventScroll:true});
  }

  $('#tools').addEventListener('click',ev=>{
    const action=ev.target.closest('button')?.id;
    if(action==='mapMax') {
      state.maxMap=!state.maxMap;
      syncGeoTools();OEGlobe.resize();
    }
    if(action==='layer'){if(research.active()){state.layerOn=!state.layerOn;research.map(false);syncGeoTools()}else els.toggleLayer.click()}
    if(action==='center'){
      state.zoom=1;if(research.active()){research.reset();syncGeoTools();return}
      if(isCatalog()) {
        OEGlobe.resetCatalogZoom();
        selectMaterial(state.directory.focus);
      } else pushGlobeOverlay(true);
      syncGeoTools();
    }
    if(action==='zin'||action==='zout'){
      state.zoom=Math.max(1,Math.min(2,state.zoom + (action === 'zin' ? 0.25 : -0.25)));
      const camera=OEGlobe.getView();
      OEGlobe.flyTo(camera.lon,camera.lat,(getCurrentSpec()?.zoom||1)*state.zoom,340);
      syncGeoTools();
    }
  });
  document.addEventListener('keydown',ev=>{
    if(ev.key==='Escape'&&state.maxMap&&!document.querySelector('dialog[open]')){
      state.maxMap=false;syncGeoTools();OEGlobe.resize();
    }
  });

  function getCurrentSpec() {
    if(research.active())return research.spec();
    if (state.taskId === 'nwp') return GLOBE_SPECS.nwp;
    if (state.taskId === 'grace') return GLOBE_SPECS.grace_0;
    if (state.taskId === 'rain') {
      const rIdx = state.preview?.taskId === 'rain' ? state.preview.regionIdx : (state.picks.region ?? 0);
      return rIdx === 1 ? GLOBE_SPECS.rain_1 : GLOBE_SPECS.rain_0;
    }
    return null;
  }

  function pushGlobeOverlay(fly = true) {
    if(research.active())return research.map(fly);
    const spec = getCurrentSpec();
    if (!spec) {
      window.OEGlobe?.clearStudyOverlay?.();
      if (fly) window.OEGlobe?.flyTo?.(112, 29, 1.0, 720);
      return;
    }
    const r = state.result;
    let valueNorm = 0.5;
    if (r && Array.isArray(r.values) && Number.isFinite(r.values[state.index])) {
      const valid = r.values.filter(Number.isFinite);
      const lo = Math.min(...valid), hi = Math.max(...valid);
      valueNorm = hi > lo ? (r.values[state.index] - lo) / (hi - lo) : 0.5;
    }
    const field=studyField();
    window.OEGlobe?.setStudyOverlay?.({
      centerLon: spec.lon,
      centerLat: spec.lat,
      bbox: spec.bbox,
      colorStops: field?.stops || spec.stops || null,
      showField: !!(spec.showField && state.layerOn && (!field||Number.isFinite(field.legend.x))),
      valueNorm:field?.d??valueNorm,
      isPreview: !!(state.preview && state.preview.taskId === state.taskId),
      cities: spec.cities,
      pulsePhase: state.index
    });
    if (fly) window.OEGlobe?.flyTo?.(spec.lon, spec.lat, spec.zoom*state.zoom, 820);
  }

  // Launch a study task (rain, nwp, grace, bench, audit)
  function openTask(taskId, opts = {}) {
    research.leave();
    stopPlay();
    hideSuggest();
    closeAddMenu();
    if (window.OEGlobe?.isNetworkOpen?.()) window.OEGlobe.exitNetwork(true);

    resetCanvas();
    state.directory = null;
    state.zoom=1;state.maxMap=false;state.geoOpen=narrowView.matches;state.layerOn=true;
    state.taskId = taskId;
    state.sourcesOpen = false;
    state.sourceCat = 'all';
    state.sourceQuery = '';
    state.preview = null;
    state.rows = [];
    state.pin = null;
    state.openTab = null;
    state.nwpGroup = 'all';
    state.productReading = { offsets:new Map(), conversation:0 };
    state.nwpTurn2 = false;
    state.mview = 'left';
    els.input.value = '';
    if (window.OEGlobe?.clearScope) window.OEGlobe.clearScope();

    if(window.OE20Cases[taskId])research.start(taskId);
    else if (taskId === 'nwp') {
      state.picks = {};
      state.result = null;
      state.index = 0;
      state.turns = [{
        kind: 'nwp',
        q: NWP_CASE.question,
        ts: '11:58'
      }];
    } else {
      const task = taskMap.get(taskId) || taskMap.get('rain');
      state.taskId = task.id;
      const picks = OE.options(task);
      const init = OE.start(task, picks);
      state.picks = picks;
      state.result = init.result;
      state.index = init.i;
      state.view = task.id === 'grace' ? 'table' : (task.id === 'audit' ? 'table' : 'bar');
      state.turns = [{
        kind: 'task',
        q: opts.q || (task.id === 'rain' ? '查看长三角 2024 年 9 月 16 日逐时降水与峰值时段'
          : task.id === 'grace' ? '查看华北 GRACE 地下水月距平序列与缺测时段'
          : task.id === 'bench' ? '对照不同配置下的模型评估指标'
          : '清点当前演示包的资料覆盖与核验状态'),
        result: structuredClone(init.result),
        picks: { ...picks },
        index: init.i,
        reply: false
      }];
    }

    if(state.result) state.turns[0].record=OE.snapshot({...state, task:taskMap.get(taskId),i:state.index},state.turns[0].q);
    state.stage = 'study';
    moveComposer('study');
    applyStageVisibility();
    syncCaseButtons();research.restore();
    if(!research.active())notifyView(state.taskId);
    if(research.active()){
      research.init();
      if(window.parent!==window)window.parent.postMessage({oeResearchReady:state.taskId},'*');
      return
    }
    renderAllStudy();
    pushGlobeOverlay(true);
    els.studyScroll.scrollTop = 0;
  }

  function syncCaseButtons() {
    $$('#appCases button').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.task === state.taskId));
    });
  }

  function renderAllStudy() {
    if(research.active()){syncGeoTools();research.draw();return}
    syncGeoTools();
    renderRack();
    renderStudyStream();
    renderStatusCards();
    if (state.sourcesOpen) renderSourcesPanel();
    els.toggleLayer.setAttribute('aria-pressed', String(state.layerOn));
    if (isCatalog()) {
      els.toggleLayer.disabled = els.centerScope.disabled = !state.directory.markCount;
      return;
    }
    els.toggleLayer.disabled = !getCurrentSpec()?.showField;
    els.centerScope.disabled = !getCurrentSpec();
  }

  // Composer Context Shelf (#rack) — NEVER shows an empty drawer!
  function renderRack() {
    const tabs = [];
    if (s.ref) tabs.push({id:'citation',label:'已引用依据 '+s.ref});
    if (isCatalog()) {
      const d = state.directory;
      tabs.push({id:'area',label:d.grid?'网格中心':d.row?'目录定位':'网格 · '+d.scopeLabel});
      if(d.items.length)tabs.push({id:'record',label:'资料 · '+d.items.length+' 份'});
    }
    if (state.preview && state.preview.taskId === state.taskId) {
      tabs.push({ id: 'confirm', label: `预览：${state.preview.label}`, preview: true });
    }
    if (state.taskId === 'nwp') {
      tabs.push({ id: 'nwp-scope', label: '范围 · 西北太平洋' });
      tabs.push({ id: 'nwp-period', label: '2020—2023 年' });
      if (state.rows.length) tabs.push({ id: 'selection', label: `已选 ${state.rows.length} 项` });
    } else {
      const task = taskMap.get(state.taskId);
      if (task) {
        for (const c of task.controls || []) {
          if (c.type === 'choice') {
            const cur = state.picks[c.id] ?? 0;
            tabs.push({ id: 'c:' + c.id, label: `${c.label} · ${c.options[cur]}`, control: c });
          } else if (c.type === 'sequence' && OE.valid(state.result).length) {
            tabs.push({ id: 'seq', label: `${state.result?.labels[state.index] || c.label}` });
          }
        }
      }
      if (state.pin) tabs.push({ id: 'pin', label: `已对照 · ${state.pin.value}` });
      if (state.rows.length) tabs.push({ id: 'selection', label: `已选 ${state.rows.length} 项` });
    }

    if(!tabs.some(t=>t.id===state.openTab))state.openTab=null;
    setComposerWidth(!!state.openTab);
    if (!tabs.length) {
      els.rack.hidden = true;
      els.panel.hidden = true;
      return;
    }
    els.rack.hidden = false;
    els.tabs.innerHTML = tabs.map(t =>
      `<button type="button" class="app-tab${t.preview ? ' is-preview' : ''}" data-tab="${esc(t.id)}" aria-controls="panel" aria-expanded="${state.openTab === t.id}">${esc(t.label)}</button>`
    ).join('');
    if (s.ref) els.tabs.querySelector('[data-tab="citation"]').id='tab-citation';
    els.collapseBox.innerHTML = state.openTab
      ? toolIcon('chevron-up','收起条件面板','id="rackClose"')
      : '';

    if (!state.openTab) {
      els.panel.hidden = true;
      els.panel.replaceChildren();
      return;
    }
    els.panel.hidden = false;
    if (state.openTab==='citation' && s.ref) {
      els.panel.innerHTML=`<span>已引用依据 ${s.ref} · ${esc(s.records[s.ref-1].scope)}</span>${toolIcon('close','移除引用','id="unref"')}`;
    } else if (isCatalog()) {
      const d=state.directory;
      els.panel.innerHTML = state.openTab==='area'
        ? `<span>${esc(d.bounds)}，仅用于筛选目录。</span>${toolIcon('center','地图居中','data-locate')}`
        : d.focus ? `<strong>${esc(d.focus.title)}</strong><span>${esc(d.focus.material.state)}</span><button type="button" class="st-edit" data-catalog-clear>取消选中</button>`
        : `<span>${esc(d.filter.name)} · ${d.filter.count} 份资料</span><button type="button" class="st-chip" data-catalog-sources>来源与依据</button>`;
    } else if (state.openTab === 'confirm' && state.preview) {
      els.panel.innerHTML = `<span>正在地球上预览 <strong>${esc(state.preview.label)}</strong> 示意范围（尚未切换数值序列）。</span>
        <button type="button" class="st-chip" id="applyPreview">采用此范围</button>
        <button type="button" class="st-edit" id="cancelPreview">取消</button>`;
    } else if (state.openTab.startsWith('c:')) {
      const cid = state.openTab.slice(2);
      const task = taskMap.get(state.taskId);
      const c = task?.controls.find(x => x.id === cid);
      if (!c) { els.panel.hidden = true; return; }
      const cur = state.picks[cid] ?? 0;
      els.panel.innerHTML = `<span>${esc(c.label)}：</span>` + c.options.map((opt, idx) =>
        `<button type="button" class="st-chip" data-pick="${esc(cid)}" data-idx="${idx}" aria-pressed="${idx === cur}" style="${idx === cur ? 'background:var(--oe-selected);border-color:var(--oe-focus);color:var(--oe-primary);font-weight:600' : ''}">${esc(opt)}</button>`
      ).join('') + (state.taskId === 'rain' && cid === 'region' && cur === 0
        ? `<button type="button" class="st-edit" id="previewShBtn">仅预览上海附近格点</button>` : '');
    } else if (state.openTab === 'seq' && state.result) {
      const r = state.result;
      const valid = OE.valid(r);
      const pos = valid.indexOf(state.index);
      els.panel.innerHTML = `<span>${esc(r.axis)}：<strong>${esc(r.labels[state.index] || '缺测')}</strong>（${esc(OE.format(r, r.values[state.index]))}）</span>
        ${toolIcon('chevron-left','上一有效点','id="seqPrev" '+(pos<=0?'disabled':''))}
        ${toolIcon('next','下一有效点','id="seqNext" '+(pos>=valid.length-1?'disabled':''))}
        ${toolIcon(state.playing?'pause':'play',state.playing?'暂停播放':'连续播放','id="seqPlay"')}`;
    } else if (state.openTab === 'selection') {
      els.panel.innerHTML = `<span>已勾选 ${state.rows.length} 条记录。</span>
        ${toolIcon('download','导出所选 CSV','id="exportSelCsv"')}
        <button type="button" class="st-edit" id="clearSel">清空勾选</button>`;
    } else if (state.openTab === 'pin' && state.pin) {
      els.panel.innerHTML = `<span>已固定对照：<strong>${esc(state.pin.label)} · ${esc(state.pin.value)}</strong></span>
        <button type="button" class="st-edit" id="clearPin">取消对照</button>`;
    } else if (state.openTab === 'nwp-scope') {
      els.panel.innerHTML = `<span>西北太平洋示意范围：120°E–180°、10°N–50°N。</span>
        <button type="button" class="st-chip" id="nwpFocusMap">定位到西北太平洋</button>`;
    } else if (state.openTab === 'nwp-period') {
      els.panel.innerHTML = `<span>检索目标时段：2020—2023 年（注意：已读 MODIS 论文引用止于 2020 年，GLODAPv2.2023 止于 2021 年）。</span>`;
    } else {
      els.panel.hidden = true;
    }
  }

  // Render bar chart for task result
  function renderBarsHtml(r) {
    const validVals = r.values.filter(Number.isFinite);
    const maxV = Math.max(1, ...validVals.map(Math.abs));
    const wide = r.values.length <= 8;
    const step = r.values.length > 16 ? Math.ceil(r.values.length / 8) : r.values.length > 8 ? 2 : 1;
    return `<div class="st-bars" role="group" aria-label="${esc(r.title)}柱状图">` +
      r.values.map((v, i) => {
        const miss = !Number.isFinite(v);
        const h = miss ? 0 : Math.max(3, Math.round((Math.abs(v) / maxV) * 100));
        const showTick = (i % step === 0) || i === r.values.length - 1;
        return `<button type="button" class="st-bar${wide ? ' is-wide' : ''}${miss ? ' missing' : ''}" data-idx="${i}" ${miss ? 'disabled' : ''} aria-pressed="${i === state.index}" title="${esc(r.labels[i] + ' · ' + OE.format(r, v))}">
          ${miss ? '' : `<i style="height:${h}%"></i>`}
          ${showTick ? `<span>${esc(String(r.labels[i]).replace(/^20(\d\d) 年 /, '$1/').replace(/ 月$/, ''))}</span>` : ''}
        </button>`;
      }).join('') + `</div>`;
  }

  // Render SVG line chart supporting negative domains & true missing gaps (GRACE!)
  function renderLineHtml(r) {
    const W = 520, H = 136, PL = 44, PR = 12, PT = 14, PB = 24;
    const iw = W - PL - PR, ih = H - PT - PB;
    const [lo, hi] = OE.extent(r);
    const n = r.values.length;
    const xOf = i => PL + (n > 1 ? (i / (n - 1)) * iw : iw / 2);
    const yOf = v => PT + ih - ((v - lo) / (hi - lo)) * ih;

    // Build separate path segments broken at NaN / missing values!
    let d = '', open = false;
    r.values.forEach((v, i) => {
      if (!Number.isFinite(v)) { open = false; return; }
      d += (open ? ' L' : 'M') + xOf(i).toFixed(1) + ' ' + yOf(v).toFixed(1);
      open = true;
    });
    const y0 = yOf(0);
    const zeroLine = (lo <= 0 && hi >= 0) ? `<line x1="${PL}" y1="${y0.toFixed(1)}" x2="${W - PR}" y2="${y0.toFixed(1)}" stroke="#c2d0db" stroke-dasharray="4 3"/>` : '';
    const ticksY = [lo, (lo + hi) / 2, hi].map(t =>
      `<text x="${PL - 6}" y="${(yOf(t) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="#506779">${t.toFixed(r.digits === 0 ? 0 : 1)}</text>`
    ).join('');
    const dots = r.values.map((v, i) => {
      if (!Number.isFinite(v)) return '';
      const cur = i === state.index;
      return `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="${cur ? 5 : 2.6}" fill="${cur ? '#b57b1b' : '#087376'}" stroke="${cur ? '#133354' : '#fff'}" stroke-width="${cur ? 1.5 : 1}" data-idx="${i}" style="cursor:pointer"/>`;
    }).join('');
    const missBand = r.values.map((v, i) => {
      if (Number.isFinite(v)) return '';
      return `<rect x="${(xOf(i) - iw / (n * 2.4)).toFixed(1)}" y="${PT}" width="${Math.max(4, iw / (n * 1.2)).toFixed(1)}" height="${ih}" fill="#f1ece1" opacity=".75"/>`;
    }).join('');

    return `<div class="st-line-wrap"><svg class="st-line-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(r.title)}折线图（缺测区间已断开）">
      ${missBand}
      <line x1="${PL}" y1="${PT}" x2="${PL}" y2="${PT + ih}" stroke="#dbe5eb"/>
      <line x1="${PL}" y1="${PT + ih}" x2="${W - PR}" y2="${PT + ih}" stroke="#dbe5eb"/>
      ${zeroLine}${ticksY}
      <path d="${d}" fill="none" stroke="#087376" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${dots}
      <text x="${PL}" y="${H - 6}" font-size="10" fill="#506779">${esc(r.labels[0] || '')}</text>
      <text x="${W - PR}" y="${H - 6}" text-anchor="end" font-size="10" fill="#506779">${esc(r.labels[n - 1] || '')}</text>
    </svg></div>`;
  }

  function renderTableHtml(r) {
    const selSet = new Set(state.rows);
    return `<div class="st-table-wrap"><table class="st-table">
      <thead><tr><th><input type="checkbox" id="chkAllRows" aria-label="全选行" ${state.rows.length && state.rows.length === r.values.length ? 'checked' : ''}></th><th>${esc(r.axis)}</th><th>${esc(r.title)}</th></tr></thead>
      <tbody>` + r.values.map((v, i) => {
      const miss = !Number.isFinite(v);
      return `<tr class="${i === state.index ? 'is-cur' : ''}${miss ? ' is-miss' : ''}" data-row-idx="${i}">
        <td><input type="checkbox" class="row-chk" data-idx="${i}" ${selSet.has(i) ? 'checked' : ''} aria-label="勾选 ${esc(r.labels[i])}"></td>
        <td>${esc(r.labels[i])}</td>
        <td>${esc(OE.format(r, v))}</td>
      </tr>`;
    }).join('') + `</tbody></table></div>`;
  }

  function renderNwpStreamHtml(slot) {
    const filter = state.nwpGroup;
    const filtered = NWP_CASE.products.filter(p => filter === 'all' || p.group === filter);
    const selSet = new Set(state.rows);
    const counts = {
      all: NWP_CASE.products.length,
      sst: NWP_CASE.products.filter(p => p.group === 'sst').length,
      color: NWP_CASE.products.filter(p => p.group === 'color').length,
      insitu: NWP_CASE.products.filter(p => p.group === 'insitu').length,
      argo: NWP_CASE.products.filter(p => p.group === 'argo').length
    };
    const tonePill = p => `<span class="sc-badge" data-tone="${esc(p.tone)}">${esc(p.state)}</span>`;

    const rowsHtml = filtered.map(p => `
      <tr class="${selSet.has(p.id) ? 'is-cur' : ''}">
        <td><input type="checkbox" class="nwp-chk" data-pid="${esc(p.id)}" ${selSet.has(p.id) ? 'checked' : ''} aria-label="勾选 ${esc(p.name)}"></td>
        <td>
          <strong>${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a>` : esc(p.name)}</strong>
          <small>${esc(p.kind)}${p.doi ? ' · DOI ' + esc(p.doi) : ''}</small>
          <small>${esc(p.vars)} · ${esc(p.version)} · ${esc(p.res)} · ${esc(p.span)}</small>
        </td>
        <td style="white-space:nowrap">${tonePill(p)}</td>
      </tr>`).join('');

    const locate=toolIcon('pin','定位西北太平洋','id="nwpZoomMap"');
    const fields=`<div class="st-audit-filters" role="group" aria-label="按资料类型筛选">
            <button type="button" data-ng="all" aria-pressed="${filter === 'all'}">全部 ${counts.all}</button>
            <button type="button" data-ng="sst" aria-pressed="${filter === 'sst'}">SST 候选 ${counts.sst}</button>
            <button type="button" data-ng="color" aria-pressed="${filter === 'color'}">海色 / Chl-a ${counts.color}</button>
            <button type="button" data-ng="insitu" aria-pressed="${filter === 'insitu'}">现场航次 ${counts.insitu}</button>
            <button type="button" data-ng="argo" aria-pressed="${filter === 'argo'}">Argo 次表层 ${counts.argo}</button>
            ${slot==null?'':locate}
          </div>
          <div ${slot==null?'class="st-table-wrap" style="max-height:330px"':'class="grid oe-table-wrap"'}>
            <table class="st-table st-audit-table">
              <thead><tr><th><input type="checkbox" id="nwpChkAll" aria-label="全选"></th><th>产品 / 变量 / 版本 / 覆盖</th><th>核验状态</th></tr></thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>`;
    if(slot!=null) slot=slot.replace('<!--fields-->',()=>fields);
    const turn2=state.turns.slice(1).map(t=>`<article class="st-turn"><div class="st-q">${esc(t.q)}</div><p class="st-a">${t.q===NWP_CASE.followUpPrompt?esc(NWP_CASE.followUpAnswer):'离线样例已保留原问，未发起新检索。'}</p></article>`).join('');
    return `
      <article class="st-turn">
        <div class="st-kicker"><span>${esc(NWP_CASE.scope)} · ${esc(NWP_CASE.period)}</span><span>${esc(NWP_CASE.sourceTag)}</span></div>
        <div class="st-q">${esc(NWP_CASE.question)}</div>
        <div class="st-receipt-bar">
          <span><strong>部分完成</strong> · ${esc(NWP_CASE.receipt)}</span>
          <button type="button" class="st-ev-chip" data-open-sources="1" aria-pressed="${state.sourcesOpen}">${icon('oe-doc')}核对 11 项记录 / 48 份回执</button>
        </div>
        <p class="st-a">${OE.rich(NWP_CASE.answer.replaceAll('**', '**'))}</p>
        ${slot==null ? `<div class="st-card">
          <div class="st-card-head">
            <b>候选产品与证据核对表</b>
            <span>无伪造栅格 · 11 条实测线索</span>
            ${toolIcon('download','导出 CSV','id="nwpExportCsv"')}
          </div>
${fields}
          <div class="st-card-foot">
            <span>${productSummary}</span>
            ${locate}
          </div>
        </div>` : '<div id="slot">'+slot+'</div>'}
        <div class="st-gap-box">
          <b>尚待取得或核对（不把题录当已核实产品）</b>
          <ul>${NWP_CASE.gaps.map(g => `<li>${esc(g)}</li>`).join('')}</ul>
        </div>
        <div class="st-follow">
          ${!state.nwpTurn2 ? `<button type="button" class="st-chip" data-draft="${esc(NWP_CASE.followUpPrompt)}">${esc(NWP_CASE.followUpPrompt)}${icon('oe-up-r')}</button>` : ''}
          ${toolIcon('edit','编辑上一问','id="editPrevBtn"')}
        </div>
      </article>${turn2}`;
  }

  // Resolve a claim only against the material actually used in its saved record.
  function claimMaterial(record) {
    const claim=record?.traceData?.claim;
    if(!claim?.indices?.length||!claim.display)return -1;
    const rows=record.materials;
    const data=rows.findIndex(m=>m.used&&m.role==='dataset');
    return data>=0?data:rows.findIndex(m=>m.used&&m.role==='method');
  }
  const productSummary='已读原文节选 3 条 · 仅摘要 7 条 · 仅题录 1 条';
  const productTable={title:'候选产品与证据核对表',chart:'table',values:[],labels:[],source:productSummary};
  // Ask 05A.2 for its own table shell with no numeric series. C07 supplies only content.
  function productMarkup(options){
    const tpl=document.createElement('template');
    tpl.innerHTML=card(options);
    const query=selector=>tpl.content.querySelector(selector);
    if(query('.noData')){
      query('.noData').replaceWith(document.createComment('fields'));
      query('#pin').hidden=true; // No numeric reading to pin.
      query('#download').disabled=false;
    }
    return tpl.innerHTML;
  }
  function rememberProducts(){
    const pos=state.productReading;
    const old=document.querySelector('#slot .grid, #objectStage .grid');
    if(old && old.clientHeight && old.reading===pos){
      if(old.scrollTop!==Number(old.dataset.start)){
        const rows=Array.from(old.querySelectorAll('tbody tr'));
        const delta=row=>row.offsetTop-rows[0].offsetTop;
        const row=rows.findLast(r=>delta(r)<=old.scrollTop);
        if(row)pos.offsets.set(old.dataset.group,{key:row.querySelector('input').dataset.pid,inset:old.scrollTop-delta(row),top:old.scrollTop,width:old.clientWidth});
      }
      if(els.studyScroll.contains(old)) pos.conversation=els.studyScroll.scrollTop;
    }
  }
  function syncNwp(){
    const boxes=[...document.querySelectorAll('.nwp-chk')], n=boxes.filter(b=>b.checked).length, total=state.rows.length;
    const head=$('#nwpChkAll'),dl=$('#download'),summary=$('#selectionSummary');
    if(head){head.checked=n===boxes.length&&n>0;head.indeterminate=n>0&&n<boxes.length;head.ariaLabel='全选当前筛选'}
    if(dl){const title=total?'导出所选 '+total+' 项':'导出当前 '+boxes.length+' 项';dl.setAttribute('aria-label',title);dl.innerHTML=ico('download')}
    if(summary&&total)summary.textContent='已选 '+total+' 行'+(total>n?' · 筛选外 '+(total-n):'');
  }
  function renderProducts(stream,panel,big,markup,title){
    const pos=state.productReading;
    // Render the conversation once, then move the same Kit object into the operation canvas.
    stream.innerHTML=renderNwpStreamHtml(markup);
    const slot=stream.querySelector('#slot');
    if(big){
      panel.replaceChildren(slot.firstElementChild);
      slot.innerHTML=title;
    } else {
      panel.replaceChildren();
      if(!state.fold)stream.scrollTo({top:pos.conversation,behavior:'instant'});
    }
    syncNwp();const grid=(big?panel:slot).querySelector('.grid');
    if(grid){
      grid.dataset.group=state.nwpGroup;
      grid.reading=pos;
      const anchor=pos.offsets.get(state.nwpGroup);
      const row=anchor&&grid.querySelector('[data-pid="'+CSS.escape(anchor.key)+'"]')?.closest('tr');
      if(row)grid.scrollTop=anchor.width===grid.clientWidth?anchor.top:row.offsetTop-grid.querySelector('tbody tr').offsetTop+Math.min(anchor.inset,row.offsetHeight-1);
      // A larger viewport can clamp scrollTop. Preserve the original offset on return.
      grid.dataset.start=grid.scrollTop;
    }
  }
  function renderChartStudy(){
    const products=state.taskId==='nwp';
    if(products)rememberProducts();
    const r=products?{...productTable,unit:NWP_CASE.products.filter(p=>state.nwpGroup==='all'||p.group===state.nwpGroup).length+' 项'}:state.result;
    const inline=state.sourcesOpen||!state.chartView;
    Object.assign(s,{result:r,i:state.index,rows:state.rows,table:state.view==='table',pin:state.pin,
      fold:state.fold,preview:state.preview,carry:false});
    if(!s.sourcePage)s.records=evidenceRecords();
    const panel=$('#objectStage'), stream=els.studyScroll;
    const big=!inline;
    document.body.toggleAttribute('data-result-canvas',big);
    document.body.toggleAttribute('data-full-result',state.chartView==='wide'&&big);
    panel.hidden=!big;
    els.stage.hidden=big||state.sourcesOpen;
    els.legend.hidden=big||state.sourcesOpen;
    const view=inline?'both':state.chartView;
    const options={...s,view,plotWidth:big?panel.clientWidth:stream.clientWidth};
    const markup=products?productMarkup({...options,i:-1,table:true}):card(options);
    const title=big?btn('go','open-canvas',esc('在画布定位 '+r.title),'<span>'+esc(r.title)+'</span>','type="button" aria-controls="objectStage"'):markup;
    if(products)return renderProducts(stream,panel,big,markup,title);
    const previous=stream.querySelector('.grid')?.scrollTop||panel.querySelector('.grid')?.scrollTop||0;
    stream.innerHTML=state.turns.map((t,i)=>`<article class="st-turn">
      <div class="st-kicker"><span>${esc(r.scope)} · ${esc(r.subtitle||r.axis)}</span><span>${esc(r.version)}</span></div>
      <div class="st-q">${esc(t.q)}</div>
      <p class="st-a">${OE.rich(t.reply?t.answer:r.answer)}
      ${claimMaterial(t.record)<0?'':btn(i?'proof-'+i:'basis','paper','查看结果依据','依据','type="button" data-proof="'+i+'"')}</p>
      ${i?'':'<div id="slot">'+title+'</div>'}
      ${i===state.turns.length-1?`<div class="st-follow">
      ${r.prompt?`<button type="button" class="st-chip" data-draft="${esc(r.prompt)}">${esc(r.prompt)}${icon('oe-up-r')}</button>`:''}
      ${state.taskId==='rain'?'<button type="button" class="st-chip" id="previewRegionChip">预览'+(state.picks.region?'长三角':'上海附近格点')+icon('oe-pin')+'</button>':''}
      ${toolIcon('edit','编辑上一问','id="editPrevBtn"')}</div>`:''}
    </article>`).join('');
    panel.innerHTML=big?markup:'';
    const grid=stream.querySelector('.grid')||panel.querySelector('.grid');
    if(grid)grid.scrollTop=previous;
  }
  function chartAction(e){
    const el=e.target.closest('button'),id=el?.id;
    const products=state.taskId==='nwp'&&state.stage==='study';
    if((!state.result&&!products)||narrowView.matches||!id)return;
    if(products&&id==='resultInfo')return modal('结果信息',
      `<h2>${productTable.title}</h2><p>${NWP_CASE.scope} · ${NWP_CASE.period} · ${NWP_CASE.products.length} 项</p><p>${productSummary}</p><p>${NWP_CASE.sourceTag}</p>`,id);
    if(id==='resultInfo'||id==='unitInfo')return modal('结果信息',resultInfo(),id);
    if(id==='go')return $('#objectStage #resultInfo')?.focus();
    if(id==='download')return exportCurrentCsv();
    if(id==='canvas'&&state.sourcesOpen)toggleSources(false);
    if(id==='fold')state.fold=!state.fold;
    else if(id==='format')state.view=state.view==='table'?state.result.chart:'table';
    else if(id==='pin')state.pin=state.pin?null:{label:state.result.labels[state.index],value:OE.format(state.result,state.result.values[state.index])};
    else if(id==='canvas')state.chartView='canvas';
    else if(id==='wide')state.chartView=state.chartView==='wide'?'canvas':'wide';
    else if(id==='back')state.chartView=null;
    else if(/^(point|row)\d+$/.test(id))state.index=Number(id.replace(/\D/g,''));
    else return;
    renderAllStudy();pushGlobeOverlay(false);OEGlobe.resize();
    document.getElementById(id==='canvas'?'back':id==='back'?'canvas':id)?.focus({preventScroll:true});
  }
  document.addEventListener('click',chartAction);
  document.addEventListener('change',e=>{
    if(!e.target.matches('.oe-chart-card input[data-index]'))return;
    const id=+e.target.dataset.index;
    state.rows=e.target.checked?[...state.rows,id]:state.rows.filter(i=>i!==id);
    renderAllStudy();document.getElementById(e.target.id)?.focus({preventScroll:true});
  });
  document.addEventListener('keydown',e=>{
    if(state.chartView&&e.key==='Escape'&&!s.sourcePage&&!document.querySelector('dialog[open]'))return $('#back')?.click();
    if(!e.target.closest('.oe-chart-card .points'))return;
    const valid=OE.valid(state.result),n=valid.indexOf(state.index);
    const target={Home:valid[0],End:valid.at(-1),ArrowLeft:valid[n-1],ArrowRight:valid[n+1]}[e.key];
    if(target!=null){e.preventDefault();$('#point'+target)?.click()}
  });
  function renderStudyStream() {
    if (isCatalog()) return renderCatalogStream();
    if (state.taskId === 'nwp') {
      if(!narrowView.matches)return renderChartStudy();
      els.studyScroll.innerHTML = renderNwpStreamHtml();
      return;
    }

    const r = state.result;
    if (!r) { els.studyScroll.innerHTML = ''; return; }
    const task = taskMap.get(state.taskId);
    if (!narrowView.matches) return renderChartStudy();
    const curVal = OE.format(r, r.values[state.index]);
    const validIds = OE.valid(r);
    const canPlay = validIds.length > 1;
    const pinHtml = state.pin
      ? `<div class="st-pin-box"><span>对照基线 · ${esc(state.pin.label)}</span><strong>${esc(state.pin.value)}</strong><button type="button" class="st-pin-chip" id="unpinInline">移除</button></div>`
      : '';

    const html = state.turns.map((t, ti) => {
      if (t.reply) {
        const fu = r.followUp;
        return `<article class="st-turn">
          <div class="st-kicker"><span>追问 · Turn ${ti + 1}</span><span>${esc(r.scope)}</span></div>
          <div class="st-q">${esc(t.q)}</div>
          <p class="st-a">${esc(t.answer)}
            <button type="button" class="st-ev-chip" data-open-sources="1" aria-pressed="${state.sourcesOpen}">${icon('oe-doc')}来源与依据</button>
          </p>
          ${fu ? `<div class="st-fu-card"><small>${esc(fu.title)}</small><b>${esc(fu.display)}</b><small>${esc(fu.explain)}</small></div>` : ''}
        </article>`;
      }
      const tr = ti === 0 ? r : t.result;
      const bodyViz = state.view === 'table' ? renderTableHtml(tr)
        : state.view === 'line' ? renderLineHtml(tr)
        : renderBarsHtml(tr);
      const regionChoice = task?.controls.find(c => c.id === 'region');
      const nextRegIdx = regionChoice ? ((state.picks.region ?? 0) === 0 ? 1 : 0) : -1;

      return `<article class="st-turn">
        <div class="st-kicker"><span>${esc(tr.scope)} · ${esc(tr.subtitle || tr.axis)}</span><span>${esc(tr.version || '')}</span></div>
        <div class="st-q">${esc(t.q)}</div>
        <p class="st-a">${OE.rich(tr.answer)}
          <button type="button" class="st-ev-chip" data-open-sources="1" aria-pressed="${state.sourcesOpen}">${icon('oe-doc')}来源与依据${tr.materials?.length ? ' · ' + tr.materials.length : ''}</button>
        </p>
        ${pinHtml}
        <div class="st-card">
          <div class="st-card-head">
            <b>${esc(tr.title)}</b>
            <span>${esc(tr.unit || '')}</span>
            ${toolIcon('compare','切换为柱状图',`data-view="bar" aria-pressed="${state.view==='bar'}"`)}
            ${toolIcon('chart-line','切换为折线图',`data-view="line" aria-pressed="${state.view==='line'}"`)}
            ${toolIcon('table','切换为表格',`data-view="table" aria-pressed="${state.view==='table'}"`)}
          </div>
          <div class="st-mark">
            <strong><span>${esc(tr.labels[state.index] || '缺测')}</span>${esc(curVal)}</strong>
            <span>${esc(tr.source || '离线演示序列')}</span>
          </div>
          ${bodyViz}
          <div class="st-card-foot">
            <span>${tr.values.filter(v => !Number.isFinite(v)).length ? `含 ${tr.values.filter(v => !Number.isFinite(v)).length} 个缺测点（折线已断开）` : `${tr.values.length} 个有效点`}</span>
            ${canPlay ? `${toolIcon(state.playing?'pause':'play',state.playing?'暂停播放':'播放','id="playBtn"')}` : ''}
            ${toolIcon(state.pin?'unpin-result':'pin-result',state.pin?'取消固定':'固定读数',`id="pinBtn" aria-pressed="${!!state.pin}"`)}
            ${toolIcon('download','导出 CSV','id="exportCsvBtn"')}
          </div>
        </div>
        <div class="st-follow">
          ${tr.prompt ? `<button type="button" class="st-chip" data-draft="${esc(tr.prompt)}">${esc(tr.prompt)}${icon('oe-up-r')}</button>` : ''}
          ${regionChoice ? `<button type="button" class="st-chip" id="previewRegionChip">预览${esc(regionChoice.options[nextRegIdx])}${icon('oe-pin')}</button>` : ''}
          ${toolIcon('edit','编辑上一问','id="editPrevBtn"')}
        </div>
      </article>`;
    }).join('');

    els.studyScroll.innerHTML = html;
  }

  // Bottom-left & bottom-right status cards (matches kit/view-status.js contract!)
  function renderStatusCards() {
    if (state.stage !== 'study') return;

    // Bottom-left: Sources / Evidence toggle
    const matCount = isCatalog() ? visibleRecords().length : state.taskId === 'nwp' ? NWP_CASE.materials.length : (state.result?.materials?.length || 0);
    const label = state.taskId === 'nwp' ? `来源与依据 · ${matCount}（48 份回执）` : `来源与依据 · ${matCount}`;
    els.source.hidden=isCatalog()&&!matCount;
    els.source.classList.toggle('oe-conversation-content',!narrowView.matches);
    els.source.classList.toggle('app-status-left',narrowView.matches);
    if(!narrowView.matches){
      conversationContent(els.source,ico,{sourceId:'srcToggleBtn',count:matCount});
    } else els.source.innerHTML = `<button type="button" id="srcToggleBtn"  aria-pressed="${state.sourcesOpen}">
      ${icon('oe-doc')}<span>${esc(label)}</span>${icon('oe-chev-r')}
    </button>`;

    if(document.body.hasAttribute('data-reading')){
      els.legend.hidden=true;
      els.legend.replaceChildren();
      els.legend.contentSignature=null;
      return;
    }
    // Bottom-right: GeoView status card (with stage 116 preview amber dashed border!)
    const isPreview = !!(state.preview && state.preview.taskId === state.taskId);
    const spec = getCurrentSpec();
    els.legend.toggleAttribute('data-scope-preview', isPreview);
    const field=studyField();
    if(field){ geoStatus(els.legend,field.legend); return; }
    els.legend.contentSignature=null;

    const scopeName = isCatalog() ? state.directory.scopeLabel : state.taskId === 'nwp' ? NWP_CASE.scope
      : isPreview ? state.preview.label
      : (state.result?.scope || '全球视图');
    const readingText = isCatalog() ? state.directory.markCount+' 个网格' : state.taskId === 'nwp' ? '仅目录与证据 · 无 SST 数值'
      : state.result ? `${state.result.labels[state.index] || state.result.axis} · ${OE.format(state.result, state.result.values[state.index])}`
      : '无栅格';

    const details = state.geoOpen
      ? `<div class="oe-map-detail">
          <div>${icon('oe-pin')}<span>${isCatalog() ? '目录范围' : isPreview ? '预览范围' : '当前范围'}</span><strong>${esc(scopeName)}</strong></div>
          <div>${icon(isCatalog()?'oe-layers':'oe-clock')}<span>${esc(isCatalog() ? (state.directory.focus?'选中资料':'目录定位') : isPreview ? '待采用' : '当前读数')}</span><strong>${esc(readingText)}</strong></div>
        </div>`
      : '';
    const toggleBtn = `<button type="button" class="app-status-btn" id="geoToggleBtn" aria-expanded="${state.geoOpen}" aria-label="${state.geoOpen ? '收起地图状态' : '展开地图状态'}">${icon(state.geoOpen ? 'oe-chev-d' : 'oe-up-r')}</button>`;

    let body = '';
    if (isCatalog()) {
      body = `<div class="oe-legend" data-available="false"><div class="oe-legend-head">
        <b class="oe-legend-title">${state.layerOn?'目录近似定位':'定位网格已隐藏'}</b>${toggleBtn}</div>
        ${state.geoOpen?'<div class="oe-legend-empty">网格不代表实测覆盖。</div>':''}</div>`;
    } else if (!spec) {
      body = `<div class="oe-legend" data-available="false"><div class="oe-legend-head"><b class="oe-legend-title">全球底图（非空间指标）</b>${toggleBtn}</div><div class="oe-legend-empty">当前任务为表格/清点视图，不叠加数值色标</div></div>`;
    } else if (!state.layerOn && spec.showField) {
      body = `<div class="oe-layer-state">${icon('oe-layers')}<span>分布已隐藏</span><button type="button" class="app-status-btn" id="restoreLayerBtn">显示</button>${toggleBtn}</div>`;
    } else if (!spec.showField) {
      body = `<div class="oe-legend" data-available="false"><div class="oe-legend-head"><b class="oe-legend-title">${esc(spec.legendTitle)}</b>${toggleBtn}</div><div class="oe-legend-empty">示意框 120°E–180°, 10°N–50°N（H3 为目录聚集热度）</div></div>`;
    } else {
      const r = state.result;
      const [lo, hi] = r ? OE.extent(r) : [0, 1];
      const mid = (lo + hi) / 2;
      const ticks = [lo.toFixed(0), mid.toFixed(0), hi.toFixed(0)];
      body = `<div class="oe-legend">
        <div class="oe-legend-head"><b class="oe-legend-title">${esc(spec.legendTitle)}</b>${toggleBtn}</div>
        <div class="strip" style="background:linear-gradient(90deg,${spec.colors.join(',')})"></div>
        <div class="tick">${ticks.map(t => `<span>${t}</span>`).join('')}</div>
      </div>`;
    }
    els.legend.innerHTML = details + body;
  }

  // Real Sources & Evidence Canvas (#evidenceStage)
  function renderSourcesPanel() {
    if (!narrowView.matches && s.sourcePage) return showEvidenceCanvas();
    const isNwp = state.taskId === 'nwp';
    const r = isCatalog() ? {scope:state.directory.scopeLabel, materials:visibleRecords().map(rec=>{
      const m=rec.material;
      return {...m, meta:[m.key,m.meta].filter(Boolean).join(' · '), state:(state.directory.focus===rec?'已选 · ':'')+m.state};
    })} : state.result;
    const allMats = isNwp ? NWP_CASE.materials : (r?.materials || []);
    const cats = [
      { id: 'all', label: `全部 ${allMats.length}` },
      { id: 'data', label: `数据 ${allMats.filter(m => m.group === 'data').length}` },
      { id: 'paper', label: `文献 ${allMats.filter(m => m.group === 'paper').length}` },
      { id: 'web', label: `网页/航次 ${allMats.filter(m => m.group === 'web').length}` }
    ];
    const q = state.sourceQuery.trim().toLowerCase();
    const mats = allMats.filter(m => {
      if (state.sourceCat !== 'all' && m.group !== state.sourceCat) return false;
      if (q && !(m.title + ' ' + m.desc + ' ' + m.meta).toLowerCase().includes(q)) return false;
      return true;
    });

    let sumHtml = '';
    if (isNwp) {
      sumHtml = `<div class="sc-sum">
        <div>
          <small style="color:var(--oe-muted);font-size:12px">海温与海色材料构成</small>
          <strong>48 份回执 / 11 项清单</strong>
          <small style="color:var(--oe-muted);font-size:12px">${esc(NWP_CASE.scope)} · ${esc(NWP_CASE.period)}</small>
        </div>
        <div class="sc-bars">
          <div><span>已读节选</span><i><em style="width:27%"></em></i><span>3 项</span></div>
          <div><span>仅摘要</span><i><em style="width:64%;background:#b57b1b"></em></i><span>7 项</span></div>
          <div><span>仅题录</span><i><em style="width:9%;background:#6d8393"></em></i><span>1 项</span></div>
        </div>
      </div>`;
    } else if (r?.evidenceSummary) {
      const es = state.turns.some(t => t.reply) && r.followUp ? r.followUp : r.evidenceSummary;
      const barRows = (es.indices || []).map((idx, k) => {
        const lbl = es.labels?.[k] || r.labels[idx] || '';
        const val = r.values[idx];
        const max = Math.max(1, ...(es.indices || []).map(j => Math.abs(r.values[j] || 0)));
        const pct = Number.isFinite(val) ? Math.round((Math.abs(val) / max) * 100) : 0;
        return `<div><span>${esc(lbl)}</span><i><em style="width:${pct}%"></em></i><span>${esc(OE.format(r, val))}</span></div>`;
      }).join('');
      sumHtml = `<div class="sc-sum">
        <div>
          <small style="color:var(--oe-muted);font-size:12px">${esc(es.title)}</small>
          <strong>${esc(es.display)}</strong>
          <small style="color:var(--oe-muted);font-size:12px">${esc(es.context || r.scope)}</small>
        </div>
        <div class="sc-bars">${barRows}</div>
      </div>`;
    }

    const receiptsObj = isNwp ? NWP_CASE.receipts : (r?.receipts || {});
    const receiptHtml = Object.values(receiptsObj).map(rc =>
      `<div class="sc-mat" style="background:var(--oe-canvas);padding:10px 12px;border-radius:8px;border:1px solid var(--oe-rule)">
        <div class="sc-mat-top"><strong style="font-size:13px">${esc(rc.title)}</strong><span class="sc-badge" data-tone="warn">${esc(rc.status)}</span></div>
        <small style="color:var(--oe-muted);font-size:12px">${esc(rc.detail)}</small>
      </div>`
    ).join('');

    els.evidenceStage.innerHTML = `
      <div class="sc-top-bar">
        <b>来源与依据 · ${esc(isNwp ? NWP_CASE.scope : (r?.scope || ''))}</b>
        ${toolIcon('map','返回地球','id="closeSourcesBtn"')}
      </div>
      <div class="sc-body">
        ${sumHtml}
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div class="sc-cat-tabs">${cats.filter(c=>!isCatalog()||c.id==='all').map(c => `<button type="button" data-scat="${c.id}" aria-pressed="${state.sourceCat === c.id}">${esc(c.label)}</button>`).join('')}</div>
          <input type="search" id="srcFilterInput" value="${esc(state.sourceQuery)}" placeholder="筛选来源…" style="min-height:30px;padding:0 10px;border:1px solid var(--oe-rule);border-radius:8px;font:12px/1 var(--oe-sans);color:var(--oe-ink)">
        </div>
        <div>
          ${mats.length ? mats.map(m => `<div class="sc-mat">
            <div class="sc-mat-top">
              <strong style="font-size:13px;color:var(--oe-ink)">${esc(m.title)}</strong>
              <span class="sc-badge" data-tone="${esc(m.tone || 'neutral')}">${esc(m.state)}</span>
            </div>
            <div style="font-size:12px;color:var(--oe-copy);line-height:1.5">${esc(m.desc)}</div>
            <small style="font-size:11px;color:var(--oe-muted)">${esc(m.meta || '')}</small>
          </div>`).join('') : '<p style="font-size:13px;color:var(--oe-muted)">无匹配来源记录。</p>'}
        </div>
        ${receiptHtml ? `<div style="display:grid;gap:8px;margin-top:4px"><small style="font-weight:600;color:var(--oe-muted)">检索回执与边界</small>${receiptHtml}</div>` : ''}
      </div>`;
  }

  function downloadText(content, filename, mime = 'text/csv;charset=utf-8') {
    const blob = new Blob(['\ufeff' + content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 300);
    toast(`已导出 ${filename}`);
  }

  function exportCurrentCsv() {
    if (state.taskId === 'nwp') {
      const ids = state.rows.length ? state.rows : NWP_CASE.products.filter(p=>state.nwpGroup==='all'||p.group===state.nwpGroup).map(p => p.id);
      const list = NWP_CASE.products.filter(p => ids.includes(p.id));
      const head = ['产品', '类型', '变量', '版本', '覆盖时段', '分辨率', '核验状态', 'DOI', '入口', '备注'];
      const escCell = x => { const v = String(x ?? ''); return /[",\r\n]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v; };
      const body = [head, ...list.map(p => [p.name, p.kind, p.vars, p.version, p.span, p.res, p.state, p.doi || '', p.url || '', p.note])].map(row => row.map(escCell).join(',')).join('\r\n');
      downloadText(body, 'OneEarth-西北太平洋-候选核对表.csv');
      return;
    }
    if (!state.result) return;
    downloadText(OE.csv(state.result, state.rows, state.taskId), `OneEarth-${state.taskId}.csv`);
  }

  // Toggle Sources Canvas in-place (replaces globe cleanly!)
  // Chapter 09 owns source navigation, search, zoom, downloads and citations.
  function evidenceRecords() {
    if (isCatalog() || state.taskId==='nwp') {
      const d=state.directory;
      const materials=d ? visibleRecords().map(({material:m})=>({
        group:m.group,category:'数据集',title:m.title,desc:m.desc,meta:m.meta,
        state:m.state,key:m.key,icon:m.icon,saved:'离线目录信息',used:false
      })) : NWP_CASE.materials;
      const scope=d?d.scopeLabel:NWP_CASE.scope;
      const answer=d?'找到 '+materials.length+' 份资料，目录定位不代表实测覆盖。':NWP_CASE.question;
      const claim={title:'资料目录',display:materials.length+' 份资料',indices:[],explain:answer,method:'按离线目录核对'};
      return state.turns.map((turn,i)=>({
        q:turn.q||d?.title,scope,materials,receipts:d?{}:NWP_CASE.receipts,
        answer:turn.answer||answer,source:'离线目录',version:d?.date||NWP_CASE.sourceTag,
        traceData:{claim:i?{...claim,explain:turn.answer}:claim,labels:[],values:[]}
      }));
    }
    return state.turns.map(t=>t.record);
  }
  function resetCanvas() {
    document.body.removeAttribute('data-list-canvas');
    document.body.removeAttribute('data-pair');
    $('#objectStage').hidden=true;
    $('#objectStage').replaceWith($('#objectStage').cloneNode(false));
    state.list=null;state.fold=false;state.chartView=null;
    document.body.removeAttribute('data-result-canvas');document.body.removeAttribute('data-full-result');
    Object.assign(s,{view:'both',records:[],sourcePage:null,ref:null,active:null});
    document.body.removeAttribute('data-wide');
    document.body.removeAttribute('data-sources');
    els.evidenceStage.firstElementChild?.oeQuestionObserver?.disconnect();
    els.evidenceStage.replaceChildren();
  }
  function showEvidenceCanvas(){
    showSources();
    const jump=els.evidenceStage.querySelector('#scJump');
    if(jump){jump.classList.add('oe-action-icon');jump.dataset.glyph='arrow-down';jump.innerHTML=ico('arrow-down')}
    for(const node of els.evidenceStage.querySelectorAll('button[aria-label][title]'))node.dataset.hint='';
  }
  Object.assign(evidenceHost,{
    pause:stopPlay, note:toast,
    download:(text,name)=>downloadText(text,name,name.endsWith('.json')?'application/json':'text/plain;charset=utf-8'),
    blocked:()=>!!state.preview,
    draw(focus){
      state.sourcesOpen=!!s.sourcePage;
      document.body.toggleAttribute('data-wide',s.view==='wide');
      document.body.toggleAttribute('data-sources',state.sourcesOpen);
      if(focus==='tab-citation')state.openTab='citation';
      applyStageVisibility();
      renderRack();
      renderStatusCards();
      $$('[data-open-sources]').forEach(x=>x.setAttribute('aria-pressed',state.sourcesOpen));
      if(state.chartView)renderChartStudy();
      if(state.sourcesOpen)showEvidenceCanvas();
      else{
        els.evidenceStage.firstElementChild?.oeQuestionObserver?.disconnect();
        els.evidenceStage.replaceChildren();
      }
      document.getElementById(focus)?.focus({preventScroll:true});
    }
  });
  function toggleSources(force,from='srcToggleBtn',index) {
    if(research.active())return research.sources();
    if (!narrowView.matches) {
      if (state.sourcesOpen && force!==true) return closeSources();
      if (force===false)return;
      if(document.body.hasAttribute('data-list-canvas'))state.list?.restoreConversation();
      s.records=evidenceRecords();
      return proof(index??s.records.length-1,from);
    }
    state.sourcesOpen = typeof force === 'boolean' ? force : !state.sourcesOpen;
    if (state.sourcesOpen) state.mview = 'sources';
    else if (state.mview === 'sources') state.mview = 'left';
    applyStageVisibility();
    renderAllStudy();
  }

  // Playback timer across valid indices
  function togglePlay() {
    if (state.playing) { stopPlay(); renderAllStudy(); return; }
    const r = state.result;
    const valid = OE.valid(r);
    if (valid.length < 2) return;
    state.playing = true;
    state.playTimer = setInterval(() => {
      const curPos = valid.indexOf(state.index);
      const nextIdx = valid[(curPos + 1) % valid.length];
      state.index = nextIdx;
      renderAllStudy();
      pushGlobeOverlay(false);
    }, 680);
    renderAllStudy();
  }

  // Global Hooks registered into the real OneEarth-12 engine (v20/home-engine.js)
  window.OE_APP_HOOKS = {
    ownLayout: true,
    useCatalogStudy: context => (context?.row || state.stage === 'landing' || isCatalog()) && !narrowView.matches,
    openCatalogStudy, resumeCatalog,
    defaultSuggestions() {
      return [];
    },
    onPickSuggestion(label) {
      if(research.match(label)){els.input.value="";openTask(research.match(label));return true}
      if (label.includes('逐时降水')) { openTask('rain'); return true; }
      if (label.includes('西北太平洋')) { openTask('nwp'); return true; }
      if (label.includes('GRACE')) { openTask('grace'); return true; }
      return false;
    },
    onSubmit(text, scope) {
      const q = (text || '').trim();
      if (!q && !scope) return true;
      const named=!scope&&topics.find(item=>item.title===q);
      if(named){openTopic(named.key);return true}
      if(!scope&&research.match(q)){els.input.value='';openTask(research.match(q));return true}
      if(research.route(q))return true;
      if (isCatalog()) {
        if(state.directory.browse && scope)return false;
        if (q) catalogReply(q);
        return true;
      }
      // Inside study stage, handle follow-up question directly!
      if (state.stage === 'study') {
        if (state.taskId === 'nwp') {
          state.nwpTurn2 = true;state.turns.push({q});
          els.input.value = '';
          syncSend();
          renderStudyStream();
          els.studyScroll.scrollTop = els.studyScroll.scrollHeight;
          return true;
        }
        if (state.result) {
          const isRec = state.result.prompt && q === state.result.prompt;
          const snap = OE.snapshot({ ref:s.ref,task: taskMap.get(state.taskId), picks: state.picks, result: state.result, i: state.index, rows: state.rows, carry: false }, q, true);
          state.turns.push({ kind: 'task', q, record:snap,answer: isRec ? (state.result.response || snap.answer) : snap.answer, reply: true });
          s.ref=null;state.openTab=null;
          if(s.sourcePage)s.records=evidenceRecords();
          els.input.value = '';
          syncSend();
          renderAllStudy();
          els.studyScroll.scrollTop = els.studyScroll.scrollHeight;
          return true;
        }
      }
      // Route matching keywords directly to rich study tasks
      if (!scope && /逐时降水|长三角.*降水/.test(q)) { els.input.value = ''; syncSend(); openTask('rain', { q }); return true; }
      if (!scope && ['西北太平洋',NWP_CASE.question,'西北太平洋 2020—2023 海温、叶绿素与海色'].includes(q)) { els.input.value = ''; syncSend(); openTask('nwp'); return true; }
      if (!scope && /GRACE|地下水|华北.*距平/i.test(q)) { els.input.value = ''; syncSend(); openTask('grace', { q }); return true; }
      if (!scope && /模型评估/.test(q)) { els.input.value = ''; syncSend(); openTask('bench', { q }); return true; }
      if (!scope && /资料清点/.test(q)) { els.input.value = ''; syncSend(); openTask('audit', { q }); return true; }
      return false; // Let real OneEarth-12 engine run catalog/H3 network discovery!
    },
    onEnterNetwork() {
      enterDiscovery();
    },
    onExitNetwork() {
      if (state.stage === 'discovery') enterLanding(false);
    },
    onReplay() {
      enterLanding(false);
    }
  };
  // Push hooks immediately if home-engine already finished loading
  if (window.OEGlobe?.setHooks) window.OEGlobe.setHooks(window.OE_APP_HOOKS);

  // Header controls
  $$('#appCases button').forEach(b => b.addEventListener('click', () => openTask(b.dataset.task)));
  $$('#appMobViews button').forEach(b => b.addEventListener('click', () => {
    const mv = b.dataset.mview;
    if(research.active())return research.switchView(mv);
    state.mview = mv;
    if (mv === 'sources') state.sourcesOpen = true;
    else state.sourcesOpen = false;
    $$('#appMobViews button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.mview === mv)));
    applyStageVisibility();
    if (state.sourcesOpen) renderSourcesPanel();
  }));
  els.backGlobe.addEventListener('click', () => enterLanding(false));

  // Map tools
  els.toggleLayer.addEventListener('click', () => {
    state.layerOn = !state.layerOn;
    if (isCatalog()) {
      OEGlobe.showCatalogMarks(state.layerOn);
      renderAllStudy();
      return;
    }
    renderAllStudy();
    pushGlobeOverlay(false);
  });
  els.centerScope.addEventListener('click', () => isCatalog() ? selectMaterial(state.directory.focus) : pushGlobeOverlay(true));
  els.zoomOut.addEventListener('click', () => isCatalog() ? OEGlobe.flyTo(110,28,1) : enterLanding(false));

  // The globe, the manual and the picker resolve the same paper + RQ identifier.
  const topics=window.OEGlobe?.questionIndex?.()||[];
  const picker=$('#questionDialog'), searchBox=$('#questionSearch'), results=$('#questionList');
  let pickerKind='questions';
  function notifyView(act){
    if(window.parent!==window)window.parent.postMessage({oeResearchReady:act},'*');
  }
  function openTopic(key){
    if(!topics.some(item=>item.key===key)){
      toast('未找到这条资料，请检查链接。');
      return;
    }
    if(picker.open)picker.close();
    window.OEGlobe.clearScope?.();
    window.OEGlobe.openStudyNetwork(key);
  }
  function filterQuestions(){
    const term=searchBox.value.trim().toLowerCase().replace(/^#/,'');
    const items=pickerKind==='questions'?topics:research.order.map(id=>({
      key:id,title:OE20Cases[id].q,meta:OE20Cases[id].label+' · '+id
    }));
    results.replaceChildren();
    for(const t of items){
      if(![t.title,t.key,t.meta].join(' ').toLowerCase().includes(term))continue;
      const b=document.createElement('button'), note=document.createElement('small');
      b.type='button';b.dataset.key=t.key;b.textContent=t.title;
      note.textContent=t.meta||`${t.records} 份资料 · ${t.located} 份可定位`;
      b.append(note);results.append(b);
    }
    if(!results.childElementCount)results.textContent='没有匹配的问题，请换个关键词。';
    results.scrollTop=0;
  }
  function showQuestions(kind='questions',hint){

    hideSuggest();closeAddMenu();
    pickerKind=kind;
    for(const b of picker.querySelectorAll('[data-kind]')){
      b.setAttribute('aria-pressed',String(b.dataset.kind===kind));
      b.textContent=b.dataset.kind==='questions'?'论文关联 · '+topics.length:'评测问答 · '+research.order.length;
    }
    $('#questionHint').textContent=hint||(kind==='questions'?'查看论文原文中的问题、关联资料和地图定位。':'查看原始回答、研究进展和可核对的依据。');
    searchBox.value='';filterQuestions();
    if(!picker.open)picker.showModal();
    searchBox.focus();
    notifyView(kind==='questions'?'network':'cases');
  }
  picker.addEventListener('click',ev=>{
    const b=ev.target.closest('button');
    if(b?.dataset.kind)showQuestions(b.dataset.kind);
    if(!b?.dataset.key)return;
    if(pickerKind==='questions')openTopic(b.dataset.key);
    else {picker.close();openTask(b.dataset.key)}
  });
  function restoreManualView(){
    if(isCatalog()&&state.directory.row){
      if(window.parent!==window)window.parent.postMessage({oeStudy:state.directory.key,title:state.directory.title},'*');
    }else notifyView(state.stage==='study'?state.taskId:'earth');
  }
  picker.addEventListener('cancel',restoreManualView);
  picker.addEventListener('submit',restoreManualView);
  searchBox.addEventListener('input',filterQuestions);
  searchBox.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&!e.isComposing){e.preventDefault();results.querySelector('button')?.click()}
  });

  // "+" quick switcher menu
  els.addBtn.addEventListener('click', () => {
    if (state.addMenuOpen) { closeAddMenu(); return; }
    if(research.active())research.setContext(false);
    else if(state.openTab){state.openTab=null;renderRack()}
    state.addMenuOpen = true;
    els.addBtn.setAttribute('aria-expanded', 'true');
    const menu = document.createElement('div');
    menu.className = 'app-add-menu';
    menu.setAttribute('role', 'menu');
    const actions=[];
    if(state.stage==='study'&&(!research.active()||OE20Cases[state.taskId].rows.length))
      actions.push(['sources','source-list','来源与依据']);
    if(research.active()&&OE20Cases[state.taskId].rows.length)
      actions.push(['collection','bookmark','研究集']);
    if(state.stage==='study'&&(isCatalog()||getCurrentSpec()))actions.push(['locate','center','地图居中']);
    if(state.stage!=='landing')actions.push(['home','map','回到全球']);
    menu.innerHTML=actions.map(([id,glyph,label])=>`<button type="button" role="menuitem" data-act="${id}">${ico(glyph)}${label}</button>`).join('');
    menu.addEventListener('click', ev => {
      const btn = ev.target.closest('button');
      if (!btn) return;
      closeAddMenu();
      const act = btn.dataset.act;
      if(act==='sources')toggleSources();
      else if(act==='collection')$('#rc-collection')?.click();
      else if(act==='locate')research.active()?research.reset():els.centerScope.click();
      else if(act==='home')enterLanding(false);
    });
    $('#ask').appendChild(menu);
  });
  document.addEventListener('click', ev => {
    if (state.addMenuOpen && !ev.target.closest('#appAdd,.app-add-menu')) closeAddMenu();
  });

  // Delegated clicks inside #rack, #studyScroll, #source, #legend, #evidenceStage
  els.rack.addEventListener('click', ev => {
    if(ev.target.closest('#unref')){s.ref=null;state.openTab=null;renderRack();return;}
    if (ev.target.closest('[data-catalog-clear]')) { state.openTab=null;state.list?.clear();renderRack();return; }
    if (ev.target.closest('[data-locate]')) return els.centerScope.click();
    if (ev.target.closest('[data-catalog-sources]')) { state.openTab=null; return toggleSources(true); }
    const tab = ev.target.closest('[data-tab]');
    if (tab) {
      const id = tab.dataset.tab;
      state.openTab = state.openTab === id ? null : id;
      renderRack();
      els.tabs.querySelector('[data-tab="'+id+'"]')?.focus({preventScroll:true});
      return;
    }
    if (ev.target.closest('#rackClose')) { state.openTab = null; renderRack(); return; }
    if (ev.target.closest('#cancelPreview')) {
      state.preview = null; state.openTab = null; renderAllStudy(); pushGlobeOverlay(true); return;
    }
    if (ev.target.closest('#applyPreview') && state.preview) {
      const task = taskMap.get(state.taskId);
      state.picks.region = state.preview.regionIdx;
      state.preview = null;
      state.openTab = null;
      const init = OE.start(task, state.picks);
      state.result = init.result;
      state.index = init.i;
      state.turns[0].result = structuredClone(init.result);
      state.turns[0].record=OE.snapshot({...state,task,i:state.index},state.turns[0].q);
      toast(`已切换至${state.result.scope}`);
      renderAllStudy();
      pushGlobeOverlay(true);
      return;
    }
    const pickBtn = ev.target.closest('[data-pick]');
    if (pickBtn) {
      const task = taskMap.get(state.taskId);
      state.picks[pickBtn.dataset.pick] = Number(pickBtn.dataset.idx);
      state.preview = null;
      const init = OE.start(task, state.picks);
      state.result = init.result;
      state.index = init.i;
      state.rows = [];
      if (state.turns[0]) state.turns[0].result = structuredClone(init.result);
      state.turns[0].record=OE.snapshot({...state,task,i:state.index},state.turns[0].q);
      renderAllStudy();
      pushGlobeOverlay(true);
      return;
    }
    if (ev.target.closest('#previewShBtn')) {
      state.preview = { taskId: 'rain', regionIdx: 1, label: '上海附近格点' };
      state.openTab = 'confirm';
      renderAllStudy();
      pushGlobeOverlay(true);
      return;
    }
    if (ev.target.closest('#seqPrev') || ev.target.closest('#seqNext')) {
      const valid = OE.valid(state.result);
      const pos = valid.indexOf(state.index);
      const next = ev.target.closest('#seqPrev') ? valid[Math.max(0, pos - 1)] : valid[Math.min(valid.length - 1, pos + 1)];
      state.index = next; renderAllStudy(); pushGlobeOverlay(false); return;
    }
    if (ev.target.closest('#seqPlay')) { togglePlay(); return; }
    if (ev.target.closest('#exportSelCsv')) { exportCurrentCsv(); return; }
    if (ev.target.closest('#clearSel')) { state.rows = []; state.openTab = null; renderAllStudy(); return; }
    if (ev.target.closest('#clearPin')) { state.pin = null; state.openTab = null; renderAllStudy(); return; }
    if (ev.target.closest('#nwpFocusMap')) { if(state.chartView)$('#back')?.click(); pushGlobeOverlay(true); return; }
  });

  els.studyScroll.addEventListener('click', ev => {
    if (isCatalog()) {
      if(ev.target.closest('[data-ask-here]'))return state.directory.askHere();
    }
    const viewBtn = ev.target.closest('[data-view]');
    if (viewBtn) { state.view = viewBtn.dataset.view; renderStudyStream(); return; }

    const barBtn = ev.target.closest('[data-idx]');
    if (barBtn && barBtn.classList.contains('st-bar')) {
      state.index = Number(barBtn.dataset.idx); renderAllStudy(); pushGlobeOverlay(false); return;
    }
    if (ev.target.tagName === 'circle' && ev.target.dataset.idx) {
      state.index = Number(ev.target.dataset.idx); renderAllStudy(); pushGlobeOverlay(false); return;
    }
    const rowTr = ev.target.closest('tr[data-row-idx]');
    if (rowTr && ev.target.tagName !== 'INPUT') {
      const idx = Number(rowTr.dataset.rowIdx);
      if (Number.isFinite(state.result?.values[idx])) {
        state.index = idx; renderAllStudy(); pushGlobeOverlay(false);
      }
      return;
    }
    const basis=ev.target.closest('[data-proof]');
    if(basis){
      const n=Number(basis.dataset.proof);
      const record=state.turns[n]?.record;
      const index=claimMaterial(record);
      if(index<0)return;
      stopPlay();
      s.records=evidenceRecords();
      const page=makePage(n,basis.id);
      page.from=basis.id;
      page.tab=record.materials[index].group;
      page.current=index;
      s.sourcePage=page;
      s.view=page.max?'wide':'canvas';
      evidenceHost.draw('evBack');
      return;
    }
    const sourceBtn=ev.target.closest('[data-open-sources]');
    if (sourceBtn) {
      const ix=$$('[data-open-sources]',els.studyScroll).indexOf(sourceBtn);
      sourceBtn.id='basis-'+ix;
      toggleSources(true,sourceBtn.id,ix);return;
    }
    if (ev.target.closest('#playBtn')) { togglePlay(); return; }
    if (ev.target.closest('#pinBtn')) {
      if (state.pin) state.pin = null;
      else if (state.result) state.pin = { label: `${state.result.scope} · ${state.result.labels[state.index]}`, value: OE.format(state.result, state.result.values[state.index]) };
      renderAllStudy();
      return;
    }
    if (ev.target.closest('#unpinInline')) { state.pin = null; renderAllStudy(); return; }
    if (ev.target.closest('#exportCsvBtn') || ev.target.closest('#nwpExportCsv')) { exportCurrentCsv(); return; }

    if (ev.target.closest('#previewRegionChip')) {
      const nextIdx = (state.picks.region ?? 0) === 0 ? 1 : 0;
      const lbl = taskMap.get('rain')?.controls.find(c => c.id === 'region')?.options[nextIdx] || '上海附近格点';
      state.preview = { taskId: 'rain', regionIdx: nextIdx, label: lbl };
      state.openTab = 'confirm';
      renderAllStudy();
      pushGlobeOverlay(true);
      return;
    }
    if(els.input.value.trim()&&ev.target.closest('[data-draft],#editPrevBtn'))return toast('已保留草稿，请先处理当前输入');
    const draftBtn = ev.target.closest('[data-draft]');
    if (draftBtn) {
      els.input.value = draftBtn.dataset.draft;
      syncSend();
      els.input.focus();
      toast('已填入追问草稿，可修改后发送');
      return;
    }
    if (ev.target.closest('#editPrevBtn')) {
      const lastQ = state.turns.at(-1)?.q || '';
      els.input.value = lastQ;
      syncSend();
      els.input.focus();
      return;
    }
  });
  document.addEventListener('click',ev=>{
    if(state.taskId!=='nwp'||state.stage!=='study')return;
    if(ev.target.closest('#nwpZoomMap')){
      toggleSources(false);
      if(state.chartView)$('#back')?.click();
      pushGlobeOverlay(true);
      return;
    }
    const ng = ev.target.closest('[data-ng]');
    if (ng) { state.nwpGroup = ng.dataset.ng; renderStudyStream(); return; }
  });

  els.studyScroll.addEventListener('change', ev => {
    if (ev.target.id === 'chkAllRows' && state.result) {
      state.rows = ev.target.checked ? state.result.values.map((_, i) => i) : [];
      renderAllStudy(); return;
    }
    if (ev.target.classList.contains('row-chk')) {
      const i = Number(ev.target.dataset.idx);
      state.rows = ev.target.checked ? [...new Set([...state.rows, i])] : state.rows.filter(x => x !== i);
      renderRack(); return;
    }
  });
  document.addEventListener('change',ev=>{
    if(state.taskId!=='nwp'||state.stage!=='study')return;
    if (ev.target.id === 'nwpChkAll') {
      const vis = NWP_CASE.products.filter(p => state.nwpGroup === 'all' || p.group === state.nwpGroup).map(p => p.id);
      state.rows = ev.target.checked ? [...new Set([...state.rows,...vis])] : state.rows.filter(id=>!vis.includes(id));
      renderAllStudy(); return;
    }
    if (ev.target.classList.contains('nwp-chk')) {
      const id = ev.target.dataset.pid;
      state.rows = ev.target.checked ? [...new Set([...state.rows, id])] : state.rows.filter(x => x !== id);
      if(!narrowView.matches){
        ev.target.closest('tr').classList.toggle('is-cur',ev.target.checked);
        s.rows=state.rows;
        const text=$('#selectionSummary'),dl=$('#download');
        if(text)text.title=text.textContent=summary();
        if(dl)dl.title=dl.ariaLabel=exportTitle();syncNwp();
      }
      renderRack(); return;
    }
  });

  els.source.addEventListener('click', ev => {
    if (ev.target.closest('#srcToggleBtn')) toggleSources();
  });
  els.legend.addEventListener('click', ev => {
    if (ev.target.closest('#legendInfo')) {
      const info=$('#geoInfo');
      info.querySelector('p').textContent=(studyField()?.legend.spec.palette==='diverging'?'发散色带，零点居中。':'顺序色带，从低至高。')+'颜色为空间示意，不代表观测栅格。虚线标出'+(state.preview?'待确认':'当前')+'范围。';
      info.showModal();return;
    }
    if (ev.target.closest('#geoToggleBtn,#geoToggle')) { state.geoOpen = !state.geoOpen; renderStatusCards(); }
    if (ev.target.closest('#restoreLayerBtn,#restoreLayer')) { state.layerOn = true; renderAllStudy(); pushGlobeOverlay(false); }
  });
  els.evidenceStage.addEventListener('click', ev => {
    if (ev.target.closest('#closeSourcesBtn')) { toggleSources(false); return; }
    const cat = ev.target.closest('[data-scat]');
    if (cat) { state.sourceCat = cat.dataset.scat; renderSourcesPanel(); return; }
  });
  els.evidenceStage.addEventListener('input', ev => {
    if (ev.target.id === 'srcFilterInput') {
      state.sourceQuery = ev.target.value;
      const pos = ev.target.selectionStart;
      renderSourcesPanel();
      const inp = $('#srcFilterInput');
      if (inp) { inp.focus(); inp.setSelectionRange(pos, pos); }
    }
  });

  // Draggable vertical splitter in study mode
  let draggingSplit = false;
  els.divider.addEventListener('pointerdown', ev => {
    draggingSplit = true;
    els.divider.setPointerCapture(ev.pointerId);
    ev.preventDefault();
  });
  els.divider.addEventListener('pointermove', ev => {
    if (!draggingSplit) return;
    const pct = Math.min(62, Math.max(32, (ev.clientX / window.innerWidth) * 100));
    state.splitPct = pct;
    document.body.style.setProperty('--app-split', pct.toFixed(1) + '%');
    window.OEGlobe?.resize?.();
  });
  const endSplit = () => { draggingSplit = false; };
  els.divider.addEventListener('pointerup', endSplit);
  els.divider.addEventListener('pointercancel', endSplit);
  els.divider.addEventListener('keydown', ev => {
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
      ev.preventDefault();
      state.splitPct = Math.min(62, Math.max(32, state.splitPct + (ev.key === 'ArrowLeft' ? -2 : 2)));
      document.body.style.setProperty('--app-split', state.splitPct.toFixed(1) + '%');
      window.OEGlobe?.resize?.();
    }
  });

  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.defaultPrevented||e.isComposing||state.addMenuOpen||research.active()||!state.openTab||document.querySelector('dialog[open]'))return;
    const id=state.openTab;state.openTab=null;renderRack();
    els.tabs.querySelector('[data-tab="'+id+'"]')?.focus({preventScroll:true});
    e.preventDefault();
  });
  // Cross-frame bridge when embedded inside index.html#00 manual
  window.addEventListener('message', ev => {
    if(ev.source!==window.parent)return;
    const act = ev.data?.oeAct;

    if (!act) return;
    if(act==='network'||act==='cases')return showQuestions(act==='network'?'questions':'cases');
    if(picker.open)picker.close();
    if(research.order.includes(act))return openTask(act);
    if (act === 'earth') enterLanding(false);
    else if (act === 'replay') enterLanding(true);
    else if (act === 'rain') openTask('rain');
    else if (act === 'nwp') openTask('nwp');
    else if (act === 'grace') openTask('grace');
    else if (act === 'bench') openTask('bench');
    else if (act === 'audit') openTask('audit');
    else if (act === 'sources') { openTask('rain'); toggleSources(true);notifyView('sources'); }
  });

  // Expose tiny inspection handle for automated self-audit
  window.OEApp = {
    state,
    openTask,
    enterLanding,
    toggleSources,
    previewRegion(idx = 1) {
      if (state.taskId !== 'rain') openTask('rain');
      state.preview = { taskId: 'rain', regionIdx: idx, label: idx === 1 ? '上海附近格点' : '长三角' };
      state.openTab = 'confirm';
      renderAllStudy();
      pushGlobeOverlay(true);
    },
    applyPreview() {
      $('#applyPreview')?.click();
    },
    stepNext() {
      const valid = OE.valid(state.result);
      if (!valid.length) return;
      state.index = valid[(valid.indexOf(state.index) + 1) % valid.length];
      renderAllStudy();
      pushGlobeOverlay(false);
    },
    setView(v) { state.view = v; renderStudyStream(); },
    setNwpGroup(g) { state.nwpGroup = g; renderStudyStream(); },
    togglePlay
  };

  // Direct manual links enter the same desktop task as the embedded tabs.
  moveComposer('landing');
  applyStageVisibility();
  const params=new URLSearchParams(location.search);
  const entry=params.get('task');
  const restored=research.restoreReload();
  if(restored){openTask(restored);return}
  if(params.has('study'))return openTopic(params.get('study'));
  if(['questions','cases'].includes(params.get('view')))return showQuestions(params.get('view'));

  if(['rain','grace','nwp','bench','audit',...research.order].includes(entry)){
    openTask(entry);
    if(params.get('open')==='sources')toggleSources(true);
    else if(params.get('composer')==='expanded'){
      if(research.active())research.setContext(true);
      else if(!els.rack.hidden)els.tabs.querySelector('[data-tab]')?.click();
    }
  }
})();
