// Only the result knows how to interpret a location or advance its cursor.
export type Proposal<T> = {label:string; options:{id:string;label:string;value:T}[]};
export type ResultSource<T,Location> = {
  advance:(value:T)=>T;
  move:(value:T,location:Location)=>{value:T}|Proposal<T>|undefined;
};
export type ResultTask<T> = {selection:T|null;pending?:Proposal<T>;playing:boolean;table:boolean};
export type ResultEvent<T,Location> =
  | {type:"set";selection:T|null}
  | {type:"choose";location:Location}
  | {type:"decide";pending:Proposal<T>;choice:string|null}
  | {type:"table";visible:boolean}
  | {type:"play"|"pause"|"tick"};
export const emptyResult={selection:null,playing:false,table:false};

export function resultReducer<T,L>(source:ResultSource<T,L>){
  return (state:ResultTask<T>,event:ResultEvent<T,L>):ResultTask<T>=>{
    const s=state.selection;
    if(event.type==="set"){
      if(event.selection===null)return emptyResult;
      return {selection:event.selection,playing:false,table:state.table};
    }
    if(s===null)return state;
    switch(event.type){
      case "choose":{
        const next=source.move(s,event.location);
        if(!next)return state;
        return {selection:"value" in next?next.value:s,pending:"options" in next?next:undefined,playing:false,table:state.table};
      }
      case "decide":{
        if(!state.pending || state.pending!==event.pending)return state;
        const option=state.pending.options.find(x=>x.id===event.choice);
        if(event.choice!==null&&!option)return state;
        return {...state,selection:option?option.value:s,pending:undefined};
      }
      case "table":return {...state,table:event.visible,playing:false};
      case "play":return state.table||state.pending?state:{...state,playing:true};
      case "pause":return state.playing?{...state,playing:false}:state;
      case "tick":return state.playing?{...state,selection:source.advance(s)}:state;
    }
  };
}
