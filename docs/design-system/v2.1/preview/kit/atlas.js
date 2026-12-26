/* Shared H3 coverage and research joins. No DOM, network or sample-specific identifiers. */
const OEAtlas = (() => {
  const stops=[[0,163,210,219],[7,142,207,197],[22,74,179,145],[40,24,143,126],[56,16,106,113],[71,16,77,103]]
  const palette=Array.from({length:72},(_,n)=>{
    const k=stops.findIndex((stop,i)=>i>0&&stop[0]>=n)
    const a=stops[k-1],b=stops[k],t=(n-a[0])/(b[0]-a[0])
    return 'rgb('+[1,2,3].map(i=>Math.round(a[i]+(b[i]-a[i])*t)).join(',')+')'
  })
  const weight=(regional,count)=>(regional?.42:1)/Math.sqrt(Math.max(1,count))
  const band=(intensity,denom=26)=>intensity>0?Math.min(71,Math.round(71*Math.log1p(intensity*1.8)/Math.log(denom))):-1
  // Keep ordinary legacy keys unchanged. Escape the separator and the escape character.
  const part=value=>String(value).replaceAll('%','%25').replaceAll('|','%7C')
  const questionKey=(paper,question)=>part(paper)+'|'+part(question)
  function indexLinks(links){
    const tasks=new Map()
    for(const [i,rows] of Object.entries(links)) for(const row of rows){
      const key=questionKey(row[0],row[2])
      if(!tasks.has(key))tasks.set(key,new Map())
      tasks.get(key).set(Number(i),row)
    }
    return tasks
  }
  // Contract for a normalized, authorized projection. Keep unmatched references as leads.
  function project({revision,coverageRevision,datasets,questions}){
    if(!revision||revision!==coverageRevision)throw Error('请重新核对目录与空间索引版本')
    const entries=new Map(),groups=new Map(),byDataset=new Map(),cells=new Map()
    for(const d of datasets){
      if(!d.id||entries.has(d.id))throw Error('缺少或重复的数据版本标识')
      // H3 IDs cannot be round-tripped through JavaScript Number.
      const raw=d.cells??[]
      if(!Array.isArray(raw)&&!(raw instanceof Set))throw Error('cells 应为网格字符串数组或集合')
      const coverage=[...new Set(raw)]
      if(coverage.some(id=>typeof id!=='string'||!id||id.trim()!==id))throw Error('网格标识必须是不含首尾空格的非空字符串')
      entries.set(d.id,{...d,cells:coverage})
      for(const id of coverage){
        if(!cells.has(id))cells.set(id,{members:[],intensity:0})
        const cell=cells.get(id)
        cell.members.push(d.id)
        cell.intensity+=weight(d.regional,coverage.length)
      }
    }
    for(const cell of cells.values())cell.band=band(cell.intensity)
    for(const q of questions){
      const key=questionKey(q.paper,q.question)
      if(!q.paper||!q.question||groups.has(key))throw Error('缺少或重复的问题标识')
      const records=q.materials.map(m=>{
        const item=entries.get(m.id)
        if(item){
          if(!byDataset.has(item.id))byDataset.set(item.id,new Set())
          byDataset.get(item.id).add(key)
        }
        return {...m,matched:!!item,cells:item?.cells||[]}
      })
      groups.set(key,{...q,records})
    }
    return {groups,byDataset,cells}
  }
  return {palette,weight,band,questionKey,indexLinks,project}
})()
