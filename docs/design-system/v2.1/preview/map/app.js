(()=>{
const $=id=>document.getElementById(id), params=new URLSearchParams(location.search)
const icon=k=>`<svg class="oe-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${mapIcons[k]}"/></svg>`
const el=$('options'),entry=$('trigger'),leave=$('leave'),status=$('legend'),tools=$('tools'),desk=$('desk'),sphere=$('sphere'),ask=$('ask')
const modes=[
 {value:'grid',label:'网格分布',icon:'grid',name:'格内可定位数据集数',ticks:['少','多']},
 {value:'heatmap',label:'热力图',icon:'flame',name:'资料聚集热度',ticks:['低','高']},
 {value:'contours',label:'等值线',icon:'mountain',name:'资料热度等值线',ticks:['低','高']}
]
const palette=['#d8edec','#a8dec9','#5fc0a2','#1f9a80','#087376','#135b81','#0d3388'], amber=['#dbaa58','#b05a24','#88222a']
const sources=['全部来源','开放触达','海纳数据枢纽','三体星座','论文研究数据','科学家推荐'].map((label,i)=>({label,value:['','public','haina','constellation','paper','expert'][i]}))
const exits={result:'返回数据分布',return:'返回进入前的结果',discover:'返回数据触达',public:'返回数据分布'}
const s={source:'',mode:'heatmap',system:'h3',mesh:false,scope:false,layer:true,base:'land',z:0,scene:'catalog'}
const isPublic=()=>['public','return','discover'].includes(s.scene)
const green=['#e0f1de','#c2e6cb','#90d5ac','#63ba93','#30a17e','#157e65','#095642']
let preferred='heatmap'
const systemLabel=()=>s.system==='h3'?'H3 R'+(s.z+2):'S2 L'+[5,6,8,9,11,12][s.z]
const sourceName=()=>sources.find(o=>o.value===s.source).label
const current=()=>modes.find(m=>m.value===s.mode)
const stack=()=>innerWidth<=900||innerHeight<=540, short=()=>innerWidth>=600&&innerHeight<=540
// Meet the extra-short desktop-to-touch gap without modifying the adjacent
// short-landscape or portrait contracts. A low writing dock is still respected.
const shortLayerLane=()=>innerWidth>=536&&innerWidth<600&&innerHeight<=410&&innerWidth>innerHeight&&desk.getBoundingClientRect().top>=228

const actions=[{id:'reset',label:'恢复视野',icon:'center'},{id:'layers',label:'图层与底图',icon:'data'}]
let pane='',caller,seen='',timer
function message(t){$('notice').textContent=t;clearTimeout(timer);timer=setTimeout(()=>$('notice').textContent='',1800)}
function fields(){
 const strict=s.scene==='strict',fixed=['fixed','scenes'].includes(s.scene),catalog=!exits[s.scene]
 if(pane==='layers')return [
  {kind:'segment',id:'base',label:'底图',value:s.base,options:[{value:'land',label:'浅色'},{value:'plain',label:'素底'}]},
  {kind:'check',id:'layer',value:s.layer,label:'显示分布'},
  {id:'reset',domId:'opReset',label:'恢复视野',icon:'center'}]
 return [
  catalog&&{kind:'pick',id:'source',label:'数据来源',value:s.source,currentLabel:sourceName(),options:sources.filter(o=>(o.value!=='constellation'||s.scene!=='account')&&o.value!=='expert').map(o=>strict&&o.value==='constellation'?{...o,disabled:true,help:'当前模式暂不支持此来源。'}:o)},
  catalog&&s.scene!=='proof'&&{kind:'pick',id:'mode',label:'显示方式',value:s.mode,options:modes.map(o=>fixed&&o.value!=='grid'?{...o,disabled:true,help:s.scene==='fixed'?'解除原选格后可切换。':'逐景结果按原网格展示观测数量。'}:strict&&o.value==='contours'?{...o,disabled:true,help:'当前模式暂不支持等值线。'}:o)},
  {kind:'segment',id:'system',label:'网格体系',value:s.system,options:[{value:'h3',label:'H3'},{value:'s2',label:'S2'}]},
  {kind:'info',id:'policy',label:'当前级别',value:systemLabel(),title:'网格选级规则',lines:[systemLabel()+' · 第 '+(s.z+1)+' 档，共 6 档','视野越小，网格越细。缩放时自动选级，已选网格保留原范围。','按近似面积对应，H3 从 R2 到 R7，S2 依次为 L5、L6、L8、L9、L11、L12。','切换体系会清除已选网格。']},
  {kind:'check',id:'mesh',label:'显示网格线',value:s.mesh}
 ].filter(Boolean)
}
function change(id,v){
 if(id==='mode')preferred=v
 if(id==='reset'){s.z=0;close()}
 else s[id]=v
 render()
}
const panel=optionPanel(el,{icon,read:fields,change,close})
function close(focus=true){
 if(!pane)return
 caller.setAttribute('aria-expanded','false')
 pane='';panel.hide();layout()
 if(focus)(caller.isConnected?caller:entry).focus({preventScroll:true})
}
function open(key,button,dest=null){
 if(pane===key)return close()
 close(false)
 if(stack()&&!short()&&!(key==='layers'&&shortLayerLane())&&s.scope){s.scope=false;legend()}
 pane=key;caller=button;button.setAttribute('aria-expanded','true')
 el.setAttribute('aria-label',key==='layers'?'图层与底图':'地图选项')
 el.hidden=false;layout();panel.open(dest);layout()
}
entry.onclick=()=>open('options',entry)
leave.onclick=()=>{
 const txt=exits[s.scene]
 scene('catalog');history.replaceState(null,'','#catalog');entry.focus();message(txt+' · 离线演示')
}
document.addEventListener('pointerdown',e=>{if(pane&&!el.contains(e.target)&&!caller.contains(e.target)&&!tools.contains(e.target)&&!status.contains(e.target))close(false)})
document.addEventListener('focusin',e=>{if(pane&&!el.contains(e.target)&&!caller.contains(e.target)&&!tools.contains(e.target)&&!status.contains(e.target))close(false)})
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.isComposing&&e.keyCode!==229){if(pane)panel.back();else if(s.scope){s.scope=false;legend();layout();$('readMap').focus()}}})
function legend(){
 const m=current(),c=s.mode==='contours'?amber:s.mode==='grid'?green:palette
 const desc=s.scope?`<div class="oe-map-detail"><div>${icon('pin')}<span>当前范围</span><strong>${s.z?'视野中心附近':'全球'}<span class="oe-short-range-divider"> · </span><span class="oe-short-range-grid">${systemLabel()}</span></strong></div><div>${icon('data')}<span>读数</span><strong>${s.layer?points().length+' 个模拟聚集点':'已隐藏'}</strong></div></div>`:''
 const heading=`<span class="oe-legend-head"><span class="oe-legend-title">${s.layer?m.name:'分布已隐藏'}</span>${icon(s.scope?'chevron-down':'chevron-up')}</span>`
 viewStatus(status,'GeoView',[desc,`<button id="readMap" class="oe-legend" aria-expanded="${s.scope}">${heading}${s.layer?`<span class="strip" style="background:linear-gradient(90deg,${c.join(',')})"></span><span class="tick"><span>${m.ticks[0]}</span><span>${m.ticks[1]}</span></span>`:''}</button>`])
 $('readMap').onclick=()=>{s.scope=!s.scope;if(stack()&&!short()&&el.dataset.layersAnchor!=='edge')close(false);legend();layout();$('readMap').focus({preventScroll:true})}
}
function controls(){
 const mobile=stack(),back=exits[s.scene],tiny=innerWidth<380
 leave.hidden=!back;leave.innerHTML=icon('home')+(back||'')
 entry.hidden=isPublic()
 entry.innerHTML=icon('filter')+(back&&mobile?'':mobile?'地图选项':'数据分布')+(!back&&!mobile?' <span>'+sourceName()+'</span>':'')+(back&&mobile?'':icon('chevron-down'))
 entry.title=entry.ariaLabel='地图选项'+(back?'':'，'+sourceName()+'，'+current().label)
 $('place').innerHTML=icon('pin')+(mobile?(back?'':sourceName()+' · ')+systemLabel()+' · 模拟':'视野中心 · 105°E 25°N　/　模拟数据')
 const narrow=Boolean(mobile&&back&&innerWidth<420)
 const signature=[mobile,tiny,narrow].join('.')
 if(seen!==signature){
  seen=signature
  const ts=[mobile?{id:'layers',label:'更多地图工具，图层与底图、恢复视野',icon:'more'}:actions[1],...(!mobile?[actions[0]]:[]),{id:'plus',icon:'plus',label:'放大'},{id:'minus',icon:'minus',label:'缩小'}]
  tools.innerHTML=ts.map(t=>`<button id="${t.id}" title="${t.label}" aria-label="${t.label}" ${t.id==='layers'?'aria-controls="options" aria-expanded="false"':''}>${icon(t.icon)}</button>`).join('')
 }
 $('plus').disabled=s.z===5;$('minus').disabled=!s.z
}
tools.onclick=e=>{
 const b=e.target.closest('button');if(!b||b.disabled)return
 if(b.id==='layers')return open('layers',b)
 s.z=b.id==='reset'?0:s.z+(b.id==='plus'?1:-1)
 render();panel.refresh()
 if(b.disabled)$(s.z?'minus':'plus').focus()
}
function points(){return atlas[s.z].spots.filter(p=>!s.source||s.source==='expert'||sources[p[2]].value===s.source)}
function paint(){
 const ctx=sphere.getContext('2d'),l=atlas[s.z],dots=points()
 ctx.save();ctx.scale(sphere.width/1000,sphere.height/1000)
 ctx.fillStyle=s.base==='land'?'#e0eef6':'#f3f6f9';ctx.fillRect(0,0,1000,1000)
 const stroke=(path,color,w)=>{ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke(new Path2D(path))}
 ctx.fillStyle=s.base==='land'?'#f9f9f4':'#fff';ctx.fill(new Path2D(l.land))
 stroke(l.rays,'#749eb41a',.85);stroke(l.land,'#93b2bf',1.15);stroke(l.borders,'#a4b9b9',1)
 if(s.layer&&s.mode==='grid'){
  for(const m of l[s.system].matchAll(/M([-\d.]+),([-\d.]+)[^Z]*Z/g)){
   const v=Math.max(0,...dots.map(([x,y,,r])=>r*(1-Math.hypot(x-m[1],y-m[2])/84)))
   if(v>0){ctx.fillStyle=green[Math.min(6,Math.floor(v*8))]+'df';ctx.fill(new Path2D(m[0]))}
  }
 }else if(s.layer){
  for(const [x,y,,r] of dots){
   if(s.mode==='heatmap'){
    const g=ctx.createRadialGradient(x,y,0,x,y,84*r)
    ;['#0d3388e0','#087376b8','#5fc0a281','#a8dec940','#d8edec00'].forEach((v,i)=>g.addColorStop(i/4,v))
    ctx.fillStyle=g;ctx.fillRect(x-90,y-90,180,180)
   }else amber.forEach((c,i)=>{ctx.beginPath();ctx.ellipse(x,y,(68-20*i)*r,(56-16*i)*r,-.52,0,2*Math.PI);ctx.lineWidth=3;ctx.strokeStyle=c;ctx.stroke()})
  }
 }
 if(s.mesh)stroke(l[s.system],'rgba(53,104,127,.32)',1)
 const shade=ctx.createRadialGradient(455,410,235,500,500,500)
 shade.addColorStop(0,'#33657900');shade.addColorStop(.85,'#33657904');shade.addColorStop(1,'#45799126');ctx.fillStyle=shade;ctx.fillRect(0,0,1000,1000)
 ctx.restore()
 sphere.setAttribute('aria-label',s.layer?sourceName()+current().name+'，'+systemLabel()+'，模拟数据':'分布已隐藏，'+systemLabel()+'，模拟地图')
}

