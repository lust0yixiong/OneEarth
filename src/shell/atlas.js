// Geometry and curated research stories come from Discovery 01.
// Spatial counts are read from the same server index as the workbench.
import { atlasPalette as palette, atlasBand, observeAtlasCoverage } from "./atlas-coverage";
import * as geo from "d3-geo";
import * as h3 from "h3-js";
export function mountAtlas(root, { snapshot, land, stories }, enter, report, inspect) {
  let selectedGrid = null;
  // Default study links use only the actual footprint of the shipped ERA5 slice.
  // Coverage counts always come from the current spatial service.
  const bundled = !snapshot;
  if (bundled) {
    const cells = {};
    for (let row = 0; row < 45; row++)
      for (let col = 0; col < 49; col++)
        cells[h3.latLngToCell(36 - row / 4, 114 + col / 4, 2)] = [0, 0, 0, [0]];
    snapshot = {
      date: "2024-09-16", cells, names: [["ERA5 单层逐时降水 · 长三角及周边切片", "数据线索"]],
      keys: ["10.24381/cds.adbb2d47"], links: {}, groups: {}, haina: {},
    };
  }
  const $ = (selector) => root.querySelector(selector);
  let away = false;
  const abort = new AbortController(),
    signal = abort.signal;
  const stage = $("#stage");
  const atlas = $("#atlas");
  const ctx = atlas.getContext("2d");
  const card = $("#grid-card");

  const form = $("#ask");
  const question = form.elements.question;
  const scopeButton = $("#scope");
  const initial = location.hash === "#atlantic" ? { lon: -48, lat: 26 } : { lon: 90, lat: 27 };
  const view = { ...initial };
  const rad = Math.PI / 180;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));
  const wrap = (x) => ((x + 540) % 360) - 180;
  const slowRotation = 2.12;
  const resolution = 2;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const exampleAreas = {
    hangzhou: { name: "杭州及周边", lat: 30.25, lon: 120.16, keywords: /降水|precipitation|rainfall/i },
    tibet: { name: "青藏高原", lat: 32, lon: 88, keywords: /岩|样品|rocks?|volcanic|isotop/i },
    northSea: { name: "北海", lat: 56, lon: 3, keywords: /波浪|wave/i },
  };
  const places = [
    ...Object.values(exampleAreas),
    { name: "北美东部", lat: 43, lon: -80 },
    { name: "日本附近", lat: 36, lon: 140 },
    { name: "北欧", lat: 60, lon: 15 },
    { name: "欧洲西部", lat: 48, lon: 4 },
    { name: "澳大利亚中部", lat: -24, lon: 135 },
    { name: "阿拉斯加", lat: 62, lon: -151 },
    { name: "亚马孙流域", lat: -5, lon: -63 },
    { name: "南部非洲", lat: -27, lon: 25 },
    { name: "中国华北", lat: 37, lon: 116 },
    { name: "中国东北", lat: 46, lon: 124 },
    { name: "东海及周边", lat: 29, lon: 126 },
  ];
  const points = new Map(places.map(({ name, lat, lon }) => [h3.latLngToCell(lat, lon, resolution), name]));
  const all = h3.getRes0Cells().flatMap((id) => h3.cellToChildren(id, resolution));
  const byId = new Map();
  const populated = [];
  const projection = geo.geoOrthographic().clipAngle(90).precision(0.42);
  let width = 0,
    height = 0,
    radius = 0,
    cx = 0,
    cy = 0,
    pixelRatio = 1;
  let normal,
    hovered,
    hoverIntent = 0,
    auto;
  let drag,
    paused = reducedMotion.matches,
    frame = 0,
    lastDraw = 0;
  let cardKey = "",
    scope = null,
    hoverPoint = null;

  function toVector(lat, lon) {
    const parallel = Math.cos(lat * rad);
    return [parallel * Math.cos(lon * rad), parallel * Math.sin(lon * rad), Math.sin(lat * rad)];
  }
  for (const id of all) {
    const [lat, lon] = h3.cellToLatLng(id);
    const outline = h3.cellToBoundary(id, true);
    const geometry = { type: "Polygon", coordinates: [outline] };
    if (geo.geoArea(geometry) > 2 * Math.PI) outline.reverse();
    const vertices = outline.slice(0, -1).map(([x, y]) => toVector(y, x));
    const row = snapshot.cells[id];
    const hasStoryData = !!row?.[3].length;
    const cell = {
      id,
      lat,
      lon,
      geometry,
      vertices,
      center: toVector(lat, lon),
      row,
      hasStoryData,
      band: -1,
    };
    byId.set(id, cell);
    if (hasStoryData) populated.push(cell);
  }
  const knownPlaces = [
    ["杭州及周边", 30.25, 120.16],
    ["天山", 43, 87],
    ["松嫩平原", 46, 124],
    ["青藏高原", 32, 88],
    ["珠江三角洲", 23, 113],
    ["天山", 43, 87],
    ["阿尔卑斯山东部", 47, 15],
    ["日本中部", 37, 138],
    ["新几内亚岛", -4, 138],
    ["堪察加半岛", 55, 164],
    ["阿拉斯加湾", 60, -147],
    ["落基山脉", 50, -114],
    ["冰岛", 65, -18],
    ["斯瓦尔巴群岛", 79, 14],
    ["南安第斯山脉", -41, -71],
    ["安第斯山脉", -14, -71],
    ["新西兰南岛", -45, 170],
    ["挪威南部", 60, 5],
    ["亚丁湾", 11, 43],
    ["印度洋中部", -13, 67],
    ["东南印度洋", -45, 97],
    ["西南印度洋", -34, 53],
    ["东太平洋", -15, -113],
    ["加利福尼亚湾", 24, -108],
    ["南太平洋", -53, -118],
    ["北大西洋", 33, -37],
    ["大西洋中部", -1, -12],
    ["南大西洋", -42, -16],
    ["冰岛西南海域", 62, -27],
    ["太平洋东北部", 50, -131],
    ["西澳大利亚", -32, 120],
    ["昆士兰", -23, 148],
    ["塔斯马尼亚", -42, 147],
    ["加拿大西部", 54, -128],
    ["魁北克", 53, -69],
    ["北极群岛", 74, -81],
    ["美国西部", 39, -118],
    ["美国东北部", 42, -74],
    ["墨西哥湾沿岸", 30, -91],
    ["亚马孙流域", -5, -63],
    ["巴西东南部", -22, -46],
    ["巴西东北部", -7, -40],
    ["格陵兰岛", 63, -49],
    ["欧洲西部", 49, 4],
    ["瑞典", 60, 18],
    ["加那利群岛", 27, -16],
  ];
  for (const [name, lat, lon] of knownPlaces) {
    const id = h3.latLngToCell(lat, lon, resolution);
    if (!points.has(id)) points.set(id, name);
  }
  // A dataset ID is the only link between cells. Titles and location labels are display-only.
  const membership = snapshot.names.map(() => []);
  for (const cell of populated) {
    for (const id of cell.row[3]) membership[id].push(cell);
  }
  function neighbors(cell) {
    if (!cell.row) return [];
    const related = new Set(comboByCell.get(cell)?.keys() || []);
    for (const id of cell.row[3]) {
      if (!localized(id)) continue;
      for (const other of membership[id]) if (other !== cell) related.add(other);
    }
    return [...related];
  }
  const matchButton = $("#match");
  let onStory = false;
  card.addEventListener("keydown", (e) => {
    if (auto && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      card.click();
    }
  });
  card.addEventListener("focus", () => {
    if (auto) {
      onStory = true;
      clearHover();
    }
  });
  card.addEventListener("blur", () => {
    onStory = false;
    queue();
  });
  card.addEventListener("pointerenter", () => {
    if (auto) {
      onStory = true;
      clearHover();
    }
  });
  card.addEventListener("pointerleave", () => {
    onStory = false;
    queue();
  });
  card.addEventListener("click", () => {
    if (!auto) return;
    const { cell, pair, topic, study } = auto;
    onStory = false;
    if (auto.scene) openScene(auto.scene);
    else if (pair) openRelation(pair);
    else if (topic != null && (owned(topic) || study != null)) previewData(topic);
    else {
      openGrid(cell);
    }
  });
  const entries = snapshot.names.map((_, i) => i);
  for (const [id, name] of [
    [658, "喜马拉雅南麓"],
    [680, "丽江及周边"],
  ]) {
    if (membership[id]?.[0]) points.set(membership[id][0].id, name);
  }
  const themes = [
    ["复合极端事件", /复合极端|农田生产力/, /compound extreme|cropland net primary productivity/i],
    ["遥感", /遥感影像|遥感数据/, /遥感|satellite imagery|remote sensing/i],
    ["地震相", /地震相|地层解释/, /facies classification|stratigraphic interpretation/i],
    ["冰川", /冰川|冰河|冰盖|glaci|冰雪/i, /冰川|冰盖|glacier|WGMS FoG|ice sheet/i],
    ["气温", /气温|升温|2m温度|近地表温度|air temperature/i, /气温|air temp|atmospheric temp|2m温度/i],
    ["降水", /降水|降雨|雨量|暴雨|precipitat|rainfall/i, /降水|降雨|雨量|precipitat|rainfall/i],
    [
      "海浪",
      /海浪|涌浪|波浪|次重力波|海况|wave/i,
      /波浪|海浪|\binfragravity|ocean waves?|wind waves?|wave (height|measurements|observations|climate|period)|sea state|sea waves?/i,
    ],
    ["地下水", /地下水|含水层|groundwater/i, /地下水|groundwater|aquifer/i],
    ["气象", /气象|气候|climate|meteorolog/i, /气象|气候|climate|meteorolog/i],
    [
      "海温",
      /海温|海表温度|海水温度|sea surface temperature/i,
      /海温|sea.surface temp|seawater temp|sea water temp/i,
    ],
    ["地震", /地震|seismic|earthquake/i, /地震|seismic|earthquake/i],
    ["河流", /河流|水系|径流|river/i, /河流|水系|径流|river|runoff/i],
    ["岩石", /岩石|岩浆|玄武岩|火山|basalt|volcani/i, /岩石|basalt|rock\b|rocks\b|volcani|igneous/i],
    ["碳排放", /碳排放|甲烷|二氧化碳|碳汇|carbon/i, /碳排放|甲烷|二氧化碳|碳汇|carbon dioxide|methane/i],
    ["土地覆盖", /土地覆盖|地表覆盖|land cover/i, /土地覆盖|地表覆盖|land cover/i],
    ["钻井", /钻井|钻孔|钻探|borehole|drilling/i, /钻井|钻孔|钻探|borehole|drilling|drill site/i],
    ["海水盐度", /盐度|salinity/i, /盐度|salinity/i],
    ["风速", /风速|wind speed/i, /风速|wind speed/i],
    ["水温", /水温|water temp/i, /水温|water temp/i],
  ];
  const areas = [
    ["青藏高原", /青藏|西藏|Tibet|Qinghai/i, 32.7, 89.5, [74, 104, 27, 39], /Tibet|Qinghai|青藏/i],
    ["喜马拉雅", /喜马拉雅|himalay/i, 29, 86, [73, 98, 26, 35], /himalay/i],
    ["北海", /北海|north[ -]sea/i, 56, 3, [-4, 10, 51, 62], /north[ -]sea/i],
    ["上海", /上海|shanghai/i, 31.2, 121.47, null, /上海|shanghai/i],
    ["杭州及周边", /杭州|hangzhou/i, 30.25, 120.16, null, /杭州|hangzhou/i],
    ["长江流域", /长江|yangtze/i, 30, 109, [91, 122, 25, 35], /长江|yangtze/i],
    ["南极洲", /南极|antarct/i, -76, 60, [-180, 180, -90, -60], /antarct/i],
    ["北极", /北极|\barctic/i, 76, 15, [-180, 180, 65, 90], /\barctic/i],
    ["格陵兰岛", /格陵兰|greenland/i, 72, -40, [-74, -12, 59, 84], /greenland/i],
    ["澳大利亚", /澳大利亚|澳洲|australia/i, -25, 134, [111, 155, -44, -10], /australia/i],
    ["日本", /日本|japan/i, 37, 139, [129, 146, 30, 46], /japan/i],
    ["印度洋", /印度洋|indian ocean/i, -16, 76, [29, 114, -60, 24], /indian ocean/i],
    ["大西洋", /大西洋|atlantic/i, 11, -28, [-65, 7, -57, 66], /atlantic/i],
    ["太平洋", /太平洋|pacific/i, 8, -165, [135, -78, -55, 62], /pacific/i],
    ["阿拉斯加", /阿拉斯加|alaska/i, 63, -151, [-170, -130, 53, 72], /alaska/i],
    ["尼泊尔", /尼泊尔|nepal/i, 28.5, 84, [79, 89, 26, 31], /nepal/i],
    ["冰岛", /冰岛|iceland/i, 65, -18, [-25, -12, 62, 68], /iceland/i],
    ["中国", /中国|\bchina\b/i, 35, 105, [73, 135, 18, 54], /中国|\bchina\b/i],
  ];
  for (const [id, name] of points) {
    const c = byId.get(id);
    if (!areas.some((a) => a[0] === name))
      areas.push([name, new RegExp(name), c.lat, c.lon, null, new RegExp(name)]);
  }
  const topics = new Map([
    [0, "冰川质量平衡观测"],
    [5, "洋中脊玄武岩地球化学"],
    [12, "大气二氧化碳观测"],
    [16, "多模态遥感影像"],
    [41, "地球化学调查"],
    [172, "地质年代测定"],
    [173, "交通网络"],
    [174, "第四纪断层与褶皱"],
    [176, "区域气候模拟"],
    [183, "风速与风向观测"],
    [186, "近地面气温观测"],
    [250, "火烧迹地遥感影像"],
    [260, "河流水系变化"],
    [261, "年度土地覆盖变化"],
    [262, "甲烷排放清单"],
    [263, "陆地生态系统碳汇"],
    [265, "地下水储量变化"],
    [299, "北海次重力波观测"],
    [408, "冰雪黑碳与有机碳"],
    [591, "降水量分布 · 2000–2018"],
    [657, "冰川表面地形与流速"],
    [658, "冰川气象站观测 · 2016–2019"],
    [659, "藏南碱性火山岩"],
    [680, "逐日气象观测"],
    [684, "陆地表面气温"],
    [789, "巴西水坝数据"],
    [878, "澳大利亚地质资料"],
    [894, "南澳大利亚资源数据"],
    [1026, "海洋温盐深观测"],
  ]);
  topics.set(592, "逐日近地表气温");
  topics.set(296, "地震相分类基准数据");
  if (bundled) topics.set(0, "ERA5 逐时降水切片");
  const briefs = {
    "261:RQ2": "复合极端事件如何影响中国农田生产力？",
    "261:RQ3": "不同地区和季节的农田生产力损失，主要由哪些复合极端事件引起？",
    "296:RQ1": "如何利用地震数据的空间结构辅助地层解释？",
    "658:RQ1": "喜马拉雅山区的夏季降水，白天和夜间各有一次峰值吗？",
    "657:RQ1": "冰川内部的排水通道是怎样形成和演变的？",
    "299:RQ1": "北海沿岸产生的自由次重力波，能解释风暴中观测到的能量突增吗？",
    "680:RQ1": "丽江降水的氢同位素与气象因子在不同时间尺度上有何关联？",
  };
  function topicFor(cell, ids = cell.row?.[3] || []) {
    const options = ids.filter((i) => topics.has(i));
    const local = options.filter((i) => membership[i].length < 10);
    return pick(local.length ? local : options);
  }
  let active = null,
    flight = null,
    debounceId = 0,
    returnView = null;
  const holdings = snapshot.haina;
  // These relationships and their names are limited to the dated study corpus.
  const regional = (i) => /行政范围近似|海纳登记国家|图集边界近似/.test(holdings[i]?.coverage || "");
  const localized = (i) => !regional(i) && membership[i]?.length > 0 && membership[i].length <= 24;
  let coverage = { values: new Map(), revision: undefined, error: "" };
  const describeCount = (cell) => {
    const count = coverage.values.get(cell.id);
    if (count === undefined) return coverage.error ? "空间索引暂不可用" : "正在核对格内数据…";
    if (coverage.notice) return coverage.notice + " · 本地格内可定位 " + count + " 种数据集";
    return count === 0 ? "格内暂无可定位数据集" : "格内可定位 " + count + " 种数据集";
  };
  const owned = (i) => !!holdings[i];
  const titleOf = (i) => snapshot.names[i][0].replace(/<[^>]+>/g, "").trim();
  const shortTitles = {
    261: "中国 30 米年度土地覆盖",
    296: "地震相分类基准数据",
    591: "杭州市降水量分布",
    592: "杭州市逐日近地表气温",
    611: "上海市逐日近地表气温",
    265: "中国地下水储量变化",
    260: "中国河流水系变化",
    1444: "全球 1 公里逐日近地表气温",
    1454: "ESA WorldCover 全球 10 米土地覆盖",
  };
  const pretty = (i) => shortTitles[i] || titleOf(i);
  const spanOf = (i) => holdings[i]?.years;
  const spanLabel = (i) => (spanOf(i) ? [...new Set(spanOf(i))].join("–") : "");
  const isHaina = (q) => /海纳|之江|实体(?:数据|存储)?|本地数据|haina/i.test(q);
  const comboByCell = new Map();
  const tasks = new Map();
  for (const [id, rows] of Object.entries(snapshot.links)) {
    for (const link of rows) {
      const k = link[0] + "|" + link[2];
      if (!tasks.has(k)) tasks.set(k, new Map());
      tasks.get(k).set(+id, link);
    }
  }
  const forestQuestion = "土温和气温能预测欧美落叶林何时开始吸收碳吗？";
  const forestRow = snapshot.links[323]?.find((r) => r[0].startsWith("c2475967-") && r[2] === "RQ1");
  const greenRow = snapshot.links[323]?.find((r) => r[0] === forestRow[0] && r[2] === "RQ2");
  const groupKey = (row) => row[0] + "|" + row[2];
  const grouped = new Map(),
    rowByKey = new Map(),
    byDataset = new Map();
  for (const [key, group] of tasks) {
    const row = group.values().next().value;
    rowByKey.set(key, row);
    const records = snapshot.groups[key].map(([d, i, title, doi]) => ({
      d,
      i,
      doi,
      title: (i == null ? title : pretty(i)).replace(/<[^>]*>/g, ""),
      cells: membership[i] || [],
    }));
    grouped.set(key, records);
    for (const rec of records)
      if (rec.i != null) {
        if (!byDataset.has(rec.i)) byDataset.set(rec.i, new Set());
        byDataset.get(rec.i).add(key);
      }
    const spatial = records.filter((v) => v.i != null && localized(v.i));
    for (const x of spatial)
      for (const y of spatial)
        if (x !== y) {
          for (const a of x.cells)
            for (const b of y.cells) {
              if (a === b || a.row[3].includes(y.i) || b.row[3].includes(x.i)) continue;
              if (!comboByCell.has(a)) comboByCell.set(a, new Map());
              const map = comboByCell.get(a);
              if (!map.has(b)) map.set(b, { i: x.i, j: y.i, row, keys: new Set() });
              map.get(b).keys.add(key);
            }
        }
  }
  const storyNames = new Map(stories);
  const groupTitle = (row) => {
    if (storyNames.has(groupKey(row)) && row[0] !== forestRow[0]) return storyNames.get(groupKey(row));
    if (groupKey(row) === groupKey(forestRow)) return forestQuestion;
    if (groupKey(row) === groupKey(greenRow)) return "土温和气温能预测森林何时返青吗？";
    for (const [i, r] of tasks.get(groupKey(row)) || []) {
      if (snapshot.links[i][0][0] === r[0] && briefs[i + ":" + r[2]]) return briefs[i + ":" + r[2]];
    }
    return row[4];
  };
  const footprints = (items) => [...new Set(items.flatMap((item) => item.cells))];
  const promptGroups = new Map();
  for (const [key, row] of rowByKey) {
    for (const text of new Set([row[4], groupTitle(row)])) {
      const k = text.toLowerCase().trim();
      if (!promptGroups.has(k)) promptGroups.set(k, []);
      promptGroups.get(k).push(key);
    }
  }
  let network = null;
  const forestNames = {
    323: "意大利 · Collelongo",
    716: "美国 · Chestnut Ridge",
    559: "加拿大 · Turkey Point",
    436: "美国 · Morgan Monroe",
    404: "德国 · Hainich",
    542: "美国 · Bartlett",
    747: "美国 · Charleston",
    551: "美国 · Duke Forest",
    427: "美国 · Missouri Ozark",
    554: "美国 · Oak Openings",
    486: "美国 · Tonzi Ranch",
    472: "美国 · UMBS",
    467: "美国 · Willow Creek",
  };
  const forestLabels = {
    D1: "加拿大 · Saskatchewan",
    D4: "德国 · Leinefelde",
    D5: "丹麦 · Sorø",
    D6: "意大利 · Castel d’Asso",
    D8: "意大利 · Roccarespampani",
    D13: "美国 · Little Prospect Hill",
  };
  const chinaNames = {
    D1: "中国气象站逐日气温与降水",
    D2: "全球逐日净初级生产力模拟数据",
    D3: "中国 30 米年度土地覆盖",
    D4: "中国农业分区",
  };
  function captionOf(item) {
    const key = network.key;
    if ([614, 615, 753].includes(item.i))
      return "ACCLIP · " + { 614: "安眠岛", 615: "浦项", 753: "彭佳屿" }[item.i] + "臭氧探空观测";
    if (key === groupKey(greenRow) && item.doi === "10.3334/ornldaac/1674")
      return "新增 · PhenoCam 植被物候影像";
    if (key === groupKey(forestRow) || key === groupKey(greenRow))
      return forestNames[item.i] || forestLabels[item.d] || item.title;
    if (key === groupKey(snapshot.links[261][0])) return chinaNames[item.d] || item.title;
    return item.title;
  }
  function openScene(g) {
    if (g.row[0] === forestRow[0]) openGroup(g.row, [groupKey(forestRow), groupKey(greenRow)]);
    else {
      const keys = storyPool.filter((s) => s.row[0] === g.row[0]).map((s) => s.key);
      openGroup(g.row, keys.length ? keys : [g.key]);
    }
  }
  function openGroup(row, keys = [groupKey(row)], replace = false) {
    const key = groupKey(row);
    enterNetwork(
      { row, key, keys: [...keys], items: grouped.get(key).map((r) => ({ ...r })), title: groupTitle(row) },
      replace,
    );
  }
  const evidence = $("#evidence"),
    erase = $("#erase");
  function studyFromPlan(p) {
    if (!p?.ids.length || p.forest || (!p.subjects.length && !p.area) || (p.only && !p.subjects.length))
      return;
    const keys = new Set(p.ids.flatMap((i) => [...(byDataset.get(i) || [])]));
    let best = null,
      rank = 0;
    for (const key of keys) {
      const row = rowByKey.get(key),
        title = groupTitle(row);
      if (!/[\u4e00-\u9fff]/.test(title)) continue;
      const items = grouped.get(key).filter((r) => r.i != null && p.ids.includes(r.i));
      if (!items.length) continue;
      const labels = p.subjects.filter((t) => t[2].test(row[4] + " " + title)).map((t) => t[0]);
      const matches = labels.length;
      if (p.subjects.length && !matches) continue;
      const sites = footprints(items.filter((r) => localized(r.i))).filter((c) =>
        items.some((r) => r.cells.includes(c) && p.marks.has(c)),
      );
      const score =
        matches * 5 +
        Math.min(items.length, 4) +
        (sites.length > 1 ? 2 : 0) +
        (p.area?.[5]?.test(title) ? 3 : 0);
      if (score > rank) {
        rank = score;
        best = {
          row,
          key,
          title,
          sites,
          caption: matches && matches < p.subjects.length ? labels.join("、") + "研究" : "关联研究",
        };
      }
    }
    return best;
  }
  function showEvidence(p) {
    evidence.hidden = true;
    evidence.replaceChildren();
    evidence.onclick = null;
    const study = studyFromPlan(p);
    if (!study) return;
    p.study = study;
    evidence.replaceChildren(el("small", null, study.caption), el("span", null, study.title));
    evidence.onclick = () => {
      if (active === p && p.raw === question.value.trim()) openGroup(study.row);
      else readPrompt();
    };
    evidence.hidden = false;
  }
  function previewText(p) {
    if (!p.all.length) return p.times ? "这个时段未找到匹配记录" : "试试其他地区或主题";
    if (p.forest) return p.marks.size + " 个覆盖网格 · 查看同一问题的全部数据";
    const terms = p.area ? p.subjects.map((t) => t[0]).join("、") : "";
    const range = p.times ? (p.times[0] === p.times[1] ? p.times[0] + " 年" : p.times.join("–") + " 年") : "";
    let note = "";
    if (p.times) {
      const verified = p.all.length - p.unknown.length;
      note = [
        terms,
        range,
        verified ? verified + " 份时段相交" : "",
        p.unknown.length ? (verified ? p.unknown.length + " 份年份待核" : "登记年份待核实") : "",
      ]
        .filter(Boolean)
        .join(" · ");
    } else if (p.subjects.length > 1 && compareTimes(p)) note = compareTimes(p);
    else
      note = [
        terms,
        p.ids.length ? p.ids.length + " 份可定位" : "暂无定位信息",
        p.marks.size ? p.marks.size + " 个网格" : "",
      ]
        .filter(Boolean)
        .join(" · ");
    return note;
  }
  function paintPreview() {
    const p = active;
    if (!p || network) return;
    ctx.save();
    const size = clamp(radius / 265, 0.75, 1.05);
    const f = flight ? ease(flight.age / flight.duration) : 1;
    ctx.globalAlpha = f;
    const matched = p.study?.sites || [];
    const sites = matched.filter((c) => visibleDepth(c) > 0.14).slice(0, 7);
    if (sites.length > 1) {
      const placed = [sites.shift()];
      while (sites.length) {
        let a,
          b,
          d = Infinity;
        for (const x of placed)
          for (const y of sites) {
            const dist = distance(x, y);
            if (dist < d) {
              a = x;
              b = y;
              d = dist;
            }
          }
        sites.splice(sites.indexOf(b), 1);
        placed.push(b);
        if (d > 1.62) continue;
        const [x, y] = project(a.center),
          [u, v] = project(b.center);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo((x + u) / 2, (y + v) / 2 - Math.min(38, Math.hypot(u - x, v - y) * 0.4), u, v);
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffffdf";
        ctx.stroke();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = "#c48236";
        ctx.stroke();
      }
      for (const c of placed) beacon(c, f, 1940, true, size, true);
    } else if (sites.length) beacon(sites[0], f, 1940, true, size, true);
    else if (p.anchor && visibleDepth(p.anchor) > 0.14) beacon(p.anchor, f, 1940, true, size);
    ctx.restore();
  }
  erase.onclick = () => {
    question.value = "";
    scheduleRead();
    readPrompt();
    question.focus();
    tips.hidden = true;
  };

  function periodsIn(q) {
    const relative = q.match(/(?:近|过去|最近)\s*(\d{1,3})\s*年/);
    if (relative && +relative[1] > 0) {
      const end = Number(snapshot.date.slice(0, 4));
      return [end - Number(relative[1]) + 1, end];
    }

    const explicit = q.match(/((?:19|20)\d{2})\s*年?\s*(?:到|至|[-–—~])\s*((?:19|20)\d{2})/);
    if (explicit) return [+explicit[1], +explicit[2]].sort((a, b) => a - b);
    const single = q.match(/((?:19|20)\d{2})年/);
    return single ? [+single[1], +single[1]] : null;
  }
  const portalTerms = /海纳(?:数据枢纽)?|之江实验室|之江|实体数据集?|实体存储|本地数据|haina/gi;
  function analyze(raw) {
    const text = raw.trim(),
      lower = text.toLowerCase();
    if (!scope && !text) return null;
    if (!scope && promptGroups.has(lower)) {
      const group = grouped.get(promptGroups.get(lower)[0]),
        ids = group.filter((x) => x.cells.length).map((x) => x.i);
      const cells = footprints(group);
      return {
        raw: text,
        center: cells[0] || null,
        anchor: cells[0],
        extra: [],
        world: [],
        name: text === forestQuestion ? "欧美落叶林" : "关联研究",
        only: false,
        stock: [],
        subjects: [],
        ids,
        all: group,
        marks: new Map(cells.map((c) => [c, 1])),
        forest: true,
      };
    }
    const only = isHaina(text);
    const doi = lower.match(/10\.\d{4,9}\/[^\s，。？]+/)?.[0].replace(/[.,;]+$/, "");
    const area = scope
      ? [nameOf(scope), null, scope.lat, scope.lon, null, null]
      : doi
        ? null
        : areas.find((a) => a[1].test(text));
    const subjects = doi ? [] : themes.filter((a) => a[1].test(text));
    const geo = area?.[4],
      single = scope || (area && !geo ? byId.get(h3.latLngToCell(area[2], area[3], resolution)) : null);
    const local = (c) =>
      !area ||
      (single
        ? c === single
        : c.lat >= geo[2] &&
          c.lat <= geo[3] &&
          (geo[0] > geo[1] ? c.lon >= geo[0] || c.lon <= geo[1] : c.lon >= geo[0] && c.lon <= geo[1]));
    const ids = [],
      marks = new Map(),
      extra = [],
      world = [],
      hits = new Set(),
      mappedTopics = new Set(),
      proposed = [],
      fromResearch = [];
    const key = lower
      .replace(portalTerms, "")
      .replace(
        /(?:有哪些|有什么|的数据集|数据集|数据|资料|查找|查询|搜索|全部|查看|哪些|有无|提供|有没有|相关|可用|[的？?])/g,
        "",
      )
      .trim();
    const product = text
      .match(
        /ERA5(?:-Land)?|MODIS|GRACE|GLDAS|WorldCover|Landsat|Sentinel(?:-[12])?|ASTER|HLS|MERRA-2|SRTM|GPM|SMAP|GEDI|PALSAR/i,
      )?.[0]
      ?.toLowerCase();
    const exact = new Set(
      entries.filter((i) =>
        doi
          ? snapshot.keys[i] === doi || snapshot.links[i]?.some((r) => r[5].toLowerCase() === doi)
          : key.length >= 2 &&
            [titleOf(i), shortTitles[i] || "", String(holdings[i]?.id || "")].some((t) =>
              t.toLowerCase().includes(key),
            ),
      ),
    );
    const terms = [
      [/昼夜|日变化|双峰|日周期/, /diurnal|daytime|nighttime/i],
      [/风暴/, /storm/i],
      [/冰川.*(流速|速度)/, /ice velocity|velocities/i],
      [/季风/, /monsoon/i],
      [/降水/, /precipitation/i],
      [/极端事件|复合极端/, /compound extreme/i],
      [/农田|农作物|耕地/, /cropland|crop yield/i],
      [/生产力/, /productivity/i],
      [/深度学习/, /deep learning/i],
    ].filter(([test]) => test.test(text));
    const relevance = (i) =>
      terms.filter(([, pattern]) => snapshot.links[i]?.some((row) => pattern.test(row[4]))).length;
    const times = periodsIn(text);
    const allHaina =
      only &&
      !area &&
      !subjects.length &&
      !terms.length &&
      !product &&
      !doi &&
      !exact.size &&
      (!key || /^(?:实体|目录|已存储|地学|收录|资源|存储|专区|有|里|中|有哪些)$/.test(key));
    if (!only && !area && !subjects.length && !doi && !exact.size && !terms.length && !product) return null;
    for (const i of entries) {
      if (only && !owned(i)) continue;
      const years = spanOf(i);
      if (times && years && (years[1] < times[0] || years[0] > times[1])) continue;
      const name = titleOf(i),
        h = holdings[i];
      if (product && !name.toLowerCase().includes(product)) continue;
      const cells = membership[i].filter(local);
      const named = !scope && area && area[5]?.test(name);
      const candidate = h?.global && area && !cells.length && (subjects.length || product || terms.length);
      if (area && !cells.length && !named && !candidate) continue;
      if (
        !scope &&
        area &&
        ((area[0] === "杭州及周边" && /上海/.test(name)) || (area[0] === "上海" && /杭州/.test(name)))
      )
        continue;
      const fits = (t, v) => t[2].test(v) && !(t[0] === "海浪" && /sand wave|wave glider/i.test(name));
      const direct = subjects.filter((t) => fits(t, name + " " + (shortTitles[i] || "")));
      const related = subjects.filter((t) => snapshot.links[i]?.some((row) => fits(t, row[4])));
      if (doi || (!area && !subjects.length && !terms.length && !product && !allHaina)) {
        if (!exact.has(i)) continue;
      } else if (subjects.length && !direct.length && !exact.has(i)) {
        if (!related.length) continue;
        if (!cells.length && !candidate) {
          proposed.push(i);
          continue;
        }
        fromResearch.push(i);
      } else if (!subjects.length && terms.length && !relevance(i) && !exact.has(i)) continue;
      for (const t of direct) {
        hits.add(t[0]);
        if (cells.length) mappedTopics.add(t[0]);
      }
      if (!cells.length) {
        (h?.global ? world : extra).push(i);
        continue;
      }
      ids.push(i);
      for (const c of cells) marks.set(c, (marks.get(c) || 0) + 1);
    }
    const score = (i) =>
      relevance(i) * 14 +
      (fromResearch.includes(i) ? -4 : 0) +
      Number(!!snapshot.links[i]) * 3 +
      Number(!!briefs[i + ":" + snapshot.links[i]?.[0][2]]) * 5 +
      Number(!!topics.get(i)) +
      Number(exact.has(i)) * 28 +
      Number(!!holdings[i]?.object) * 2 +
      Number(!!(area && area[5]?.test(titleOf(i)))) * 12 +
      Number(!!(spanOf(i) && times && spanOf(i)[0] <= times[0] && spanOf(i)[1] >= times[1])) * 4;
    const rank = (a, b) => score(b) - score(a);
    for (const set of [ids, extra, world, proposed]) set.sort(rank);
    let center = area ? { lat: area[2], lon: area[3] } : null;
    if (!center && marks.size)
      center = allHaina
        ? { lat: 29, lon: 104 }
        : membership[ids[0]].reduce(
            (best, c) => (visibleDepth(c) > visibleDepth(best) ? c : best),
            membership[ids[0]][0],
          );
    const first = membership[ids[0]]?.find(local);
    const nearest =
      (first && terms.length && relevance(ids[0]) ? first : null) ||
      Array.from(marks.keys()).sort(
        (a, b) =>
          distance(a, { center: toVector(center.lat, center.lon) }) -
          distance(b, { center: toVector(center.lat, center.lon) }),
      )[0];
    const name =
      area?.[0] ||
      subjects.map((t) => t[0]).join("、") ||
      product?.toUpperCase() ||
      (only ? "海纳数据枢纽" : "研究资料");
    const all = [...ids, ...extra, ...world, ...proposed];
    const stock = all.filter(owned);
    const unknown = times ? all.filter((i) => !spanOf(i)) : [];
    const uncertainCells = times
      ? new Set([...marks.keys()].filter((c) => !c.row[3].some((i) => ids.includes(i) && spanOf(i))))
      : null;
    return {
      only,
      stock,
      unknown,
      uncertainCells,
      area,
      name,
      center,
      mappedTopics,
      fromResearch,
      anchor: nearest || null,
      marks,
      ids,
      extra,
      world,
      proposed,
      all,
      subjects,
      raw: text,
      times,
      missing: subjects.filter((t) => !hits.has(t[0])).map((t) => t[0]),
      timed: !!times || /近.{0,5}年|过去.{0,6}年|年代|逐年/.test(text),
    };
  }
  function compareTimes(plan) {
    if (!plan?.subjects) return "";
    const sets = plan.subjects.map((t) =>
      plan.ids.filter((i) => owned(i) && spanOf(i) && t[2].test(titleOf(i))),
    );
    if (sets.length > 1 && sets.every((s) => s.length === 1) && new Set(sets.flat()).size > 1) {
      const start = Math.max(...sets.map(([i]) => spanOf(i)[0])),
        end = Math.min(...sets.map(([i]) => spanOf(i)[1]));
      return start > end
        ? "两类数据的登记年份没有重叠"
        : "登记年份交集为 " + (start === end ? start : start + "–" + end) + " 年";
    }
    if (plan.times) {
      const counted = plan.ids.filter((i) => spanOf(i));
      const ok = counted.filter((i) => spanOf(i)[0] <= plan.times[0] && spanOf(i)[1] >= plan.times[1]);
      if (counted.length) return "已定位数据中，" + ok.length + " 种的登记年份涵盖所问时段";
    }
    return "";
  }

  function aim(at) {
    if (!at) return;
    const delta = wrap(at.lon - view.lon);
    const endLat = clamp(at.lat - 3, -82, 82);
    const duration = clamp(650 + Math.abs(delta) * 6, 720, 1660);
    if (reducedMotion.matches || Math.abs(delta) + Math.abs(endLat - view.lat) < 0.1) {
      Object.assign(view, { lon: at.lon, lat: endLat });
      flight = null;
    } else flight = { ...view, delta, endLat, duration, age: 0 };
  }
  function readPrompt(force = false) {
    clearTimeout(debounceId);
    if (network) return;
    erase.hidden = !question.value;
    const next = analyze(question.value);
    showEvidence(next);
    if (!active && !next) return;
    onStory = false;
    const prev = active;
    if (next && !prev) returnView = { ...view };
    if (opening) finishOpening();
    clearHover();
    resetViewLinks();
    matchButton.hidden = true;
    active = next;
    if (
      next &&
      !reducedMotion.matches &&
      !force &&
      prev &&
      prev.raw !== next.raw &&
      (prev.marks.size !== next.marks.size || prev.uncertainCells?.size !== next.uncertainCells?.size)
    ) {
      next.settle = 0;
    }
    if (next) {
      if (
        next.center &&
        (force ||
          !prev ||
          prev.name !== next.name ||
          !prev.center ||
          next.center.lon !== prev.center.lon ||
          next.center.lat !== prev.center.lat)
      )
        aim(next.center);
      else if (!next.center) flight = null;
      matchButton.replaceChildren();
      const line = document.createElement("div");
      line.className = "auto-line";
      const title = document.createElement("span"),
        n = document.createElement("strong");
      title.textContent = next.name;
      n.textContent = next.all.length ? next.all.length + " 份数据" : "未找到数据";
      line.append(title, n);
      const note = document.createElement("div");
      note.className = "story";
      note.textContent = previewText(next);
      matchButton.append(line, note);
      if (!reducedMotion.matches) matchButton.animate([{ opacity: 0.45 }, { opacity: 1 }], { duration: 200 });
      matchButton.setAttribute("aria-label", next.name + "，" + n.textContent + "，查看检索结果");
    } else {
      if (returnView) aim({ lon: returnView.lon, lat: returnView.lat + 3 });
      returnView = null;
    }
    lastDraw = 0;
    queue();
  }
  function placeMatch() {
    matchButton.hidden = true;
    if (!active || network || flight || drag || hovered) return;
    const [x, y, z] = active.anchor ? project(active.anchor.center) : [cx, cy, 1];
    if (z <= 0.05) return;
    matchButton.hidden = false;
    const w = matchButton.offsetWidth,
      h = matchButton.offsetHeight;
    const dst = width < 470 ? [-w / 2, 38] : [38, -h - 35];
    const locations = [dst, [-w - 36, -h - 28], [35, 28], [-w - 35, 30], [-w / 2, -h - 54], [-w / 2, 52]];
    const dots = Array.from(active.marks.keys())
      .map((c) => project(c.center))
      .filter((p) => p[2] > 0.03);
    let best = Infinity,
      left = 0,
      top = 0;
    for (const [dx, dy] of locations) {
      const l = clamp(x + dx, 6, width - w - 6),
        t = clamp(y + dy, 6, height - h - 6);
      const cost =
        Math.abs(l - x - dx) +
        Math.abs(t - y - dy) +
        dots.filter(([u, v]) => u >= l - 8 && u < l + w + 8 && v >= t - 8 && v < t + h + 8).length * 28;
      if (cost < best) {
        left = l;
        top = t;
        best = cost;
      }
    }
    matchButton.style.left = left + "px";
    matchButton.style.top = top + "px";
  }
  function scheduleRead() {
    erase.hidden = !question.value;
    if (!question.value) evidence.hidden = true;
    tips.hidden = true;
    question.style.setProperty("--lines", "34px");
    question.style.setProperty("--lines", Math.min(128, Math.max(34, question.scrollHeight)) + "px");
    clearTimeout(debounceId);
    debounceId = setTimeout(
      () => {
        readPrompt();
        suggest();
      },
      question.value ? 135 : 0,
    );
  }
  question.addEventListener("input", (e) => {
    if (!e.isComposing) scheduleRead();
  });
  question.addEventListener("compositionend", scheduleRead);
  matchButton.onclick = () => form.requestSubmit();

  const tips = $("#suggestions");
  let tipIndex = -1;
  function setQuestion(value) {
    tips.hidden = true;
    question.value = value;
    question.focus();
    tips.hidden = true;
    scheduleRead();
    readPrompt(true);
  }
  function suggest() {
    if (document.activeElement !== question || network) {
      tips.hidden = true;
      return;
    }
    const q = question.value.trim();
    if (!evidence.hidden && q) {
      tips.hidden = true;
      return;
    }
    let rows = [];
    // Empty input already has the Shell’s examples and configured questions.
    if (q.length > 1 && !scope) {
      const a = active?.raw === q ? active : analyze(q);
      if (a && a.all.length && (q.length <= 6 || a.only) && !q.includes("？")) {
        rows = a.all
          .filter((i) => owned(i) && q !== pretty(i))
          .slice(0, 3)
          .map((i) => [pretty(i), "海纳数据枢纽" + (spanLabel(i) ? " · " + spanLabel(i) : "")]);
      }
    }
    tipIndex = -1;
    tips.replaceChildren();
    for (const [label, hint] of rows) {
      const b = el("button");
      b.type = "button";
      b.append(el("span", null, label), el("small", null, hint));
      b.onpointerdown = (e) => e.preventDefault();
      b.onclick = () => (label === forestQuestion ? openGroup(forestRow) : setQuestion(label));
      tips.append(b);
    }
    tips.hidden = !rows.length;
  }
  question.addEventListener("focus", suggest);
  question.addEventListener("blur", () =>
    setTimeout(() => {
      if (!tips.contains(document.activeElement)) tips.hidden = true;
    }, 130),
  );
  question.addEventListener(
    "keydown",
    (e) => {
      if (e.isComposing || tips.hidden) return;
      if (e.key === "Escape") {
        tips.hidden = true;
        e.stopImmediatePropagation();
        e.preventDefault();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = tips.children.length;
        tipIndex = (tipIndex + (e.key === "ArrowDown" ? 1 : n - 1) + n) % n;
        [...tips.children].forEach((b, i) => b.classList.toggle("selected", i === tipIndex));
      }
      if (e.key === "Enter" && tipIndex >= 0) {
        e.preventDefault();
        e.stopImmediatePropagation();
        tips.children[tipIndex].click();
      }
    },
    true,
  );
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!form.contains(e.target)) tips.hidden = true;
    },
    { signal },
  );

  const recent = [];
  let visibleLinks = [],
    highlighted = null,
    animationTime = 0;
  let routes = [],
    nextBirth = 0,
    nextLabel = 0,
    inspection = null;
  const rand = (min, max) => min + Math.random() * (max - min);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const ease = (t) => {
    const f = clamp(t, 0, 1);
    return f * f * (3 - 2 * f);
  };
  function distance(a, b) {
    return Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1], a.center[2] - b.center[2]);
  }
  function makeRoute(a, b) {
    const common = a.row[3].filter((id) => b.row[3].includes(id));
    const joint = comboByCell.get(a)?.get(b);
    const span = distance(a, b);
    // Longer links can overtake shorter ones. Each has its own draw, hold and decay.
    const duration = clamp((490 + span * 1480) * rand(0.58, 1.74), 590, 4250);
    const linger = rand(750, 2760),
      fade = rand(910, 2010);
    const [ax, ay, az] = a.center,
      [bx, by, bz] = b.center;
    const cross = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    let bend = rand(0.075, 0.235) * (Math.random() < 0.5 ? -1 : 1);
    const rise = rand(0.05, 0.128);
    const point = (t, curve) => {
      const bow = 4 * t * (1 - t);
      const vec = a.center.map((v, i) => v * (1 - t) + b.center[i] * t + cross[i] * curve * bow);
      const scale = (1 + span * rise * bow) / Math.hypot(...vec);
      return vec.map((v) => v * scale);
    };
    // If perspective flattens an arc or pushes it outside the canvas, try the other side.
    const [x, y] = project(a.center),
      [u, v] = project(b.center);
    const score = (curve) => {
      const [p, q] = project(point(0.5, curve));
      const bulge =
        Math.abs((u - x) * (q - y) - (v - y) * (p - x)) / Math.max(1, (u - x) ** 2 + (v - y) ** 2);
      const rim = Math.hypot(p - cx, q - cy) / radius;
      return Math.min(0.095, bulge) - Math.max(0, rim - 1.008) * 2;
    };
    if (score(bend) < score(-bend) - 0.018) bend = -bend;
    const arc = Array.from({ length: 55 }, (_, i) => point(i / 54, bend));
    return {
      a,
      b,
      common,
      joint,
      arc,
      start: animationTime,
      duration,
      linger,
      fade,
      life: duration + linger + fade,
      alpha: rand(0.72, 1),
      weight: rand(0.91, 1.15),
      speedCurve: rand(1.08, 1.86),
      color: pick(["#087376", "#167968", "#17667e", "#18816b"]),
      drift: Math.random() < 0.62,
    };
  }
  const separation = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) / radius;
  const peers = new Map();
  function visibleDepth(cell) {
    return facing(cell.center);
  }
  function makeConnection() {
    const endpoints = new Map();
    if (constellation) for (const c of constellation.nodes) endpoints.set(c, project(c.center));
    const centers = [];
    let short = 0,
      long = 0;
    for (const r of routes) {
      const p = project(r.a.center),
        q = project(r.b.center);
      const length = separation(p, q);
      if (length < 0.39) short++;
      if (length > 0.86) long++;
      endpoints.set(r.a, p);
      endpoints.set(r.b, q);
      centers.push(project(r.arc[27]));
    }
    // Sometimes carry a signal on from a recent arrival, never build a hub.
    const arrivals = routes.filter((r) => {
      const since = animationTime - r.start - r.duration;
      return since > 0 && since < 1300 && !routes.some((s) => s !== r && (s.a === r.b || s.b === r.b));
    });
    const relay = arrivals.length && Math.random() < 0.32 ? pick(arrivals).b : null;
    const target =
      !long && routes.length
        ? rand(0.91, 1.41)
        : !short
          ? rand(0.17, 0.36)
          : Math.random() < 0.32
            ? rand(0.18, 0.36)
            : rand(0.41, 1.32);
    const pool = [];
    for (const cell of populated) {
      if (endpoints.has(cell) && cell !== relay) continue;
      const p = project(cell.center);
      if (
        p[2] < 0.32 ||
        (!comboByCell.has(cell) && !cell.row[3].some((i) => localized(i) && membership[i].length > 1))
      )
        continue;
      let clearance = 1;
      for (const [other, q] of endpoints)
        if (other !== cell) clearance = Math.min(clearance, separation(p, q));
      if (clearance < 0.112) continue;
      let score = rand(0, 1.2) + Math.min(clearance, 0.53) * 1.4 + p[2] * 0.94;
      if (points.has(cell.id)) score += 0.77;
      if (comboByCell.has(cell) && !routes.some((r) => r.joint)) score += 0.66;
      if (recent.includes(cell)) score -= 1.3;
      if (cell === relay) score += 4;
      pool.push({ cell, p, score });
    }
    pool.sort((a, b) => b.score - a.score);
    let best = -Infinity,
      pair;
    for (const { cell, p, score } of pool.slice(0, 30)) {
      if (!peers.has(cell)) peers.set(cell, neighbors(cell));
      for (const other of peers.get(cell)) {
        if (endpoints.has(other) || visibleDepth(other) < 0.3) continue;
        const q = project(other.center);
        const length = separation(p, q);
        const supported = comboByCell.get(cell)?.has(other);
        if (length < (supported ? 0.076 : 0.14) || length > 1.48) continue;
        let clearance = 1;
        for (const v of endpoints.values()) clearance = Math.min(clearance, separation(v, q));
        if (clearance < 0.115) continue;
        const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        let proximity = 0;
        for (const v of centers) proximity += Math.max(0, 0.39 - separation(v, mid));
        let quality =
          score +
          rand(0, 0.88) +
          Math.min(0.52, clearance) * 1.6 +
          q[2] * 0.82 -
          proximity * 3.9 -
          Math.abs(length - target) * 3.6;
        if (points.has(other.id)) quality += 0.53;
        if (supported) quality += routes.some((r) => r.joint) ? 0.42 : 1.6;
        if (recent.includes(other)) quality -= 1.25;
        if (Math.max(p[2], q[2]) < 0.635) quality -= 1.19;
        if (quality > best) {
          best = quality;
          pair = [cell, other];
        }
      }
    }
    if (!pair) return null;
    const route = makeRoute(...pair);
    recent.push(...pair);
    if (recent.length > 38) recent.splice(0, 2);
    if (route.linger > 1160 && Math.random() < 0.57) {
      route.echo = rand(150, 510);
      route.echoSpan = Math.min(route.linger + 330 - route.echo, rand(640, 1750));
    }
    return route;
  }
  const storyChoices = [...storyNames];
  // A study owns all its members. The animated arcs only sample their shared question.
  const storyPool = storyChoices.map(([key, title]) => {
    const row = rowByKey.get(key),
      items = grouped.get(key),
      cells = footprints(items);
    return { key, title, row, items, cells, located: items.filter((v) => v.cells.length).length };
  });
  const historyKeys = [];
  let constellation = null,
    nextStory = 0,
    firstStory = true,
    lastChina = -1e6;
  const studyInfo = (g) =>
    g.items.length + " 份数据 · " + g.located + " 份可定位 · " + g.cells.length + " 个网格";
  function glimpse(previous = null) {
    const initialVisit = firstStory;
    const candidates = [];
    for (const g of storyPool) {
      const sites = footprints(g.items.filter((r) => r.i != null && localized(r.i)));
      const cells = sites.filter((c) => visibleDepth(c) > 0.28);
      if (previous && g.key !== groupKey(greenRow)) continue;
      if (nearby?.key === g.key) continue;
      if (
        cells.length < 3 ||
        g.items.filter((r) => r.i != null && localized(r.i) && r.cells.some((c) => cells.includes(c)))
          .length < 2
      )
        continue;
      const mid = cells.reduce((n, c) => n + visibleDepth(c), 0) / cells.length;
      const a = cells[0],
        spread = Math.max(...cells.map((b) => distance(a, b)));
      if (mid < 0.39 || spread < 0.11) continue;
      const recent = historyKeys.slice(-4).includes(g.key);
      const score =
        rand(0, 1.45) +
        mid * 2.4 +
        Math.min(spread, 1.3) * 1.7 +
        Math.min(cells.length, 7) * 0.19 -
        (recent ? 4 : 0) -
        (historyKeys.at(-1) === g.key ? 12 : 0) +
        (initialVisit && (initial.lon > 0 ? g.key === storyChoices[23][0] : g.key === groupKey(forestRow))
          ? 50
          : 0);
      candidates.push({ g, cells, score });
    }
    firstStory = false;
    candidates.sort((a, b) => b.score - a.score);
    const choice = candidates[0];
    if (!choice || (!previous && choice.score < -0.65)) return null;
    const { g, cells } = choice;
    const isForest = g.key === groupKey(forestRow);
    const start = animationTime;
    const end = start + (isForest ? 7080 : previous ? 7130 : rand(6050, 8300));
    const cap = radius < 205 ? 6 : 8;
    // Favour well separated members; a coverage polygon is not a set of sampling stations.
    const pool = cells.slice();
    const nodes = [];
    const take = (c) => {
      nodes.push(c);
      pool.splice(pool.indexOf(c), 1);
    };
    take(pool.slice().sort((a, b) => visibleDepth(b) - visibleDepth(a))[0]);
    while (pool.length && nodes.length < cap) {
      let best,
        score = -1;
      for (const c of pool) {
        const gap = Math.min(...nodes.map((a) => separation(project(a.center), project(c.center))));
        const value = gap * (0.7 + 0.3 * visibleDepth(c)) * rand(0.88, 1.05);
        if (value > score) {
          score = value;
          best = c;
        }
      }
      if (nodes.length > 2 && score < 0.077) break;
      take(best);
    }
    const primary = nodes.slice().sort((a, b) => visibleDepth(b) - visibleDepth(a))[0];
    const routeSet = [];
    const context = {
      ...g,
      start,
      end,
      nodes,
      primary,
      routeSet,
      shown: false,
      isForest,
      carry: !!previous,
      firstPair: initialVisit && isForest,
    };
    const present = nodes.slice(),
      joined = [present.shift()],
      degree = new Map();
    function add(a, b, delay, accent = false) {
      if (Math.random() < 0.47) [a, b] = [b, a];
      const r = makeRoute(a, b);
      r.scene = context;
      r.start = start + delay;
      r.duration = clamp((620 + distance(a, b) * 1000) * rand(0.77, 1.23), 650, 2350);
      r.fade = rand(780, 1430);
      r.life = end - r.start - rand(20, 730);
      r.linger = r.life - r.duration - r.fade;
      r.drift = false;
      r.weight = accent ? 1.18 : rand(0.87, 1.13);
      r.alpha = rand(0.85, 1);
      r.echo = rand(100, 1100);
      r.echoSpan = rand(1050, 2130);
      r.color = "#b57228";
      routeSet.push(r);
      for (const c of [a, b]) degree.set(c, (degree.get(c) || 0) + 1);
    }
    // A short local connection can appear before a distant member finishes joining.
    while (present.length) {
      let best = null;
      for (const a of joined)
        for (const b of present) {
          const cost = distance(a, b) * rand(0.91, 1.1) + Math.max(0, (degree.get(a) || 0) - 1) * 0.45;
          if (!best || cost < best.cost) best = { a, b, cost };
        }
      const { a, b } = best;
      add(a, b, rand(60, 410) + rand(120, 370) * routeSet.length);
      joined.push(b);
      present.splice(present.indexOf(b), 1);
    }
    const longest = routeSet.slice().sort((a, b) => distance(b.a, b.b) - distance(a.a, a.b))[0];
    longest.start = start + 85;
    longest.weight = 1.16;
    if (nodes.length >= 4) {
      let pair,
        score = -10;
      for (const a of nodes)
        for (const b of nodes) {
          if (a === b || routeSet.some((r) => [r.a, r.b].includes(a) && [r.a, r.b].includes(b))) continue;
          const value = distance(a, b) - 0.17 * (degree.get(a) + degree.get(b));
          if (value > score) {
            pair = [a, b];
            score = value;
          }
        }
      if (pair && distance(...pair) > 0.35) add(...pair, rand(1430, 2250), true);
    }
    for (const r of routeSet) r.life = Math.min(r.life, end - r.start - 100);
    const ranked = cells.slice().sort((a, b) => visibleDepth(b) - visibleDepth(a));
    context.dots = (cells.length <= 16 ? ranked : nodes).map((cell, i) => ({
      cell,
      delay: rand(0, 800) + i * 67,
      offset: rand(0, 2500),
    }));
    if (previous)
      for (const dot of context.dots) {
        const old = previous.dots.find((d) => d.cell === dot.cell);
        if (old) {
          dot.delay = -900;
          dot.offset = old.offset + start - previous.start;
          dot.shared = true;
        }
      }
    historyKeys.push(g.key);
    if (historyKeys.length > 8) historyKeys.shift();
    return context;
  }
  function updateScene() {
    if (paused || drag || active || flight) return;
    if (constellation && (animationTime >= constellation.end || visibleDepth(constellation.primary) < 0.15)) {
      const previous = constellation;
      if (auto?.scene) {
        hideCard();
        auto = null;
      }
      constellation = previous.firstPair && visibleDepth(previous.primary) > 0.28 ? glimpse(previous) : null;
      nextStory = animationTime + rand(800, 2300);
    }
    if (!constellation && animationTime >= nextStory && !auto) {
      const china = membership[261]?.find((c) => points.get(c.id) === "中国华北" && visibleDepth(c) > 0.68);
      if (china && animationTime - lastChina > 95000 && !firstStory && animationTime > 9200) {
        lastChina = animationTime;
        nextStory = animationTime + 6100;
        auto = { cell: china, topic: 261, study: 261, start: animationTime, end: animationTime + 5250 };
        return;
      }
      constellation = glimpse();
      if (!constellation) nextStory = animationTime + rand(3800, 5500);
    }
  }
  function paintScene(size) {
    const g = constellation;
    if (!g) return;
    const age = animationTime - g.start;
    const alpha = (g.carry ? 1 : ease(age / 650)) * (g.firstPair ? 1 : ease((g.end - animationTime) / 1030));
    if (alpha <= 0) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    for (const r of g.routeSet) trace(r, size, false);
    const focused = highlighted?.scene === g;
    for (const { cell, delay, offset } of g.dots) {
      const [x, y, z] = project(cell.center);
      const a =
        alpha *
        ease((age - delay) / 500) *
        ease((z - 0.1) / 0.23) *
        (highlighted && !focused ? 0.25 : hovered ? 0.48 : 1);
      if (a < 0.01) continue;
      const major = g.nodes.includes(cell);
      const pulse = ((age + offset) % 3000) / 3000;
      const near = g.nodes.some((c) => c !== cell && distance(c, cell) * radius < 16);
      const scale = major ? size * (near ? 0.73 : 1.04) : size * 0.72;
      ctx.globalAlpha = a;
      dot(x, y, scale * 8.8, "#d594372e");
      if (major && pulse < 0.58 && (!near || cell === g.primary)) {
        ctx.lineWidth = 1.12 * size;
        ctx.strokeStyle = "#d79136";
        ctx.globalAlpha = a * (1 - pulse / 0.58) * 0.76;
        ctx.beginPath();
        ctx.arc(x, y, (6 + 16 * pulse) * scale, 0, 2 * Math.PI);
        ctx.stroke();
      }
      ctx.globalAlpha = a;
      dot(x, y, scale * 5.05, "#fff");
      dot(x, y, scale * 3.65, focused ? "#974909" : "#d68a2f");
      dot(x, y, scale * 1.39, "#fff7df");
    }
    ctx.restore();
  }
  function scenePosition(g, w, h) {
    const pts = g.nodes.map((c) => project(c.center)).filter((p) => p[2] > 0.12);
    if (!pts.length) return [8, 8];
    const xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]);
    const low = Math.max(...ys),
      high = Math.min(...ys);
    const center = (Math.min(...xs) + Math.max(...xs)) / 2;
    if (width < 470)
      return [
        (width - w) / 2,
        Math.min(
          height - h + Math.min(64, Math.max(0, innerHeight - stage.getBoundingClientRect().bottom - 12)),
          cy + radius * 0.81,
        ),
      ];
    const top = low + 27 + h < height - 7 ? low + 27 : high - h - 26;
    return [clamp(center - w / 2, 8, width - w - 8), clamp(top, 8, height - h - 8)];
  }

  // Independent, quieter study. Only link localized datasets sharing a question.
  let nearby = null,
    nearbyDue = 0;
  function refreshNearby() {
    if (paused || active || drag) return;
    if (nearby && (animationTime > nearby.end || nearby.nodes.some((c) => visibleDepth(c) < 0.1))) {
      nearby = null;
      nearbyDue = animationTime + rand(920, 2750);
    }
    if (nearby || !constellation || animationTime < nearbyDue || animationTime - constellation.start < 850)
      return;
    nearbyDue = animationTime + rand(1300, 2600);
    const away = (c) =>
      visibleDepth(c) > 0.34 &&
      constellation.nodes.every((t) => separation(project(c.center), project(t.center)) > 0.31);
    const candidates = [];
    for (const g of storyPool) {
      if (g.row[0] === constellation.row[0] || historyKeys.slice(-3).includes(g.key)) continue;
      const local = g.items.filter((item) => item.i != null && localized(item.i));
      const nodes = footprints(local).filter(away);
      if (nodes.length < 2) continue;
      const pairs = [];
      for (const a of nodes)
        for (const b of nodes) {
          if (a.id >= b.id || !comboByCell.get(a)?.get(b)?.keys.has(g.key)) continue;
          const d = separation(project(a.center), project(b.center));
          if (d > 0.085 && d < 1.12) pairs.push([a, b]);
        }
      if (pairs.length) candidates.push({ g, pairs });
    }
    if (!candidates.length) return;
    const { g, pairs } = pick(candidates);
    const [a, b] = pick(pairs);
    const start = animationTime,
      end = start + rand(3300, 5400),
      routeSet = [];
    const related = pairs.find(([x, y]) => (x === a || x === b) !== (y === a || y === b));
    const edges = related && radius > 210 && Math.random() < 0.6 ? [[a, b], related] : [[a, b]];
    const nodes = [...new Set(edges.flat())];
    nearby = { ...g, start, end, routeSet, nodes, primary: a, quiet: true };
    for (const [j, [x, y]] of edges.entries()) {
      const r = makeRoute(x, y);
      r.start = start + j * rand(490, 1080);
      r.duration = clamp(r.duration, 780, 2050);
      Object.assign(r, {
        scene: nearby,
        life: end - r.start,
        fade: 930,
        weight: 0.82,
        alpha: 0.72,
        drift: false,
      });
      routeSet.push(r);
    }
  }
  function paintNearby(size) {
    if (!nearby) return;
    const hot = highlighted?.scene === nearby;
    const age = animationTime - nearby.start;
    const opacity =
      ease(age / 540) *
      ease((nearby.end - animationTime) / 980) *
      (hot ? 1 : hovered || highlighted ? 0.22 : 0.7);
    ctx.save();
    for (const r of nearby.routeSet) trace(r, size, false);
    for (const c of nearby.nodes) {
      const [x, y, z] = project(c.center);
      ctx.globalAlpha = opacity * ease((z - 0.1) / 0.24);
      dot(x, y, size * 6, "#e6a45340");
      dot(x, y, size * 3.8, "#fff");
      dot(x, y, size * 2.52, "#d68a2f");
    }
    ctx.restore();
  }

  function refreshRoutes() {
    const small = radius < 205;
    updateScene();
    refreshNearby();
    const min = constellation ? (nearby ? 2 : small ? 2 : 3) : small ? 3 : 5,
      max = min + 2;
    const first = !routes.length && animationTime >= nextBirth;
    routes = routes.filter(
      (r) => animationTime - r.start < r.life && Math.min(visibleDepth(r.a), visibleDepth(r.b)) > 0.09,
    );
    if (first) {
      // Enter an already active view, with independent phases even on the first frame.
      for (let i = 0; i < min; i++) {
        const r = makeConnection();
        if (!r) break;
        r.start -=
          !paused && animationTime <= revealTime + 110
            ? i === 0
              ? 140
              : -rand(30, 1090)
            : paused
              ? r.duration + 350
              : i % 2 === 0
                ? r.duration + rand(80, r.linger * 0.88)
                : r.duration * rand(0.08, 0.79);
        routes.push(r);
      }
      nextBirth = animationTime + rand(230, 850);
      nextLabel = animationTime + rand(240, 520);
    } else if (animationTime >= nextBirth) {
      const pending = routes.filter((r) => animationTime - r.start < r.life - r.fade * 0.62).length;
      if (routes.length < max && (pending < min || Math.random() < 0.52)) {
        const r = makeConnection();
        if (r) routes.push(r);
      }
      nextBirth = animationTime + (pending < min - 1 ? rand(115, 450) : rand(320, 1190));
    }
  }
  function updateLabel() {
    if (constellation) {
      const g = constellation;
      if (!g.shown && animationTime - g.start > (g.carry ? 270 : 1120) && g.end - animationTime > 1800) {
        g.shown = true;
        auto = { cell: g.primary, scene: g, start: animationTime, end: g.end - 620 };
      }
      if (auto && auto.end <= animationTime) {
        auto = null;
        hideCard();
      }
      return;
    }
    if (auto?.scene) {
      auto = null;
      hideCard();
    }
    if (!auto && nextStory - animationTime < 2900) return;
    if (auto?.study && !auto.expanded && animationTime - auto.start > 1900) {
      auto.expanded = true;
      auto.labelOffset = null;
      cardKey = "";
    }
    if (auto && (animationTime >= auto.end || visibleDepth(auto.cell) < 0.29)) {
      hideCard();
      auto = null;
      nextLabel = animationTime + rand(740, 1850);
    }
    if (auto || animationTime < nextLabel) return;
    let chosen,
      best = -Infinity;
    for (const r of routes) {
      const age = animationTime - r.start,
        remaining = r.life - age;
      if (remaining < 2080 || age < 100) continue;
      for (const cell of [r.a, r.b]) {
        if (cell === r.b && age < r.duration) continue;
        const z = visibleDepth(cell);
        if (z < 0.46 || lastLabels.includes(cell)) continue;
        const score =
          z * 0.84 +
          (points.has(cell.id) ? 1.18 : 0) +
          rand(0, 0.89) +
          Math.min(remaining / 8000, 0.6) +
          (topicFor(cell) != null ? 0.4 : 0);
        if (score > best) {
          best = score;
          chosen = { cell, remaining, r };
        }
      }
    }
    if (!chosen || !points.has(chosen.cell.id) || Math.random() < 0.36) {
      const pool = [...points.keys()]
        .map((id) => byId.get(id))
        .filter(
          (c) => c.hasStoryData && visibleDepth(c) > 0.45 && !lastLabels.includes(c) && topicFor(c) != null,
        );
      if (pool.length) chosen = { cell: pick(pool), remaining: 4400 };
    }
    const studies = [658, 299, 680, 657, 296].filter((i) =>
      membership[i]?.some((c) => visibleDepth(c) > 0.48 && !lastLabels.includes(c)),
    );
    if (studies.length && (!lastLabels.length || Math.random() < 0.37)) {
      const id = pick(studies);
      chosen = { cell: membership[id].find((c) => visibleDepth(c) > 0.48), remaining: 5150, study: id };
    }
    const featured = [261, 592, 265, 591, 41, 878, 260].filter((i) =>
      membership[i]?.some((c) => visibleDepth(c) > 0.54 && !lastLabels.includes(c) && points.has(c.id)),
    );
    if (featured.length && (!lastLabels.length || Math.random() < 0.45)) {
      const id = !lastLabels.length && featured.includes(261) ? 261 : pick(featured);
      const potential = membership[id].filter(
        (c) => visibleDepth(c) > 0.54 && points.has(c.id) && !lastLabels.includes(c),
      );
      const cell = potential.find((c) => points.get(c.id) === "中国华北") || pick(potential);
      chosen = { cell, remaining: 6400, featured: id, study: snapshot.links[id] ? id : undefined };
    }
    if (!chosen && bundled) {
      const visible = [...points.keys()].map((key) => byId.get(key))
        .filter((c) => visibleDepth(c) > 0.5 && !lastLabels.includes(c) && coverage.values.has(c.id));
      if (visible.length) chosen = {cell: pick(visible), remaining: 4400};
    }
    if (!chosen) {
      nextLabel = animationTime + 260;
      return;
    }
    const { cell, remaining } = chosen;
    lastLabels.push(cell);
    if (lastLabels.length > 6) lastLabels.shift();
    const r = chosen.r;
    const shared =
      r &&
      !r.joint &&
      points.has(r.a.id) &&
      points.has(r.b.id) &&
      animationTime - r.start >= r.duration &&
      Math.random() < 0.58
        ? topicFor(cell, r.common)
        : undefined;
    auto = {
      cell,
      topic: chosen.featured ?? chosen.study ?? shared ?? topicFor(cell),
      study: chosen.study,
      pair: shared != null ? r : null,
      start: animationTime,
      end: animationTime + Math.min(remaining - 230, chosen.study ? 5050 : rand(3000, 4100)),
    };
  }
  const lastLabels = [];
  function inspectCell(cell) {
    if (!cell || !cell.hasStoryData) return [];
    const existing = routes.filter(
      (r) => (r.a === cell || r.b === cell) && visibleDepth(r.a) > 0.16 && visibleDepth(r.b) > 0.16,
    );
    const support = comboByCell.get(cell);
    const candidates = neighbors(cell).filter(
      (other) => visibleDepth(other) > 0.22 && distance(other, cell) > 0.07 && distance(other, cell) < 1.35,
    );
    candidates.sort(
      (a, b) =>
        Number(!!support?.has(b)) - Number(!!support?.has(a)) ||
        Number(points.has(b.id)) - Number(points.has(a.id)) ||
        Math.abs(distance(a, cell) - 0.62) - Math.abs(distance(b, cell) - 0.62),
    );
    const selected = [];
    for (const target of candidates) {
      if (selected.some((r) => distance(r.b, target) < 0.18)) continue;
      const r = makeRoute(cell, target);
      r.start -= r.duration + 350;
      selected.push(r);
      if (selected.length >= (radius < 205 ? 2 : 3)) break;
    }
    return selected.length ? selected : existing;
  }
  function dot(x, y, r, fill) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function beacon(cell, alpha, age, primary, size, study = false) {
    const [x, y, z] = project(cell.center);
    if (z <= 0 || alpha <= 0) return;
    const r = size * (primary ? 4.6 : 2.75);
    const period = 1290 + Math.abs(cell.lat) * 12;
    const pulse = (age % period) / period;
    ctx.globalAlpha = alpha;
    const color = study ? "#d68a2f" : primary ? "#114186" : "#087376";
    if (!reducedMotion.matches && (primary || age < period)) {
      ctx.beginPath();
      ctx.arc(x, y, r * (1.4 + pulse * 3.3), 0, Math.PI * 2);
      ctx.globalAlpha = alpha * (1 - pulse) * 0.63;
      ctx.strokeStyle = color;
      ctx.lineWidth = size * 1.1;
      ctx.stroke();
    }
    ctx.globalAlpha = alpha;
    dot(x, y, r * 2.16, study ? "#d594372e" : primary ? "#2aaa4540" : "#09877d23");
    dot(x, y, r + size * 1.4, "#fff");
    dot(x, y, r, color);
    dot(x, y, r * 0.39, "#f8fffc");
  }
  function curvePoint(link, t) {
    const samples = link.samples;
    const index = t * (samples.length - 1);
    const from = Math.floor(index);
    const a = samples[from],
      b = samples[Math.min(from + 1, samples.length - 1)];
    return [a[0] + (b[0] - a[0]) * (index - from), a[1] + (b[1] - a[1]) * (index - from)];
  }
  function trace(route, size, manual) {
    const { a, b, arc, duration, fade, life } = route;
    const age = animationTime - route.start;
    const hot = highlighted === route || !!(route.scene && highlighted?.scene === route.scene);
    const decay = manual ? 0 : ease((age - life + fade) / fade);
    const alpha =
      ease(age / 305) * (1 - decay) * ease((Math.min(visibleDepth(a), visibleDepth(b)) - 0.09) / 0.25);
    if (alpha < 0.012) return;
    const head = manual ? 1 : 1 - Math.pow(1 - clamp(age / duration, 0, 1), route.speedCurve);
    const tail = route.drift ? decay * 0.88 : 0;
    const samples = arc.map(project);
    // Ease the very highest arcs back inside the margin on narrow screens.
    const room = Math.min(cx, cy) - radius - 3;
    for (const p of samples) {
      const dx = p[0] - cx,
        dy = p[1] - cy,
        d = Math.hypot(dx, dy);
      if (d > radius && room > 0) {
        const k = (radius + room * Math.tanh((d - radius) / room)) / d;
        p[0] = cx + dx * k;
        p[1] = cy + dy * k;
      }
    }
    const [x, y] = samples[0],
      [u, v] = samples.at(-1);
    const link = { route, x, y, u, v, alpha, samples, head, tail };
    const [px, py] = curvePoint(link, head);
    const path = new Path2D();
    path.moveTo(...curvePoint(link, tail));
    for (let i = Math.floor((samples.length - 1) * tail) + 1; i <= (samples.length - 1) * head; i++) {
      path.lineTo(samples[i][0], samples[i][1]);
    }
    path.lineTo(px, py);
    link.path = path;
    visibleLinks.push(link);
    const depth = 0.6 + 0.4 * Math.sqrt(Math.max(0, Math.min(visibleDepth(a), visibleDepth(b))));
    let opacity =
      alpha * (highlighted ? (hot ? 1 : 0.16) : manual ? 1 : inspection ? 0.32 : route.alpha * depth);
    if (constellation && !route.scene && !hot && !manual) opacity *= 0.79;
    if (route.scene) opacity *= ease((route.scene.end - animationTime) / 930);
    ctx.globalAlpha = opacity;
    ctx.lineWidth = size * (hot ? 4 : 2.68) * route.weight;
    ctx.strokeStyle = "#ffffffc5";
    ctx.stroke(path);
    ctx.lineWidth = size * (hot ? 1.82 : 1.08 * route.weight * depth);
    ctx.globalAlpha = opacity * (hot ? 1 : 0.77);
    ctx.strokeStyle = hot ? "#104f76" : route.joint ? "#1d678d" : route.color;
    if (route.scene || (manual && route.joint)) {
      ctx.globalAlpha = opacity * 0.97;
      ctx.strokeStyle = hot ? "#a3540e" : "#c48236";
      ctx.lineWidth = (hot ? 2.12 : 1.55) * Math.max(0.91, size) * route.weight;
    } else if (route.joint) ctx.setLineDash([4 * size, 3 * size]);
    ctx.stroke(path);
    ctx.setLineDash([]);
    const arrival = age - duration;
    if (arrival < 240 && !manual && !reducedMotion.matches) {
      const start = Math.max(0, head - 0.23);
      const [tx, ty] = curvePoint(link, start);
      const trail = ctx.createLinearGradient(tx, ty, px, py);
      trail.addColorStop(0, route.scene ? "#e3973900" : "#0a978c00");
      trail.addColorStop(1, route.scene ? "#da8821" : "#009480");
      ctx.globalAlpha = opacity * (1 - ease(arrival / 240));
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      for (let j = 1; j <= 12; j++) ctx.lineTo(...curvePoint(link, start + ((head - start) * j) / 12));
      ctx.strokeStyle = trail;
      ctx.lineWidth = size * 2.04;
      ctx.stroke();
      ctx.shadowColor = route.scene ? "#f7ae47" : "#53b768";
      ctx.shadowBlur = 8;
      dot(px, py, 3 * size, route.scene ? "#e99124" : "#2aaa45");
      dot(px, py, 1.56 * size, "#fff");
      ctx.shadowBlur = 0;
    }
    if (
      route.echo &&
      !manual &&
      !reducedMotion.matches &&
      arrival > route.echo &&
      arrival < route.echo + route.echoSpan
    ) {
      const t = (arrival - route.echo) / route.echoSpan;
      const [hx, hy] = curvePoint(link, t);
      ctx.globalAlpha = opacity * Math.sin(Math.PI * t);
      dot(hx, hy, size * 5.8, route.scene ? "#f6a42a52" : "#0ec1b136");
      dot(hx, hy, size * 2.68, route.color);
      dot(hx, hy, size * 1.57, "#fff");
    }
    if (route.scene) return;
    beacon(a, opacity * (1 - ease(tail * 6)), age, hot, size * route.weight);
    beacon(
      b,
      opacity * (manual ? 1 : ease((arrival + 185) / 320)),
      Math.max(0, arrival),
      hot,
      size * route.weight,
    );
  }
  // A few quiet glints on populated cells hint at other areas while the main arc travels.
  const sparks = populated.filter((_, i) => i % 6 === 0);
  function drawGlints(size) {
    if (opening || reducedMotion.matches || hovered || highlighted) return;
    for (let i = 0; i < sparks.length; i++) {
      const t = (animationTime / (5600 + (i % 7) * 530) + i * 0.618034) % 1;
      if (t > 0.18) continue;
      const [x, y, z] = project(sparks[i].center);
      if (z < 0.2) continue;
      const strength = Math.sin((Math.PI * t) / 0.18);
      ctx.globalAlpha = strength * ease((z - 0.2) / 0.4) * 0.58;
      dot(x, y, size * 4.4 * strength, "#43b8ad38");
      dot(x, y, size * (1 + strength * 0.85), "#19877f");
    }
    ctx.globalAlpha = 1;
  }
  function traceLinks() {
    const size = clamp(radius / 260, 0.72, 1.16);
    visibleLinks = [];
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    drawGlints(size);
    for (const r of routes) if (!inspection?.includes(r)) trace(r, size, false);
    if (inspection)
      for (const r of inspection) {
        trace(r, size, true);
        const c = r.a === hovered ? r.b : r.a;
        const edge = new Path2D();
        pathTo(c, edge, geo.geoPath(projection, edge));
        ctx.save();
        ctx.globalAlpha = 1;
        ctx.fillStyle = r.joint ? "#edaa3738" : "#0b9b8536";
        ctx.fill(edge);
        ctx.strokeStyle = r.joint ? "#be721c" : "#06776c";
        ctx.lineWidth = 1.45;
        ctx.stroke(edge);
        ctx.restore();
      }
    paintNearby(size);
    paintScene(size);
    if (auto && !auto.scene && !highlighted && !hovered && !paused) {
      const age = animationTime - auto.start;
      beacon(auto.cell, ease(age / 410) * ease((auto.end - animationTime) / 480), age, true, size);
    }
    ctx.restore();
  }

  function linkAt(x, y, touch = false) {
    ctx.save();
    ctx.lineWidth = touch ? 13 : 7;
    let hit = null;
    for (const link of visibleLinks) {
      if (link.alpha < 0.28 || link.head < 0.1) continue;
      if (
        Math.min(Math.hypot(link.x - x, link.y - y), Math.hypot(link.u - x, link.v - y)) < (touch ? 10 : 7)
      ) {
        hit = null;
        break;
      }
      if (ctx.isPointInStroke(link.path, x * pixelRatio, y * pixelRatio)) hit = link.route;
    }
    ctx.restore();
    return hit;
  }
  function pairName(route) {
    const label = (cell) => points.get(cell.id) || coordinates(cell);
    return label(route.a) + " · " + label(route.b);
  }
  function showRelation(route) {
    card.tabIndex = -1;
    card.setAttribute("role", "tooltip");
    if (route.scene) {
      const g = route.scene;
      cardKey = g.key;
      card.className = "grid-card manual relation studyScene";
      card.replaceChildren(el("b", null, g.title), el("span", null, studyInfo(g)));
      card.dataset.mode = "link";
      card.removeAttribute("data-grid");
      card.setAttribute("aria-label", "数据关联");
      const [x, y] = scenePosition(g, card.offsetWidth, card.offsetHeight);
      card.style.left = x + "px";
      card.style.top = y + "px";
      card.setAttribute("aria-hidden", "false");
      card.classList.add("visible");
      return;
    }
    const group = route.joint && grouped.get(groupKey(route.joint.row));
    const title = group ? groupTitle(route.joint.row).slice(0, 78) : pairName(route);
    if (cardKey !== title) {
      cardKey = title;
      card.className = "grid-card manual relation";
      const hn = route.common.filter(owned).length;
      card.replaceChildren(
        el("b", null, title),
        el(
          "span",
          null,
          group
            ? group.length + " 份数据 · " + footprints(group).length + " 个覆盖网格"
            : "两地共有 " + route.common.length + " 种数据集" + (hn ? " · 海纳数据枢纽 " + hn + " 种" : ""),
        ),
      );
      card.dataset.mode = "link";
      card.removeAttribute("data-grid");
      card.setAttribute("aria-label", "数据关联");
      card.setAttribute("aria-hidden", "false");
    }
    card.setAttribute("aria-hidden", "false");
    const { x, y } = hoverPoint;
    card.style.left = clamp(x - card.offsetWidth / 2, 8, width - card.offsetWidth - 8) + "px";
    card.style.top = (y > card.offsetHeight + 16 ? y - card.offsetHeight - 12 : y + 12) + "px";
    card.classList.add("visible");
  }
  function openRelation(route) {
    if (route.scene) {
      openScene(route.scene);
      return;
    }
    if (route.joint) {
      openGroup(route.joint.row, route.joint.keys);
    } else openCatalog(pairName(route), "", route.common, null, null, [route.a, route.b]);
  }

  function camera() {
    const lon = view.lon * rad,
      lat = view.lat * rad;
    const sl = Math.sin(lon),
      cl = Math.cos(lon),
      sp = Math.sin(lat),
      cp = Math.cos(lat);
    normal = { sl, cl, sp, cp };
    projection.translate([cx, cy]).scale(radius).rotate([-view.lon, -view.lat]);
  }
  function project([x, y, z]) {
    const inPlane = x * normal.cl + y * normal.sl;
    return [
      cx + radius * (y * normal.cl - x * normal.sl),
      cy - radius * (z * normal.cp - inPlane * normal.sp),
      inPlane * normal.cp + z * normal.sp,
    ];
  }
  function facing([x, y, z]) {
    return (x * normal.cl + y * normal.sl) * normal.cp + z * normal.sp;
  }
  function pathTo(cell, path, clippedPath) {
    if (cell.vertices.some((vertex) => facing(vertex) <= 0.001)) {
      clippedPath(cell.geometry);
      return;
    }
    const [x, y] = project(cell.vertices[0]);
    path.moveTo(x, y);
    for (let index = 1; index < cell.vertices.length; index++) {
      const [px, py] = project(cell.vertices[index]);
      path.lineTo(px, py);
    }
    path.closePath();
  }
  function resize() {
    const box = stage.getBoundingClientRect();
    width = box.width;
    height = box.height;
    const narrow = width < 470;
    pixelRatio = clamp(devicePixelRatio || 1, 1.5, 2);
    atlas.width = Math.round(width * pixelRatio);
    atlas.height = Math.round(height * pixelRatio);
    card.style.left = "0px";
    card.style.top = "0px";
    cx = width * 0.5;
    cy = height * 0.5;
    radius = Math.max(10, Math.min(width * (narrow ? 0.479 : 0.481), height * 0.481));
    camera();
    clearHover();
    if (auto) auto.labelOffset = null;
    queue();
  }
  // The relief and H3 use the same orthographic camera. No projected frame is reused across longitudes.
  const revealTime = 4470;
  let pendingPointer = null,
    opening = !paused,
    openingAge = 0,
    relief = null,
    photo = document.createElement("canvas");
  const under = document.createElement("canvas");
  under.setAttribute("aria-hidden", "true");
  under.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
  atlas.before(under);
  function makeGlobe(img) {
    const gl = under.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      powerPreference: "low-power",
    });
    if (!gl) throw Error("Canvas fallback");
    function compile(type, s) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, s);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
      return shader;
    }
    const prog = gl.createProgram();
    gl.attachShader(
      prog,
      compile(
        gl.VERTEX_SHADER,
        `#version 300 es
 void main(){gl_Position=vec4(float((gl_VertexID<<1)&2)*2.-1.,float(gl_VertexID&2)*2.-1.,0.,1.);}`,
      ),
    );
    gl.attachShader(
      prog,
      compile(
        gl.FRAGMENT_SHADER,
        `#version 300 es
 precision highp float;
 uniform vec3 disc;
 uniform vec3 cam;
 uniform sampler2D atlasTex,surfaceTex,cloudTex;
 out vec4 color;
 void main(){
   vec2 p=(gl_FragCoord.xy-disc.xy)/disc.z;
   float r=length(p);
   if (r>1.+.5/disc.z) discard;
   float z=sqrt(max(0.,1.-r*r));
   vec3 N=vec3(p,z);
   float sp=sin(cam.y),cp=cos(cam.y);
   float lo=cam.x+atan(p.x,cp*z-sp*p.y);
   float la=asin(clamp(p.y*cp+z*sp,-1.,1.));
   vec2 uv=vec2(.5+lo/6.2831853,.5-la/3.14159265);
   float lod=max(.05,log2(float(textureSize(atlasTex,0).y)/(3.14159265*disc.z))-.42);
   lod+=.64*log2(1./max(z,.08));
   vec3 day=textureLod(surfaceTex,uv,lod).rgb;
   vec3 tex=textureLod(atlasTex,uv,lod+1.15).rgb;
   vec3 mean=textureLod(atlasTex,uv,lod+3.55).rgb;
   float ridge=dot(tex-mean,vec3(.25,.57,.18));
   float sea=smoothstep(.048,.215,day.b-day.r);
   vec3 L=normalize(vec3(.60,.74,.79));
   float mu=dot(N,L);
   float lit=smoothstep(-.45,.99,mu);
   float landLight=dot(day,vec3(.26,.62,.12));
   vec3 rock=mix(day,vec3(landLight),.155);
   rock=rock*vec3(.945,1.075,1.035)+vec3(.016,.032,.052)+ridge*.69;
   float shelf=smoothstep(.29,.605,tex.r);
   vec3 water=mix(vec3(.014,.095,.235),vec3(.055,.383,.55),shelf)+ridge*.35;
   float shine=pow(max(dot(N,normalize(L+vec3(0.,0.,1.))),0.),28.);
   water+=shine*vec3(.24,.32,.33);
   vec3 earth=mix(rock,water,sea);
   float alt=1.004;
   float zc=sqrt(alt*alt-r*r);
   vec2 cloudUV=vec2(.5+(cam.x+atan(p.x,cp*zc-sp*p.y))/6.2831853,.5-asin(clamp((p.y*cp+zc*sp)/alt,-1.,1.))/3.14159265);
   float cloud=textureLod(cloudTex,cloudUV,lod).r;
   float shade=textureLod(cloudTex,uv+vec2(.0009,-.0013),lod+.3).r;
   earth*=1.-.33*shade;
   earth=mix(earth,vec3(.975,.993,1.),smoothstep(.105,.96,cloud)*.91);
   earth*=.39+.71*pow(lit,.7);
   earth+=vec3(.023,.054,.112)*(1.-lit);
   float air=pow(1.-z,2.);
   earth=mix(earth,vec3(.2,.587,.888),air*(.46+.42*lit));
   earth=mix(earth,vec3(.85,.967,1.),pow(1.-z,6.)*(.36+.68*lit));
   earth+=vec3(.034,.069,.097)*pow(lit,2.);
   color=vec4(earth,clamp((1.-r)*disc.z+.5,0.,1.));
 }`,
      ),
    );
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    for (const [unit, image, name] of [
      [0, img, "atlasTex"],
      [1, img, "surfaceTex"],
      [2, clouds, "cloudTex"],
    ]) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.uniform1i(gl.getUniformLocation(prog, name), unit);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    const loc = gl.getUniformLocation(prog, "disc"),
      cam = gl.getUniformLocation(prog, "cam");
    return function (t) {
      if (under.width !== atlas.width || under.height !== atlas.height) {
        under.width = atlas.width;
        under.height = atlas.height;
      }
      gl.viewport(0, 0, under.width, under.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform3f(loc, under.width * 0.5, under.height * 0.5, radius * pixelRatio);
      gl.uniform3f(cam, view.lon * rad, view.lat * rad, t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
  }
  let globeFrame = null;
  function software(img) {
    const c = document.createElement("canvas"),
      w = (c.width = 2880),
      h = (c.height = 1440);
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0, w, h);
    const pixels = g.getImageData(0, 0, w, h).data;
    return {
      w,
      h,
      pixels,
      render(t) {
        const n = Math.round(Math.min(960, 2 * radius * pixelRatio));
        if (!globeFrame || globeFrame.n !== n || globeFrame.lat !== view.lat) globeFrame = surface(n);
        const f = globeFrame;
        const { uv, row, light, haze, rgba, map } = f,
          out = rgba.data;
        const shift = (((view.lon + 360) % 360) / 360) * w;
        for (let k = 0, i = 0; k < uv.length; k++, i += 4) {
          const l = light[k];
          if (!l) continue;
          let u = uv[k] + shift;
          if (u >= w) u -= w;
          const x = u | 0,
            mix = u - x;
          const a = (row[k] + x) * 4,
            b = x === w - 1 ? a + 4 - w * 4 : a + 4;
          const r = pixels[a] + (pixels[b] - pixels[a]) * mix;
          const g = pixels[a + 1] + (pixels[b + 1] - pixels[a + 1]) * mix;
          const blue = pixels[a + 2] + (pixels[b + 2] - pixels[a + 2]) * mix;
          const air = haze[k],
            sea = clamp((blue - r - 10) / 45, 0, 1);
          out[i] =
            (r - 11 * sea) * l * (1 - t) + (0.26 * r + 186 - 19 * sea) * t * (0.8 + 0.2 * l) + air * 82;
          out[i + 1] = (g + 3) * l * (1 - t) + (0.26 * g + 191 - 9 * sea) * t * (0.8 + 0.2 * l) + air * 90;
          out[i + 2] = (blue + 8) * l * (1 - t) + (0.26 * blue + 190) * t * (0.8 + 0.2 * l) + air * 99;
        }
        map.putImageData(rgba, 0, 0);
        ctx.drawImage(map.canvas, cx - radius, cy - radius, 2 * radius, 2 * radius);
      },
    };
  }
  function surface(n) {
    // Invert an orthographic camera once. Only the longitude changes during the reveal.
    const world = document.createElement("canvas");
    world.width = world.height = n;
    const map = world.getContext("2d");
    const rgba = map.createImageData(n, n);
    const uv = new Float32Array(n * n),
      row = new Uint32Array(n * n);
    const light = new Float32Array(n * n),
      haze = new Float32Array(n * n);
    const { w, h } = relief;
    const sp = Math.sin(view.lat * rad),
      cp = Math.cos(view.lat * rad);
    const half = n / 2;
    for (let i = 0, k = 0; i < n; i++) {
      const y = (half - i - 0.5) / half;
      for (let j = 0; j < n; j++, k++) {
        const x = (j + 0.5 - half) / half,
          zz = 1 - x * x - y * y;
        if (zz < 0) continue;
        const z = Math.sqrt(zz);
        const u = Math.atan2(x, z * cp - y * sp);
        const v = Math.asin(clamp(y * cp + z * sp, -1, 1));
        uv[k] = (u / (2 * Math.PI) + 0.5) * w;
        row[k] = Math.min(h - 1, Math.floor((0.5 - v / Math.PI) * h)) * w;
        const sun = 0.46 * x + 0.68 * y + 0.57 * z;
        light[k] = 0.74 + 0.28 * ease((sun + 0.42) / 1.26);
        haze[k] = Math.pow(1 - z, 3) * (0.27 + 0.72 * ease((sun + 0.24) / 0.93));
        rgba.data[k * 4 + 3] = 255;
      }
    }
    return { n, map, rgba, uv, row, light, haze, lat: view.lat };
  }
  function loadGlobe() {
    try {
      relief = { render: makeGlobe(photo) };
      under.hidden = false;
    } catch {
      under.hidden = true;
      relief = software(photo);
    }
    queue();
  }
  under.onwebglcontextlost = (e) => {
    e.preventDefault();
    under.hidden = true;
    relief = software(photo);
    queue();
  };
  under.onwebglcontextrestored = loadGlobe;
  const clouds = document.createElement("canvas");
  clouds.width = clouds.height = 1;
  const fallback = () => {
    relief = {
      render() {
        ctx.fillStyle = "#d4edf5";
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = "#eff6f3";
        const path = new Path2D();
        geo.geoPath(projection, path)(land);
        ctx.fill(path);
      },
    };
    finishOpening();
    queue();
  };
  // Reuse the Natural Earth II TMS imagery shipped with Cesium. Row zero is south.
  const tiles = photo;
  tiles.width = 2048;
  tiles.height = 1024;
  const base = import.meta.env.DEV ? "/node_modules/cesium/Build/Cesium" : "/cesium";
  Promise.all(Array.from({ length: 32 }, async (_, index) => {
    const x = index % 8, y = Math.floor(index / 8);
    const image = new Image();
    image.src = base + "/Assets/Textures/NaturalEarthII/2/" + x + "/" + y + ".jpg";
    await image.decode();
    tiles.getContext("2d").drawImage(image, x * 256, (3 - y) * 256);
  })).then(() => {
    if (signal.aborted) return;
    loadGlobe();
  }).catch(() => {
    if (!signal.aborted) fallback();
  });
  function finishOpening() {
    opening = false;
    pendingPointer = null;
  }
  $("#replay").onclick = () => {
    closeGrid();
    question.value = "";
    question.style.removeProperty("--lines");
    erase.hidden = true;
    scope = null;
    scopeButton.hidden = true;
    evidence.hidden = true;
    clearTimeout(debounceId);
    flight = null;
    returnView = null;
    active = null;
    matchButton.hidden = true;
    tips.hidden = true;
    clearHover();
    resetViewLinks();
    paused = false;
    lastDraw = 0;
    animationTime = 0;
    lastChina = -1e6;
    historyKeys.length = recent.length = lastLabels.length = 0;
    firstStory = true;
    nextBirth = nextLabel = 0;
    opening = true;
    openingAge = 0;
    pendingPointer = null;
    visibleLinks = [];
    nextStory = 0;
    Object.assign(view, initial);
    queue();
  };
  // Restore the original sweep from the illuminated limb. The front and the
  // following data layer share a single rotating H3 geometry.
  const shell = document.createElement("canvas"),
    neutral = shell.getContext("2d");
  function draw() {
    const allTiles = network?.shell && active?.marks?.size === 0;
    camera();
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const t = opening ? openingAge : 8000;
    const tGrid = clamp((t - 920) / 2100, 0, 1);
    const sweep = clamp((t - 1820) / 2530, 0, 1);
    const tData = sweep + 0.032 * Math.sin(2 * Math.PI * sweep);
    const live = tData >= 1;
    const zoom = 1 + (width < 470 ? 0.025 : 0.043) * (1 - ease(t / 4350));
    const transform = zoom === 1 ? "" : "scale(" + zoom + ")";
    if (atlas.style.transform !== transform) {
      atlas.style.transform = transform;
      under.style.transform = transform;
    }
    under.style.visibility = live ? "hidden" : "visible";
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();
    if (relief && !live) relief.render(0);
    const sx = cx + radius * 0.6,
      sy = cy - radius * 0.8;
    function front(g, phase, stops) {
      const begin = phase * 2.95 - 0.78;
      const grad = g.createRadialGradient(sx, sy, 0, sx, sy, 3.2 * radius);
      for (const [d, color] of stops) grad.addColorStop(clamp((begin + d) / 3.2, 0, 1), color);
      return grad;
    }
    if (tGrid > 0) {
      const mesh = new Path2D(),
        stroke = geo.geoPath(projection, mesh);
      const tiles = palette.map(() => new Path2D()),
        edges = tiles.map((p) => geo.geoPath(projection, p));
      const weight = clamp(radius / 320, 0.74, 1.17);
      for (const c of byId.values()) {
        if (facing(c.center) < -0.099) continue;
        pathTo(c, mesh, stroke);
        if (c.band >= 0 && tData > 0) pathTo(c, tiles[c.band], edges[c.band]);
      }
      if (!live) {
        ctx.fillStyle = front(ctx, tGrid, [
          [0, "#0e426da6"],
          [0.25, "#0754778a"],
          [0.53, "#09567646"],
          [0.77, "#0d355000"],
        ]);
        ctx.fillRect(0, 0, width, height);
        ctx.strokeStyle = front(ctx, tGrid, [
          [0, "#b0ebf688"],
          [0.22, "#bbf4fbaa"],
          [0.46, "#f4ffffeb"],
          [0.74, "#dcffff00"],
        ]);
        ctx.lineWidth = 0.78 * weight;
        ctx.stroke(mesh);
      }
      if (tData > 0) {
        if (shell.width !== atlas.width || shell.height !== atlas.height) {
          shell.width = atlas.width;
          shell.height = atlas.height;
        }
        const g = live ? ctx : neutral;
        // Reuse the globe's orthographic camera for coast and H3. The land wash
        // is under the data; the hairline sits above it and below the study arcs.
        const coastline = new Path2D();
        geo.geoPath(projection, coastline)(land);
        g.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        const tint = g.createRadialGradient(cx + radius * 0.32, cy - radius * 0.46, 0, cx, cy, radius);
        tint.addColorStop(0, "#fdfefe");
        tint.addColorStop(0.52, "#f4f9fb");
        tint.addColorStop(0.82, "#e6f1f6");
        tint.addColorStop(0.97, "#cee2ed");
        tint.addColorStop(1, "#c5dfed");
        g.fillStyle = tint;
        g.fillRect(0, 0, width, height);
        const soft = g.createLinearGradient(
          cx + radius * 0.5,
          cy - radius,
          cx - radius * 0.67,
          cy + radius * 0.95,
        );
        soft.addColorStop(0.03, "#ffffff90");
        soft.addColorStop(0.51, "#f2faff00");
        soft.addColorStop(1, "#135b8116");
        g.fillStyle = soft;
        g.fillRect(0, 0, width, height);
        g.fillStyle = "#a5adb92b";
        g.fill(coastline);
        g.strokeStyle = "#3769933d";
        g.lineWidth = 0.54 * weight;
        g.stroke(mesh);
        g.globalAlpha = active && !allTiles ? 0.18 : 0.94;
        for (const [i, p] of tiles.entries()) {
          g.fillStyle = palette[i];
          g.fill(p);
        }
        g.globalAlpha = 1;
        if (!active) {
          g.strokeStyle = "#ffffffba";
          g.lineWidth = 0.8 * weight;
          for (const p of tiles) g.stroke(p);
        }
        if (active) {
          const lit = new Path2D(),
            edge = geo.geoPath(projection, lit);
          const pending = new Path2D(),
            mutedEdge = geo.geoPath(projection, pending);
          for (const c of active.marks.keys())
            if (facing(c.center) > -0.1) {
              if (active.uncertainCells?.has(c)) pathTo(c, pending, mutedEdge);
              else pathTo(c, lit, edge);
            }
          const intensity = active.settle == null ? 1 : 0.48 + 0.52 * ease(active.settle / 260);
          if (active.uncertainCells?.size) {
            g.globalAlpha = intensity;
            g.fillStyle = "#507a9296";
            g.fill(pending);
            g.strokeStyle = "#ffffffdc";
            g.lineWidth = 0.9;
            g.stroke(pending);
          }
          g.fillStyle = "#087376";
          g.globalAlpha = intensity * (flight ? 0.55 + 0.4 * ease(flight.age / flight.duration) : 0.94);
          g.fill(lit);
          g.globalAlpha = 1;
          g.strokeStyle = "#f0fffddd";
          g.lineWidth = 1;
          g.stroke(lit);
        }
        g.save();
        g.lineJoin = g.lineCap = "round";
        g.strokeStyle = "rgba(255,255,255,.46)";
        g.lineWidth = 1.83 * weight;
        g.stroke(coastline);
        g.strokeStyle = "rgba(63,95,118,.61)";
        g.lineWidth = Math.max(0.78, 0.86 * weight);
        g.stroke(coastline);
        g.restore();
        const air = g.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius);
        air.addColorStop(0, "#a5cce400");
        air.addColorStop(0.77, "#a5cce413");
        air.addColorStop(1, "#e3f8ffac");
        g.fillStyle = air;
        g.fillRect(0, 0, width, height);
        if (!live) {
          g.globalCompositeOperation = "destination-in";
          g.fillStyle = front(g, tData, [
            [0, "#ffffffff"],
            [0.18, "#ffffffdf"],
            [0.42, "#ffffff88"],
            [0.73, "#ffffff00"],
          ]);
          g.fillRect(0, 0, width, height);
          g.globalCompositeOperation = "source-over";
          ctx.drawImage(shell, 0, 0, width, height);
        }
      }
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, radius - 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = live ? "#eefeffa6" : "#ecfcff95";
    ctx.lineWidth = 1.1;
    ctx.stroke();
    if (opening) return;
    if (!active) traceLinks();
    else {
      visibleLinks = [];

      if (!drag) paintPreview();
    }
    placeMatch();
    if (selectedGrid && visibleDepth(selectedGrid) > 0) drawMarker(selectedGrid);
    if (hovered) drawMarker(hovered);
  }
  function drawMarker(cell) {
    const path = new Path2D();
    pathTo(cell, path, geo.geoPath(projection, path));
    ctx.strokeStyle = "#fdfefe";
    ctx.lineWidth = 3;
    ctx.stroke(path);
    ctx.strokeStyle = "#114186";
    ctx.lineWidth = 1.35;
    ctx.stroke(path);
  }
  function coordinates(cell) {
    return (
      Math.abs(cell.lat).toFixed(2) +
      "°" +
      (cell.lat >= 0 ? "N" : "S") +
      "　" +
      Math.abs(cell.lon).toFixed(2) +
      "°" +
      (cell.lon >= 0 ? "E" : "W")
    );
  }
  function nameOf(cell) {
    return points.get(cell.id) || "网格概览";
  }
  function cardContent(cell, isHover) {
    card.classList.remove("relation");
    card.classList.toggle("studyScene", !!(!isHover && auto?.scene));
    card.setAttribute("aria-label", isHover ? "网格概览" : auto?.scene?.title || "查看关联数据");
    card.tabIndex = isHover ? -1 : 0;
    card.setAttribute("role", isHover ? "tooltip" : "button");
    const key = (network ? "net" : "home") + cell.id + (isHover ? ":hover" : ":auto" + auto.start);
    if (key === cardKey) return;
    cardKey = key;
    if (!isHover) report(null);
    if (network && !network.catalog && isHover && network.items.some((r) => r.cells.includes(cell))) {
      const hits = network.items.filter((r) => r.cells.includes(cell));
      card.replaceChildren(
        el("b", null, hits.length ? hits.length + " 份关联数据" : "暂无关联数据"),
        el("div", "grid-coordinate", coordinates(cell)),
      );
      if (hits.length)
        card.append(el("div", "story", captionOf(hits[0]).slice(0, 90) + (hits.length > 1 ? " 等" : "")));
    } else if (isHover) {
      const name = points.get(cell.id);
      card.replaceChildren();
      if (name) card.append(el("div", "card-heading", name));
      card.append(el("div", "grid-coordinate", coordinates(cell)));
      card.append(el("div", "atlas-count", describeCount(cell)));
      const count = coverage.values.get(cell.id);
      if (count > 0 && coverage.revision) {
        const host = el("div", "atlas-members");
        card.append(host);
        report({ host, id: cell.id, point: at(cell), revision: coverage.revision, count });
      } else report(null);
      const related = [constellation, nearby].find((g) => g?.nodes.includes(cell));
      if (related) {
        card.append(el("div", "cellGroup", related.title));
      }
    } else {
      if (auto.scene) {
        const g = auto.scene;
        const line = el("div", "auto-line");
        line.append(el("span", null, g.title));
        card.replaceChildren(line, el("div", "story", studyInfo(g)));
        if (g.carry) card.append(el("div", "change", "共用 19 份 · 新增 PhenoCam 影像"));
      } else {
        const place = auto.pair ? pairName(auto.pair) : points.get(cell.id) || coordinates(cell);
        const line = el("div", "auto-line");
        const id = auto.topic,
          local = owned(id);
        const brief = auto.study != null ? briefs[id + ":" + snapshot.links[id][0][2]] : null;
        const subject = id === 261 ? "中国年度土地覆盖" : topics.get(id);
        const title = auto.pair
          ? place
          : local && subject
            ? id === 261
              ? subject
              : place + " · " + subject
            : place;
        line.append(el("span", null, title));
        if (!local && !auto.pair && !subject && !brief) line.append(el("strong", null, describeCount(cell)));
        card.replaceChildren(line);
        if (auto.pair)
          card.append(
            el(
              "div",
              "story",
              "共有 " + auto.pair.common.length + " 种数据集" + (subject ? " · " + subject : ""),
            ),
          );
        else if (local)
          card.append(
            el("div", "story warehouse", ["海纳数据枢纽", spanLabel(id)].filter(Boolean).join("　")),
          );
        else if (subject) card.append(el("div", "story", subject));
        if (brief && auto.expanded) card.append(el("div", "study", brief));
      }
    }
    card.classList.toggle("manual", isHover);
    card.classList.toggle("auto", !isHover);
    card.dataset.grid = cell.id;
    card.dataset.mode = isHover ? "hover" : "auto";
  }
  // Pick a clear quadrant once, then carry the label with the rotating origin.
  function labelOffset(group, w, h) {
    const [x, y] = project(group.cell.center);
    const samples = routes.flatMap((link) => link.arc.filter((_, i) => i % 3 === 0).map(project));
    const candidates = [
      [-w / 2, -h - 19],
      [-w / 2, 18],
      [16, -h - 9],
      [-w - 16, -h - 9],
      [16, 9],
      [-w - 16, 9],
      [20, -h / 2],
      [-w - 20, -h / 2],
    ];
    let best,
      bestCost = Infinity;
    for (const [dx, dy] of candidates) {
      const left = clamp(x + dx, 8, width - w - 8),
        top = clamp(y + dy, 8, height - h - 8);
      let cost = Math.abs(left - x - dx) + Math.abs(top - y - dy);
      for (const [u, v] of samples) {
        if (u > left - 6 && u < left + w + 6 && v > top - 6 && v < top + h + 6) cost += 15;
      }
      if (cost < bestCost) {
        bestCost = cost;
        best = [dx, dy];
      }
    }
    return best;
  }
  function showCard(cell, isHover) {
    cardContent(cell, isHover);
    const [x, y] = project(cell.center);
    const w = card.offsetWidth,
      h = card.offsetHeight;
    if (!isHover && auto.scene) {
      const [left, top] = scenePosition(auto.scene, w, h);
      card.style.left = left + "px";
      card.style.top = top + "px";
      card.setAttribute("aria-hidden", "false");
      card.classList.add("visible");
      return;
    }
    if (!isHover && width < 470) {
      card.style.left = (width - w) / 2 + "px";
      card.style.top =
        Math.min(
          height - h + Math.min(64, Math.max(0, innerHeight - stage.getBoundingClientRect().bottom - 12)),
          cy + radius * 0.81,
        ) + "px";
      card.setAttribute("aria-hidden", "false");
      card.classList.add("visible");
      return;
    }
    const [dx, dy] = isHover
      ? [x + 14 + w < width - 9 ? 14 : -14 - w, -h / 2]
      : (auto.labelOffset ??= labelOffset(auto, w, h));
    card.style.left = clamp(x + dx, 8, width - w - 8) + "px";
    card.style.top = clamp(y + dy, 8, height - h - 8) + "px";
    card.setAttribute("aria-hidden", "false");
    card.classList.add("visible");
  }
  function hideCard() {
    if (card.classList.contains("manual")) {
      report(null);
      cardKey = "";
    }
    card.tabIndex = -1;
    onStory = false;
    card.classList.remove("visible");
    card.setAttribute("aria-hidden", "true");
  }
  function canRotate() {
    return !selectedGrid && !onStory && !active && !flight && !paused && !drag && !hoverPoint && !document.hidden;
  }
  function clearHover() {
    if (!hoverPoint && !hovered && !highlighted && !inspection) return;
    highlighted = null;
    inspection = null;
    atlas.classList.remove("on-link");
    hoverPoint = null;
    hovered = null;
    if (!auto) hideCard();
    queue();
  }
  function resetViewLinks() {
    nearby = null;
    nearbyDue = 0;
    constellation = null;
    nextStory = animationTime;
    nextBirth = 0;
    routes = [];
    inspection = auto = null;
    hideCard();
  }
  function step(now) {
    if (away) {
      frame = null;
      return;
    }
    frame = 0;
    if (!width) return;
    if (!relief) {
      camera();
      return;
    }
    const spinning = canRotate();
    if (spinning && lastDraw && now - lastDraw < 1000 / 45) {
      queue();
      return;
    }
    const elapsed = Math.max(0, Math.min(90, now - (lastDraw || now)));
    if (opening) {
      openingAge += elapsed;
      if (openingAge >= revealTime) {
        const pointer = pendingPointer;
        finishOpening();
        if (pointer) {
          const p = pointFor(pointer);
          if (cellAt(p.x, p.y)) {
            hoverPoint = p;
            hoverIntent = now + 180;
          }
        }
      }
    }
    if (spinning) {
      animationTime += elapsed;
      view.lon = wrap(view.lon + (slowRotation * elapsed) / 1000);
    }
    if (flight) {
      flight.age += elapsed;
      const t = reducedMotion.matches ? 1 : ease(flight.age / flight.duration);
      view.lon = wrap(flight.lon + flight.delta * t);
      view.lat = flight.lat + (flight.endLat - flight.lat) * t;
      if (t === 1) flight = null;
    }
    if (active?.settle != null) {
      active.settle += elapsed;
      if (active.settle >= 260 || reducedMotion.matches) delete active.settle;
    }
    lastDraw = now;
    camera();
    if (!active && !flight && !opening && !drag && (!routes.length || spinning)) refreshRoutes();
    if (hoverPoint && now >= hoverIntent && !drag && !hovered && !highlighted) {
      highlighted = linkAt(hoverPoint.x, hoverPoint.y);
      if (!highlighted) {
        hovered = cellAt(hoverPoint.x, hoverPoint.y);
        if (hovered && !active) inspection = inspectCell(hovered);
      }
    }
    if (highlighted || hovered) {
      if (auto?.scene) auto.scene.shown = false;
      auto = null;
    }
    if (highlighted) showRelation(highlighted);
    else if (hovered) showCard(hovered, true);
    else if (spinning && !opening) {
      updateLabel();
      if (auto) showCard(auto.cell, false);
    }
    draw();
    if (
      flight ||
      active?.settle != null ||
      opening ||
      spinning ||
      (hoverPoint && !hovered && !highlighted && !drag)
    )
      queue();
  }
  function queue() {
    if (!away && !frame && !document.hidden) frame = requestAnimationFrame(step);
  }
  function cellAt(x, y) {
    if (!radius || Math.hypot(x - cx, y - cy) > radius - 0.75) return null;
    const [lon, lat] = projection.invert([x, y]);
    return byId.get(h3.latLngToCell(lat, lon, resolution)) || null;
  }
  function pointFor(event) {
    const box = atlas.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) * width) / box.width,
      y: ((event.clientY - box.top) * height) / box.height,
    };
  }
  function updateMotion() {
    if (paused && opening) finishOpening();
    if (paused && auto) {
      auto = null;
      hideCard();
    }
    if (reducedMotion.matches) {
      constellation = null;
      nearby = null;
    }
    lastDraw = 0;
    queue();
  }
  atlas.addEventListener("pointermove", (event) => {
    if (opening) {
      if (openingAge > 3700 && event.pointerType !== "touch")
        pendingPointer = { clientX: event.clientX, clientY: event.clientY };
      return;
    }
    const point = pointFor(event);
    const over = Math.hypot(point.x - cx, point.y - cy) < radius - 2;
    atlas.classList.toggle("on-globe", over);
    if (drag && event.pointerId === drag.id) {
      flight = null;
      const dx = point.x - drag.x,
        dy = point.y - drag.y;
      if (Math.hypot(dx, dy) < 5 && !drag.moved) return;
      drag.moved = true;
      atlas.classList.add("dragging");
      clearHover();
      resetViewLinks();
      view.lon = wrap(drag.lon - (dx * 62) / radius);
      if (event.pointerType !== "touch") view.lat = clamp(drag.lat + (dy * 62) / radius, -78, 78);
      queue();
      return;
    }
    if (flight) return;
    const link = linkAt(point.x, point.y);
    atlas.classList.toggle("on-link", !!link);
    if (event.pointerType === "touch" || (!over && !link)) {
      clearHover();
      return;
    }
    if (hoverPoint && Math.hypot(hoverPoint.x - point.x, hoverPoint.y - point.y) <= 2 && link === highlighted)
      return;
    if (link && link === highlighted) return;
    if (hovered && !link && cellAt(point.x, point.y) === hovered) return;
    hoverPoint = point;
    highlighted = null;
    hoverIntent = performance.now() + (link ? 120 : 260);
    hovered = null;
    if (!auto) hideCard();
    queue();
  });
  atlas.addEventListener("pointerleave", () => {
    pendingPointer = null;
    atlas.classList.remove("on-globe");
    if (!drag) clearHover();
  });
  atlas.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || drag) return;
    flight = null;
    const p = pointFor(event);
    if (opening) {
      const early = openingAge < 3480;
      finishOpening();
      camera();
      queue();
      if (early && cellAt(p.x, p.y)) {
        atlas.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, ...p, ...view, moved: false, skip: true };
        return;
      }
    }
    if (!cellAt(p.x, p.y) && !linkAt(p.x, p.y, event.pointerType === "touch")) return;
    atlas.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, ...p, ...view, moved: false };
  });
  function endDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const dragStart = drag;
    const moved = drag.moved;
    drag = null;
    atlas.classList.remove("dragging");
    if (event.type === "pointerup" && !moved && !dragStart.skip) {
      const point = dragStart;
      const link = linkAt(point.x, point.y, event.pointerType === "touch");
      const cell = cellAt(point.x, point.y);
      if (network) return;
      else if (link) openRelation(link);
      else if (cell) {
        openGrid(cell);
      }
    }
    if (moved) resetViewLinks();
    queue();
  }
  atlas.addEventListener("pointerup", endDrag);
  atlas.addEventListener("pointercancel", endDrag);
  atlas.addEventListener("lostpointercapture", endDrag);
  let currentLink = 0;
  atlas.addEventListener("keydown", (event) => {
    if (opening) {
      finishOpening();
      queue();
    }
    if (event.key === " ") {
      event.preventDefault();
      if (!event.repeat) {
        paused = !paused;
        updateMotion();
      }
      return;
    }
    if (event.key.toLowerCase() === "i" && auto) {
      event.preventDefault();
      card.click();
      return;
    }
    if (event.key.toLowerCase() === "l") {
      const links = visibleLinks.filter((link) => link.alpha > 0.28);
      if (links.length) openRelation(links[currentLink++ % links.length].route);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const cell = cellAt(cx, cy);

      if (cell) openGrid(cell);
      return;
    }
    const direction = { ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, 7], ArrowDown: [0, -7] }[
      event.key
    ];
    if (!direction) return;
    event.preventDefault();
    clearHover();
    resetViewLinks();
    paused = true;
    updateMotion();
    view.lon = wrap(view.lon + direction[0]);
    view.lat = clamp(view.lat + direction[1], -78, 78);
    queue();
  });
  reducedMotion.addEventListener(
    "change",
    (event) => {
      paused = event.matches;
      updateMotion();
    },
    { signal },
  );
  document.addEventListener(
    "visibilitychange",
    () => {
      lastDraw = 0;
      queue();
    },
    { signal },
  );
  const tooltipSize = new ResizeObserver(() => {
    if (hovered && !away) queue();
  });
  tooltipSize.observe(card);
  const observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  updateMotion();

  function el(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content) node.textContent = content;
    return node;
  }
  function at(c) {
    return c ? [c.lon, c.lat] : [view.lon, view.lat];
  }
  function publishGrid() {
    if (!selectedGrid) return;
    const cell = selectedGrid;
    const count = coverage.values.get(cell.id);
    inspect({
      entry: {
        kind: "grid", cell: cell.id, center: at(cell),
        index: count !== undefined && coverage.revision ? { revision: coverage.revision, count } : undefined,
      },
      name: points.get(cell.id) || "所选网格",
      coordinates: coordinates(cell),
      notice: coverage.notice,
      error: coverage.error,
    });
  }
  function closeGrid() {
    if (!selectedGrid) return;
    selectedGrid = null;
    inspect(null);
    queue();
  }
  function focusGrid() {
    if (!selectedGrid) return;
    clearHover();
    flight = null;
    view.lon = selectedGrid.lon;
    view.lat = selectedGrid.lat;
    camera();
    queue();
  }
  function openGrid(cell) {
    clearHover();
    resetViewLinks();
    flight = null;
    selectedGrid = cell;
    publishGrid();
    queue();
  }
  function openCatalog(title, description, ids, cell, plan, pair) {
    if (cell) return openGrid(cell);
    showStudy(
      title,
      ids.map((i) => ({ i })),
      pair?.[0],
    );
  }
  function previewData(i) {
    showStudy(pretty(i), [{ i }], membership[i]?.[0]);
  }
  function enterNetwork(g) {
    showStudy(g.title, g.items, g.items.flatMap((r) => r.cells)[0], g.row);
  }
  function showStudy(title, items, center, row) {
    const resources = items.map(({ i, title, doi }) => ({
      title: i == null ? title : titleOf(i),
      doi: i == null ? doi : snapshot.keys[i],
      haina: holdings[i]?.id,
      point: membership[i]?.length ? at(membership[i][0]) : undefined,
      area: holdings[i]?.coverage,
      period: i == null ? "" : spanLabel(i),
    }));
    enter({
      kind: "study",
      title,
      resources,
      center: at(center),
      paper: row?.[5],
      question: row?.[4],
      date: snapshot.date,
    });
  }
  function submitPrompt() {
    const q = question.value.trim();
    if (!q) return;
    readPrompt(true);
    enter({ kind: "ask", q, center: at(active?.center) });
  }
  // Start with the facing hemisphere. Hover and clicks use stable H3 keys,
  // never the story array's transient member indices.
  camera();
  const ids = [...byId.values()].sort((a, b) => facing(b.center) - facing(a.center)).map((c) => c.id);
  const index = observeAtlasCoverage(ids, (next) => {
    coverage = next;
    publishGrid();
    for (const cell of byId.values()) cell.band = atlasBand(next.values.get(cell.id));
    atlas.dataset.coverageReady = String(next.values.size);
    atlas.dataset.coverageRevision = next.revision || "";
    atlas.dataset.coverageStatus = next.error
      ? "error"
      : next.values.size === ids.length
        ? "ready"
        : "loading";
    cardKey = "";
    lastDraw = 0;
    queue();
  });
  document.addEventListener("visibilitychange", () => index.setVisible(!away && !document.hidden), {
    signal,
  });
  const checkIndex = setInterval(() => index.verify(), 90000);
  return {
    verify: index.verify,
    closeGrid,
    focusGrid,
    submit: submitPrompt,
    active(show) {
      away = !show;
      if (away) { clearHover(); closeGrid(); }
      index.setVisible(show && !document.hidden);
      if (show) {
        resize();
        lastDraw = 0;
        queue();
      }
    },
    dispose() {
      away = true;
      clearInterval(checkIndex);
      index.dispose();
      abort.abort();
      clearTimeout(debounceId);
      cancelAnimationFrame(frame);
      observer.disconnect();
      tooltipSize.disconnect();
      under.remove();
      under.onwebglcontextrestored = under.onwebglcontextlost = null;
    },
  };
}
