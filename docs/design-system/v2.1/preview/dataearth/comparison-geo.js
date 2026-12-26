/* OneEarth V2.1 · 05A.2 DataTable / Comparison (variant="comparison-geo")
 * Modular renderer enforcing:
 *   - 3 modes: Compact (48px white pill) / Expanded (48px white head + 0 checkboxes + 40px white foot)
 *              / Canvas (single 48px head, 0 outer foot, checkboxes + .rl-sel batch bar ONLY here)
 *   - Strict entry-scope protection (scopedIds never leaks outside grid or regional query)
 *   - Explicit global expansion & lossless returnCtx; keyboard navigation (ArrowLeft/Right, Enter, Esc)
 */
(() => {
  'use strict';

  function getContext(arc, { adapter, state, getContextBaseRecords, getVisibleRecords, recordVisibleInYear }) {
    const m = arc?.doi ? adapter.metaObject(arc.doi) : null;
    const base = getContextBaseRecords();
    const vis = getVisibleRecords();
    const totalCells = new Set(vis.map(x => x.grid)).size;
    const totalPapers = new Set(vis.map(x => x.p)).size;
    const globalDoiRecs = arc?.doi
      ? (adapter.doiMap.get(arc.doi) || []).filter(x => recordVisibleInYear(x) && (state.topicFilter < 0 || x.topic === state.topicFilter))
      : [];
    const globalPapers = new Set(globalDoiRecs.map(x => x.p)).size;
    const isScoped = Array.isArray(arc?.scopedIds) && arc.scopedIds.length > 0 && base.length < globalDoiRecs.length;
    const canShrink = !arc?.scopedIds && Array.isArray(arc?.savedScopeIds) && arc.savedScopeIds.length > 0;
    const pairEndpoints = [['A', arc?.recA, arc?.cellA], ['B', arc?.recB, arc?.cellB]]
      .filter(([, rec]) => rec && vis.some(r => r.id === rec.id));
    const hasGenericNext = vis.length >= 3 && totalPapers >= 2 && (arc?.doi !== '10.24381/cds.adbb2d47' || isScoped);
    const shortTitle = arc?.recA
      ? adapter.trimClean(adapter.shortDatasetTitle(arc.recA), 24)
      : adapter.trimClean(m?.title || arc?.doi || '共用 DOI', 24);
    return { m, base, vis, totalCells, totalPapers, globalDoiRecs, globalPapers, isScoped, canShrink, pairEndpoints, hasGenericNext, shortTitle };
  }

  function renderCard(arc, deps) {
    const {
      canvas = false, adapter, state, svgIcon, iconBtn, hasInStudySet,
      recordVisibleInYear, rlRenderer
    } = deps;
    const { esc, fmt, ROLES, coordsText, bboxText } = adapter;
    const ctx = getContext(arc, deps);
    const { m, vis, totalCells, totalPapers, globalPapers, isScoped, canShrink, pairEndpoints, hasGenericNext, shortTitle } = ctx;
    if (!pairEndpoints.length) return '';

    const folded = !canvas && state.cmpCollapsed;
    const cardTitle = `双端对照 · ${shortTitle}（${fmt(totalPapers)} 篇）`;
    const scopeMeta = `${totalCells === 1 ? '同格共用同一 DOI' : '跨区共用同一 DOI'} · ${isScoped ? `${arc.scopeLabel || '已限定入口范围'}（${fmt(totalPapers)} / 全库 ${fmt(globalPapers)} 篇）` : `${fmt(totalPapers)} 篇论文 · ${fmt(totalCells)} 个网格`}`;
    const scopeCtrlBtn = isScoped
      ? `<button type="button" class="rc-link de-link-tight" data-cmd="expandArcToGlobal">扩展到全库 ${fmt(globalPapers)} 篇 →</button>`
      : (canShrink ? `<button type="button" class="rc-link de-link-tight" data-cmd="shrinkArcToScope">回到${esc(arc.savedScopeLabel || '原范围')}（${fmt(arc.savedScopeIds.length)} 条）</button>` : '');

    const epsHtml = folded ? '' : pairEndpoints.map(([side, rec, cell]) => {
      const focused = arc.focusedSide === side;
      const marked = canvas && state.selectedIds.has(rec.id);
      const swWarn = adapter.isSoftwarePrimaryObs(rec);
      const savedEv = hasInStudySet('evidence', String(rec.id));
      const qz = adapter.summarizeQuestionZh(rec);
      const rp = adapter.extractRegionPeriodZh(rec);
      return `
        <section class="rc-cmp-ep ${focused ? 'is-focused' : ''} ${marked ? 'is-marked' : ''}" data-side="${side}" data-rec-hover="${rec.id}" tabindex="0" aria-label="端点 ${side}：${esc(rp.region)}">
          <div class="rc-cmp-ep-top">
            ${canvas ? `<label class="rl-check"><input type="checkbox" data-pick="${rec.id}" aria-label="勾选端点 ${side}" ${marked ? 'checked' : ''}></label>` : ''}
            <span class="cmp-side-tag" aria-hidden="true">${side}</span>
            <span class="cmp-region">${esc(rp.region)}</span>
            <span class="cmp-role">${esc(ROLES[rec.r[16]] || '其他用途')}</span>
            ${swWarn ? '<span class="de-badge de-badge-warn">待核查 · Software</span>' : ''}
          </div>
          <p class="rc-cmp-q">${esc(qz.text)}</p>
          <dl class="rc-cmp-dl">
            <dt>数据作用</dt><dd>${esc(adapter.summarizeUsageZh(rec))}</dd>
            <dt>关键变量</dt><dd>${esc(adapter.summarizeVarsZh(rec))}</dd>
            <dt>问题标识</dt><dd>${esc(rec.r[10] || 'RQ')}（记录 #${rec.id}）· ${qz.isZhSummary ? '中文概述（参考）' : '原问题'}</dd>
          </dl>
          <details class="ep-details" ${canvas ? 'open' : ''}>
            <summary>英文题名、坐标与外包框 ▾</summary>
            <div class="de-ep-meta de-gap-sm">
              <strong>${esc(rec.r[9])}</strong><br>
              中心坐标：${cell ? coordsText(cell.lat, cell.lon) : coordsText(rec.lat, rec.lon)}<br>
              论文外包框示意：${bboxText(rec.r[1])}${rec.r[23] ? '<br>时空说明：' + esc(rec.r[23]) : ''}
            </div>
          </details>
          <div class="ep-actions">
            ${iconBtn('openEvidence', 'paper', '核查原文依据', String(rec.id))}
            ${iconBtn('openDataset', 'database', '打开目录详情', rec.doi)}
            ${iconBtn('focusEndpoint', 'pin', focused ? `取消定位端点 ${side}` : `在地球定位端点 ${side}`, side, `aria-pressed="${focused}"`)}
            ${iconBtn('saveEvidence', 'bookmark', savedEv ? '已收藏，查看研究集' : '加入研究集', String(rec.id), `aria-pressed="${savedEv}"`, savedEv ? 'is-saved' : '')}
          </div>
        </section>`;
    }).join('');

    if (canvas) {
      const selTotal = state.selectedIds.size;
      const others = vis.filter(x => x.id !== arc.recA?.id && x.id !== arc.recB?.id);
      return `
        <div class="oe-object-card rc-comparison-geo is-canvas" data-cmp-group>
          <div class="rl-sel">
            <span>已选 <strong>${fmt(selTotal)}</strong> 项</span>
            <span class="rl-spacer"></span>
            ${selTotal > 0
              ? `<button type="button" class="rc-link" data-cmd="clearSelection">清空</button>
                 <button type="button" class="oe-btn" data-cmd="saveSelected">${svgIcon('bookmark')} 加入研究集</button>
                 <button type="button" class="oe-btn oe-primary" data-cmd="carrySelected">带入追问</button>`
              : `<button type="button" class="rc-link" data-cmd="cmpSelectPair">勾选当前对照（A / B）</button>`}
          </div>
          <div class="cmp-ctrl">
            <span class="cmp-ctrl-meta">${esc(scopeMeta)}</span>
            ${scopeCtrlBtn ? `<div class="cmp-ctrl-acts">${scopeCtrlBtn}</div>` : ''}
          </div>
          <div class="rc-comparison" role="group" aria-label="端点 A 与端点 B 对照">${epsHtml}</div>
          ${arc.doi === '10.24381/cds.adbb2d47' && !state.brushIds && !isScoped ? `
            <div class="de-bar is-inline">
              <span class="de-ep-meta">切换代表对照：</span>
              <button type="button" class="de-pill" data-cmd="era5Pair" data-key="935,911" aria-pressed="${arc.recA?.id === 935 && arc.recB?.id === 911}">中国沿海海雾 ↔ 阿拉斯加北极风暴</button>
              <button type="button" class="de-pill" data-cmd="era5Pair" data-key="938,930" aria-pressed="${arc.recA?.id === 938 && arc.recB?.id === 930}">吕宋台风滑坡 ↔ 德国湾风暴潮</button>
              <button type="button" class="de-pill" data-cmd="era5Pair" data-key="947,1081" aria-pressed="${arc.recA?.id === 947 && arc.recB?.id === 1081}">华北土壤干旱 ↔ 华东热浪</button>
            </div>` : ''}
          ${others.length && rlRenderer ? `
            <div class="cmp-canvas-others">
              <div class="de-section-label"><span>当前范围内其余关联（${fmt(others.length)} 条，可勾选与当前端点合并带入）</span></div>
              <div class="rl-results">
                ${others.slice(0, 40).map((x, idx) => rlRenderer.renderRow(x, {
                  adapter, state, svgIcon, iconBtn, hasInStudySet, recordVisibleInYear,
                  firstOfGroup: true, lastOfGroup: true, groupSize: 1, canvas: true, rowNum: idx + 1
                })).join('')}
              </div>
              ${others.length > 40 ? `<p class="de-ep-meta de-gap-md">其余 ${fmt(others.length - 40)} 条可在「本轮依据」完整清单分页浏览。</p>` : ''}
            </div>` : ''}
        </div>`;
    }

    return `
      <section class="oe-object-card rc-comparison-geo ${folded ? 'is-folded' : ''}" aria-label="${esc(cardTitle)}" data-cmp-group>
        <div class="oe-object-head rc-cmp-head">
          <div class="oe-object-lead rc-cmp-head-lead">
            ${svgIcon('split-compare')}
            <b>${esc(cardTitle)}</b>
            ${svgIcon('check', 'oe-icon oe-object-done cmp-done')}
          </div>
          <div class="oe-object-acts rc-cmp-head-acts">
            ${iconBtn('cmpFold', folded ? 'chevron-down' : 'chevron-up', folded ? '展开双端对照' : '收起双端对照', '', `aria-expanded="${!folded}"`)}
            ${iconBtn('openCmpCanvas', 'open-canvas', '在操作画布中打开（勾选与批量带入）')}
          </div>
        </div>
        ${folded ? '' : `
          <div class="cmp-ctrl">
            <span class="cmp-ctrl-meta">${esc(scopeMeta)}</span>
            ${hasGenericNext || scopeCtrlBtn ? `<div class="cmp-ctrl-acts">${hasGenericNext ? iconBtn('nextDoiPair', 'arrow-left-right', isScoped ? `换一对对照（限当前 ${fmt(totalPapers)} 篇）` : '换一对研究对照') : ''}${scopeCtrlBtn}</div>` : ''}
          </div>
          <div class="rc-comparison" role="group" aria-label="端点 A 与端点 B 对照">${epsHtml}</div>
          <footer class="oe-object-foot rc-cmp-foot">
            <span>来源　EarthNano 断言库 · ${esc(arc.doi || '')}${m?.year ? `（${m.year} 年发布）` : ''}</span>
            <div class="oe-object-foot-acts rc-cmp-foot-acts">
              ${iconBtn('copyCmp', 'copy', '复制当前双端对照摘要')}
              ${iconBtn('exportCmp', 'download', '导出当前对照 CSV')}
            </div>
          </footer>`}
      </section>`;
  }

  function exportComparison(arc, copyOnly, adapter, toast, exportRecords) {
    if (!arc) return;
    const list = [arc.recA, arc.recB].filter(Boolean);
    if (!list.length) { toast('当前没有可导出的对照端点'); return; }
    if (copyOnly) {
      const lines = list.map((rec, i) => {
        const side = i === 0 ? 'A' : 'B';
        const rp = adapter.extractRegionPeriodZh(rec);
        return `端点 ${side}（${rp.region} · ${adapter.ROLES[rec.r[16]] || '其他用途'}）\n问题：${adapter.summarizeQuestionZh(rec).text}\n用途：${adapter.summarizeUsageZh(rec)}\nDOI：https://doi.org/${rec.doi}（记录 #${rec.id}）`;
      });
      navigator.clipboard?.writeText(lines.join('\n\n')).then(() => toast('已复制当前双端对照摘要')).catch(() => toast('浏览器未允许剪贴板，请使用导出 CSV'));
      return;
    }
    exportRecords(list, false, adapter, toast);
  }

  function handleKeydown(e, { state, onFocusSide, onClearSide }) {
    const ep = e.target.closest?.('.rc-cmp-ep[data-side]');
    if (!ep) return;
    const container = ep.closest('.rc-comparison');
    const eps = Array.from(container.querySelectorAll('.rc-cmp-ep[data-side]'));
    const idx = eps.indexOf(ep);
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault(); eps[(idx + 1) % eps.length]?.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault(); eps[(idx - 1 + eps.length) % eps.length]?.focus();
    } else if (e.key === 'Enter' && e.target === ep) {
      e.preventDefault();
      onFocusSide(ep.dataset.side, !!ep.closest('#objectStage'));
    } else if (e.key === 'Escape' && state.activeArc?.focusedSide) {
      e.preventDefault(); e.stopPropagation();
      onClearSide();
    }
  }

  window.OEComparisonGeo = { getContext, renderCard, exportComparison, handleKeydown };
})();
