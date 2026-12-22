/* OneEarth V2.0-agy · Fusion bridge connecting REAL home.html (OneEarth-12 dynamics) <-> REAL study.html (kit/activity/*) */
(() => {
  'use strict';
  if (window.parent && window.parent !== window) {
    document.body.dataset.embedded = 'true';
  }

  // Create lazy in-page overlay for the REAL study.html workbench (preserves globe rotation & #network state!)
  const overlay = document.createElement('section');
  overlay.id = 'oeWbOverlay';
  overlay.className = 'oe-wb-overlay';
  overlay.hidden = true;
  overlay.setAttribute('aria-label', 'OneEarth 研究工作台');
  overlay.innerHTML = `
    <div class="oe-wb-bar">
      <button type="button" class="oe-wb-back" id="oeWbBack">← 返回数据地球</button>
      <span class="oe-wb-label" id="oeWbLabel">研究工作台 · 真实组件</span>
      <a class="oe-wb-back" id="oeWbPop" href="study.html#rain" target="_blank" rel="noopener">新窗口 ↗</a>
    </div>
    <iframe id="oeWbFrame" class="oe-wb-frame" title="OneEarth 研究工作台"></iframe>
  `;
  document.body.append(overlay);

  const frame = overlay.querySelector('#oeWbFrame');
  const label = overlay.querySelector('#oeWbLabel');
  const pop = overlay.querySelector('#oeWbPop');
  const backBtn = overlay.querySelector('#oeWbBack');

  function openStudy(href, titleText, kind) {
    pop.href = href;
    label.textContent = titleText || '研究工作台 · 真实组件';
    const curSrc = frame.getAttribute('src') || '';
    const sameDoc = !overlay.hidden && curSrc.startsWith('study.html') && frame.contentWindow?.document;
    // Fast zero-flash in-place switching when study.html is already mounted!
    if (sameDoc && kind === 'sources' && curSrc.includes('#rain')) {
      const btn = frame.contentWindow.document.querySelector('#source button, #source [role="button"]');
      if (btn) { btn.click(); try { window.parent?.postMessage({ oeHomeState: href }, '*'); } catch (_) {} return; }
    }
    if (sameDoc && kind === 'rain' && curSrc.includes('#rain')) {
      const close = frame.contentWindow.document.querySelector('.sc-close, #stage button[aria-label*="关闭"], #stage button[aria-label*="返回"]');
      if (close && !frame.contentWindow.document.querySelector('#stage')?.hidden) {
        close.click(); try { window.parent?.postMessage({ oeHomeState: href }, '*'); } catch (_) {} return;
      }
    }
    if (sameDoc && (kind === 'grace' || kind === 'bench' || kind === 'rain')) {
      const taskBtn = frame.contentWindow.document.querySelector(`#cases button[data-id="${kind}"]`);
      if (taskBtn) { taskBtn.click(); try { window.parent?.postMessage({ oeHomeState: href }, '*'); } catch (_) {} return; }
    }
    if (curSrc !== href) frame.setAttribute('src', href);
    if (overlay.hidden) {
      overlay.classList.add('is-entering');
      overlay.hidden = false;
      overlay.getBoundingClientRect();
      requestAnimationFrame(() => overlay.classList.remove('is-entering'));
    }
    try { window.parent?.postMessage({ oeHomeState: href }, '*'); } catch (_) {}
  }

  function closeStudy() {
    if (overlay.hidden) return;
    overlay.classList.add('is-entering');
    setTimeout(() => { overlay.hidden = true; overlay.classList.remove('is-entering'); }, 180);
    try { window.parent?.postMessage({ oeHomeState: 'earth' }, '*'); } catch (_) {}
  }

  backBtn.addEventListener('click', closeStudy);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !overlay.hidden) { e.preventDefault(); closeStudy(); }
  });

  // Intercept "带入工作台 ↗" handoff links so they open smoothly in-place without losing the live globe!
  document.addEventListener('click', e => {
    const a = e.target.closest('a.handoffLink');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    openStudy(a.getAttribute('href'), '研究工作台 · 已带入草稿（未自动发送）');
  });

  // Respond to parent index.html#00 stage commands
  window.addEventListener('message', e => {
    const d = e.data;
    if (!d || typeof d.oeAct !== 'string') return;
    const act = d.oeAct;
    if (act === 'earth') {
      closeStudy();
      if (typeof exitNetwork === 'function') exitNetwork(true);
    } else if (act === 'replay') {
      closeStudy();
      if (typeof exitNetwork === 'function') exitNetwork(true);
      document.getElementById('replay')?.click();
    } else if (act === 'network') {
      closeStudy();
      // Open a real study question with live H3 arcs & bidirectional highlight!
      const key = '208e00a6-0335-41ad-85d0-e59098e9a01d|RQ1';
      if (typeof rowByKey !== 'undefined' && rowByKey.has(key) && typeof openGroup === 'function') {
        openGroup(rowByKey.get(key));
      } else {
        document.querySelector('#ask textarea')?.focus();
      }
    } else if (act === 'rain') {
      openStudy('study.html#rain', '研究工作台 · 长三角逐时降水', 'rain');
    } else if (act === 'sources') {
      openStudy('study.html?open=sources#rain', '来源与依据画布 · 17.10 mm', 'sources');
    } else if (act === 'grace') {
      openStudy('study.html#grace', '研究工作台 · GRACE 缺测', 'grace');
    } else if (act === 'bench') {
      openStudy('study.html#bench', '研究工作台 · 模型评估', 'bench');
    }
  });
})();
