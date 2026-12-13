import {createPortal} from "react-dom";
import type {ReactNode} from "react";
import {useSurface} from "./context";

export function LayerTimeHost({calendar}:{calendar:boolean}){
  const {setLayerTimeHost,layout,active}=useSurface();
  return calendar && layout!=="chat" && !active ? <div className="cp-layer-time" ref={setLayerTimeHost}/> : null;
}

// The actual layer owns its filter and callbacks. The composer only hosts it.
export function LayerTime({label,children}:{label:string;children:ReactNode}){
  const {layerTimeHost,composer}=useSurface();
  if(!composer)return children;
  return layerTimeHost && createPortal(<details>
    <summary>{label}</summary>
    {children}
  </details>,layerTimeHost);
}
