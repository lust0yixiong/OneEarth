import {appliedConditions,type Draft} from "./composer-state";
import {type TableFilter,useSurface} from "../shell/context";
import {useEffect,useId,useLayoutEffect,useRef,useState,useSyncExternalStore,type ReactNode,type RefObject} from "react";
import {ListFilter,ChartNoAxesColumn,Pause,ChevronDown,ChevronUp,Clock3,MapPin,Paperclip,Quote,Table2,Focus,MessageCircle,Pencil} from "lucide-react";
import {initialPanel,workbenchPanel,type Owner,type Panel} from "../domain/workbench-panel";
import {isImeKey} from "../domain/ime-key";

type Entry={title:string;summary?:string;short?:string;body:ReactNode};
export type Entries=Partial<Record<Exclude<Panel,"add">,Entry>>;
const icons={filter:ListFilter,stats:ChartNoAxesColumn,time:Clock3,space:MapPin,clarify:MessageCircle,edit:Pencil,range:Focus,rows:Table2,references:Quote,files:Paperclip};

const toolOrder=["time","space","stats","range","filter","rows","edit","references","files","clarify"] as const;

export function manualEntries(draft:Draft):Entries{
  const {time,space}=appliedConditions(draft);
  const entries:Entries={};
  if(time)entries.time={title:"时间轴",summary:time,body:null};
  if(space)entries.space={title:"位置",summary:space,body:null};
  return entries;
}

export function filterEntry(filter:TableFilter,openStats:()=>void):Entry{
  return {title:"筛选",summary:filter.count+" 行",short:String(filter.count),body:
    <div className="wb-filter">
      <span>{filter.detail}</span>
      {filter.apply&&<button type="button" disabled={!filter.apply.enabled} onClick={()=>{filter.apply?.run();openStats();}}>用于统计</button>}
      <button type="button" onClick={filter.clear}>{filter.apply?"清除筛选与选区":"清除筛选"}</button>
    </div>};
}

const narrow=()=>matchMedia("(max-width:900px)");
function subscribeWidth(update:()=>void){
  const media=narrow();
  media.addEventListener("change",update);
  return ()=>media.removeEventListener("change",update);
}

export function useWorkbenchPanel(owner:Owner,entries:Entries,input:RefObject<HTMLTextAreaElement|null>,confirmation?:string,result?:{active:boolean;background?:boolean;pending?:object;compact:boolean}){
  const [stored,set]=useState(()=>initialPanel(owner));
  const root=useRef<HTMLDivElement>(null);
  const keys=toolOrder.filter(key=>entries[key] &&
    (!result?.background || (key!=="time" && key!=="space" && key!=="stats")));
  const mobile=useSyncExternalStore(subscribeWidth,()=>narrow().matches,()=>true);
  const state=workbenchPanel(stored,{type:"context",owner,confirmation,
    defaultPanel:result?.active && !result.background && !result.compact && !mobile && entries.time?"time":undefined,
    available:result?.background?[...keys,"add"]:[...keys,"add","time","space"]});
  if(stored!==state)set(state);
  const {open,back,last}=state;
  const chosen=last && keys.includes(last)?last:keys[0];
  const priorResult=useRef<typeof result>(undefined);
  useLayoutEffect(()=>{
    const previous=priorResult.current;
    priorResult.current=result;
    if(confirmation || !result?.active || result.background)return;
    if(result.pending && result.pending!==previous?.pending)
      set(prev=>workbenchPanel(prev,{type:"open",owner,panel:"space"}));
  },[result?.active,result?.background,result?.pending,confirmation]);
  function change(type:"close"|"back"|"mobile-input"){
    set(prev=>workbenchPanel(prev,{type,owner}));
  }
  function select(panel:Panel,secondary=false){
    set(prev=>workbenchPanel(prev,prev.open===panel?{type:"close",owner}:{type:"open",panel,owner,secondary}));
  }
  useEffect(()=>{
    if(!open)return;
    function key(event:KeyboardEvent){
      if(event.key!=="Escape"||event.defaultPrevented||isImeKey(event)||document.querySelector(
        'dialog[open], [role="dialog"]:not([hidden]), .session-history, .app-nav[data-compact-open="true"], [aria-modal="true"]:not([hidden])'))return;
      event.preventDefault();
      event.stopPropagation();
      change("close");
      const tab=root.current?.querySelector<HTMLButtonElement>('[data-tool="'+open+'"]');
      const add=input.current?.closest("form")?.querySelector<HTMLButtonElement>(".cp-plus");
      (tab??add)?.focus({preventScroll:true});
    }
    document.addEventListener("keydown",key,true);
    return ()=>document.removeEventListener("keydown",key,true);
  },[open,owner.sessionId,owner.objectId,owner.workspaceId,input]);
  function focusInput(){
    if(open==="add" || mobile || matchMedia("(pointer: coarse)").matches)change("mobile-input");
  }
  return {open,back,keys,chosen,root,select,change,focusInput,entries};
}
export type WorkbenchController=ReturnType<typeof useWorkbenchPanel>;

