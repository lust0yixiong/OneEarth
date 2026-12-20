// Run offline against the desktop candidate and its read-only reference.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const [ref,target,dir]=process.argv.slice(2);
const labels={nwp:'西北太平洋',bench:'模型评估',audit:'资料清点'};
const url=(root,file)=>pathToFileURL(path.resolve(root,file)).href;
fs.mkdirSync(dir,{recursive:true});
(async()=>{
const b=await chromium.launch({channel:'chrome'}),results=[];
try{
for(const [width,height] of [[1024,768],[1440,900]])for(const manual of [false,true]){
const p=await b.newPage({viewport:{width,height},offline:true,reducedMotion:'reduce'});
const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(3500);
let frame,record;
const wait=ms=>p.waitForTimeout(ms), sel=x=>frame.locator(x), click=async x=>{await sel(x).click();await wait(80)};
const shown=async x=>assert(await sel(x).isVisible(),x+' should be visible');
const hidden=async x=>assert(!await sel(x).isVisible(),x+' should be hidden');
const evalUI=fn=>frame.evaluate(fn);
async function shot(id){
  await wait(300);await p.mouse.move(5,5);
  const file=record.key+'-'+id+'.png';
  if(manual){
    await p.locator('#v20StageFrame').evaluate(el=>el.scrollIntoView({block:'end',behavior:'instant'}));
    await p.locator('#v20StageFrame').screenshot({path:path.join(dir,file)});
    if(id==='after')await p.screenshot({path:path.join(dir,record.key+'-manual.png')});
  } else await p.screenshot({path:path.join(dir,file)});
  record.images.push(file);
}
async function enter(before,id){
  const root=before?ref:target;
  await p.goto(url(root,manual?'index.html':'app.html')+(manual?'#00':''));
  frame=manual?p.frames().find(a=>a.url().includes('app.html')):p.mainFrame();
  await frame.waitForFunction(()=>window.OEApp);
  if(manual&&(!before||id!=='audit')){
    await p.click('.v20-stage-tabs [data-act="'+id+'"]');
    if(!before)assert.equal(await p.getAttribute('#v20StageFull','href'),'app.html?task='+id);
  }else{await sel('#askInput').fill(labels[id]);await sel('#askInput').press('Enter')}
  await frame.waitForFunction(t=>OEApp.state.taskId===t,id);await wait(540);
  record[before?'oldFrame':'newFrame']=await evalUI(()=>[innerWidth,innerHeight]);
  if(id==='nwp')await evalUI(()=>studyScroll.scrollTo({top:(document.querySelector('#slot,.st-card').getBoundingClientRect().top-studyScroll.getBoundingClientRect().top-3),behavior:'instant'}));
  await shot(before?'before':'after');
}
async function center(){
  for(let el of ['#stage','#atlas','#tools','#appGeoTools','#legend','#appDivider'])await hidden(el);
  for(let el of ['#desk','#askInput','#srcToggleBtn','.st-q','.st-a','#canvas'])await shown(el);
  let a=await evalUI(()=>{let r=studyScroll.getBoundingClientRect();return [r.width,r.x+r.width/2-innerWidth/2]});
  assert.equal(a[0],740);assert(Math.abs(a[1])<1);record.center.push(a);
}
async function geo(){
  for(let el of ['#atlas','#tools','#appDivider','#legend'])await shown(el);
  assert(await evalUI(()=>window.originalAtlas===atlas&&atlas.width>0));
}
const change=async id=>{await click('#appAdd');await click('[data-act="task:'+id+'"]');await wait(350)};
for(const id of Object.keys(labels)){
  record={key:[width,manual?'guide':'direct',id].join('-'),images:[],center:[]};
  console.log(record.key);
  await enter(true,id);await enter(false,id);
  await evalUI(()=>window.originalAtlas=atlas);
  const draft='复核保留的草稿';
  await sel('#askInput').fill(draft);
  const context=async()=>{assert.equal(await sel('#askInput').inputValue(),draft);assert.equal(await evalUI(()=>OEApp.state.taskId),id)};
  if(id==='nwp'){
    await geo();
    assert.equal(await sel('.nwp-chk').count(),11);
    for(const x of ['.oe-chart-card #fold','#slot #canvas','.foot #download','.bar #resultInfo','#nwpZoomMap'])await shown(x);
    await hidden('#format');await hidden('#pin');
    await click('#resultInfo');await click('dialog[open] button');
    await click('[data-ng=insitu]');await click('.nwp-chk >> nth=0');
    const key=await sel('.nwp-chk:checked').getAttribute('data-pid');
    const check=async()=>{
      assert.equal(await sel('[data-ng=insitu]').getAttribute('aria-pressed'),'true');
      assert.equal(await sel('.nwp-chk:checked').getAttribute('data-pid'),key);
      assert.equal(await sel('.nwp-chk').count(),4);await context();
      assert.match(await sel('#selectionSummary').innerText(),/已选 1 行/);
    };
    await check();await shot('filter');
    await click('#fold');await hidden('.nwp-chk >> nth=0');await shown('#canvas');await context();await shot('compact');
    await click('#canvas');await check();await click('#back');await hidden('.grid');await click('#fold');await check();
    await click('#canvas');await check();await shown('#go');await shown('#objectStage #back');await shot('canvas');
    await click('.nwp-chk >> nth=1');assert.equal(await sel('.nwp-chk:checked').count(),2);
    await click('.nwp-chk >> nth=1');await check();
    await click('[data-ng=sst]');assert.equal(await sel('.nwp-chk').count(),3);
    await click('[data-ng=insitu]');await check();
    await click('#go');assert.equal(await evalUI(()=>document.activeElement.id),'resultInfo');
    await click('#wide');await check();await click('#wide');await check();
    await click('#srcToggleBtn');await shown('#evBack');await click('#evBack');await check();await shown('#back');
    await click('#nwpZoomMap');await geo();await check();await shot('return');
    await click('[data-ng=all]');
    const scroll=()=>evalUI(()=>[studyScroll.scrollTop,document.querySelector('.grid').scrollTop]);
    await evalUI(()=>{studyScroll.scrollTo({top:260,behavior:'instant'});document.querySelector('.grid').scrollTop=175});
    const start=await scroll();assert.equal(start[1],175);
    await click('#fold');await click('#fold');assert.deepEqual(await scroll(),start);
    await click('#canvas');await shown('#objectStage .grid');
    await click('#back');assert.deepEqual(await scroll(),start);record.returnPosition=await scroll();
    await click('#canvas');await evalUI(()=>document.querySelector('.grid').scrollTop=125);
    const anchor=()=>evalUI(()=>{let g=document.querySelector('.grid'),r=[...g.querySelectorAll('tbody tr')];return r.findLast(e=>e.offsetTop-r[0].offsetTop<=g.scrollTop).querySelector('input').dataset.pid});
    const scrolled=await anchor();await p.keyboard.press('Escape');await shown('#canvas');assert.equal(await anchor(),scrolled);record.anchor=scrolled;
    await click('[data-ng=insitu]');await check();record.checkedKey=key;
  }else{
    await center();
    if(id==='bench'){
      await shown('[data-tab="c:group"]');
      for(let [idx,name] of [[1,'响应时间'],[2,'得分差']]){
        if(!await sel('[data-pick=metric]').first().isVisible())await click('[data-tab="c:metric"]');await click('[data-pick=metric][data-idx="'+idx+'"]');await center();
        assert((await sel('#resultInfo').innerText()).includes(name));await shot('metric'+idx);
      }
      await click('[data-tab="c:group"]');await click('[data-pick=group][data-idx="1"]');
      assert.match(await sel('[data-tab="c:group"]').innerText(),/测试集/);await center();
      if(await sel('#rackClose').isVisible())await click('#rackClose');
    }else{
      await hidden('[data-tab=seq]');await hidden('#seqPlay');await hidden('#playBtn');
      await sel('input[data-index]').first().check();
    }
    const text=await sel('.st-a').innerText(),title=await sel('#resultInfo').innerText();
    await click('#basis');await shown('#evBack');await hidden('#atlas');await shot('source');await click('#evBack');await center();
    await click('#canvas');await shown('#back');await hidden('#atlas');await shot('canvas');
    await click('#srcToggleBtn');await shown('#evBack');await click('#evBack');await shown('#back');await click('#back');
    await center();await context();assert.equal(await sel('.st-a').innerText(),text);assert.equal(await sel('#resultInfo').innerText(),title);
    if(id==='audit')assert(await sel('input[data-index]').first().isChecked());
    await shot('return');
    await change('rain');await geo();await shot('spatial');await change(id);await center();
  }
  await click('#replay');await wait(410);await shown('#atlas');await shown('#appAbout');
  if(manual){
    await p.goto(url(target,'app.html')+'?task='+id);frame=p.mainFrame();
    assert.equal(await evalUI(()=>OEApp.state.taskId),id);
    if(id!=='nwp')await center();
  }
  assert.deepEqual(errors,[]);results.push(record);
  fs.writeFileSync(path.join(dir,'results.json'),JSON.stringify({chrome:b.version(),offline:true,results},null,2));
}
await p.close();
}
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
