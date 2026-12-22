// Control types have stable keys. Display names never determine behavior.
function earlierEvidenceRecord(){
 // An attempt is not an adopted result. The source action can still open actual prior records.
 return s.records.length&&['queued','reading','streaming','failed','stopped'].includes(s.status)
  ?s.records.length:null
}
const panels={
 sequence(c){
   const list=axis(),j=list.indexOf(s.i)
   const marks=[0,Math.floor((list.length-1)/2),list.length-1]
   return `<div class="timeline oe-timeline">${c.play?btn('play',s.play?'pause':'play',s.play?'暂停播放':'播放','',!linked()||list.length<2?'disabled':''):''}${btn('prev','chevron-left','上一步','',j<=0?'disabled':'')}<div class="track oe-slider-wrap"><input class="oe-slider" style="--oe-progress:${j*100/Math.max(list.length-1,1)}%" aria-label="${esc(c.label)}" id="slider" type="range" min="0" max="${list.length-1}" value="${j}" aria-valuetext="${esc(when(s.i))}"><div class="tick oe-slider-ticks">${[...new Set(marks)].map(n=>`<span>${esc(axisLabel(s.result,list[n]))}</span>`).join('')}</div></div>${btn('next','next','下一步','',j===list.length-1?'disabled':'')}<strong title="${esc(when(s.i))}">${esc(OE.format(s.result,vals()[s.i]))}</strong></div>`
 },
 choice(c){
   return c.options.map((label,i)=>btn(c.id+i,c.icon,esc(label),esc(label),`data-pick="${c.id}" data-option="${i}" aria-pressed="${s.picks[c.id]===i}"`)).join('')
 },
 confirm(){
   const p=proposed(),old=s.result
   // Compare values on the same condition axis, never the current scope to a new metric name.
   const change=s.task.controls.filter(c=>c.type==='choice'&&s.picks[c.id]!==s.preview.picks[c.id])
    .map(c=>c.label+'：'+c.options[s.picks[c.id]]+' → '+c.options[s.preview.picks[c.id]]).join('；')
   if(s.inspectChange){
    const desc=(r,i)=>[r.scope,r.labels[i],OE.format(r,r.values[i]),r.provenance?.bbox,r.provenance?.id,r.version].filter(Boolean).join(' · ')
    return btn('changeBack','chevron-left','返回范围确认','返回')+'<div class="change-impact" tabindex="0"><b>当前</b> '+esc(desc(old,s.i))+'<br><b>拟采用</b> '+esc(desc(p.r,p.i))+'<br>保留原记录、草稿、附件和固定对照。原选区留原记录，新结果不自动继承。</div>'
   }
   const affected=[s.rows.length&&s.rows.length+' 行旧选区',s.ref&&'引用',s.detail&&'限定'].filter(Boolean)
   const effect=affected.length?'新结果不继承'+affected.join('、')+(s.rows.length?'，原选区可回查':''):'应用后创建新记录'
   return `<div class="oe-decision"><b>${esc(change||'确认条件')} · ${esc(p.value)}</b><span>${esc(effect)}</span></div>`+btn('impact','','核对新旧对象与保留项','详情')+btn('cancel','','取消切换','取消')+btn('apply','','应用新条件','应用')},
 selection(){return '<span>'+esc(summary())+'</span>'+btn('carry','',s.carry?'取消带入':'带入追问',s.carry?'取消带入':'带入追问')+btn('reviewRows','','查看所选行','查看')+btn('exportAll','','忽略勾选，导出全部记录','导出全部')+btn('clear','','移除选区','移除')},
 citation(){return '已引用依据 '+s.ref+btn('unref','close','移除引用','移除')},
 add(){
   const fileBtn=btn("pickFile","attach",s.file?"替换文本附件":"添加文本附件",s.file?"替换附件":"添加文件")
   if(!s.task)return fileBtn+tasks.map(t=>btn('start-'+t.id,'plus',esc(t.title),esc(t.title),`data-task="${t.id}"`)).join('')
   return fileBtn+btn('cite','quote','引用本轮依据','引用本轮依据')+s.task.controls.map(c=>btn('edit-'+c.id,c.icon,esc(c.label),esc(c.label),`data-tab="${c.id}"`)).join('')
 }
}
const items=()=>OE.context(s,panels)
const primary=()=>s.task?.controls.find(c=>c.primary)?.id??s.task?.controls[0]?.id??''
function tabEdges(){
 const t=$('#tabs')
 t.style.setProperty('--fadeLeft',t.scrollLeft>2?'18px':'0px')
 t.style.setProperty('--fadeRight',t.scrollWidth-t.scrollLeft>t.clientWidth+2?'18px':'0px')
}
const tabRail=document.querySelector('#tabs')
tabRail.onscroll=tabEdges
// Playback survives shelf redraws. Keep its stop target in the fixed header, outside the scrolling tabs.
const shelfPause=document.createElement('button')
shelfPause.type='button'
shelfPause.id='pause'
shelfPause.className='oe-btn oe-quiet oe-playback-stop'
shelfPause.hidden=true
shelfPause.setAttribute('aria-label','暂停播放')
shelfPause.title='暂停播放'
shelfPause.innerHTML='<bdi class="oe-playback-time" dir="auto"></bdi>'
tabRail.after(shelfPause)
function controls(){
 const oldHeight=shelfSize()
 const offset=$('#tabs').scrollLeft
 $('#panel').classList.toggle('oe-popover',s.active==='add')
 const list=s.active==='add'?[{id:'add',label:'添加',type:'add',icon:'plus'}]:items()
 let active=list.find(c=>c.id===s.active)
 if(!active)s.active=''
 if(!list.some(c=>c.id===s.last)&&s.active!=='add')s.last=list[0]?.id||''
 $('#rack').hidden=!list.length
 $('#tabs').style.setProperty('--oe-tab-count',Math.max(1,Math.min(list.length,3)))
 $('#tabs').innerHTML=list.map(c=>{
  const label=c.id==='confirm'?'条件待采用':tabCaption(c)
  const name=c.id==='confirm'?label:c.label+' · '+label
  return `<div class="oe-context-slot" data-urgency="${['confirm','review','clarify'].includes(c.id)?'blocking':'normal'}"><button class="oe-context-tab" id="tab-${c.id}" data-tab="${c.id}" aria-label="${esc(name)}" title="${esc(name)}" aria-controls="panel" aria-expanded="${c===active}">${ico(c.icon)}<span class="oe-tab-label">${esc(label)}</span></button></div>`
 }).join('')
 shelfPause.hidden=!s.play||active?.type==='sequence'
 if(!shelfPause.hidden){
  if(!shelfPause.firstElementChild.matches('svg'))shelfPause.insertAdjacentHTML('afterbegin',ico('pause'))
  const time=shelfPause.querySelector('.oe-playback-time')
  const stamp=when(s.i)
  const current=Array.from(stamp).length<=6?stamp:s.result.short?.[s.i]||axisLabel(s.result,s.i)
  if(!time.firstChild)time.append(document.createTextNode(current))
  else if(time.firstChild.data!==current)time.firstChild.data=current
  time.title=stamp
 }
 $('#collapseBox').innerHTML=btn('collapse',active?'chevron-down':'chevron-up',active?'收齐操控区':'展开操控区','','aria-controls="panel" aria-expanded="'+!!active+'"')
 $('#panel').hidden=!active
 if(active)$('#panel').setAttribute('aria-labelledby','tab-'+active.id)
 else $('#panel').removeAttribute('aria-labelledby')
 $('#panel').scrollTop=0
 $('#panel').innerHTML=active?(active.type==='sequence'?panels.sequence(active):'<div class="choices">'+panels[active.type](active)+'</div>'):''
 $('#acceptClarify')?.classList.add('primary');$('#play')?.classList.add('primary');$('#apply')?.classList.add('primary');$('#acceptFile')?.classList.add('primary')
 $('#tabs').scrollLeft=offset;tabEdges()
 syncGuard()
 syncShelf(oldHeight)
 $('#add').innerHTML=ico('plus');$('#add').setAttribute('aria-expanded',s.active==='add')
 $('#send').innerHTML=ico(s.busy?'stop':'send');$('#send').setAttribute('aria-label',s.busy?'停止生成':'发送');enable()
 conversationContent($('#source'),ico,{sourceId:'sources',pin:s.pin,earlierRecord:earlierEvidenceRecord(),hasReceipt:!!Object.keys(s.records.at(-1)?.receipts||{}).length,count:sourceCount(s.records.at(-1)),selectedId:'contentRows',selected:s.rows.length})
}
function chooseOption(id,index){
 if(!clean())return toggle(blocker(),true)
 if(s.picks[id]===index)return
 if(s.editing)return note('请先提交或取消编辑')
   if(s.busy)return note('请先停止本轮或等待生成完成')
 const c=s.task.controls.find(t=>t.id===id),picks={...s.picks,[id]:index}
 if(!OE.select(s.task,picks))return note('当前条件组合没有可用结果')
 pause()
 s.inspectChange=false;s.preview={picks,label:c.options[index],prior:[s.active,s.last,s.manual]}
 if(c.confirm||s.rows.length||s.ref||s.detail)toggle('confirm',true)
 else resolve(true)
}
function resolve(yes){
 if(!s.preview)return
 const {picks,label,prior}=s.preview
 if(yes){
   const r=s.result,nextResult=OE.start(s.task,picks)
   if(!nextResult.result){
    s.inspectChange=false;s.preview=null
    ;[s.active,s.last,s.manual]=prior
    draw('tab-'+(s.active||s.last))
    return note('当前条件组合没有可用结果，已保留原条件和选择')
   }
   const base=s.base??0,oldRecord=s.records[base]
   // This sidecar belongs to this particular adopted record, never to a shared result ID.
   const rows=[...new Set(s.rows)].filter(i=>Number.isInteger(i)&&i>=0&&Number.isFinite(r.values[i])).sort((a,b)=>a-b)
   const oldSelection=oldRecord&&oldRecord.id===r.provenance?.id&&rows.length?
     Object.freeze({ordinal:base+1,id:oldRecord.id,cursor:when(s.i),rows:Object.freeze(rows)}):null
   s.log.push({q:r.question,msg:r.answer.replaceAll('**',''),record:base})
   archiveReply()
   const prev=when(s.i),old=s.table
   Object.assign(s,nextResult,{rows:[],carry:false,ref:false,detail:null,pan:null,zoom:1,status:'idle',draft:'',msg:'',success:false,grid:0})
   const next=s.result.labels.indexOf(prev)
   if(axis().includes(next))s.i=next
   s.table=old&&s.result.chart!=='table'
   s.records.push(OE.snapshot(s,'采用 '+label));s.base=s.records.length-1
   if(oldSelection)(s.historicalSelections??=new WeakMap()).set(oldRecord,oldSelection)
 }
 s.inspectChange=false;s.preview=null
 if(yes){s.operation=null; if($('.grid'))$('.grid').scrollTop=0; s.scroll=0; $("#scroll").scrollTop=0}
 ;[s.active,s.last,s.manual]=prior
 draw('tab-'+(s.active||s.last))
 if(!yes)note('已保留原条件')
}