// A layer tool and the distribution settings share a host, not an anchor.
function placeLayerAtTool(bar,status,deskBox,move,w){
 const anchor=tools.querySelector('#layers'),b=anchor.getBoundingClientRect()
 const left=Math.round(tools.getBoundingClientRect().left-w-8),top=tools.offsetTop
 el.dataset.layersAnchor='near'
 // These are the same rows and focus order, with the last two side by side.
 el.style.height='auto'
 const size=el.getBoundingClientRect(),pad=8
 const right=left+size.width,bottom=top+size.height
 const nearby=rect=>rect.width&&right+pad>rect.left&&left-pad<rect.right&&bottom+pad>rect.top&&top-pad<rect.bottom
 const g=sphere.getBoundingClientRect(),radius=g.width/2,cx=g.left+radius,cy=g.top+radius
 const hitsSphere=radius>0&&Math.hypot(cx-Math.max(left,Math.min(right,cx)),cy-Math.max(top,Math.min(bottom,cy)))<radius+pad
 if(left<12||top<document.querySelector('header').getBoundingClientRect().bottom+pad||
    right+pad>b.left||bottom>innerHeight-pad||hitsSphere||
    [bar.getBoundingClientRect(),status.getBoundingClientRect(),deskBox,$('intro').getBoundingClientRect()].some(nearby)){
  delete el.dataset.layersAnchor
  return false
 }
 move(el,left,top)
 return true
}

