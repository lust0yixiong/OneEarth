// CSS contract and calculated bounds. This does not render a browser frame.
const fs=require('fs'),assert=require('assert/strict'),path=require('path');
const read=f=>fs.readFileSync(path.join(__dirname,'preview',f),'utf8');
const css=read('core/app.css'),l=JSON.parse(read('design-system.json')).layout;
assert.equal(l.landingHeroGap, 37);
assert(css.includes('.app-hero-slot{margin-top:37px'));
assert(css.includes('--landing-max:clamp('+l.landingMinCap+'px,'+l.landingHeightFactor*100+'svh,'+l.landingMax+'px)'));
assert(css.includes('max-width:var(--landing-max);margin-inline:auto'));
assert(css.includes('body[data-stage="landing"] .app-main,\n  body[data-stage="landing"] .app-top'));
assert(css.includes('grid-template-columns:minmax(0,.81fr) minmax(0,1fr)'));
assert(css.includes('body[data-fused][data-stage="study"] .app-main{display:block;padding:0}'));
assert(css.includes('body[data-stage="landing"] .app-hero{width:100%;margin-inline:auto}'));
const clamp=(a,n,b)=>Math.max(a,Math.min(n,b));
for(const [w,h] of [[781,620],[1024,768],[1280,800],[1440,900],[1920,800],[2048,965],[2560,1080],[3440,720],[3840,2160]]){
 const frame=Math.min(w,clamp(l.landingMinCap,l.landingHeightFactor*h,l.landingMax));
 const side=(w-frame)/2, pad=clamp(18,w*.048,64),gap=clamp(14,w*.025,36);
 const right=(frame-2*pad-gap)/1.81,left=right*.81;
 const inputWidth=Math.min(520,left)-clamp(8,w*.022,32);
 const textLeft=side+pad+(left-Math.min(520,left))/2+clamp(8,w*.022,32);
 const globe=Math.min(right,h*.79,w*.53,744)*.962;
 const cx=w-side-pad-right/2;
 const middle=cx-globe/2-textLeft-inputWidth;
 assert(inputWidth>=10*clamp(28,w*.0302,44));
 assert(middle>0&&middle<225);
 assert(cx+globe/2<w-side&&globe<=h-76);
 if(w===2048)assert.equal(side,304);
 console.log('geometry',w,h,'frame',frame,'margin',side,'gap',Math.round(middle));
}
