// Supplementary tasks use the same shelf. Nothing leaves this browser.
function blocker(){return s.preview?'confirm':s.askBack?'clarify':s.review?'review':''}
function isPreview(){
 const old=s.records.at(-1)
 return old&&old.time!==(s.result.labels[s.i]??'暂无有效值')
}
function syncGuard(){
 const g=$('#guard'), id=blocker()
 const edit=s.editing&&s.active!=='editing'&&!id
 g.hidden=!edit&&(!id||id===s.active)
 g.innerHTML=g.hidden?'':edit?btn('leaveEdit','edit','取消编辑并恢复草稿','正在编辑 · 取消编辑'):btn('resumeDecision','circle-check','返回待确认事项',id==='review'?'请先确认文件':id==='clarify'?'请先补充条件':'请先确认范围')
 $('#ask').setAttribute('aria-describedby',g.hidden?'notice':'guard')
 $('#send').title=id?'请先处理待确认事项':s.busy?'停止生成':'发送'
}
function exposeTab(node){
 const strip=$('#tabs'),slot=node?.closest('.oe-context-slot')
 if(!slot)return
 const box=strip.getBoundingClientRect(),r=slot.getBoundingClientRect()
 if(r.right>box.right-8)strip.scrollLeft+=r.right-box.right+8
 else if(r.left<box.left+8)strip.scrollLeft-=box.left+8-r.left
 tabEdges()
}
function fileName(file){
 const chars=Array.from(file.name)
 const visible=chars.length>18?chars.slice(0,5).join('')+'…'+chars.slice(-12).join(''):file.name
 return `<b title="${esc(file.name)}" aria-label="${esc(file.name)}">${esc(visible)}</b>`
}
function fileSummary(file){
 return `<span class="file-title">${fileName(file)}</span> <small>${file.size} B · 仅在本机</small>`
}
function filePanel(file,review){
 if(s.inspectFile)return btn('fileBack','chevron-left','返回附件','返回')+`<pre tabindex="0" id="fullFile">${review&&s.file?'原附件 · '+esc(s.file.name)+'\n':''}当前预览 · ${esc(file.name)}\n${file.size} B\n\n${esc(file.text)}</pre>`
 const replace=review&&s.file
 const info=replace?'<div class="replace-info"><span>将替换 '+fileName(s.file)+'</span><span>新附件 '+fileName(file)+'</span></div>':fileSummary(file)
 return info+btn('filePreview','eye','预览附件内容','预览')+
 (review?btn('dropReview','close',replace?'取消替换，保留原附件':'取消添加','取消')+btn('acceptFile','check',replace?'确认替换原附件':'确认加入本轮',replace?'确认替换':'确认添加'):btn('removeFile','trash','移除附件','移除'))
}
function comparison(){
 const a=s.pin,b=OE.snapshot(s,''),same=a.metric===b.metric&&a.unit===s.result.unit
 const cells=[['指标',a.metric,b.metric],['范围',a.scope,b.scope],[b.axis||'位置或时刻',a.time,b.time],['条件',a.conditions,b.conditions],['来源',a.source,b.source]]
 return `<div class="compare-values"><div>固定<strong>${esc(a.value)}</strong></div><div>当前<strong>${esc(b.value)}</strong></div></div><table class="oe-table pair-table"><thead><tr><th>对照项</th><th>固定</th><th>当前</th></tr></thead><tbody>${cells.filter(row=>row[1]||row[2]).map(row=>'<tr>'+row.map(cell=>'<td>'+esc(cell||'—')+'</td>').join('')+'</tr>').join('')}</tbody></table><p>${same?'固定读数不随预览改变。':'指标或单位不同，仅并列展示。'}不会自动带入提问。</p>`+btn('dialogUnpin','unpin-result','取消固定','取消固定')
}
function archiveReply(){
 if(s.draft&&!s.busy)s.log.push({q:s.draft,msg:s.msg,record:s.success&&s.task?s.records.length-1:-1})
}
function registerWorkflow(){
 Object.assign(panels,{
  clarify:()=>`<div class="oe-criterion-meta"><label for="criterion">补充条件</label><span id="criterionError" role="alert" ${s.askBack.invalid?'':'hidden'}>请填写条件</span></div><input class="oe-field" id="criterion" maxlength="80" aria-describedby="criterionError" ${s.askBack.invalid?'aria-invalid="true"':''} value="${esc(s.askBack.value)}" placeholder="例如，按月比较">`+btn('skipClarify','close','取消补充','取消')+btn('acceptClarify','check','应用补充条件','应用'),
  editing:()=>'<b>正在修改问题</b>'+btn('leaveEdit','close','取消编辑并恢复草稿','取消编辑'),
  review:()=>filePanel(s.review,true),
  file:()=>filePanel(s.file,false),
  detail:()=>`<span>${esc(s.detail)}</span>`+btn('askDetail','edit','修改条件','修改')+btn('removeDetail','close','移除条件','移除'),
  pair:()=>'<span>已固定 '+esc(s.pin.time)+' · '+esc(s.pin.value)+'</span>'+btn('comparePin','split-compare','查看读数对照','查看对照')+btn('unpin','unpin-result','取消固定','取消固定')
 })
 let batch=0
 $('#localFile').onchange=async e=>{
  const input=e.target,file=input.files[0],owner=s,n=++batch
  input.value=''
  if(!file)return
  const unavailable=message=>{
   note(message)
   const current=document.activeElement
   if(current!==document.body&&current!==input)return
   const trigger=s.active==='add'?$('#pickFile'):!s.active?$('#add'):null
   if(trigger?.getClientRects().length)trigger.focus({preventScroll:true})
  }
  if(file.size>1024*256||!/[.](txt|csv|md)$/i.test(file.name))return unavailable('请选择 256 KB 以内的 TXT、CSV 或 MD 文件')
  try{
   const raw=await file.arrayBuffer()
   if(owner!==s||n!==batch||s.busy||!clean())return
   let text
   try{text=new TextDecoder('utf-8',{fatal:true}).decode(raw)}
   catch{return unavailable('附件不是有效的 UTF-8 文本。请转换为 UTF-8 后重试。'+(s.file?'原附件已保留。':''))}
   s.review={name:file.name,size:file.size,text};s.inspectFile=false
   toggle('review',true)
  }catch{if(owner===s&&n===batch&&!s.busy&&clean())unavailable('文件无法读取，请重新选择')}
 }
}
function endEdit(){
 if(!s.editing)return
 const state=s.editing;s.editing=null
 $('#ask').value=state.saved;s.active=state.active;s.last=state.last;s.manual=state.manual
}
function workflow(id){
 const commands={
  askDetail:()=>{
   if($('dialog').open)closeModal()
   if(!clean())return toggle(blocker(),true)
   if(s.busy)return note('请等待本轮完成')
   s.askBack={value:s.detail||''};pause();toggle('clarify',true);$('#criterion').focus()
  },
  skipClarify:()=>{s.askBack=null;s.active='';draw('ask')},
  acceptClarify:()=>{
   const input=$('#criterion'),v=input.value.trim()
   if(!v){s.askBack.invalid=true;input.setAttribute('aria-invalid','true');$('#criterionError').hidden=false;input.focus();return}
   s.detail=v;s.askBack=null;s.active='';draw('tab-detail')
  },
  removeDetail:()=>{s.detail=null;s.active='';draw('ask')},
  resumeDecision:()=>toggle(blocker(),true),
  editQuestion:()=>{
   if(!clean())return toggle(blocker(),true)
   if(s.busy)return note('请等待本轮完成')
   if(!s.editing){
    s.editing={saved:$('#ask').value,active:s.active,last:s.last,manual:s.manual}
    $('#ask').value=s.draft||s.result?.question||''
   }
   toggle('editing',true);$('#ask').focus();$('#ask').select()
  },
  leaveEdit:()=>{endEdit();draw('ask')},
  pickFile:()=>{if(!clean())return toggle(blocker(),true);if(s.busy)return note('请等待本轮完成');$('#localFile').click()},
  filePreview:()=>{s.inspectFile=true;draw('fileBack')},
  fileBack:()=>{s.inspectFile=false;draw('filePreview')},
  dropReview:()=>{s.review=null;s.active='';draw(s.file?'tab-file':'add')},
  acceptFile:()=>{const replaced=!!s.file;s.file=s.review;s.review=null;s.active='';draw('tab-file');note(replaced?'已替换附件':'已添加附件')},
  removeFile:()=>{s.file=null;s.active='';draw('ask')},
  pin:()=>{
   if(s.pin)return commands.unpin()
   if(!clean())return toggle(blocker(),true)
   s.pin={...OE.snapshot(s,''),unit:s.result.unit};draw('tab-pair');note('已固定当前读数')
  },
  comparePin:()=>modal('读数对照',comparison(),'comparePin'),
  dialogUnpin:()=>commands.unpin(),
  unpin:()=>{if($('dialog').open)closeModal();s.pin=null;if(s.active==='pair')s.active='';draw('pin')},
  exportFail:()=>{closeModal();if(s.result){rememberExport(prepareExport(),'这是本机演示的模拟下载失败。');showExportError()}},
  exportAgain:()=>{const file=s.exportPending;closeModal();if(file)saveExport(file)},
  
 }
 if(!Object.hasOwn(commands,id))return false
 commands[id]();return true
}
function prepareExport(rows=s.rows){
 const ids=Object.freeze([...rows]),r=s.result
 const id=r.provenance?.id||s.task.id+'-'+(s.task.results.indexOf(r)+1)
 const what=ids.length?'所选'+ids.length+'行':'全部'+r.values.length+'行'
 const ranges=ids.length?'（原行 '+(ids.length>5?[...ids.slice(0,3),'…',ids.at(-1)]:ids).map(i=>typeof i==='number'?i+1:i).join('、')+'）':''
 return Object.freeze({text:OE.csv(r,ids,id),name:'OneEarth-'+id+'-'+what+'.csv',
  label:[r.scope,r.title,r.version,what+ranges].filter(Boolean).join(' · '),id,rows:ids})
}
// A successful export settles only the same bytes and file name, never another failed result.
const sameExport=(a,b)=>a===b||!!a&&!!b&&a.name===b.name&&a.text===b.text
const exportEntries=()=>s.exportErrors||[]
function rememberExport(file,reason){
 const entries=s.exportErrors??=[]
 const known=entries.find(entry=>sameExport(entry.file,file))
 if(known){known.reason=reason;s.exportPending=known.file}
 else{entries.push({file,reason});s.exportPending=file}
}
function showExportError(){
 const entries=exportEntries(),file=s.exportPending
 if(!file)return
 const choice=entries.length>1?'<p><label for="exportChooser">选择要重试的下载</label> <select class="oe-select" id="exportChooser">'+
   entries.map((e,i)=>'<option value="'+i+'" '+(e.file===file?'selected':'')+'>'+(i+1)+'. '+esc(e.file.label)+'</option>').join('')+'</select></p>':''
 const reason=entries.find(entry=>entry.file===file)?.reason||'未能创建下载。'
 const retained=f=>f.kind==='history-selection'?' 已保留该历史记录的原选行。':' 已保留当时采用的结果与选择。'
 const from=file.focus&&document.getElementById(file.focus)?.getClientRects().length?file.focus:'download'
 modal('下载未完成','<p id="failedExportLabel">'+esc(file.label)+'</p><p id="failedExportReason">'+esc(reason+retained(file))+'</p>'+choice+btn('exportAgain','download','重试下载','重试下载'),from)
 const chooser=$('#exportChooser')
 if(chooser)chooser.onchange=e=>{
  const item=entries[+e.target.value];if(!item)return
  s.exportPending=item.file
  $('#failedExportLabel').textContent=item.file.label
  $('#failedExportReason').textContent=item.reason+retained(item.file)
 }
}
function saveExport(file){
 try{
  download(file.text,file.name)
  s.exportErrors=exportEntries().filter(entry=>!sameExport(entry.file,file))
  if(sameExport(s.exportPending,file))s.exportPending=s.exportErrors.at(-1)?.file??null
 }
 catch{rememberExport(file,'未能创建下载。');showExportError()}
}
// Keep the accepted entry distinct from the browser's provisional destination.
let accepted=history.state?.oeIndex??0
function stamp(index,url=location.href){
 history.replaceState({...history.state,oeIndex:index},'',url)
}
stamp(accepted)
function restoreEntry(){
 const delta=accepted-history.state.oeIndex
 if(delta)history.go(delta)
}
function enterTask(id,historyMode){
 const hash='#'+(id||'empty')
 if(historyMode==='push'&&location.hash!==hash){
  history.pushState({oeIndex:++accepted},'',hash)
 }else{
  accepted=history.state?.oeIndex??accepted
  if(location.hash!==hash)stamp(accepted,hash)
 }
 reset(id)
 if(s.records.length&&displayParams.get('open')==='sources')proof(0,'sources',true)
}
function followHash(){
 // A typed hash creates an unnumbered entry. Give it its own position.
 if(history.state?.oeIndex==null)stamp(accepted+1)
 if($('dialog').open){s.fromHash=false;closeModal()}
 const raw=location.hash.slice(1)
 const id=raw==='empty'?'':tasks.find(t=>t.id===raw)?.id??tasks[0].id
 if((s.task?.id||'')===id){accepted=history.state.oeIndex;return}
 changeCase(id,true)
}
