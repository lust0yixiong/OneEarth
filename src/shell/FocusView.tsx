import {ActionIcon} from "./ActionIcon";
import {useSurface} from "./context";

// Focus belongs to the object. Returning to the conversation is always possible from the shared input.
export function FocusView({label}:{label:string}){
  const shell=useSurface();
  if(!shell || shell.layout==="chat" || shell.paired)return null;
  const restore=shell.layout==="canvas";
  const action=restore?"恢复分屏":"放大"+label+"视图";
  return <button type="button" className="oe-focus-view" aria-label={action} title={action}
    onClick={()=>shell.layoutTo(restore?"both":"canvas")}><ActionIcon name={restore?"minimize":"maximize"}/></button>;
}
