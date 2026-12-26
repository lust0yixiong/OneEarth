// Component integration via jsdom. Rendering, Canvas/WebGL, file downloads and external navigation are deliberately stubbed.
const {JSDOM}=require('jsdom'),fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'preview'),read=n=>fs.readFileSync(path.join(root,n),'utf8');
const bundle=process.argv.includes('--single');
const html=bundle?read('../OneEarth-V2.1.html'):read('app.html');
const dom=new JSDOM(html,{runScripts:'outside-only',url:'https://offline.invalid/app.html?task=1414'});
const w=dom.window,D=w.document,$=q=>D.querySelector(q),all=q=>[...D.querySelectorAll(q)],noop=()=>{},errors=[];
let file;
w.addEventListener('error',e=>{errors.push(e.error);e.preventDefault()});
Object.assign(w,{matchMedia:q=>({matches:q.includes('reduced-motion'),addEventListener:noop,addListener:noop}),resizeTo:noop,structuredClone,
requestAnimationFrame:()=>1,cancelAnimationFrame:noop,ResizeObserver:class{observe(){}disconnect(){}},Path2D:class{moveTo(){}lineTo(){}closePath(){}arc(){}},TextEncoder,TextDecoder,Blob});
w.CSS={escape:s=>s};
w.Element.prototype.scrollTo=noop;w.HTMLElement.prototype.scrollIntoView=noop;
w.Element.prototype.setPointerCapture=noop;w.Element.prototype.releasePointerCapture=noop;w.Element.prototype.hasPointerCapture=()=>false;
w.HTMLCanvasElement.prototype.getContext=k=>k==='2d'?new Proxy({measureText:s=>({width:s.length*10})},{get:(o,p)=>o[p]||noop}):null;
w.URL.createObjectURL=o=>(file=o,'blob:sample');w.URL.revokeObjectURL=noop;w.HTMLAnchorElement.prototype.click=noop;
for(const tag of all('script')){if(tag.type&&tag.type!=='text/javascript')continue;const name=tag.getAttribute('src');if(name==='dataearth/earthnano-blobs.js')continue;vm.runInContext(name?read(name):tag.textContent,dom.getInternalVMContext(),{filename:name||'inline',timeout:10000})}
const click=q=>{assert($(q),'missing '+q);$(q).click();if(errors.length)throw errors[0]},act=a=>click(a.startsWith('mark:')?'[data-mark="'+a.slice(5)+'"]':'[data-r="'+a+'"]'),row=a=>click('[data-pick-row="'+a+'"]'),run=id=>w.OEApp.openTask(id),send=q=>{$('#askInput').value=q;$('#ask').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));if(errors.length)throw errors[0]};
const csv=async n=>{assert(file);const data=(await file.text()).trim().split('\r\n');assert.equal(data.length,n+1);return data};
(async()=>{
{
 const txt=q=>$(q)?.textContent.trim()||'',ask=()=>$('#askInput').value;
 const input=(q,v)=>{const n=$(q);n.value=v;n.dispatchEvent(new w.Event('input',{bubbles:true}))};
 const pick=n=>click('[data-mark="'+n+'"]');
 const scope=()=>txt('#rack');
 const esc=()=>D.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 run('1414');pick(0);act('carry');act('context');act('unmark');pick(1);
 assert(scope().includes('CHIRPS'));assert(!scope().includes('GLEAM'));assert($('[data-r=replaceRefs]'));
 act('replaceRefs');assert(scope().includes('GLEAM4'));assert(!scope().includes('CHIRPS'));
 send('请核对时段');assert(txt('.st-turn:last-child .rc-meta').includes('GLEAM4'));send('下一轮');assert(!$('.st-turn:last-child .rc-meta'));
 click('.st-turn:nth-last-child(2) [data-r="proof:1"]');act('back');assert(D.activeElement.closest('.st-turn:nth-last-child(2)'));
 act('unmark');pick(0);act('carry');act('context');input('#askInput','跨流域各月');run('1360');assert(!scope().includes('CHIRPS'));run('1414');assert(scope().includes('CHIRPS')&&ask()==='跨流域各月');
 const raw=$('#raw-0');raw.scrollLeft=76;act('raw:0');assert($('#r6-table #raw-0'));assert.equal(all('#raw-0').length,1);assert.equal($('#raw-0').scrollLeft,76);
 click('#r6-table [data-mark="1"]');assert($('#r6-table [data-mark="1"]').checked);act('wide');act('back');
 click('#r6-table [data-r="proof:1"]');act('back');assert(D.activeElement.closest('#r6-table'));act('back');
 assert.equal(D.activeElement.dataset.r,'raw:0');assert.equal($('#raw-0').scrollLeft,76);assert($('#ref-1 input').checked);
 act('expand');assert(!$('[data-r=play]'));act('expand');
 run('1102');act('field:0-0');act('field:1-0');act('field:2-0');assert($('[data-r=apply]').disabled);
 input('[data-note="0"]','浙江省安吉县、德清县');assert(!$('[data-r=apply]').disabled);act('apply');
 assert(!ask().includes('其他')&&ask().includes('安吉县'));act('field:1-2');assert(!$('#r6-stale').hidden);act('apply');assert(ask().includes('行业标准')&&!ask().includes('报告原文'));
 act('field:2-3');assert.equal(all('fieldset:nth-child(3) [aria-pressed=true]').length,4);act('apply');assert(ask().includes('官方统计数据、遥感反演产品、土地利用/林地调查')&&!ask().includes('都要'));
 act('field:2-1');assert.equal($('[data-r="field:2-3"]').getAttribute('aria-pressed'),'false');
 act('field:0-1');act('apply');assert(!ask().includes('安吉县')&&ask().includes('通用清单'));
 run('1011');act('field:0-0');act('field:1-0');act('apply');assert(ask().includes('RothC'));act('field:1-1');act('apply');assert(!ask().includes('RothC')&&ask().includes('CENTURY'));
 const mine=ask()+'请给出不确定性。';input('#askInput',mine);act('field:1-0');act('apply');assert.equal(ask(),mine);assert($('#r6-diff'));act('keepDraft');assert.equal(ask(),mine);act('apply');act('mergeDraft');assert(ask().includes('RothC')&&ask().endsWith('请给出不确定性。')&&!ask().includes('CENTURY'));
 input('#askInput','先保留我写的需求。');act('field:1-1');act('apply');assert.equal(ask(),'先保留我写的需求。');act('mergeDraft');assert(ask().startsWith('先保留我写的需求。')&&ask().includes('CENTURY'));
 let overlay;const orig=w.OEGlobe.setStudyOverlay;w.OEGlobe.setStudyOverlay=o=>{overlay=o;orig(o)};
 w.OEGlobe.screenPoint=()=>[60,60];
 const fire=(ev,i)=>$('#atlas').dispatchEvent(new w.MouseEvent(ev,{clientX:i,clientY:i,bubbles:true,cancelable:true}));
 run('1360');pick(3);act('carry');assert(scope().includes('仅供核查'));act('view');act('group:排除');
 assert.deepEqual(Array.from(overlay.cities,z=>z[0]).sort(),['三水盆地','黄河三角洲'].sort());assert.equal(overlay.boxes.length,0);
 act('brush');fire('pointerdown',10);fire('pointermove',90);fire('pointerup',90);assert.equal(all('.rc-grid tr[data-i]').length,2);assert.equal(overlay.cities.length,2);assert.equal(txt('.rc-controls [aria-pressed=true]'),'排除');
 act('unlimit');assert.equal(txt('.rc-controls [aria-pressed=true]'),'排除');assert($('[data-pick-row="3"]').checked);assert(scope().includes('三水盆地'));
 act('brush');esc();assert(!D.body.hasAttribute('data-rc-brush'));act('group:推荐');assert.equal(overlay.cities.length,2);assert(txt('.rc-table .foot').includes('筛选外 1'));
 act('peek:1');act('detail:1');esc();assert($('.rc-preview'));assert(D.activeElement.closest('.rc-preview'));
 act('view');click('#ref-1 [data-r="inline:1"]');click('.rc-peek [data-r="proof:1"]');act('back');assert(D.activeElement.closest('.rc-peek'));
 run('1362');click('#ref-0 [data-r="inline:0"]');click('.rc-peek [data-r="proof:0"]');act('back');assert(D.activeElement.closest('.rc-peek'));
 run('1011');act('field:0-1');act('field:1-0');assert($('[data-r=apply]').disabled);
 input('[data-note="0"]','浙江省安吉县');act('apply');assert($('#r6-diff'));act('mergeDraft');assert(ask().startsWith('先保留我写的需求。')&&ask().includes('安吉县')&&!ask().includes('具体省/流域/县'));
 for(const id of ['1414','1360']){
  run(id);click('#appMobSrc');assert.equal(all('#objectStage .rc-item').length,5);assert($('#evidenceStage').hidden);
  click('button[data-mview=left]');assert($('#objectStage').hidden);assert(!$('#questionIndex'));
 }
 if(errors.length)throw errors[0];
 console.log('PASS · reference replacement & isolation / historical and nested focus / manual merge and conditional fields / scoped brush / original table canvas');
}


})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>w.close());
