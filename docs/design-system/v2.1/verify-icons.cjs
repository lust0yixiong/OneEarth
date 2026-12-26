// Component integration via jsdom. Rendering, Canvas/WebGL, file downloads and external navigation are deliberately stubbed.
const {JSDOM}=require('jsdom'),fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'preview'),read=n=>fs.readFileSync(path.join(root,n),'utf8');
const bundle=process.argv.includes('--single');
const html=bundle?read('../OneEarth-V2.1.html'):read('app.html');
function launch(query){
const dom=new JSDOM(html,{runScripts:'outside-only',url:'https://offline.invalid/app.html'+query});
const w=dom.window,D=w.document,$=q=>D.querySelector(q),all=q=>[...D.querySelectorAll(q)],noop=()=>{},errors=[];
let file;
D.fonts={ready:Promise.resolve()};
w.addEventListener('error',e=>{errors.push(e.error);e.preventDefault()});
Object.assign(w,{matchMedia:q=>({matches:q.includes('reduced-motion'),addEventListener:noop,addListener:noop}),resizeTo:noop,structuredClone,
requestAnimationFrame:()=>1,cancelAnimationFrame:noop,ResizeObserver:class{observe(){}disconnect(){}},Path2D:class{moveTo(){}lineTo(){}closePath(){}arc(){}},TextEncoder,TextDecoder,Blob});
w.CSS={escape:s=>s};
w.Element.prototype.scrollTo=noop;w.HTMLElement.prototype.scrollIntoView=noop;
w.Element.prototype.setPointerCapture=noop;w.Element.prototype.releasePointerCapture=noop;w.Element.prototype.hasPointerCapture=()=>false;
w.HTMLCanvasElement.prototype.getContext=k=>k==='2d'?new Proxy({measureText:s=>({width:s.length*10})},{get:(o,p)=>o[p]||noop}):null;
w.URL.createObjectURL=o=>(file=o,'blob:sample');w.URL.revokeObjectURL=noop;w.HTMLAnchorElement.prototype.click=noop;
w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
for(const tag of all('script')){if(tag.type&&tag.type!=='text/javascript')continue;const name=tag.getAttribute('src');if(name==='dataearth/earthnano-blobs.js')continue;vm.runInContext(name?read(name):tag.textContent,dom.getInternalVMContext(),{filename:name||'inline',timeout:10000})}
const click=q=>{assert($(q),'missing '+q);$(q).click();if(errors.length)throw errors[0]};
return {w,$,all,click,errors}
}
// The hints use measured button rectangles. Mock them here, without claiming pixel rendering.
(async()=>{
 const app=launch('?task=1414'),{w,$,all,errors,click}=app;
 const kit=JSON.parse(read('kit/icons.json')),run=id=>w.OEApp.openTask(id);
 const act=id=>click('[data-r="'+id+'"]');
 const wait=n=>new Promise(done=>setTimeout(done,n));
 const tip=$('#oeActionHint'),keys=new Set();
 const name=b=>b.getAttribute('aria-label')||b.getAttribute('title')||b.textContent.trim();
 let records=0,tables=0,actions=0;
 function audit(){
   if(errors.length)throw errors[0];
   for(const b of all('[data-glyph]')){
     const k=b.dataset.glyph;keys.add(k);
     assert(kit[k]&&name(b).trim(),b.outerHTML.slice(0,150));
     assert.equal(b.querySelector('svg path')?.getAttribute('d'),kit[k].path,k);
     assert.equal(b.querySelector('svg').getAttribute('aria-hidden'),'true');
     assert(!b.querySelector('button'),k)
   }
   for(const b of all('button,summary')){
     if(b.closest('[hidden],dialog:not([open])'))continue;
     assert(name(b)||b.getAttribute('aria-labelledby')||b.querySelector('img[alt]'),b.outerHTML.slice(0,160))
   }
 }
 const rect=(left,top)=>({left,top,right:left+28,bottom:top+28,height:28,width:28});
 const anchor=$('#ref-0 [data-r="proof:0"]');assert(anchor);
 anchor.getClientRects=()=>[anchor.getBoundingClientRect()];
 anchor.getBoundingClientRect=()=>rect(0,0);
 Object.defineProperties(tip,{offsetWidth:{get:()=>220},offsetHeight:{get:()=>34}});
 const key=k=>new w.KeyboardEvent('keydown',{key:k,bubbles:true,cancelable:true});
 w.dispatchEvent(key('Tab'));anchor.focus();await wait(150);
 assert(!tip.hidden&&tip.textContent.includes('CHIRPS'));assert.equal(tip.style.left,'8px');assert.equal(tip.style.top,'36px');
 anchor.dispatchEvent(key('Escape'));assert(tip.hidden);assert.equal(w.document.activeElement,anchor);
 anchor.getBoundingClientRect=()=>rect(w.innerWidth-28,w.innerHeight-28);
 anchor.dispatchEvent(new w.MouseEvent('pointerover',{bubbles:true}));await wait(400);
 assert(!tip.hidden);assert.equal(parseInt(tip.style.left),w.innerWidth-228);assert(parseInt(tip.style.top)<w.innerHeight-28);
 anchor.dispatchEvent(new w.MouseEvent('pointerout',{bubbles:true}));assert(tip.hidden);
 anchor.querySelector('svg path').dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 assert($('.rc-doc'));audit();act('wide');assert.equal($('[data-r=wide]').dataset.glyph,'minimize');act('back');
 for(const [id,c] of Object.entries(w.OE20Cases)){
   run(id);audit();
   const list=all('.r5-record');records+=list.length;
   const controls=all('.r5-actions button');actions+=controls.length;
   for(const btn of controls){assert(!btn.textContent.trim());assert(btn.dataset.glyph);assert(name(btn).includes(' · '))}
   const raw=all('.r6-expand');tables+=raw.length;
   for(const btn of raw)assert.equal(btn.dataset.glyph,'open-canvas');
   if(c.rows.length){
     assert.equal(list.length,c.rows.length);
     act('view');audit();assert.equal($('[data-r=view]').dataset.glyph,'paper');
     act('view');
   }
 }
 assert.equal(records,82);assert.equal(tables,27);
 run('1360');act('brush');audit();assert.equal($('[data-r=brush]').getAttribute('aria-pressed'),'true');act('brush');
 act('overlay');assert(name($('[data-r=overlay]')).includes('隐藏'));act('overlay');
 run('1414');click('[data-mark="0"]');click('[data-mark="1"]');audit();
 assert($('[data-r=carry]').textContent.includes('带入追问'));
 click('.r6-actions summary');assert($('[data-r=unmark]').textContent.includes('清空'));
 act('save');act('collection');audit();act('back');
 for(const task of ['rain','nwp','audit','bench','grace']){
   run(task);audit();
   if(task==='rain'){
    click('[data-tab=seq]');audit();assert($('#seqPlay [d]'));click('#rackClose');
    w.OEApp.toggleSources(true);audit();assert($('#evBack'));click('#evBack');
   }
 }
 w.OEApp.enterLanding();audit();assert(!$('#questionIndex'));w.dispatchEvent(new w.MessageEvent('message',{source:w.parent,data:{oeAct:'network'}}));audit();click('#questionList button');audit();
 assert(!$('#resources').shadowRoot,'Legacy Shadow DOM must be removed');
 const listRoot=$('#resources');
 assert(listRoot.querySelector('button[data-tip]'));
 for(const b of listRoot.querySelectorAll('button[data-tip]'))assert(b.getAttribute('aria-label'),b.outerHTML.slice(0,260));
 await wait(5);if(errors.length)throw errors[0];w.close();
 console.log('PASS · hint focus/hover/edges/Escape, Kit paths, '+records+' records, '+actions+' row actions, '+tables+' table launchers, '+keys.size+' glyphs',bundle?'single':'folder')
})().catch(e=>{console.error(e);process.exit(1)})

