// Verify both distributions after extracting A and B into one empty directory.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url'),{chromium}=require('playwright-core');
const [delivery,pack,app]=process.argv.slice(2);
const file=(d,n)=>pathToFileURL(path.resolve(d,n)).href;
const catalog=JSON.parse(fs.readFileSync(path.join(delivery,'catalog.json')));
assert.equal(Object.keys(catalog).length,51);assert(!catalog.c05);assert.equal(catalog.c08.owner,'GeoView');
assert.equal(catalog.c06.parent,'chart');assert.equal(catalog.c07.parent,'table');
const standalone=fs.readdirSync(delivery).find(x=>x.endsWith('统一稿.html'));
(async()=>{
const b=await chromium.launch({channel:'chrome'});
try{
const p=await b.newPage({offline:true,reducedMotion:'reduce'}),errors=[];
p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(5000);
for(const [width,height] of [[1024,768],[1440,900]]){
  await p.setViewportSize({width,height});
  for(const entry of [file(pack,'index.html'),file(delivery,standalone)]){
    await p.goto(entry+'#table');
    assert.deepEqual(await p.locator('nav a').evaluateAll(xs=>xs.map(a=>a.hash.slice(1))),Object.keys(catalog));
    assert.equal(await p.locator('article').count(),49);
    assert.equal(await p.locator('figure[data-file]').count(),124);
    const check=await p.evaluate(async()=>{
      let broken=[];
      for(let f of document.querySelectorAll('figure[data-file]')){
        let im=f.querySelector('img'),a=f.querySelector('a[download]');
        im.loading='eager';
        try{await im.decode()}catch{broken.push(f.dataset.file)}
        if(!a?.href)broken.push(f.dataset.file+' download');
      }
      return broken;
    });
    assert.deepEqual(check,[]);
    assert.equal(await p.locator('article#table #c07').count(),1);
    for(const id of ['table','cases']){
      const figs=p.locator('#'+id+' figure[data-file*="/rc2-"]');
      assert.equal(await figs.count(),id==='table'?3:2);
      for(let i=0;i<await figs.count();i++){
        const f=figs.nth(i);
        await f.locator('button').click();await p.locator('dialog[open]').waitFor();
        assert.equal(await p.locator('dialog[open] img').getAttribute('src'),await f.locator('img').evaluate(e=>e.src));
        await p.keyboard.press('Escape');
      }
    }
    console.log(width,path.basename(entry),'49 chapters, 124 figures, 5 RC-2 previews');
  }
  await p.goto(file(app,'index.html')+'#00');await p.waitForFunction(()=>document.querySelector('#v20StageFrame'));
  if(width===1024){await p.click('#menu');assert(await p.locator('nav').isVisible())}
  for(const [chapter,ids] of [['05A',['nwp']],['06',['bench','audit']]]){
    await p.goto(file(app,'index.html')+'#'+chapter);
    for(const id of ids)assert(await p.locator('article[data-id="'+chapter+'"] a[href="app.html?task='+id+'"]').isVisible());
  }
  await p.goto(file(app,'app.html'));assert.match(await p.getAttribute('#askInput','placeholder'),/Nano/);
  await p.click('#appAbout');await p.click('#aboutClose');
  await p.fill('#askInput','杭州');await p.press('#askInput','Enter');
  await p.waitForFunction(()=>OEApp.state.taskId==='catalog'&&OEApp.state.directory.items.length===15);
  await p.click('#replay');assert(await p.locator('#atlas').isVisible());
  console.log(width,'manual, Nano, about, catalogue and logo');
}
assert.deepEqual(errors,[]);
}finally{await b.close()}
})().catch(e=>{console.error(e.message.slice(0,220),e.stack?.split('\n').slice(-3));process.exitCode=1});
