// Only mounted result ids live here. A slot never contains its own copy of the data.
export type Slots={items:string[];fixed:string[];focus:string};
export const emptySlots:Slots={items:[],fixed:[],focus:""};
export type SlotAction={type:"open"|"pair"|"pin"|"close"|"focus";id:string};
export function placeResult(s:Slots,{type,id}:SlotAction):Slots{
  if(!id)return type==="open"?emptySlots:s;
  const occupied=s.items.includes(id);
  switch(type){
    case "pin":return occupied?{...s,fixed:s.fixed.includes(id)?s.fixed.filter(k=>k!==id):[...s.fixed,id]}:s;
    case "close":{
      if(!occupied)return s;
      const items=s.items.filter(k=>k!==id);
      return {items,fixed:s.fixed.filter(k=>k!==id),focus:items[0]??""};
    }
    case "focus":return occupied&&s.focus!==id?{...s,focus:id}:s;
    default:{
      if(occupied)return {...s,focus:id};
      if(s.fixed.length===2)return s;
      if(!s.items.length || type==="open"&&!s.fixed.length)return {items:[id],focus:id,fixed:[]};
      if(s.items.length===1)return {...s,items:[s.items[0],id],focus:id};
      const target=s.fixed.length?s.items.find(k=>!s.fixed.includes(k)):s.focus;
      return {...s,items:s.items.map(k=>k===target?id:k),focus:id};
    }
  }
}
