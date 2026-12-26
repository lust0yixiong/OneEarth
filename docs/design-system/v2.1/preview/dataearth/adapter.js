/* OneEarth V2.1 · Unified DataEarth Adapter (window.OEDataEarthAdapter)
 * Decouples the data layer from UI/rendering so the same modules run on BOTH:
 *   1) Default representative real EarthNano slice (window.OE_DE_SLICE)
 *   2) Full 65,679 DOI / 21,726 located records snapshot (#blob-full / #blob-catalog / #blob-meta / #blob-extra / #blob-qmeta)
 * No DOM mutation, no network calls, no generic keyword-template rewriting of unverified research questions.
 */
(() => {
  'use strict';

  const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const fmt = n => Number(n || 0).toLocaleString('en-US');
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));
  const clean = t => String(t || '').trim().toLowerCase().replace(/^https?:\/\/doi\.org\/|^doi:/, '');
  const doiUrl = d => 'https://doi.org/' + encodeURI(d).replaceAll('#', '%23').replaceAll('?', '%3F');
  const doiLink = d => `<a target="_blank" rel="noreferrer" href="${esc(doiUrl(d))}">${esc(d)} ↗</a>`;

  const TOPICS = ['固体地球', '大气与气候', '海洋科学', '水文与冰冻圈', '陆地生态', '遥感与测绘', '环境与人地', '未分类'];
  const ROLES = {
    primary_observation_source: '主要观测来源',
    reference_or_benchmark_source: '参照或基准',
    model_simulation_or_scenario_source: '模拟或情景',
    environmental_context_source: '环境背景',
    environmental_forcing_source: '环境强迫',
    classification_or_label_source: '分类或标签',
    spatial_temporal_framework: '时空框架',
    spatiotemporal_framework: '时空框架',
    value_input: '数值输入',
    calibration_reference: '校准参照',
    other: '其他用途'
  };
  const REASONS = [
    '无对应论文编号',
    '发布年缺失或在 2000 至 2026 年范围外',
    '研究问题和元数据未能对齐',
    '范围框缺失或存在多个研究区',
    '坐标无效或跨日期变更线',
    '研究范围跨度过大',
    '缺少完整的题名、步骤或原文证据'
  ];

  // Strict query parser: never silently drops unmapped qualifiers
  const ALIASES = [
    ['台风山竹', 'mangkhut'],
    ['有效波高', 'significant wave height'],
    ['地表温度', 'land surface temperature'],
    ['海表温度', 'sea surface temperature'],
    ['近地表气温', '气温', '温度', 'air temperature', 'surface air temperature', 'temperature'],
    ['土壤湿度', 'soil moisture'],
    ['蒸散发', 'evapotranspiration'],
    ['青藏高原', 'tibetan plateau', 'tibet'],
    ['珠江三角洲', 'pearl river delta'],
    ['多年冻土', 'permafrost'],
    ['海平面', 'sea level'],
    ['波弗特海', 'beaufort'],
    ['德国湾', 'german bight'],
    ['风暴潮', 'storm tide', 'storm surge'],
    ['阿拉斯加', 'alaska', 'alaskan'],
    ['杭州', 'hangzhou'],
    ['上海', 'shanghai'],
    ['气溶胶', 'aerosol'],
    ['波高', 'wave height'],
    ['浪高', 'wave height'],
    ['海雾', 'sea fog'],
    ['山竹', 'mangkhut'],
    ['台风', 'typhoon', 'cyclone'],
    ['飓风', 'hurricane'],
    ['florence', 'florence'],
    ['era5', 'era5'],
    ['冻土', 'permafrost'],
    ['巴罗', 'barrow'],
    ['南海', 'south china sea'],
    ['北极', 'arctic', 'beaufort'],
    ['波弗特', 'beaufort'],
    ['吕宋', 'luzon'],
    ['玛多', 'maduo'],
    ['地震', 'earthquake', 'seismic'],
    ['滑坡', 'landslide'],
    ['冰川', 'glacier'],
    ['降水量', '降水', '降雨', 'precipitation', 'rainfall'],
    ['热浪', 'heat wave', 'heatwave'],
    ['遥感', 'remote sensing'],
    ['海温', 'sea surface temperature'],
    ['土壤', 'soil'],
    ['黄河', 'yellow river'],
    ['长江', 'yangtze'],
    ['珠江', 'pearl river'],
    ['海洋', 'ocean', 'marine'],
    ['地下水', 'groundwater'],
    ['森林', 'forest'],
    ['干旱', 'drought'],
    ['气候', 'climate'],
    ['卫星', 'satellite'],
    ['水文', 'hydrology'],
    ['洪水', 'flood'],
    ['南极', 'antarctic'],
    ['大气', 'atmospheric'],
    ['珊瑚', 'coral'],
    ['风暴', 'storm'],
    ['叶绿素', 'chlorophyll'],
    ['营养盐', 'nutrient'],
    ['华北', 'north china'],
    ['华东', 'east china'],
    ['风速', 'wind speed', 'wind'],
    ['海冰', 'sea ice'],
    ['臭氧', 'ozone'],
    ['积雪', 'snow'],
    ['帕米尔', 'pamir'],
    ['陆别站', '陆别', 'rikubetsu'],
    ['幌加内', 'horokanai'],
    ['北海道', 'hokkaido'],
    ['鄂霍次克海', '鄂霍次海', '鄂霍次克', 'okhotsk'],
    ['开普菲尔河', 'cape fear'],
    ['图尔卡纳', 'turkana'],
    ['神经网络', 'neural network'],
    ['一氧化碳', 'carbon monoxide'],
    ['东亚', 'east asia', 'korean peninsula'],
    ['地幔', 'mantle']
  ];
  const PHRASES = [
    'sea fog', 'wave height', 'yellow river', 'south china sea', 'tibetan plateau',
    'sea surface temperature', 'land surface temperature', 'soil moisture', 'heat wave',
    'sea level', 'remote sensing', 'storm surge', 'storm tide', 'north china', 'east china',
    'german bight', 'pearl river', 'sea ice', 'ice sheet', 'flash drought',
    'wind speed', 'water vapor', 'air temperature', 'coral reef'
  ];
  const SORTED_ALIASES = [...ALIASES].sort((a, b) => Math.max(...b.map(w => w.length)) - Math.max(...a.map(w => w.length)));
  const STOP_CJK = new Set(['的', '与', '和', '在', '中', '对', '及', '了', '如何', '什么', '研究', '数据', '资料']);

  const VAR_GROUPS = new Set([
    '有效波高', '地表温度', '海表温度', '近地表气温', '气温', '温度', '土壤湿度', '蒸散发',
    '海平面', '气溶胶', '波高', '浪高', '海雾', '降水量', '降水', '降雨', '热浪',
    '海温', '地下水', '叶绿素', '营养盐', '风速', '海冰', '臭氧', '积雪', '一氧化碳'
  ]);
  const isVarGroup = grp => Array.isArray(grp) && grp.some(w => VAR_GROUPS.has(w));

  function parseQuery(str) {
    const key = clean(str);
    if (!key) return { key: '', clauses: [], unmappedCjk: [] };
    if (/^10\.\d{4,9}\//.test(key)) {
      return { key, clauses: [{ raw: key, variants: [key], unmappedCjk: false, isVar: false }], unmappedCjk: [] };
    }
    const clauses = [];
    let rest = key;
    for (const ph of PHRASES) {
      if (rest.includes(ph)) {
        const grp = ALIASES.find(g => g.includes(ph));
        clauses.push({ raw: ph, variants: grp ? [...new Set(grp)] : [ph], unmappedCjk: false, isVar: isVarGroup(grp) });
        rest = rest.split(ph).join(' ');
      }
    }
    for (const grp of SORTED_ALIASES) {
      for (const w of grp) {
        const isCjk = /[\u4e00-\u9fff]/.test(w);
        if (isCjk) {
          if (rest.includes(w)) {
            clauses.push({ raw: w, variants: [...new Set(grp)], unmappedCjk: false, isVar: isVarGroup(grp) });
            rest = rest.split(w).join(' ');
            break;
          }
        } else {
          const escW = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const re = new RegExp(`(?<![a-z0-9-])${escW}(?![a-z0-9-])`, 'g');
          if (re.test(rest)) {
            clauses.push({ raw: w, variants: [...new Set(grp)], unmappedCjk: false, isVar: isVarGroup(grp) });
            rest = rest.replace(re, ' ');
            break;
          }
        }
      }
    }
    const residuals = rest.split(/[\s,，、;；:：/()（）\[\]“”""]+/).filter(Boolean);
    for (const tok of residuals) {
      if (STOP_CJK.has(tok)) continue;
      const isCjk = /[\u4e00-\u9fff]/.test(tok);
      if (!isCjk && tok.length < 2) continue;
      clauses.push({ raw: tok, variants: [tok], unmappedCjk: isCjk, isVar: false });
    }
    return { key, clauses, unmappedCjk: clauses.filter(c => c.unmappedCjk).map(c => c.raw) };
  }

  function makeMatcher(str) {
    const parsed = parseQuery(str);
    if (!parsed.key) return () => true;
    if (!parsed.clauses.length) return s => s.includes(parsed.key);
    const varClauses = parsed.clauses.filter(c => c.isVar);
    const otherClauses = parsed.clauses.filter(c => !c.isVar);
    // Controlled multi-variable OR: e.g. "杭州 气温 降水" requires 杭州 AND (气温 OR 降水) without loosening location/qualifier AND.
    if (varClauses.length >= 2) {
      return s =>
        s.includes(parsed.key) ||
        (otherClauses.every(c => c.variants.some(v => s.includes(v))) &&
          varClauses.some(c => c.variants.some(v => s.includes(v))));
    }
    return s => s.includes(parsed.key) || parsed.clauses.every(c => c.variants.some(v => s.includes(v)));
  }

  // Verified Chinese summaries (strictly labeled as non-verbatim summaries; unverified records show verbatim original question)
  const VERIFIED_Q_TITLES = {
    '911207f3-5bad-4b1f-98da-36a0695d0450|RQ1': '台风“山竹”过境后，南海上层 100 米的营养盐、氧和叶绿素储量如何变化？',
    'd3bbb11a-773c-4b4c-9923-dfb843d0128c|RQ1': '帕米尔及周边的地幔过渡带有多厚，410 和 660 公里间断面有多深？',
    '10d2b730-884b-4101-807d-da78379fb634|RQ2': '热侵蚀沟如何改变冻土中的冰和有机质？',
    '5b36c4ce-df7d-4a3a-9843-f118a98d501f|RQ1': '不同作物的需水系数如何随生长期变化？',
    '79b04d79-3021-4670-a1a3-b019dea530f7|RQ1': '降雨的时间分布如何影响流域侵蚀？',
    '6e87e949-a801-4bc6-af3b-6667e9728a71|RQ1': '东亚上空的臭氧和一氧化碳如何分布？',
    '12a5deda-03c8-4953-ade5-364089619a75|RQ3': '埃利斯海盆的熔岩来自哪里？',
    '4a73394d606f4b70e18c547178d87167|RQ1': '干涸频率或持续时间更高的河段，底栖无脊椎动物多样性是否更低？',
    '19552e88-ded1-405b-93f8-d97b530106d2|RQ1': '远震面波经过时，地中海中东部俯冲带与走滑断层会触发深部构造震颤吗？',
    'd07dc2ef-ba11-4900-b3cd-1395d9dc3830|RQ1': '东非及图尔卡纳洼地下方的全地幔 P 波低速异常是否延伸至下地幔？',
    '2fae11ef-023f-4161-b61f-8a0b38bf8dd0|RQ1': '大西洋及邻近海域的沉积物捕集器通量资料能否整合成可追溯的统一数据集？',
    '1292cfad-e8c0-46a0-928e-4f3720fb1cb6|RQ1': '短时滞立方星影像集成平均能否提升浅海水深反演精度？'
  };

  const VERIFIED_RECS = {
    4205: {
      q: '相比标准质控，神经网络能否降低 OCO-2 反演偏差、提高精度和数据保留率？',
      name: '陆别站 TCCON 观测',
      place: '日本北海道陆别站',
      period: '2014–2019',
      use: '与 OCO-2 同期观测配对，用两者的 XCO₂ 差值生成神经网络训练标签。',
      step: 'OCO-2 反演结果与 TCCON 配对',
      note: '研究使用时段为 2014 年 9 月至 2019 年 9 月；具体站点为日本北海道陆别站（Rikubetsu），论文总体覆盖北半球高纬八个站点；2018 为数据 DOI 发布年。'
    },
    8553: {
      q: '鄂霍次海南部的海冰厚度和体积如何逐年变化？冰变形与冻结条件谁的影响更大？',
      name: 'Soya 船测海冰 · 2020 航次',
      place: '鄂霍次海南部',
      period: '1996–2020（研究时段）',
      use: '根据平整冰厚度、冰脊面积占比和高度，估算冰脊对海冰体积的贡献。',
      step: '估算年代表性冰厚及冰脊贡献',
      note: '1996–2020 年是论文分析时段；该 DOI 对应 2020 年航次（2022 年发布），不能单独代表 25 年观测。'
    },
    20177: {
      q: '北海道方辉橄榄岩的极端亏损，至少需要多大程度的部分熔融才能解释？',
      name: '幌加内一带的矿物成分',
      place: '日本北海道',
      period: '',
      use: '依据橄榄石、尖晶石和斜方辉石的主量元素组成，判断岩石的亏损程度。',
      step: '比较矿物化学指标',
      note: '研究涉及 Takadomari 和 Horokanai 岩体；未列出采样时段，2022 为数据 DOI 发布年。'
    },
    21302: {
      q: '如何用世界气象组织海冰编码推算代表性冰厚和浮冰尺寸？',
      name: 'Soya 船测海冰 · 2011 航次',
      place: '鄂霍次海南部',
      period: '2011 年 2 月',
      use: '把船测冰型和浮冰尺寸转成海冰编码，为船舶冰阻力模型提供输入。',
      step: '按海冰发育阶段和形态推算冰况',
      note: '2011 年 2 月 14–16 日，论文记录了 11 个观测点的冰况；2022 为数据 DOI 发布年。'
    },
    328: {
      q: VERIFIED_Q_TITLES['911207f3-5bad-4b1f-98da-36a0695d0450|RQ1'],
      name: '南海温盐与溶解氧剖面',
      place: '南海北部',
      period: '2018 年 9 月',
      use: '用连续垂向剖面刻画上层海水的温度、盐度和溶解氧变化。',
      step: '计算上层 100 米水柱储量',
      note: '同一问题比较了陆架、陆架边缘与深海站位；2021 为数据集发布年。'
    },
    6542: {
      q: VERIFIED_Q_TITLES['911207f3-5bad-4b1f-98da-36a0695d0450|RQ1'],
      name: '南海水样化学观测',
      place: '南海北部',
      period: '2018 年 9 月',
      use: '沿深度积分营养盐、叶绿素和悬浮颗粒物浓度，比较台风前后的储量。',
      step: '计算上层 100 米水柱储量',
      note: '与温盐剖面资料来自同一研究问题（RQ1），两个 DOI 保持独立。'
    },
    935: {
      q: '1980 年以来，中国沿海海雾的发生频率如何变化？',
      name: 'ERA5 单层逐小时数据',
      place: '中国沿海',
      period: '1980–2011',
      use: '用气温、露点温度和海表温度等判断大气稳定度和海气温差的变化。',
      step: '分析海雾变化的环境条件',
      note: '此处 ERA5 用作环境背景，海雾频率来自论文使用的海洋观测；2018 为数据 DOI 发布年。'
    },
    911: {
      q: '陆架地形如何影响风暴波向内陆架传播？',
      name: 'ERA5 单层逐小时数据',
      place: '阿拉斯加波弗特海',
      period: '2020 年 8 月',
      use: '将有效波高和峰值周期作为模型边界条件，比较四种陆架剖面上的波浪衰减。',
      step: '设置风暴波边界条件',
      note: '2018 年是数据集 DOI 发布年，论文模拟的是 2020 年 8 月风暴事件。'
    },
    938: {
      q: '地形、地表覆盖与风场相互作用如何控制台风“山竹”触发的滑坡空间分布？',
      name: 'ERA5 单层逐小时数据',
      place: '菲律宾吕宋岛',
      period: '2018 年 9 月',
      use: '提供风速和风向时间序列，检验强降雨期间风场是否造成东东南坡向的滑坡集聚。',
      step: '检验风场对滑坡坡向的影响',
      note: '分析时段为 2018 年 9 月 12–18 日；2018 为数据集 DOI 发布年。'
    },
    930: {
      q: '百年再分析资料是否适用于模拟历史强风暴与风暴潮事件？',
      name: 'ERA5 单层逐小时数据',
      place: '德国湾与北海南部',
      period: '1949–2013（选定风暴）',
      use: '提供 10 米风场与海平面气压驱动风暴潮模型，作为高分辨率确定性对照基准。',
      step: '驱动风暴潮模型对比百年再分析',
      note: '论文模拟 1949–2013 年选定历史风暴；2018 为数据集 DOI 发布年。'
    },
    947: {
      q: '华北干湿耦合状态有哪些特征，如何影响地表能量通量、土壤湿度与大气干旱？',
      name: 'ERA5 单层逐小时数据',
      place: '华北地区',
      period: '1981–2020（暖季）',
      use: '提供潜热/感热通量、2 米温露点、边界层高度与云量，刻画地表能量分配与大气干旱。',
      step: '诊断陆气干湿耦合与能量分配',
      note: '分析时段为 1981–2020 年 5–9 月；2018 为数据集 DOI 发布年。'
    },
    1081: {
      q: '前期上风向干旱是否会增强华东热浪，增强幅度有多大？',
      name: 'ERA5 单层逐小时数据',
      place: '华东及华南上风区',
      period: '1961–2020（夏季）',
      use: '提供温湿风与土壤湿度场，用于诊断热浪陆气条件并驱动 HYSPLIT 气团轨迹追踪。',
      step: '热浪合成诊断与轨迹模型驱动',
      note: '分析时段为 1961–2020 年 6–8 月；2018 为数据集 DOI 发布年。'
    },
    64: {
      q: '飓风 Florence 过后，陆源污染物如何随开普菲尔河羽流在近海输运？',
      name: '国家水文模型 · 河流淡水输入',
      place: '美国北卡罗来纳近海模型域',
      period: '2018 年 9–10 月',
      use: '为模型域内开普菲尔河之外的其他入海河流提供淡水点源径流，维持背景环流。',
      step: '设置背景河流淡水输入',
      note: '与 ROMS 海洋模拟属于同一研究问题（RQ1）；两者外包框高度重叠，网格连线不代表物理传输路径。'
    },
    19193: {
      q: '飓风 Florence 过后，陆源污染物如何随开普菲尔河羽流在近海输运？',
      name: 'ROMS · 沿岸海洋模拟',
      place: '美国东岸（南卡至纽约近海）',
      period: '2018 年 9–10 月',
      use: '提供表层盐度、海温、垂向平均流场与被动示踪剂浓度，追踪污染物近海输运路径。',
      step: '追踪河口羽流与污染物路径',
      note: '与国家水文模型径流资料同属 RQ1；外包框重叠，中心连线仅表示同问题资料组合。'
    },
    89: { q: VERIFIED_Q_TITLES['d3bbb11a-773c-4b4c-9923-dfb843d0128c|RQ1'], name: '阿富汗 · TIPTIMON 台网', place: '阿富汗（兴都库什）', period: '2017–2019', use: '提供阿富汗临时短周期与宽频带地震波形，计算接收函数以成像兴都库什下方地幔过渡带。' },
    6477: { q: VERIFIED_Q_TITLES['d3bbb11a-773c-4b4c-9923-dfb843d0128c|RQ1'], name: '塔吉克斯坦国家地震台网', place: '塔吉克盆地与帕米尔', period: '1997–2019（综合台阵）', use: '提供塔吉克斯坦与帕米尔区域远震波形，用于接收函数计算与地幔过渡带成像。' },
    6631: { q: VERIFIED_Q_TITLES['d3bbb11a-773c-4b4c-9923-dfb843d0128c|RQ1'], name: '萨雷兹－帕米尔余震台网', place: '帕米尔萨雷兹', period: '2016–2017', use: '提供萨雷兹余震临时台阵波形，用于接收函数计算与地幔过渡带成像。' },
    6775: { q: VERIFIED_Q_TITLES['d3bbb11a-773c-4b4c-9923-dfb843d0128c|RQ1'], name: '西天山宽频带观测', place: '西天山', period: '2005–2007', use: '提供西天山临时宽频带台阵波形，扩展地幔过渡带成像的空间覆盖。' },
    8607: { q: VERIFIED_Q_TITLES['d3bbb11a-773c-4b4c-9923-dfb843d0128c|RQ1'], name: '东帕米尔台网', place: '东帕米尔', period: '2015–2017', use: '提供东帕米尔临时台阵波形，增强帕米尔高原下方地幔过渡带覆盖。' },
    9509: { q: VERIFIED_Q_TITLES['d3bbb11a-773c-4b4c-9923-dfb843d0128c|RQ1'], name: '费尔干纳地震观测', place: '吉尔吉斯斯坦南部费尔干纳', period: '2009–2010', use: '提供费尔干纳周边临时台阵波形，成像西天山—帕米尔交界地幔过渡带。' },
    9688: { q: VERIFIED_Q_TITLES['d3bbb11a-773c-4b4c-9923-dfb843d0128c|RQ1'], name: '吉尔吉斯数字台网', place: '西天山（吉尔吉斯斯坦）', period: '长期台网', use: '提供永久宽频带远震波形，计算 P 波接收函数以刻画 410 与 660 公里间断面。' },
    14891: { q: VERIFIED_Q_TITLES['d3bbb11a-773c-4b4c-9923-dfb843d0128c|RQ1'], name: '天山－帕米尔地球动力学观测 (TIPAGE)', place: '塔吉克斯坦 / 帕米尔', period: '2008–2010', use: '提供帕米尔—天山临时台阵波形，用于接收函数计算与地幔过渡带成像。' },
    20122: {
      q: '北极四个连续多年冻土站点的年均气温与冻土温度变化趋势相比如何？',
      name: '巴罗站逐日气温与气候态资料',
      place: '阿拉斯加巴罗（Utqiagvik）',
      period: '2004–2021',
      use: '提供巴罗原位逐日气温与气候态摘要，用于分位数映射偏差订正与气温趋势分析。',
      note: '该 DOI 目录资源类型登记为 Software，但抽取角色为主要观测来源，需人工核查。'
    }
  };

  const REGION_GLOSSARY = [
    [/rikubetsu/i, '日本北海道陆别站'], [/hokkaido/i, '日本北海道'],
    [/southern sea of okhotsk|okhotsk/i, '鄂霍次海南部'], [/northern south china sea|south china sea/i, '南海北部'],
    [/alaskan beaufort shelf|beaufort shelf|beaufort sea/i, '阿拉斯加波弗特海'], [/coastal china|china'?s coast|eastern china/i, '中国沿海'],
    [/yellow river basin/i, '黄河流域'], [/headwater of the yellow river|source region of the yellow river/i, '黄河源区'],
    [/yellow river estuary|bohai sea/i, '黄河口与渤海'], [/yellow river/i, '黄河流域'],
    [/tibetan plateau|bayan har/i, '青藏高原'], [/maduo/i, '青海玛多'], [/gonghe basin/i, '共和盆地'],
    [/pamir/i, '帕米尔高原'], [/german bight|southern north sea/i, '德国湾'],
    [/benguet|cordillera central|luzon|philippines/i, '菲律宾吕宋岛'], [/pearl river delta|pearl river estuary/i, '珠江三角洲'],
    [/north china/i, '华北'], [/east china/i, '华东'], [/barrow|utqiagvik/i, '阿拉斯加巴罗'],
    [/cape fear/i, '美国北卡罗来纳近海'], [/korean peninsula/i, '朝鲜半岛与东亚'],
    [/western north pacific/i, '西北太平洋'], [/north pacific/i, '北太平洋'], [/north atlantic/i, '北大西洋'],
    [/levantine basin|mediterranean/i, '地中海'], [/central and southern europe|europe/i, '欧洲地区'],
    [/united kingdom|\buk\b/i, '英国及周边海域'], [/\balaska\b/i, '阿拉斯加'], [/\barctic\b/i, '北极地区'],
    [/\bantarctic\b/i, '南极地区'], [/coral sea|queensland plateau/i, '珊瑚海'], [/great barrier reef/i, '大堡礁'],
    [/bering strait|bering sea/i, '白令海峡与白令海'], [/chukchi/i, '楚科奇海'], [/gulf of alaska/i, '阿拉斯加湾'],
    [/vopnafj|iceland/i, '冰岛'], [/devon ice cap/i, '加拿大德文冰帽'], [/yangtze/i, '长江流域'], [/global|worldwide/i, '全球尺度']
  ];

  const VAR_MAP = [
    [/los displacement|insar.*displacement/i, 'InSAR 视线向位移'], [/surface displacement|horizontal.*displacement/i, '地表位移'],
    [/significant wave height|\bH_s\b/i, '有效波高'], [/peak wave period|\bT_p\b/i, '峰值周期'],
    [/2\s*m\s*dew\s*point|\bTd,?2m\b/i, '2 m 露点温度'], [/2\s*m\s*(?:air\s*)?temperature|surface air temperature|\bT2m\b/i, '2 m 气温'],
    [/sea surface temperature|\bSST\b/, '海表温度 (SST)'], [/sea water temperature|bottom temperature/i, '海水温度'],
    [/practical salinity|surface salinity|\bsalinity\b/i, '盐度'], [/dissolved oxygen|oxygen inventory|bottom do/i, '溶解氧'],
    [/nitrate|nitrite|phosphate|silicate|nutrient/i, '营养盐'], [/chlorophyll/i, '叶绿素'],
    [/organic carbon|organic nitrogen|\b(?:POC|PON)\b/, '有机碳/氮'],
    [/wind speed|wind vector|wind component|wind velocity|\b(?:u10|v10)\b/i, '10 m 风速/风向'],
    [/surface stress/i, '海表风应力'], [/sea-level pressure|\bSLP\b/, '海平面气压'],
    [/latent heat flux|\bLH\b/, '潜热通量'], [/sensible heat flux|\bSH\b/, '感热通量'],
    [/boundary layer height|\b(?:PBL|BLH)\b/, '边界层高度'], [/soil moisture|volumetric water content/i, '土壤湿度'],
    [/soil temperature/i, '土壤温度'], [/evapotranspiration|\bET\b/, '蒸散发'],
    [/precipitation|rainfall/i, '降水'], [/cloud cover/i, '总云量'], [/\bndvi\b|vegetation index/i, 'NDVI 植被指数'],
    [/net primary productivity|\b(?:NPP|ANPP)\b/, '净初级生产力 (NPP)'], [/total water level|storm surge/i, '总水位/风暴潮'],
    [/\bdem\b|elevation|bathymetry/i, '高程/水深'], [/impedance tensor|magnetotelluric/i, '大地电磁阻抗张量'],
    [/lithological|geological/i, '岩性/地质图'], [/aerosol/i, '气溶胶参数'], [/xco2|co2/i, 'XCO₂ / CO₂'], [/temperature/i, '温度']
  ];

  function coordsText(lat, lon) {
    const ns = lat >= 0 ? '°N' : '°S', ew = lon >= 0 ? '°E' : '°W';
    return `${Math.abs(lat).toFixed(2)}${ns} ${Math.abs(lon).toFixed(2)}${ew}`;
  }
  function bboxText(b) {
    if (!Array.isArray(b) || b.length !== 4) return '未登记';
    const [w, s, e, n] = b;
    const fx = (v, pos, neg) => `${Math.abs(v).toFixed(2)}°${v >= 0 ? pos : neg}`;
    return `${fx(w, 'E', 'W')} – ${fx(e, 'E', 'W')}，${fx(s, 'N', 'S')} – ${fx(n, 'N', 'S')}`;
  }
  function trimClean(s, max) {
    const str = String(s || '').trim();
    if (str.length <= max) return str;
    const cut = str.slice(0, max);
    const sp = cut.lastIndexOf(' ');
    return (sp > max * 0.55 ? cut.slice(0, sp) : cut).replace(/[.,;:\s]+$/, '') + '…';
  }
  function formatQuote(s) {
    return esc(s)
      .replaceAll('$\\mathrm{XCO_2}$', 'XCO₂').replaceAll('\\(\\%\\)', '%').replaceAll('\\(\\&amp;\\)', '&amp;')
      .replaceAll('\\((H_{s})\\)', 'Hₛ').replaceAll('\\((T_{p})\\)', 'Tₚ')
      .replaceAll('O_\\(\\{ 2 \\}\\)', 'O₂').replaceAll('\\(\\mu\\)', 'μ')
      .replaceAll('\\(CO_{2}\\)', 'CO₂').replaceAll('\\(CH_{4}\\)', 'CH₄').replaceAll('\\(N_{2}O\\)', 'N₂O');
  }
  function bboxOverlapRatio(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 4 || b.length !== 4) return 0;
    const w = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
    const h = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    const inter = w * h;
    if (inter <= 0) return 0;
    const aa = Math.max(1e-6, (a[2] - a[0]) * (a[3] - a[1]));
    const ab = Math.max(1e-6, (b[2] - b[0]) * (b[3] - b[1]));
    return inter / Math.min(aa, ab);
  }

  function createAdapter() {
    const slice = window.OE_DE_SLICE || null;
    const tier1 = window.OE_EARTHNANO_TIER1 || slice?.tier1 || window.OE_TIER1 || { meta: { catalogDois: 0, catalogTotal: 0, locatedDois: 0, locatedPapers: 0, locatedRecs: 0, centerCells: 0, bboxCells: 0 }, rtypes: [], clusters: {}, stories: {}, hist27: [], cells: [], bboxLayer: [] };
    if (tier1.meta) {
      tier1.meta.catalogDois = tier1.meta.catalogDois || tier1.meta.catalogTotal || 0;
      tier1.meta.locatedRecs = tier1.meta.locatedRecs || tier1.meta.locatedRecords || 0;
    }
    const rtypes = tier1.rtypes || [];
    const clusters = tier1.clusters || {};
    const stories = tier1.stories || {};

    const items = [];
    const recById = new Map();
    const doiMap = new Map();
    const qMap = new Map();
    const paperMap = new Map();
    const cellRecords = new Map();
    const metaMap = new Map(Object.entries(slice?.meta || {}));
    const extraMap = new Map(Object.entries(slice?.extra || {}));
    const dsMap = new Map();
    let catalog = [];
    let quickMeta = slice?.quickMeta || { rtypes, map: {} };
    let mode = 'loading';
    let loadState = 'loading'; // 'loading' | 'ready' | 'error'
    let loadError = null;
    let fullReady = false;
    let fullPromise = null;
    const readyListeners = new Set();

    // ---- Unified Haina Data Hub (446 physical datasets) & 32 Paper-Linked Studies ----
    const SHORT_TITLES = {
      261: '中国 30 米年度土地覆盖', 296: '地震相分类基准数据', 591: '杭州市降水量分布',
      592: '杭州市逐日近地表气温', 611: '上海市逐日近地表气温', 265: '中国地下水储量变化',
      260: '中国河流水系变化', 1444: '全球 1 公里逐日近地表气温', 1454: 'ESA WorldCover 全球 10 米土地覆盖'
    };
    const isHainaQuery = q => /海纳|之江|实体(?:数据|存储)?|本地数据|haina/i.test(String(q || ''));
    const hainaList = [];
    const hainaById = new Map();
    const hainaByIdx = new Map();
    const hainaByDoi = new Map();
    const hainaByCell = new Map();
    const studies32 = [];
    const studyByKey = new Map();

    (function indexHainaAndStudies32() {
      const LS = typeof landingSnapshot !== 'undefined' ? landingSnapshot : window.landingSnapshot;
      const snap = LS?.['coverage-data'];
      const storyNames = LS?.['story-names'] || [];
      if (!snap || !Array.isArray(snap.names)) return;
      const membership = snap.names.map(() => []);
      for (const [cid, row] of Object.entries(snap.cells || {})) {
        for (const idx of (row?.[3] || [])) {
          if (membership[idx]) membership[idx].push(cid);
        }
      }
      const stripHtml = s => String(s || '').replace(/<[^>]+>/g, '').trim();
      const titleOf = i => stripHtml(snap.names[i]?.[0] || '');
      const prettyOf = i => SHORT_TITLES[i] || titleOf(i);
      const sizeFmt = s => String(s || '').replace(/(\d)([KMGT]B)/, '$1 $2');
      const accessLabelOf = a => a === 'Limited' ? '需申请' : a === 'Public' ? '标称公开' : '访问待核';

      for (const [idxStr, h] of Object.entries(snap.haina || {})) {
        const idx = Number(idxStr);
        const cells = membership[idx] || [];
        let lat = null, lon = null;
        if (cells.length && window.h3) {
          let sx = 0, sy = 0, sz = 0;
          for (const cid of cells) {
            const [la, lo] = window.h3.cellToLatLng(cid);
            const p = Math.cos(la * Math.PI / 180);
            sx += p * Math.cos(lo * Math.PI / 180);
            sy += p * Math.sin(lo * Math.PI / 180);
            sz += Math.sin(la * Math.PI / 180);
          }
          const n = Math.hypot(sx, sy, sz) || 1;
          lon = Math.atan2(sy / n, sx / n) * 180 / Math.PI;
          lat = Math.asin(clamp(sz / n, -1, 1)) * 180 / Math.PI;
        }
        const rawKey = String(snap.keys?.[idx] || '');
        const doi = /^10\.\d{4,9}\//i.test(rawKey) ? rawKey : '';
        const years = Array.isArray(h.years) && h.years.length ? h.years : null;
        const spanLabel = years ? [...new Set(years)].join('–') : '';
        const entry = {
          idx,
          hainaId: h.id,
          title: titleOf(idx),
          shortTitle: prettyOf(idx),
          doi,
          cells,
          lat, lon,
          size: h.size || '',
          sizeLabel: sizeFmt(h.size || ''),
          access: h.access || '',
          accessLabel: accessLabelOf(h.access),
          isObjectStorage: !!h.object,
          years,
          spanLabel,
          yearSource: h.yearSource || '',
          coverage: h.coverage || '',
          description: stripHtml(h.description || ''),
          source: h.source || '',
          version: h.version || '',
          license: h.license || '',
          updated: h.updated || '',
          url: `https://cn.zero2x.org/data-hub/portal/dataset?id=${encodeURIComponent(h.id)}&lang=zh`,
          searchText: clean([
            '海纳数据枢纽', '海纳', '之江实验室', 'haina', '实体数据',
            h.id, titleOf(idx), prettyOf(idx), doi, h.description, h.coverage, h.source, accessLabelOf(h.access)
          ].join(' '))
        };
        hainaList.push(entry);
        hainaById.set(String(h.id), entry);
        hainaByIdx.set(idx, entry);
        if (doi) hainaByDoi.set(clean(doi), entry);
        for (const cid of cells) {
          if (!hainaByCell.has(cid)) hainaByCell.set(cid, []);
          hainaByCell.get(cid).push(entry);
        }
      }

      const Atlas = typeof OEAtlas !== 'undefined' ? OEAtlas : window.OEAtlas;
      // Build exact 32 paper-linked studies (matching V2.0 story-names & snapshot.groups 1:1)
      if (Atlas?.indexLinks && snap.links && snap.groups) {
        const tasks = Atlas.indexLinks(snap.links);
        const rowByKey = new Map();
        for (const [k, grp] of tasks) rowByKey.set(k, grp.values().next().value);
        for (const [key, title] of storyNames) {
          const row = rowByKey.get(key);
          const rawGroup = snap.groups[key];
          if (!row || !rawGroup) continue;
          const items32 = rawGroup.map(([d, i, rawTitle, rawDoi]) => {
            const hasIdx = i != null;
            const h = hasIdx ? (hainaByIdx.get(i) || null) : null;
            const cells = hasIdx ? (membership[i] || []).slice() : [];
            const itemTitle = hasIdx ? prettyOf(i) : stripHtml(rawTitle);
            const doi = rawDoi || (hasIdx && /^10\.\d{4,9}\//i.test(snap.keys?.[i] || '') ? snap.keys[i] : '');
            const channel = h ? '海纳数据枢纽' : (hasIdx ? (snap.names[i]?.[1] || '研究资料') : '论文提及资料');
            const stateLabel = h ? h.accessLabel : (doi ? 'DOI 线索' : '仅题录');
            const specs = [
              h?.sizeLabel || '',
              doi ? 'DOI ' + doi : '',
              h ? '海纳编号 ' + h.hainaId : ''
            ].filter(Boolean).join(' · ') || '仅目录信息';
            return {
              d, i, doi, title: itemTitle, cells, haina: h,
              channel, state: stateLabel,
              span: h?.spanLabel || '',
              year: h?.years?.at(-1) || 0,
              specs,
              coverage: h?.coverage || '',
              description: h?.description || '',
              url: h ? h.url : (doi ? doiUrl(doi) : ''),
              access: h ? h.accessLabel : '访问待核'
            };
          });
          const markSet = new Set();
          for (const rec of items32) for (const cid of rec.cells) markSet.add(cid);
          const study = {
            key, title, row,
            paperTitle: row[4] || '',
            questionRaw: row[3] || '',
            paperDoi: row[5] || '',
            date: snap.date || '2026-04-21',
            items: items32,
            located: items32.filter(r => r.cells.length > 0).length,
            markCells: [...markSet],
            markCount: markSet.size,
            scopeLabel: markSet.size ? `${markSet.size} 个定位网格` : '无空间定位'
          };
          studies32.push(study);
          studyByKey.set(key, study);
        }
      }
    })();

    function questionIndex() {
      return studies32.map(s => ({ key: s.key, title: s.title, records: s.items.length, located: s.located }));
    }
    function getStudy32(key) {
      return studyByKey.get(key) || null;
    }
    function searchHaina(term = '', { cellId = null, access = '' } = {}) {
      let pool = cellId ? (hainaByCell.get(cellId) || []) : hainaList;
      if (access) pool = pool.filter(h => h.access === access);
      const q = clean(term);
      if (!q || isHainaQuery(q)) {
        // Strip pure portal terms ("海纳数据枢纽" / "之江") so "海纳数据枢纽 气温" still filters by 气温!
        const rest = q.replace(/海纳(?:数据枢纽)?|之江实验室|之江|实体(?:数据|存储)?|本地数据|haina/gi, '').trim();
        if (!rest) return pool;
        const m = makeMatcher(rest);
        return pool.filter(h => m(h.searchText));
      }
      const m = makeMatcher(q);
      return pool.filter(h => m(h.searchText));
    }

    const addMap = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };

    function wrapRecord(r) {
      const [w, s, e, n] = r[1];
      const lon = (w + e) / 2, lat = (s + n) / 2;
      const Atlas = typeof OEAtlas !== 'undefined' ? OEAtlas : window.OEAtlas;
      const grid = window.h3 ? window.h3.latLngToCell(lat, lon, 2) : '';
      const qk = Atlas ? Atlas.questionKey(r[7], r[10]) : `${r[7]}|${r[10]}`;
      const vr = VERIFIED_RECS[r[0]];
      const vq = VERIFIED_Q_TITLES[qk];
      const zhIndex = vr ? [vr.q, vr.name, vr.place, vr.use, vr.step] : [];
      return {
        r, id: r[0], lon, lat, grid, doi: r[5], p: String(r[7]), q: qk,
        year: r[2], topic: r[3], story: stories[r[0]] || null,
        text: clean([r[5], r[6], r[7], r[8], r[9], r[11], r[18], r[19], r[21], r[23], clusters[r[4]], TOPICS[r[3]], stories[r[0]]?.join(' '), vq, ...zhIndex].join(' '))
      };
    }

    function indexRecords(rawRecords, rawCatalog) {
      items.length = 0; recById.clear(); doiMap.clear(); qMap.clear(); paperMap.clear(); cellRecords.clear(); dsMap.clear();
      catalog = (rawCatalog || []).map(row => {
        const copy = row.slice(0, 4);
        copy[4] = clean(copy[0] + ' ' + copy[1]);
        dsMap.set(copy[0], copy);
        return copy;
      });
      for (const r of rawRecords || []) {
        const x = wrapRecord(r);
        items.push(x);
        recById.set(x.id, x);
        addMap(doiMap, x.doi, x);
        addMap(qMap, x.q, x);
        addMap(paperMap, x.p, x);
        if (x.grid) addMap(cellRecords, x.grid, x);
      }
    }

    function readBlobBase64(id) {
      if (window.OE_EARTHNANO_BLOBS && typeof window.OE_EARTHNANO_BLOBS[id] === 'string' && window.OE_EARTHNANO_BLOBS[id].length) {
        return window.OE_EARTHNANO_BLOBS[id];
      }
      const node = document.getElementById('blob-' + id);
      if (node) {
        const b64 = node.textContent.trim();
        if (b64) return b64;
      }
      return null;
    }

    function hasFullBlobs() {
      return !!(readBlobBase64('full') && readBlobBase64('catalog'));
    }

    function releaseRawBlobs() {
      const ids = ['full', 'catalog', 'qmeta', 'meta', 'extra'];
      for (const id of ids) {
        if (window.OE_EARTHNANO_BLOBS && Object.prototype.hasOwnProperty.call(window.OE_EARTHNANO_BLOBS, id)) {
          try { delete window.OE_EARTHNANO_BLOBS[id]; } catch {}
        }
        document.getElementById('blob-' + id)?.remove();
      }
    }

    async function unpackBlob(id) {
      const b64 = readBlobBase64(id);
      if (!b64) return null;
      if (typeof DecompressionStream !== 'function' || typeof Response !== 'function') {
        throw new Error('当前运行环境不支持离线 gzip 解压（DecompressionStream）');
      }
      const binStr = atob(b64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      const stream = new Blob([bytes]).stream();
      return await new Response(stream.pipeThrough(new DecompressionStream('gzip'))).json();
    }

    function notifyReady(ok) {
      for (const fn of [...readyListeners]) {
        readyListeners.delete(fn);
        try { fn(ok); } catch {}
      }
    }

    function ensureFullBlobs(onReady) {
      if (onReady) {
        if (loadState !== 'loading') {
          try { onReady(loadState === 'ready'); } catch {}
        } else {
          readyListeners.add(onReady);
        }
      }
      if (fullReady) return Promise.resolve(true);
      if (!hasFullBlobs()) {
        if (slice?.records?.length) {
          mode = slice.mode || 'slice';
          loadState = 'ready';
          fullReady = true;
          notifyReady(true);
          return Promise.resolve(true);
        }
        mode = 'error';
        loadState = 'error';
        loadError = '未找到完整 EarthNano 快照资源（earthnano-blobs.js）';
        notifyReady(false);
        return Promise.resolve(false);
      }
      if (!fullPromise) {
        loadState = 'loading';
        loadError = null;
        mode = 'loading';
        fullPromise = Promise.all([
          unpackBlob('full'), unpackBlob('catalog'), unpackBlob('qmeta'), unpackBlob('meta'), unpackBlob('extra')
        ]).then(([fullData, catData, qm, mAll, eAll]) => {
          if (!fullData?.records?.length || !Array.isArray(catData) || !catData.length) {
            throw new Error('全量快照内容不完整');
          }
          if (qm) quickMeta = qm;
          if (mAll) for (const [k, v] of Object.entries(mAll)) metaMap.set(k, v);
          if (eAll) for (const [k, v] of Object.entries(eAll)) extraMap.set(k, v);
          indexRecords(fullData.records, catData);
          mode = 'full-snapshot';
          loadState = 'ready';
          loadError = null;
          fullReady = true;
          releaseRawBlobs();
          notifyReady(true);
          return true;
        }).catch(err => {
          mode = 'error';
          loadState = 'error';
          loadError = err?.message || '全量数据快照解压失败';
          fullReady = false;
          fullPromise = null;
          notifyReady(false);
          return false;
        });
      }
      return fullPromise;
    }

    function retryLoad() {
      if (fullReady) return Promise.resolve(true);
      fullPromise = null;
      return ensureFullBlobs();
    }

    // Start full snapshot load immediately on creation (or index legacy slice synchronously if present)
    if (hasFullBlobs()) {
      ensureFullBlobs();
    } else if (slice?.records?.length) {
      indexRecords(slice.records, slice.catalog);
      mode = slice.mode || 'slice';
      loadState = 'ready';
      fullReady = true;
    } else {
      mode = 'error';
      loadState = 'error';
      loadError = '未找到离线数据快照';
    }

    function bandForIntensity(I) {
      const Atlas = typeof OEAtlas !== 'undefined' ? OEAtlas : window.OEAtlas;
      return Atlas ? Atlas.band(I, 65) : (I > 0 ? Math.min(71, Math.round(71 * Math.log1p(I * 1.8) / Math.log(65))) : -1);
    }
    function bandForBboxCount(n) {
      const Atlas = typeof OEAtlas !== 'undefined' ? OEAtlas : window.OEAtlas;
      return Atlas ? Atlas.band(n, 260) : (n > 0 ? Math.min(71, Math.round(71 * Math.log1p(n * 1.8) / Math.log(260))) : -1);
    }
    function getResourceType(doi) {
      const m = metaMap.get(doi); if (m && m[9]) return m[9];
      const q = quickMeta?.map?.[doi]; return (q && q[0] >= 0) ? (rtypes[q[0]] || null) : null;
    }
    function getCatalogBbox(doi) {
      const m = metaMap.get(doi); if (m && Array.isArray(m[7]) && m[7].length === 4) return m[7];
      const q = quickMeta?.map?.[doi]; return (q && Array.isArray(q[1]) && q[1].length === 4) ? q[1] : null;
    }
    function getPublisher(doi) {
      const m = metaMap.get(doi); if (m && m[1]) return m[1];
      return quickMeta?.map?.[doi]?.[2] || null;
    }
    function isSoftwarePrimaryObs(x) {
      return getResourceType(x.doi) === 'Software' && x.r[16] === 'primary_observation_source';
    }
    function metaObject(doi) {
      const m = metaMap.get(doi) || [];
      const catRow = dsMap.get(doi);
      const recs = doiMap.get(doi) || [];
      return {
        doi,
        title: m[0] || catRow?.[1] || recs[0]?.r[6] || doi,
        publisher: m[1] || getPublisher(doi) || null,
        version: m[2] || null, abstract: m[3] || null,
        temporal: m[4] || null, temporalRes: m[5] || null, spatialRes: m[6] || null,
        bbox: (Array.isArray(m[7]) && m[7].length === 4) ? m[7] : getCatalogBbox(doi),
        format: m[8] || null, resourceType: m[9] || getResourceType(doi) || null,
        keywords: m[10] || null, year: catRow?.[2] || recs[0]?.year || null,
        reasonIdx: catRow ? catRow[3] : null, studies: recs.length
      };
    }

    function extractRegionPeriodZh(rec) {
      const v = rec && VERIFIED_RECS[rec.id];
      if (v) return { region: v.place || coordsText(rec.lat, rec.lon), period: v.period || '' };
      const segs = String(rec?.r?.[23] || '').split(/\s*;\s*/).map(s => s.trim()).filter(Boolean);
      const siteRaw = segs[0] || '';
      let region = '';
      for (const [re, zh] of REGION_GLOSSARY) { if (re.test(siteRaw)) { region = zh; break; } }
      if (!region && rec?.story?.[0]) region = rec.story[0];
      if (!region) region = siteRaw ? trimClean(siteRaw, 28) : coordsText(rec.lat, rec.lon);
      let period = '';
      const periodCand = segs.find((s, i) => i > 0 && /(?:19|20)\d{2}/.test(s) && s.length < 72) || '';
      const mYr = (periodCand || siteRaw).match(/(19|20)\d{2}(?:\s*[–-]\s*(?:19|20)\d{2})?/);
      if (mYr) period = mYr[0].replace(/\s+/g, '');
      return { region, period };
    }

    function summarizeQuestionZh(rec) {
      if (!rec) return { text: '未提供研究问题', rqId: '', rawRq: '', isZhSummary: false };
      const rqId = rec.r[10] || 'RQ';
      const rawRq = String(rec.r[11] || '').trim();
      if (VERIFIED_Q_TITLES[rec.q]) return { text: VERIFIED_Q_TITLES[rec.q], rqId, rawRq, isZhSummary: true };
      if (VERIFIED_RECS[rec.id]?.q) return { text: VERIFIED_RECS[rec.id].q, rqId, rawRq, isZhSummary: true };
      const peers = qMap.get(rec.q) || [rec];
      for (const peer of peers) {
        if (VERIFIED_RECS[peer.id]?.q) return { text: VERIFIED_RECS[peer.id].q, rqId, rawRq, isZhSummary: true };
        if (peer.story?.[2]) return { text: peer.story[2], rqId, rawRq, isZhSummary: true };
      }
      return { text: rawRq || String(rec.r[9] || '未提供研究问题').trim(), rqId, rawRq, isZhSummary: false };
    }

    function summarizeVarsZh(rec) {
      const raw = String(rec?.r?.[18] || '').trim();
      if (!raw) return '变量未列';
      const parts = raw.split(/\s*;\s*/).filter(Boolean);
      const picked = [];
      for (const p of parts) {
        if ((p.endsWith('…') || p.endsWith('...')) && p.length < 16) continue;
        let mapped = null;
        for (const [re, zh] of VAR_MAP) { if (re.test(p)) { mapped = zh; break; } }
        const cleaned = p.replace(/\s*\([^)]*\)/g, '').replace(/[…]+$/, '').trim();
        const label = mapped || trimClean(cleaned, 24);
        if (!label || (label.length <= 2 && /^[A-Za-z…]+$/.test(label))) continue;
        if (!picked.includes(label)) picked.push(label);
        if (picked.length >= 3) break;
      }
      return picked.length ? picked.join('、') + (parts.length > picked.length ? '等' : '') : '变量未列';
    }

    function summarizeUsageZh(rec) {
      const v = rec && VERIFIED_RECS[rec.id];
      if (v?.use) return v.use;
      const roleZh = ROLES[rec?.r?.[16]] || '其他用途';
      const desc = String(rec?.r?.[17] || rec?.r?.[19] || '').trim();
      if (!desc) return `${roleZh}（具体用途说明未列）`;
      return `${roleZh} · ${trimClean(desc, 118)}`;
    }

    function shortDatasetTitle(rec) {
      const v = rec && VERIFIED_RECS[rec.id];
      if (v?.name) return v.name;
      const t = String(rec?.r?.[6] || rec?.doi || '');
      if (/era5 hourly data on single levels/i.test(t)) return 'ERA5 单层逐小时数据';
      if (/era5-land monthly/i.test(t)) return 'ERA5-Land 月均再分析';
      return t.length > 48 ? trimClean(t, 48) : t;
    }

    function getCatalogHits({ searchTerm = '', spatialMode = 'center', singleYear = false, year = 2026, unmappedOnly = false } = {}) {
      const m = searchTerm ? makeMatcher(searchTerm) : () => true;
      const yearActive = spatialMode === 'center' && (singleYear || year < 2026);
      const hits = [];
      let mappedCnt = 0, missingYearExcluded = 0;
      for (const d of catalog) {
        if (!m(d[4])) continue;
        const yr = d[2] || 0;
        if (yearActive) {
          if (!yr) { missingYearExcluded++; continue; }
          if (singleYear ? yr !== year : yr > year) continue;
        }
        const isMapped = doiMap.has(d[0]);
        if (unmappedOnly && isMapped) continue;
        if (isMapped) mappedCnt++;
        hits.push(d);
      }
      return { hits, mappedCnt, missingYearExcluded, yearActive };
    }

    return {
      esc, fmt, clamp, clean, doiUrl, doiLink, trimClean, coordsText, bboxText, formatQuote, bboxOverlapRatio,
      TOPICS, ROLES, REASONS, VERIFIED_Q_TITLES, VERIFIED_RECS,
      parseQuery, makeMatcher,
      tier1, items, recById, doiMap, qMap, paperMap, cellRecords, metaMap, extraMap, dsMap,
      hainaList, hainaById, hainaByIdx, hainaByDoi, hainaByCell, studies32, studyByKey,
      isHainaQuery, searchHaina, questionIndex, getStudy32,
      get catalog() { return catalog; },
      get mode() { return mode; },
      get loadState() { return loadState; },
      get loadError() { return loadError; },
      get fullReady() { return fullReady; },
      get ready() { return fullPromise || Promise.resolve(fullReady); },
      onReady: fn => ensureFullBlobs(fn),
      hasFullBlobs, ensureFullBlobs, retryLoad,
      bandForIntensity, bandForBboxCount,
      getResourceType, getCatalogBbox, getPublisher, isSoftwarePrimaryObs, metaObject,
      extractRegionPeriodZh, summarizeQuestionZh, summarizeVarsZh, summarizeUsageZh, shortDatasetTitle,
      getCatalogHits
    };
  }

  window.OEDataEarthAdapter = { createAdapter, parseQuery, makeMatcher, TOPICS, ROLES, REASONS, VERIFIED_Q_TITLES, VERIFIED_RECS };
})();
