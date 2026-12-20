const $=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s)),phone=()=>innerWidth<=900
const ico=k=>`<svg class="oe-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${kit[k]}"/></svg>`
const btn=(id,k,t,label='',attr='')=>`<button id="${id}" title="${t}" aria-label="${t}" class="oe-btn oe-quiet ${label?'':'icon'} ${({play:'oe-timeline-play',prev:'oe-timeline-step',next:'oe-timeline-step',collapse:'oe-shelf-fold',basis:'oe-basis-btn',proof:'oe-basis-btn'})[id]||''}" ${attr}>${k?ico(k):''}${label}</button>`

// Quiet local edit triggers; the tooltip repeats the name only visually.
function localEditIcon(id,name){
 return '<button type="button" id="'+id+'" class="oe-btn oe-quiet oe-edit-question" aria-label="'+OE.text(name)+'" title="'+OE.text(name)+'">'+ico('edit')+'<span>编辑上一问</span></button>'
}
function setupLocalEditTip(){
 const tip=document.createElement('div')
 tip.dataset.workbenchEditTip='';tip.setAttribute('aria-hidden','true');tip.hidden=true;document.body.append(tip)
 const matching=n=>n instanceof Element?n.closest('[data-workbench-edit-icon]'):null
 let hover=null,focus=null,quiet=null,anchor=null
 const release=()=>{if(quiet!==hover&&quiet!==focus)quiet=null}
 const update=()=>{
  const next=[hover,focus].find(n=>n?.isConnected&&n!==quiet)
  anchor=next||null
  if(!anchor){if(!tip.hidden)tip.hidden=true;return}
  const r=anchor.getBoundingClientRect()
  if(r.bottom<=0||r.top>=innerHeight||r.right<=0||r.left>=innerWidth){tip.hidden=true;return}
  if(!anchor.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))){tip.hidden=true;return}
  const label=anchor.getAttribute('aria-label')
  if(tip.textContent!==label)tip.textContent=label
  tip.hidden=false
  const {width,height}=tip.getBoundingClientRect()
  const left=Math.max(8,Math.min(innerWidth-width-8,r.x+r.width/2-width/2))
  const top=r.top-height-5>=4?r.top-height-5:Math.min(innerHeight-height-4,r.bottom+5)
  tip.style.left=left+'px';tip.style.top=top+'px'
 }
 addEventListener('pointerover',e=>{const to=matching(e.target);if(e.pointerType!=='mouse'||!to||to===hover)return;hover=to;quiet=null;update()})
 addEventListener('pointerout',e=>{if(matching(e.target)!==hover||matching(e.relatedTarget)===hover)return;hover=null;release();update()})
 addEventListener('focusin',e=>{const to=matching(e.target);focus=to?.matches(':focus-visible')?to:null;if(focus&&focus!==quiet)update();else if(!focus)update()})
 addEventListener('focusout',e=>{if(matching(e.target)!==focus)return;focus=null;release();update()})
 addEventListener('keydown',e=>{if(e.key==='Escape'&&anchor){quiet=anchor;update()}})
 addEventListener('scroll',update,true);addEventListener('resize',update)
}
setupLocalEditTip()

const esc=OE.text,vals=()=>s.result?.values??[],axis=()=>OE.valid(s.result)
const when=i=>s.result?.labels[i]??'',short=i=>axisLabel(s.result,i)
const clean=()=>!blocker(),inStage=()=>['wide','canvas'].includes(s.view)
const sequence=()=>s.task?.controls.find(c=>c.type==='sequence')
let s,timer,run,toast,opening,epoch=0
function note(t,kind=''){
 clearTimeout(toast)
 const status=$('#notice')
 status.textContent=t;status.dataset.kind=kind
 if(t)toast=setTimeout(()=>{status.textContent='';status.dataset.kind=''},2400)
}

