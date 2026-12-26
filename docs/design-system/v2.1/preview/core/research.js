/* OneEarth V2.0 · offline research turns, all views share row identity. */
window.attachResearch = function(host){
 const {el,state,cardShell,icon,toast,syncSend,download,closeMenu,openTask}=host;
 const cases=window.OE20Cases, order=Object.keys(cases).sort((a,b)=>(cases[a].rank??99)-(cases[b].rank??99));
 const body=document.body, by=id=>document.getElementById(id), h=OE.text;
 const sessions=new Map(),drafts=new Map();
 let c,x;
 const active=()=>!!c&&state.stage==='study'&&state.taskId===c.id;
 const key=()=>state.stage==='study'?state.taskId:state.stage;
 const text=s=>h(s).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
 const b=(act,content,cl='st-tool',attr='')=>`<button type="button" class="${cl}" data-r="${act}" ${attr}>${content}</button>`;
 const tool=(act,glyph,name,cl='',attr='',suffix='')=>toolIcon(glyph,name,`data-r="${act}" ${attr}`,cl,suffix);
 // The same row may appear in prose, a grid and a side panel. Keep its label in the accessible name.
 const rowTool=(act,i,glyph,verb,attr='')=>tool(act+':'+i,glyph,verb+' · '+label(i),act==='inline'?'rc-row-action rc-inline':'rc-row-action',attr);
 const proofTool=(i,quote=false)=>rowTool('proof',i,'paper',quote?'核对引句':'查看依据');
 const pointTool=i=>rowTool('point',i,'pin','在地图定位参考点');
 const wideTool=()=>tool('wide',x.wide?'minimize':'maximize',x.wide?'还原分栏':'最大化画布');
 const backTool=name=>tool('back',x.stack.length>1?'home':'return-to-chat',name);
 const tabs=(prefix,items,value)=>items.map(([id,l])=>b(prefix+':'+id,l,'st-tool',`aria-pressed="${id===value}"`)).join('');
 const all=()=>c.rows.map((r,i)=>i);
 const subset=()=>all().filter(i=>(!x.limit||x.limit.includes(i))&&(x.group==='全部'||x.group===c.rows[i].kind));
 const picked=()=>all().filter(i=>x.sel.has(i));
 const label=i=>c.rows[i].name+(c.paper?' · '+c.rows[i].source.slice(-4):c.rows.filter(r=>r.name===c.rows[i].name).length>1?' · '+c.rows[i].role:'');
 const last=()=>x.stack.at(-1)||'';
 const fresh=()=>({saved:loadSet(),reuse:new Set(),hot:-1,group:'全部',mode:'需求',sel:new Set(),carry:[],stack:[],turns:[],fold:false,wide:false,point:-1,expanded:false,open:false,returns:[],answers:{},notes:{},list:false,origin:false,scroll:0});
 function allowed(r){
  if(!Array.isArray(r.point)||r.point.length!==2)return false;
  const [lon,lat]=r.point;
  return r.spatial?.body==='earth'&&r.spatial?.geometry==='reference'&&r.spatial?.source===r.line&&Number.isFinite(lon)&&Number.isFinite(lat)&&Math.abs(lon)<=180&&Math.abs(lat)<=90&&(lon!==0||lat!==0||r.spatial.verifiedOrigin===true)
 }
 // Reload only in this tab. A fresh link and the manual always start at their requested task.
 const reloadKey='oneearth:v2.1:resume:'+location.pathname+location.search;
 const embedded=window.parent!==window;
 window.addEventListener('pagehide',()=>{
  if(embedded)return;
  try {
   if(!active()){sessionStorage.removeItem(reloadKey);return}
   const {answers,notes,generated,turns,carry,list,group,open,expanded,limit,point,origin}=x;
   const data={answers,notes,generated,turns,carry,list,group,open,expanded,limit,point,origin,
     scroll:el.studyScroll.scrollTop,selected:picked(),draft:el.input.value,id:c.id};
   sessionStorage.setItem(reloadKey,JSON.stringify(data))
  }catch{}
 });
 function restoreReload(){
  if(embedded)return;
  try{
   const data=sessionStorage.getItem(reloadKey);sessionStorage.removeItem(reloadKey);
   if(!data||performance.getEntriesByType('navigation')[0]?.type!=='reload')return;
   const {id,selected,draft,...saved}=JSON.parse(data);
   if(!Object.hasOwn(cases,id))return;
   sessions.set(id,{...fresh(),...saved,sel:new Set(selected),visited:true});
   drafts.set(id,draft);return id
  }catch{}
 }
 function leave(){
  drafts.set(key(),el.input.value);
  if(!active())return;
  by('appMobSrc').textContent='依据';
  document.querySelectorAll('#appMobViews [data-mview]').forEach(btn=>{btn.hidden=false;btn.setAttribute('aria-pressed',String(btn.dataset.mview==='left'))});
  rawPositions();cancelBrush();x.hot=-1;x.scroll=el.studyScroll.scrollTop;x.lastId=null;hidePanel();
  delete body.dataset.research;delete body.dataset.rcPanel;delete body.dataset.rcWide;
  el.legend.contentSignature=null;el.legend.innerHTML='';el.source.contentSignature=null;
  el.input.removeAttribute('data-rc');el.collapseBox.innerHTML='';c=null;
 }
 function start(id){
  c=cases[id];
  const rows=c.rows.map(r=>(r.point||r.extent)&&!allowed(r)?{...r,point:null,extent:null,status:'空间参考待核'}:r);
  c={...c,rows,geo:c.geo?.bbox||rows.some(r=>r.point)?c.geo:null}; if(!sessions.has(id))sessions.set(id,fresh());x=sessions.get(id);
  body.dataset.research=id;el.input.dataset.rc=id;
  state.taskId=id;state.picks={};state.result=null;state.index=-1;state.turns=[{q:c.q}];
 }
 function restore(){el.input.value=drafts.get(key())||'';el.input.style.height='';syncSend()}
 function match(q){return order.find(id=>[id,'#'+id,cases[id].q,cases[id].label].includes(q))}
 function route(q){
  if(!active())return false;
  if(!q)return true;
  const refs=x.carry.map(i=>label(i)+(c.rows[i].kind==='排除'?'（排除项）':''));
  const reply=q==='这组资料还要核对什么？'&&refs.length?x.carry.map(i=>label(i)+'（'+c.rows[i].kind+' · '+c.rows[i].role+'） · '+c.rows[i].status).join('\n')+'\n'+c.note:q===c.ask?c.reply:'离线样例已保留原问，未发起新检索。';
  x.turns.push({q,refs,reply,ids:x.carry.slice()});state.turns.push({q});x.carry=[];x.open=false;x.generated=null;x.conflict=null;
  el.input.value='';el.input.style.height='';syncSend();hidePanel();draw();OEGlobe.resize();el.studyScroll.scrollTo({top:el.studyScroll.scrollHeight,behavior:'instant'});return true;
 }
 function progress(){
  const p=by('rc-progress');if(!p)return;
  const outcome=c.type==='interrupt'?c.title:c.type==='clarify'?'待补充 '+c.fields.length+' 项':c.rows.length?c.rows.length+' 条资料':'已收录原答';
  const time=Number.parseFloat(c.time),elapsed=Number.isFinite(time)?' · '+Math.floor(time/60)+' 分 '+Math.floor(time%60)+' 秒':'';
  const links=c.rows.length?tool('sources','source-list','查看 '+c.rows.length+' 条依据'):'';
  const lines=c.steps.filter(s=>!['原问已保留',c.title,c.note].includes(s));
  const reasons=all().filter(i=>!eligible(i));
  const refs=c.claim?.length&&!reasons.length?c.claim:reasons;
  const trace=refs.length?'<div class="r6-trace">'+(reasons.length?'排除依据':'结论依据')+refs.map(i=>b('proof:'+i,h(label(i)),'rc-link')).join('')+'</div>':'';
  const foot=by('r6-note');if(foot)foot.hidden=x.expanded;
  p.innerHTML=`<div class="rc-line">${b('expand',icon('oe-clock')+'研究进展 · '+h(outcome)+elapsed+icon(x.expanded?'oe-chev-d':'oe-chev-r'),'st-tool',`aria-expanded="${x.expanded}"`)}</div>`+
   (x.expanded?`<div class="rc-steps">${c.note?'<p>'+h(c.note)+'</p>':''}<ol>${lines.map(s=>'<li>'+h(s)+'</li>').join('')}</ol>${trace}${links}<small>${c.spaceInfo?h(c.spaceInfo)+'<br>':''}评测记录 · 本轮总耗时</small></div>`:'')
 }

 function timeline(){
  const [start,end]=c.years, span=end-start+1;
  return `<div class="rc-window"><div><b>${start}.01</b><span>标称重叠 ${span*12} 个月</span><b>${end}.12</b></div><div class="rc-years" aria-label="目标窗口 ${span} 年">${Array.from({length:span},(_,i)=>`<i title="${start+i} 年"></i>`).join('')}</div></div>`;
 }
 function table(big){
  const ids=subset(), count=x.sel.size, groups=['全部',...new Set(c.rows.map(r=>r.kind))];
  const r={title:c.title,unit:ids.length+' 项',chart:'table',labels:[],values:[],source:c.scope};
  Object.assign(s,{result:r,i:-1,rows:[],pin:null,preview:null,records:[]});
  const tmp=document.createElement('template');
  tmp.innerHTML=cardShell({...s,table:true,fold:x.fold,view:big?(x.wide?'wide':'canvas'):'both',plotWidth:big?by('objectStage').clientWidth:el.studyScroll.clientWidth});
  const base=tmp.content.firstElementChild;
  base.classList.add('oe-object-card','rc-table');
  const box=base.querySelector('footer');
  base.querySelectorAll('button').forEach(k=>k.dataset.r=k.id);
  if(!box)return base.outerHTML;
  const roles=x.mode==='需求',paper=c.paper,chosen=ids.filter(i=>x.sel.has(i));
  const row=i=>{
   const r=c.rows[i],is=x.sel.has(i);
   const cell1=b('peek:'+i,roles?r.role:r.name,'rc-name')+`<small>${roles?r.name:r.role}${paper?' · '+r.source.slice(-4):''}</small>`;
   return `<tr data-i="${i}" class="${is?'is-cur':''} ${x.point===i?'rc-focus':''}"><td><input type="checkbox" aria-label="勾选 ${label(i)}" data-pick-row="${i}" ${is?'checked':''}></td><td>${cell1}</td><td>${r.spec}<small>${r.kind} · ${r.status}</small></td><td>${proofTool(i,paper&&r.kind!=='排除')}${r.point?pointTool(i):c.rows.some(t=>t.point)?'<small>无定位坐标</small>':''}</td></tr>`;
  };
  const fields=`<div class="rc-controls">${x.limit?b('unlimit','筛选 · '+x.limit.length+' 点 ×','rc-link'):''}<div>${tabs('group',groups.map(g=>[g,g]),x.group)}</div>${b('mode',roles?'按资料':'按需求','st-tool')}</div>
   ${c.years&&x.group===c.initial?timeline():''}
   <div class="grid oe-table-wrap rc-grid"><table class="st-table"><thead><tr><th><input type="checkbox" data-pick-row="all" aria-label="全选当前筛选" ${!ids.length?'disabled':chosen.length===ids.length?'checked':''}></th><th>${roles?'研究需求':'资料'}</th><th>规格与核对</th><th>核查</th></tr></thead><tbody>${ids.map(row).join('')||'<tr><td colspan="4">当前筛选没有记录</td></tr>'}</tbody></table></div>`;
  box.innerHTML=`<span>${count?'已选 '+count+' 项'+(count>chosen.length?' · 筛选外 '+(count-chosen.length):''):'当前 '+ids.length+' 项'}</span>${count>=2?tool('compare','split-compare','对比所选资料'):''}${picked().some(i=>eligible(i)&&!x.saved.has(i))?tool('save','bookmark','加入研究集'):''}${count?b('carry',differs()?'替换引用':'带入追问','rc-link'):''}${tool('export','download',count?'导出所选 '+count+' 项':'导出当前 '+ids.length+' 项','',count||ids.length?'':'disabled')}`;
  return base.outerHTML.replace('<!--fields-->',()=>fields);
 }
 function fieldText(f,n){
  const ids=x.answers[n]||[],note=(x.notes[n]||'').trim();
  if(f.requiresName!=null&&ids.includes(f.requiresName))return note;
  if(f.disclose){
   if(ids.includes(f.disclose.general))return f.options[f.disclose.general];
   return note
  }
  const vals=f.options.filter((v,j)=>ids.includes(j)&&j!==f.allIndex);
  return [vals.join('、'),note].filter(Boolean).join(' · ')
 }
 function fieldReady(){
  return c.fields.every((f,n)=>!!fieldText(f,n))
 }
 function fieldParts(){return c.fields.map((f,n)=>f.name+'为'+fieldText(f,n))}
 function changedFields(){
  return fieldParts().map((v,n)=>({old:x.generated?.parts[n],v,n})).filter(t=>t.old!==t.v)
 }
 function freshDraft(){return fieldParts().join('，')+'。'}
 function updateDraftUI(){
  if(c.type!=='clarify')return;
  const t=document.querySelector('[data-r=apply]'),msg=by('r6-change');if(!t||!msg)return;
  const ready=fieldReady(),prev=x.generated,dirty=!!prev&&changedFields().length>0&&!!el.input.value.trim();
  t.disabled=!ready;t.textContent=dirty?'更新草稿':'填入草稿';
  const missing=c.fields.some((f,n)=>f.requiresName!=null&&x.answers[n]?.includes(f.requiresName)&&!fieldText(f,n));
  msg.textContent=missing?'请填写具体地名':!ready?'请补全各项，或选择通用范围':dirty?'待更新 · '+changedFields().map(k=>c.fields[k.n].name).join('、'):'填入后可以编辑';
  const flag=by('r6-stale');if(flag)flag.hidden=!dirty;
 }
 function commitDraft(value){
  if(value.length>el.input.maxLength&&el.input.maxLength>0){toast('内容超出输入框长度，请先精简');return}
  x.generated={parts:fieldParts(),text:freshDraft()};x.conflict=null;
  el.input.value=value;el.input.dispatchEvent(new Event('input',{bubbles:true}));syncSend();
  draw();el.input.focus()
 }
 function applyDraft(){
  if(!fieldReady())return;
  const before=el.input.value,auto=freshDraft(),prev=x.generated;
  if(!before.trim()||before===prev?.text||before===auto)return commitDraft(auto);
  let next=before,delta=changedFields(),ok=!!prev&&delta.length>0;
  for(const t of delta){
   if(!t.old||next.split(t.old).length!==2){ok=false;break}
   next=next.replace(t.old,()=>t.v)
  }
  if(!delta.length){toast('已保留手动编辑的草稿');el.input.focus();return}
  x.conflict={before,delta,next:ok?next:before.trimEnd()+'\n补充条件：'+delta.map(o=>o.v).join('，')+'。',ok};
  draw();by('r6-keep')?.focus()
 }
 function chooseField(n,j){
  const f=c.fields[n],old=x.answers[n]||[],has=old.includes(j),ids=f.options.map((v,k)=>k).filter(k=>k!==f.allIndex);
  let chosen=f.multi?(has?old.filter(k=>k!==j):[...old,j]):has?[]:[j];
  if(f.multi&&f.allIndex!=null){
   if(j===f.allIndex)chosen=has?[]:ids;
   chosen=chosen.filter(k=>k!==f.allIndex);
   if(ids.every(k=>chosen.includes(k)))chosen.push(f.allIndex)
  }
  if(f.requiresName!=null&&j!==f.requiresName&&!has)x.notes[n]='';
  x.answers[n]=chosen;x.conflict=null;
  draw();
  const action=document.querySelector('[data-r="field:'+n+'-'+j+'"]');
  if((f.disclose?.write===j||f.requiresName===j)&&!has)document.querySelector('[data-note="'+n+'"]').focus();
  else action?.focus({preventScroll:true})
 }
 function fieldHTML(f,n){
  const general=f.disclose&&(x.answers[n]||[]).includes(f.disclose.general);
  const prompt=f.requiresName!=null&&x.answers[n]?.includes(f.requiresName)?'请填写具体地名，如安吉县':f.disclose?'请填写两地县名和省份，或选通用清单':'也可以直接填写'+f.name;
  return `<fieldset><legend>${h(f.name)}<small>${f.multi?'可多选':'单选'}</small></legend><p>${h(f.prompt)}</p><div class="r5-options">${f.options.map((v,j)=>b('field:'+n+'-'+j,h(f.disclose?.write===j?f.disclose.label:v),'st-tool',`aria-pressed="${!!x.answers[n]?.includes(j)}"`)).join('')}</div><input type="text" data-note="${n}" aria-label="补充${h(f.name)}" value="${h(x.notes[n]||'')}" placeholder="${h(prompt)}" ${general?'hidden disabled':''}></fieldset>`
 }
 function form(){
  const q=x.conflict;
  return `<section class="oe-object-card st-card rc-clarify">${c.fields.map(fieldHTML).join('')}<div class="r5-submit">${b('apply','填入草稿','oe-btn oe-primary',fieldReady()?'':'disabled')}<small role="status" id="r6-change"></small></div>
   ${q?`<section class="r6-conflict" id="r6-diff"><strong>草稿里有手动编辑的文字</strong><p>${q.ok?'仅更新下列条件，保留其他文字。':'请核对以下条件。选择追加会保留原文。'}</p>${q.delta.map(t=>`<div>${q.ok?'<s>'+h(t.old)+'</s> → ':''}${h(t.v)}</div>`).join('')}<div class="r5-submit">${b('keepDraft','保留原文','st-tool','id="r6-keep"')}${b('mergeDraft',q.ok?'只更新这些条件':'追加到末尾','oe-btn oe-primary')}</div></section>`:''}</section>`
 }

 function clarify(){
  if(c.type==='interrupt')return `<div class="r5-stop" role="status"><b>${h(c.title)}</b><p>${h(c.stop)}</p><small>评测耗时 ${h(c.time)} · 未收到可续接的任务标识</small></div>${b('edit','取回原问','st-chip')}${c.partial?`<div id="rc-body" class="rc-article"><div class="rc-meta">已收到的部分正文</div>${c.body}<p class="rc-note">记录在这里中断，以下内容未收到。</p></div>`:''}`;
  if(c.type==='read')return `<div class="rc-article" id="rc-body"><div class="rc-meta">评测原答 · 资料待独立复核</div>${c.body}</div>${tool('edit','edit','编辑原问')}`;
  return form()
 }
 function detail(i,proof=false){
  const r=c.rows[i];
  const url=r.url?`<a class="st-chip" href="${h(r.url)}" target="_blank" rel="noopener noreferrer">${c.paper?'前往论文':r.url.includes('doi.org')?'查看 DOI 记录':'查看资料入口'} ${icon('oe-up-r')}</a>`:'';
  const related=all().filter(j=>i!==j&&(r.name===c.rows[j].name||(r.url&&r.url===c.rows[j].url)));
  return `<h2>${r.name}</h2><p>${r.detail}</p>
   ${proof?'':`<dl>${[['用途',r.role],['规格',r.spec],['适用性',r.status],['证据',r.source],['获取',r.access]].map(([k,v])=>`<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`}
   <div class="rc-kicker">${r.source} · ${c.id}.md 第 ${r.line} 行</div>
   <blockquote>${h(r.displayQuote||r.quote)}</blockquote><p class="rc-meta">评测回答节选，尚未独立复核原始资料。</p>
   <div class="st-follow">${rowTool('origin',i,'return-to-chat','回到原文')}${url}${r.point?pointTool(i):''}${saveBtn(i)}${rowTool('choose',i,x.sel.has(i)?'circle-minus':'circle-check',x.sel.has(i)?'取消勾选':'勾选此项',`aria-pressed="${x.sel.has(i)}"`)}</div>
   ${related.length?'<h3>关联用法</h3>'+related.map(j=>b('proof:'+j,label(j)+' · '+c.rows[j].role,'rc-item')).join(''):''}`
 }
 function compare(){
  return `<div class="rc-comparison">${picked().map(i=>{const r=c.rows[i];return `<section><h3>${r.name}</h3><p>${r.role} · ${r.spec}</p><b>${r.status}</b><p>${r.kind} · ${r.access}</p><p>${r.detail}</p>${b('proof:'+i,r.source+' ↗','rc-link')}</section>`}).join('')}</div>`;
 }
 function panel(){
  const [kind,n]=last().split(':');
  if(kind==='canvas')return table(true);
  if(kind==='raw')return `<div class="st-card oe-object-sheet rc-sheet r6-rawsheet"><div class="st-card-head oe-object-head"><b>${h(c.title)} · 表 ${+n+1}</b>${wideTool()}${backTool('返回正文')}</div><div id="r6-table" class="rc-article"></div></div>`;
  const title={collection:'研究集',claim:'结论依据',proof:'使用依据',detail:'资料详情',sources:'本轮来源与依据',compare:'所选数据对比'}[kind];
  const content=kind==='collection'?collection():kind==='claim'?'<p>'+text(c.answer)+'</p><p class="rc-note">'+c.note+'</p>'+all().filter(j=>!c.claim||c.claim.includes(j)).map(j=>b('proof:'+j,'<b>'+label(j)+'</b><small>'+c.rows[j].detail+'</small>','rc-item')).join(''):kind==='compare'?compare():kind==='sources'?`<p class="rc-meta">${c.title} · ${c.rows.length} 条记录，按研究用途列出</p>${all().map(i=>b('proof:'+i,`<b>${c.rows[i].name}</b><small>${c.rows[i].role} · ${c.rows[i].source}</small>`,'rc-item')).join('')}`:detail(+n,kind==='proof');
  return `<div class="st-card oe-object-sheet rc-sheet"><div class="st-card-head oe-object-head"><b>${title}</b>${wideTool()}${backTool(x.stack.length>1?'返回上一级':'返回对话')}</div><div class="oe-object-doc rc-doc">${content}</div></div>`;
 }
 const refLabel=i=>label(i)+(eligible(i)?'':' · 仅供核查');
 const differs=()=>x.sel.size>0&&x.carry.length>0&&(x.sel.size!==x.carry.length||x.carry.some(i=>!x.sel.has(i)));
 function rack(){
  const count=x.carry.length,summary=count?refLabel(x.carry[0])+(count>1?' 等 '+count+' 项':''):'';
  const warning=count>1&&eligible(x.carry[0])&&x.carry.some(i=>!eligible(i))?' · 含排除项':'';
  host.setComposerWidth(x.open);
  el.rack.hidden=false;el.panel.hidden=!x.open;el.collapseBox.innerHTML='';
  el.tabs.innerHTML=b('context','<span>'+h(count&&!x.open?'将带入 '+summary+warning:c.scope+' · '+c.period)+'</span>'+icon(x.open?'oe-chev-u':'oe-chev-d'),'st-tool r6-ref',`aria-controls="panel" aria-expanded="${x.open}" title="${h(x.carry.map(refLabel).join('、')||c.scope+' · '+c.period)}"`)
    +(differs()?b('replaceRefs','用所选替换','rc-link r6-replace'):'')
    +(c.type==='clarify'?b('reviewDraft','条件有变 · 核对草稿','rc-link r6-replace','id="r6-stale" hidden'):'');
  el.panel.innerHTML=x.open?`${count?x.carry.map(i=>b('remove:'+i,h(refLabel(i))+' · '+h(c.rows[i].role)+' ×','st-tool',`aria-label="移除${h(refLabel(i))}"`)).join('')+reuseCheck():`<p class="rc-context-question">${h(c.q)}</p>`}`:'';
  el.input.placeholder=c.rows.length||c.body?'继续追问…':'编辑研究问题…';
  updateDraftUI()
 }

 const recordKey=i=>[c.id,c.rows[i].identity,c.rows[i].line,c.rows[i].role].join('/');
 const eligible=i=>c.rows[i]?.kind!=='排除';
 function loadSet(){
  try{const ids=JSON.parse(localStorage.getItem('oneearth/v2.1/'+c.id)||'[]');return new Set(all().filter(i=>eligible(i)&&ids.includes(recordKey(i))))}catch{return new Set()}
 }
 function persist(){
  try{localStorage.setItem('oneearth/v2.1/'+c.id,JSON.stringify([...x.saved].map(recordKey)));x.memory=false}catch{x.memory=true;toast('浏览器未开放存储，研究集仅在本页保留')}
 }
 function saveBtn(i){
  return !eligible(i)?'':x.saved.has(i)?tool('collection','bookmark','已收录，查看研究集 · '+label(i),'is-saved'):rowTool('save',i,'bookmark','加入研究集')
 }
 function collection(){
  return `<p class="rc-meta">${h(c.scope)} · ${x.saved.size} 条记录 · 仅本研究${x.memory?' · 仅本页':''}</p>
   ${x.saved.size?'勾选要带入下一问的资料。':'可从正文或清单收藏资料。'}
   ${[...x.saved].map(i=>`<section class="rc-entry" data-i="${i}"><label><input type="checkbox" data-reuse="${i}" ${x.reuse.has(i)?'checked':''}> ${h(label(i))}</label><small>${h(c.rows[i].role)} · ${h(c.rows[i].status)}</small>${proofTool(i)}${rowTool('drop',i,'trash','从研究集移除')}</section>`).join('')}
   ${x.undo!=null?b('undo','撤销移除 '+h(label(x.undo)),'st-chip'):''}
   ${x.saved.size?`<div class="st-follow">${b('reuse',(x.carry.length?'替换引用 · ':'带入追问 · ')+x.reuse.size,'oe-btn oe-primary',x.reuse.size?'':'disabled')}${tool('exportSet','download','导出研究集')}</div>`:''}`
 }
 function inline(i){
  const r=c.rows[i];
  return `<aside class="rc-peek" data-i="${i}"><b>${h(refLabel(i))}</b> · ${h(r.spec)}<small>${h(r.detail)}</small>${rowTool('detail',i,'open-canvas','打开详情')}${proofTool(i)}${r.point?pointTool(i):''}${saveBtn(i)}${tool('dismiss','close','收起预览')}</aside>`
 }
 function lead(){
  let out=text(c.answer);
  for(const [i,r] of c.rows.entries()){
   const kw=r.alias||r.name;
   if(!kw||!out.includes(h(kw))||c.rows.filter(t=>t.name===r.name).length>1)continue;
   out=out.replace(h(kw),()=>b('inline:'+i,h(kw),'rc-inline',`data-i="${i}"`));
  }
  return out;
 }
 function actions(i){
  const r=c.rows[i],sel=x.sel.has(i);
  return `<span class="r5-actions"><label class="r6-check"><input type="checkbox" class="r5-pick" aria-label="勾选 ${h(label(i))}" data-mark="${i}" ${sel?'checked':''}></label>${r.inText?'':rowTool('inline',i,'eye','预览',`data-i="${i}"`)}${proofTool(i,c.paper)}${r.point?pointTool(i):''}</span>`
 }
 function strip(){
  const n=x.sel.size;
  const primary=n?`<span class="r5-selected">已选 ${n}</span>${n>1?tool('compare','split-compare','对比所选资料'):''}${b('carry',differs()?'替换引用':'带入追问','rc-link r6-main')}<details class="r6-actions"><summary class="oe-action-icon" data-glyph="more" aria-label="更多操作">${ico('more')}</summary><div>${picked().some(i=>eligible(i)&&!x.saved.has(i))?b('save','加入研究集','rc-link'):''}${b('export','导出所选','rc-link')}${b('unmark','清空选择','rc-link')}</div></details>`:tool('first','arrow-down','跳至首条资料')+tool('jump:rc-next','message','跳至追问');
  return `<div class="r5-bar" id="slot">${tool('view',x.list?'paper':'table',x.list?'返回正文':'资料清单 · '+c.rows.length+' 项','rc-switch',`aria-pressed="${x.list}"`,x.list?'':`<span>清单 · ${c.rows.length}</span>`)}${x.list?'':primary}</div>`
 }

 function article(big){
  const reading=c.body.replace(/<button [^>]*data-r="raw:(\d+)"[^>]*>[^<]*<\/button>/g,(_,n)=>
   tool('raw:'+n,'open-canvas','在画布展开表格 '+(+n+1),'r6-expand')).replace(/@@ROW(\d+)@@/g,(_,i)=>actions(+i));
  const intro=c.intro?`<details class="r5-origin" ${x.origin?'open':''}><summary>查看原答开头</summary>${c.intro}</details>`:'';
  const note=c.note?`<p id="r6-note" class="rc-note">${h(c.note)}</p>`:'';
  const content=x.list?`<div class="r5-list">${big?b('back',icon('oe-table')+c.title+' · 返回清单','st-chip'):table(false)}<small>仅列可回查资料，完整回答见正文。</small></div>`:
   `<div class="rc-article" id="rc-body">${intro}${reading}</div>`;
  return note+strip()+content
 }
 function goRecord(i){
  const target=by('ref-'+i);if(!target)return;
  target.scrollIntoView?.({block:'center',inline:'nearest'});
  target.querySelector('.rc-inline')?.focus({preventScroll:true})
 }
 function showView(list,id){
  if(!x.list)x.readY=el.studyScroll.scrollTop;
  if(list&&!x.list&&picked().some(i=>!subset().includes(i))){x.group='全部';x.limit=null}
  if(list&&x.sel.size)x.fold=false;
  if(list!==x.list){x.peek=null;x.list=list;x.rowPreview=null;x.hot=x.point=-1}
  if(!list)x.limit=null;
  hidePanel();draw();OEGlobe.resize();map(false);
  if(list)jump('slot');else if(id!=null)goRecord(id);else el.studyScroll.scrollTo({top:x.readY||0,behavior:'instant'})
 }

 function reuseCheck(){
  if(!x.carry.length)return '';
  return b('review','这组资料还要核对什么？','rc-link')
 }
 function jump(id){
  const to=by(id);if(!to)return;
  el.studyScroll.scrollTo({top:el.studyScroll.scrollTop+to.getBoundingClientRect().top-el.studyScroll.getBoundingClientRect().top-12,behavior:'instant'});
 }
 function restorePeek(){
  if(!x.peek)return;
  const anchor=document.querySelectorAll('[data-r="inline:'+x.peek.i+'"]')[x.peek.at];if(!anchor)return;
  const tr=anchor.closest('tr'),wrap=anchor.closest('.rc-raw');
  if(tr&&tr.closest('tbody')){
   tr.insertAdjacentHTML('afterend',`<tr class="r5-preview"><td colspan="${tr.children.length}">${inline(x.peek.i)}</td></tr>`)
  }else if(tr){
   const table=tr.closest('table'),t=table.querySelector('tbody')||table.createTBody();
   t.insertAdjacentHTML('afterbegin',`<tr class="r5-preview"><td colspan="${tr.children.length}">${inline(x.peek.i)}</td></tr>`)
  }else (wrap||anchor.closest('p,li,blockquote')||anchor).insertAdjacentHTML('afterend',inline(x.peek.i))
 }
 function dismissPeek(){x.peek=null;document.querySelector('.r5-preview')?.remove();document.querySelector('.rc-peek')?.remove()}
 const coord=(v,a,b)=>Math.abs(+v.toFixed(4))+'°'+(v<0?a:b);
 const points=()=>(x.list?subset():all()).filter(i=>c.rows[i].point&&(x.list||eligible(i)||x.point===i||x.hot===i));
 const hasExtent=()=>points().some(i=>c.rows[i].extent);
 function geo(){
  if(!c.geo)return;
  const row=c.rows[x.hot>=0?x.hot:x.point],g=c.geo;
  const tip=row?.point?coord(row.point[0],'W','E')+' · '+coord(row.point[1],'S','N')+' · 参考点':g.caption;
  const markup=`<div class="rc-legend"><b>${h((row?.name?'预览 · '+row.name:c.scope)+(row?.kind==='排除'?' · 排除项':''))}</b>${tool('reset',x.point>=0?'replay':g.bbox?'grid':'center',x.point>=0?'恢复研究范围':g.bbox?(x.geoMore?'收起范围坐标':'查看范围坐标'):'地图居中','',x.point<0&&g.bbox?`aria-expanded="${!!x.geoMore}"`:'')}<small>${!state.layerOn?'图层已隐藏':tip}${state.layerOn&&x.list&&c.rows.some(r=>r.point)?' · '+h(x.group)+' '+points().length+' 个点'+(subset().length>points().length?' · '+(subset().length-points().length)+' 项无坐标':''):''}</small>${x.geoMore&&g.bbox?'<small>'+g.bbox.join(' / ')+' · 西南东北</small>':''}
  ${state.layerOn&&points().length?tool('brush','box-select',x.brush?'取消框选':'框选参考点','',`aria-pressed="${!!x.brush}"`):''}
  ${state.layerOn&&hasExtent()?tool('overlay','layout',x.overlay?'隐藏外包框':'叠加外包框','',`aria-pressed="${!!x.overlay}"`):''}
  ${x.limit?tool('unlimit','close','清除框选'):''}${x.brush?'<small>拖框筛选点位 · Esc 取消</small>':x.overlay&&state.layerOn?`<small>${points().map(i=>c.rows[i]).filter(r=>r.extent).map(r=>'<i class="r5-swatch" style="background:'+h(r.color)+'"></i>'+h(r.name)).join(' ')} · 外包框仅供参考</small>`:''}</div>`
  if(el.legend.contentSignature!==markup||!el.legend.firstElementChild){
   el.legend.innerHTML=markup;el.legend.contentSignature=markup
  }
 }
 function map(fly){
  if(!active()||!c.geo)return;
  if(!state.layerOn)cancelBrush();
  const g=c.geo, pos=c.rows[x.point]?.point,focus=x.hot>=0?x.hot:x.point;
  const ids=points().sort((a,b)=>(b===focus)-(a===focus));
  OEGlobe.setStudyOverlay({researchLayer:true,centerLon:g.lon,centerLat:g.lat,bbox:state.layerOn?g.bbox:null,
    cities:state.layerOn?ids.map(i=>[c.rows[i].name,...c.rows[i].point,i===focus]):[],
    boxes:state.layerOn?ids.filter(i=>c.rows[i].extent&&(x.overlay||i===focus)).map(i=>[c.rows[i].extent,c.rows[i].color,i===focus]):[],showField:false});
  if(fly)OEGlobe.flyTo(pos?.[0]??g.lon,pos?.[1]??g.lat,g.zoom*state.zoom,560);
  geo();
 }
 let drag,press;
 function cancelBrush(){
  drag=null;press=null;x.brush=false;by('rc-rect')?.remove();delete body.dataset.rcBrush
 }
 function hot(i){
  if(i===x.hot)return;x.hot=i;
  document.querySelectorAll('[data-i]').forEach(n=>n.classList.toggle('rc-hot',+n.dataset.i===i));
  map(false);
 }
 function plotted(){
  return points().map(i=>[i,OEGlobe.screenPoint(...c.rows[i].point)]).filter(([,p])=>p)
 }
 function hit(e){
  return plotted().map(([i,[a,b]])=>[i,Math.hypot(e.clientX-a,e.clientY-b)]).filter(r=>r[1]<12).sort((a,b)=>a[1]-b[1])[0]?.[0]??-1;
 }
 for(const ev of ['pointerover','focusin','pointerout','focusout'])document.addEventListener(ev,e=>{
  if(!active()||last()||!c.geo||!state.layerOn||x.brush)return;
  // Moving focus to the map toolbar must not remove the button between down and click.
  if(ev==='focusout'&&e.relatedTarget?.closest?.('#legend'))return;
  const n=e.target.closest?.('[data-i]');if(!n||n.contains(e.relatedTarget))return;
  const i=+n.dataset.i;if(c.rows[i]?.point)hot(ev.endsWith('out')?-1:i);
 },true);
 for(const ev of ['pointerdown','pointermove','pointerup','pointercancel','pointerleave'])by('atlas')?.addEventListener(ev,e=>{
  if(!active()||last()||!c.geo||!state.layerOn||!points().length)return;
  const a=e.clientX,k=e.clientY;
  if(x.brush){
   e.preventDefault();e.stopImmediatePropagation();
   if(ev==='pointercancel'){cancelBrush();return geo()}
   if(ev==='pointerdown'){
    e.currentTarget.setPointerCapture?.(e.pointerId);drag=[a,k];
    body.insertAdjacentHTML('beforeend','<div id="rc-rect"></div>');return
   }
   if(!drag)return;
   const l=Math.min(drag[0],a),t=Math.min(drag[1],k),w=Math.abs(a-drag[0]),h=Math.abs(k-drag[1]);
   by('rc-rect').style.cssText=`left:${l}px;top:${t}px;width:${w}px;height:${h}px`;
   if(ev==='pointerup'){
    if(w>4&&h>4){
     x.limit=plotted().filter(([,p])=>p[0]>=l&&p[0]<=l+w&&p[1]>=t&&p[1]<=t+h).map(r=>r[0]);
     if(!x.list)x.readY=el.studyScroll.scrollTop;
     if(!x.list)x.group='全部';x.list=true;x.peek=null;x.rowPreview=null;x.fold=false;x.point=x.hot=-1;
    }
    cancelBrush();if(state.maxMap){state.maxMap=false;host.syncGeo();OEGlobe.resize()}draw();map(false);jump('slot')
   }
   return
  }
  if(ev==='pointerleave'||ev==='pointercancel'){press=null;hot(-1)}
  if(ev==='pointerdown')press=[a,k];
  if(ev==='pointermove'&&!e.buttons)hot(hit(e));
  if(ev==='pointerup'&&press){
   const tap=Math.hypot(a-press[0],k-press[1])<5;press=null;if(!tap)return;
   const i=hit(e);if(i<0)return;
   x.fold=false;x.point=i;x.hot=-1;
   if(state.maxMap){state.maxMap=false;host.syncGeo();OEGlobe.resize()}
   draw();map(false);if(!x.list)return goRecord(i);jump('slot');document.querySelector(`.rc-grid [data-i="${i}"]`)?.scrollIntoView({block:'nearest'})
  }
 },true);

 function syncView(){
  const narrow=matchMedia('(max-width: 780px)').matches;
  state.sourcesOpen=false;
  by('evidenceStage').hidden=true;
  if(!narrow||(!last()&&state.mview==='sources'))state.mview='left';
  if(narrow&&last())state.mview='sources';
  const src=by('appMobSrc');
  if(src)src.textContent=last()&&last()!=='sources'?'画布':'依据';
  body.dataset.mview=state.mview;
  document.querySelectorAll('#appMobViews [data-mview]').forEach(btn=>{
   const mode=btn.dataset.mview;
   btn.hidden=(mode==='globe'&&!c.geo)||(mode==='sources'&&!c.rows.length);
   btn.setAttribute('aria-pressed',String(mode===state.mview))
  });
 }
 function switchView(mode){
  if(mode==='sources'&&last()&&last()!=='sources'){by('objectStage').querySelector('button:not([data-r=wide])')?.focus();return}
  if(mode==='sources'){if(c.rows.length){hidePanel();open('sources')}return}
  hidePanel();state.mview=mode;draw();OEGlobe.resize();if(mode==='globe')map(false)
 }
 function draw(){
  if(!active())return;
  syncView();
  const scroll=el.studyScroll, obj=by('objectStage'),big=last()==='canvas',right=!!last();
  if(x.lastId===c.id)rawPositions();x.lastId=c.id;
  const y=scroll.scrollTop,sy=obj.querySelector('.rc-doc')?.scrollTop||0,gy=document.querySelector('.rc-grid')?.scrollTop||0;
  body.toggleAttribute('data-result-canvas',right);body.toggleAttribute('data-rc-panel',right);body.toggleAttribute('data-rc-wide',right&&x.wide);
  el.stage.hidden=!c.geo||right;el.legend.hidden=!c.geo||right;el.divider.hidden=!c.geo&&!right;obj.hidden=!right;
  const ready=c.rows.length>0;
  if(!ready)el.source.innerHTML='';
  el.source.hidden=!ready;
  if(ready){el.source.classList.toggle('app-status-left',false);el.source.classList.add('oe-conversation-content');conversationContent(el.source,ico,{sourceId:'srcToggleBtn',count:c.rows.length});by('srcToggleBtn').dataset.r='sources';
   by('rc-collection')?.remove();el.source.insertAdjacentHTML('afterbegin',b('collection',ico('bookmark')+'<span>研究集</span><span class="oe-count">· '+x.saved.size+'</span>'+ico('next'),'oe-content-action','id="rc-collection"'))}
  const turns=x.turns.map((t,idx)=>`<article class="st-turn"><div class="st-q">${h(t.q)}</div>${t.refs.length?'<div class="rc-meta">已带入 '+t.refs.map((l,j)=>b('proof:'+t.ids[j],h(l),'rc-link')).join('、')+'</div>':''}<p class="st-a">${h(t.reply)}</p>${tool('edit:'+idx,'edit','编辑此问')}</article>`).join('');
  scroll.innerHTML=`<article class="st-turn"><div class="st-kicker"><span>${c.scope} · ${c.period}</span><span>离线样例 ${c.id}</span></div><div class="st-q">${h(c.q)}</div>
  <div id="rc-progress" aria-live="polite"></div><p class="st-a">${lead()} ${ready?tool('claim','source-list','查看结论依据','rc-claim','','<span>结论依据</span>'):''}</p>
  ${ready?`${article(big)}<div id="rc-next" class="st-follow">${b('ask',c.ask+icon('oe-up-r'),'st-chip')}${tool('edit','edit','编辑原问')}</div>`:clarify()}</article>${turns}`;
  obj.innerHTML=right?panel():'';
  if(last().startsWith('raw:'))tableCanvas();
  restorePeek();restoreRowPreview();
  if(!x.list&&x.point>=0)by('ref-'+x.point)?.classList.add('rc-focus');
  const origin=scroll.querySelector('.r5-origin');if(origin)origin.ontoggle=()=>{if(origin.isConnected&&active())x.origin=origin.open};
  const allBox=document.querySelector('[data-pick-row="all"]');if(allBox){const k=subset().filter(i=>x.sel.has(i)).length;allBox.indeterminate=k>0&&k<subset().length}
  progress();rack();geo();Array.from(scroll.querySelectorAll?.('.rc-raw')||[]).forEach((n,i)=>n.scrollLeft=x.rawScroll?.[n.id?.slice(4)||i]||0);
  x.positions??=new Map();
  if(x.previous)x.positions.set(x.previous,sy);
  const doc=obj.querySelector('.rc-doc');if(doc)doc.scrollTop=x.positions.get(last())||0;
  x.previous=last();const grid=document.querySelector('.rc-grid');if(grid)grid.scrollTop=gy;
  scroll.scrollTo({top:y,behavior:'instant'});
 }
 function anchor(t){
  if(!t)return null;
  const nodes=[...document.querySelectorAll('[data-r]')].filter(n=>n.dataset.r===t.dataset.r&&!!n.closest('#objectStage')===!!t.closest('#objectStage'));
  return {act:t.dataset.r,at:nodes.indexOf(t),panel:!!t.closest('#objectStage')}
 }
 function returnFocus(a){
  if(!a)return;
  const nodes=[...document.querySelectorAll('[data-r]')].filter(n=>n.dataset.r===a.act&&!!n.closest('#objectStage')===a.panel);
  const target=nodes[a.at]||nodes[0]||by('canvas')||document.querySelector('[data-r=view]');
  if(target?.closest?.('details.r6-actions'))target.closest('details').open=true;
  target?.focus({preventScroll:true})
 }
 function open(view){
  cancelBrush();x.hot=-1;
  if(last()!==view){x.returns.push(x.opener);x.stack.push(view)}
  x.opener=null;draw();by('objectStage').querySelector('button')?.focus({preventScroll:true})
 }
 function hidePanel(){x.stack=[];x.returns=[];x.wide=false}
 function back(){
  let pos;const returningTable=!x.wide&&last().startsWith("raw:");
  if(x.wide)x.wide=false;
  else {x.stack.pop();pos=x.returns.pop()}
  if(last()==='compare'&&x.sel.size<2){x.stack.pop();pos=x.returns.pop()}
  draw();if(!last()){OEGlobe.resize();map(false)}
  if(returningTable)el.studyScroll.scrollTo({top:x.rawY||0,behavior:'instant'});
  if(pos)returnFocus(pos);
  else by('objectStage').querySelector('button')?.focus({preventScroll:true})
 }
 function restoreRowPreview(){
  const i=x.rowPreview;if(i==null||!x.list||x.fold)return;
  const p=document.querySelector('.rc-grid [data-i="'+i+'"]');if(!p)return;
  const r=c.rows[i];
  p.insertAdjacentHTML('afterend',`<tr class="rc-preview"><td colspan="4">${h(r.detail)} ${saveBtn(i)} ${rowTool('detail',i,'open-canvas','打开详情')}</td></tr>`);
 }
 function tableCanvas(){
  const id=+last().split(':')[1],node=by('raw-'+id),target=by('r6-table');
  if(!node||!target)return;
  const trigger=document.querySelector('[data-r="raw:'+id+'"]');
  if(trigger){trigger.innerHTML=ico('return-to-chat');trigger.dataset.glyph='return-to-chat';trigger.setAttribute('aria-label','将表格 '+(id+1)+' 收回正文');}
  target.appendChild(node);
  node.scrollLeft=x.rawScroll?.[id]||0;node.scrollTop=x.rawTop?.[id]||0;
 }
 function rawPositions(){
  x.rawScroll??={};x.rawTop??={};
  for(const n of document.querySelectorAll?.('.rc-raw[id]')||[]){
   const k=n.id.slice(4);x.rawScroll[k]=n.scrollLeft;x.rawTop[k]=n.scrollTop;
  }
 }

 function fill(v){if(el.input.value.trim()&&el.input.value!==v){toast('已保留草稿，请先处理当前输入');el.input.focus();return}el.input.value=v;el.input.dispatchEvent(new Event('input',{bubbles:true}));syncSend();el.input.focus()}
 function csv(list=x.sel.size?picked():subset()){
  const enc=v=>'"'+String(v).replace(/"/g,'""')+'"';
  const lines=[['评测题号','资料','用途','类别','规格','判断','获取','依据','原答行号','网址','资料标识','引用记录标识'],...list.map(i=>{const r=c.rows[i];return [c.id,r.name,r.role,r.kind,r.spec,r.status,r.access,r.source,r.line,r.url,r.identity,recordKey(i)]})];
  download(lines.map(l=>l.map(enc).join(',')).join('\r\n'),'OneEarth-'+c.id+'-'+list.length+'项.csv')
 }
 function act(action,target){
  const [op,value]=action.split(':'),i=Number(value);
  switch(op){
   case 'jump':return jump(value);
   case 'dismiss':{
    const k=x.peek;dismissPeek();hot(-1);
    if(k)document.querySelectorAll('[data-r="inline:'+k.i+'"]')[k.at]?.focus({preventScroll:true});return
   }
   case 'view':return showView(!x.list);
   case 'first':return goRecord(+(document.querySelector('.r5-record')?.dataset.i||0));
   case 'origin':return showView(false,i);
   
   case 'unmark':x.sel.clear();draw();document.querySelector('[data-r=view]')?.focus({preventScroll:true});return;
   case 'inline':{
    const at=[...document.querySelectorAll('[data-r="inline:'+i+'"]')].indexOf(target);
    x.peek=x.peek?.at===at?null:{at,i};
    document.querySelector('.r5-preview')?.remove();document.querySelector('.rc-peek')?.remove();restorePeek();
    if(!last()&&state.layerOn)hot(c.rows[i].point&&x.peek?i:-1)
    if(x.peek)document.querySelector('.rc-peek')?.scrollIntoView?.({block:'nearest',inline:'nearest'});
    return
   }
   case 'save':{
    const n=x.saved.size;
    for(const j of value!=null?[i]:picked())if(eligible(j))x.saved.add(j);
    x.undo=null;toast('已加入 '+(x.saved.size-n)+' 条记录'+(value==null&&picked().some(j=>!eligible(j))?' · 已略过排除项':''));persist();break
   }
   case 'collection':return last()==='collection'?back():open('collection');
   case 'drop':x.undo=i;x.saved.delete(i);x.reuse.delete(i);persist();break;
   case 'undo':x.saved.add(x.undo);x.undo=null;persist();break;
   case 'reuse':x.carry=[...x.reuse];x.reuse.clear();hidePanel();x.open=true;draw();OEGlobe.resize();el.input.focus();return;
   case 'review':return fill('这组资料还要核对什么？');
   case 'exportSet':return csv([...x.saved]);
   case 'brush':x.hot=-1;if(x.brush)cancelBrush();else{x.brush=true;body.dataset.rcBrush=''}return geo();
   case 'overlay':x.hot=-1;x.overlay=!x.overlay;return map(false);
   case 'unlimit':x.limit=null;x.fold=false;draw();map(false);return jump('slot');
   case 'expand':x.expanded=!x.expanded;progress();by('rc-progress').querySelector('button').focus({preventScroll:true});return;
   case 'raw':
    if(action===last())return back();
    x.rawY=el.studyScroll.scrollTop;x.peek=null;return open(action);
   case 'mode':x.mode=x.mode==='需求'?'数据集':'需求';break;
   case 'group':cancelBrush();x.rowPreview=null;x.limit=null;x.group=value;x.hot=-1;x.point=-1;map(false);break;
   case 'fold':x.fold=!x.fold;break;
   case 'canvas':return open('canvas');
   case 'compare':return open('compare');
   case 'wide':x.wide=!x.wide;break;
   case 'back':return back();
   case 'peek':x.rowPreview=x.rowPreview===i?null:i;break;
   case 'claim':case 'detail':case 'proof':return open(action);
   case 'sources':case 'resultInfo':if(last()==='sources')return back();return open('sources');
   case 'point':if(matchMedia('(max-width: 780px)').matches)state.mview='globe';if(x.list&&!subset().includes(i)){x.limit=null;x.group='全部'}hidePanel();x.hot=-1;x.point=i;state.layerOn=true;host.syncGeo();draw();OEGlobe.resize();map(true);if(!x.list)goRecord(i);else document.querySelector('.rc-grid [data-i="'+i+'"]')?.scrollIntoView?.({block:'nearest'});return;
   case 'reset':if(x.point<0&&!c.geo.bbox)return map(true);if(x.point<0){x.geoMore=!x.geoMore;return geo()}x.point=x.hot=-1;draw();return map(true);
   case 'choose':x.sel.has(i)?x.sel.delete(i):x.sel.add(i);break;
   case 'replaceRefs':case 'carry':x.carry=picked();x.open=true;x.wide=false;draw();el.input.focus();return;
   case 'context':x.open=!x.open;rack();el.tabs.querySelector('[data-r=context]')?.focus({preventScroll:true});return;
   case 'remove':x.carry=x.carry.filter(j=>j!==i);return draw();
   case 'export':{const menu=document.querySelector('.r6-actions[open]');if(menu)menu.open=false;return csv()}
   case 'field':return chooseField(...value.split('-').map(Number));
   case 'apply':return applyDraft();
   case 'reviewDraft':jump('r6-change');document.querySelector('[data-r=apply]')?.focus();return;
   case 'keepDraft':x.conflict=null;draw();el.input.focus();return;
   case 'mergeDraft':if(x.conflict?.before===el.input.value)return commitDraft(x.conflict.next);return applyDraft();
   case 'edit':return fill(value!=null?x.turns[i].q:c.q);
   case 'ask':return fill(c.ask);
   default:return;
  }
  draw();document.querySelector('[data-r="'+action+'"]')?.focus({preventScroll:true});
 }
 document.addEventListener('click',e=>{
  const t=e.target.closest('[data-r]');if(!active())return;
  if(!e.target.closest('.r6-actions')){const extra=document.querySelector('.r6-actions[open]');if(extra)extra.open=false}
  if(!t)return;
  e.preventDefault();e.stopImmediatePropagation();closeMenu();x.opener=anchor(t);act(t.dataset.r,t);x.opener=null;
 },true);
 document.addEventListener('input',e=>{
  if(!active()||c.type!=='clarify'||(e.target.dataset.note===undefined&&e.target!==el.input))return;
  if(e.target.dataset.note!==undefined)x.notes[e.target.dataset.note]=e.target.value;
  x.conflict=null;by('r6-diff')?.remove();updateDraftUI()
 },true);
 document.addEventListener('change',e=>{
  if(active()&&e.target.dataset.mark!==undefined){
   const i=+e.target.dataset.mark;e.target.checked?x.sel.add(i):x.sel.delete(i);
   draw();document.querySelector('[data-mark="'+i+'"]')?.focus({preventScroll:true});return
  }
  if(active()&&e.target.dataset.reuse!==undefined){const j=+e.target.dataset.reuse;e.target.checked?x.reuse.add(j):x.reuse.delete(j);draw();document.querySelector('[data-reuse="'+j+'"]')?.focus({preventScroll:true});return}
  const k=e.target.dataset.pickRow;if(!active()||k===undefined)return;
  for(const i of k==='all'?subset():[+k])e.target.checked?x.sel.add(i):x.sel.delete(i);
  draw();document.querySelector('[data-pick-row="'+k+'"]')?.focus({preventScroll:true});
 },true);
 document.addEventListener('keydown',e=>{
  if(!active()||e.key!=='Escape'||e.isComposing||e.target.closest?.('[data-writing]')||document.querySelector('dialog[open]')||state.addMenuOpen)return;
  const extra=document.querySelector('.r6-actions[open]');
  if(extra){extra.open=false;extra.querySelector('summary').focus()}
  else if(x.brush){cancelBrush();geo()}else if(last()&&!e.target.closest?.('#rack'))back();else if(x.open){x.open=false;rack();el.tabs.querySelector('[data-r=context]')?.focus({preventScroll:true})}else if(last())back();else if(x.peek)act('dismiss');else if(x.rowPreview!=null){x.rowPreview=null;draw()}else return;
  e.preventDefault();e.stopImmediatePropagation();
 },true);
 return {active,leave,restore,restoreReload,switchView,start,match,route,draw,map,geo,order,
  setContext(open){if(active()&&x.open!==open){x.open=open;rack()}},
  init(){x.group=c.initial&&x.group==='全部'&&!x.visited?c.initial:x.group;x.visited=true;draw();el.studyScroll.scrollTo({top:x.scroll,behavior:'instant'});if(c.geo)map(true);else OEGlobe.clearStudyOverlay()},
  spec:()=>active()?c.geo:null,reset(){cancelBrush();x.point=x.hot=-1;x.limit=null;draw();map(true)},sources(){if(c.rows.length)open('sources')}};
};
