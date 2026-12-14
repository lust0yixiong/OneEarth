import {useEffect,useId,useRef,useState,type MouseEvent as ReactMouseEvent,type PointerEvent as ReactPointerEvent,type ReactNode} from "react";
import {Crosshair,Ellipsis,Home,Minus,Plus} from "lucide-react";

type Point={x:number;y:number};
type Camera=Point & {zoom:number};

const MODAL_BLOCKER='dialog[open], [aria-modal="true"]:not([hidden]), .session-history';

function isVisibleControl(el:HTMLElement|null):el is HTMLElement{
  return Boolean(el && el.isConnected && el.getClientRects().length && getComputedStyle(el).visibility==="visible");
}

// Camera coordinates live in the provider's SVG units, independent of the data selection.
export function useMapViewport(width:number,height:number,target:Point){
  const home={x:width/2,y:height/2,zoom:1};
  const [camera,move]=useState<Camera>(home);
  const drag=useRef<{id:number;start:Point;origin:Camera;scale:number} | null>(null);
  const dragged=useRef(false);
  const {x,y,zoom}=camera;
  const w=width/zoom,h=height/zoom;
  function start(e:ReactPointerEvent<SVGSVGElement>){
    if(!e.isPrimary || e.button!==0)return;
    dragged.current=false;
    const scale=e.currentTarget.getScreenCTM()?.a;
    if(!scale || zoom<=1)return;
    drag.current={id:e.pointerId,start:{x:e.clientX,y:e.clientY},origin:camera,scale};
    try{e.currentTarget.setPointerCapture(e.pointerId);}catch{/* Synthetic or ended pointer */}
  }
  function pan(e:ReactPointerEvent<SVGSVGElement>){
    const d=drag.current;
    if(!d || d.id!==e.pointerId)return;
    const dx=e.clientX-d.start.x,dy=e.clientY-d.start.y;
    if(!dragged.current && Math.hypot(dx,dy)<5)return;
    dragged.current=true;
    move({zoom:d.origin.zoom,x:Math.max(0,Math.min(width,d.origin.x-dx/d.scale)),
      y:Math.max(0,Math.min(height,d.origin.y-dy/d.scale))});
  }
  function scale(delta:number){
    move(prev=>{
      const zoom=Math.max(1,Math.min(3,prev.zoom+delta));
      return zoom===1?home:{...prev,zoom};
    });
  }
  return {
    image:{
      viewBox:[x-w/2,y-h/2,w,h].join(" "),
      style:{touchAction:zoom>1?"none":"manipulation",cursor:zoom>1?"grab":"crosshair"},
      onPointerDown:start,onPointerMove:pan,
      onPointerUp:()=>{drag.current=null;},
      onLostPointerCapture:()=>{drag.current=null;},
      onPointerCancel:()=>{drag.current=null;},
      onClickCapture:(e:ReactMouseEvent<SVGSVGElement>)=>{
        if(dragged.current){dragged.current=false;e.stopPropagation();}
      }
    },
    controls:{zoom,scale,locate:()=>move({...target,zoom:2}),reset:()=>move(home)}
  };
}

