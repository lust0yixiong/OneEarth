(() => {
  'use strict';

  const ICONS = {
    compare: 'M3 20h18M5 16V9m7 7V4m7 12v-5',
    filter: 'M4 7h4m4 0h8M4 17h8m4 0h4M8 5h4v4H8zM12 15h4v4h-4z',
    'chevron-down': 'M5 9l7 7 7-7',
    plus: 'M4 12h16M12 4v16',
    send: 'M12 20V4m-7 7 7-7 7 7',
    paper: 'M5 3h10l4 4v14H5zM14 3v6h5M9 13h6m-6 4h6',
    table: 'M4 5h16v14H4zM4 10h16M10 10v9M4 14.5h16',
    database: 'M5 6a7 2.5 0 1 0 14 0a7 2.5 0 1 0-14 0M5 6v12a7 2.5 0 0 0 14 0V6M5 12a7 2.5 0 0 0 14 0',
    'source-list': 'M4 7l1.8 1.8L9 5.5M12 7h8M4 13l1.8 1.8L9 11.5M12 13h8M4 19h4M12 19h8',
    next: 'M9 5l7 7-7 7',
    'arrow-up-right': 'M7 17L17 7M9 7h8v8',
    quote: 'M5 7h5v5H5zM10 12a5 5 0 0 1-5 5M14 7h5v5h-5zM19 12a5 5 0 0 1-5 5',
    close: 'M6 6l12 12M6 18 18 6',
    'circle-check': 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8.5 12.2l2.4 2.4L15.8 9.7',
    'new-chat': 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 3V6ZM12 7.5v6M9 10.5h6',
    check: 'M4 12l5 5L20 6'
  };

  const BENCH_DATA = {
    metrics: [
      { id: 0, label: '准确率', unit: '%', digits: 1, shortHint: '越高越优' },
      { id: 1, label: '响应时间', unit: 'ms', digits: 0, shortHint: '越低越优' },
      { id: 2, label: '得分差', title: '相对基线得分差', unit: '百分点', digits: 1, shortHint: '相对基线' }
    ],
    groups: [
      { id: 0, label: '验证集', hint: '1,000 样本' },
      { id: 1, label: '测试集', hint: '1,000 样本' }
    ],
    labels: ['基线', '模型 A', '模型 B', '模型 C', '模型 D'],
    shortLabels: ['基线', 'A', 'B', 'C', 'D'],
    results: [
      {
        metric: 0, group: 0,
        title: '准确率', scope: '验证集', unit: '%', digits: 1, focus: 1,
        values: [86.2, 93.8, 90.7, 82.4, 88.6],
        question: '在验证集中，哪个方案的准确率最高？',
        answer: '**模型 A** 的准确率最高，为 **93.8 %**。',
        method: '以每组 1,000 个标注样本为分母。数值均为合成演示数据。',
        id: 'demo-bench-1-示例 01'
      },
      {
        metric: 1, group: 0,
        title: '响应时间', scope: '验证集', unit: 'ms', digits: 0, focus: 4,
        values: [42, 57, 31, 64, 29],
        question: '在验证集中，哪个方案的响应时间最短？',
        answer: '**模型 D** 的响应时间最短，为 **29 ms**。',
        method: '同一批请求的响应时间中位数。数值均为合成演示数据。',
        id: 'demo-bench-2-示例 01'
      },
      {
        metric: 2, group: 0,
        title: '相对基线得分差', scope: '验证集', unit: '百分点', digits: 1, focus: 1,
        values: [0, 7.6, 4.5, -3.8, 2.4],
        question: '在验证集中，哪个方案的相对基线得分差最大？',
        answer: '**模型 A** 的相对基线得分差最大，为 **7.6 百分点**。',
        method: '各方案准确率减去本组基线准确率。数值均为合成演示数据。',
        id: 'demo-bench-3-示例 01'
      },
      {
        metric: 0, group: 1,
        title: '准确率', scope: '测试集', unit: '%', digits: 1, focus: 2,
        values: [82.2, 88.3, 89.7, 76.1, 82.8],
        question: '在测试集中，哪个方案的准确率最高？',
        answer: '**模型 B** 的准确率最高，为 **89.7 %**。',
        method: '以每组 1,000 个标注样本为分母。数值均为合成演示数据。',
        id: 'demo-bench-4-示例 01'
      },
      {
        metric: 1, group: 1,
        title: '响应时间', scope: '测试集', unit: 'ms', digits: 0, focus: 4,
        values: [58, 61, 44, 79, 41],
        question: '在测试集中，哪个方案的响应时间最短？',
        answer: '**模型 D** 的响应时间最短，为 **41 ms**。',
        method: '同一批请求的响应时间中位数。数值均为合成演示数据。',
        id: 'demo-bench-5-示例 01'
      },
      {
        metric: 2, group: 1,
        title: '相对基线得分差', scope: '测试集', unit: '百分点', digits: 1, focus: 2,
        values: [0, 6.1, 7.5, -6.1, 0.6],
        question: '在测试集中，哪个方案的相对基线得分差最大？',
        answer: '**模型 B** 的相对基线得分差最大，为 **7.5 百分点**。',
        method: '各方案准确率减去本组基线准确率。数值均为合成演示数据。',
        id: 'demo-bench-6-示例 01'
      }
    ],
    materials: [
      { title: '模型对照样本', state: '已采用', tone: 'ok', category: '数据' },
      { title: '计算说明', state: '已读', tone: 'ok', category: '摘录' },
      { title: '相关目录', state: '候选', tone: 'muted', category: '网页' },
      { title: '版本附录', state: '读取失败', tone: 'err', category: '文档' }
    ]
  };

  const state = {
    metric: 0,          // 0: 准确率, 1: 响应时间, 2: 得分差
    group: 0,           // 0: 验证集, 1: 测试集
    expanded: new URLSearchParams(location.search).get('composer')==='expanded',     // Proposal B two-tier state: true (640px) | false (432px)
    activeTab: 'metric',// 'metric' | 'group' | 'selection' | 'add'
    lastTab: 'metric',  // remembered when collapsing
    focusIndex: 1,      // selected bar/model index
    asTable: false,     // chart vs table view
    selectedRows: [],   // checked model indices
    carried: false,     // whether checked rows are carried into next prompt
    cited: false,       // whether citation chip is attached
    userTurns: [],      // conversation messages added by user
    reducedMotion: false
  };

  const $ = sel => document.querySelector(sel);
  const esc = str => String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
  const rich = str => esc(str).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  const ico = name => `<svg class="oe-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${ICONS[name] || ''}"/></svg>`;

  const currentResult = () =>
    BENCH_DATA.results.find(r => r.metric === state.metric && r.group === state.group);

  const fmtVal = (r, v) => {
    const sign = r.metric === 2 && v > 0 ? '+' : '';
    return `${sign}${v.toFixed(r.digits)} ${r.unit}`;
  };

  const extent = r => {
    const lo = Math.min(0, ...r.values);
    const hi = Math.max(0, ...r.values);
    if (hi === lo) return [0, 1];
    const step = 10 ** Math.floor(Math.log10(hi - lo)) / 2;
    return [Math.floor(lo / step) * step, Math.ceil(hi / step) * step];
  };

  let toastTimer = null;
  function showToast(msg) {
    const el = $('#toast');
    clearTimeout(toastTimer);
    if (!msg) {
      el.dataset.show = 'false';
      el.textContent = '';
      return;
    }
    el.textContent = msg;
    el.dataset.show = 'true';
    toastTimer = setTimeout(() => {
      el.dataset.show = 'false';
    }, 2400);
  }

  /* ========================================================================
     1. Conversation & Chart Rendering (Scroll area never yields to Composer)
     ======================================================================== */
  function renderConversation() {
    const r = currentResult();
    const otherGroup = state.group === 0 ? 1 : 0;
    const otherGroupLabel = BENCH_DATA.groups[otherGroup].label;

    $('#scopeMeta').textContent = `${r.scope} · 模型对照样本 · ${r.title}`;
    $('#metaActions').innerHTML = `
      <button type="button" id="resetTurnsBtn" class="oe-btn oe-quiet icon" title="重置对话记录" aria-label="重置对话记录">${ico('new-chat')}</button>
    `;

    $('#primaryTurn').innerHTML = `
      <div class="oe-bubble-user">${esc(r.question)}</div>
      <div class="oe-answer">
        ${rich(r.answer)}
        <button type="button" class="oe-basis-btn" data-action="sources" title="查看结果依据">${ico('paper')}依据</button>
      </div>
    `;

    $('#chartSlot').innerHTML = renderCard(r);

    $('#followups').innerHTML = `
      <button type="button" class="oe-followup-chip" data-prompt="比较模型 A 与模型 B 在${esc(r.scope)}中的${esc(r.title)}差异">
        比较所选方案${ico('arrow-up-right')}
      </button>
      <button type="button" class="oe-followup-chip" data-switch-group="${otherGroup}">
        切换至${esc(otherGroupLabel)}${ico('arrow-up-right')}
      </button>
      <button type="button" class="oe-followup-chip" data-prompt="为什么模型 A 在验证集领先而测试集被模型 B 反超？">
        分析泛化落差${ico('arrow-up-right')}
      </button>
    `;

    renderReadthrough(r);
    renderUserTurns();
  }

  function renderCard(r) {
    const curVal = fmtVal(r, r.values[state.focusIndex]);
    const curLabel = BENCH_DATA.labels[state.focusIndex];
    const footSummary = state.selectedRows.length
      ? `已勾选 ${state.selectedRows.length} 个方案：${state.selectedRows.map(i => BENCH_DATA.labels[i]).join('、')}`
      : `模型对照样本 · 示例 01 · ${r.scope}`;

    return `
      <div class="card oe-chart-card oeb-card">
        <header class="bar">
          ${ico('compare')}
          <button type="button" class="oe-result-title" data-action="sources" title="${esc(r.title)} · 查看完整信息">
            <b>${esc(r.title)}</b><span>· ${esc(r.unit)}</span>
          </button>
          <div class="bar-actions">
            <button type="button" id="toggleTableBtn" class="oe-btn oe-quiet icon" title="${state.asTable ? '切换为柱状图' : '切换为数据表'}" aria-label="${state.asTable ? '切换为柱状图' : '切换为数据表'}">
              ${ico(state.asTable ? 'compare' : 'table')}
            </button>
          </div>
        </header>
        <div class="mark">
          <span>${esc(r.scope)} · 5 个方案</span>
          <strong>
            <span>${esc(curLabel)}</span>
            <b>${esc(curVal)}</b>
          </strong>
        </div>
        ${state.asTable ? renderTable(r) : renderPlot(r)}
        <footer class="foot">
          ${ico('database')}
          <span title="${esc(footSummary)}">${esc(footSummary)}</span>
          <button type="button" class="oe-btn oe-quiet icon" data-action="sources" title="查看依据与来源" aria-label="查看依据与来源">${ico('paper')}</button>
        </footer>
      </div>
    `;
  }

  function renderPlot(r) {
    const [min, max] = extent(r);
    const y = v => (100 * (max - v)) / (max - min);
    const mid = min < 0 && max > 0 ? 0 : (min + max) / 2;
    const axes = [max, mid, min]
      .map(v => `<span style="top:${y(v)}%">${Number(v.toPrecision(4))}</span>`)
      .join('');

    const bars = r.values.map((v, i) => {
      const top = Math.min(y(0), y(v));
      const height = Math.abs(y(0) - y(v));
      const fullLabel = `${BENCH_DATA.labels[i]} ${fmtVal(r, v)}`;
      const pressed = i === state.focusIndex;
      const cls = i === 0 ? 'start' : i === r.values.length - 1 ? 'edge' : '';
      return `
        <button
          type="button"
          data-bar="${i}"
          aria-label="${esc(fullLabel)}"
          title="${esc(fullLabel)}"
          aria-pressed="${pressed}"
        >
          <i style="top:${top}%;bottom:auto;height:${height}%;min-height:2px"></i>
          <span class="${cls}">${esc(BENCH_DATA.shortLabels[i])}</span>
        </button>
      `;
    }).join('');

    return `
      <div class="plot oe-plot-frame">
        <div class="axis">${axes}</div>
        <div class="points" role="group" aria-label="${esc(r.title)}柱状图，点击可切换高亮方案" style="--zero:${y(0)}%">
          ${bars}
        </div>
      </div>
    `;
  }

  function renderTable(r) {
    const rows = r.values.map((v, i) => {
      const checked = state.selectedRows.includes(i);
      const on = i === state.focusIndex;
      return `
        <tr class="${on ? 'on' : ''}">
          <td>
            <button type="button" class="oe-btn oe-quiet" data-bar="${i}" aria-pressed="${on}">
              ${esc(BENCH_DATA.labels[i])}
            </button>
          </td>
          <td>${esc(fmtVal(r, v))}</td>
          <td>
            <label>
              <input type="checkbox" data-row-check="${i}" aria-label="勾选 ${esc(BENCH_DATA.labels[i])}" ${checked ? 'checked' : ''}>
            </label>
          </td>
        </tr>
      `;
    }).join('');

    return `
      <div class="grid oe-table-wrap">
        <table class="oe-table">
          <thead>
            <tr>
              <th scope="col">方案</th>
              <th scope="col">读数 · ${esc(r.unit)}</th>
              <th scope="col">选择</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;
  }

  function renderReadthrough(r) {
    const accVal = BENCH_DATA.results.find(x => x.metric === 0 && x.group === state.group);
    const latVal = BENCH_DATA.results.find(x => x.metric === 1 && x.group === state.group);
    const deltaVal = BENCH_DATA.results.find(x => x.metric === 2 && x.group === state.group);
    const bestAccIdx = accVal.focus;
    const bestLatIdx = latVal.focus;
    const focusName = BENCH_DATA.labels[state.focusIndex];

    $('#readthrough').innerHTML = `
      <h3>${esc(r.scope)}多指标横评摘要（滚动验证连续阅读区）</h3>
      <div class="oeb-kpi-strip">
        <div class="oeb-kpi-box">
          <span>最高准确率</span>
          <strong>${esc(BENCH_DATA.labels[bestAccIdx])} · ${accVal.values[bestAccIdx].toFixed(1)}%</strong>
        </div>
        <div class="oeb-kpi-box">
          <span>最短中位延迟</span>
          <strong>${esc(BENCH_DATA.labels[bestLatIdx])} · ${latVal.values[bestLatIdx]} ms</strong>
        </div>
        <div class="oeb-kpi-box">
          <span>当前聚焦 · ${esc(focusName)}</span>
          <strong>${esc(fmtVal(r, r.values[state.focusIndex]))}</strong>
        </div>
      </div>

      <p>
        当前处于 <strong>${esc(r.scope)}</strong> 的 <strong>${esc(r.title)}</strong> 视角。本页桌面端对话区从顶部导航栏一直延伸至窗口底部，文字流保持固定排版宽度且<strong>不会为悬浮 Composer 让位或重排</strong>；当您点击下方操控区右侧收展按钮，在 <strong>640px（展开）</strong> 与 <strong>432px（收起）</strong> 两档之间切换时，背景正文行高、换行位置与滚动锚点全程静止。
      </p>

      <h3>一、验证集与测试集泛化对比</h3>
      <p>
        对比两套样本组可见，<strong>模型 A</strong> 在验证集取得 93.8 % 准确率（相对基线 +7.6 百分点），但在测试集回落至 88.3 %（+6.1 百分点），存在 5.5 个百分点的跨集衰减；而 <strong>模型 B</strong> 在验证集为 90.7 %，在测试集仍维持 89.7 %（+7.5 百分点），跨集稳定性最优，仅衰减 1.0 个百分点。
      </p>
      <p>
        <strong>模型 C</strong> 在两组样本中均低于基线水平（验证集 -3.8 百分点，测试集 -6.1 百分点），同时中位响应时间分别为 64 ms 与 79 ms，在精度与延迟两个维度上均不具优势，建议在后续迭代中移出候选池。
      </p>

      <h3>二、精度与延迟权衡（Pareto 前沿）</h3>
      <p>
        如果业务场景优先要求低延迟实时推理，<strong>模型 D</strong> 在验证集（29 ms）和测试集（41 ms）中均保持最快响应，且准确率略高于基线（+2.4 / +0.6 百分点）；若需要兼顾高准确率与可控延迟，<strong>模型 B</strong> 以 31 ms（验证集）/ 44 ms（测试集）的延迟换取测试集第一的 89.7 % 准确率，是当前综合性价比最高的生产候选方案。
      </p>

      <h3>三、统计口径与可复现说明</h3>
      <p>
        ${esc(r.method)} 当前聚焦项 <strong>${esc(focusName)}</strong> 的读数为 <strong>${esc(fmtVal(r, r.values[state.focusIndex]))}</strong>，对应相对基线得分差为 <strong>${esc(fmtVal(deltaVal, deltaVal.values[state.focusIndex]))}</strong>。您可以向下继续滚动正文，观察文字自然穿过悬浮玻璃输入栏底部，同时在输入栏中键入草稿并反复切换指标、样本组或右侧收展，验证输入内容与所选状态完整保留。
      </p>
    `;
  }

  function renderUserTurns() {
    const container = $('#userTurns');
    if (!state.userTurns.length) {
      container.innerHTML = '';
      return;
    }
    container.innerHTML = state.userTurns.map(turn => `
      <div class="oe-bubble-user">${esc(turn.q)}</div>
      <div class="oe-answer">
        ${rich(turn.a)}
        <span class="oeb-turn-tag">${esc(turn.context)}</span>
      </div>
    `).join('');
  }

  /* ========================================================================
     2. Proposal B Dynamic Composer Rendering & Sliding Indicator
     ======================================================================== */
  function buildTabDefs() {
    const metricObj = BENCH_DATA.metrics[state.metric];
    const groupObj = BENCH_DATA.groups[state.group];
    const tabs = [
      { id: 'metric', key: '指标', text: metricObj.label, icon: 'compare' },
      { id: 'group', key: '样本组', text: groupObj.label, icon: 'filter' }
    ];
    if (state.selectedRows.length) {
      tabs.push({
        id: 'selection',
        key: '选区',
        text: `${state.selectedRows.length} 项`,
        icon: 'table',
        count: state.selectedRows.length
      });
    }
    return tabs;
  }

  function renderTabs() {
    const rail = $('#tabsRail');
    const slider = $('#tabSlider');
    const defs = buildTabDefs();

    // Remove old tab buttons while preserving #tabSlider
    rail.querySelectorAll('.oeb-tab').forEach(el => el.remove());

    defs.forEach(t => {
      const active = state.expanded && state.activeTab === t.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'oeb-tab';
      btn.id = `tab-${t.id}`;
      btn.dataset.tab = t.id;
      btn.setAttribute('aria-controls', 'shelfTray');
      btn.setAttribute('aria-expanded', String(active));
      btn.setAttribute('title', `${t.key} · ${t.text}`);
      btn.innerHTML = `
        ${ico(t.icon)}
        <span class="oeb-tab-key">${esc(t.key)} ·</span>
        <span class="oeb-tab-text">${esc(t.text)}</span>
        ${t.count ? `<span class="oeb-tab-count">${t.count}</span>` : ''}
      `;
      rail.appendChild(btn);
    });

    // Ensure slider stays inside rail
    if (!slider.parentNode) rail.prepend(slider);
    syncSliderPosition();
  }

  function syncSliderPosition() {
    const slider = $('#tabSlider');
    const activeBtn = state.expanded ? $(`#tab-${state.activeTab}`) : null;
    if (!activeBtn) {
      slider.dataset.visible = 'false';
      return;
    }
    slider.style.width = `${activeBtn.offsetWidth}px`;
    slider.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
    slider.dataset.visible = 'true';
  }

  function renderPanel(swapping = false) {
    const panel = $('#panel');
    const swapCls = swapping ? ' is-swapping' : '';

    if (state.activeTab === 'metric') {
      panel.innerHTML = `
        <div class="oeb-options${swapCls}" role="group" aria-label="切换评估指标">
          ${BENCH_DATA.metrics.map(m => `
            <button
              type="button"
              class="oeb-opt-btn"
              data-metric="${m.id}"
              aria-pressed="${state.metric === m.id}"
            >
              ${ico('compare')}
              <span>${esc(m.label)}</span>
              <span class="oeb-opt-hint">${esc(m.shortHint)}</span>
            </button>
          `).join('')}
        </div>
      `;
    } else if (state.activeTab === 'group') {
      panel.innerHTML = `
        <div class="oeb-options${swapCls}" role="group" aria-label="切换样本组">
          ${BENCH_DATA.groups.map(g => `
            <button
              type="button"
              class="oeb-opt-btn"
              data-group="${g.id}"
              aria-pressed="${state.group === g.id}"
            >
              ${ico('filter')}
              <span>${esc(g.label)}</span>
              <span class="oeb-opt-hint">${esc(g.hint)}</span>
            </button>
          `).join('')}
        </div>
      `;
    } else if (state.activeTab === 'selection') {
      const names = state.selectedRows.map(i => BENCH_DATA.labels[i]).join('、');
      panel.innerHTML = `
        <div class="oeb-selection-row${swapCls}">
          <span>已选方案：<strong>${esc(names)}</strong></span>
          <div class="oeb-selection-actions">
            <button type="button" class="oeb-opt-btn" data-action="carry" aria-pressed="${state.carried}">
              ${ico('check')}<span>${state.carried ? '已带入下一问' : '带入追问'}</span>
            </button>
            <button type="button" class="oeb-opt-btn" data-action="clearRows">
              ${ico('close')}<span>清空</span>
            </button>
          </div>
        </div>
      `;
    } else if (state.activeTab === 'add') {
      panel.innerHTML = `
        <div class="oeb-options${swapCls}" role="group" aria-label="添加上下文操作">
          <button type="button" class="oeb-opt-btn" data-action="toggleCite" aria-pressed="${state.cited}">
            ${ico('quote')}<span>${state.cited ? '已引用本轮依据' : '引用本轮依据'}</span>
          </button>
          <button type="button" class="oeb-opt-btn" data-action="insertCompare">
            ${ico('circle-check')}<span>插入对比草稿</span>
          </button>
          <button type="button" class="oeb-opt-btn" data-action="openTable">
            ${ico('table')}<span>${state.asTable ? '切回柱状图' : '打开数据表勾选'}</span>
          </button>
        </div>
      `;
    }
  }

  function syncComposerChrome(swapping = false) {
    const dock = $('#dock');
    const collapseBtn = $('#collapseBtn');
    const addBtn = $('#addBtn');
    const specText = $('#specStateText');

    dock.dataset.state = state.expanded ? 'expanded' : 'compact';

    collapseBtn.setAttribute('aria-expanded', String(state.expanded));
    $('#shelfTray').inert = !state.expanded;
    const foldLabel = state.expanded ? '收起操控区' : '展开操控区';
    collapseBtn.setAttribute('aria-label', foldLabel);
    collapseBtn.setAttribute('title', foldLabel);

    addBtn.setAttribute('aria-expanded', String(state.expanded && state.activeTab === 'add'));

    const sourceCount = 1 + state.userTurns.length + (state.cited ? 1 : 0);
    conversationContent($("#source"),ico,{sourceId:"sourcesBtn",count:sourceCount,selectedId:"contentRows",selected:state.selectedRows.length});

    const isMobile = window.innerWidth <= 900;
    if (isMobile) {
      specText.textContent = state.expanded ? '展开 · 宽档' : '收起 · 窄档';
    } else {
      specText.textContent = state.expanded ? '展开 640px' : '收起 432px';
    }

    renderTabs();
    renderPanel(swapping);
    syncSendState();

    // Re-sync tab slider on next frame after layout settles
    requestAnimationFrame(syncSliderPosition);
  }

  function syncSendState() {
    const input = $('#ask');
    $('#sendBtn').disabled = !input.value.trim();
  }

  /* ========================================================================
     3. State Transitions (Preserving Input Value & Selections)
     ======================================================================== */
  function setExpanded(nextExpanded, nextTab) {
    const wasExpanded = state.expanded;
    const prevTab = state.activeTab;

    if (nextExpanded) {
      state.expanded = true;
      state.activeTab = nextTab || state.lastTab || 'metric';
      if (state.activeTab !== 'add') state.lastTab = state.activeTab;
    } else {
      if (state.activeTab !== 'add') state.lastTab = state.activeTab;
      state.expanded = false;
    }

    const swapping = wasExpanded && state.expanded && prevTab !== state.activeTab;
    syncComposerChrome(swapping);
  }

  function selectMetric(idx) {
    if (state.metric === idx) return;
    state.metric = idx;
    const r = currentResult();
    state.focusIndex = r.focus;
    renderConversation();
    syncComposerChrome(false);
    const hasDraft = Boolean($('#ask').value.trim());
    showToast(`指标已切换为 ${BENCH_DATA.metrics[idx].label}${hasDraft ? ' · 输入已保留' : ''}`);
  }

  function selectGroup(idx) {
    if (state.group === idx) return;
    state.group = idx;
    const r = currentResult();
    state.focusIndex = r.focus;
    renderConversation();
    syncComposerChrome(false);
    const hasDraft = Boolean($('#ask').value.trim());
    showToast(`样本组已切换为 ${BENCH_DATA.groups[idx].label}${hasDraft ? ' · 输入已保留' : ''}`);
  }

  function submitQuestion() {
    const input = $('#ask');
    const q = input.value.trim();
    if (!q) return;

    const r = currentResult();
    const metricLabel = BENCH_DATA.metrics[state.metric].label;
    const groupLabel = BENCH_DATA.groups[state.group].label;
    const focusName = BENCH_DATA.labels[state.focusIndex];
    const focusVal = fmtVal(r, r.values[state.focusIndex]);
    const carriedNote = state.carried && state.selectedRows.length
      ? ` 已带入勾选方案（${state.selectedRows.map(i => BENCH_DATA.labels[i]).join('、')}）。`
      : '';
    const citeNote = state.cited ? ' 已引用本轮评估依据。' : '';

    const answer = `基于当前 **${groupLabel} · ${metricLabel}**（聚焦 **${focusName} ${focusVal}**）生成本地演示回复：${r.answer.replace(/\*\*/g, '')}${carriedNote}${citeNote}`;

    state.userTurns.push({
      q,
      a: answer,
      context: `${groupLabel} · ${metricLabel}`
    });

    input.value = '';
    input.parentElement.dispatchEvent(new Event('oe-sent'));
    syncSendState();
    renderUserTurns();
    syncComposerChrome(false);
    showToast('已追加一轮分析');

    const scroller = $('#scroll');
    requestAnimationFrame(() => {
      scroller.scrollTo({ top: scroller.scrollHeight, behavior: state.reducedMotion ? 'auto' : 'smooth' });
    });
  }

  /* ========================================================================
     4. Modals (Sources Drawer & Proposal B Spec Inspector)
     ======================================================================== */
  function openModal(title, html, isDrawer = false) {
    const dialog = $('#modal');
    dialog.className = isDrawer ? 'oe-drawer' : 'oe-dialog';
    $('#modalBody').innerHTML = `
      <div class="oe-dialog-head">
        <h3 id="modalTitle">${esc(title)}</h3>
        <button type="button" class="oe-btn oe-quiet icon" data-action="closeModal" aria-label="关闭" title="关闭">${ico('close')}</button>
      </div>
      ${html}
    `;
    if (!dialog.open) dialog.showModal();
  }

  function openSourcesDrawer() {
    const r = currentResult();
    openModal('来源与依据', `
      <p><strong>${esc(r.scope)} · ${esc(r.title)}</strong></p>
      <p>${esc(r.method)}</p>
      <p style="color:var(--oe-muted);font:var(--oe-meta)">记录标识：${esc(r.id)} · 模型对照样本 示例 01</p>
      <ul class="oeb-materials">
        ${BENCH_DATA.materials.map(m => `
          <li>
            <span><strong>${esc(m.title)}</strong> · ${esc(m.category)}</span>
            <span class="oeb-badge" data-tone="${m.tone}">${esc(m.state)}</span>
          </li>
        `).join('')}
      </ul>
      <div class="oe-dialog-foot">
        <button type="button" class="oe-btn oe-quiet primary" data-action="closeModal">完成</button>
      </div>
    `, true);
  }

  function openSpecDialog() {
    const actualWidth = Math.round($('#dock').getBoundingClientRect().width);
    openModal('方案 B · 双档精炼胶囊与两拍错序过渡', `
      <p>面向 OneEarth 研究工作台独立设计的第二版动态 Composer：</p>
      <ul class="oeb-spec-list">
        <li><span>桌面展开宽度</span><strong>640 px（较 744 px 缩窄 104 px）</strong></li>
        <li><span>桌面收起宽度</span><strong>432 px（再收窄 208 px / -32.5%）</strong></li>
        <li><span>当前实测渲染宽度</span><strong>${actualWidth} px（${state.expanded ? '展开态' : '收起态'}）</strong></li>
        <li><span>展开节奏（300 ms）</span><strong>先扩宽展轨，55 ms 后选项错序上浮</strong></li>
        <li><span>收起节奏（250 ms）</span><strong>选项先淡出折轨，48 ms 后再向内收缩</strong></li>
        <li><span>对话滚动区</span><strong>延至窗口底 0px，文字全程不让位不重排</strong></li>
      </ul>
      <div class="oe-dialog-foot">
        <button type="button" class="oe-btn oe-quiet" data-action="toggleFromModal">${state.expanded ? '切换至收起 432px' : '切换至展开 640px'}</button>
        <button type="button" class="oe-btn oe-quiet primary" data-action="closeModal">关闭</button>
      </div>
    `, false);
  }

  /* ========================================================================
     5. Event Wiring
     ======================================================================== */
  function initStaticIcons() {
    $('#collapseBtn').innerHTML = ico('chevron-down');
    $('#addBtn').innerHTML = ico('plus');
    $('#sendBtn').innerHTML = ico('send');
  }

  document.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;

    // Shelf tab click
    if (btn.dataset.tab) {
      const targetTab = btn.dataset.tab;
      if (state.expanded && state.activeTab === targetTab) {
        setExpanded(false);
      } else {
        setExpanded(true, targetTab);
      }
      return;
    }

    // Metric option click (准确率 / 响应时间 / 得分差)
    if (btn.dataset.metric !== undefined) {
      selectMetric(Number(btn.dataset.metric));
      return;
    }

    // Group option click (验证集 / 测试集)
    if (btn.dataset.group !== undefined) {
      selectGroup(Number(btn.dataset.group));
      return;
    }

    // Switch group from follow-up chip
    if (btn.dataset.switchGroup !== undefined) {
      selectGroup(Number(btn.dataset.switchGroup));
      return;
    }

    // Follow-up prompt chip
    if (btn.dataset.prompt) {
      const input = $('#ask');
      input.value = btn.dataset.prompt;
      syncSendState();
      input.focus();
      showToast('已填入追问草稿，可继续编辑或直接发送');
      return;
    }

    // Chart bar / table row focus
    if (btn.dataset.bar !== undefined) {
      state.focusIndex = Number(btn.dataset.bar);
      renderConversation();
      return;
    }

    // Named actions
    const id = btn.id || btn.dataset.action;
    switch (id) {
      case 'collapseBtn':
        setExpanded(!state.expanded);
        break;
      case 'addBtn':
        if (state.expanded && state.activeTab === 'add') {
          setExpanded(true, state.lastTab || 'metric');
        } else {
          setExpanded(true, 'add');
        }
        break;
      case 'sendBtn':
        submitQuestion();
        break;
      case 'contentRows':
        setExpanded(true,'selection');
        break;
      case 'sourcesBtn':
      case 'sources':
        openSourcesDrawer();
        break;
      case 'specBtn':
        openSpecDialog();
        break;
      case 'motionBtn':
        state.reducedMotion = !state.reducedMotion;
        document.documentElement.dataset.reducedMotion = String(state.reducedMotion);
        btn.setAttribute('aria-pressed', String(state.reducedMotion));
        showToast(state.reducedMotion ? '已开启减弱动效预览' : '已恢复标准两拍过渡');
        break;
      case 'toggleTableBtn':
      case 'openTable':
        state.asTable = !state.asTable;
        renderConversation();
        if (id === 'openTable') syncComposerChrome(false);
        break;
      case 'toggleCite':
        state.cited = !state.cited;
        syncComposerChrome(false);
        showToast(state.cited ? '已附带本轮依据' : '已取消依据引用');
        break;
      case 'insertCompare': {
        const input = $('#ask');
        const r = currentResult();
        input.value = `请对比${r.scope}中模型 A、模型 B 与模型 D 的${r.title}表现`;
        syncSendState();
        input.focus();
        showToast('已插入对比草稿');
        break;
      }
      case 'carry':
        state.carried = !state.carried;
        syncComposerChrome(false);
        showToast(state.carried ? '所选方案将随下一问带入' : '已取消自动带入');
        break;
      case 'clearRows':
        state.selectedRows = [];
        state.carried = false;
        if (state.activeTab === 'selection') state.activeTab = 'metric';
        renderConversation();
        syncComposerChrome(false);
        showToast('已清空方案选区');
        break;
      case 'resetTurnsBtn':
        state.userTurns = [];
        renderUserTurns();
        syncComposerChrome(false);
        showToast('已重置追加对话');
        break;
      case 'toggleFromModal':
        $('#modal').close();
        setExpanded(!state.expanded);
        break;
      case 'closeModal':
        $('#modal').close();
        break;
    }
  });

  document.addEventListener('change', e => {
    const chk = e.target;
    if (chk.dataset.rowCheck === undefined) return;
    const idx = Number(chk.dataset.rowCheck);
    if (chk.checked) {
      if (!state.selectedRows.includes(idx)) {
        state.selectedRows = [...state.selectedRows, idx].sort((a, b) => a - b);
      }
    } else {
      state.selectedRows = state.selectedRows.filter(i => i !== idx);
      if (!state.selectedRows.length) {
        state.carried = false;
        if (state.activeTab === 'selection') state.activeTab = 'metric';
      }
    }
    renderConversation();
    syncComposerChrome(false);
  });

  $('#ask').addEventListener('input', syncSendState);

  $('#ask').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing && !e.shiftKey) {
      e.preventDefault();
      submitQuestion();
    }
  });

  document.addEventListener('keydown', e => {
    if ($('#modal').open) return;
    if (e.key === 'Escape' && state.expanded) {
      setExpanded(false);
    }
  });

  // Keep sliding tab indicator aligned after width animation and viewport resizes
  $('#dock').addEventListener('transitionend', e => {
    if (e.propertyName === 'width') syncSliderPosition();
  });

  window.addEventListener('resize', () => {
    syncComposerChrome(false);
  });

  // Boot
  new ResizeObserver(()=>{
    document.body.style.setProperty('--reserve',Math.ceil(innerHeight-$('#dock').getBoundingClientRect().top)+'px')
  }).observe($('#dock'))
  initStaticIcons();
  renderConversation();
  syncComposerChrome(false);

  // Enable transitions after first paint so initial load has zero flash
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      $('#dock').dataset.ready = 'true';
      syncSliderPosition();
    });
  });
})();

if(parent!==window){
 const dock=document.getElementById('dock')
 const sayWidth=()=>parent.postMessage({name:'oe-composer-b',width:dock.offsetWidth,mode:dock.dataset.state},'*')
 new ResizeObserver(sayWidth).observe(dock)
}
