/* OneEarth V2.0 · Controller for embedded single-document app.html in root index.html */
(() => {
  const frame = document.getElementById('v20StageFrame');
  const tabs = document.querySelectorAll('.v20-stage-tabs button[data-act]');
  const fsLink = document.getElementById('v20StageFull');
  const stateEl = document.getElementById('v20StageState');
  if (!frame || !tabs.length) return;

  const meta = {'1414':['跨境干旱 · 降水与蒸散发','app.html?task=1414'],'1360':['南海沉积 · 沉积厚度与结构','app.html?task=1360'],'1362':['华南地壳 · 论文中的数据用法','app.html?task=1362'],'86':['台风风场 · 风场与最佳路径','app.html?task=86'],'1011':['固碳情景 · 补充研究条件','app.html?task=1011'],'1368':['中断示例 · 核对版本和镜像','app.html?task=1368'],
    earth:   ['真地球引擎 · 零 iframe · 连续缩放 1×→8.6×', 'app.html'],
    network: ['论文关联 · 32 道研究问题','app.html?view=questions'],
    cases: ['评测问答 · 78 个样例','app.html?view=cases'],
    rain:    ['同球缩放 6.2× · 降水热力 + 逐时交互',      'app.html?task=rain'],
    nwp:     ['05A.2 数据表 · 多字段核对', 'app.html?task=nwp'],
    sources: ['逐时降水 · 来源画布','app.html?task=rain&open=sources'],
    grace:   ['华北 4.8× · 负距平折线断开与缺测表',       'app.html?task=grace'],
    bench:   ['模型评估 · 指标与样本组', 'app.html?task=bench'],
    audit:   ['资料清点 · 居中核对与选行', 'app.html?task=audit'],
    'de:mangkhut': ['活的数据地球 · 台风山竹多资料组合', 'app.html?de=mangkhut'],
    'de:alaska':   ['活的数据地球 · ERA5 Alaska 双端范围保护', 'app.html?de=alaska'],
    'de:iceland':  ['活的数据地球 · 冰岛同格共用 DOI 聚合', 'app.html?de=iceland']
  };

  const picker=document.getElementById('rc-examples');
  for(const option of picker.options)if(option.value)meta[option.value]=[option.textContent,'app.html?task='+option.value];
  let pending=frame.getAttribute('src').split('task=')[1]||'';
  function navigate(act){
    if(!act)return;

    if(!picker.querySelector('option[value="'+act+'"]')){pending='';setActive(act)}
    else {
      pending=act;fsLink.href=meta[act][1];
      stateEl.textContent='正在打开 '+meta[act][0];
      tabs.forEach(btn=>btn.setAttribute('aria-pressed','false'));

    }
    if(frame.contentWindow)frame.contentWindow.postMessage({oeAct:act},'*');else frame.src=meta[act][1]
  }
  function showNarrow(act){
    stateEl.textContent='内嵌区域较窄，请用独立窗口查看 '+meta[act][0];fsLink.href=meta[act][1];
    tabs.forEach(btn=>btn.setAttribute('aria-pressed','false'));
  }
  picker.addEventListener('change',()=>navigate(picker.value));
  const setActive = (act) => {
    picker.value=act;
    tabs.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.act === act)));
    const info = meta[act] || meta.earth;
    if (stateEl) stateEl.textContent = info[0];
    if (fsLink) fsLink.href = info[1];
  };

  window.addEventListener('message',e=>{
    if(e.source!==frame.contentWindow)return;
    const key=e.data?.oeStudy;
    if(typeof key==='string'&&/^[^|]+[|]RQ[0-9]+$/i.test(key)){
      pending='';setActive('network');
      stateEl.textContent=e.data.title;
      fsLink.href='app.html?study='+encodeURIComponent(key);
      return;
    }
    const act=e.data?.oeResearchReady,id=e.data?.oeNarrow;
    if(id&&meta[id]&&id===pending){showNarrow(id);return}
    if(!act||!Object.hasOwn(meta,act))return;
    if(pending&&act!==pending)return;
    pending='';setActive(act)
  });
  frame.addEventListener('load',()=>{if(pending)navigate(pending)});
  window.addEventListener('resize',()=>{if(pending&&frame.clientWidth>=781)navigate(pending)});
  tabs.forEach(btn=>btn.addEventListener('click',()=>navigate(btn.dataset.act)));
})();
