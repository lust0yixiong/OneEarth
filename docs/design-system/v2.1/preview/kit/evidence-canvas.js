// Answer-bound example. The source directory and the evidence inspection use the same rows.
const sourceIcons={"files": "M8 4h9l3 3v11H8zM16 4v4h4M4 8v12h11", "database": "M5 6a7 2.5 0 1 0 14 0a7 2.5 0 1 0-14 0M5 6v12a7 2.5 0 0 0 14 0V6M5 12a7 2.5 0 0 0 14 0", "paper": "M5 3h10l4 4v14H5zM14 3v6h5M9 13h6m-6 4h6", "clock": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3.5 2", "map": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18M12 3c-5 5-5 13 0 18 5-5 5-13 0-18Z", "time": "M4 6h16v15H4zM8 3v6m8-6v6M4 11h16", "file-search": "M5 3h9l4 4v4M14 3v4h4M5 3v18h6M18.5 16.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm-.6 2.4 2.6 2.6", "source-list": "M4 7l1.8 1.8L9 5.5M12 7h8M4 13l1.8 1.8L9 11.5M12 13h8M4 19h4M12 19h8", "quote": "M5 7h5v5H5zM10 12a5 5 0 0 1-5 5M14 7h5v5h-5zM19 12a5 5 0 0 1-5 5", "search": "M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 5 5", "table": "M4 5h16v14H4zM4 10h16M10 10v9M4 14.5h16", "chevron-left": "M15 5l-7 7 7 7", "chevron-down": "M5 9l7 7 7-7", "next": "M9 5l7 7-7 7", "download": "M4 16v4h16v-4M12 3v12m-5-5 5 5 5-5", "check": "M4 12l5 5L20 6", "warning": "M12 3 2 21h20zM12 9v5m0 3v.4", "info": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v6m0-10v.4", "close": "M6 6l12 12M6 18 18 6", "maximize": "M15 4h5v5M20 4l-6 6M9 20H4v-5M4 20l6-6", "minimize": "M14 5v5h5M20 4l-6 6M10 19v-5H5M4 20l6-6", "circle-check": "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8.5 12.2l2.4 2.4L15.8 9.7", "link": "M10 14a4 4 0 0 1 0-5.7l2.3-2.3a4 4 0 0 1 5.7 5.7l-1.2 1.2M14 10a4 4 0 0 1 0 5.7L11.7 18A4 4 0 0 1 6 12.3l1.2-1.2", "grid": "M12 2 3 7v10l9 5 9-5V7zM12 7l-4 2.5v5L12 17l4-2.5v-5z", "compare": "M3 20h18M5 16V9m7 7V4m7 12v-5", "list-tree": "M4 6h4M4 12h4M4 18h4M8 6v12M8 6h12M8 12h12M8 18h12", "arrow-right": "M4 12h16m-6-6 6 6-6 6", "pin": "M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0", "arrow-left-right": "M7 4l-4 4 4 4M3 8h18M17 12l4 4-4 4M21 16H3", "return-to-chat": "M4 5h16v14H4zM10 5v14M17.5 12H13m2-2-2 2 2 2", "history": "M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2"}
function glyph(k){return `<svg class="oe-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${sourceIcons[k]||sourceIcons.info}"/></svg>`}
const groups={data:['专区数据','database'],paper:['文献依据','paper'],web:['网页来源','link']}
function sourceBundle(r){
 const rows=r.materials.map(m=>({...m,group:Object.hasOwn(groups,m.group)?m.group:'data',type:m.category||'资料',key:m.key||m.doi||'',status:m.state||'待核对',tone:['ok','read','neutral','warn'].includes(m.tone)?m.tone:'neutral',desc:m.desc||'',meta:m.meta||m.doi||''}))
 return {rows,receipts:r.receipts}
}
function sourceCount(r){return r?.materials.length||0}
function makePage(n,from,direct=false){
 const old=s.sourcePage,b=sourceBundle(s.records[n])
 const target=direct?displayParams.get('mode'):null
 const chosen=direct&&displayParams.get('receipt')==='zero'?'web':direct&&displayParams.get('tab')
 const tab=Object.hasOwn(groups,chosen)?chosen:Object.keys(groups).find(k=>b.rows.some(m=>m.group===k)||b.receipts[k])||'data'
 const role=({dataset:'dataset',detail:'dataset',method:'method'})[target]
 const idx=role?b.rows.findIndex(m=>m.role===role):-1
 const earlier=old?.earlier??(!direct&&from==='sources'&&earlierEvidenceRecord()!==null)
 return {n,earlier,from:old?.from||from,origin:old?.origin||s.view,scroll:old?.scroll??$('#scroll').scrollTop,grid:old?.grid??$('.grid')?.scrollTop,
  tab,max:old?.max??s.view==='wide',mode:['list','dataset'].includes(target)?'list':'trace',current:idx<0?null:idx,dataset:target==='dataset',previous:null,query:'',directoryQuery:'',kind:'',sorted:false,offset:0}
}
function proof(n,from,direct=false){
 if(!s.records[n])return
 pause()
 s.sourcePage=makePage(n,from,direct)
 s.view=phone()||s.sourcePage.max?'wide':'canvas'
 draw(direct?'':'evBack')
 if(direct)document.activeElement?.blur()
}
function closeSources(cite=false){
 if(cite&&!clean()){
  if(s.active!==blocker())toggle(blocker(),true)
  return note('请先完成或取消当前确认，再引用回答')
 }
 if(cite&&s.busy)return note('请等待本轮完成，再引用回答')
 const p=s.sourcePage
 s.sourcePage=null
 s.view=phone()&&p.origin==='canvas'?'wide':p.origin
 if(cite){s.ref=p.n+1;s.last='citation';s.active='citation';s.manual=true}
 draw(cite?'tab-citation':p.from)
 $('#scroll').scrollTop=p.scroll
 if($('.grid')&&p.grid!=null)$('.grid').scrollTop=p.grid
 if(cite)note('已带入记录 '+(p.n+1)+' 的依据')
}
// Restore the saved reading position first; only move enough to expose the returning control.
function exposeSourceFocus(target,scroll){
 if(!target||target===scroll||!scroll.contains(target))return
 const r=target.getBoundingClientRect(),v=scroll.getBoundingClientRect()
 const inside=Math.max(0,Math.min(4,(v.height-r.height)/2))
 if(r.height>v.height||r.top<v.top+inside)scroll.scrollTop+=r.top-v.top-inside
 else if(r.bottom>v.bottom-inside)scroll.scrollTop+=r.bottom-v.bottom+inside
}
function focusSourceReturn(target,scroll,y=0){
 if(!scroll)return
 scroll.scrollTop=y
 if(!target)return
 target.focus({preventScroll:true})
 exposeSourceFocus(target,scroll)
}
function sourceBack(){
 const p=s.sourcePage
 if(p.previous){
  const prev=p.previous
  p.previous=null;p.dataset=prev.dataset;showSources(true)
  focusSourceReturn(document.getElementById(prev.focus),$('.sc-scroll'),prev.y);return
 }
 if(p.current===null)return closeSources()
 const last=p.current;p.current=null;p.dataset=false;showSources(true)
 const scroll=$('.sc-scroll')
 const matching=$('.sc-row[data-index="'+last+'"]')
 const target=matching||scroll?.querySelector('.sc-row')||scroll
 focusSourceReturn(target,scroll,matching?p.offset:0)
}
function saveSources(r,n){
 const b=sourceBundle(r),d=r.traceData,c=d.claim
 const label=b.rows.length?'来源与依据':'检索回执'
 const lines=[label+' · 演示记录 '+(n+1),r.q,r.answer,c.title+' · '+c.display,c.explain,c.method,r.scope+' · '+r.source+' · '+r.version,'提交时光标 · '+r.time+' · '+r.value,d.provenance?.bbox,r.conditions,r.rows,r.detail,r.file,r.ref?'引用记录 '+r.ref:'',b.rows.length?'':'当前离线记录没有保存可核对的材料。',...c.indices.map((i,j)=>(c.labels?.[j]||d.labels[i])+'　'+OE.format(d,d.values[i])),...b.rows.map(a=>[groups[a.group][0],a.title,a.status,a.used?'本轮依据':'未用于本轮计算',a.desc,a.key].join('　')),...Object.values(b.receipts).map(a=>[a.title,a.status,a.detail].join(' · '))]
 download(lines.filter(Boolean).join('\n'),'OneEarth-演示'+(b.rows.length?'依据':'检索回执')+'-'+(n+1)+'.txt')
}
function exportDataset(r,meta){
 const d=r.traceData
 if(meta){
  const m={title:r.source,version:r.version,variable:r.metric,unit:d.unit,axis:r.axis,scope:r.scope,records:d.labels.length,missing:d.values.filter(v=>!Number.isFinite(v)).length,method:r.method,provenance:d.provenance}
  download(JSON.stringify(m,null,2),'数据集元数据.json')
 }else download(OE.csv({...d,scope:r.scope,title:r.metric,source:r.source,version:r.version,method:r.method},[],r.id),'数据集.csv')
}
function scBtn(id,key,title,label=''){
 return `<button id="${id}" title="${title}" aria-label="${title}" class="oe-btn oe-quiet ${label?'':'icon'}">${glyph(key)}${label}</button>`
}
function scMeta(label,value,wide=false){return value!=null&&value!==''?`<div class="${wide?'sc-wide':''}"><dt>${label}</dt><dd>${esc(value)}</dd></div>`:''}
function scPill(m){return `<span class="sc-pill" data-tone="${m.tone}">${esc(m.status)}</span>`}
function scRecordLabel(p,r){
 return '已记录依据 · 记录 '+(p.n+1)+(r.scope?' · '+r.scope:'')
}
function scTitle(r,p){
 return `<section class="sc-question">
   <div class="sc-kicker"${!p.earlier&&s.records.length===1?' hidden':''}>${p.earlier?esc(scRecordLabel(p,r)):s.records.length>1?'第 '+(p.n+1)+' 条记录':'对应问题'}</div>
   <div class="sc-title-row"><h2 tabindex="0" title="${esc(r.q)}">${esc(r.q)}</h2>
    <button class="oe-btn oe-quiet" type="button" id="scQuestionToggle" aria-label="查看完整题目" aria-haspopup="dialog" hidden>完整题目</button></div>
 </section>`
}
function scTabs(p,b){
 const jump=p.tab==='data'&&b.rows.some(row=>row.group==='data')
   ?'<button class="sc-jump" type="button" id="scJump" aria-label="跳至来源条目" aria-controls="scRows">跳至条目</button>':''
 return `<div class="sc-tabs" role="group" aria-label="依据类型">${Object.entries(groups).map(([k,[title,key]])=>`<button data-group="${k}" aria-pressed="${k===p.tab}">${glyph(key)}${title}<span>${b.rows.filter(a=>a.group===k).length}</span></button>`).join('')}${jump}</div>`
}
function scSearch(q){
 return `<label class="sc-search">${glyph('search')}<input type="search" class="oe-field" placeholder="查找名称、编号或来源" aria-label="查找名称、编号或来源" id="materialQuery" value="${esc(q)}" autocomplete="off"></label>`
}
function scItem(m,i,list){
 return `<button class="sc-row" data-index="${i}">
  <span class="sc-symbol">${glyph(m.icon)}</span>
  <span class="sc-copy"><strong>${m.number?'<span class="sc-no">['+esc(m.number)+']</span> ':''}${esc(m.title)}</strong>
  <span>${esc(m.desc)}</span>
  <small>${list?esc(m.type)+' · ':''}${esc(m.meta)}${list&&m.key?`<span class="sc-id"> · ${esc(m.key)}</span>`:''}</small></span>
  <span class="sc-state">${scPill(m)}${m.role==='dataset'?'<small>核对读数</small>':''}</span>${glyph('next')}</button>`
}
function scopedMaterialRows(p,b){
 const list=p.mode==='list',q=(list?p.directoryQuery:p.query).trim().toLowerCase(),terms=q.split(/\s+/)
 let rows=b.rows.map((m,i)=>({...m,i})).filter(m=>list?(!p.kind||m.type===p.kind):m.group===p.tab)
 if(p.sorted&&list)rows.sort((a,b)=>a.type.localeCompare(b.type,'zh-CN'))
 const filtered=rows.filter(m=>terms.every(t=>[m.title,m.key,m.meta,m.desc,m.status,m.type,m.number?'['+esc(m.number)+']':'',groups[m.group][0]].join(' ').toLowerCase().includes(t)))
 return {q,rows,filtered,list}
}
function scListBody(p,b){
 const {q,rows,filtered,list}=scopedMaterialRows(p,b)
 return `<div data-component="ResourceList">${q?'<small class="sc-total" role="status">找到 '+filtered.length+' / '+rows.length+' 项</small>':''}
  ${filtered.map(m=>scItem(m,m.i,list)).join('')}
  ${!filtered.length&&rows.length?'<p class="sc-empty" role="status">没有匹配的资料。</p>':''}</div>`
}
function directoryExportState(p,b){
 const {q,filtered}=scopedMaterialRows(p,b)
 const n=filtered.length,scoped=!!(q||p.kind)
 const description=n?('下载'+(scoped?'筛选的 ':'全部 ')+n+' 项目录'):'没有可下载的匹配项。可清除筛选或改关键词。'
 const label=n?(scoped?'下载筛选项（'+n+'）':'下载全部（'+n+'）'):'无匹配项'
 return {label,description,n,items:filtered.map(m=>b.rows[m.i])}
}
function directoryExportButton(p,b){
 if(!b.rows.length)return ''
 const set=directoryExportState(p,b)
 return `<button id="save" type="button" class="oe-btn oe-quiet" title="${esc(set.description)}" aria-label="${esc(set.description)}"${set.n?'':' disabled'}>${glyph('download')}<span class="sc-directory-export">${esc(set.label)}</span></button>`
}
function updateDirectoryExport(page,p,b){
 const button=page.querySelector('#save')
 if(!button)return
 const set=directoryExportState(p,b)
 button.disabled=!set.n
 button.title=set.description
 button.setAttribute('aria-label',set.description)
 button.querySelector('.sc-directory-export').textContent=set.label
}
function receipt(b,k,compact=false){
 const a=b.receipts[k]
 if(!a)return ''
 return compact?`<div class="sc-recap">${glyph('history')}<span>${esc(a.title)} · ${esc(a.status)}</span></div>`:
 `<section class="sc-receipt"><strong>${glyph(k==='web'?'history':groups[k][1])}${esc(a.title)}</strong><span>${esc(a.status)}</span><p>${esc(k==='web'&&a.status==='成功，零命中'&&a.detail==='没有匹配的网页。检索已完成。'?'没有匹配网页。':a.detail)}</p></section>`
}
function historicalSelection(r,p){
 const memo=s.historicalSelections?.get(r)
 return memo?.ordinal===p.n+1&&memo.id===r.id?memo:null
}
function archiveHint(p,r,list=false){
 const memo=historicalSelection(r,p)
 if(!memo)return ''
 const how=list?'返回「来源与依据」查看':'到「专区数据」查看'
 return '<p class="sc-context sc-archive-hint">原选区 '+memo.rows.length+' 行 · '+how+'</p>'
}
function scArchivedSelection(p,r){
 const memo=historicalSelection(r,p)
 if(!memo)return ''
 const d=r.traceData
 const body=memo.rows.map(i=>`<tr data-original-row="${i+1}"><td>${i+1}</td><td>${esc(d.labels[i])}</td><td>${esc(OE.format(d,d.values[i]))}</td></tr>`).join('')
 return `<details id="scArchivedSelection" class="sc-history-selection" ${p.archiveOpen?'open':''}>
  <summary>离开条件前的勾选 · ${memo.rows.length} 行</summary>
  <div class="sc-history-content"><p>历史记录 ${memo.ordinal} · ${esc(r.scope)}。只读，不代表已带入或已引用，不会带入当前结果。</p>
  <table class="oe-table"><thead><tr><th scope="col">原行号</th><th scope="col">${esc(r.axis)}</th><th scope="col">原读数</th></tr></thead><tbody>${body}</tbody></table>
  ${scBtn('scArchivedExport','download','下载历史勾选行 CSV','下载这些原行 CSV')}</div></details>`
}
function archiveSelectionExport(r,p){
 const memo=historicalSelection(r,p)
 if(!memo)return
 const source={...r.traceData,scope:r.scope,axis:r.axis,title:r.metric,source:r.source,version:r.version,method:r.method}
 return Object.freeze({text:OE.csv(source,memo.rows,r.id),
  name:'OneEarth-历史记录'+memo.ordinal+'-'+r.id+'-所选'+memo.rows.length+'行.csv',
  label:['历史记录 '+memo.ordinal,r.scope,r.metric,r.version,'所选'+memo.rows.length+'行'].join(' · '),
  id:r.id,rows:memo.rows,focus:'scArchivedExport',kind:'history-selection'})
}
function scTrace(p,r,b){
 const rows=b.rows.some(a=>a.group===p.tab)
 const message=receipt(b,p.tab)
 return `${scTitle(r,p)}${scTabs(p,b)}<div class="sc-scroll" tabindex="0" role="region" aria-label="${groups[p.tab][0]}">
  ${p.tab==='data'?scArchivedSelection(p,r):archiveHint(p,r)}${p.tab==='data'&&b.rows.some(a=>a.group==='data'&&a.used)?scSummary(r):''}${message}
  ${rows?`<div class="sc-section-head"><h3>${p.tab==='data'?'来源条目':p.tab==='web'?'网页条目':'文献条目'}</h3>${scSearch(p.query)}</div>`:message?'':'<p class="sc-empty">本轮没有该渠道的资料。</p>'}
  <div id="scRows">${scListBody(p,b)}</div></div>`
}
function scSummary(r){
 const d=r.traceData,c=d.claim
 const scale=Math.max(0,...c.indices.map(i=>Number.isFinite(d.values[i])?Math.abs(d.values[i]):0))||1
 const bars=c.indices.map((i,j)=>{
  const v=d.values[i],valid=Number.isFinite(v)
  return `<div><span>${esc(c.labels?.[j]||d.labels[i])}</span><i><em style="width:${valid?100*Math.abs(v)/scale:0}%"></em></i><strong>${valid?v.toFixed(d.digits??2):'缺测'}</strong></div>`
 }).join('')
 return `<section class="sc-summary" data-component="EvidenceView">
 <div class="sc-lead"><h3>${esc(c.title)}</h3><b>${esc(c.display)}</b><p>${esc([r.scope,c.context].filter(Boolean).join(' · '))}</p></div>
 ${c.bars?`<div class="sc-breakdown" aria-label="${esc(r.metric+' · '+d.unit)}">${bars}<small>单位 · ${esc(d.unit)}</small></div>`:'<div class="sc-explain">'+esc(c.explain)+'</div>'}
 </section>`
}
function scDirectory(p,r,b){
 const types=Array.from(new Set(b.rows.map(m=>m.type)))
 return `${scTitle(r,p)}<div class="sc-scroll" tabindex="0" aria-label="关联资料"><div class="sc-filters">${scSearch(p.directoryQuery)}
 <select class="oe-select" id="scKind" aria-label="按类型筛选"><option value="">全部类型</option>${types.map(t=>`<option ${t===p.kind?'selected':''}>${esc(t)}</option>`).join('')}</select>
 <button class="oe-btn oe-quiet" aria-pressed="${p.sorted}" id="scSort">${glyph('arrow-left-right')}${p.sorted?'按类型':'原始顺序'}</button></div>
 ${archiveHint(p,r,true)}${receipt(b,"web",true)}${!b.rows.length?'<p class="sc-empty">这条离线记录没有可列出的资料，可返回查看已保存的检索回执。</p>':''}<div id="scRows">${scListBody(p,b)}</div></div>`
}
function scDataset(p,r,b){
 const d=r.traceData,m=b.rows[p.current]
 const valid=d.values.filter(Number.isFinite).length,missing=d.values.length-valid
 return `<div class="sc-scroll sc-detail" role="region" aria-label="数据集" tabindex="0" data-component="DatasetView">
 <section><div class="sc-kicker">${p.earlier?esc(scRecordLabel(p,r)):'关联资料'}　${scPill(m)}</div><h2>${esc(m.title)}</h2><small>${esc(m.key)}</small>
 <dl>${scMeta('变量',[r.metric,d.unit].filter(Boolean).join(' · '))}${scMeta('版本',r.version)}${scMeta('数据范围',r.scope)}${scMeta('记录数',d.values.length+' 条，缺测 '+missing+' 条')}${scMeta('空间范围',d.provenance?.bbox,true)}${scMeta('统计口径',d.provenance?.aggregation,true)}</dl>
</section>
 <section><h3>全部记录</h3><table class="oe-table"><thead><tr><th>${esc(r.axis)}</th><th>${esc([r.metric,d.unit].filter(Boolean).join(' · '))}</th></tr></thead>
 <tbody>${d.labels.map((v,i)=>`<tr><td>${esc(v)}</td><td>${Number.isFinite(d.values[i])?d.values[i].toFixed(d.digits??2):'缺测'}</td></tr>`).join('')}</tbody></table></section></div>`
}
function scDetail(p,r,b){
 const m=b.rows[p.current],d=r.traceData,c=d.claim
 const method=m.role==='method',check=m.used&&(method||m.role==='dataset')
 const label=[r.metric,d.unit].filter(Boolean).join(' · ')
 const rows=c.indices.map((i,j)=>`<tr><td>${esc(c.labels?.[j]||d.labels[i])}</td><td>${Number.isFinite(d.values[i])?d.values[i].toFixed(d.digits??2):'缺测'}</td></tr>`).join('')
 const body=check?`<section><h3>${esc(c.title)} · ${esc(c.display)}</h3><p>${esc(method?c.method:c.explain)}</p>
 ${method&&c.ranking?`<table class="oe-table"><thead><tr><th>排名前三 · ${esc(r.axis)}</th><th>${esc(c.rankingTitle)}</th></tr></thead><tbody>${c.ranking.map(([k,v])=>`<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join('')}</tbody></table>`:
 rows?`<table class="oe-table"><thead><tr><th>${esc(r.axis)}</th><th>${esc(label)}</th></tr></thead><tbody>${rows}</tbody>${c.totalLabel?`<tfoot><tr><th>${esc(c.totalLabel)}</th><th>${esc(c.total)}</th></tr></tfoot>`:''}</table>`:''}
 </section><section><h3>本轮计算条件</h3><dl>${[scMeta('数据来源',r.source),scMeta('版本',r.version),scMeta('提交时光标',r.time+' · '+r.value),scMeta('条件',r.conditions),scMeta('范围',d.provenance?.bbox||r.scope,true),scMeta('已选行',r.rows,true),scMeta('补充条件',r.detail,true),scMeta('附件',r.file,true),scMeta('引用记录',r.ref||null)].join('')}</dl>${r.method!==(method?c.method:c.explain)?`<p class="sc-context">${esc(r.method)}</p>`:''}</section>`:
 `<section><h3>查阅记录</h3><p>${esc(m.desc)}</p>${m.group==='web'&&m.tone==='warn'&&!m.used?'<p class="sc-context">仅为网页线索，未读取正文；离线不核验在线访问。</p>':''}<dl>${scMeta('来源渠道',groups[m.group][0])}${scMeta('保存内容',m.saved)}${scMeta('证据范围',m.used?'已用于本轮计算':'未用于本轮计算')}</dl></section>`
 return `<div class="sc-scroll sc-detail" role="region" aria-label="来源核对" tabindex="0" data-component="EvidenceView"><section><div class="sc-kicker">${p.earlier?esc(scRecordLabel(p,r))+' · ':''}${groups[m.group][0]}　${scPill(m)}</div><h2>${esc(m.title)}</h2><small>${esc(m.key)}</small></section>${body}</div>`
}
function showSources(force=false){
 const p=s.sourcePage, host=$('#stage'), r=s.records[p.n],b=sourceBundle(r), single=p.current!=null,list=p.mode==='list'
 const signature=[s.records.length,s.view,p.n].join(':')
 if(!force&&host.firstChild?.ownerPage===p&&p.signature===signature)return
 const y=!force&&host.firstChild?.ownerPage===p?host.querySelector('.sc-scroll')?.scrollTop:0
 p.signature=signature
 const dataset=single&&p.dataset
 const related=single&&b.rows[p.current].role==='dataset'
 const canCite=!single&&!list&&p.tab==='data'&&b.rows.some(m=>m.used)
 const citeOld=p.earlier||p.n!==s.records.length-1
 const citeName=citeOld?'引用历史记录 '+(p.n+1)+' 的依据':'引用本轮回答'
 const stamp=!single&&citeOld?[
  p.n<s.records.length-1?'旧记录 '+(p.n+1):'已记录 '+(p.n+1),
  r.scope||''
 ]:null
 const identity=stamp?`<span class="sc-record-identity" title="${stamp.map(esc).filter(Boolean).join(' · ')}"><b>${esc(stamp[0])}</b>${stamp[1]?`<span> · ${esc(stamp[1])}</span>`:''}</span>`:''
 // A nested toggle would also pop the previous panel, exactly like Back.
 const pivot=related&&!p.previous?(dataset?scBtn('scVerify','source-list','核对本轮计算','核对本轮计算'):scBtn('scDataset','database','查看数据集','查看数据集')):''
 const footer=dataset?scBtn('meta','file-search','下载元数据 JSON','元数据')+scBtn('save','download','下载完整数据集 CSV','下载数据'):
 list&&!single?directoryExportButton(p,b):
 scBtn('save','download',b.rows.length?'下载整轮依据':'下载检索回执',b.rows.length?(canCite?'下载依据':'下载整轮依据'):'下载检索回执')+
 (canCite?`<button id="take" class="oe-btn oe-quiet primary" title="${esc(citeName)}" aria-label="${esc(citeName)}">${glyph('quote')}${citeOld?'引用此记录':'引用本轮回答'}</button>`:'')
 const name=dataset?'数据集':single?'来源核对':list?'关联资料':b.rows.length?'来源与依据':'检索回执'
 const returnLabel=p.previous?(dataset?'返回来源核对':'返回数据集'):p.mode==='list'?'返回关联资料':'返回本轮来源与依据'
 const switcher=scBtn('scMode',list?'source-list':'list-tree',list?'核对来源与检索回执':'查看关联资料',list?'来源与依据':'关联资料')
 const record=s.records.length>1?`<select id="history" class="oe-select" aria-label="切换回答记录">${s.records.map((x,i)=>{
  const rows=historicalSelection(x,{n:i})?.rows.length
  return `<option value="${i}" ${p.n===i?'selected':''}>记录 ${i+1} · ${rows?'原选区 '+rows+' 行 · ':''}${esc(x.traceData.claim.display)} · ${esc(x.q)}</option>`
 }).join('')}</select>`:''
 const header=`${single?scBtn('scReturn','chevron-left',returnLabel):glyph(list?'list-tree':'source-list')}<h1>${name}</h1>${identity}
 ${single?pivot:switcher}${scBtn('evWide',s.view==='wide'?'minimize':'maximize',s.view==='wide'?'恢复分屏':'最大化画布')}${scBtn('evBack','close','关闭来源画布')}`
 const end=`${record||(p.earlier?'<small>记录 '+(p.n+1)+' · 演示</small>':'<small>本轮记录 · 演示</small>')} ${footer}`
 const existing=host.firstElementChild
 // Completion appends another record but this active search still belongs to the old record.
 // Update the changed record chrome without replacing an editor or its selection.
 if(!force&&!single&&existing?.ownerPage===p&&existing.oeView===s.view&&existing.oeRecord===r&&
    existing.oeRecordCount!==s.records.length&&existing.querySelector('#materialQuery')===document.activeElement){
   existing.querySelector('.sc-bar').innerHTML=header
   existing.querySelector('.sc-footer').innerHTML=end
   const scope=existing.querySelector('.sc-question .sc-kicker')
   if(scope){
    scope.textContent=p.earlier?scRecordLabel(p,r):s.records.length>1?'第 '+(p.n+1)+' 条记录':'对应问题'
    scope.hidden=!p.earlier&&s.records.length===1
   }
   existing.oeRecordCount=s.records.length
   return
 }
 existing?.oeQuestionObserver?.disconnect()
 host.innerHTML=`<article class="source-canvas" aria-label="${name}">
 <header class="sc-bar">${header}</header>
 ${dataset?scDataset(p,r,b):single?scDetail(p,r,b):list?scDirectory(p,r,b):scTrace(p,r,b)}
 <footer class="sc-footer">${end}</footer></article>`
 const page=host.firstChild
 page.ownerPage=p
 page.oeView=s.view
 page.oeRecord=r
 page.oeRecordCount=s.records.length
 const titleRow=page.querySelector('.sc-title-row'),overflowTitle=titleRow?.querySelector('h2')
 const fullQuestion=$('#scQuestionToggle')
 if(overflowTitle&&fullQuestion){
  let measuredSignature=''
  const checkTitle=(recheck=false)=>{
   if(!page.isConnected){page.oeQuestionObserver?.disconnect();return}
   const style=getComputedStyle(overflowTitle)
   const signature=[titleRow.clientWidth,innerHeight,style.whiteSpace,style.fontSize].join(':')
   if(!recheck&&signature===measuredSignature)return
   measuredSignature=signature
   // Test without reserving the action width, so the action never causes its own overflow.
   const active=document.activeElement===fullQuestion
   fullQuestion.hidden=true
   const clipped=overflowTitle.scrollWidth>overflowTitle.clientWidth+1||overflowTitle.scrollHeight>overflowTitle.clientHeight+1
   fullQuestion.hidden=!clipped
   if(active&&clipped)fullQuestion.focus({preventScroll:true})
   else if(active)overflowTitle.focus({preventScroll:true})
  }
  page.oeQuestionObserver=new ResizeObserver(()=>checkTitle())
  page.oeQuestionObserver.observe(titleRow)
  checkTitle()
  document.fonts.ready.then(()=>checkTitle(true))
 }
 const scroll=page.querySelector('.sc-scroll')
 const archive=page.querySelector('#scArchivedSelection')
 archive?.addEventListener('toggle',()=>{p.archiveOpen=archive.open})
 if(y)scroll.scrollTop=y
 // Engines may place focus on a clipped descendant of a manually scrolled inner list.
 // Keep the actual focused control visible without changing Tab order or scrolling the page.
 scroll.addEventListener('focusin',e=>exposeSourceFocus(e.target,scroll))
 function refresh(id){showSources(true);if(id)document.getElementById(id)?.focus({preventScroll:true})}
 page.onclick=e=>{
  const a=e.target.closest('button')
  if(!a)return
  e.stopPropagation()
  if(a.id==='scJump'){
   const target=page.querySelector('#scRows .sc-row')||page.querySelector('#materialQuery')
   if(target){
    target.focus({preventScroll:true})
    const row=target.getBoundingClientRect(),viewport=scroll.getBoundingClientRect()
    // Do not reserve a gutter if the shortest viewport barely fits one item.
    const gutter=Math.max(0,Math.min(4,viewport.height-row.height))
    scroll.scrollTop+=row.top-viewport.top-gutter
   }
   return
  }
  if(a.id==='scQuestionToggle')return modal('完整题目','<p class="sc-full-question">'+esc(r.q)+'</p>',a.id)
  if(a.id==='scArchivedExport'){
   const exportFile=archiveSelectionExport(r,p)
   if(exportFile)saveExport(exportFile)
   return
  }
  if(a.id==='evBack')return closeSources()
  if(a.id==='scReturn')return sourceBack()
  if(a.id==='scVerify'||a.id==='scDataset'){
   if(p.previous)return sourceBack()
   p.previous={dataset:p.dataset,y:scroll.scrollTop,focus:a.id}
   p.dataset=!p.dataset;return refresh('scReturn')
  }
  if(dataset&&(a.id==='save'||a.id==='meta'))return exportDataset(r,a.id==='meta')
  if(a.id==='evWide'){p.max=s.view!=='wide';s.view=p.max?'wide':'canvas';return draw('evWide')}
  if(a.id==='take'&&canCite)return closeSources(true)
  if(a.id==='save'){
   if(list&&!single){
    const set=directoryExportState(p,b)
    if(set.n)download(JSON.stringify(set.items,null,2),'研究材料目录.json')
   }else saveSources(r,p.n)
   return
  }
  if(a.id==='scMode'){
   p[p.mode+'Top']=scroll.scrollTop;p.mode=list?'trace':'list';refresh('scMode')
   host.querySelector('.sc-scroll').scrollTop=p[p.mode+'Top']||0;return
  }
  if(a.id==='scSort'){p.sorted=!p.sorted;return refresh('scSort')}
  if(a.dataset.group){
   p.tab=a.dataset.group;p.query='';refresh()
   host.querySelector('[aria-pressed=true][data-group]')?.focus({preventScroll:true})
  }
  if(a.dataset.index!=null){
   p.offset=scroll.scrollTop;p.current=+a.dataset.index;p.dataset=false;refresh('scReturn')
  }
 }
 page.oninput=e=>{
  if(e.target.id!=='materialQuery')return
  if(list)p.directoryQuery=e.target.value;else p.query=e.target.value
  page.querySelector('#scRows').innerHTML=scListBody(p,b)
  if(list)updateDirectoryExport(page,p,b)
 }
 page.onchange=e=>{
  if(e.target.id==='scKind'){p.kind=e.target.value;refresh('scKind')}
  if(e.target.id==='history'){s.sourcePage={...makePage(+e.target.value,p.from),mode:p.mode};refresh('history')}
 }
}

