const {JSDOM}=require('jsdom'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'preview'),read=n=>fs.readFileSync(path.join(root,n),'utf8');
const m=JSON.parse(read('V20.json')),dom=new JSDOM(read('index.html'),{runScripts:'outside-only'});
const w=dom.window,d=w.document,sel=d.querySelector('#rc-examples'),frame=d.querySelector('#v20StageFrame');
let command;
frame.contentWindow.postMessage=msg=>command=msg.oeAct;
w.eval(read('v20/manual-fusion.js'));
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
assert.equal(m.version,'2.0.0');
for(const key of ['version','display','status','frozenOn','baselineScope','baselineEstablished','baseRelease','independentGatesCertified'])assert.equal(release[key],m[key],key);
for(const key of ['version','display','status'])assert.equal(tokens[key],m[key],key);
assert.equal(m.baselineEstablished,true);assert.equal(m.status,'frozen');
assert.equal(m.independentGatesCertified,false);
assert.deepEqual(Object.keys(m.cases).sort(),release.cases.slice().sort());
assert.equal(new Set(m.components.objects).size,7);
assert(!m.components.objects.includes(m.components.inline));
assert.deepEqual(m.components.objects.concat(m.components.inline),JSON.parse(read(m.components.legacyResearchIndex)).components.map(c=>c.name));
for(const f of ['app.html','v20/index.html','v20/components.html','../OneEarth-V2.0.html','index.html']){
 const html=read(f),header=html.split('</head>')[0];
 assert(header.includes('name="oneearth-release" content="'+m.version+'"'),f);
 assert(/<title>[^<]*V2\.0/.test(header),f);
 assert(!/V2\.0 RC-|桌面基线候选|尚未定版|2\.0\.0-rc\./.test(html),f);
}
assert(read('v20/manual-fusion.css').includes('V2.0 正式基线'));
for(const el of d.querySelectorAll('[href],[src]')){
 const u=el.getAttribute('href')||el.getAttribute('src');
 if(!u||u.startsWith('#')||u.match(/^(https?:|data:)/))continue;
 assert(fs.existsSync(path.join(root,decodeURI(u.split(/[?#]/)[0]))),u)
}
sel.value='1414';sel.dispatchEvent(new w.Event('change'));w.dispatchEvent(new w.MessageEvent('message',{source:frame.contentWindow,data:{oeNarrow:'1414'}}));assert(d.querySelector('#v20StageState').textContent.includes('独立窗口'));
const css=read('v20/app.css'),app=read('v20/app.js'),page=read('index.html'),l=m.layout;
assert(css.includes('--app-split:'+l.defaultSplit+'%')&&app.includes('splitPct: '+l.defaultSplit)&&page.includes('占 '+l.defaultSplit+'%'));
assert(css.includes('min-width:'+l.minDesktop+'px')&&page.includes(l.minDesktop+' px')&&app.includes('max-width: '+(l.minDesktop-1)+'px'));
assert(css.includes('width:min('+l.readingMax+'px')&&page.includes(l.readingMax+' px'));
assert(app.includes('Math.min('+l.splitBounds[1]+', Math.max('+l.splitBounds[0]));
w.close();console.log('PASS · manual selector, 78 matching full-page links, release and component counts');

