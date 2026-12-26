(()=>{
const {components:C,widths:W,columns}=RESEARCH,$=s=>document.getElementById('rs'+s),v='research/v3/'
let i=0,l,w
function set(key,m,wid){location.hash=['05A',key,m,wid].join('/')}
function options(n,a){$(n).innerHTML=a.map((t,i)=>'<option value="'+i+'">'+t+'</option>').join('')}
function buttons(n,a,act){$(n).replaceChildren(...a.map((t,j)=>{let b=document.createElement('button');b.textContent=t;b.onclick=()=>act(j);return b}))}
function mark(n,a){Array.from($(n).children).forEach((b,j)=>b.setAttribute('aria-pressed',a===j))}
function choose(j){set(C[j].key,j===7?i:i===7?1:l,w)}
const names=C.map(c=>c.key==='inline'?'Inline 行内':c.title)
buttons('Tabs',names,choose);options('Type',names);options('Target',C[7].labels.map(t=>'指向 · '+t));options('Width',W.map(w=>w+' px'))
$('Width').onchange=e=>set(C[i].key,l,W[e.target.value])
$('Type').onchange=e=>choose(+e.target.value)
$('Target').onchange=e=>set('inline',+e.target.value,w)
buttons('Widths',W,j=>set(C[i].key,l,W[j]))
buttons('Levels',RESEARCH.levels,j=>set(C[i].key,j,w))
function draw(){
 const [ch,k,m,sw,extra]=location.hash.slice(1).split('/')
 if(ch!=='05A')return
 i=Math.max(0,C.findIndex(t=>t.key===k));const c=C[i],a=i===7
 l=c.labels[+m]?+m:a?0:1;w=W.includes(+sw)?+sw:innerWidth<=360?320:innerWidth<=900?390:innerWidth<1200?1024:1440
 const id=[c.key,l,w].join('-'),path=[c.key,l,w].join('/'),src=v+'views/'+id+'.png',dim=c.sizes[w][l],stage=c.layout[w][l]
 mark('Tabs',i);mark('Levels',l);mark('Widths',W.indexOf(w))
 $('Type').value=i;$('Target').value=l;$('Width').value=W.indexOf(w)
 $('Levels').hidden=a;$('Target').hidden=!a
 $('Title').textContent=c.name+' · '+c.labels[l]
 $('Size').innerHTML=['视口 '+w+' × '+columns[w].height,'栏宽 '+stage.column,'实框 '+dim.join(' × '),...(stage.popup?['浮层 '+stage.popup.join(' × ')]:[])].map(t=>'<span>'+t+'</span>').join('')
 $('Preview').src=$('Raw').href=$('Image').href=src;$('Preview').alt=c.title+' · '+c.labels[l]+' · '+w
 $('Open').href=v+'index.html#'+path;$('Exact').href=v+'viewer.html#'+path
 $('Notes').innerHTML='<b>'+(a?(l===4?'Components 0.1 · 行内来源':'工作台 · InlineObject'):c.source)+'</b>　'+c.presentation[l]+(a?' 试用时点击正文中的对象名称。':'')
 $('Purpose').textContent=c.purpose;$('Reuse').textContent=c.reuse;$('Cite').textContent=c.citation;$('Error').textContent=c.exception
 $('Related').innerHTML=(a?'<a href="#05A/'+C[l].key+'/2/'+w+'">查看目标画布 →</a>':'<a href="#05A/inline/'+i+'/'+w+'">查看对应 Inline →</a>')+
 (c.variants.slice(1).map(item=>{const key=Array.isArray(item)?item[0]:item.key,t=Array.isArray(item)?item[1]:item.title,href=item&&item.entry?item.entry:(v+'index.html#'+c.key+'/2/'+w+'/'+key);return '<a href="'+href+'">'+t+' ↗</a>'}).join(''))+
 (c.key==='dataset'?'<a href="'+v+'index.html#dataset/2/'+w+'/sample">查看样本 ↗</a><a href="'+v+'index.html#dataset/2/'+w+'/papers">关联论文 ↗</a>':'')
 if(c.compositionLinks)$('Related').innerHTML+='<a href="'+c.compositionLinks.sourceCanvas+'">'+({resources:'查看关联资料',dataset:'查看数据集',evidence:'核对来源'}[c.key]||'在来源画布中试用')+' ↗</a><a href="#09">组合规范 →</a>'
 $('Parts').innerHTML=c.primitives.map(p=>'<a href="#05/'+p.index+'">'+p.name+'</a>').join('')
 $('MatrixTitle').textContent=a?'七种行内目标与尺寸':'三态尺寸'
 const grid=$('Matrix')
 grid.innerHTML=['对象',...W].map(t=>'<b>'+t+'</b>').join('')
 c.labels.forEach((n,j)=>{
 const span=document.createElement('span');span.textContent=n;grid.append(span)
 W.forEach(u=>{let b=document.createElement('button'),[x,y]=c.sizes[u][j];b.innerHTML=x+' ×<span> '+y+'</span>';b.setAttribute('aria-pressed',u===w&&l===j);b.setAttribute('aria-label',n+' '+u+' px '+x+' × '+y);b.onclick=()=>{set(c.key,j,u);$('').scrollIntoView({block:'start'})};grid.append(b)})
 })
 $('FrameNote').textContent=w+' × '+columns[w].height+' · '+(a?'各目标临时预览打开时的实屏。':'当前组件从对话到操作画布的实屏。')
 const card=(url,t)=>'<a target="_blank" rel="noopener" href="'+url+'"><img loading="lazy" src="'+url+'" alt="'+t+'">'+t+' ↗</a>'
 $('Frames').innerHTML=c.labels.map((t,j)=>card(v+'frames/'+c.key+'-'+j+'-'+w+'.png',t)).join('')
 $('Sources').hidden=!c.more.length&&!c.raw.length
 const orig=[...c.raw.map((n,j)=>[n,c.labels[j]]),...c.more]
 $('Originals').innerHTML=orig.map(([n,t])=>'<div>'+card(v+'origin/'+n+'-1440.png',t)+'<a target="_blank" href="'+v+'origin/'+n+'-390.png">手机原图 ↗</a></div>').join('')
 document.title=c.name+' · '+c.labels[l]+' · '+w+' · '+(RESEARCH.display||'OneEarth')
}
addEventListener('hashchange',draw);draw()
})()