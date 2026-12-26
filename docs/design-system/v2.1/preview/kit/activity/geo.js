// All visible map explanations must describe the same (possibly uncommitted) result.
function mapReading(){
 return s.preview?proposed():{r:s.result,i:s.i}
}
function mapExplanation(){
 const {r,i}=mapReading(),spec=s.task.map
 const name=[spec.title,r.title,r.unit].filter(Boolean).map(esc).join(' · ')
 const mode=s.preview?'预览':'已采用'
 const meaning=!r.values.length?'当前条件没有匹配记录，不显示数值色标。':
  !Number.isFinite(r.values[i])?'当前读数缺测，不着色，也不显示数值色标。':
  spec.palette==='diverging'?'发散色带，零点居中。':'顺序色带，从低至高。'
 return '<p>'+mode+' · '+name+'</p><p>'+meaning+'</p><p>仅作空间示意，颜色不代表真实网格观测。虚线表示'+(s.preview?'待确认的':'采用的')+'范围。'+(s.preview?'确认后可在图表与表格查看新读数。':'读数以图表与表格为准。')+'</p>'
}
function map(){
 const {map:spec}=s.task, paths=geo[spec.path], cities=spec.cities
 const [cx,cy,scale]=spec.projection
 const xy=(x,y)=>[(x-cx)*scale+452,(cy-y)*scale*1.16+390]
 const {r,i}=mapReading()
 const x=r.values[i]
 const diverges=spec.palette==='diverging', count=diverges?7:8
 const peak=Number.isFinite(spec.scaleMax)&&spec.scaleMax>0?spec.scaleMax:Math.max(1,...r.values.filter(Number.isFinite).map(Math.abs))
 const d=Number.isFinite(x)?Math.min(1,Math.abs(x)/peak):0
 const col=j=>'var(--oe-'+(diverges?'div':'seq')+'-'+j+')'
 const shade=j=>diverges?4+Math.sign(Number.isFinite(x)?x:0)*Math.max(0,Math.round(d*3)-j):Math.max(1,Math.round(1+d*7)-j)
 const target=r.box
 
 $('#atlas').innerHTML=`<svg aria-label="${esc(r.scope)}空间示意，非观测栅格" role="img" viewBox="0 0 904 780" preserveAspectRatio="xMidYMid slice">
 <path fill="#f8f8f2" stroke="#a1bdc5" d="${paths[0]}"/><path fill="#d9ecf5" stroke="#a6c5cc" stroke-width=".65" d="${paths[1]}"/><path fill="none" stroke="#bad8de" stroke-width="1.1" d="${paths[2]}"/>
 <defs><radialGradient id="field">${[0,.27,.54,.75,1].map((x,j)=>`<stop offset="${x}" stop-color="${col(shade(j))}" stop-opacity="${[.93,.85,.76,.53,0][j]}"/>`).join('')}</radialGradient></defs>
 ${s.layer&&Number.isFinite(x)?`<g fill="url(#field)"><ellipse cx="${426+Math.sin(i)*17}" cy="397" rx="${162+110*d}" ry="${88+d*86}" transform="rotate(-14 426 397)"/><ellipse cx="488" cy="300" rx="115" ry="159" opacity=".55"/><ellipse cx="340" cy="418" rx="115" ry="130" opacity=".55"/></g>`:''}
 ${!target?'':['white','var(--oe-grid-selected)'].map((c,i)=>`<rect x="${target[0]}" y="${target[1]}" width="${target[2]}" height="${target[3]}" stroke="${c}" fill="none" stroke-width="${i?1.3:3}" stroke-dasharray="${i?'5 3':'none'}" vector-effect="non-scaling-stroke"/>`).join('')}
 ${cities.map(([n,x,y])=>`<g transform="translate(${xy(x,y)})" fill="#133354" stroke="#fff" stroke-width="2.8" paint-order="stroke"><circle r="2.6"/><text x="6" y="4" font-weight="500" font-size="12">${esc(n)}</text></g>`).join('')}</svg>`
 let maxi=s.view==='map',tiny=phone()&&(innerHeight<=540&&innerWidth<460||innerHeight<=680&&s.active&&!maxi)
 $('#tools').innerHTML=btn('mapMax',maxi?'minimize':'maximize',maxi?'恢复工作台':'最大化地图')+(phone()||innerHeight<500?btn('mapMore','more','地图选项'):btn('layer','data','显示分布','','aria-pressed="'+s.layer+'"')+btn('center','center','恢复研究视野'))+(tiny||innerHeight<360||phone()&&innerHeight<576?'':btn('zin','plus','放大地图','',s.zoom>=2?'disabled':'')+btn('zout','minus','缩小地图','',s.zoom<=1?'disabled':''))
 $('#legend').hidden=false
 let colors=Array.from({length:count},(_,i)=>col(i+1))

 const ticks=diverges?[-peak,0,peak]:[0,+(peak/2).toFixed(2),peak]
 const label=(s.preview?"预览 · ":"")+esc(spec.title)+(r.unit?'<span> · '+esc(r.unit)+'</span>':'')
 geoStatus($("#legend"),{r,i,x,spec,label,colors,ticks,diverges})

}

