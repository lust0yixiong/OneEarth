/* OneEarth V2.0 RC-2 candidate · Controller for embedded single-document app.html in root index.html */
(() => {
  const frame = document.getElementById('v20StageFrame');
  const tabs = document.querySelectorAll('.v20-stage-tabs button[data-act]');
  const fsLink = document.getElementById('v20StageFull');
  const stateEl = document.getElementById('v20StageState');
  if (!frame || !tabs.length) return;

  const meta = {
    earth:   ['真地球引擎 · 零 iframe · 连续缩放 1×→8.6×', 'app.html'],
    network: ['H3 网格双向高亮 · DOI 与 32 研究问题',      'app.html'],
    rain:    ['同球缩放 6.2× · 降水热力 + 逐时交互',      'app.html'],
    nwp:     ['05A.2 数据表 · 多字段核对', 'app.html?task=nwp'],
    sources: ['原地来源画布 · 完整时段区间与回执',        'app.html'],
    grace:   ['华北 4.8× · 负距平折线断开与缺测表',       'app.html'],
    bench:   ['模型评估 · 指标与样本组', 'app.html?task=bench'],
    audit:   ['资料清点 · 居中核对与选行', 'app.html?task=audit']
  };

  const setActive = (act) => {
    tabs.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.act === act)));
    const info = meta[act] || meta.earth;
    if (stateEl) stateEl.textContent = info[0];
    if (fsLink) fsLink.href = info[1];
  };

  tabs.forEach(btn => {
    btn.addEventListener('click', () => {
      const act = btn.dataset.act;
      setActive(act);
      try {
        frame.contentWindow?.postMessage({ oeAct: act }, '*');
      } catch (_) {
        frame.src = 'app.html';
      }
    });
  });
})();
