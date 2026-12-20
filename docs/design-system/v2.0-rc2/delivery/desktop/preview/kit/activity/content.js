// Reuse the existing source and selection actions. No new record or selection state.
function conversationContent(host,icon,options){
 const {sourceId,count,selected,selectedId}=options
 const render=(id,name,graphic,label,n)=>{
  const withCount=n!=null, accessible=name+(withCount?' · '+n:'')
  return '<button type="button" class="oe-content-action" id="'+id+'" title="'+accessible+'" aria-label="'+accessible+'">'+icon(graphic)+'<span>'+label+'</span>'+(withCount?'<span class="oe-count">· '+n+'</span>':'')+icon('next')+'</button>'
 }
 const pin=options.pin
 const earlier=Number.isSafeInteger(options.earlierRecord)&&options.earlierRecord>0
 const receiptOnly=count===0&&options.hasReceipt
 const sourceName=receiptOnly?(earlier?'已记录的检索回执，记录 '+options.earlierRecord:'检索回执，无保存材料'):
  earlier?'最近已记录的来源与依据，记录 '+options.earlierRecord:'本轮来源与依据'
 const sourceLabel=receiptOnly?'检索回执':earlier?'已记录依据':'<span class="prefix">本轮</span><span class="extra">来源与</span>依据'
 const fixed=pin?'<button id="statusCompare" type="button" class="oe-content-action" title="查看读数对照">'+icon('pin-result')+'<span class="oe-fixed-value"><small>已固定读数</small><strong>'+OE.text(pin.time)+' · '+OE.text(pin.value)+'</strong></span>'+icon('next')+'</button>':''
 viewStatus(host,'Conversation',[
  fixed,
  selected&&render(selectedId,'查看已选行','table','已选行',selected),
  (count||options.hasReceipt)&&render(sourceId,sourceName,'source-list',sourceLabel,receiptOnly?null:count)
 ])
}
