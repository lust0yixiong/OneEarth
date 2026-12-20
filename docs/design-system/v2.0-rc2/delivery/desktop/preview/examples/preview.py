from pathlib import Path
import json, re, itertools, math
root=Path(__file__).resolve().parents[1]
icons=json.loads((root/'kit/icons.json').read_text())
tasks=json.loads((root/'examples/tasks.json').read_text())
if not __debug__ or not tasks: raise ValueError('需要至少一个有效任务，请启用校验')
def validate(tasks):
    def key(k):return re.fullmatch('[a-z][A-Za-z0-9_-]*',k)
    ids=set()
    for t in tasks:
        assert t.get('results') and key(t['id']) and t['id'] not in ids
        ids.add(t['id'])
        keys=set(['add','confirm','selection','citation','detail','clarify','pair','review','editing','file'])
        choices={}
        for c in t['controls']:
            assert key(c['id']) and c['id'] not in keys and c['icon'] in icons
            keys.add(c['id'])
            assert c['type'] in ['sequence','choice']
            if c['type']=='choice':
                assert c['options'] and 0<=c.get('initial',0)<len(c['options'])
                choices[c['id']]=range(len(c['options']))
        assert sum(c['type']=='sequence' for c in t['controls'])<=1
        expected=[dict(zip(choices,x)) for x in itertools.product(*choices.values())]
        for result in t['results']:
            expected.remove(result['match'])
            assert result['chart'] in ['line','bar','table']
            values=result['values']; assert len(result['labels'])==len(values)==len(result.get('short',values))
            assert all(v is None or math.isfinite(v) for v in values)
            assert 0<=result.get('digits',2)<=10
            for a in result.get('materials',[]):
                assert all(a.get(k) for k in ('title','state','category'))
                assert a.get('key') or a.get('doi')
                assert a.get('group','data') in ('data','paper','web')
                assert a.get('icon','info') in icons
            for claim in ('evidenceSummary','followUp'):
                if claim not in result:continue
                c=result[claim]
                assert c.get('title') and c.get('display') is not None
                assert all(isinstance(i,int) and 0<=i<len(values) for i in c['indices'])
                if 'labels' in c:assert len(c['labels'])==len(c['indices'])
            if 'domain' in result:
                lo,hi=result['domain']
                assert lo<hi and all(x is None or lo<=x<=hi for x in values)
                if result['chart']=='bar':assert lo<=0<=hi
        assert not expected

validate(tasks)
assets=(root/'study-data.js').read_text().rsplit(',kit=',1)[1]
geo=json.JSONDecoder().raw_decode(assets.split(',geo=',1)[1])[0]
for t in tasks:
    if 'map' in t: assert t['map']['path'] in geo
(root/'preview-data.js').write_text('const tasks='+json.dumps(tasks,ensure_ascii=False)+',kit='+assets)
(root/'preview.html').write_text((root/'study.html').read_text().replace('study-data.js','preview-data.js'))
print('配置有效。打开 preview.html 查看结果。')
