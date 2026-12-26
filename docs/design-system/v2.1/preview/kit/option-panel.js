// Composition of oe-popover, oe-select, oe-switch, oe-btn and a labelled native checkbox.
// The caller owns data and placement. One menu depth, no nested floating surfaces.
function optionPanel(host,{icon,read,change,close}){
 let page=null
 const text=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
 const find=id=>read().find(f=>f.id===id)
 function draw(dest,focus=false){
  if(host.hidden)return
  const state=read(),selected=state.find(f=>f.id===dest)
  const old=host.contains(document.activeElement)?document.activeElement.id:null
  page=selected?.id||null
  host.dataset.subview=page||''
  function field(f){
   const key=text(f.id),label=text(f.label)
   const lead=`<span>${label}</span>`
   if(f.kind==='pick'){
    const c=f.options.find(o=>o.value===f.value)
    return `<div class="op-line">${lead}<button class="oe-select" type="button" id="${key}" data-open="${key}" aria-label="${label}，${text(c?.label||f.currentLabel||f.label)}" aria-haspopup="menu">${c?.icon?icon(c.icon):''}<strong>${text(c?.label||f.currentLabel||f.label)}</strong></button></div>`
   }
   if(f.kind==='segment')return `<div class="op-line">${lead}<div role="group" class="oe-switch" aria-label="${label}">${f.options.map((o,i)=>`<button id="${key}-${i}" data-field="${key}" data-i="${i}" aria-pressed="${o.value===f.value}" ${o.disabled?'disabled':''}>${text(o.label)}</button>`).join('')}</div></div>`
   if(f.kind==='info')return `<button class="op-line oe-btn oe-text" type="button" id="${key}" data-open="${key}" aria-label="${label}，${text(f.value)}，${text(f.title)}">${lead}<strong>${text(f.value)} ${icon('info')}</strong></button>`
   if(f.kind==='check')return `<label class="op-line op-check">${lead}<input id="${key}" type="checkbox" ${f.value?'checked':''}></label>`
   return `<button class="oe-btn oe-text op-command" type="button" id="${text(f.domId||f.id)}" data-do="${key}">${icon(f.icon)}${label}</button>`
  }
  const head=selected?`<button id="opBack" type="button" class="oe-btn oe-text op-back" aria-label="返回，${text(selected.title||selected.label)}">${icon('chevron-left')}${text(selected.title||selected.label)}</button>`:''
  host.innerHTML=!selected?state.map(field).join(''):head+(selected.kind==='info'?
   `<div class="op-help" tabindex="0">${selected.lines.map(line=>`<p>${text(line)}</p>`).join('')}</div>`:
   `<div role="menu" aria-label="${text(selected.label)}">${selected.options.map((o,i)=>`<button class="oe-btn oe-text op-item" id="pick-${i}" role="menuitemradio" aria-checked="${selected.value===o.value}" tabindex="-1" data-i="${i}" ${o.disabled?'disabled':''}>${o.icon?icon(o.icon):''}<span>${text(o.label)}${o.help?`<small>${text(o.help)}</small>`:''}</span>${selected.value===o.value?icon('check'):''}</button>`).join('')}</div>`)
  const enabled=host.querySelector('[role=menuitemradio][aria-checked=true]:enabled')||host.querySelector('[role=menuitemradio]:enabled')
  if(enabled)enabled.tabIndex=0
  const fallback=enabled||host.querySelector('button:enabled,input')
  const target=typeof focus==='string'?document.getElementById(focus):focus?fallback:old?document.getElementById(old)||fallback:null
  if(target&&host.contains(target))target.focus({preventScroll:true})
  if(focus)host.scrollTop=0
  if(focus&&target&&target.offsetTop+target.offsetHeight>host.clientHeight)host.scrollTop=target.offsetTop+target.offsetHeight-host.clientHeight+6
 }
 function back(){if(!page)return close();draw(null,page)}
 host.onchange=e=>{if(e.target.type==='checkbox')change(e.target.id,e.target.checked)}
 host.onclick=e=>{
  const b=e.target.closest('button')
  if(!b||b.disabled)return
  if(b.id==='opBack')return back()
  if(b.dataset.open)return draw(b.dataset.open,true)
  if(b.dataset.do)return change(b.dataset.do,true)
  const f=find(b.dataset.field||page),o=f?.options?.[Number(b.dataset.i)]
  if(!o||o.disabled)return
  change(f.id,o.value)
  if(!host.hidden)draw(null,page?f.id:b.id)
 }
 host.onkeydown=e=>{
  if(e.isComposing||e.keyCode===229)return
  const b=e.target.closest('button')
  if(e.key==='Escape'){e.stopPropagation();e.preventDefault();return back()}
  if(!['ArrowDown','ArrowUp','Home','End','ArrowLeft','ArrowRight'].includes(e.key)||!b)return
  const inc=['ArrowDown','ArrowRight'].includes(e.key)?1:-1
  if(!page&&b.dataset.open){e.preventDefault();draw(b.dataset.open,true);return}
  const wrap=b.closest('[role=menu],.oe-switch')
  if(!wrap)return
  e.preventDefault()
  const list=[...wrap.querySelectorAll('button:enabled')]
  const i=e.key==='Home'?0:e.key==='End'?list.length-1:(list.indexOf(b)+inc+list.length)%list.length
  if(page){b.tabIndex=-1;list[i].tabIndex=0;list[i].focus()}
  else list[i].click()
 }
 return {open:(dest=null,focus=true)=>{host.hidden=false;draw(dest,focus)},refresh:()=>draw(page),hide:()=>{host.hidden=true;page=null},back,get page(){return page}}
}

