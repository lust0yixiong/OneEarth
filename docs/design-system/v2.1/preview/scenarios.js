// Local test fixtures only. No changes to the four original tasks.
function showScenario(name){
 if(['long','series','table','dense'].includes(name)){
 const t=structuredClone(s.task);t.id='testcase';t.title='区域水文观测 · 校订后的逐时数据'
 t.map.title='逐小时降水累积量（多源联合反演）'
 t.controls.forEach(c=>{c.label=c.type==='sequence'?'采样时刻（当地时间）':'研究区域与样本组'})
 for(const r of t.results){
 r.title='多源融合逐小时累计降水量（订正版）'; r.scope='长三角北部联合观测区域 · StationNetwork_6301A'
 r.labels=r.labels.map(x=>'2026-09-16T'+x+'+08:00');delete r.short
 r.source='ObservationalDataArchive_Level3_Version2026.01'
 }
 tasks.push(t);reset(t.id)
 }
 if(['decision','narrow','compact','land','map','mini','reflow'].includes(name)){
 if(name==='map')view('map','mapMax')
 s.rows=[1,2,3];s.ref=1;workflow('pin');toggle('region',true);chooseOption('region',1)
 }
 if(['zoom','short','series','table'].includes(name)){
 s.table=name==='table';view(phone()?'wide':'canvas','back');toggle('time',true)
 }
 if(name==='file'){
 s.file={text:'原始观测说明',size:18,name:'区域观测记录_2026-07_更正说明_原始数据集_v20261015.txt'}
 s.review={text:'复核用文本，保留原始缺测记录。',name:'区域观测记录_2026-07_更正说明_原始数据集_v20261016.txt',size:228};toggle('review',true)
 }
 if(name==='focus'){toggle('time',true);$('#slider').focus()}
 if(name==='long')toggle('time',true)
}