export function WorkbenchShelf({panel,children}:{panel:WorkbenchController;children:ReactNode}){
  const {keys,entries,open,root,chosen}=panel;
  const id=useId();
  const order=keys.join(",");
  useLayoutEffect(()=>{
    const tab=root.current?.querySelector<HTMLElement>('[data-tool="'+chosen+'"]');
    const rail=tab?.parentElement;
    if(!tab || !rail)return;
    const reveal=()=>{
      const a=tab.getBoundingClientRect(),b=rail.getBoundingClientRect();
      rail.scrollLeft+=Math.max(0,a.right-b.right)+Math.min(0,a.left-b.left);
    };
    reveal();
    const observer=new ResizeObserver(reveal);
    observer.observe(rail);
    return ()=>observer.disconnect();
  },[chosen,order,open,root]);
  useLayoutEffect(()=>{
    const body=root.current?.querySelector<HTMLElement>(".wb-content");
    if(body)body.scrollTop=0;
  },[open,root]);
  const shell=useSurface();
  const content=open&&open!=="add"?entries[open]?.body:null;
  return <div ref={root} className="wb-shelf" data-panel={open??""} hidden={!keys.length&&!open}>
    {open!=="add"&&!!keys.length&&<div className="wb-tabs" role="group" aria-label="本次研究操作">
      <div>{keys.map((key,i)=>{
        const Icon=icons[key],{title,summary,short}=entries[key]!;
        return <button key={key} type="button" data-tool={key} title={summary?title+" · "+summary:title}
          aria-label={title} aria-description={summary} aria-expanded={open===key}
          aria-controls={id} tabIndex={chosen===key?0:-1}
          onKeyDown={event=>{
            if(isImeKey(event.nativeEvent)||event.altKey||event.ctrlKey||event.metaKey)return;
            const n=keys.length;
            const next=event.key==="ArrowRight"?(i+1)%n:event.key==="ArrowLeft"?(i+n-1)%n:
              event.key==="Home"?0:event.key==="End"?n-1:undefined;
            if(next===undefined)return;
            event.preventDefault();
            if(keys[next]!==open)panel.select(keys[next]);
            root.current?.querySelector<HTMLButtonElement>('[data-tool="'+keys[next]+'"]')?.focus({preventScroll:true});
          }}
          onClick={()=>panel.select(key)}>
          <Icon size={15}/><span>{title}</span>
          {summary&&<small>{summary}</small>}
          {short&&<small className="wb-short">{short}</small>}
          {key==="time" && shell?.resultControls?.playing && <i aria-label="播放中"/>}
        </button>;
      })}</div>
      {shell?.resultControls?.playing && open!=="time"&&<button type="button" aria-label="暂停播放" title="暂停播放"
        onClick={()=>shell.resultControls?.play(false)}><Pause size={16}/></button>}
      <button type="button" aria-controls={id} aria-expanded={!!open} aria-label={open?"收起操作区":"展开操作区"}
        onClick={()=>open?panel.change("close"):panel.select(chosen)}>{open?<ChevronDown size={16}/>:<ChevronUp size={16}/>}</button>
    </div>}
    {open&&panel.back&&<button type="button" className="wb-back" onClick={()=>panel.change("back")}>‹ 返回添加</button>}
    <div id={id} className="wb-content" hidden={!open}>{content}{children}</div>
  </div>;
}
