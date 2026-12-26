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
const topics=JSON.parse(read('landing/questions.js').split('=')[1]);
const snapshot=JSON.parse(read('landing/snapshot.js').split('const landingSnapshot=')[1].trim().replace(/;$/,''))['coverage-data'];
const refs=Object.values(snapshot.links).flat();
function verify(app,t){
 const {w,$,errors}=app;
 if(errors.length)throw errors[0];
 const st=w.OEApp.state,d=st.directory;
 assert.equal(st.taskId,'catalog');assert.equal(st.stage,'study');assert.equal(d.key,t.key);
 assert.equal($('[data-catalog-turn] h3').textContent,t.title);
 const paper=refs.find(r=>r[0]+'|'+r[2]===t.key);
 assert.equal($('.origin p').textContent,paper[4]);
 assert.equal($('.origin p+p').textContent,paper[3]);
 if(paper[5])assert.equal($('.origin a').href,'https://doi.org/'+paper[5]);
 else assert(!$('.origin a')&&$('.origin').textContent.includes('未提供论文 DOI'));
 const ids=Array.from(d.items,r=>[r.d,r.i,r.doi].join('|')).sort();
 assert.deepEqual(ids,snapshot.groups[t.key].map(r=>[r[0],r[1],r[3]].join('|')).sort());
 assert.equal(ids.length,t.records);
 assert.equal(d.items.filter(r=>r.cells.length).length,t.located);
 const indices=new Set(snapshot.groups[t.key].map(r=>r[1]).filter(n=>n!=null));
 const cells=Object.values(snapshot.cells).filter(row=>row[3].some(n=>indices.has(n)));
 assert.equal(d.markCount,cells.length);
 assert(!$('#resources').shadowRoot,'Legacy Shadow DOM must be removed');
 assert.equal($('#resources').querySelectorAll('.rl-item').length,t.records);
 assert(!$('#questionDialog').open);
}
const manual=new JSDOM(read('index.html'),{runScripts:'outside-only'});
const m=manual.window,doc=m.document,frame=doc.querySelector('#v20StageFrame');
let act;frame.contentWindow.postMessage=data=>{act=data.oeAct};
m.eval(read('core/manual-fusion.js'));
const chapter=doc.querySelector('article[data-id="06"]');
for(const a of chapter.querySelectorAll('a[href*=".html"]'))assert.match(a.getAttribute('href'),/^(app\.html([?]|$)|首屏\.html#pixels)/);
const directory=new JSDOM(read('首屏.html'),{runScripts:'outside-only'});
for(const tag of directory.window.document.querySelectorAll('script'))vm.runInContext(tag.src?read(tag.getAttribute('src')):tag.textContent,directory.getInternalVMContext());
const links=Array.from(directory.window.document.querySelectorAll('#studies a'),x=>x.getAttribute('href'));
assert.equal(links.length,32);
for(const a of chapter.querySelectorAll('a[href*="?study="]'))assert(links.includes(a.getAttribute('href')));
const app=launch('?task=1414'),{w,click,$,all}=app;
Object.defineProperty(w,'parent',{value:{postMessage:data=>m.dispatchEvent(new m.MessageEvent('message',{data,source:frame.contentWindow}))}});
function send(action){
 doc.querySelector('.v20-stage-tabs [data-act="'+action+'"]').click();
 assert.equal(act,action);
 w.dispatchEvent(new w.MessageEvent('message',{source:w.parent,data:{oeAct:act}}));
 if(app.errors.length)throw app.errors[0]
}
send('network');assert.equal(all('#questionList button').length,32);
assert.equal(doc.querySelector('#v20StageFull').getAttribute('href'),'app.html?view=questions');
click('[data-kind=cases]');assert.equal(all('#questionList button').length,78);
click('[data-kind=questions]');
for(const [i,t] of topics.entries()){
 if(i)send('network');
 const url='app.html?study='+encodeURIComponent(t.key);
 assert.equal(links[i],url);
 click('#questionList button[data-key="'+t.key+'"]');verify(app,t);
 assert.equal(doc.querySelector('#v20StageFull').getAttribute('href'),url);
 assert.equal(doc.querySelector('#v20StageState').textContent,t.title);
}
send('earth');assert(!$('#questionIndex'));send('network');
$('#questionSearch').value='森林返青';$('#questionSearch').dispatchEvent(new w.Event('input'));
assert.equal(all('#questionList button').length,1);click('#questionList button');verify(app,topics[13]);
send('sources');assert.equal(w.OEApp.state.taskId,'rain');assert(w.OEApp.state.sourcesOpen);
send('network');click('[data-kind=cases]');click('#questionList [data-key="1414"]');assert.equal(w.OEApp.state.taskId,'1414');
assert.equal(doc.querySelector('#v20StageFull').getAttribute('href'),'app.html?task=1414');
w.close();m.close();directory.window.close();
console.log('PASS · 32 study keys / citations / records / grid counts / full-window links + 78 picker options');
(async()=>{
 for(const i of (bundle?[0,12,13,31]:topics.keys())){
   const a=launch(links[i].slice('app.html'.length));
   await new Promise(ok=>setImmediate(ok));verify(a,topics[i]);a.w.close();
 }
 const invalid=launch('?study=unknown&task=1414');assert(!invalid.$('#questionDialog').open);assert(!invalid.w.OEApp.state.directory);invalid.w.close();
 const sources=launch('?task=rain&open=sources');assert(sources.w.OEApp.state.sourcesOpen);sources.w.close();
 const list=launch('?view=cases');assert.equal(list.all('#questionList button').length,78);assert.equal(list.$('[data-kind=questions]').textContent,'论文关联 · 32');list.w.close();
 const qlist=launch('?view=questions');assert.equal(qlist.all('#questionList button').length,32);assert.equal(qlist.$('[data-kind=questions]').textContent,'论文关联 · 32');assert(qlist.$('#questionDialog').open);qlist.w.close();
 const landing=launch('');assert.equal(landing.w.document.body.dataset.stage,'landing');landing.w.close();
 console.log('PASS · direct launch (incl. cold-start ?view=questions 32, ?view=cases 78+32, default landing globe), invalid link, sources',bundle?'single':'folder');
})().catch(e=>{console.error(e);process.exit(1)});

