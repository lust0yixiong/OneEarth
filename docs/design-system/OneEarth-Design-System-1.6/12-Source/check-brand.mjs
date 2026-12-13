import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=f=>fs.readFileSync(path.join(root,f)), master=read('kit/OneEarth.png');
for(const page of ['index.html','首页.html','工作台.html','Compare.html','Typography.html']){
 const img=read(page).toString().match(/<img [^>]*src="data:image\/png;base64,([^"]+)"/);
 if(!img||!master.equals(Buffer.from(img[1],'base64')))throw new Error(page);
}
if(!master.equals(read('02-Brand-Assets/02-Lockups/PNG/OneEarth-lockup-light-transparent@1x.png')))throw new Error('PNG');
const vars=JSON.parse(read('kit/tokens.json'));
if(!read('kit/tokens.json').equals(read('03-Design-Tokens/oneearth-a02.tokens.json')))throw new Error('tokens');
for(const [mode,stroke] of Object.entries(vars.brand.stroke)){
 const data=read('kit/Brand/'+mode+'-transparent.svg').toString();
 if(!data.includes(stroke)||!data.includes('viewBox="0 0 852.75 244"'))throw new Error(mode);
}
console.log('OneEarth V'+vars.version+' OK');
import assert from 'node:assert/strict';
import {lockupMetrics,symbolPaint} from './brand-colors.mjs';
const base='02-Brand-Assets/';
assert.equal(vars.version,'1.6');
const {H,symbolHeight,gap}=lockupMetrics(vars,852.75);
assert.equal(symbolHeight,2*H);
assert.equal(gap,.28*H);
for(const mode of ['light','dark','reverse']){
 const file=mode+'-transparent.svg', svg=read('kit/Brand/'+file);
 assert(svg.equals(read(base+'02-Lockups/SVG/OneEarth-lockup-'+file)));
 const xml=svg.toString();
 assert(!xml.includes('<image'));
 assert.equal(xml.match(/<circle /g).length,5);
 if(mode!=='reverse'){
  const {fills,dots}=symbolPaint(vars,mode);
  assert.equal(dots.length,5);
  assert.equal(Object.keys(fills).length,5);
  for(const paint of Object.values(fills))for(const [,hex] of paint.stops)assert(xml.includes(hex));
  for(const c of dots)assert(xml.includes(c));
 }
}
console.log('A + T0 · 2:1 · 0.28H');
