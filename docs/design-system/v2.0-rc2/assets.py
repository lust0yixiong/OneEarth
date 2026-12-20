"""Build RC-2 from a read-only delivery plus raw evidence. Output to a fresh directory."""
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from base64 import b64encode
from io import BytesIO
import json, re, sys
base, shots, out = map(Path, sys.argv[1:])
out.mkdir(parents=True,exist_ok=False)
def sha(b): return sha256(b).hexdigest()
def dump(x): return (json.dumps(x,ensure_ascii=False,indent=2)+'\n').encode()
def sums(d): return ''.join(sha(d[k])+'  '+k+'\n' for k in sorted(d) if k!=F).encode()
def once(t,a,b):
    assert t.count(a)==1,a[:50]
    return t.replace(a,b)
def uri(b,kind='image/png'): return 'data:'+kind+';base64,'+b64encode(b).decode()
def archive(d):
    stream=BytesIO()
    with ZipFile(stream,'w') as z:
        for n,b in sorted(d.items()):
            z.writestr(ZipInfo(n,(2026,12,20,0,0,0)),b,compress_type=ZIP_DEFLATED,compresslevel=9)
    return stream.getvalue()
A,B,U='OneEarth-V2.0-A.zip','OneEarth-V2.0-B.zip','OneEarth-V2.0-设计资产统一稿.html'
I,J,H,C,F,T='index.html','来源映射.json','来源映射.html','catalog.json','SHA256SUMS','使用说明.txt'
src={p.name:p.read_bytes() for p in base.iterdir() if p.is_file()}
assert sha(src[U])=='06a6e84daaec683ea8321606748c800fc070c85c71014d7d236aef0f9355877f' and src[F]==sums(src)
files={}
for k in [A,B]:
    with ZipFile(BytesIO(src[k])) as z:
        assert z.testzip() is None and not set(z.namelist())&set(files)
        bfiles=set(z.namelist())
        files.update({n:z.read(n) for n in bfiles})
assert files[F]==sums(files) and src[C]==files[C]
v='OneEarth V2.0 RC-2 桌面候选'
notes={
'table':'B09 · 西北太平洋核对表沿用 05A.2 的标题、收展、画布与返回入口。分类和原行勾选随对象保留。没有数值读数时不显示固定读数操作。',
'c07':'多字段资料表按资料标识展示产品、变量、版本、覆盖和核验状态，可按分类筛选并定位地图。以下为设计规则。B04 跨筛选全选和导出仍待接入，未验收。',
'workspace':'B10 · 任务没有空间对象时，对话居中，正文不超过 740 px。隐藏地球、地图工具与状态和分隔条。关闭画布回到原任务。切回空间任务恢复 GeoView。',
'cases':'B10 · 模型评估保留指标、样本组和依据，资料清点保留选行，不显示时间与播放。标有 RC-2 的图来自桌面融合稿，其余为沿用参考。'}
screens={'table':[('nwp-compact','缩略 · 现场航次 4 项'),('nwp-filter','展开 · 多字段核对与定位'),('nwp-canvas','操作画布 · 保留筛选和勾选')],
         'cases':[('bench-after','模型评估 · 指标与样本组'),('audit-after','资料清点 · 可选行表')]}
catalog=json.loads(src[C]);old=json.loads(src[C])
for k,note in notes.items():
    catalog[k]['lead']+=' RC-2 候选 · '+note
    catalog[k]['revision']='V2.0 RC-2 candidate'
added={}
for k,rows in screens.items():
    for name,cap in rows:
        path='images/'+k+'/rc2-'+name+'.png'
        raw=(shots/('1024-direct-'+name+'.png')).read_bytes()
        assert raw[16:24]==bytes.fromhex('0000040000000300')
        files[path]=raw
        added[path]={'source':'1024-direct-'+name+'.png','sha256':sha(raw),'target':k,'caption':cap}
        catalog[k]['images'].append([path,'RC-2 · '+cap])
for k in screens:
    catalog[k]['images']=catalog[k]['images'][len(old[k]['images']):]+old[k]['images']
