// Offline component checks using Node + Cheerio. No browser or network required.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const cheerio=require('cheerio');
const read=f=>fs.readFileSync(path.join(__dirname,'preview',f),'utf8');
const bubble={};const $=cheerio.load(read('app.html')),events={},dummy=()=>{},cache=new WeakMap();
const attr=k=>'data-'+k.replace(/[A-Z]/g,l=>'-'+l.toLowerCase());
const listen=(k,fn,capture)=>{((capture?events:bubble)[k]??=[]).push(fn)};
function wrap(node){
 if(!node)return null;if(cache.has(node))return cache.get(node);
 const a=$(node),e={node,style:{},clientWidth:512,scrollTop:0,scrollHeight:700,
 get id(){return a.attr('id')},get hidden(){return a.is('[hidden]')},set hidden(v){this.toggleAttribute('hidden',v)},
 get value(){return a.val()||''},set value(v){a.val(v)},set textContent(v){a.text(v)},get textContent(){return a.text()},
 get checked(){return a.is('[checked]')},set checked(v){this.toggleAttribute('checked',v)},
 set innerHTML(v){a.html(v)},get innerHTML(){return a.html()},get outerHTML(){return $.html(node)},
 get firstElementChild(){return wrap(a.children()[0])},get parentElement(){return wrap(node.parent)},get nextElementSibling(){return wrap(a.next()[0])},
 querySelector:k=>wrap(a.find(k)[0]),querySelectorAll:k=>a.find(k).toArray().map(wrap),matches:k=>a.is(k),closest:k=>wrap(a.closest(k)[0]),contains:b=>!!b&&a.find(b.node).length>0,
 classList:{add:k=>a.addClass(k),toggle:(k,v)=>a.toggleClass(k,v),remove:k=>a.removeClass(k),contains:k=>a.hasClass(k)},
 dataset:new Proxy({},{get:(_,k)=>a.attr(attr(k)),set:(_,k,v)=>{a.attr(attr(k),String(v));return true},deleteProperty:(_,k)=>{a.removeAttr(attr(k));return true}}),
 getBoundingClientRect:()=>({width:500,left:0,top:0}),setAttribute:(k,v)=>a.attr(k,String(v)),removeAttribute:k=>a.removeAttr(k),hasAttribute:k=>a.is('['+k+']'),toggleAttribute:(k,v)=>v?a.attr(k,''):a.removeAttr(k),
 get content(){return this},addEventListener:dummy,click:dummy,focus:dummy,dispatchEvent:dummy,scrollTo:o=>e.scrollTop=o.top,
 appendChild:b=>a.append(b.node),replaceChildren:(...bs)=>{a.empty();for(const b of bs)a.append(b.node)},remove:()=>a.remove(),
 replaceWith:b=>a.replaceWith(b.node||b),cloneNode:()=>wrap(a.clone().empty()[0]),insertAdjacentHTML:(where,v)=>a.after(v)};
 cache.set(node,e);return e;
}
const el=q=>wrap($(q)[0]);
const document={body:el('body'),addEventListener:listen,getElementById:id=>el('#'+id),querySelector:el,querySelectorAll:k=>$(k).toArray().map(wrap),
 createElement:k=>wrap($('<'+(k==='template'?'div':k)+'>')[0]),createComment:k=>'<!--'+k+'-->'};
