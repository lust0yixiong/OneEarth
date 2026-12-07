import type {ChatLayout} from "./ChatBoundary";
import type {EvidenceDocument} from "../domain/types";
import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,useSyncExternalStore,type ReactNode} from "react";
import {createPortal} from "react-dom";
import {ListChecks} from "lucide-react";

type Frame=ChatLayout["frame"];
const FrameContext=createContext<Frame|null>(null);
type SourceReturn={host:HTMLDivElement;resume:()=>void;discard:()=>void};
const SourceReturnContext=createContext<{
  sourceReturn:SourceReturn|null;
  remember:(next:SourceReturn)=>void;
  forget:(owner:SourceReturn)=>void;
}|null>(null);

export function SourcePreviewProvider({children,frame,hasPreview,onOpenPreview}:{
  children:ReactNode;frame:Frame|null;hasPreview:boolean;onOpenPreview:()=>void;
}) {
  const active=useRef<SourceReturn|null>(null);
  const [sourceReturn,setSourceReturn]=useState<SourceReturn|null>(null);
  const remember=useCallback((next:SourceReturn)=>{
    onOpenPreview();
    const previous=active.current;
    active.current=next;
    setSourceReturn(next);
    if(previous!==next)previous?.discard();
  },[onOpenPreview]);
  const forget=useCallback((owner:SourceReturn)=>{
    if(active.current!==owner)return;
    active.current=null;
    setSourceReturn(null);
  },[]);
  useEffect(()=>{
    const current=active.current;
    if(hasPreview||!current)return;
    forget(current);
    current.discard();
  },[forget,hasPreview]);
  const value=useMemo(()=>({sourceReturn,remember,forget}),[sourceReturn,remember,forget]);
  return <FrameContext.Provider value={frame}>
    <SourceReturnContext.Provider value={value}>{children}</SourceReturnContext.Provider>
  </FrameContext.Provider>;
}

export function useSourcePreviewFrame() {
  return useContext(FrameContext);
}

export function useSourceReturn() {
  const context=useContext(SourceReturnContext);
  if(!context)throw new Error("SourcePreviewProvider is required");
  return context;
}

export function SourcePreviewOutlet({children}:{children:ReactNode}) {
  const {sourceReturn}=useSourceReturn();
  return sourceReturn ? createPortal(children,sourceReturn.host) : children;
}

export function BackToSourceList() {
  const {sourceReturn}=useSourceReturn();
  return sourceReturn?<button className="preview-source-return" type="button"
    aria-label="返回来源列表" title="返回来源列表" onClick={sourceReturn.resume}><ListChecks size={16}/><span>来源列表</span></button>:null;
}

const shortScreen="(max-width: 820px) and (max-height: 640px)";
function subscribe(listener:()=>void) {
  const query=window.matchMedia(shortScreen);
  query.addEventListener("change",listener);
  return ()=>query.removeEventListener("change",listener);
}

export function useShortSourcePreview(docked:boolean) {
  return useSyncExternalStore(subscribe,()=>docked&&window.matchMedia(shortScreen).matches);
}

export function sourcePreviewSummary(doc:EvidenceDocument) {
  const recorded=doc.tabs.find(tab=>tab.kind==="table")?.rows?.find(([field])=>field==="本轮依据")?.[1];
  return typeof recorded==="string" ? recorded : [doc.scope,doc.source].filter(Boolean).join(" · ");
}