function reset(id){
 const ask=$('#ask')
 // At first load the textarea may already be interactive before this script arrives.
 const arrivingTask=ask.dataset.bootTask??location.hash.slice(1)
 const sameTask=(arrivingTask==='empty'?'':tasks.find(t=>t.id===arrivingTask)?.id??tasks[0].id)===id
 const early=epoch===0&&sameTask&&ask.value.length?{value:ask.value,start:ask.selectionStart,end:ask.selectionEnd,direction:ask.selectionDirection,focus:ask.dataset.bootFocus==='true'||document.activeElement===ask,hash:location.hash}:null
 if(!early?.focus)ask.oeEndColdDraft?.()
 epoch++;clearInterval(timer);clearTimeout(run);note('');$('#phase').textContent=''
 const task=tasks.find(t=>t.id===id)
 s={...OE.start(task),view:'both',preview:null,table:false,fold:false,rows:[],ref:false,zoom:1,layer:true,play:false,manual:null,records:[],busy:false,msg:'',draft:'',success:false,file:null,pin:null,editing:null,review:null,log:[],operation:null,lastReply:null}
 s.last=primary();s.active='';s.manual=false
 if(epoch===1&&displayParams.has('composer')){
   s.manual=displayParams.get('composer')==='expanded'
   s.active=s.manual?s.last:''
 }
 ask.placeholder=task?(matchMedia('(orientation:landscape) and (max-width:900px) and (max-height:540px)').matches?'提问…':'继续提问…'):'输入问题…';if(!early)ask.value='';$('#scroll').scrollTop=0
 if(epoch===1&&task?.map){
   const preview=displayParams.get('status')
   s.geoOpen=['geo','both'].includes(preview)
   if(['conversation','both'].includes(preview))s.pin={...OE.snapshot(s,''),unit:s.result.unit}
 }
 if(task)s.records.push(OE.snapshot(s,s.result.question))
 $('#cases').innerHTML=tasks.map(t=>btn(t.id,'',esc(t.title),esc(t.title),'data-task="'+t.id+'" aria-pressed="'+(task===t)+'"')).join('')
 $('#picker').innerHTML='<option disabled value="">选择任务</option>'+tasks.map(t=>'<option value="'+t.id+'">'+esc(t.title)+'</option>').join('')
 $('#picker').value=task?.id??''
 draw()
 if(early){
  ask.setSelectionRange(early.start,early.end,early.direction)
  ask.dispatchEvent(new Event('input',{bubbles:true}))
  if(early.focus){
   const restoreAfterFragment=()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const active=document.activeElement,stillTyping=ask.dataset.bootFocus==='true'
    ask.oeEndColdDraft?.()
    // A first file:// fragment can focus the newly drawn task button after load.
    // Repair only that one loss, never overwrite a new action or another destination.
    if(!stillTyping||epoch!==1||s.sourcePage||s.view!=='both'||location.hash!==early.hash||ask.value!==early.value)return
    if(active===document.body||active?.dataset.task===id){
     ask.focus({preventScroll:true})
     ask.setSelectionRange(early.start,early.end,early.direction)
    }
   }))
   if(document.readyState==='complete')restoreAfterFragment()
   else window.addEventListener('load',restoreAfterFragment,{once:true})
  }
 }
}
function story(){
 const r=s.result,big=inStage()&&!s.sourcePage,read=s.view==='read'
 $('#ctop').innerHTML=`<span>${r?esc(r.scope)+' · 演示样本':'新会话'}</span>`+(r&&!big&&!read?btn('quickCanvas','open-canvas','在画布打开当前结果'):'')+btn('new','new-chat','新会话')+btn('read',read?'minimize':'maximize',read?'恢复工作台':'最大化对话')
 $('#story').innerHTML=r?`<div class="question oe-bubble-user">${esc(r.question)}</div><div class="answer oe-answer">${OE.rich(r.answer)}${btn('basis','paper','查看结果依据','依据')}</div>`:'<h2>从一个问题开始</h2><p>离线演示</p>'
 const lastGrid=$('.grid'),top=lastGrid?.scrollTop
 $('#slot').innerHTML=!r?'':big?btn('go','open-canvas',esc('在画布定位 '+r.title),'<span>'+esc(r.title)+'</span>','type="button" aria-controls="stage"'):card({...s,view:s.sourcePage?'both':s.view,plotWidth:$('#slot').clientWidth})
 if(s.sourcePage)showSources()
 else $('#stage').innerHTML=big?card({...s,plotWidth:$('#stage').clientWidth}):''
 const grid=$('.grid')
 if(grid){
  grid.scrollTop=top??s.grid??0
  if(grid.hasAttribute('data-dense-table')){
   grid.oeRows=r
   if(lastGrid?.oeRows!==r){
    const row=grid.querySelector('tr.on')
    if(row){
     const rr=row.getBoundingClientRect(), gr=grid.getBoundingClientRect()
     if(rr.top<gr.top||rr.bottom>gr.bottom)grid.scrollTop+=rr.top-gr.top-(gr.height-rr.height)/2
    }
   }
  }
 }
 const c=s.task?.controls.find(x=>x.type==='choice'&&x.confirm)
 const next=c?(s.picks[c.id]+1)%c.options.length:0
 const prompt=r?.prompt?`<button class="pill oe-followup-chip" id="prompt">${esc(r.prompt)}${ico('arrow-up-right')}</button>`:''
 const alt=c?`<button class="pill oe-followup-chip" id="compare" data-pick="${c.id}" data-option="${next}">切换至${esc(c.options[next])}${ico('arrow-up-right')}</button>`:''
 const edit=(r||s.draft)&&!s.busy?localEditIcon('editQuestion','编辑上一问'):''
 const previous=s.log.map(item=>`<div class="question oe-bubble-user">${esc(item.q)}</div><div class="answer oe-answer">${esc(item.msg)} ${item.record>=0?btn('oldProof'+item.record,'paper','查看当轮依据','依据',`data-record="${item.record}"`):''}</div>`).join('')
 $('#follow').innerHTML=prompt+alt+edit+(previous?'<h3 class="past">此前记录</h3>'+previous:'')+(s.draft?`<div class="question oe-bubble-user">${esc(s.draft)}</div><div class="answer oe-answer">${s.success?esc(s.msg):`<span class="oe-status"${s.status==='failed'?' data-tone="error"':''}>${esc(s.msg)}</span>`}${s.busy?'':s.success?(s.task?.id?btn('proof','paper','回答依据','依据'):''):btn('retry','replay','重试原问题','重试')}</div>`:'')
 detailSample(r)
}
function enable(){$('#send').disabled=!s.busy&&(!$('#ask').value.trim()||!clean())}
function linked(){return clean()&&!!sequence()?.play&&((s.task.map&&(s.view==='map'||!phone()&&s.view==='both')&&s.layer)||(!s.table&&s.result.chart!=='table'&&(inStage()||(!s.fold&&s.view!=='map'))))}
function reserve(){
 const h=Math.ceil(innerHeight-$('#desk').getBoundingClientRect().top)
 document.body.style.setProperty('--reserve',h+'px')
 endSpace(h)
 const stream=$('#scroll'),status=$('#source')
 let bottom=0
 if(phone()&&stream.getClientRects().length&&status.getClientRects().length){
  const a=stream.getBoundingClientRect(),b=status.getBoundingClientRect()
  if(b.width&&b.height&&b.left<a.right&&b.right>a.left&&b.top<a.bottom&&b.bottom>a.top)bottom=Math.ceil(a.bottom-Math.max(b.top,a.top))
 }
 const obstruction='--oe-conversation-obstruction'
 if(bottom){if(stream.style.getPropertyValue(obstruction)!==bottom+'px')stream.style.setProperty(obstruction,bottom+'px')}
 else if(stream.style.getPropertyValue(obstruction))stream.style.removeProperty(obstruction)
 fitGeo()
}
function draw(focus){
 let f=focus||document.activeElement.id
 const oldPanel=$('#panel'),offset=oldPanel.scrollTop
 const wasActive=oldPanel.getAttribute('aria-labelledby')
 const isTyping=f==='criterion'&&document.activeElement.id===f
 const caret=isTyping?[document.activeElement.selectionStart,document.activeElement.selectionEnd]:null
 if(!linked())pause()
 document.body.toggleAttribute('data-sources',!!s.sourcePage)
 document.body.dataset.view=s.view
 $('#geo').hidden=!s.task?.map||!['both','map'].includes(s.view)||phone()&&s.view==='both';$('#chat').hidden=['wide','map'].includes(s.view);$('#stage').hidden=!inStage()
 document.body.dataset.map=String(!!s.task?.map)
 $('#actions').innerHTML=btn('help','menu','更多操作')+
  `<a class="oe-btn oe-quiet icon" id="home" href="index.html#06" title="手册" aria-label="手册（在新标签页打开）" target="_blank" rel="noopener noreferrer">${ico('home')}</a>`
 navigation();controls();showProgress();story();if(!$('#geo').hidden)map()
 reserve()
 if(!focus&&wasActive===oldPanel.getAttribute('aria-labelledby'))oldPanel.scrollTop=offset
 if(!focus&&/^point[0-9]+$/.test(f))f='point'+s.i
 let node=document.getElementById(f)
 if(!node&&s.i>=0&&/^(point|row)[0-9]+$/.test(f)){
  node=document.getElementById((f.startsWith('point')?'row':'point')+s.i)
  if(node&&!node.disabled)node.scrollIntoView({block:'nearest',inline:'nearest'})
 }
 if(node&&!node.getClientRects().length&&['cases','picker','quickCanvas','wide'].includes(f))node=inStage()?$('#back'):phone()?$('#picker'):$('#cases [aria-pressed=true]')
 if(node?.disabled&&['prev','next'].includes(f))node=$('#slider')
 if(node&&!node.disabled){node.focus({preventScroll:true});exposeTab(node)
  if(caret)node.setSelectionRange(...caret)}
}


