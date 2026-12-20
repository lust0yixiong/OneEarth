// Shared by the full workbench, state explorer and comparison prototype.
(()=>{
 const ask=document.getElementById('ask'), bar=ask.parentElement
 const add=bar.querySelector('#add,#addBtn'), send=bar.querySelector('#send,#sendBtn')
 const icon=d=>'<svg class="oe-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="'+d+'"/></svg>'
 bar.classList.add('oe-writing')
 ask.before(add)
 send.insertAdjacentHTML('beforebegin','<label class="oe-response">'+icon('M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3ZM9 12l2 2 4-4')+'<span>自动选择</span>'+icon('M5 9l7 7 7-7')+'<select aria-label="回答模式（本地演示）"><option>自动选择</option><option>快速回答</option><option>深入分析</option></select></label>'+
 '<button type="button" id="dictate" aria-expanded="false" aria-controls="voiceExample" title="语音输入（离线演示）" aria-label="语音输入（离线演示）">'+icon('M9 5a3 3 0 1 1 6 0v7a3 3 0 0 1-6 0zM5 10v2a7 7 0 0 0 14 0v-2M12 19v3')+'</button>')
 bar.insertAdjacentHTML('beforeend','<div id="voiceExample" hidden><span>语音示例 · 未启用麦克风</span><p>请对比这两组结果。</p><button type="button" id="dismissVoice">取消</button><button type="button" id="insertVoice">插入文字</button></div>')
 const select=bar.querySelector('select'),mic=bar.querySelector('#dictate'),example=bar.querySelector('#voiceExample')
 const focus=()=>ask.focus({preventScroll:true})
 function voice(open){
  example.hidden=!open
  mic.setAttribute('aria-expanded',String(open))
  if(open)bar.querySelector('#insertVoice').focus({preventScroll:true})
 }
 function measure(){
  if(!bar.hasAttribute('data-writing'))return
  const y=ask.scrollTop
  ask.style.height='auto'
  ask.style.height=ask.scrollHeight+'px'
  ask.scrollTop=y
 }
 function enter(){
  bar.setAttribute('data-writing','')
  measure()
 }
 function leave(){
  voice(false)
  bar.removeAttribute('data-writing')
  ask.style.removeProperty('height')
  ask.scrollTop=0
 }
 ask.addEventListener('focus',enter)
 ask.addEventListener('input',measure)
 bar.addEventListener('click',e=>{if(e.target===bar)focus()})
 select.onchange=()=>{bar.querySelector('.oe-response span').textContent=select.value;focus()}
 mic.onclick=()=>{if(example.hidden){focus();voice(true)}else{voice(false);focus()}}
 bar.querySelector('#dismissVoice').onclick=()=>{voice(false);focus()}
 bar.querySelector('#insertVoice').onclick=()=>{
  ask.setRangeText(example.querySelector('p').textContent,ask.selectionStart,ask.selectionEnd,'end')
  voice(false);focus();ask.dispatchEvent(new Event('input',{bubbles:true}))
 }
 // Keep the original click target stationary until pointer activation completes.
 let press=null,releaseTimer
 const settle=()=>{if(!press&&!bar.contains(document.activeElement))leave()}
 const release=()=>{
   clearTimeout(releaseTimer)
   press=null
   requestAnimationFrame(settle)
 }
 document.addEventListener('pointerdown',e=>{
   if(e.pointerType==='touch'&&!e.isPrimary)return
   clearTimeout(releaseTimer)
   const touchControl=bar.hasAttribute('data-writing')&&/^(touch|pen)$/.test(e.pointerType)&&
    !!e.target.closest('button,summary,select,input[type=checkbox],a[href]')
   press={id:e.pointerId,type:e.pointerType,touchControl,released:false}
   if(!example.hidden&&!example.contains(e.target)&&!mic.contains(e.target))voice(false)
 },true)
 document.addEventListener('pointercancel',e=>{if(press?.id===e.pointerId)release()},true)
 document.addEventListener('pointerup',e=>{
   if(press?.id!==e.pointerId)return
   if(!press.touchControl){release();return}
   // A compatibility click may arrive after focusout on touch. Defer reflow,
   // not the click itself. If a gesture produces no click, this hold expires.
   press.released=true
   releaseTimer=setTimeout(release,450)
 },true)
 document.addEventListener('click',e=>{
   if(!press?.released||e.detail===0||!e.isTrusted)return
   if(e.pointerType&&e.pointerType!==press.type)return
   if(e.pointerType&&e.pointerId>=0&&e.pointerId!==press.id)return
   release()
 },true)
 bar.addEventListener('focusout',()=>queueMicrotask(settle))
 bar.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!e.isComposing&&e.keyCode!==229&&e.target!==select){
    e.preventDefault();e.stopPropagation()
    if(!example.hidden){voice(false);focus()}
    else{document.activeElement.blur();leave()}
  }
 },true)
 let lastWidth,resizeFrame
 new ResizeObserver(([entry])=>{
  const w=entry.contentRect.width
  if(w===lastWidth)return
  lastWidth=w
  // Width may reflow the textarea. Apply its height in the next frame,
  // not during delivery of the very resize notification it can affect.
  if(resizeFrame)return
  resizeFrame=requestAnimationFrame(()=>{
   resizeFrame=0
   if(bar.isConnected)measure()
  })
 }).observe(bar)
 bar.addEventListener('oe-sent',()=>{if(bar.contains(document.activeElement))document.activeElement.blur();leave()})
 if(document.activeElement===ask)enter()
})()
