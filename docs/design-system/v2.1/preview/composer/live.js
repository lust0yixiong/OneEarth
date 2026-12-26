const displayParams=new URLSearchParams(location.search)
let lift
function shelfSize(){
 const rack=$('#rack'), old=rack.getBoundingClientRect().height
 lift?.cancel()
 delete rack.dataset.moving
 return old
}
function syncShelf(old){
 const desk=$('#desk'),rack=$('#rack'),mode=$('#panel').hidden?'compact':'expanded'
 desk.dataset.composerWidth=mode
 const height=rack.getBoundingClientRect().height
 if(old && height && Math.abs(old-height)>.5 && CSS.supports('interpolate-size:allow-keywords') && !matchMedia('(prefers-reduced-motion: reduce)').matches){
   rack.dataset.moving=''
   lift=rack.animate([{height:old+'px'},{height:'auto'}],{duration:240,easing:'cubic-bezier(.2,.8,.2,1)'})
   lift.onfinish=()=>{delete rack.dataset.moving;tabEdges()}
 }
 desk.dataset.ready=''
}
function endSpace(pixels){
 const box=$('#scroll'),end=$('#follow').getBoundingClientRect().bottom+box.scrollTop
 const pad=!phone()&&end>innerHeight-260?Math.max(252,pixels+16):0
 box.style.setProperty('--read-past',pad+'px')
 tabEdges()
 if(parent!==window)parent.postMessage({name:'oe-composer-a',width:$('#desk').offsetWidth,mode:$('#desk').dataset.composerWidth},'*')
}
function detailSample(r){
 if(!displayParams.has('demo')||!r||!r.labels?.length||!s.task?.controls.some(c=>c.type==='choice'&&!c.confirm)||s.draft||inStage())return
 const results=r.labels.map((label,i)=>label+' '+OE.format(r,r.values[i])).join('，')
 const lines=['按同一口径比较'+r.scope+'中各方案的'+r.title+'。'+results+'。',r.method,
 '只比较同一组样本下的结果。不同指标采用各自的单位，不能直接按数值大小比较。','本轮依据来自「'+r.source+'」的'+r.version+'。']
 $('#follow').insertAdjacentHTML('beforeend','<article id="readthrough"><h3>'+esc(r.scope)+' · 逐项读数</h3>'+lines.filter(Boolean).map(x=>'<p>'+esc(x)+'</p>').join('')+'</article>')
}
document.querySelector('#desk').addEventListener('transitionend',e=>{
 if(e.target.id==='desk'){tabEdges();exposeTab(document.activeElement)}
})

// The scrollport continues through the fade. Bring covered targets into view first.
document.querySelector('#scroll').addEventListener('click',e=>{
 const node=e.target.closest('button,a,input,[tabindex]')
 if(!node||phone()||s.view!=='both'||document.body.hasAttribute('data-inspect'))return
 const edge=$('#desk').getBoundingClientRect().top
 const hit=node.getBoundingClientRect()
 if(hit.bottom<=edge+3||hit.height>$('#scroll').clientHeight-$('#desk').offsetHeight)return
 e.preventDefault();e.stopPropagation()
 $('#scroll').scrollTop+=hit.bottom-edge+10
 node.focus({preventScroll:true})
},true)
window.addEventListener('message',e=>{
 if(parent===window||parent!==e.source||e.data?.name!=='oe-layer')return
 document.body.toggleAttribute('data-inspect',!!e.data.show)
})

