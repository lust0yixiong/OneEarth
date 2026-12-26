// Host contracts for the unmodified Kit evidence canvas. Keep its selectors scoped
// so that a list inside Conversation never receives focus from a canvas action.
const s={records:[],view:'both',sourcePage:null};
const evidenceHost={};
const displayParams=new URLSearchParams(location.search);
const esc=OE.text;
const $=selector=>{
  const host=document.getElementById('evidenceStage');
  if(selector==='#stage')return host;
  if(selector==='#scroll')return document.getElementById('studyScroll');
  if(selector==='.grid')return document.querySelector('#studyScroll .st-table-wrap');
  return host.querySelector(selector);
};
const phone=()=>matchMedia('(max-width:780px)').matches;
const pause=()=>evidenceHost.pause();
const draw=focus=>evidenceHost.draw(focus);
const note=msg=>evidenceHost.note(msg);
const download=(text,name)=>evidenceHost.download(text,name);
const clean=()=>!evidenceHost.blocked();
const blocker=()=>evidenceHost.blocked()?'confirm':null;
const toggle=id=>document.querySelector('#tabs [data-tab="'+id+'"]')?.click();
function modal(title,html,from){
  const dialog=document.createElement('dialog');
  dialog.className='oe-dialog';
  dialog.innerHTML='<form method="dialog" class="oe-dialog-head"><h3>'+esc(title)+'</h3><button class="oe-btn oe-square" aria-label="关闭">'+glyph('close')+'</button></form>'+html;
  document.body.append(dialog);
  dialog.onclose=()=>{dialog.remove();document.getElementById(from)?.focus()};
  dialog.showModal();
}
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&s.sourcePage&&!e.isComposing&&!e.target.closest('#desk,dialog')){
    e.preventDefault();sourceBack();
  }
});

const kit=OEStudyData.kit;
const ico=k=>`<svg class="oe-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${kit[k]}"/></svg>`
// Shared Kit glyph and accessible name. Never infer an action from a translated string.
const toolIcon=(key,name,attrs='',classes='',suffix='')=>
 `<button type="button" class="oe-action-icon ${classes}" aria-label="${OE.text(name)}" data-glyph="${key}" ${attrs}>${ico(key)}${suffix}</button>`;
const btn=(id,k,t,label='',attr='')=>{
 const compact=k&&(/^(pin|download|basis|proof(?:-\d+)?|restoreLayer)$/.test(id));
 if(compact)label='';
 return `<button id="${id}"  data-hint aria-label="${t}" class="oe-btn oe-quiet ${label?'':'icon'} ${({play:'oe-timeline-play',prev:'oe-timeline-step',next:'oe-timeline-step',collapse:'oe-shelf-fold',basis:'oe-basis-btn',proof:'oe-basis-btn'})[id]||''}" ${attr}>${k?ico(k):''}${label}</button>`
}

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
function isPreview(){
 const old=s.records.at(-1)
 return old&&old.time!==(s.result.labels[s.i]??'暂无有效值')
}
