(() => {
  'use strict'
  const byId = id => document.getElementById(id)
  const config = Object.freeze({
    id: 'integration-sample', title: '合成研究接入样例',
    controls: [{id:'scope', type:'choice', label:'样本组', options:['样本组 A','样本组 B']}],
    results: [
      {match:{scope:0}, scope:'样本组 A', title:'观测差值', labels:['合成观测甲','合成观测乙','合成观测丙'], values:[0,null,-4.25], axis:'观测项', unit:'mm', digits:2,
        provenance:{id:'integration-run-a'}, method:'固定合成值，不用于真实研究', source:'接入示例', version:'EX-01'},
      {match:{scope:1}, scope:'样本组 B', title:'观测差值', labels:['合成观测甲','合成观测乙','合成观测丙'], values:[3.20,null,-1.45], axis:'观测项', unit:'mm', digits:2,
        provenance:{id:'integration-run-b'}, method:'固定合成值，不用于真实研究', source:'接入示例', version:'EX-01'}
    ]
  })
  const scope = byId('adapterScope'), validChoice = new Set([0,1]), selected = new Set()
  const save=byId('adapterDownload'), notice=byId('exported'), downloadLabel=save.textContent
  let adopted=0, proposed=null, resetting=false
  const current = () => OE.select(config, {scope:adopted})
  const addText = (row, text) => {const cell=row.insertCell();cell.textContent=text;return cell}
  function showTransition() {
    byId('contextTransition').hidden = proposed === null
    byId('decisionCopy').textContent = proposed === null ? '' : '样本组：' +
      config.controls[0].options[adopted] + ' → ' + config.controls[0].options[proposed] + '。导出仍使用已采用结果。'
  }
  function showResult() {
    const r = current()
    byId('adoptedTitle').textContent = r.scope+' · '+r.title
    const body=byId('values');body.replaceChildren()
    save.disabled=resetting||!r.labels.length
    if (!r.labels.length) {
      const empty=body.insertRow().insertCell()
      empty.colSpan=3
      empty.textContent='当前样本没有记录，不可下载。'
      return
    }
    r.labels.forEach((label, index) => {
      const row=body.insertRow(),number=r.values[index],readable=Number.isFinite(number)
      addText(row,label);addText(row,OE.format(r,number))
      const select=document.createElement('input')
      select.type='checkbox';select.disabled=!readable;select.checked=selected.has(index)
      select.setAttribute('aria-label','选择'+label+(readable?'':'（缺测）'))
      select.onchange=()=>{
        if (select.checked) selected.add(index);else selected.delete(index)
        notice.textContent=''
      }
      addText(row,'').append(select)
    })
  }
  scope.onchange = () => {
    const v=Number(scope.value)
    proposed=validChoice.has(v)&&v!==adopted?v:null
    notice.textContent=''
    showTransition()
  }
  byId('stayAdopted').onclick = () => {proposed=null;scope.value=String(adopted);showTransition();scope.focus()}
  byId('acceptScope').onclick = () => {
    if (proposed===null) return
    adopted=proposed;proposed=null;selected.clear();notice.textContent='';showTransition();showResult();scope.focus()
  }
  save.onclick = () => {
    if (resetting||!current().labels.length) return
    const boxes=byId('values').querySelectorAll('input')
    if (scope.value!==String(proposed??adopted)||[...boxes].some((box,i)=>box.checked!==selected.has(i))) {
      scope.value=String(proposed??adopted);showResult();showTransition()
      notice.textContent='已重新同步样本组和勾选，请核对后再下载。'
      return
    }
    const r=current(),rows=[...selected].sort((a,b)=>a-b)
    const handle=URL.createObjectURL(new Blob(['\uFEFF'+OE.csv(r,rows,r.provenance.id)],{type:'text/csv;charset=utf-8'}))
    const a=document.createElement('a');a.href=handle;a.download=r.provenance.id+'.csv';a.click()
    setTimeout(()=>URL.revokeObjectURL(handle),1500)
    notice.textContent='已生成 '+r.scope+' '+(rows.length?'所选 '+rows.length+' 行':'全部 '+r.labels.length+' 行')+' CSV。'
  }
  // History traversal can restore form values after pageshow, independently of this script.
  function lockReset() {
    resetting=true
    save.disabled=scope.disabled=true
    save.textContent='正在重置样例…'
    notice.textContent='正在重置样本组和勾选，暂不可下载。'
    byId('contextTransition').hidden=true
    byId('values').querySelectorAll('input').forEach(box=>box.disabled=true)
  }
  showResult();showTransition()
  if (['back_forward','reload'].includes(performance.getEntriesByType('navigation')[0]?.type)) lockReset()
  addEventListener('pageshow',event=>{
    if (!event.persisted&&!resetting) return
    lockReset()
    setTimeout(()=>{
      resetting=false;adopted=0;proposed=null;selected.clear();scope.value='0'
      showResult();showTransition()
      notice.textContent='样例已重置为样本组 A，未勾选行。'
      save.textContent=downloadLabel
      scope.disabled=false
    },0)
  })
})()