// The existing layer controls get an overlay on the lower-left edge. The
// sphere uses the central lane; it no longer gets a height cap from the menu.
function placeShortLayer(L,R,Y,deskBox,move){
 if((pane&&pane!=='layers')||!shortLayerLane())return false
 const roof=Math.max(Y+54,tools.offsetTop+tools.offsetHeight+8),bottom=Math.floor(deskBox.top)-8
 const gap=8,panelW=Math.floor(Math.min(228,innerWidth*.385)),legendW=Math.floor(Math.min(185,innerWidth*.31))
 // The same map lane is used with the panel open or closed; there is no hidden spacer.
 const x0=L+panelW+gap,x1=R-legendW-gap,D=Math.floor(Math.min(x1-x0,bottom-roof))
 if(D<96||bottom-roof<108)return false
 status.dataset.shortLayerLane='true';status.style.width=legendW+'px'
 const legendHeight=status.offsetHeight
 if(legendHeight>bottom-roof){
  delete status.dataset.shortLayerLane
  status.style.width=''
  return false
 }
 if(pane){
  el.dataset.layersAnchor='edge'
  el.style.width=panelW+'px'
  el.style.height='auto';el.style.maxHeight=Math.min(126,bottom-roof)+'px'
  move(el,L,roof)
 }else if(el.dataset.layersAnchor==='edge'){delete el.dataset.layersAnchor;el.style.maxHeight=''}
 move(sphere,(x0+x1-D)/2,(roof+bottom-D)/2)
 sphere.style.width=sphere.style.height=D+'px'
 move(status,R-legendW,bottom-legendHeight)
 const place=$('place'),bar=$('cluster').getBoundingClientRect()
 const left=bar.right+8,right=tools.getBoundingClientRect().left-8
 place.hidden=false
 if(right-left>=place.offsetWidth){move(place,(right+left-place.offsetWidth)/2,Y+(tools.offsetHeight-place.offsetHeight)/2)}
 else place.hidden=true
 return true
}

