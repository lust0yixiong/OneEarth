"""验证独立复测记录。用法见通用性审查.md。"""
from pathlib import Path
import csv,json,hashlib,sys
root=Path(__file__).resolve().parent
ids=[f'G{i:02}' for i in range(1,9)]
def require(condition,msg):
 if not condition:raise ValueError(msg)
def verify():
 spec=json.loads((root/'gate.json').read_text(encoding='utf-8'))
 require(spec['required'] and [r['id'] for r in spec['checks']]==ids,'缺少必验项或编号重复')
 blocked=[]
 if len(sys.argv)==1:
  for item in spec['checks']:
   require(item['artifacts'] and item['actual'] and all((root.parent/p).is_file() for p in item['artifacts']),item['id']+' 缺少实测或证据')
   if item['status']!='通过':blocked.append(item['id'])
  require((spec['verdict']=='通过')==(not blocked),'汇总结论与分项不符')
 else:
  require(len(sys.argv)==3,'请同时指定复测 CSV 和被测压缩包')
  report,package=map(Path,sys.argv[1:])
  sha=hashlib.sha256(package.read_bytes()).hexdigest()
  with report.open(encoding='utf-8-sig',newline='') as f: rows=list(csv.DictReader(f))
  require(sorted(r['编号'] for r in rows)==ids,'必须逐项填写 G01–G08 且不重复')
  require(len({r['候选版本'] for r in rows})==1,'版本混用')
  for r in rows:
   uid=r['编号']
   ref=next(c for c in spec['checks'] if c['id']==uid)
   require(r['验收项']==ref['name'] and r['通过条件']==ref['expected'],uid+' 与本版规则不符')
   if r['结论']!='通过':blocked.append(uid);continue
   require(r['包 SHA-256'].strip().lower()==sha,uid+' 被测包不一致')
   require(all((r[k] or '').strip() for k in ('候选版本','复核人','配置与能力差异','内核与容器尺寸','复现步骤','实际表现','证据路径')),uid+' 记录不完整')
   file=report.parent/r['证据路径']
   require(file.is_file() and file.stat().st_size>0,uid+' 证据缺失')
 if blocked:
  print('通用性未通过，需复验 '+'、'.join(blocked));return 1
 print('通用性记录齐全且全部标为通过，证据内容仍须独立复核。');return 0
try:sys.exit(verify())
except (OSError,ValueError,KeyError,TypeError,csv.Error) as e:
 print('无法判定通过。',e);sys.exit(2)
