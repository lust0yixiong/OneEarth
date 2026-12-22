"""Bundle the workbench scripts, typography and local map assets. No service required."""
from pathlib import Path
import re,base64
folder=Path(__file__).resolve().parent
root=folder/'preview'
def uri(p):
 mime={'.svg':'image/svg+xml','.ico':'image/x-icon','.woff2':'font/woff2'}[p.suffix]
 return 'data:'+mime+';base64,'+base64.b64encode(p.read_bytes()).decode()
def css(p):
 s=p.read_text()
 s=re.sub(r'@import\s+"([^"]+)";',lambda m:css(p.parent/m[1]),s)
 return re.sub(r'url\((Fonts/[^)]+)\)',lambda m:'url('+uri(p.parent/m[1])+')',s)
def js(m):
 p=root/m[1];s=p.read_text()
 if p.name=='app.js':
  s=s.replace("get('task');","get('task')||(!location.search?'1414':null);")
 return '<script>'+re.sub('</script',lambda _:'<\\/script',s,flags=re.I)+'</script>'
html=(root/'app.html').read_text()
html=re.sub('<link rel="stylesheet" href="([^"]+)">',lambda m:'<style>'+css(root/m[1])+'</style>',html)
html=re.sub(r'<script src="([^"]+)"></script>',js,html)
for f in ['assets/light-transparent.svg','assets/OneEarth.ico']:html=html.replace(f,uri(root/f))
html=html.replace('href="index.html" target="_top" id="appManualLink" title="设计系统手册"','href="?task=1414" id="appManualLink" title="返回研究样例"')
assert '<script src=' not in html and '@import "' not in html
(folder/'OneEarth-V2.0.html').write_text(html)

