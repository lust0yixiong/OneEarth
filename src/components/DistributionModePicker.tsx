import {useEffect,useId,useLayoutEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {Check,ChevronDown,Flame,Grid3X3,Mountain,type LucideIcon} from "lucide-react";
import {distributionModes,distributionModeIds,supportsDistributionMode,distributionModeRestriction,type DistributionMode,type DistributionContext} from "../domain/distribution-modes";
import "../styles/distribution-mode-picker.css";

const icons:Record<DistributionMode,LucideIcon>={grid:Grid3X3,heatmap:Flame,contours:Mountain};
export function DistributionModePicker({value,context,allowContours,onChange}:{
  value:DistributionMode;context:DistributionContext;allowContours:boolean;onChange:(mode:DistributionMode)=>void;
}) {
  const [open,setOpen]=useState(false),root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  const menuElement=useRef<HTMLDivElement>(null);
  const menu=useId(),Icon=icons[value];
  const close=(restore=false)=>{setOpen(false);if(restore)trigger.current?.focus({preventScroll:true});};
  const footer = open ? root.current?.closest(".map-footer") : undefined;
  useLayoutEffect(()=>{
    const triggerElement=trigger.current, element=menuElement.current;
    const map=footer?.closest(".earth-view") ?? footer?.closest(".main-workspace");
    const parent=element?.offsetParent;
    if(!footer || !triggerElement || !element || !map || !parent)return;
    const update=()=>{
      const bounds=map.getBoundingClientRect(), dock=footer.getBoundingClientRect();
      const anchor=triggerElement.getBoundingClientRect(), origin=parent.getBoundingClientRect();
      const width=Math.min(286,dock.width);
      const left=Math.max(dock.left,Math.min(anchor.left,dock.right-width));
      const above=anchor.top-bounds.top-16, below=bounds.bottom-anchor.bottom-16;
      const openAbove=above>=Math.min(element.scrollHeight,below);
      element.dataset.placement=openAbove ? "above" : "below";
      element.style.width=width+"px";
      element.style.left=(left-origin.left)+"px";
      element.style.top=((openAbove ? anchor.top-8 : anchor.bottom+8)-origin.top)+"px";
      element.style.maxHeight=Math.max(0,Math.min(380,openAbove ? above : below))+"px";
    };
    const resize=new ResizeObserver(update);
    for(const item of [footer,triggerElement,map])resize.observe(item);
    update();
    return ()=>resize.disconnect();
  },[footer]);
  useEffect(()=>{
    if(!open)return;
    const selected=menuElement.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]:not(:disabled)');
    selected?.focus({preventScroll:true});
    const outside=(e:PointerEvent)=>{
      const target=e.target as Node;
      if(!root.current?.contains(target) && !menuElement.current?.contains(target))setOpen(false);
    };
    document.addEventListener("pointerdown",outside);
    return ()=>document.removeEventListener("pointerdown",outside);
  },[open]);
  useEffect(()=>setOpen(false),[context]);
  return <div className="distribution-picker" ref={root} onBlur={e=>{
    const target=e.relatedTarget as Node|null;
    if(!e.currentTarget.contains(target) && !menuElement.current?.contains(target))setOpen(false);
  }}>
    <button ref={trigger} className="distribution-mode-trigger" aria-label={"显示方式："+distributionModes[value].label}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open?menu:undefined}
      onClick={()=>setOpen(!open)} onKeyDown={e=>{if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();setOpen(true);}}}>
      <span className="distribution-mode-label">显示方式</span><Icon size={14}/><strong>{distributionModes[value].label}</strong><ChevronDown size={12}/>
    </button>
    {footer && createPortal(<div ref={menuElement} id={menu} className="distribution-mode-menu" role="menu" aria-label="显示方式" onKeyDown={e=>{
      if(e.key==="Escape"){e.preventDefault();e.stopPropagation();close(true);return;}
      const buttons=[...e.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="menuitemradio"]:not(:disabled)')];
      const at=buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next=e.key==="ArrowDown"?(at+1)%buttons.length:e.key==="ArrowUp"?(at-1+buttons.length)%buttons.length:e.key==="Home"?0:e.key==="End"?buttons.length-1:-1;
      if(next>=0){e.preventDefault();buttons[next]?.focus();}
    }}>
      <div className="distribution-mode-heading" aria-hidden="true">显示方式</div>
      {distributionModeIds.map(id=>{
        const mode=distributionModes[id],ModeIcon=icons[id],unsupported=id==="contours" && !allowContours;
        const enabled=!unsupported && supportsDistributionMode(id,context);
        return <button key={id} role="menuitemradio" aria-checked={id===value} disabled={!enabled} tabIndex={-1}
          className={"distribution-mode-option "+id} onClick={()=>{onChange(id);close(true);}}>
          <span className="distribution-mode-preview" aria-hidden="true"><ModeIcon size={21}/></span>
          <span className="distribution-mode-copy"><strong>{mode.label}</strong><small>{unsupported ? "当前地图暂不支持等值线" : enabled ? mode.description : distributionModeRestriction(context)}</small></span>
          {id===value&&<Check size={16} aria-hidden="true"/>}
        </button>;
      })}
    </div>,footer)}
  </div>;
}
