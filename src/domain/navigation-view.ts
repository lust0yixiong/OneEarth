import {sameCatalogueView} from "./catalogue-view-transition";
import type {WorkspaceViewContext} from "./workspace-view-context";

/** Grid visibility is a decoration, not a navigation or research-scope change. */
export function sameNavigationView(a:WorkspaceViewContext|undefined,b:WorkspaceViewContext|undefined){
 const state=(view:WorkspaceViewContext|undefined)=>{
  if(!view)return view;
  const {display:_display,activeLayer,...rest}=view;
  const layer=activeLayer?(({display:_labels,...controls})=>controls)(activeLayer):undefined;
  return {...rest,...(layer?{activeLayer:layer}:{}),...(view.map?{map:{...view.map,mesh:false}}:{})};
 };
 return sameCatalogueView(state(a),state(b));
}
