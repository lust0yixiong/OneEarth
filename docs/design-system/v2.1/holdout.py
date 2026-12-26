from pathlib import Path
import zipfile,re,os,json,hashlib,collections
from bs4 import BeautifulSoup
from markdown_it import MarkdownIt
import sys
z=zipfile.ZipFile(sys.argv[1])
a=Path(__file__).resolve().parent/'preview'/'v20'
previous=set(['558', '539', '570', '589', '1176', '1094', '916', '654', '244', '427', '20', '482', '1389', '1361', '1404', '1377', '605', '609', '632', '629'])
d=json.loads((a/'cases-v20.js').read_text().split(' = ',1)[1].strip()[:-1])
groups=collections.defaultdict(list)
for n in z.namelist():
 if not re.search(r'/\d+\.md$',n):continue
 i=n.split('/')[-1][:-3]
 if i in d or i in previous:continue
 s=z.read(n).decode().replace('\r','')
 groups[re.search('类型: (.*)',s)[1]].append((i,s))
test={};md=MarkdownIt('commonmark',{'html':False}).enable('table')
for k,l in groups.items():
 key=lambda p:hashlib.sha256(('oeV20-5/'+p[0]).encode()).hexdigest()
 for i,s in sorted(l,key=key)[:4]:
  body=s.partition('## 回答')[2].strip()
  failed='- 状态: 失败' in s
  if failed:body=''
  if "## " in body and body.startswith(("I'll research","我先确认")):body=body[body.index('## '):]
  doc=BeautifulSoup(md.render(body),'html.parser')
  for u in doc.find_all('a'):
   if not u.get('href','').startswith(('https://','http://')):u.unwrap()
  for img in doc.find_all('img'):img.decompose()
  for tb in doc.find_all('table'):tb.wrap(doc.new_tag('div',attrs={'class':'rc-raw'}))
  print(k,i,len(body),len(doc.select('table')))
  test[i]=dict(id=i,q=s.splitlines()[0].split('. ',1)[1],family=k,label='检验 '+i,title='回答复核',time=re.search('耗时: (.*)',s)[1],scope='留出样本',period='结构验证',answer='',body=str(doc),steps=['请求未完成' if failed else '检查原答'],rows=[],type='interrupt' if failed else 'read',geo=None,extra=True)
Path(sys.argv[2]).write_text(json.dumps(test,ensure_ascii=False))

