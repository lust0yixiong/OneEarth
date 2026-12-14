export type Panel = "clarify" | "range" | "filter" | "rows" | "references" | "files" | "edit" | "add" | "time" | "space" | "stats";
export type Owner = {workspaceId:string; sessionId:string; objectId:string};
export type PanelState = {
  owner:Owner;
  open:Panel|null;
  automatic?:boolean;
  back?:Panel;
  last?:Exclude<Panel,"add">;
  confirmation?:string;
};
export type PanelAction =
  | {type:"context"; owner:Owner; available:readonly Panel[]; defaultPanel?:"time"; confirmation?:string}
  | {type:"open"; owner:Owner; panel:Panel; secondary?:boolean}
  | {type:"close"|"back"|"mobile-input"; owner:Owner};

export function initialPanel(owner:Owner):PanelState {
  return {owner,open:null,automatic:true};
}

function sameOwner(a:Owner,b:Owner){
  return a.workspaceId===b.workspaceId && a.sessionId===b.sessionId && a.objectId===b.objectId;
}

// Context is supplied only by the current view. Async actions carry their original owner.
export function workbenchPanel(state:PanelState,event:PanelAction):PanelState {
  const current=sameOwner(state.owner,event.owner);
  if(event.type==="context"){
    const prev=current?state:initialPanel(event.owner);
    const confirmation=event.available.includes("clarify")?event.confirmation:undefined;
    if(confirmation && confirmation!==prev.confirmation)
      return {owner:event.owner,confirmation,open:"clarify",last:"clarify"};
    const available=(panel:Panel)=>event.available.includes(panel) && (panel!=="clarify" || !!confirmation);
    const desired=prev.automatic?event.defaultPanel:prev.open;
    const open=desired && available(desired)?desired:null;
    const back=open && prev.back && available(prev.back)?prev.back:undefined;
    const last=prev.automatic?(open==="time"?"time":undefined):prev.last && available(prev.last)?prev.last:undefined;
    if(current && prev.last===last && prev.open===open && prev.back===back && prev.confirmation===confirmation)return state;
    return {owner:event.owner,open,back,last,confirmation,automatic:prev.automatic};
  }
  if(!current)return state;
  if(event.type==="open"){
    if(event.panel==="clarify" && !state.confirmation)return state;
    return {...state,automatic:false,open:event.panel,last:event.panel==="add"?state.last:event.panel,back:event.secondary && state.open!==event.panel?state.open??undefined:undefined};
  }
  return {...state,automatic:false,open:event.type==="back"?state.back??null:null,back:undefined};
}