files[C]=dump(catalog)
def build(b,single):
    t=b.decode().replace('OneEarth V2.0',v)
    t=once(t,'<p class="intro">','<p class="intro">本次复核 B09、B10。首屏沿用 Nano 提示、关于入口和原动效。既有图例仅作参考。')
    for k in notes:t=once(t,old[k]['lead'],catalog[k]['lead'])
    for k in screens:
        start=t.index('<div class="grid">',t.index('<article id="'+k+'">'))+len('<div class="grid">')
        figs=''
        for name,cap in catalog[k]['images'][:len(screens[k])]:
            u=uri(files[name]) if single else name
            attr='data-original' if single else f'href="{name}"'
            figs+=f'<figure data-file="{name}"><button aria-label="放大 {cap}"><img style="aspect-ratio:1024/768" src="{u}" loading="lazy" alt="{cap}"></button><figcaption>{cap}<a {attr} download="{Path(name).name}">原图 ↓</a></figcaption></figure>'
        t=t[:start]+figs+t[start:]
    if single:
        # Reuse the existing original-image action and the same PNG bytes only once.
        assert 'figure a[data-original]' in t
        for path in ['images/home/landing.png','images/table/checked1440.png','images/table/rows1440.png','images/workspace/canvas.png','images/cases/bench.png','images/cases/audit.png']:
            t=once(t,'href="'+uri(files[path])+'" download=', 'data-original download=')
    return once(t,uri(src[C],'application/json'),uri(files[C],'application/json')).encode()
files[I]=build(files[I],False)
files[T]=(v+' · 仅供设计负责人复核。A、B 各自解压并合并到同一空文件夹，打开 index.html。\nB09、B10 新图在数据表和案例章节。B04 跨筛选导出未验收。以下为沿用稿及历史分包说明。\n\n').encode()+files[T]
files[F]=sums(files)
def name(k):return k.replace('OneEarth-V2.0-','OneEarth-V2.0-RC-2-')
result={name(U):build(src[U],True),name(A):archive({n:b for n,b in files.items() if n not in bfiles}),name(B):src[B],C:files[C]}
m=json.loads(src[J])
for n in [I,C,F,T]:
    m['files'][n]={'source':v+' · '+n,'sha256':sha(files[n])}
for n,a in added.items():m['files'][n]={'source':v+' · '+a['source'],'sha256':a['sha256']}
assert set(m['files'])==set(files)
assert all(sha(files[n])==e['sha256'] for n,e in m['files'].items())
for n,data in src.items():
    if not n.endswith('.html') or n==U:continue
    t=data.decode().replace(U,name(U)).replace('OneEarth V2.0',v).replace('本轮只调整 C08 的归属。','沿用 GeoView 图例归属。')
    if v not in t:t=t.replace('<title>','<title>'+v+' · ').replace('<h1>','<h1>'+v+' · ')
    if n==H or n.startswith('数据表-'):
        t=once(t,'</h1>',f'</h1><p><a href="{name(U)}#table">B09 · 核对表三态</a>　<a href="{name(U)}#cases">B10 · 无空间任务</a>　跨筛选全选与导出仍待接入。原图沿用原编号。</p>')
    if n==H:
        rows=''
        for i,(file,a) in enumerate(added.items(),1):
            rows+=f'<tr><td>RC2-{i:02d}　{a["caption"]}</td><td><a href="{name(U)}#{a["target"]}">{file}</a></td><td>桌面融合稿 · 1024 × 768 · {a["source"]}</td></tr>'
        key='<tr><td>科学图例与配色'
        t=once(t,key,rows+key)
    result[n]=t.encode()
m['rc2_revision']={'version':v,'base_sha256':sha(src[U]),'status':'design-owner-review-only','historical':'index 与此前 revision 均为原记录。当前包内清单见 files，新增实图见 screens。','scope':notes,'screens':added,'outputs':{k:sha(b) for k,b in result.items()}}
result[J]=dump(m);result[F]=sums(result)
for k,b in result.items():
    print(k,len(b))
    assert len(b)<49000000
    (out/k).write_bytes(b)
