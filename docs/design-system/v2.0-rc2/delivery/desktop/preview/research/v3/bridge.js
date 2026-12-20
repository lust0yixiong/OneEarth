(()=>{
const [k,l,w,x]=location.hash.slice(1).split('/')
Object.assign(window,{rcKey:k,rcLevel:+l,rcExtra:x||'',rcShape:['compact','expanded','canvas'][l]||'expanded'})
const send=(key,level,extra,open)=>parent.postMessage({key,level,extra,open,rc3:true},'*')
window.rcOpen=(k,l,x='')=>send(k,l,x,true)
window.rcWatch=read=>{
 let last=''
 function sync(){
  const [key,shape,extra='']=read(),level=typeof shape==='number'?shape:['compact','expanded','canvas'].indexOf(shape)
  if(level<0)return
  const stamp=[key,level,extra].join('/')
  if(last&&last!==stamp)send(key,level,extra,false)
  last=stamp
 }
 sync()
 new MutationObserver(sync).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-form','class']})
}
})()