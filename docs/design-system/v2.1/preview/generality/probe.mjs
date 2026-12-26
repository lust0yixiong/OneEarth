import {chromium,webkit} from '../composer-design-v16/node_modules/playwright-core/index.mjs'
import {pathToFileURL} from 'node:url'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const evidence=[]
const names=['quality','sampleSet']
for (const engine of [chromium,webkit]){
 const b=await engine.launch(engine===chromium?{channel:'chrome'}:{})
 try{
 const p=await b.newPage({viewport:{width:1024,height:768},reducedMotion:'reduce'})
 const errors=[];p.on('pageerror',e=>errors.push(e.message))
 p.setDefaultTimeout(4000)
 await p.goto(pathToFileURL('handbook/study.html').href)
 await p.evaluate(()=>document.fonts.ready)
 const record={engine:engine.name(),version:b.version(),size:[1024,768],tests:[],errors}
 const click=k=>p.locator('#'+k).click()
 for(const name of names){
 const sample=await p.evaluate(id=>{
 const second=id==='sampleSet'
 const t={id,title:second?'样本分组':'质检任务',controls:[
 {type:'choice',id:second?'amount':'measure',icon:'compare',label:second?'测量量':'指标',options:second?['能耗','时长']:['长度','质量'],confirm:false},
 {type:'choice',id:second?'grouping':'lineName',icon:'filter',label:second?'分组':'产线',options:second?['组一','组二']:['甲线','乙线'],confirm:true}
 ],results:[]}
 const [a,b]=t.controls
 for(let x=0;x<2;x++)for(let y=0;y<2;y++)t.results.push({match:{[a.id]:x,[b.id]:y},scope:b.options[y],question:'比较不同批次',title:a.options[x],unit:(second?['kWh','min']:['cm','g'])[x],chart:'bar',axis:'批次',values:[0,2.8,null],labels:['批次A','批次B','批次C'],source:'离线测试',version:'test',answer:'本地模拟',method:'抽样'})
 if(second)t.controls.reverse()
 tasks.push(t);reset(t.id)
 return {config:t,tabNames:Array.from(document.querySelectorAll('#tabs .oe-tab-label'),e=>e.textContent),mapHidden:document.getElementById('geo').hidden,readout:document.querySelector('.mark').innerText,slider:!!document.querySelector('#slider')}
 },name)
 assert(sample.mapHidden&&!sample.slider)
 assert.deepEqual(sample.tabNames,sample.config.controls.map(c=>c.options[0]))
 assert(sample.readout.includes(name==='quality'?'0.00 cm':'0.00 kWh'))
 const id=name==='quality'?'measure':'amount'
 await click('help');await click('askDetail')
 await p.fill('#criterion','对所有指标均保留两位小数');await click('acceptClarify')
 await click('tab-'+id);await click(id+'1')
 sample.preview=await p.locator('#panel').innerText()
 if(engine===chromium)await p.screenshot({path:'handbook/generality/'+name+'.png'})
 await click('cancel');sample.cancel=await p.evaluate(()=>s.detail)
 await click(id+'1');await click('apply')
 sample.applied=await p.evaluate(()=>({detail:s.detail,scope:s.result.scope,metric:s.result.title,unit:s.result.unit}))
 record.tests.push(sample)
 }
 record.empty=await p.evaluate(()=>{reset('');return {shelfHidden:document.querySelector('#rack').hidden,mapHidden:document.querySelector('#geo').hidden}})
 assert(record.empty.shelfHidden&&record.empty.mapHidden)
 assert.deepEqual(errors,[])
 evidence.push(record)
 console.log(record.engine,record.tests.map(t=>[t.preview,t.applied.detail]))
 }finally{await b.close()}
}
fs.writeFileSync('handbook/generality/probe.json',JSON.stringify(evidence,null,2))