let file,layer;
const context={getComputedStyle:()=>({getPropertyValue:()=>'#FFFFFF'}),console,document,OEGlobe:{resize:dummy,clearStudyOverlay:dummy,flyTo:dummy,setStudyOverlay:o=>layer=o},matchMedia:()=>({matches:false,addEventListener:dummy}),setTimeout:dummy,clearTimeout:dummy,setInterval:dummy,clearInterval:dummy,requestAnimationFrame:dummy,addEventListener:dummy,structuredClone,URLSearchParams,Event,location:{search:'?task=1414'},Blob,URL:{createObjectURL:b=>{file=b;return ''}},CSS:{escape:s=>s}};
context.window=context.parent=context;
const VM=vm.createContext(context);
for(const f of ['v20/study-tasks.js','kit/activity/core.js','kit/view-status.js','v20/evidence-host.js','kit/activity/content.js','kit/activity/results.js','v20/cases-v20.js','v20/research-v20.js','v20/app.js'])vm.runInContext(read(f),VM,{filename:f});
const app=context.OEApp,C=context.OE20Cases;
const run=(event,target)=>{assert(target,'missing event target');for(const fn of events[event])fn({target,preventDefault:dummy,stopImmediatePropagation:dummy})};
const act=key=>run('click',el('[data-r="'+key+'"]'));
const check=(id,v=true)=>{const t=el('[data-pick-row="'+id+'"]');assert(t,'missing row '+id);t.checked=v;run('change',t)};
const csv=async n=>{const lines=(await file.text()).trim().split('\r\n');assert.equal(lines.length,n+1);return lines};
const change=(selector,on)=>{
 const t=el(selector);assert(t,selector);t.checked=on;for(const fn of bubble.change)fn({target:t});
};
const count=()=>$('.rc-grid tbody tr').length;
const seen=s=>assert($('body').text().includes(s),s);
(async()=>{
 assert.equal(app.state.taskId,'1414');seen('168 个月');act('view');assert.equal(count(),2);
 act('expand');seen('明确流域和月尺度');act('expand');
 act('fold');assert.equal(count(),0);act('fold');act('canvas');assert.equal($('#objectStage .rc-grid').length,1);act('wide');act('wide');act('back');
 act('mode');act('peek:0');act('detail:0');seen('入口待核');act('back');check(0);act('group:备选');check('all');seen('筛选外 1');act('export');await csv(3);act('compare');seen('GLDAS Noah');act('proof:0');seen('1414.md');act('back');act('back');
 assert.equal($('.rc-grid input:checked').length,3);
 act('carry');seen('GPM IMERG V07');act('remove:0');seen('GLDAS Noah');act('context');
 el('#askInput').value='尚未提交的草稿';app.openTask('1360');assert(layer.researchLayer);act("view");act('group:排除');assert.equal(count(),2);act('export');await csv(2);act('point:4');assert.equal(layer.cities[0][0],'黄河三角洲');act('reset');
 act('sources');act('proof:3');seen('三水盆地');act('back');act('back');
 app.openTask('1362');assert(document.body.hasAttribute('data-reading'));act('proof:0');seen('three-component');act('proof:4');seen('245 permanent');act('back');act('back');
 app.openTask('1414');assert.equal(el('#askInput').value,'尚未提交的草稿');el('#askInput').value='';
 context.OE_APP_HOOKS.onSubmit(C['1414'].ask);seen('月份清单');seen('已带入 GPM IMERG V07、GLDAS Noah');
 context.OE_APP_HOOKS.onSubmit(C['86'].q);assert.equal(app.state.taskId,'86');seen('IBTrACS');
 app.openTask('1011');act('field:0-0');act('field:1-0');act('apply');assert(el('#askInput').value.includes('RothC'));
 app.openTask('1368');assert.equal(count(),0);act('edit');assert.equal(el('#askInput').value,C['1368'].q);
 app.openTask('nwp');app.setNwpGroup('insitu');change('.nwp-chk',true);app.setNwpGroup('sst');change('#nwpChkAll',true);
 const nwpCSV=async n=>{const button=el('#download');for(const fn of bubble.click.slice(0,1))fn({target:button});return await csv(n)};
 await nwpCSV(4);change('#nwpChkAll',false);await nwpCSV(1);app.setNwpGroup('insitu');change('.nwp-chk',false);await nwpCSV(4);
 context.OE_APP_HOOKS.onSubmit('只核查航次');assert.equal($('.st-turn .st-q').last().text(),'只核查航次');
 for(const id of ['audit','bench','rain','grace','1414']){app.openTask(id);assert.equal(app.state.taskId,id);assert($('#studyScroll').text().length>20)}
 console.log('PASS: CSV counts 3 / 2 / 4 / 1 / 4, NWP follow-up and five inherited tasks.');
 console.log('PASS: all six cases, process, table states, preview, comparison, filter selection, evidence return, scope, clarification, failure, draft and routing.');
})().catch(e=>{console.error(e);process.exitCode=1})

