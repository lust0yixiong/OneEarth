/* OneEarth V2.1 · 05A.3 ResourceList (variant="by-question")
 * Modular renderer supporting:
 *   - 3 modes: Compact (48px pill) / Expanded (48px head + 0 checkboxes + 40px foot) / Canvas (50/page + checkboxes)
 *   - Scope parity (scopeIds) between Conversation card and Operation Canvas
 *   - Group-preserving sorts (default / date / field) + explicit flat_date + cross-page continuation badge (.rl-cont)
 *   - Strictly decoupled cues: peek (.rl-peek) | locate (.is-located) | check (.is-marked)
 */
(() => {
  'use strict';

  const SORT_OPTIONS = [
    ['default', '按问题归组'],
    ['date', '按最新资料发布年'],
    ['field', '按学科归组'],
    ['flat_date', '逐条按发布年']
  ];

  function groupRecordsByQuestion(records) {
    const seen = new Map();
    const groups = [];
    for (const x of records) {
      if (!seen.has(x.q)) {
        const bucket = [];
        seen.set(x.q, bucket);
        groups.push(bucket);
      }
      seen.get(x.q).push(x);
    }
    return groups;
  }

  function sortRecords(records, sortMode, adapter) {
    const arr = [...records];
    if (sortMode === 'flat_date') {
      return arr.sort((a, b) => (b.year || 0) - (a.year || 0) || a.id - b.id);
    }
    const groups = groupRecordsByQuestion(arr);
    if (sortMode === 'date') {
      for (const g of groups) g.sort((a, b) => (b.year || 0) - (a.year || 0) || a.id - b.id);
      groups.sort((ga, gb) => {
        const ya = Math.max(...ga.map(r => r.year || 0));
        const yb = Math.max(...gb.map(r => r.year || 0));
        return yb - ya || ga[0].id - gb[0].id;
      });
    } else if (sortMode === 'field') {
      groups.sort((ga, gb) =>
        (adapter.TOPICS[ga[0].topic] || '').localeCompare(adapter.TOPICS[gb[0].topic] || '', 'zh')
        || ga[0].q.localeCompare(gb[0].q)
      );
    }
    return groups.flat();
  }

  function renderRow(x, opts) {
    const {
      adapter, state, svgIcon, iconBtn, hasInStudySet, recordVisibleInYear,
      firstOfGroup = true, lastOfGroup = true, isContinuation = false,
      groupSize = 1, canvas = false, rowNum = null, visSet = null
    } = opts;
    const { esc, trimClean, ROLES, VERIFIED_RECS } = adapter;
    const isLoc = state.locatedRecId === x.id;
    const isChecked = canvas && state.selectedIds.has(x.id);
    const peeking = state.peekRecId === x.id;
    const savedEv = hasInStudySet('evidence', String(x.id));
    const swWarn = adapter.isSoftwarePrimaryObs(x);
    const qz = adapter.summarizeQuestionZh(x);
    const rp = adapter.extractRegionPeriodZh(x);
    const placePeriod = [rp.region, rp.period].filter(Boolean).join(' · ');
    const m = adapter.metaObject(x.doi);
    const vRec = VERIFIED_RECS[x.id];
    const fullGroup = (adapter.qMap.get(x.q) || [x]).filter(recordVisibleInYear);
    const fullGroupDois = new Set(fullGroup.map(r => r.doi)).size;
    const titleCmd = canvas ? 'openEvidence' : 'peekRec';

    return `
      <article class="rl-item ${isLoc ? 'is-located' : ''} ${isChecked ? 'is-marked' : ''} ${!firstOfGroup ? 'is-group-member' : ''}" data-rec-hover="${x.id}" data-qk="${esc(x.q)}" ${rowNum != null ? `data-row-idx="${rowNum}"` : ''}>
        ${canvas ? `<label class="rl-check"><input type="checkbox" data-pick="${x.id}" aria-label="勾选 ${esc(adapter.shortDatasetTitle(x))}" ${isChecked ? 'checked' : ''}></label>` : ''}
        <div class="rl-item-body">
          ${firstOfGroup ? `
            <div class="rl-q">
              ${rowNum != null ? `<span class="rl-ord">#${rowNum}</span>` : ''}
              <button type="button" class="rl-title" data-cmd="${titleCmd}" data-key="${x.id}" ${!canvas ? `aria-expanded="${peeking}" aria-controls="rl-peek-${x.id}"` : ''}>${esc(qz.text)}${isContinuation ? '<span class="rl-cont" title="承接上一页同一研究问题">续</span>' : ''}</button>
            </div>` : ''}
          <div class="rl-rbody">
            <div class="rl-desc">
              <div class="rl-meta">
                ${(groupSize > 1 || fullGroupDois > 1) && x.r[12] ? `<span class="rl-sid">${esc(x.r[12])}</span>` : ''}
                <button type="button" class="rl-ds-link" data-cmd="${canvas ? 'openDataset' : 'peekRec'}" data-key="${canvas ? esc(x.doi) : x.id}" ${!canvas ? `aria-expanded="${peeking}" aria-controls="rl-peek-${x.id}"` : ''} title="${esc(x.r[6])}">${esc(adapter.shortDatasetTitle(x))}</button>
                ${placePeriod ? `<span class="rl-place-inline">${esc(placePeriod)}</span>` : ''}
                ${swWarn ? '<span class="de-badge de-badge-warn">待核查 · Software</span>' : ''}
                ${visSet && !visSet.has(x.id) ? '<span class="de-badge de-badge-muted">框选外</span>' : ''}
              </div>
              <p class="rl-role">${esc(adapter.summarizeUsageZh(x))}</p>
              ${lastOfGroup && fullGroupDois >= 2 ? `
                <div class="rl-group-bar">
                  <button type="button" class="rc-link de-link-gold de-link-tight" data-cmd="goldGroup" data-key="${x.id}">查看该问题的完整资料与地图（${fullGroupDois} 份资料） →</button>
                </div>` : ''}
            </div>
            <div class="rl-acts">
              ${iconBtn('openEvidence', 'paper', '核查原文依据', String(x.id))}
              ${iconBtn('focusRec', 'pin', isLoc ? '取消地图定位' : '在地图定位', String(x.id), `aria-pressed="${isLoc}"`)}
              ${iconBtn('saveEvidence', 'bookmark', savedEv ? '已收藏，查看研究集' : '加入研究集', String(x.id), `aria-pressed="${savedEv}"`, savedEv ? 'is-saved' : '')}
            </div>
          </div>
          ${!canvas && peeking ? `
            <aside class="rl-peek" id="rl-peek-${x.id}" role="region" aria-label="临时预览">
              <div class="rl-peek-head">
                <b>${esc(ROLES[x.r[16]] || '其他用途')}${vRec?.step ? '　·　' + esc(vRec.step) : (x.r[19] ? '　·　' + esc(trimClean(x.r[19], 36)) : '')}</b>
                ${iconBtn('dismissPeek', 'close', '收起预览')}
              </div>
              <div>${esc(x.r[6])}</div>
              ${placePeriod ? `<div class="rl-compactmeta">${esc(placePeriod)}</div>` : ''}
              <div class="de-ep-meta">${esc(m.publisher || '发布机构未列')} · ${x.year} 年发布 · ${esc(x.doi)}</div>
              ${vRec?.note ? `<p class="rl-peek-note">${esc(vRec.note)}</p>` : (qz.isZhSummary && qz.rawRq ? `<p class="rl-peek-note">原文问题：${esc(qz.rawRq)}</p>` : '')}
              <div class="rl-peek-acts">
                <button type="button" class="rc-link de-link-tight" data-cmd="openEvidence" data-key="${x.id}">${svgIcon('paper')} 核对原文</button>
                <button type="button" class="rc-link de-link-tight" data-cmd="openDataset" data-key="${esc(x.doi)}">${svgIcon('database')} 数据详情</button>
                ${fullGroupDois >= 2 ? `<button type="button" class="rc-link de-link-gold de-link-tight" data-cmd="goldGroup" data-key="${x.id}">完整资料与地图 →</button>` : ''}
              </div>
            </aside>` : ''}
        </div>
      </article>`;
  }

  function renderCard(records, opts) {
    const {
      adapter, state, svgIcon, iconBtn, registerRlScope, hasInStudySet, recordVisibleInYear,
      title = '按科研问题浏览研究资料'
    } = opts;
    const { esc, fmt, TOPICS } = adapter;
    const sorted = sortRecords(records, state.rlSort, adapter);
    const rlScopeId = registerRlScope({ ids: sorted.map(x => x.id), title });
    const uniqQ = new Set(sorted.map(x => x.q)).size;
    const uniqD = new Set(sorted.map(x => x.doi)).size;
    const countText = sorted.length === uniqD
      ? `${fmt(uniqQ)} 个问题 · ${fmt(uniqD)} 份资料`
      : `${fmt(uniqQ)} 个问题 · ${fmt(uniqD)} 份资料（${fmt(sorted.length)} 条关联）`;
    const mini = state.rlCollapsed;
    const isGrouped = state.rlSort !== 'flat_date';

    const topicOpts = `<option value="-1">全部学科</option>${TOPICS.map((t, i) => `<option value="${i}" ${state.topicFilter === i ? 'selected' : ''}>${t}</option>`).join('')}`;
    const sortOpts = SORT_OPTIONS.map(([v, l]) => `<option value="${v}" ${state.rlSort === v ? 'selected' : ''}>${l}</option>`).join('');

    const slice = sorted.slice(0, state.listLimit);
    const rowsHtml = slice.map((x, i) => {
      const firstOfGroup = !isGrouped || i === 0 || slice[i - 1].q !== x.q;
      const lastOfGroup = !isGrouped || i === slice.length - 1 || slice[i + 1].q !== x.q;
      const groupSize = isGrouped ? slice.filter(r => r.q === x.q).length : 1;
      return renderRow(x, {
        adapter, state, svgIcon, iconBtn, hasInStudySet, recordVisibleInYear,
        firstOfGroup, lastOfGroup, groupSize, canvas: false
      });
    }).join('');

    return {
      sorted,
      html: `
        <section class="oe-object-card rl-card ${mini ? 'is-folded' : ''}" aria-label="${esc(title)}" data-rl-card>
          <div class="oe-object-head rl-bar">
            <div class="oe-object-lead rl-bar-lead">
              ${svgIcon('source-list')}
              <b>${esc(title)}</b>
              ${svgIcon('check', 'oe-icon oe-object-done rl-done')}
            </div>
            <div class="oe-object-acts rl-bar-acts">
              ${iconBtn('rlFold', mini ? 'chevron-down' : 'chevron-up', mini ? '展开列表' : '收起列表', '', `aria-expanded="${!mini}"`)}
              ${iconBtn('openRlCanvas', 'open-canvas', '在操作画布中打开（检索、勾选与分页）', rlScopeId)}
            </div>
          </div>
          ${mini ? '' : `
            <div class="rl-ctrl">
              <span class="rl-count" role="status">${countText}</span>
              <div class="rl-ctrl-group">
                <label class="rl-pick"><select id="deTopicSelect" aria-label="筛选学科">${topicOpts}</select>${svgIcon('chevron-down')}</label>
                <label class="rl-pick"><select id="deRlSortSelect" aria-label="排序方式">${sortOpts}</select>${svgIcon('chevron-down')}</label>
              </div>
            </div>
            <div class="rl-results">
              ${rowsHtml || '<div class="de-info">当前筛选条件下暂无匹配资料。</div>'}
            </div>
            ${sorted.length > state.listLimit ? `<div class="rl-more-bar"><button type="button" class="oe-btn" data-cmd="more">显示更多（已显示 ${fmt(state.listLimit)} / 剩余 ${fmt(sorted.length - state.listLimit)} 条）</button></div>` : ''}
            <footer class="oe-object-foot rl-foot">
              <span>来源　EarthNano 断言库</span>
              <div class="oe-object-foot-acts rl-foot-acts">
                ${iconBtn('copyRl', 'copy', '复制当前资料清单', rlScopeId)}
                ${iconBtn('exportRl', 'download', '导出当前资料 CSV', rlScopeId)}
              </div>
            </footer>`}
        </section>`
    };
  }

  function renderCanvas(opts) {
    const {
      cur, contextBase, visSet, isScopedCanvas, adapter, state, svgIcon, iconBtn,
      hasInStudySet, recordVisibleInYear
    } = opts;
    const { esc, fmt, clean, clamp, TOPICS } = adapter;
    const scopeSet = isScopedCanvas ? new Set(cur.scopeIds) : null;
    const base = scopeSet ? contextBase.filter(x => scopeSet.has(x.id)) : contextBase;
    const sortedBase = sortRecords(base, state.rlSort, adapter);
    const filterQ = clean(cur.filterText || '');
    const filtered = filterQ
      ? sortedBase.filter(x => x.text.includes(filterQ) || String(x.id) === filterQ || adapter.summarizeQuestionZh(x).text.toLowerCase().includes(filterQ) || adapter.shortDatasetTitle(x).toLowerCase().includes(filterQ))
      : sortedBase;
    const pageSize = cur.pageSize || 50;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    cur.page = clamp(cur.page || 1, 1, totalPages);
    const start = (cur.page - 1) * pageSize;
    const slice = filtered.slice(start, start + pageSize);
    const selTotal = state.selectedIds.size;
    const selInFiltered = filtered.filter(x => state.selectedIds.has(x.id)).length;
    const hasOutFilterSel = selTotal > 0 && selTotal !== selInFiltered;
    const isGrouped = state.rlSort !== 'flat_date';
    const topicOpts = `<option value="-1">全部学科</option>${TOPICS.map((t, i) => `<option value="${i}" ${state.topicFilter === i ? 'selected' : ''}>${t}</option>`).join('')}`;
    const sortOpts = SORT_OPTIONS.map(([v, l]) => `<option value="${v}" ${state.rlSort === v ? 'selected' : ''}>${l}</option>`).join('');

    const rowsHtml = slice.map((x, idx) => {
      const gIdx = start + idx + 1;
      const firstOfGroup = !isGrouped || idx === 0 || slice[idx - 1].q !== x.q;
      const lastOfGroup = !isGrouped || idx === slice.length - 1 || slice[idx + 1].q !== x.q;
      const isContinuation = isGrouped && idx === 0 && start > 0 && filtered[start - 1].q === x.q;
      return renderRow(x, {
        adapter, state, svgIcon, iconBtn, hasInStudySet, recordVisibleInYear,
        firstOfGroup, lastOfGroup, isContinuation, groupSize: 1, canvas: true, rowNum: gIdx, visSet
      });
    }).join('') || '<div class="de-info de-info-spaced">当前筛选下本轮暂无匹配资料。<div class="de-info-acts"><button type="button" class="rc-link" data-cmd="resetRlFilter">清除筛选</button></div></div>';

    return {
      filtered,
      slice,
      html: `
        <div class="oe-object-card rl-card is-canvas">
          <p class="de-lead-meta">操作画布 · 共 <strong>${fmt(base.length)}</strong> 条可定位关联${isScopedCanvas && base.length < contextBase.length ? `（当前卡片范围，本轮共 ${fmt(contextBase.length)} 条 · <button type="button" class="rc-link de-link-inline" data-cmd="expandCanvasScope">查看全部 ${fmt(contextBase.length)} 条</button>）` : ''}${visSet ? `（当前地图框选命中 ${fmt(visSet.size)} 条，依据总数不变）` : ''}。支持检索、分页（${pageSize} 条/页）、勾选批量收藏或按 DOI 合并带入追问。</p>
          <div class="rl-ctrl">
            <input type="search" class="de-list-search" id="deRcListFilter" value="${esc(cur.filterText || '')}" placeholder="筛选当前 ${fmt(base.length)} 条资料（问题 / 资料名 / DOI / 记录号）…" aria-label="筛选本轮依据">
            <div class="rl-ctrl-group">
              <label class="rl-pick"><select id="deTopicSelect" aria-label="筛选学科">${topicOpts}</select>${svgIcon('chevron-down')}</label>
              <label class="rl-pick"><select id="deRlSortSelect" aria-label="排序方式">${sortOpts}</select>${svgIcon('chevron-down')}</label>
              <span class="de-ep-meta">第 ${cur.page} / ${totalPages} 页</span>
            </div>
          </div>
          <div class="rl-sel">
            <span>已选 <strong>${fmt(selTotal)}</strong> 项${hasOutFilterSel ? '（含筛选外）' : ''}</span>
            <span class="rl-spacer"></span>
            ${selTotal > 0
              ? `<button type="button" class="rc-link" data-cmd="clearSelection">清空</button>
                 <button type="button" class="oe-btn" data-cmd="saveSelected">${svgIcon('bookmark')} 加入研究集</button>
                 <button type="button" class="oe-btn oe-primary" data-cmd="carrySelected">带入追问</button>`
              : `<button type="button" class="rc-link" data-cmd="rlSelectPage">选择本页 (${slice.length})</button>`}
          </div>
          <div class="rl-results">${rowsHtml}</div>
          ${totalPages > 1 ? `
            <div class="de-pager">
              <span>显示 #${start + 1}–#${Math.min(start + slice.length, filtered.length)} / 共 ${fmt(filtered.length)} 条</span>
              <div class="de-pager-btns">
                <button type="button" class="oe-btn" data-cmd="srcPage" data-key="1" ${cur.page <= 1 ? 'disabled' : ''}>首页</button>
                <button type="button" class="oe-btn" data-cmd="srcPage" data-key="${cur.page - 1}" ${cur.page <= 1 ? 'disabled' : ''}>上一页</button>
                <button type="button" class="oe-btn" data-cmd="srcPage" data-key="${cur.page + 1}" ${cur.page >= totalPages ? 'disabled' : ''}>下一页</button>
                <button type="button" class="oe-btn" data-cmd="srcPage" data-key="${totalPages}" ${cur.page >= totalPages ? 'disabled' : ''}>末页 (#${fmt(filtered.length)})</button>
              </div>
            </div>` : ''}
        </div>`
    };
  }

  function exportRecords(list, copyOnly, adapter, toast) {
    if (!list.length) { toast('当前没有可导出的研究资料'); return; }
    if (copyOnly) {
      const txt = list.map(x => `${adapter.summarizeQuestionZh(x).text}\n${adapter.shortDatasetTitle(x)} · ${adapter.summarizeUsageZh(x)}\nhttps://doi.org/${x.doi}`).join('\n\n');
      navigator.clipboard?.writeText(txt).then(() => toast(`已复制 ${list.length} 条研究关联`)).catch(() => toast('浏览器未允许剪贴板，请使用导出 CSV'));
      return;
    }
    const headers = ['科研问题（中文概述或原字段）', '研究问题原字段', '资料名称', '资料用途', '数据 DOI', '发布年', '论文 DOI', '问题编号', '问题出处', '记录号'];
    const enc = v => '"' + String(v ?? '').replaceAll('"', '""') + '"';
    const rows = [headers, ...list.map(x => [adapter.summarizeQuestionZh(x).text, x.r[11], x.r[6], adapter.summarizeUsageZh(x), x.doi, x.year, x.r[8], x.r[10], x.r[13], x.id])];
    const blob = new Blob(['\uFEFF' + rows.map(r => r.map(enc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'OneEarth-研究材料清单.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1800);
    toast(`已导出 ${list.length} 条研究关联 CSV`);
  }

  window.OEResourceListQ = { SORT_OPTIONS, groupRecordsByQuestion, sortRecords, renderRow, renderCard, renderCanvas, exportRecords };
})();
