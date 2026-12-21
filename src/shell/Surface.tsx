import {focusedSlot} from "./view-command";
import {useHourlyTask} from "./useHourlyTask";
import {emptySlots,placeResult} from "../domain/canvas-slots";
import { useWorkspaceDrag } from "./drag";
import { initialSelection } from "../domain/hourly-selection";
import type { AnswerSelection } from "../domain/answer-selection";
import { useLayoutEffect, useEffect, useRef, useState, useReducer } from "react";
import { useWorkspace } from "../domain/store";
import type { Study, Entry, AtlasIndex } from "./Start";
import { emptyFilters, gridSpec } from "../domain/spatial";

import { useSurface, type SurfaceState, type Layout } from "./context";
export { Surface, useSurface } from "./context";
export function useShell(previewOpen=false) {
  const { state: s, patch, switchSession, send } = useWorkspace();
  const { drag, targets } = useWorkspaceDrag(s.sessionId);
  const [atHome, setHome] = useState(
    () => !location.search && !location.hash && !s.messages.length && !s.caseId && !s.selection,
  );
  const [selectedRevision,setSelectedRevision]=useState<string>();
  const [fromAtlas, setFromAtlas] = useState<{
    selection: typeof s.selection;
    index: AtlasIndex;
    filters: typeof s.filters;
  } | null>(null);
  const [started, start] = useState(!atHome);
  const [layout, setLayout] = useState<Layout>(() =>
    !s.messages.length && (s.view==="discover" || s.view==="cases") ? "canvas" : "both");
  const [slots,place]=useReducer(placeResult,emptySlots);
  const active=slots.focus;
  const focus=focusedSlot({layout,active,previewOpen});
  const {hourly,setHourly,resultControls}=useHourlyTask(focus);
  const [chosen, setChosen] = useState<{ session: string; selection: AnswerSelection } | null>(null);
  const selection = chosen?.session === s.sessionId ? chosen.selection : null;
  useLayoutEffect(()=>{setChosen(old=>old?.session===s.sessionId?old:null);},[s.sessionId]);
  function citeRows(selection: AnswerSelection | null, focus=true) {
    setChosen(selection ? { session: s.sessionId, selection } : null);
    if (selection && focus) requestAnimationFrame(() => composer?.querySelector("textarea")?.focus());
  }
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const reader=useRef<import("../domain/research-surface").ViewRef|null>(null);
  const materialControls=useRef<SurfaceState["materialControls"]>(new Map());
  const chartControls=useRef<SurfaceState["chartControls"]>(new Map());
  const [tableFilter,setTableFilter]=useState<SurfaceState["tableFilter"]>(null);
  const [analysisHours,selectHours]=useState<SurfaceState["analysisHours"]>(null);
  useLayoutEffect(()=>{selectHours(null)},[hourly?.cell,s.sessionId]);
  const rowScopes=useRef<SurfaceState["rowScopes"]>(new Map());
  const readings=useRef<SurfaceState["readings"]>(new Map());
  const show=(id:string)=>place({type:"open",id});
  const [single,setSingle]=useState(false);
  useEffect(()=>{
    if(!stage || !active || layout==="chat")return;
    const measure=()=>setSingle(stage.clientWidth<740);
    const resize=new ResizeObserver(measure);
    measure();
    resize.observe(stage);
    const check=()=>{
      const mounted=new Set(Array.from(stage.children,node=>node.getAttribute("data-slot")));
      for(const id of slots.items)if(!mounted.has(id))place({type:"close",id});
    };
    const observer=new MutationObserver(check);
    observer.observe(stage,{childList:true});
    check();
    return ()=>{observer.disconnect();resize.disconnect()};
  },[active,slots.items,stage,layout]);
  const [ratio, resize] = useState(42);
  const [layerTimeHost,setLayerTimeHost]=useState<HTMLDivElement|null>(null);
  const [recordsHost,setRecordsHost]=useState<HTMLDivElement|null>(null);
  const [composer, setComposer] = useState<HTMLDivElement | null>(null);
  const [gridHost, setGridHost] = useState<HTMLDivElement | null>(null);
  const [study, setStudy] = useState<Study | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [historyRequest, historyTo] = useState(0);
  const draftBox = useRef<(s: string) => void>(() => {});
  const submitted = useRef(false);
  const [partner,setPartner]=useState<typeof s.inspector>(null);
  const [layerDetails,requestLayerDetails]=useState<string|null>(null);
  useLayoutEffect(()=>{
    if(!layerDetails)return;
    requestLayerDetails(null);
    if(s.view==="earth" && s.inspector && "assetId" in s.inspector && s.inspector.assetId===layerDetails){
      setPartner(s.inspector);
      setLayout("both");
    }
  },[s.inspector,s.view,layerDetails]);
  const paired=!!partner && partner===s.inspector && s.view==="earth" && layout==="both";
  useEffect(()=>{
    if(partner && (partner!==s.inspector || s.view!=="earth"))setPartner(null);
  },[partner,s.inspector,s.view]);
  function pairDataset(open:()=>void) {
    const item=s.inspector;
    if(!item || !("assetId" in item))return;
    // 0.3.7 layer actions synchronously project into the store and normally
    // dismiss the inspector. Keep the same object and its captured scope only
    // for explicit side-by-side actions, never for a later async response.
    open();
    patch({inspector:item,chatOpen:true});
    setHourly(null);
    show("");
    setPartner(item);
    setLayout("both");
  }
  function layoutTo(mode: Layout) {
    setPartner(null);
    if (!s.chatOpen) patch({ chatOpen: true });
    setLayout(mode);
  }
  useEffect(() => {
    if (!s.chatOpen && !s.linkStatus) {
      setLayout("canvas");
      patch({ chatOpen: true });
    }
  }, [s.chatOpen, s.linkStatus, patch]);
  useEffect(() => {
    if (!composer) return;
    // Changing the dock resizes the observed stage. Write outside the observer delivery.
    let frame=0;
    const measure=()=>{
      frame=0;
      const rect=composer.getBoundingClientRect();
      const host=composer.parentElement;
      if(!rect.height || !host)return;
      const bottom=Math.ceil(window.innerHeight-rect.top+10)+"px";
      if(host.style.getPropertyValue("--dock")!==bottom)host.style.setProperty("--dock",bottom);
    };
    const schedule=()=>{if(!frame)frame=requestAnimationFrame(measure);};
    const observer=new ResizeObserver(schedule);
    observer.observe(composer);
    window.addEventListener("resize",schedule);
    measure();
    return ()=>{
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize",schedule);
    };
  }, [composer]);
  useEffect(() => {
    if (s.inspector || s.evidence) setLayout((old) => (old === "chat" ? "both" : old));
  }, [s.inspector, s.evidence]);
  useEffect(() => {
    if (s.selection) {
      if (layout === "canvas") setLayout("both");
      show("");
    }
  }, [s.selection]);
  useEffect(()=>{
    if(layout==="both" || atHome)return;
    const escape=(event:KeyboardEvent)=>{
      if(event.key!=="Escape" || event.defaultPrevented || event.isComposing ||
        document.querySelector('dialog[open], [role="dialog"]:not([hidden]), .session-history, .app-nav[data-compact-open="true"]'))return;
      setLayout("both");
    };
    window.addEventListener("keydown",escape);
    return ()=>window.removeEventListener("keydown",escape);
  },[layout,atHome]);
  useEffect(() => {
    if (!pending || submitted.current || atHome) return;
    submitted.current = true;
    const q = pending;
    let accepted = false;
    void send(q, () => {
      accepted = true;
    }).finally(() => {
      if (!accepted) draftBox.current(q);
      setPending(null);
      submitted.current = false;
    });
  }, [pending, atHome, send]);
  async function enter(e: Entry) {
    if (busy) return;
    if (e.kind === "resume" || e.kind === "history") {
      start(true);
      setHome(false);
      if (e.kind === "history") {
        layoutTo("both");
        historyTo((x) => x + 1);
      }
      return;
    }
    if (pending || s.activeChats.length) {
      patch({ error: "当前研究还在运行，请先继续研究或等待回答完成。" });
      return;
    }
    setBusy(true);
    try {
      if (started && !(await switchSession())) return;
      const center = "center" in e ? e.center : undefined;
      const view = center
        ? { camera: { center, zoom: 1, reason: e.kind === "grid" ? "首屏选格" : "研究区域" } }
        : {};
      const selection = e.kind === "grid" ? { id: e.cell, point: e.center, grid: gridSpec("h3", 2) } : null;
      const filters = emptyFilters();
      setFromAtlas(e.kind === "grid" && e.index ? { selection, filters, index: e.index } : null);
      patch({
        view: "earth",
        chatOpen: true,
        ...view,
        selection,
        filters,
        gridSystem: "h3",
      });
      setChosen(null);
      setHourly(e.kind === "hourly" ? initialSelection : null);
      setStudy(e.kind === "study" ? e : null);
      setLayout(e.kind === "earth" ? "canvas" : "both");
      show("");
      if (e.kind === "ask") setPending(e.q);
      setHome(false);
      start(true);
    } finally {
      setBusy(false);
    }
  }
  const value: SurfaceState = {
    drag,reader,materialControls:materialControls.current, chartControls:chartControls.current,analysisHours,selectHours,rowScopes:rowScopes.current, readings:readings.current,
    selectedRevision,setSelectedRevision,
    atlasIndex:
      fromAtlas && fromAtlas.selection === s.selection && fromAtlas.filters === s.filters && !s.mapResult
        ? fromAtlas.index
        : undefined,
    tableFilter:tableFilter?.slot===focus?tableFilter:null,setTableFilter,
    hourly,resultControls,
    setHourly,
    selection,
    citeRows,
    layout,previewOpen,
    layoutTo,
    paired, pairDataset, pairLayerDetails:requestLayerDetails, unpair:()=>setPartner(null),
    recordsHost,composer,layerTimeHost,setLayerTimeHost,
    setGridHost,
    gridHost,
    stage,
    active,slots,place,single,
    show,
    study,
    closeStudy: () => setStudy(null),
    draft: (text) => {
      draftBox.current(text);
    },
    listen: (fn) => {
      draftBox.current = fn;
    },
  };
  return {
    value,
    targets,
    setStage,
    setRecordsHost,setComposer,
    setGridHost,
    ratio,
    resize,
    atHome,
    started,
    home: () => setHome(true),
    activateDesktop: () => {
      if (!s.chatOpen) patch({chatOpen:true});
      start(true);
      setHome(false);
      setLayout("both");
    },
    historyRequest,
    enter,
    busy,
  };
}
export function Split({ value, resize }: { value: number; resize: (n: number) => void }) {
  const set = (n: number) => resize(Math.min(64, Math.max(32, n)));
  return (
    <div
      className="surface-divider"
      tabIndex={0}
      role="separator"
      aria-label="调整研究视图宽度"
      aria-orientation="vertical"
      aria-valuemin={32}
      aria-valuemax={64}
      aria-valuenow={Math.round(value)}
      onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
      onDoubleClick={() => resize(42)}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) set((e.clientX / innerWidth) * 100);
      }}
      onKeyDown={(e) => {
        if (["ArrowLeft", "ArrowRight", "Home"].includes(e.key)) {
          e.preventDefault();
          set(e.key === "Home" ? 42 : value + (e.key === "ArrowLeft" ? -2 : 2));
        }
      }}
    />
  );
}