function layout(){
 const W=innerWidth,H=innerHeight,m=stack(),side=short(),narrow=m&&!side
 const L=m?12:Math.min(40,Math.round(W*.03)),R=W-(m?12:Math.min(40,Math.round(W*.03))),Y=m?58:80,B=H-(m?12:26)
 const move=(a,x,y)=>{a.style.left=Math.round(x)+'px';a.style.top=Math.round(y)+'px'}
 const d=desk.getBoundingClientRect(), bar=$('cluster')
 move(bar,L,Y)
 
 tools.style.flexDirection='row'
 tools.style.flexDirection=(!m||bar.offsetWidth+tools.offsetWidth+8>R-L)?'column':'row'
 move(tools,R-tools.offsetWidth,Y)
 if(placeShortLayer(L,R,Y,d,move))return
 // Clear only positioning belonging to this trial before the prior layout.
 if(status.dataset.shortLayerLane){
  delete status.dataset.shortLayerLane
  status.style.width=''
 }
 if(el.dataset.layersAnchor==='edge'){delete el.dataset.layersAnchor;el.style.maxHeight=''}
 const raise=R-status.offsetWidth<d.right+10
 const bottom=raise?Math.round(d.top)-8:B
 move(status,R-status.offsetWidth,bottom-status.offsetHeight)
 const floor=Math.round(status.offsetTop)-10
 const top=Y+Math.max(46,m?46:50)+8
 const w=narrow?Math.min(320,W-24):side?Math.min(306,Math.floor(W*.38)):Math.min(272,Math.round((R-L)*.45))
 const cap=narrow?Math.min(310,Math.max(100,floor-top-134)):Math.min(320,Math.round(d.top)-top-8,L+w+8>status.offsetLeft?floor-top:320)
 el.dataset.density=side?'pair':'normal'
 const expanded=el.dataset.subview
 const natural=pane==='layers'?168:expanded==='source'?310:expanded==='mode'?286:expanded==='policy'?244:exits[s.scene]?170:s.scene==='proof'?218:266
 const h=Math.max(64,Math.min(cap,side&&!expanded?Math.min(natural,194):natural))
 if(pane){
  el.style.width=w+'px'
  el.style.height=h+'px'
  move(el,narrow?(W-w)/2:L,narrow?floor-h:top)
 }
 const place=$('place')
 place.hidden=!!pane||side
 move(place,L,Y+52)
 let x0=L,x1=R,y0=top+(place.hidden?0:19),y1=Math.min(floor,Math.round(d.top)-9)
 if(side){x0=L+Math.max(Math.ceil(d.width),pane?w:0)+10;y1=floor;y0=top}
 else if(pane&&narrow)y1=el.offsetTop-8
 else if(pane)x0+=w+12
 if(!m)x1-=tools.offsetWidth+8
 else if(tools.offsetHeight>55)y0=Math.max(y0,tools.offsetTop+tools.offsetHeight+6)
 const D=Math.max(0,Math.floor(Math.min(x1-x0,y1-y0)))
 move(sphere,(x0+x1-D)/2,(y0+y1-D)/2)
 sphere.style.width=sphere.style.height=D+'px'
 if(pane==='layers'&&!m&&placeLayerAtTool(bar,status,d,move,w))return
 // At narrow/short and crowded breakpoints keep the existing lane. Do not
 // move or resize the map, legend, Composer, or the distribution entry.
 delete el.dataset.layersAnchor
 if(pane){el.style.height=h+'px';move(el,narrow?(W-w)/2:L,narrow?floor-h:top)}
}
function render(){controls();legend();paint();layout()}
function scene(key){
 clearTimeout(timer);$('notice').textContent=''
 close(false)
 $('scene').value=key
 s.scene=$('scene').value||'catalog';$('scene').value=s.scene
 Object.assign(s,{source:key==='expert'?'expert':'',mode:['fixed','scenes','proof'].includes(key)||exits[key]||(key==='strict'&&preferred==='contours')?'grid':preferred,z:0,layer:true})
 render()
}
$('scene').onchange=e=>{scene(e.target.value);history.replaceState(null,'','#'+s.scene)}
function widen(v){$('extra').hidden=!v;desk.dataset.composerWidth=v?'expanded':'compact';$('add').setAttribute('aria-expanded',v);layout()}
$('add').innerHTML=icon('plus');$('fold').innerHTML=icon('chevron-down');$('send').innerHTML=icon('send')
$('add').onclick=()=>widen($('extra').hidden)
$('fold').onclick=()=>{widen(false);$('add').focus()}
$('insert').onclick=()=>{ask.value+='在当前范围内，';ask.focus();ask.dispatchEvent(new Event('input'))}
$('send').onclick=()=>{
 if(!ask.value.trim()){ask.focus();return}
 $('answer').textContent=ask.value
 ask.value='';ask.dispatchEvent(new Event('input'));ask.parentNode.dispatchEvent(new Event('oe-sent'))
 syncSend();message('已记录提问 · 仅本地演示')
}
function syncSend(){$('send').disabled=!ask.value.trim()}
ask.addEventListener('input',syncSend)
syncSend()
ask.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229&&!e.shiftKey){e.preventDefault();$('send').click()}})
new MutationObserver(layout).observe(el,{attributes:true,attributeFilter:['data-subview']})
const ro=new ResizeObserver(layout);ro.observe(desk);ro.observe(status)
addEventListener('resize',()=>{controls();if(pane==='layers'){caller=$('layers');caller.setAttribute('aria-expanded','true')}layout()})
s.scope=params.has('legend')
scene(location.hash.slice(1)||params.get('scene')||'catalog')
if(params.has('wide'))widen(true)
if(params.has('write'))ask.focus()
const dest=params.get('open')
if(dest==='layers')open('layers',$('layers'))
else if(dest&&!entry.hidden)open('options',entry,dest)
requestAnimationFrame(()=>desk.dataset.ready='1')
})()
