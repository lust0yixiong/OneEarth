const {JSDOM}=require('jsdom'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'preview'),read=n=>fs.readFileSync(path.join(root,n),'utf8');
const m=JSON.parse(read('design-system.json')),dom=new JSDOM(read('index.html'),{runScripts:'outside-only'});
// Pre-parse raw duplicate JSON key check across all core manifests (P0-8)
function assertNoDuplicateJsonKeys(filePath){
 const src=fs.readFileSync(filePath,'utf8');
 let i=0,n=src.length;
 const skip=()=>{while(i<n&&/\s/.test(src[i]))i++};
 const readStr=()=>{
  assert.equal(src[i],'"',filePath);let s='';i++;
  while(i<n&&src[i]!=='"'){if(src[i]==='\\'){s+=src[i]+src[i+1];i+=2}else s+=src[i++]}
  assert.equal(src[i],'"',filePath);i++;return JSON.parse('"'+s+'"');
 };
 const walk=()=>{
  skip();
  if(src[i]==='{'){
   i++;const seen=new Set();skip();
   if(src[i]==='}'){i++;return}
   while(i<n){
    skip();const k=readStr();assert(!seen.has(k),`Duplicate JSON key "${k}" in ${filePath}`);seen.add(k);
    skip();assert.equal(src[i],':',filePath);i++;walk();skip();
    if(src[i]===','){i++;continue}
    assert.equal(src[i],'}',filePath);i++;return;
   }
  }else if(src[i]==='['){
   i++;skip();if(src[i]===']'){i++;return}
   while(i<n){walk();skip();if(src[i]===','){i++;continue}assert.equal(src[i],']',filePath);i++;return;}
  }else if(src[i]==='"'){readStr()}
  else{while(i<n&&!/[\s,}\]]/.test(src[i]))i++}
 };
 walk();
}
for(const jf of ['../version.json','design-system.json','kit/role-tokens.json','kit/research.json','kit/components.json','kit/discovery.json','kit/tokens.json','kit/palette-tokens.json','kit/evidence-canvas.json','kit/map-options.json','dataearth/earthnano-snapshot.meta.json']){
 assertNoDuplicateJsonKeys(path.join(root,jf));
}
const researchJson=JSON.parse(read('kit/research.json'));
const dtComp=researchJson.components.find(c=>c.name==='DataTable');
const rlComp=researchJson.components.find(c=>c.name==='ResourceList');
assert(dtComp.variants.some(v=>v.key==='comparison-geo'),'kit/research.json missing DataTable comparison-geo variant');
assert(rlComp.variants.some(v=>v.key==='by-question'),'kit/research.json missing ResourceList by-question variant');
assert(rlComp.variants.some(v=>v.key==='discovery'),'kit/research.json missing ResourceList discovery variant');
const catalogRaw=read('research/catalog.js').trim().replace(/^const RESEARCH=/,'').replace(/;$/,'');
assert.deepEqual(JSON.parse(catalogRaw),researchJson,'preview/research/catalog.js out of sync with kit/research.json');
const w=dom.window,d=w.document,sel=d.querySelector('#rc-examples'),frame=d.querySelector('#v20StageFrame');
let command;
frame.contentWindow.postMessage=msg=>command=msg.oeAct;
w.eval(read('core/manual-fusion.js'));
assert.equal(sel.options.length-1,78);
for(const id of Object.keys(m.cases)){
 sel.value=id;sel.dispatchEvent(new w.Event('change'));
 assert.equal(command,id);
 assert(d.querySelector('#v20StageState').textContent.includes('正在打开'));
 w.dispatchEvent(new w.MessageEvent('message',{source:frame.contentWindow,data:{oeResearchReady:id}}));
 assert.equal(d.querySelector('#v20StageFull').getAttribute('href'),m.entrypoints[id]);
 assert(d.querySelector('#v20StageState').textContent.includes(m.cases[id]))
}
assert.equal(d.querySelector('[name="oneearth-release"]').content,m.version);
assert.equal(m.components.totalCommon,14);assert.equal(m.components.researchObjects,7);
const release=JSON.parse(read('../version.json')), tokens=JSON.parse(read(m.tokens));
assert.equal(m.version,release.version);
assert.equal(researchJson.version,release.version);
for(const kf of ['kit/components.json','kit/discovery.json','kit/tokens.json','kit/palette-tokens.json','kit/evidence-canvas.json','kit/map-options.json']){
 assert.equal(JSON.parse(read(kf)).version,release.version,kf);
}
const compJson=JSON.parse(read('kit/components.json'));
assert.equal(compJson.catalogCount,14,'components.json catalogCount must be 14');
assert.equal(compJson.selectorEntryCount,18,'components.json selectorEntryCount must be 18');
assert.equal(compJson.catalogMapping?.common14?.length,14,'components.json catalogMapping.common14 must list 14 common components');
assert.equal(tokens.breakpoints?.primary?.split?.query,'(max-width: 780px)','role-tokens.json split breakpoint must match minDesktop=781 (max-width: 780px)');
for(const key of ['version','display','status','frozenOn','baselineScope','baselineEstablished','baseRelease','independentGatesCertified'])assert.equal(release[key],m[key],key);
for(const key of ['version','display','status'])assert.equal(tokens[key],m[key],key);
assert.equal(m.baselineEstablished,true);assert.equal(m.status,'frozen');
assert.equal(m.version,'2.1.0');assert.equal(m.frozenOn,'2026-12-26');
assert.equal(release.supersedes,'2.0.0');
assert.equal(m.dataEarth.storageNamespace,'oneearth/v2.1/');
assert.equal(m.independentGatesCertified,false);
assert.deepEqual(Object.keys(m.cases).sort(),release.cases.slice().sort());
assert.equal(new Set(m.components.objects).size,7);
assert(!m.components.objects.includes(m.components.inline));
assert.deepEqual(m.components.objects.concat(m.components.inline),researchJson.components.map(c=>c.name));
for(const f of ['app.html','../OneEarth-V2.1.html','index.html']){
 const html=read(f),header=html.split('</head>')[0];
 assert(header.includes('name="oneearth-release" content="'+m.version+'"'),f);
 assert(/<title>[^<]*V2\.1/.test(header),f);
}
const manualHtml=read('index.html');
assert(!/V2[.]1[- ]RC|增量候选|当前为候选版|尚未正式定版|2[.]1[.]0-rc/i.test(manualHtml));
assert(manualHtml.includes('正式基线'));
assert.equal(d.querySelectorAll('article[data-id] header').length,16);

