// The renderer consumes a result, not the task that produced it.
// Ordinal ticks refer to original rows (including gaps). Never parse dates or units.
// Scientific scales may need more room than the ordinary four-character tick rail.
// The ruler contributes the actual font widths; the estimate only plans chart density.
function ordinateTicks(r){
 const [min,max]=OE.extent(r)
 return [max,min<0&&max>0?0:(min+max)/2,min].map(value=>{
  const v=+value.toPrecision(5),plain=String(v)
  return {value,text:plain.length>10?v.toExponential():plain}
 })
}
function extraOrdinateWidth(r){
 const chars=Math.max(...ordinateTicks(r).map(t=>t.text.length))
 return chars<=4?0:Math.max(0,chars*8+6-36)
}
// Approximate the rendered point lane from the owner width and its scaled inter-point gap.
// Existing compact plots stay charts; only crowded point lanes need table fallback.
function needsDenseTable(r,width){
 const n=r?.values.length
 if(r?.chart==='table'||!Number.isFinite(width)||width<=0||n<30)return false
 const plot=Math.max(0,width-64-extraOrdinateWidth(r))
 const gap=Math.min(5,Math.max(1,width*.0045))
 return (plot-gap*(n-1))/n<4
}
function useCompactUnit(r,width){
 const estimate=Array.from(r.unit||'').reduce((sum,ch)=>sum+(/[\u0000-\u007f]/.test(ch)?7:13),0)
 return estimate>Math.max(104,(width||0)*.24)
}
function ordinalAxis(r){
 // Only explicitly supplied short labels get an inline-width allowance for narrower ASCII glyphs.
 // Keep full unabridged labels and the row-number fallback for arbitrary long captions.
 return r.labels.some((v,i)=>{
  const short=r.short?.[i]
  return short?Array.from(short).reduce((n,ch)=>n+(/[\x20-\x7e]/.test(ch)?.75:1),0)>6:Array.from(v).length>6
 })
}
function axisLabel(r,i,ordinal=ordinalAxis(r)){
 return ordinal?'#'+(i+1):r.short?.[i]||r.labels[i]
}
function axisTickPlan(r,ownerWidth,ordinal=ordinalAxis(r)){
 const spacing=ordinal?0:r.labels.reduce((m,v,i)=>Math.max(m,Array.from(r.short?.[i]||v)
  .reduce((px,ch)=>px+(/[\x20-\x7e]/.test(ch)?7:12),0)),0)
 const lane=Number.isFinite(ownerWidth)&&ownerWidth>0?Math.max(0,ownerWidth-64-extraOrdinateWidth(r)):0, end=r.values.length-1
 const gaps=ordinal?3:lane?Math.max(1,Math.min(6,Math.floor(lane/(spacing+14)))):spacing>30?3:6
 const stride=Math.max(1,Math.ceil(end/gaps))
 // Endpoint labels align inward. Their neighbor needs room for 1.5 labels, not just one.
 const edge=lane&&spacing>30?Math.ceil(end*(spacing*1.5+8)/lane):Math.ceil(stride*.65)
 return {stride,edge,key:stride+':'+edge}
}
function plot(r,current,ownerWidth){
 const ordinal=ordinalAxis(r)
 const [min,max]=OE.extent(r),y=x=>100*(max-x)/(max-min),n=r.values.length
 const line=r.chart==='line',ticks=new Set([0,n-1]),plan=axisTickPlan(r,ownerWidth,ordinal)
 // Keep both endpoints; vary how many inner ticks fit without abbreviating their meaning.
 for(let j=plan.stride;j<n-1;j+=plan.stride)if(j>=plan.edge&&n-1-j>=plan.edge)ticks.add(j)
 const curve=line?`<svg viewBox="0 0 ${n} 100" preserveAspectRatio="none"><path d="${r.values.map((x,j)=>!Number.isFinite(x)?'':(!Number.isFinite(r.values[j-1])?'M':'L')+(j+.5)+' '+y(x)).join(' ')}" fill="none" stroke="var(--oe-primary)" vector-effect="non-scaling-stroke" stroke-width="2"/></svg>`:''
 const labels=ordinateTicks(r)
 const widened=labels.some(t=>t.text.length>4)
 const ruler=widened?' style="grid-template-columns:minmax(36px,max-content) minmax(0,1fr)"':''
 const sizing=widened?`<div aria-hidden="true" style="visibility:hidden;pointer-events:none;white-space:nowrap;padding-inline-end:6px">${labels.map(t=>`<div>${t.text}</div>`).join('')}</div>`:''
 const axes=labels.map(t=>`<span style="top:${y(t.value)}%">${t.text}</span>`).join('')
 const categoricalBar=r.chart==='bar'&&!ordinal&&n<=6&&r.labels.every((v,idx)=>Array.from(r.short?.[idx]||v).length<=3)
 const points=r.values.map((x,i)=>{
   const name=esc(r.labels[i]+' '+OE.format(r,x))
   const shape=!Number.isFinite(x)?'':line||x===0?`<i class="dot" style="top:${y(x)}%"></i>`:`<i style="top:${Math.min(y(0),y(x))}%;bottom:auto;height:${Math.abs(y(0)-y(x))}%;min-height:2px"></i>`
   const align=categoricalBar?'':(!i?'start':i===n-1?'edge':'')
   const label=ticks.has(i)?`<span class="${align}">${esc(axisLabel(r,i,ordinal))}</span>`:''
   return `<button id="point${i}" aria-label="${name}" title="${name}" tabindex="${i===current?0:-1}" aria-pressed="${i===current}" ${!Number.isFinite(x)?'disabled class="missing"':''}>${shape}${label}</button>`
 }).join('')
 return `<div class="plot oe-plot-frame"${ruler} data-axis-plan="${plan.key}"><div class="axis">${sizing+axes}</div><div class="points" role="group" aria-label="${esc(r.title)}，方向键步进" style="--zero:${y(0)}%">${curve}${points}</div></div>`
}
function table(r,current,selected,dense=false,compactUnit=false){
 const ordinal=ordinalAxis(r)
 const focusable=i=>!dense||i===current?'':'tabindex="-1"'
 return `<div class="grid oe-table-wrap"${dense?' data-dense-table role="region" aria-label="数据表，方向键逐项查看"':''}><table class="oe-table"><thead><tr><th scope="col">${esc(r.axis)}</th><th scope="col" aria-label="${esc([r.title,r.unit].filter(Boolean).join(' · '))}" title="${esc(r.unit)}">读数${r.unit?(compactUnit?' · 单位见读数旁':' · '+esc(r.unit)):''}</th><th scope="col">选择</th></tr></thead><tbody>${r.values.map((v,i)=>`<tr class="${i===current?'on':''}"><td>${btn('row'+i,'',esc(dense?(ordinal?'#'+(i+1)+' · ':'')+r.labels[i]+'，'+OE.format(r,v):r.labels[i]),esc((ordinal?'#'+(i+1)+' · ':'')+r.labels[i]),!Number.isFinite(v)?'disabled':'aria-pressed="'+(i===current)+'" '+focusable(i))}</td><td>${!Number.isFinite(v)?'缺测':v.toFixed(r.digits??2)}</td><td><label><input type="checkbox" id="select-row-${i}" aria-label="选择${esc(r.labels[i])}" data-index="${i}" ${focusable(i)} ${selected.includes(i)?'checked':''} ${!Number.isFinite(v)?'disabled':''}></label></td></tr>`).join('')}</tbody></table></div>`
}
function card({result:r,fold,i,rows,table:asTable,view,plotWidth}){
 const dense=needsDenseTable(r,plotWidth)&&i>=0
 const missing=r.values.length-OE.valid(r).length
 const compactUnit=useCompactUnit(r,plotWidth)
 const readout=OE.format({...r,unit:''},r.values[i])
 const readingUnit=!compactUnit&&r.unit&&Number.isFinite(r.values[i])?(r.unit==='%'?'<small class="oe-reading-unit">%</small>':' <small class="oe-reading-unit">'+esc(r.unit)+'</small>'):''
 const unitCue=compactUnit?btn('unitInfo','',esc('查看完整单位 · '+r.unit),'完整单位') :''
 const description=dense?'当前绘图区较窄，已用表格保留每一行。用上下键查看读数，Tab 到勾选框，用空格选择。':''
 const status=missing?'<small class="oe-missing-count">缺测 '+missing+' 项</small>':''
 const densityNote=dense?'<p class="oe-density-note">'+description+'</p>':'' 
 const big=['canvas','wide'].includes(view),full=view==='wide',hide=fold&&!big
 const symbol={line:'chart-line',bar:'compare',table:'table'}[r.chart]
 const heading=esc([r.title,r.unit].filter(Boolean).join(' · '))
 const title=`<button id="resultInfo" class="oe-result-title" title="${heading} · 查看完整信息" aria-label="${heading}，查看完整信息"><b>${esc(r.title)}</b>${r.unit&&!compactUnit?'<span>· '+esc(r.unit)+'</span>':''}</button>`
 const fmtButton=dense||r.chart==='table'||i<0||!r.values.length?'':btn('format',asTable?symbol:'table',asTable?'切换为图表':'切换为表格')
 const tools=big?(phone()?'':btn('wide',full?'minimize':'maximize',full?'恢复画布分屏':'最大化画布'))+btn('back','return-to-chat','返回对话'):btn('fold',hide?'chevron-down':'chevron-up',hide?'展开图卡':'收起图卡')+btn('canvas','open-canvas','在画布打开')
 let content=r.values.length?`<div class="mark"><span>${s.preview?`<em>已采用条件</em> `:isPreview()?`<em>当前读数</em> `:""}${esc([r.scope,r.subtitle].filter(Boolean).join(' · '))}</span>${status}<strong>${i<0?'暂无有效值':'<span>'+esc((ordinalAxis(r)?'#'+(i+1)+' · ':'')+r.labels[i])+'</span><b aria-label="'+esc(OE.format(r,r.values[i]))+'">'+esc(readout)+readingUnit+'</b>'+unitCue}</strong></div>${densityNote}${asTable||r.chart==='table'||i<0||dense?table(r,i,rows,dense,compactUnit):plot(r,i,plotWidth)}`:'<p class="noData">没有匹配记录，可调整条件。</p>'
 return `<div class="card oe-chart-card" data-dense-render="${dense}"><header class="bar">${ico(symbol)}${title}${fmtButton+tools}</header>${hide?'':content+`<footer class="foot">${ico('database')}<span id="selectionSummary" title="${esc(summary())}">${esc(summary())}</span>${btn('pin',s.pin?'unpin-result':'pin-result',s.pin?'取消固定对照':'固定当前读数以便对照',s.pin?'已固定':'固定','aria-pressed="'+!!s.pin+'"'+(i<0&&!s.pin?' disabled':''))}${btn('download','download',exportTitle(),'导出',r.values.length?'':'disabled')}</footer>`}</div>`
}
function resultInfo(){
 const r=s.result
 return `<h2>${esc(r.title)} · ${esc(r.unit)}</h2><p>${esc([r.scope,r.subtitle].filter(Boolean).join(' · '))}</p>
 <p>${s.i<0?'暂无有效值':esc(r.axis+' · '+r.labels[s.i]+'　'+OE.format(r,r.values[s.i]))}</p>
 ${ordinalAxis(r)?'<p>刻度 # 表示原表行号，从 1 起计，保留缺测行。</p>':''}
 <hr><p>${esc(r.source)} · ${esc(r.version)}</p><p>${esc(r.method)}</p>`
}
