// Stateless primitives. The host supplies tasks, transient user choices and actions.
const OE = (() => {
 const text=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
 const rich=x=>text(x).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')
 const options=t=>Object.fromEntries(t.controls.filter(c=>c.type==='choice').map(c=>[c.id,c.initial??0]))
 const select=(task,picks)=>task?.results.find(r=>Object.entries(picks).every(([key,index])=>r.match[key]===index))
 const valid=r=>r?.values.flatMap((x,i)=>Number.isFinite(x)?[i]:[])??[]
 const format=(r,v)=>!Number.isFinite(v)?'缺测':r.unit==='%'?v.toFixed(r.digits??2)+'%':[v.toFixed(r.digits??2),r.unit].filter(Boolean).join(' ')
 function missingBetween(r,a,b){
   if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<0||a>=r.values.length||b>=r.values.length)return 0
   let missing=0
   for(let i=Math.min(a,b)+1;i<Math.max(a,b);i++)if(!Number.isFinite(r.values[i]))missing++
   return missing
 }
 function extent(r){
   if(r.domain?.length===2&&r.domain.every(Number.isFinite)&&r.domain[1]>r.domain[0])return r.domain
   const xs=r.values.filter(Number.isFinite)
   let lo=Math.min(0,...xs),hi=Math.max(0,...xs)
   if(hi===lo)return [0,1]
   const unit=10**Math.floor(Math.log10(hi-lo))/2
   return [Math.floor(lo/unit)*unit,Math.ceil(hi/unit)*unit]
 }
 function start(task,picks=task?options(task):{}){
   const result=select(task,picks),ids=valid(result)
   return {task,picks,result,i:ids.includes(result?.focus)?result.focus:(ids[0]??-1)}
 }
 function snapshot(state,q,reply=false){
   const {task,result:r,picks,i,rows,ref}=state
   if(!r)return null
   const conditions=task.controls.filter(c=>c.type==='choice').map(c=>c.label+' · '+c.options[picks[c.id]])
   const recommended=reply&&r.prompt&&q===r.prompt
   const selection=state.carry&&rows.length?rows.slice():i>=0?[i]:[]
   const reading=selection.map(j=>r.labels[j]+' · '+format(r,r.values[j])).join('，')
   const answer=reply?(recommended&&r.response?r.response:'本次提交的读数为 '+(reading||'缺测')+'。'):r.answer.replaceAll('**','')
   const fallback={title:selection.length>1?'提交选区':r.title+' · '+(r.labels[i]||'暂无读数'),display:selection.length>1?selection.length+' 项':format(r,r.values[i]),indices:selection,explain:answer,method:r.method}
   const claim=structuredClone((reply?(recommended?r.followUp:null):r.evidenceSummary)||fallback)
   if(reply&&recommended&&state.carry&&rows.length){
     claim.indices=selection;claim.display=selection.length+' 项';claim.explain=reading
   }
   const traceData={values:r.values.slice(),labels:r.labels.slice(),digits:r.digits,unit:r.unit,subtitle:r.subtitle,provenance:structuredClone(r.provenance),claim}
   return Object.freeze({q,traceData,receipts:structuredClone(r.receipts||{}),task:task.title,scope:r.scope,time:r.labels[i]??'暂无有效值',axis:r.axis,metric:r.title,
     value:format(r,r.values[i]),method:r.method,source:r.source,version:r.version,conditions:conditions.join('，'),
     id:r.provenance?.id,materialsKnown:Array.isArray(r.materials)&&r.materials.every(m=>typeof m?.used==='boolean'),materials:structuredClone(r.materials??[]),file:state.file?.name,detail:state.detail,rows:(state.carry?rows:[]).map(j=>r.labels[j]+' '+format(r,r.values[j])).join('、'),ref,answer})
 }
 function csv(r,selected=[],id){
   const cell=x=>{let v=String(x??'');if(typeof x==='string'&&/^[=+@-]/.test(v))v="'"+v;return /[",\r\n]/.test(v)?'"'+v.replaceAll('"','""')+'"':v}
   const m=r.provenance||{},ids=selected.length?selected:r.values.map((_,i)=>i)
   const headed=['结果ID','导出范围','原行号','对象',r.axis,'区间起点','区间终点（不含）','时区','范围（西、南、东、北）','指标','读数','单位','统计口径','来源','版本','方法']
   return [headed,...ids.map(j=>[m.id||id,selected.length?'选区':'全部',j+1,r.scope,r.labels[j],m.intervals?.[j],m.intervals?.[j+1],m.zone,m.bbox,r.title,Number.isFinite(r.values[j])?r.values[j]:'缺测',r.unit,m.aggregation||r.method,r.source,r.version,r.method])].map(row=>row.map(cell).join(',')).join('\r\n')
 }
 function context(state,registry){
   let items=[]
   if(state.preview)items.push({id:'confirm',label:'确认',type:'confirm',icon:'circle-check'})
   if(state.askBack)items.push({id:'clarify',label:'补充',type:'clarify',icon:'circle-check'})
   if(state.review)items.push({id:'review',label:state.file?'替换':'附件',type:'review',icon:'file-search'})
   if(state.editing)items.push({id:'editing',label:'编辑',type:'editing',icon:'edit'})
   if(state.detail&&!state.askBack)items.push({id:'detail',label:'限定',type:'detail',icon:'filter'})
   if(state.file&&!state.review)items.push({id:'file',label:'附件',type:'file',icon:'attach'})
   if(state.pin)items.push({id:'pair',label:'对照',type:'pair',icon:'split-compare'})
   for(let c of state.task?.controls??[]){
     if(registry[c.type]&&!(c.type==='sequence'&&!valid(state.result).length))items.push(c)
   }
   if(state.rows.length)items.push({id:'selection',label:'选区',type:'selection',icon:'table',count:state.rows.length})
   if(state.ref)items.push({id:'citation',label:'引用',type:'citation',icon:'quote'})
   return items
 }
 return {text,rich,select,options,valid,format,missingBetween,extent,start,snapshot,csv,context}
})()

