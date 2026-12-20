// Shared across configurations. A selection is independent from the cursor and from the next question.
function summary(){
 const r=s.result
 if(!s.rows.length)return r.source
 const total=s.rows.reduce((v,j)=>v+r.values[j],0)
 const amount=r.summary==='sum'?' · 合计 '+OE.format(r,total):r.summary==='mean'?' · 均值 '+OE.format(r,total/s.rows.length):''
 return '已选 '+s.rows.length+' 行'+amount+(s.carry?' · 已带入':'')
}
function exportTitle(){
 const action=s.rows.length?'导出所选 '+s.rows.length+' 行 CSV':'导出全部 CSV'
 return s.preview?action+'，仅已采用条件（不含预览）':action
}
function refreshSummary(){
 const el=$('#selectionSummary'),b=$('#download')
 if(el)el.textContent=el.title=summary()
 if(b)b.setAttribute('aria-label',b.title=exportTitle())
}
function proposed(){
 const r=OE.select(s.task,s.preview.picks)
 const prev=r.labels.indexOf(when(s.i))
 const i=OE.valid(r).includes(prev)?prev:OE.start(s.task,s.preview.picks).i
 return {r,i,value:OE.format(r,r.values[i])}
}
function tabCaption(c){
 if(c.type==='sequence')return when(s.i).length<=6?when(s.i):s.result.short?.[s.i]||short(s.i)
 if(c.type==='choice')return c.options[s.picks[c.id]]
 if(c.type==='selection')return (s.carry?'带入':'选中')+s.rows.length+'行'
 return c.label
}
function phase(status,text){
 s.status=status;s.msg=text;s.busy=['queued','reading','streaming'].includes(status)
 s.success=status==='done'
 $('#phase').textContent=text
}
function showProgress(){
 const box=$('#runState')
 box.hidden=!s.busy
 box.textContent=s.busy?s.msg:''
}

function navigation(){
 const separate=!phone()&&(s.view==='canvas'||s.view==='both'&&s.task?.map)
 const divider=$('#divider')
 divider.hidden=!separate
 const split=s.view==='canvas'?s.canvasSplit??(s.sourcePage?42:32):s.split??42
 document.body.style.setProperty('--split',split+'%')
 divider.setAttribute('aria-valuenow',split)
 $('#views').innerHTML=!phone()?'':[['conversation','message','对话',s.view==='both'||s.view==='read'],...(s.task?.map?[['spatial','map','地图',s.view==='map']]:[]),...(s.result?[['analysis','open-canvas','画布',inStage()]]:[])].map(([id,icon,label,on])=>btn(id,icon,label,'','aria-pressed="'+on+'"')).join('')
}
function setSplit(n){
 if($('#divider').hidden)return
 s[s.view==='canvas'?'canvasSplit':'split']=Math.max(32,Math.min(64,Math.round(n)))
 navigation();reserve()
}
const separator=document.getElementById('divider')
separator.onkeydown=e=>{
 if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
 e.preventDefault()
 setSplit(e.key==='Home'?32:e.key==='End'?64:+separator.getAttribute('aria-valuenow')+(e.key==='ArrowRight'?2:-2))
}
separator.onpointerdown=e=>separator.setPointerCapture(e.pointerId)
separator.onpointermove=e=>{if(separator.hasPointerCapture(e.pointerId))setSplit(e.clientX*100/innerWidth)}
