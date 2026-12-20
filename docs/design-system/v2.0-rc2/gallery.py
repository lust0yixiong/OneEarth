"""Create one offline comparison viewer using the exact browser PNGs."""
from pathlib import Path
from hashlib import sha256
import json,base64,sys
src,out=map(Path,sys.argv[1:])
r=json.loads((src/'results.json').read_text())
assert len(r['results'])==12
pictures={f.stem:'data:image/png;base64,'+base64.b64encode(f.read_bytes()).decode() for f in sorted(src.glob('*.png'))}
assert len(pictures)==86
html='''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>OneEarth V2.0 RC-2 · 桌面候选复核</title>
<style>
*{box-sizing:border-box}body{font:15px/1.65 system-ui,sans-serif;color:#304c63;background:#f5f9fb;margin:0}
main{max-width:1580px;padding:28px 4vw;margin:auto}h1{font-size:26px;line-height:1.3;margin:6px 0 12px;color:#133354}
small{color:#087376;font-weight:600}section,nav{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}
button,select{border:1px solid #cbdce6;background:white;color:#17425b;padding:7px 13px;border-radius:8px;font:inherit;cursor:pointer}
button[aria-pressed=true]{background:#087376;color:white;border-color:#087376}p{max-width:76em;margin:8px 0}
figure{margin:0;flex:1;min-width:0}img{display:block;width:100%;border-radius:10px;border:1px solid #dbe5eb;background:#fff}
figcaption{margin:0 0 5px;font-weight:600}a{color:#087376}footer{margin:18px 0;font-size:13px;color:#506779}
@media(max-width:820px){section{display:block}figure{margin-bottom:18px}}
</style>
<main><small>ONEEARTH　/　V2.0 RC-2　/　桌面候选</small>
<h1>核对表与非空间任务</h1>
<nav><select id="caseId" aria-label="案例"><option value="nwp">B09　西北太平洋</option><option value="bench">B10　模型评估</option><option value="audit">B10　资料清点</option></select>
<select id="widthId" aria-label="窗口"><option value="1440">1440 × 900</option><option value="1024">1024 × 768</option></select>
<select id="routeId" aria-label="入口"><option value="direct">直接输入</option><option value="guide">手册内嵌</option></select></nav>
<p id="focusText"></p><nav id="steps"></nav><section id="shotPanel"></section>
<p id="sourceText"></p>
<footer>仅供设计负责人复核 · 离线 Chrome VERSION · 减少动态效果 · 点击图片保存实截原图。B04 跨筛选全选与导出未验收。旧手册无资料清点页签，旧图由手册内输入进入。</footer></main>
<script>
const images=DATA,results=RECORDS;
const captions={pair:'同场景前后',before:'desktop-03',after:'RC-2 候选',filter:'现场航次 · 勾选',compact:'对话缩略',canvas:'操作画布',return:'原位返回',metric1:'响应时间',metric2:'得分差',source:'查看依据',spatial:'切回逐时降水',manual:'手册入口'};
function render(step='pair'){
const id=caseId.value,key=[widthId.value,routeId.value,id].join('-'),r=results.find(x=>x.key===key);
focusText.textContent=id==='nwp'?'查看同一张核对表如何从对话进入画布，再回到原行。现场航次筛选和勾选在切换中保留。':'无空间对象时正文居中，实测宽 740 px。核对依据与结果后，可从加号切回逐时降水。';
const current=['pair','before','after',...(id==='nwp'?['filter','compact']:id==='bench'?['metric1','metric2','source']:['source']),'canvas','return',...(id==='nwp'?[]:['spatial']),...(routeId.value==='guide'?['manual']:[])];
steps.replaceChildren(...current.map(k=>{const b=document.createElement('button');b.textContent=captions[k];b.setAttribute('aria-pressed',String(k===step));b.onclick=()=>render(k);return b}));
shotPanel.replaceChildren(...(step==='pair'?['before','after']:[step]).map(k=>{
const name=key+'-'+k,f=document.createElement('figure'),cap=document.createElement('figcaption'),a=document.createElement('a'),im=new Image;
cap.textContent=captions[k];im.alt=captions[k];a.download=name+'.png';a.href=im.src=images[name];a.append(im);f.append(cap,a);return f}));
sourceText.textContent=(routeId.value==='guide'?'内嵌工作台从 '+r.oldFrame.join(' × ')+' 到 '+r.newFrame.join(' × ')+'。':'')+(id==='nwp'?'返回实测对话滚动 '+r.returnPosition[0]+' px，表内 '+r.returnPosition[1]+' px。另在画布滚动后返回，资料标识为 '+r.anchor+'。':'切换任务前，关闭画布仍保留回答、条件和未发送草稿。');
}
document.querySelectorAll('select').forEach(el=>el.onchange=()=>render());render();
</script></html>'''
out.write_text(html.replace('VERSION',r['chrome']).replace('RECORDS',json.dumps(r['results'])).replace('DATA',json.dumps(pictures)))
assert out.stat().st_size<49000000
(src/'SHA256SUMS').write_text(''.join(sha256(f.read_bytes()).hexdigest()+'  '+f.name+'\n' for f in sorted(src.iterdir()) if f.name!='SHA256SUMS'))