function pause(){clearInterval(timer);s.play=false}
function toggle(t,force=false){
 if(!clean()&&t&&t!==blocker()&&t!==s.active){t=blocker();force=true;note('请先确认或取消当前操作')}
 if(t==='add'&&s.active!=='add')s.beforeAdd=s.active
 if(t!==s.active)s.inspectFile=false
 if(s.active===t&&!force)t=''
 if(['choice','confirm'].includes(items().find(c=>c.id===t)?.type))pause()
 s.active=t
 if(t&&t!=='add')s.last=t
 if(t!=='add')s.manual=!!t
 draw(t?'tab-'+t:'tab-'+s.last)
 const label=document.getElementById('tab-'+(t||s.last))
 if(label)label.scrollIntoView({inline:'nearest',block:'nearest'})
 else if(!t)$('#add').focus()
}
function canvasOrigin(){if(s.canvasOrigin==='analysis'&&phone())return 'analysis';return s.canvasOrigin==='quickCanvas'&&matchMedia('(min-width:520px) and (max-width:900px) and (max-height:540px)').matches?'quickCanvas':'canvas'}
function view(v,f){
 if(s.sourcePage)s.sourcePage=null
 if(!$('#chat').hidden&&v!=='both')s.scroll=$('#scroll').scrollTop
 if($('.grid'))s.grid=$('.grid').scrollTop
 s.view=v
 if(s.manual===null&&clean())s.active=phone()||['wide','map','read'].includes(v)?'':primary()
 draw(f)
 if(v==='both'&&s.scroll!=null)$('#scroll').scrollTop=s.scroll
 if(f==='canvas')$('#canvas')?.scrollIntoView({block:'nearest'})
}
// The left handoff names an existing object. Locating it reads the active
// datum, not the checked export rows and not the command that closes the view.
function locateCanvasReading(){
 const stage=$('#stage')
 const reading=stage.querySelector('.points button[aria-pressed=true]:enabled,.grid tr.on button:enabled')||stage.querySelector('#resultInfo')
 if(!reading||!reading.getClientRects().length)return
 const grid=reading.closest('.grid')
 if(grid){
  const rr=(reading.closest('tr')||reading).getBoundingClientRect(),box=grid.getBoundingClientRect()
  const first=Math.max(box.top,grid.querySelector('thead')?.getBoundingClientRect().bottom??box.top)+3,last=box.bottom-3
  if(rr.top<first)grid.scrollTop+=rr.top-first
  else if(rr.bottom>last)grid.scrollTop+=rr.bottom-last
 }
 if(stage.scrollHeight>stage.clientHeight){
  const rr=reading.getBoundingClientRect(),box=stage.getBoundingClientRect()
  if(rr.top<box.top+3)stage.scrollTop+=rr.top-box.top-3
  else if(rr.bottom>box.bottom-3)stage.scrollTop+=rr.bottom-box.bottom+3
 }
 reading.dataset.canvasLocated=''
 reading.addEventListener('blur',()=>delete reading.dataset.canvasLocated,{once:true})
 reading.focus({preventScroll:true})
}
function updateGapNotice(from,to,stepwise){
 const gaps=stepwise?OE.missingBetween(s.result,from,to):0
 if(gaps)note('已跳过 '+gaps+' 个缺测项','gap-step')
 else if($('#notice').dataset.kind==='gap-step')note('')
}
function step(j,key,auto=false,reportGaps=false){
 if(!clean())return toggle(blocker(),true)
 if(j===undefined)return
 if(!auto){pause();updateGapNotice(s.i,j,reportGaps)}
 s.i=j
 draw(key)
 if(key&&document.getElementById(key)?.closest('[data-dense-table]')){
  document.getElementById(key).scrollIntoView({block:'nearest',inline:'nearest'})
 }
}
function play(){
 if(s.play){pause();draw('play');return}
 if(!linked())return
 s.play=true;draw('play')
 timer=setInterval(()=>{let a=axis();step(a[(a.indexOf(s.i)+1)%a.length],undefined,true)},1400)
}
function modal(title,html,from){
 if(!$('dialog').open){
  opening=from||document.activeElement.id
  if(title!=='读数对照')pause()
  draw()
 }
 $('dialog').className='oe-dialog'
 $('#dialogContent').innerHTML=`<div class="dialoghead oe-dialog-head"><b id="dlgTitle">${title}</b>${btn('close','close','关闭')}</div>${html}`
 if(!$('dialog').open)$('dialog').showModal()
 $('#close').focus()
}
function closeModal(){$('dialog').close();if(s.fromHash){s.fromHash=false;restoreEntry()}if(opening)(document.getElementById(opening)||$('#ask')).focus({preventScroll:true})}
function download(text,name){
 let el=document.createElement('a');el.href=URL.createObjectURL(new Blob(['\ufeff'+text],{type:'text/plain;charset=utf-8'}));el.download=name;el.click();setTimeout(()=>URL.revokeObjectURL(el.href),2000)
}
// A local replay counts only adopted, keyed inputs. It never asserts live service reads.
function plannedReads(snapshot){
 if(!snapshot?.materialsKnown)return null
 const keys=new Set()
 for(const material of snapshot.materials){
  if(!material.used)continue
  if(typeof material.key!=='string'||!material.key.trim())return null
  keys.add(material.key)
 }
 return keys.size
}
function send(fail=false,retry=false){
 if(s.busy){if($('#chat').hidden)view('both');epoch++;clearTimeout(run);phase('stopped','已停止 · 第 '+s.operation.attempt+' 次演示。'+(s.readCount?'已模拟读取 '+s.readCount+' 份。':'')+'保留原问题和条件，可重试。');draw('retry');$('#retry')?.scrollIntoView({block:'nearest'});return}
 if(!clean())return toggle(blocker(),true)
 if(retry&&s.editing)return note('请先结束编辑')
 const q=retry?s.operation?.q:$('#ask').value.trim()
 if(!q)return
 if(s.view!=='both')view('both')
 archiveReply()
 if(!retry){
  s.operation={q,snapshot:s.task?OE.snapshot(s,q,true):null,file:s.file?.name}
  $('#ask').value=''
  $('#ask').parentElement.dispatchEvent(new Event('oe-sent'))
  endEdit()
 }
 const {snapshot,file}=s.operation
 const total=plannedReads(snapshot)
 const attempt=s.operation.attempt=(s.operation.attempt||0)+1
 const progress=()=>total===null?'材料总数未提供':total===0?'无已采用材料':'模拟读取 '+s.readCount+' / '+total
 const label='第 '+attempt+' 次演示 · '
 const token=++epoch
 s.draft=q;s.readCount=retry?s.readCount:0
 phase('queued',label+'排队中')
 if(phone()||s.active==='add')s.active=''
 pause()
 function tail(){draw();$('#scroll').scrollTop=$('#scroll').scrollHeight}
 tail()
 function schedule(delay,callback){run=setTimeout(()=>{if(token===epoch&&s.busy)callback()},delay)}
 schedule(450,()=>{
  phase('reading',label+progress());tail()
  schedule(600,()=>{
   s.readCount=total===null?0:fail?Math.max(s.readCount,total-1):total
   phase('streaming',label+progress()+(fail?' · 正在核对':' · 正在整理回答'));tail()
   schedule(1150,finish)
  })
 })
 function finish(){
  if(token!==epoch||!s.busy)return
  if(fail)s.msg=label+'模拟读取失败。'+(s.readCount?'保留已模拟读取的 '+s.readCount+' 份材料。':'')+'原问题已保留，可重试。'
  else if(snapshot){
   s.records.push(snapshot)
   const reference=snapshot.ref?s.records[snapshot.ref-1]:null
   s.msg='演示结果 · '+snapshot.scope+'。'+(snapshot.rows?'带入 '+snapshot.rows+'。':'')+snapshot.answer+
    (snapshot.detail?' 补充条件 · '+snapshot.detail+'。':'')+(reference?' 引用依据 '+snapshot.ref+' · '+reference.scope+'，'+reference.traceData.claim.display+'。':'')
  }else s.msg='提问流程演示完成。未调用 AI 服务，可选择上方案例查看研究结果。'
  if(!fail&&file)s.msg+=' 附件 · '+file+'（本地演示，未参与计算）'
  if(!fail&&attempt>1)s.msg=label+s.msg
  phase(fail?'failed':'done',s.msg)
  tail()
 }
}
function changeCase(k,fromHash=false){
 s.fromHash=fromHash
 if(k&&k===s.task?.id)return
 const pendingDownloads=s.exportErrors?.length||Number(!!s.exportPending)
 if(s.detail||s.pin||s.review||s.file||s.editing||s.draft||s.busy||s.ref||s.rows.length||!clean()||$('#ask').value.trim()||s.records.length>1||pendingDownloads){
  s.pending=k
  const warning=pendingDownloads?'<p>还有 '+pendingDownloads+' 份下载待重试。切换前可留在当前任务先处理；切换后不会带入新任务。</p>':''
  modal('切换演示任务？','<p>此演示仅保留当前任务。切换会清空本页记录、草稿、引用和选区。</p>'+warning+btn('stay','','继续当前任务','继续当前任务')+btn('switch','','清空并切换','清空并切换'))
 }else enterTask(k,fromHash?'replace':'push')
}
function studyMapMenuState(){
 const button=$('#menuLayer')
 if(!button)return
 const action=s.layer?'隐藏分布':'显示分布'
 if(button.getAttribute('aria-label')!==action){
  button.setAttribute('aria-label',action)
  button.title=action
  button.innerHTML=ico('data')+action
  $('#menuLayerFeedback').textContent=s.layer?'研究地图分布已显示':'研究地图分布已隐藏'
 }
 const plus=$('#menuZoomIn'),minus=$('#menuZoomOut'),focus=document.activeElement
 plus.disabled=s.zoom>=2;minus.disabled=s.zoom<=1
 if(focus===plus&&plus.disabled)minus.focus({preventScroll:true})
 if(focus===minus&&minus.disabled)plus.focus({preventScroll:true})
}
function zoomStudyMap(delta){
 s.zoom=Math.max(1,Math.min(2,s.zoom+delta))
 if(document.activeElement.id==='mapMore'){draw('mapMore');return}
 draw(s.zoom>=2?'zout':s.zoom<=1?'zin':delta>0?'zin':'zout')
}
function opts(key){
 let menu=key==='help'
 modal(menu?'工作台交互样本':'地图选项',menu?`<p>数据与地图均为演示。</p>${btn('askDetail','circle-check','模拟澄清','模拟澄清')+btn('fail','warning','模拟读取失败','模拟读取失败')+(s.exportPending?btn('pendingDownload','replay','重试上次下载','重试上次下载'):'')+(s.result?btn('exportFail','download','模拟下载失败','模拟下载失败'):'')+btn('restart','replay','重置为初始样本','重置示例')}<hr><a href="home.html">研究首屏 →</a><a href="map.html">地球数据分布原型 →</a><a href="index.html#05">组件状态 →</a><a href="index.html#09">来源与依据规范 →</a><a href="study.html?open=sources&receipt=zero#rain">零命中回执 →</a><a href="index.html#06" target="_blank" rel="noopener noreferrer" aria-label="手册（在新标签页打开）" style="display:inline-flex;min-width:44px;min-height:44px;align-items:center;justify-content:center;gap:3px;white-space:nowrap">手册<span aria-hidden="true">↗</span></a>`:
 '<a href="map.html?open=options">地球地图选项 ↗</a><span id="menuLayerFeedback" role="status" aria-atomic="true" class="oe-live-text"></span>'+btn('menuLayer','data',s.layer?'隐藏分布':'显示分布',s.layer?'隐藏分布':'显示分布')+btn('menuCenter','center','恢复研究视野','恢复视野')+btn('menuZoomIn','plus','放大地图','放大',s.zoom>=2?'disabled':'')+btn('menuZoomOut','minus','缩小地图','缩小',s.zoom<=1?'disabled':''),key)
}
document.addEventListener('click',e=>{
 note('')
 if(s.active==='add'&&!e.target.closest('#desk,dialog')){
  s.active=s.beforeAdd||'';controls();reserve()
 }
 let b=e.target.closest('button');if(!b||b.disabled)return
 let id=({menuZoomIn:'zin',menuZoomOut:'zout',menuLayer:'layer',menuCenter:'center'})[b.id]||b.id
 if(b.dataset.record!=null)return proof(+b.dataset.record,id)
 if(workflow(id))return

 if(b.dataset.task)return changeCase(b.dataset.task)
 if(b.dataset.tab)return toggle(b.dataset.tab)
 if(b.dataset.pick)return chooseOption(b.dataset.pick,+b.dataset.option)
 if(/^(point|row)\d+$/.test(id))return step(+id.replace(/\D/g,''),id)
 let a=axis()
 const action={
 conversation:()=>view('both','conversation'),spatial:()=>view('map','spatial'),analysis:()=>{if(phone()&&s.sourcePage)return;s.canvasOrigin='analysis';view('wide','back')},
 new:()=>changeCase(''),switch:()=>{const hash=s.fromHash;s.fromHash=false;closeModal();enterTask(s.pending,hash?'replace':'push')},stay:closeModal,help:()=>opts('help'),restart:()=>{closeModal();reset(s.task?.id)},mapMore:()=>opts('mapMore'),
 mapMax:()=>view(s.view==='map'?'both':'map','mapMax'),read:()=>view(s.view==='read'?'both':'read','read'),
 geoToggle:()=>{s.geoOpen=!s.geoOpen;map();fitGeo()},
 restoreLayer:()=>{s.layer=true;draw('geoToggle')},
 statusCompare:()=>modal('读数对照',comparison(),'statusCompare'),
 layer:()=>{s.layer=!s.layer;draw();studyMapMenuState()},center:()=>{s.zoom=1;s.pan=null;draw();studyMapMenuState()},zin:()=>zoomStudyMap(.25),zout:()=>zoomStudyMap(-.25),

 pendingDownload:()=>{closeModal();showExportError()},resultInfo:()=>modal('结果信息',resultInfo(),id),unitInfo:()=>{
  const r=s.result
  const selected=OE.format({...r,unit:''},r.values[s.i])
  modal('完整单位','<dl class="oe-reading-definition"><div><dt>指标</dt><dd>'+esc(r.title)+'</dd></div><div><dt>读数</dt><dd>'+esc(selected)+'</dd></div><div><dt>单位</dt><dd>'+esc(r.unit)+'</dd></div></dl>',id)
 },
 legendInfo:()=>modal('地图图例',mapExplanation(),id),
 format:()=>{s.table=!s.table;draw('format')},fold:()=>{s.fold=!s.fold;draw('fold')},quickCanvas:()=>{s.canvasOrigin='quickCanvas';view('wide','back')},canvas:()=>{s.canvasOrigin='canvas';view(phone()?'wide':'canvas','back')},go:locateCanvasReading,back:()=>view('both',canvasOrigin()),wide:()=>view(s.view==='wide'?'canvas':'wide','wide'),
 collapse:()=>toggle(s.active||s.last),add:()=>toggle('add'),play,pause:()=>{const keyboard=e.detail===0;pause();draw(keyboard?'tab-'+(s.active||sequence().id):undefined)},prev:()=>step(a[a.indexOf(s.i)-1],'prev',false,true),next:()=>step(a[a.indexOf(s.i)+1],'next',false,true),
 impact:()=>{s.inspectChange=true;draw('changeBack')},changeBack:()=>{s.inspectChange=false;draw('impact')},apply:()=>resolve(true),cancel:()=>resolve(false),
 prompt:()=>{$('#ask').value=[$('#ask').value,b.textContent.trim()].filter(Boolean).join(' ');enable();$('#ask').focus()},
 carry:()=>{s.carry=!s.carry;draw('carry');note(s.carry?'已带入下一问':'仅保留勾选')},clear:()=>{s.carry=false;s.rows=[];s.active='';draw('ask')},unref:()=>{s.ref=false;s.active='';draw('ask')},
 contentRows:()=>action.reviewRows(),reviewRows:()=>modal('所选行',s.rows.map(i=>'<p>'+esc(when(i)+'　'+OE.format(s.result,vals()[i]))+'</p>').join(''),id),
 retry:()=>send(false,true),abort:()=>send(),send:()=>send(),fail:()=>{closeModal();if(s.busy)return;$('#ask').value||='重新核对当前范围';send(true)},
 cite:()=>{if(!clean())return toggle(blocker(),true);s.ref=s.records.length;s.active=s.beforeAdd||'';draw('tab-citation')},
 basis:()=>proof(s.base||0,id),proof:()=>proof(s.records.length-1,id),sources:()=>proof(s.records.length-1,id),evidence:()=>proof(s.base||0,id),close:closeModal,

 exportAll:()=>saveExport(prepareExport([])),download:()=>saveExport(prepareExport())
 }
 // Magnification and recentering must expose the map, not hide its visual feedback behind the dialog.
 if((id==='chooseRegion'||['menuZoomIn','menuZoomOut','menuCenter'].includes(b.id))&&$('dialog').open)closeModal()
 action[id]?.()
})
document.addEventListener('change',e=>{
 let t=e.target
 if(t.dataset.index!=null){
 if(!clean()){t.checked=!t.checked;return toggle(blocker(),true)}
 if(!t.getClientRects().length||t.closest('.grid').clientHeight<1){t.checked=!t.checked;return}
 s.carry=false;let j=+t.dataset.index;s.rows=t.checked?[...s.rows,j].sort((a,b)=>a-b):s.rows.filter(i=>i!==j)
 if(s.active==='selection'&&!s.rows.length)s.active=''
 controls();reserve();refreshSummary()
 if(t.checked){$('#tab-selection').scrollIntoView({inline:'nearest',block:'nearest'})}
 }
})
document.addEventListener('focusin',e=>{
 exposeTab(e.target)
 if(!e.target.matches(':focus-visible'))return
 const panel=e.target.closest('#panel,.grid')
 if(panel){
  const box=panel.getBoundingClientRect(),r=e.target.getBoundingClientRect()
  const min=box.top+(panel.querySelector('thead')?.offsetHeight||0)+3
  if(r.top<min)panel.scrollTop+=r.top-min
  else if(r.bottom>box.bottom-3)panel.scrollTop+=r.bottom-box.bottom+3
 }
 if(e.target.closest('#scroll')){
 if(getComputedStyle($('#scroll')).overflowY==='visible'){e.target.scrollIntoView({block:'nearest'});return}
 const frame=$('#scroll').getBoundingClientRect(),desk=$('#desk').getBoundingClientRect()
 let top=frame.top+4,end=Math.min(frame.bottom-5,desk.left<frame.right-10?desk.top-6:innerHeight)
 const corner=$('#source').getBoundingClientRect()
 let rect=e.target.getBoundingClientRect()
 if(corner.width&&rect.left<corner.right&&rect.right>corner.left)end=Math.min(end,corner.top-5)
 if(rect.bottom>end)$('#scroll').scrollTop+=rect.bottom-end
 else if(rect.top<top)$('#scroll').scrollTop-=top-rect.top
 }
})
// Native range semantics stay native: only directional key steps report skipped missing rows.
const rangeSteps=new WeakSet()
for(const type of ['keyup','pointerdown'])document.addEventListener(type,e=>{if(e.target.id==='slider')rangeSteps.delete(e.target)})
document.addEventListener('input',e=>{
 if(e.target.id==='ask')enable()
 if(e.target.id==='criterion'&&s.askBack){
  s.askBack.value=e.target.value
  if(e.target.value.trim()){s.askBack.invalid=false;e.target.removeAttribute('aria-invalid');$('#criterionError').hidden=true}
 }
 if(e.target.id==='slider'){
 pause()
 const list=axis(),jump=list[+e.target.value]
 const stepwise=rangeSteps.delete(e.target)&&Math.abs(list.indexOf(s.i)-Number(e.target.value))===1
 updateGapNotice(s.i,jump,stepwise)
 s.i=jump
 e.target.style.setProperty('--oe-progress',100*(+e.target.value)/Math.max(+e.target.max,1)+'%')
 e.target.setAttribute('aria-valuetext',when(s.i));$('#panel strong').textContent=OE.format(s.result,vals()[s.i])
 story();if(!$('#geo').hidden){map();fitGeo()}
 const tab=$('#tab-'+sequence().id);tab.querySelector('span').textContent=tabCaption(sequence());tab.setAttribute('aria-label',tab.title=sequence().label+' · '+tabCaption(sequence()))
 $('#prev').disabled=s.i===axis()[0];$('#next').disabled=s.i===axis().at(-1)
 if(!$('#play'))return;$('#play').title='播放';$('#play').innerHTML=ico('play');$('#play').setAttribute('aria-label','播放')
 }
})
$('#ask').onfocus=()=>{if((phone()||s.active==='add')&&s.active&&s.active!=='editing'){s.active='';s.manual=false;draw('ask')}}
document.addEventListener('keydown',e=>{
 if(e.isComposing||e.keyCode===229||$('dialog').open)return
 if(e.target.id==='slider'){
  if(/^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown)$/.test(e.key))rangeSteps.add(e.target)
  else{
   rangeSteps.delete(e.target)
   if(/^(Home|End|PageUp|PageDown)$/.test(e.key))updateGapNotice(s.i,s.i,false)
  }
 }
 if(e.key==='Escape'){
 if(s.sourcePage&&!e.isComposing&&!e.target.closest('#desk')){e.preventDefault();return sourceBack()}
 if(s.inspectChange&&s.active==='confirm'){s.inspectChange=false;draw('impact');return}
 if(s.inspectFile&&s.active&&['review','file'].includes(s.active)){workflow('fileBack');return}
 if(s.active==='add'){s.active=s.beforeAdd||'';draw('add');return}
 if(s.active)toggle(s.active)
 else if(s.view!=='both')view('both',inStage()?canvasOrigin():s.view==='map'?(phone()?'spatial':'mapMax'):'read')
 }
 if(e.target.id==='criterion'&&e.key==='Enter'&&!e.isComposing){e.preventDefault();workflow('acceptClarify');return}
 if(e.target.id==='ask'&&e.key==='Enter'&&!e.isComposing&&!e.shiftKey){e.preventDefault();if(!s.busy)send()}
 if(e.target.closest('[data-dense-table]')&&/^row[0-9]+$/.test(e.target.id)&&['Home','End','ArrowUp','ArrowDown'].includes(e.key)){
  e.preventDefault()
  const list=axis(),edge=e.key==='Home'||e.key==='End'
  const j=e.key==='Home'?list[0]:e.key==='End'?list.at(-1):list[list.indexOf(s.i)+(e.key==='ArrowDown'?1:-1)]
  step(j,'row'+j,false,!edge);return
 }
 if(e.target.closest('.points')&&['Home','End'].includes(e.key)){
 e.preventDefault();let j=e.key==='Home'?axis()[0]:axis().at(-1);step(j,'point'+j)
 }
 if(e.target.closest('.points')&&['ArrowRight','ArrowLeft'].includes(e.key)){
 e.preventDefault();let j=axis()[axis().indexOf(s.i)+(e.key==='ArrowRight'?1:-1)];step(j,'point'+j,false,true)
 }
})
let wasPhone=phone()
window.addEventListener('resize',()=>{
 const narrow=phone()
 let returnFocus
 if(wasPhone!==narrow){
  if(narrow&&document.activeElement.id==='divider'){
   // Only reroute the keyboard when this very separator is disappearing.
   returnFocus=s.sourcePage?'evBack':s.view==='canvas'?'back':'spatial'
  }
  wasPhone=narrow
  if(s.sourcePage)s.view=narrow||s.sourcePage.max?'wide':'canvas'
  if(s.view==='canvas'&&narrow)s.view='wide'
  if(s.manual===null&&clean())s.active=narrow||['wide','read','map'].includes(s.view)?'':primary()
 }
 draw(returnFocus)
})
document.addEventListener('visibilitychange',()=>{if(document.hidden&&s.play){pause();draw()}})
const spaceObserver=new ResizeObserver(reserve)
spaceObserver.observe($('#desk'))
spaceObserver.observe($('#source'))
const densityObserver=new ResizeObserver(()=>{
 if(!s?.result||s.i<0)return
 const owners=[$('#slot'),$('#stage')];
 if(owners.some(owner=>{
  const card=owner.querySelector('[data-dense-render]'),width=owner.clientWidth
  if(!card||width<=0)return false
  const plot=card.querySelector('[data-axis-plan]')
  return needsDenseTable(s.result,width)!==(card.dataset.denseRender==='true')
   ||!!plot&&axisTickPlan(s.result,width).key!==plot.dataset.axisPlan
 }))queueMicrotask(()=>draw())
})
densityObserver.observe($('#slot'));densityObserver.observe($('#stage'))

$('#picker').onchange=e=>{const id=e.target.value;e.target.value=s.task?.id??'';changeCase(id)}
registerWorkflow()
$('dialog').oncancel=e=>{e.preventDefault();closeModal()}
window.addEventListener('hashchange',followHash)
const initial=location.hash.slice(1)
reset(initial==='empty'?'':tasks.find(t=>t.id===initial)?.id??tasks[0].id)
if(displayParams.get('from')==='discovery'){
 const q=displayParams.get('q')||'',sc=displayParams.get('scope')||''
 if(q){$('#ask').value=q;enable();$('#ask').dispatchEvent(new Event('input'))}
 const back='home.html?restore=1&q='+encodeURIComponent(q)
 const notice=$('#notice')
 if(notice){
  notice.innerHTML='已从资料发现带入问题草稿'+(sc?'（筛选：'+esc(sc)+'）':'')+'，未自动发送或采用 · <a href="'+back+'">← 返回原发现</a>'
 }
}
if(s.records.length&&displayParams.get('open')==='sources')proof(0,'sources',true)