assert(!manualHtml.includes('V2.0 正式基线'),'index.html still contains legacy "V2.0 正式基线" header');
assert(!manualHtml.includes("' · OneEarth V2.0'"),'index.html still rewrites document.title to OneEarth V2.0');
assert(!read('research/guide.js').includes('OneEarth V2.0'),'research/guide.js still hardcodes OneEarth V2.0 title');
assert(!read('内部审阅说明.txt').includes('V2.0 桌面设计正式基线'),'内部审阅说明.txt still declares V2.0 baseline');
assert(!fs.existsSync(path.join(root,'home.html'))&&!fs.existsSync(path.join(root,'workspace.html')),'Orphan split pages must be removed');
assert(!fs.existsSync(path.join(root,'v20'))&&!fs.existsSync(path.join(root,'v21')),'Versioned preview/v20 and preview/v21 directories must not exist');
assert(read('core/manual-fusion.css').includes('V2.1'));
for(const el of d.querySelectorAll('[href],[src]')){
 const u=el.getAttribute('href')||el.getAttribute('src');
 if(!u||u.startsWith('#')||u.match(/^(https?:|data:)/))continue;
 assert(fs.existsSync(path.join(root,decodeURI(u.split(/[?#]/)[0]))),u)
}
sel.value='1414';sel.dispatchEvent(new w.Event('change'));w.dispatchEvent(new w.MessageEvent('message',{source:frame.contentWindow,data:{oeNarrow:'1414'}}));assert(d.querySelector('#v20StageState').textContent.includes('独立窗口'));
const css=read('core/app.css'),app=read('core/app.js'),page=read('index.html'),l=m.layout;
assert(css.includes('--app-split:'+l.defaultSplit+'%')&&app.includes('splitPct: '+l.defaultSplit)&&page.includes('占 '+l.defaultSplit+'%'));
assert(css.includes('min-width:'+l.minDesktop+'px')&&page.includes(l.minDesktop+' px')&&app.includes('max-width: '+(l.minDesktop-1)+'px'));
assert(css.includes('width:min('+l.readingMax+'px')&&page.includes(l.readingMax+' px'));
assert(app.includes('Math.min('+l.splitBounds[1]+', Math.max('+l.splitBounds[0]));
// Verify the targets, not just the existence of an older HTML file.
const evidence = JSON.parse(read('kit/evidence-canvas.json'));
const historicalMap = JSON.parse(read('kit/map-options.json'));
const discovery = JSON.parse(read('kit/discovery.json'));
assert.equal(m.components.selectorIndex, 'kit/components.json');
assert.equal(m.components.researchIndex, 'kit/research.json');
const embeddedParts=manualHtml.split('const partsData=')[1].split('\n')[0].trim().replace(/;$/,'');
assert.deepEqual(JSON.parse(embeddedParts),compJson.components,'Manual and Kit selectors differ');
assert.equal(compJson.components.find(c=>c.selector==='.oe-geo-tools').variants.length,5);
const sources = 'app.html?task=rain&open=sources';
const targets = {overview:'',list:'&mode=list',dataset:'&mode=dataset',detail:'&mode=detail',
 method:'&mode=method',paper:'&tab=paper',web:'&tab=web',zero:'&receipt=zero'};
assert.equal(evidence.workbench,sources);
assert.deepEqual(evidence.scripts,['core/evidence-host.js','kit/evidence-canvas.js','core/app.js']);
for(const [key,suffix] of Object.entries(targets)){
 const url=sources+suffix;
 assert.equal(evidence.states[key].url,url);
 const shot=d.querySelector('#sourceExamples [data-example="'+key+'"]');
 assert.equal(shot.getAttribute('href'),url);
 assert.equal(shot.querySelector('img').getAttribute('src'),evidence.states[key].image);
 assert(fs.existsSync(path.join(root,shot.querySelector('source').getAttribute('srcset'))));
}
for(const [key,state] of Object.entries({resources:'list',dataset:'dataset',evidence:'detail'})){
 const c=researchJson.components.find(c=>c.key===key);
 assert.equal(c.compositionLinks.sourceCanvas,sources+targets[state]);
 assert([...d.querySelectorAll('#sourceObjectLinks a')].some(a=>a.getAttribute('href')===c.compositionLinks.sourceCanvas));
}
for(const key of ['Conversation','GeoView'])assert.equal(compJson.viewStatus[key].preview,'app.html?task=rain');
const currentMap='app.html?de=mangkhut';
assert.equal(compJson.mapOptions.entry,currentMap);
assert.equal(historicalMap.status,'historical-example');
assert.equal(historicalMap.currentEntry,currentMap);
assert.equal(d.querySelector('article[data-id="08"] a').getAttribute('href'),currentMap);
assert.equal(discovery.workbenchBreakpoint,m.layout.minDesktop-1);
for(const a of d.querySelectorAll('article a[href]')){
 const link=a.getAttribute('href');
 if(!/^(study|map|composer)\.html/.test(link))continue;
 assert(a.closest('details')||a.textContent.includes('历史'),'Unlabelled historical link '+link);
 assert(!a.textContent.includes('当前工作台'),'Incorrect live label '+link);
}
console.log('PASS · 17 reference fields classified, source gallery and active map match the Kit');
w.close();console.log('PASS · manual selector, 78 matching full-page links, release and component counts');

