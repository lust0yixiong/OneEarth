// A view owns its own entries. Keep DOM and keyboard focus when data is unchanged.
function viewStatus(host,owner,entries){
 const content=entries.filter(Boolean).join('')
 host.dataset.statusOwner=owner
 host.classList.add('oe-view-status')
 host.setAttribute('aria-label',owner==='Conversation'?'对话状态':'地图状态')
 if(host.contentSignature===content)return
 const active=host.contains(document.activeElement)?document.activeElement.id:null
 host.contentSignature=content
 host.innerHTML=content
 if(active)(document.getElementById(active)||host.querySelector('button'))?.focus({preventScroll:true})
}
function geoStatus(host,{r,i,x,spec,label,colors,ticks,diverges}){
 const visible=s.layer,open=s.geoOpen
 host.toggleAttribute('data-scope-preview',!!s.preview)
 const available=Number.isFinite(x),status=r.values.length?'缺测':'无匹配记录'
 const value=available?OE.format(r,x):status
 const details=open?'<div class="oe-map-detail" id="mapDetail"><div>'+ico('pin')+'<span>'+(s.preview?'预览范围':'当前范围')+'</span><strong>'+esc(r.scope)+'</strong></div><div>'+ico('clock')+'<span>'+esc(r.labels[i]||r.axis||'当前读数')+'</span><strong>'+esc(value)+'</strong></div></div>':''
 const toggle=btn('geoToggle',open?'chevron-down':'chevron-up',open?'收起地图状态':'展开地图状态','','aria-expanded="'+!!open+'"')
 const bar=available?'<div class="strip" data-diverging="'+diverges+'" style="background:linear-gradient(90deg,'+colors.join(',')+')"></div><div class="tick">'+ticks.map(t=>'<span>'+t+'</span>').join('')+'</div>':
  '<div class="oe-legend-empty">'+status+' · 不显示色标</div>'
 const scale='<div class="oe-legend" data-available="'+available+'" aria-label="'+(available?'演示色标，非观测数据':status+'，不显示数值色标')+'"><div class="oe-legend-head"><b class="oe-legend-title">'+label+'</b>'+btn('legendInfo','info','图例说明')+toggle+'</div>'+bar+'</div>'
 const hidden='<div class="oe-layer-state">'+ico('data')+'<span>分布已隐藏</span>'+btn('restoreLayer','eye','显示地图分布','显示')+toggle+'</div>'
 viewStatus(host,'GeoView',[details,visible?scale:hidden])
}