export function MapTools({controls,children,legend,title}:{
  controls:ReturnType<typeof useMapViewport>["controls"];children?:ReactNode;legend:ReactNode;title:string;
}){
  const [open,setOpen]=useState<"tools"|"legend"|null>(null);
  const root=useRef<HTMLDivElement>(null),more=useRef<HTMLButtonElement>(null),key=useRef<HTMLButtonElement>(null);
  const zoomIn=useRef<HTMLButtonElement>(null),zoomOut=useRef<HTMLButtonElement>(null);
  const pendingZoomFocus=useRef<"in"|"out"|null>(null);
  const id=useId();
  const {zoom,scale,locate,reset}=controls;

  useEffect(()=>{
    const target=pendingZoomFocus.current;
    if(!target)return;
    pendingZoomFocus.current=null;
    if(target==="out" && zoom>=3 && zoomOut.current && !zoomOut.current.disabled)
      zoomOut.current.focus({preventScroll:true});
    else if(target==="in" && zoom<=1 && zoomIn.current && !zoomIn.current.disabled)
      zoomIn.current.focus({preventScroll:true});
  },[zoom]);

  useEffect(()=>{
    if(!open)return;
    const syncVisibility=()=>{
      if(open==="tools" && !isVisibleControl(more.current))setOpen(null);
      else if(open==="legend" && !isVisibleControl(key.current))setOpen(null);
    };
    syncVisibility();
    const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(null);};
    const escape=(e:KeyboardEvent)=>{
      if(e.key!=="Escape" || e.isComposing || e.defaultPrevented || document.querySelector(MODAL_BLOCKER))return;
      const trigger=open==="tools"?more.current:key.current;
      if(!isVisibleControl(trigger)){setOpen(null);return;}
      e.preventDefault();
      e.stopPropagation();
      trigger.focus({preventScroll:true});
      setOpen(null);
    };
    window.addEventListener("keydown",escape,true);
    document.addEventListener("pointerdown",outside,true);
    const observer=typeof ResizeObserver!=="undefined" && root.current ? new ResizeObserver(syncVisibility) : null;
    if(observer && root.current)observer.observe(root.current);
    return ()=>{
      window.removeEventListener("keydown",escape,true);
      document.removeEventListener("pointerdown",outside,true);
      observer?.disconnect();
    };
  },[open]);

  function dismiss(){
    const trigger=open==="tools"?more.current:open==="legend"?key.current:null;
    if(isVisibleControl(trigger))trigger.focus({preventScroll:true});
    setOpen(null);
  }

  function handleExtrasClick(e:ReactMouseEvent<HTMLDivElement>){
    if(open!=="tools")return;
    const target=e.target instanceof Element ? e.target.closest<HTMLButtonElement>("button:enabled") : null;
    if(target)dismiss();
  }

  function handleZoom(delta:number){
    if(delta>0 && zoom+delta>=3 && document.activeElement===zoomIn.current)pendingZoomFocus.current="out";
    else if(delta<0 && zoom+delta<=1 && document.activeElement===zoomOut.current)pendingZoomFocus.current="in";
    scale(delta);
  }

  return <div className="map-viewport-tools" ref={root}
    onBlur={e=>{if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))setOpen(null);}}>
    <div role="group" aria-label="地图视图工具" className="map-camera">
      <button type="button" className="map-more" aria-label="更多地图工具" title="更多地图工具" aria-expanded={open==="tools"}
        aria-controls={id} ref={more} onClick={()=>setOpen(open==="tools"?null:"tools")}><Ellipsis/></button>
      <div id={id} className="map-extras" data-open={open==="tools"} onClick={handleExtrasClick}>
        <button type="button" title="回到研究范围" aria-label="回到研究范围" onClick={locate}><Crosshair/></button>
        <button type="button" title="恢复地图初始视野" aria-label="恢复地图初始视野" onClick={reset}><Home/></button>
        {children}
      </div>
      <button type="button" ref={zoomIn} title="放大地图" aria-label="放大地图" disabled={zoom>=3} onClick={()=>handleZoom(.5)}><Plus/></button>
      <button type="button" ref={zoomOut} title="缩小地图" aria-label="缩小地图" disabled={zoom<=1} onClick={()=>handleZoom(-.5)}><Minus/></button>
    </div>
    <div className="map-scale" data-open={open==="legend"}>
      <div id={id+"-scale"} role="region" aria-label={title}>{legend}</div>
      <button type="button" ref={key} aria-expanded={open==="legend"} aria-controls={id+"-scale"}
        onClick={()=>setOpen(open==="legend"?null:"legend")}>{title}</button>
    </div>
  </div>;
}
