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
(async()=>{
 const a=launch('?task=1414&composer=expanded'),{w,$,click,errors}=a;
 const input=$('#askInput'),bar=input.parentElement,desk=$('#desk');
 const mode=v=>{assert.equal(desk.dataset.composerWidth,v);assert.equal($('#panel').hidden,v==='compact')};
 const context=()=>click('#tabs [data-r=context]');
 const escape=el=>el.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
 const update=v=>{input.value=v;input.dispatchEvent(new w.Event('input',{bubbles:true}))};
 mode('expanded');assert.equal($('#panel').textContent,w.OE20Cases['1414'].q);
 assert(bar.classList.contains('oe-writing'));assert(!bar.hasAttribute('data-writing'));
 context();mode('compact');
 input.focus();mode('compact');assert(bar.hasAttribute('data-writing'));
 Object.defineProperty(input,'scrollHeight',{configurable:true,get:()=>92});
 update('澜沧江\n湄公河\n月均降水');
 assert.equal(input.style.height,'92px');
 const draft=input.value;
 context();await Promise.resolve();mode('expanded');assert(!bar.hasAttribute('data-writing'));
 assert.equal(input.value,draft);
 input.focus();assert(bar.hasAttribute('data-writing'));mode('expanded');
 click('#dictate');assert(!$('#voiceExample').hidden);
 escape($('#insertVoice'));assert($('#voiceExample').hidden);assert.equal(input.value,draft);
 click('#dictate');click('#insertVoice');assert(input.value.startsWith(draft)&&input.value.endsWith('请对比这两组结果。'));
 const select=$('.oe-response select');select.selectedIndex=2;select.dispatchEvent(new w.Event('change',{bubbles:true}));
 assert.equal($('.oe-response span').textContent,'深入分析');
 escape(input);assert(!bar.hasAttribute('data-writing'));mode('expanded');
 escape($('#tabs [data-r=context]'));mode('compact');
 click('[data-mark="0"]');click('[data-r=carry]');mode('expanded');
 assert($('#panel').textContent.includes('CHIRPS'));assert(input.value.startsWith(draft));
 context();mode('compact');assert($('#tabs').textContent.includes('CHIRPS'));
 input.focus();update('请核对覆盖');$('#ask').requestSubmit();mode('compact');
 assert(!bar.hasAttribute('data-writing'));assert.equal(input.value,'');
 for(const id of Object.keys(w.OE20Cases)){
   w.OEApp.openTask(id);mode('compact');context();mode('expanded');
   assert.equal($('#panel').textContent,w.OE20Cases[id].q);
   context();mode('compact')
 }
 for(const id of ['rain','nwp','bench','grace','audit']){
   w.OEApp.openTask(id);mode('compact');
   if(id==='audit'){
     const row='#studyScroll tbody input[type=checkbox]';
     assert($('#rack').hidden && $('#panel').hidden);
     input.focus();assert($('#rack').hidden);escape(input);
     click(row);assert(!$('#rack').hidden && $('#panel').hidden);mode('compact');
     click(row);assert($('#rack').hidden && $('#panel').hidden);mode('compact');
   }
   if(!$('#rack').hidden){click('#tabs [data-tab]');mode('expanded');click('#rackClose');mode('compact')}
 }
 w.OEApp.enterLanding();assert(!desk.hasAttribute('data-composer-width'));input.focus();assert(!bar.hasAttribute('data-writing'));
 input.blur();await new Promise(ok=>setImmediate(ok));if(errors.length)throw errors[0];w.close();
 const css=read('core/composer.css'),kit=read('kit/composer.css');
 assert(css.includes('line-height:24px;padding:10px 4px')&&css.includes('min-height:44px;height:44px'));
 const tokens=JSON.parse(read('kit/role-tokens.json')), roles=read('kit/role-tokens.css');
 const layout=tokens.layout.composer, spec=JSON.parse(read('design-system.json')).layout.composer;
 for(const [key,px] of Object.entries({compact:520,expanded:640,bar:50,summary:39})){
   assert.equal(layout[key],px);assert.equal(spec[key],px);
   assert(roles.includes('--oe-composer-'+key+': '+px+'px'));
 }
 assert.deepEqual(tokens.font.workbench.input.desktop,[spec.font,spec.line]);
 assert(kit.includes('--oe-open-size: var(--oe-composer-expanded')&&kit.includes('--oe-rest-size: var(--oe-composer-compact'));
 assert.equal(spec.emptyShelfHeight,0);assert.equal(spec.editingIndependent,true);
 assert(css.includes('width:var(--oe-open)')&&css.includes('width:var(--oe-rest)'));
 const clamp=(lo,x,hi)=>Math.min(hi,Math.max(lo,x));
 for(const width of [781,900,901,1024,1280,1440,2048,3440]){
   const gap=width<=900?16:clamp(24,width*.036,64),side=width<=900?width/2-182:clamp(210,width*.2,272);
   const open=Math.min(layout.expanded,width-2*(gap+side+11)),rest=Math.min(layout.compact,open,Math.max(248,open-layout.gap));
   assert(open>rest&&width>=open+2*(side+gap+11)-.01);
   if(width>=1280){assert.equal(open,640);assert.equal(rest,520)}
   if(width===1024){assert.equal(Math.round(open),508);assert.equal(Math.round(rest),476)}
 }
 console.log('PASS · Composer widths, focus, multiline, voice example, references, Escape, send, 78 cases, 5 tasks and landing',bundle?'single':'folder')
})().catch(e=>{console.error(e);process.exit(1)})