// Find an unoccluded rectangle, with priority given to fitting the adopted or proposed extent.
function fitGeo(){
 const svg=$('#atlas svg')
 if(!svg||$('#geo').hidden)return
 const {left,top,width,height}=svg.getBoundingClientRect()
 if(!width||!height)return
 const rect=k=>$(k).getBoundingClientRect()
 const box=(s.preview?proposed().r:s.result).box||[322,260,260,260]
 const [x,y,w,h]=box
 const gutter=phone()?10:22
 const x0=Math.max(left,!$('#chat').hidden?rect('#divider').right:left)+gutter
 const x1=rect('#tools').left-10
 const y0=rect('body>header').bottom+gutter,y1=rect('#legend').top-12
 const dock=rect('#desk')
 const options=[[x0,y0,x1,Math.min(y1,dock.top-12)],[Math.max(x0,dock.right+10),y0,x1,y1],[x0,y0,Math.min(x1,dock.left-10),y1]]
 const score=([l,t,r,b])=>Math.min((r-l)/w,(b-t)/h)
 const chosen=options.sort((a,b)=>score(b)-score(a))[0]
 const [l,t,r,b]=chosen
 const k=Math.min(phone()?1.52:1.8,Math.max(.09,score(chosen)*.84))*s.zoom
 const pan=s.preview?null:s.pan
 const ox=x+w/2-((l+r)/2-left+(pan?.x||0))/k, oy=y+h/2-((t+b)/2-top+(pan?.y||0))/k
 svg.setAttribute('viewBox',[ox,oy,width/k,height/k].join(' '))
 let placed=[]
 for(const g of svg.querySelectorAll('g[transform]')){
   g.style.display=''
   g.querySelector('text').setAttribute('font-size',12/k)
   g.setAttribute('stroke-width',2.8/k)
   g.querySelector('circle').setAttribute('r',2.5/k)
   const a=g.getBoundingClientRect()
   if(a.left<x0||a.right>x1+6||a.top<y0-9||placed.some(z=>z.left<a.right+6&&z.right+6>a.left&&z.top<a.bottom+6&&z.bottom+6>a.top))g.style.display='none'
   else placed.push(a)
 }
}
const surface=document.getElementById('atlas')
let drag
surface.onpointerdown=e=>{
 if(s.preview)return
 surface.setPointerCapture(e.pointerId)
 drag={x:e.clientX-(s.pan?.x||0),y:e.clientY-(s.pan?.y||0)}
}
surface.onpointermove=e=>{
 if(!surface.hasPointerCapture(e.pointerId)||!drag)return
 s.pan={x:e.clientX-drag.x,y:e.clientY-drag.y}
 fitGeo()
}
