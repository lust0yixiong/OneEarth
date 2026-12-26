// Run on the delivered files. No server or network is required.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const file=p=>pathToFileURL(path.join(__dirname,p)).href;
const manual=file('preview/index.html'), app=file('preview/app.html');
const single=file('OneEarth-V2.1.html');
const states=require('./preview/kit/evidence-canvas.json').states;
const widths=[1440,390];
const errors=[];
async function inspect(p,id,width) {
  await p.waitForSelector('#evidenceStage .source-canvas');
  await p.evaluate(()=>document.fonts.ready);
  const v=await p.evaluate(()=>{
    const host=document.querySelector('#evidenceStage'), doc=host.firstElementChild, page=doc.ownerPage;
    const row=page.current==null?null:s.records[page.n].materials[page.current].role;
    const tab=document.querySelector('#appMobViews [aria-pressed=true]')?.dataset.mview;
    const small=[];
    if (innerWidth<=780) for (const el of doc.querySelectorAll('button,input,select,summary')) {
      const r=el.getBoundingClientRect();
      if (r.width>0 && r.height>0 && !el.disabled && Math.min(r.width,r.height)<43.5)
        small.push([el.id||el.className,r.width,r.height]);
    }
    return {title:doc.querySelector('h1').textContent,group:page.tab,row,tab,small,
      scrollWidth:doc.scrollWidth,clientWidth:doc.clientWidth,zero:doc.innerText.includes('成功，零命中'),
      channel:doc.querySelector('[data-group][aria-pressed=true]')?.dataset.group,
      mainHeight:doc.querySelector('.sc-scroll')?.clientHeight};
  });
  assert.equal(v.title,({list:'关联资料',dataset:'数据集',method:'来源核对',detail:'来源核对'})[id]||'来源与依据',id);
  assert.equal(v.row,({dataset:'dataset',method:'method',detail:'dataset'})[id]||null,id);
  assert.equal(v.group,({zero:'web',web:'web',paper:'paper'})[id]||'data',id);
  if(['overview','paper','web','zero'].includes(id))assert.equal(v.channel,v.group);
  assert.equal(v.zero,id==='zero');
  if (width<=780) assert.equal(v.tab,'sources');
  assert.deepEqual(v.small,[],id+' touch');
  assert(v.scrollWidth<=v.clientWidth+1 && v.mainHeight>50,JSON.stringify(v));
  if(['dataset','detail','method'].includes(id)){
    await p.locator('#scReturn').click();
    assert.equal(await p.locator('#evidenceStage h1').innerText(),id==='dataset'?'关联资料':'来源与依据');
  }
  if(width<=780){
    await p.locator('#appMobViews [data-mview=left]').click();
    assert(await p.locator('#evidenceStage').isHidden());
    await p.locator('#appMobSrc').click();
    assert.equal(await p.locator('#appMobSrc').getAttribute('aria-pressed'),'true');
    await p.locator('#evBack').click();
    assert.equal(await p.locator('#appMobViews [aria-pressed=true]').innerText(),'对话');
  }
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
 try {
  for(const width of widths){
    const p=await browser.newPage({offline:true,hasTouch:width<=780,reducedMotion:'reduce',viewport:{width,height:width===390?844:900}});
    p.setDefaultTimeout(20000);
    p.on('pageerror',e=>errors.push(e.message));
    p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())});
    const open=async id=>p.goto(manual+'#'+id);
    if(width===1440){
      for(const [key,id] of [['resources','list'],['dataset','dataset'],['evidence','detail']]){
        await open('05A/'+key+'/2/1440');
        const link=p.locator('#rsRelated a[href*="open=sources"]');
        await link.click();
        assert.equal(p.url(),app+'?'+states[id].url.split('?')[1]);
        await inspect(p,id,width);
        console.log('PASS 05A',key);
      }
      await open('08');
      await p.locator('article[data-id="08"] a').first().click();
      await p.waitForFunction(()=>window.OEDataEarth?.adapter?.fullReady);
      assert.equal(p.url(),app+'?de=mangkhut');
      assert.equal(await p.evaluate(()=>OEDataEarth.getDebugState().visCount),5);
      console.log('PASS 08 DataEarth');
    }
    for(const [id,st] of Object.entries(states)){
      await open('09');
      const gallery=p.locator('#sourceExamples');
      await gallery.getByRole('button',{name:st.name,exact:true}).click();
      await gallery.locator('a.shot:visible').click();
      assert.equal(p.url(),app+'?'+st.url.split('?')[1]);
      await inspect(p,id,width);console.log('PASS 09',width,id);
      await p.goto(single+'?'+st.url.split('?')[1]);
      await inspect(p,id,width);console.log('PASS single',width,id);
    }
    await p.close();
  }
  assert.deepEqual(errors,[]);
  console.log('PASS 36 source and globe routes');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
