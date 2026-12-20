"""Apply only the RC-2 desktop host and manual patch in a new isolated directory."""
from pathlib import Path
from hashlib import sha256
from subprocess import run
from shutil import copytree
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
import json,sys
base,out=map(Path,sys.argv[1:])
patch=Path(__file__).resolve().with_name('desktop.patch')
def sha(p):return sha256(p.read_bytes()).hexdigest()
def files(p):return {f.relative_to(p).as_posix():sha(f) for f in sorted(p.rglob('*')) if f.is_file()}
assert sha(base/'app.html')=='b743e46833064b29ece9a02d021cef24600d4424401a55fc7ededa4f1d8ec426'
assert base.resolve() not in out.resolve().parents
out.mkdir(parents=True,exist_ok=False)
preview=out/'preview'
before=files(base)
copytree(base,preview)
run(['patch','-s','-p1','-i',str(patch)],cwd=preview,check=True)
# The original index packs entire chapters on single lines. Keep edits legible.
index=preview/'index.html'
html=index.read_text()
for change in reversed(json.loads(patch.with_name('manual.json').read_text())):
    start=change['offset']
    end=start+len(change['before'])
    assert html[start:end]==change['before']
    html=html[:start]+change['after']+html[end:]
index.write_text(html)
after=files(preview)
assert set(before)==set(after)
diff={n:{'previous':before[n],'rc2':h} for n,h in after.items() if h!=before[n]}
assert not any(n.startswith(('kit/','research/','landing/','history/')) for n in diff)
(out/'desktop-delta.json').write_text(json.dumps(diff,ensure_ascii=False,indent=2)+'\n')
(preview/'SHA256SUMS.rc2').write_text(''.join(after[n]+'  '+n+'\n' for n in sorted(after)))
groups={'1':{},'2':{},'3':{}}
for n in files(preview):
    k=n.split('/')[0]
    part='2' if k in ['research','composer','generality','evidence'] else '3' if k in ['rc4','v19','map','special','checks','history'] else '1'
    groups[part][n]=(preview/n).read_bytes()
for part,data in groups.items():
    p=out/('OneEarth-V2.0-RC-2-Desktop-'+part+'.zip')
    with ZipFile(p,'w') as z:
        for n,b in data.items():
            z.writestr(ZipInfo(n,(2026,12,20,0,0,0)),b,compress_type=ZIP_DEFLATED,compresslevel=9)
    with ZipFile(p) as z:
        assert z.testzip() is None and all(z.read(n)==b for n,b in data.items())
    print(p,p.stat().st_size)
    assert p.stat().st_size<49000000
