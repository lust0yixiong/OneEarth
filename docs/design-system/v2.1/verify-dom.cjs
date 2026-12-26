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
 if(errors.length)throw errors[0];
 assert.equal(w.OEApp.state.taskId,'1414');assert($('.rc-raw'));assert(!$('.rc-grid'));act('view');assert.equal(all('.rc-grid tbody tr').length,2);
 act('claim');act('proof:1');act('back');act('back');act('fold');act('canvas');row('all');act('group:备选');row(2);act('compare');act('proof:0');act('back');act('back');act('export');await csv(3);act('back');act('fold');row(2);act('group:推荐');row('all');act('export');await csv(2);
 row(0);act('carry');send(w.OE20Cases[1414].ask);assert($('#studyScroll').textContent.includes('已带入 CHIRPS'));send('<b>第二问</b>');assert($('.st-turn:last-child .st-q').textContent.includes('<b>'));
 $('#askInput').value='保留';run('1360');act('view');act('group:排除');act('point:4');assert($('#legend').textContent.includes('黄河'));act('reset');act('proof:3');act('back');click('#srcToggleBtn');act('proof:1');act('back');act('back');
 run('1362');assert(D.body.hasAttribute('data-reading'));act('proof:0');act('proof:4');assert($('.rc-doc').textContent.includes('245 permanent'));act('back');act('back');run('1414');assert.equal($('#askInput').value,'保留');
 run('1368');act('edit');assert.equal($('#askInput').value,w.OE20Cases[1368].q);
 run('nwp');click('[data-ng=insitu]');click('.nwp-chk');click('[data-ng=sst]');click('#nwpChkAll');click('#download');await csv(4);click('#nwpChkAll');click('#download');await csv(1);click('[data-ng=insitu]');click('.nwp-chk');click('#download');await csv(4);
 send('只核查航次');assert.equal($('.st-turn:last-child .st-q').textContent,'只核查航次');
 w.OEApp.enterLanding();send(w.OE20Cases[86].q);assert.equal(w.OEApp.state.taskId,'86');
 for(let id of ['audit','bench','rain','grace','1414']){run(id);assert.equal(w.OEApp.state.taskId,id);assert($('#studyScroll').textContent.length>20)}
 const txt=q=>$(q)?.textContent||'';
 const menuCount=()=>all('#rc-collection').length;
 for(const [id,c] of Object.entries(w.OE20Cases)){
  run(id);assert.equal(w.OEApp.state.taskId,id);
  if($('.rc-grid'))act('view');assert.equal(txt('.st-turn .st-q'),c.q,id);assert(txt('#rc-progress').includes('研究进展'),id);
  assert(!txt('#rc-progress').includes('NaN'),id);
  if(c.body){
   assert(txt('#rc-body').length>100,id);assert.equal(all('#rc-body [href^="?"]').length,0);
   assert.equal(all('#rc-body script,#rc-body img,#rc-body iframe').length,0);
   assert.equal(all('#rc-body button button').length,0)
  }
  if(c.rows.length){
   assert.equal(menuCount(),1);assert(!$('.rc-grid'));assert($('.rc-inline'),id);
   assert.equal(all('.r5-record').length,c.rows.length,id);assert(!txt('#rc-body').includes('@@ROW'));
   if($('[data-r=unmark]'))act('unmark');
   click('#ref-0 [data-r="inline:0"]');assert($('.rc-peek'),id);act('dismiss');
   act('mark:0');assert.equal(String($('[data-mark="0"]').checked),'true');
   act('view');if(!$('[data-pick-row="0"]'))act('group:全部');assert($('[data-pick-row="0"]').checked,id);
   row(0);act('proof:0');act('origin:0');assert(!$('.rc-grid'));assert.equal(String($('[data-mark="0"]').checked),'false');

   act('sources');assert.equal(all('.rc-doc .rc-item').length,c.rows.length);act('back');
   for(const [j,r] of c.rows.entries()){
    assert($('#ref-'+j+' [data-r="inline:'+j+'"]'),id+' '+j);
    assert.equal(!!$('#ref-'+j+' [data-r="point:'+j+'"]'),!!r.point,id);
    assert(!r.url.includes('doi.org/doi:'),r.url);
    assert(r.quote&&r.line>0);assert(!r.point||r.point.every(Number.isFinite))
   }
   assert(!$('#rc-collection').hidden);
   act('collection');assert.equal(all('.rc-entry').length,0);act('back');
  }else if(c.type==='clarify'){
   assert.equal(all('.rc-clarify fieldset').length,c.fields.length,id);
   const input=$('#askInput'); input.value='';assert($('[data-r=apply]').disabled);
   if(id==='1102'){const note=$('[data-note="0"]');note.value='浙江省安吉县、德清县';note.dispatchEvent(new w.Event('input',{bubbles:true}))}
   const picked=[];
   c.fields.forEach((f,n)=>{assert(txt('.rc-clarify').includes(f.prompt));act('field:'+n+'-0');if(!f.disclose)picked.push(f.options[0]);if(f.multi){act('field:'+n+'-1');picked.push(f.options[1])}});
   assert(!$('[data-r=apply]').disabled,id);
   if(id==='1102'){input.value='原有草稿';act('apply');assert.equal(input.value,'原有草稿');input.value=''}
   act('apply');for(const v of picked)assert(input.value.includes(v),id+' '+v);
   if(id==='1102')assert(input.value.includes('浙江省安吉县、德清县'))
  }else if(c.type==='interrupt'){assert($('.r5-stop'));assert.equal(!!$('.rc-article'),id==='900');assert(!$('.rc-grid'))}
  else assert(!$('.rc-grid'))
  if(errors.length)throw errors[0];
 }
 run('1414');$('#askInput').value='';
 act('inline:0');assert($('.rc-peek'));act('save:0');assert(txt('#rc-collection').includes('1'));act('dismiss');
 act('view');act('group:推荐');if(!$('[data-pick-row="1"]').checked)row(1);
 act('save');assert(txt('#rc-collection').includes('2'));assert(!txt('#rack').includes('已带入'));
 act('collection');act('exportSet');await csv(2);click('[data-reuse="1"]');act('reuse');
 act('review');send($('#askInput').value);assert(txt('.st-turn:last-child').includes('GLEAM4'));assert(!txt('.st-turn:last-child .rc-meta').includes('CHIRPS'));
 act('collection');act('drop:1');assert.equal(all('.rc-entry').length,1);act('undo');assert.equal(all('.rc-entry').length,2);act('back');
 send('这一问不携带资料');assert(!$('.st-turn:last-child .rc-meta'));assert(txt('.st-turn:nth-last-child(2)').includes('GLEAM4'));
 run('404');assert(txt('#rc-collection').includes('0'));act('view');row('all');act('save');act('collection');assert.equal(all('.rc-entry').length,2);assert(!txt('.rc-doc').includes('Niigata'));act('back');
 run('868');act('view');row('all');act('save');act('collection');assert.equal(all('.rc-entry').length,4);act('back');
 run('1414');assert(txt('#rc-collection').includes('2'));assert.equal(JSON.parse(w.localStorage.getItem('oneearth/v2.1/1414')).length,2);
 const old=w.OEGlobe.setStudyOverlay;let overlay;
 w.OEGlobe.setStudyOverlay=ov=>{overlay=ov;old(ov)};
 w.OEGlobe.screenPoint=(lon,lat)=>lon<117?[90,120]:[160,180];
 const fire=(ev,x,y)=>$('#atlas').dispatchEvent(new w.MouseEvent(ev,{clientX:x,clientY:y,bubbles:true,cancelable:true}));
 run('1360');act('view');act('group:推荐');act('overlay');assert.equal(overlay.boxes.length,2);act('overlay');
 $('.rc-grid [data-i="1"]').dispatchEvent(new w.MouseEvent('pointerover',{bubbles:true}));assert.equal(overlay.boxes.length,1);assert(txt('#legend').includes('BGR'));
 fire('pointermove',160,180);assert($('.rc-grid [data-i="2"].rc-hot'));
 fire('pointerdown',160,180);fire('pointerup',160,180);assert($('.rc-grid [data-i="2"].rc-focus'));
 act('brush');fire('pointerdown',50,80);fire('pointermove',120,150);fire('pointerup',120,150);
 assert.equal(all('.rc-grid [data-i]').length,1);assert($('.rc-grid [data-i="1"]'));assert.equal(all('.rc-grid input:checked').length,0);
 act('brush');fire('pointerdown',5,5);fire('pointerup',35,35);assert($('.rc-grid [data-pick-row=all]').disabled);assert($('[data-r=export]').disabled);
 act('unlimit');assert.equal(all('.rc-grid [data-i]').length,3);act('group:全部');assert.equal(all('.rc-grid [data-i]').length,5);
 for(const id of ['28','745']){
  run(id);act('point:0');assert(/[WS]/.test(txt('#legend')));assert(!txt('#legend').includes('-'));act('reset');
  act('brush');D.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert(!D.body.hasAttribute('data-rc-brush'))
 }
 console.log('PASS · 78 cases / 82 citations / 41 clarification routes / reading without data / set persistence & reuse / isolation / brush & overlay events with mocked coordinates');

 run('1362');act('mark:0');act('mark:1');act('save');act('collection');assert.equal(all('.rc-entry').length,2);act('exportSet');
 const shared=await csv(2);assert.notEqual(shared[1].split('","').at(-1),shared[2].split('","').at(-1));act('back');
 run('1366');act('mark:0');act('mark:1');act('save');act('collection');assert.equal(all('.rc-entry').length,2);act('back');
 run('1360');act('view');fire('pointerdown',160,180);fire('pointerup',160,180);assert($('#ref-2.rc-focus'));
 // Exercise the same renderer with structures absent from the candidate.
 for(let n=1;n<=5;n++){
  const id='custom'+n,fields=Array.from({length:n},(_,i)=>({name:'条件'+i,prompt:'如何限定',options:[],multi:false}));
  w.OE20Cases[id]={...w.OE20Cases[1102],id,fields};run(id);
  all('[data-note]').forEach((node,i)=>{node.value='自填'+i;node.dispatchEvent(new w.Event('input',{bubbles:true}))});
  act('apply');fields.forEach((_,i)=>assert($('#askInput').value.includes('自填'+i)))
 }
 for(const [j,point] of [[0,0],[361,43],[120,91],[-189,-12],[10,30],['15',32],[19,37],{lon:40,lat:43}].entries()){
  const id='bad'+j,base=w.OE20Cases[176],r=base.rows[0];
  w.OE20Cases[id]={...base,id,rows:[{...r,point,spatial:{...r.spatial,body:j===4?'mars':'earth',source:j===6?-1:r.line}},...base.rows.slice(1)]};run(id);
  assert(!$('[data-r="point:0"]'),id);assert(D.body.hasAttribute('data-reading'),id)
 }
 run('14');click('#appAdd');assert(!$('.r5-search,[data-act=questions],#questionIndex,.app-add-menu [data-act^="task:"]'));
 assert($('.app-add-menu [data-act=home]'));click('#appAdd');send('#1399');assert.equal(w.OEApp.state.taskId,'1399');
 console.log('PASS · 1–5 write-in fields / 8 invalid or unverified locations / no product sample menu');
 if(process.env.OE_HOLDOUT){
  const rows=JSON.parse(fs.readFileSync(process.env.OE_HOLDOUT,'utf8'));
  let n=0,f=0,bound=0;
  for(const [id,c] of Object.entries(rows)){
   assert(!w.OE20Cases[id]);w.OE20Cases[id]=c;run(id);assert.equal(w.OEApp.state.taskId,id);
   assert.equal(txt('.st-q'),c.q);assert(!$('.rc-grid'));assert($('#source').hidden);
   if(c.type==='interrupt'){assert(!$('#rc-body'));assert(txt('.rc-note').includes(c.time));f++}
   else{assert(txt('#rc-body').length>200);assert.equal(all('#rc-body table').length,(c.body.match(/<table>/g)||[]).length);n++}
   assert(!$('#rc-body a[href^="?"]'));assert(!$('#rc-body script'));act('expand');assert(txt('#rc-progress').includes(c.steps[0]));
   const table=$('#rc-body table tbody tr');
   if(table){
    // Test-only binding. The first row is used solely to exercise layout and identity.
    const id2='hold'+id, cells=[...table.cells].map(e=>e.textContent);
    const record={name:'行 '+id,role:'首行',detail:cells.join(' · '),source:'评测题 '+id,kind:'原表',spec:cells.length+' 列',access:'未核查',status:'测试',line:1,identity:id2,url:'',quote:cells.join(' · ')};
    table.id='ref-0';table.dataset.i='0';table.classList.add('r5-record');table.cells[0].append('@@ROW0@@');
    w.OE20Cases[id2]={...c,id:id2,body:$('#rc-body').innerHTML,rows:[record],type:'records',note:'结构测试',ask:'复核首行'};
    run(id2);act('inline:0');assert($('.r5-preview .rc-peek'));act('dismiss');act('mark:0');act('view');
    assert($('[data-pick-row="0"]').checked);act('proof:0');act('origin:0');assert($('#ref-0 .r5-pick:checked'));bound++
   }


  }
  assert.equal(n,20);assert.equal(bound,19);console.log('PASS · held-out questions',n,'interactive first rows',bound);
 }

 if(errors.length)throw errors[0];
 console.log('PASS · original script order incl. offline engine / 5 inherited tasks / cross-filter CSV 3,2,4,1,4 / draft / selection / nested evidence / question identity');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>w.close());

