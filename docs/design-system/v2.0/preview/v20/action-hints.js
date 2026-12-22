/* V2.0 · One floating hint for the workbench and the catalogue's shadow controls. */
(()=>{
  const hint=document.createElement('div');
  hint.id='oeActionHint';hint.hidden=true;hint.setAttribute('role','tooltip');
  document.body.append(hint);
  let current=null,clock=0,lastKey=false;
  const matches=el=>el?.matches?.('[data-glyph],button[data-tip],button[data-hint],#appAdd,#send,#dictate,#appAbout,#appBackGlobe,#replay,.oe-btn.icon[aria-label],.oe-square[aria-label],.app-status-btn[aria-label],.app-geo-tools button,.oe-content-action[aria-label],#scJump,.oe-response select');
  function dismiss(){
    clearTimeout(clock);clock=0;
    if(current?.getAttribute('aria-describedby')===hint.id)current.removeAttribute('aria-describedby');
    current=null;hint.hidden=true;hint.textContent='';
  }
  function place(node){
    if(!node.isConnected||node.closest('[hidden]')||!node.getClientRects().length)return dismiss();
    const root=node.closest('dialog[open]')||document.body;
    if(hint.parentElement!==root)root.append(hint);
    const box=node.getBoundingClientRect(),pad=8;
    const label=node.dataset.hint||node.dataset.tip||node.getAttribute('aria-label');
    if(!label)return dismiss();
    hint.textContent=label;
    if(label!==node.getAttribute('aria-label')&&!node.hasAttribute('aria-describedby'))node.setAttribute('aria-describedby',hint.id);
    hint.style.left='0px';hint.style.top='0px';hint.hidden=false;
    const w=hint.offsetWidth,h=hint.offsetHeight;
    const left=Math.max(pad,Math.min(innerWidth-pad-w,box.left+(box.width-w)/2));
    const top=box.top>=h+pad*2?box.top-h-pad:box.bottom+pad;
    hint.style.left=Math.round(left)+'px';
    hint.style.top=Math.round(Math.max(pad,Math.min(innerHeight-pad-h,top)))+'px';
  }
  function show(e,keyboard){
    const node=e.composedPath().find(matches);
    if(node&&current===node)return;
    dismiss();
    if(!node||node.disabled||e.pointerType==='touch')return;
    const title=node.getAttribute('title');
    if(title){
      if(!node.getAttribute('aria-label'))node.setAttribute('aria-label',title);
      node.removeAttribute('title');
    }
    current=node;
    clock=setTimeout(()=>{if(current===node)place(node)},keyboard?90:320);
  }
  document.addEventListener('pointerover',e=>show(e,false),true);
  document.addEventListener('pointerout',e=>{
    if(current&&e.composedPath().includes(current)&&!current.contains(e.relatedTarget))dismiss();
  },true);
  document.addEventListener('focusin',e=>{if(lastKey)show(e,true)},true);
  document.addEventListener('focusout',dismiss,true);
  document.addEventListener('pointerdown',()=>{lastKey=false;dismiss()},true);
  window.addEventListener('keydown',e=>{
    lastKey=true;
    if(e.key==='Escape'&&!hint.hidden&&!e.isComposing){e.preventDefault();e.stopImmediatePropagation()}
    dismiss();
  },true);
  for(const event of ['resize','blur','scroll'])window.addEventListener(event,dismiss,event==='scroll');
  document.addEventListener('close',dismiss,true);
  document.addEventListener('click',dismiss,true);
  // A hotkey or an asynchronous render can replace a hovered row.
  if(window.MutationObserver)new MutationObserver(()=>{
    if(current&&!current.isConnected)dismiss();
  }).observe(document.body,{childList:true,subtree:true});
})();

