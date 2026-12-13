import {useSurface} from "./context";
import {Maximize2} from "lucide-react";

// Focus belongs to the object. Returning to the conversation is always possible from the shared input.
export function FocusView({label}:{label:string}){
  const shell=useSurface();
  if(!shell || shell.layout!=="both" || shell.paired)return null;
  const action="放大"+label+"视图";
  return <button type="button" className="oe-focus-view" aria-label={action} title={action}
    onClick={()=>shell.layoutTo("canvas")}><Maximize2 size={16}/></button>;
}
