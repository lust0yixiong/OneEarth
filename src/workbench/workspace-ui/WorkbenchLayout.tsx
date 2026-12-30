import type { EarthView } from "../earth-view";
import { ChevronLeft, ChevronRight, ArrowLeft, Maximize2, Minimize2, SlidersHorizontal, X } from "lucide-react";
import {
  useId, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore,
  type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref, type RefObject,
} from "react";
import { visibleReadingOffset, sameReadingPosition, resolveSplit, splitByKey, splitMaximum, splitMinimum, tailToKeepScrollTop, visiblePanes,
  type WorkbenchMode, type WorkbenchSplitKind, type WorkbenchView } from "./layout-rules";
import type { ObjectCanvasMode } from "./object-canvas";

export interface WorkbenchLayoutProps {
  layout: WorkbenchMode;
  earthView?: EarthView;
  onEarthView?: (view: EarthView) => void;
  rememberEarthLine?: Ref<() => void>;
  earthLocated?: boolean;
  discovery?: boolean;
  mapReading?: boolean;
  view: WorkbenchView;
  onViewChange: (view: WorkbenchView) => void;
  map: ReactNode;
  conversation: ReactNode;
  reading?: ReactNode;
  composer: ReactNode;
  announcement?: ReactNode;
  objectCanvas?: ObjectCanvasMode;
  onToggleCanvas?: () => void;
  headerStart?: ReactNode;
  headerEnd?: ReactNode;
  leftStatus?: ReactNode;
  rightStatus?: ReactNode;
  readingTitle?: ReactNode;
  onBack?: () => void;
  readingBackRef?: RefObject<HTMLButtonElement | null>;
  conversationScrollRef?: Ref<HTMLDivElement>;
  splitKind?: WorkbenchSplitKind;
  splitPercent?: number;
  onSplitChange?: (percent: number) => void;
}

const narrowQuery = "(max-width: 780px)";
const shortQuery = "(max-width: 780px) and (max-height: 540px)";
const views = [
  { id: "chat", label: "对话" },
  { id: "globe", label: "地球" },
  { id: "reading", label: "依据" },
] as const;

function subscribeViewport(update: () => void) {
  window.addEventListener("resize", update);
  return () => window.removeEventListener("resize", update);
}

function viewportWidth() {
  return window.innerWidth;
}

function isNarrow() {
  return window.matchMedia(narrowQuery).matches;
}

function isShort() {
  return window.matchMedia(shortQuery).matches;
}

function needsToolMenu() {
  return isNarrow() || window.innerHeight <= 540 || window.matchMedia("(pointer: coarse)").matches;
}

const serverWidth = () => 0;
const serverMatches = () => false;

function canFocus(element: HTMLElement | null): element is HTMLElement {
  return !!element?.isConnected && !element.closest("[inert], [hidden]") && element.getClientRects().length > 0;
}

function protectScrollTail(stage: HTMLDivElement, dock: HTMLDivElement) {
  const scrolls = Array.from(stage.querySelectorAll<HTMLElement>(".oe-workspace-conversation-scroll, .oe-workspace-reading-scroll"));
  const update = () => {
    const dockRect = dock.getBoundingClientRect();
    const bounds = stage.getBoundingClientRect();
    const covered = dockRect.height ? Math.max(0, Math.ceil(bounds.bottom - dockRect.top + 12)) : 0;
    // The dock is outside both scrollports. Reserve space before it starts,
    // then retain any extra tail needed when an expanded tray closes.
    const reserve = Math.min(covered, Math.max(0, bounds.height - 156));
    const kept = Math.max(...scrolls.map(scroll => {
      const style = getComputedStyle(scroll);
      return tailToKeepScrollTop(scroll.scrollTop, scroll.clientHeight + parseFloat(style.marginBlockEnd),
        scroll.scrollHeight, parseFloat(style.paddingBlockEnd));
    }));
    if (stage.style.getPropertyValue("--oe-workspace-reserve") !== `${reserve}px`) {
      stage.style.setProperty("--oe-workspace-reserve", `${reserve}px`);
    }
    const next = `${Math.max(covered, kept)}px`;
    if (stage.style.getPropertyValue("--oe-workspace-measured-tail") !== next) {
      stage.style.setProperty("--oe-workspace-measured-tail", next);
    }
  };
  const observer = new ResizeObserver(update);
  observer.observe(stage);
  observer.observe(dock);
  update();
  return () => {
    observer.disconnect();
    stage.style.removeProperty("--oe-workspace-reserve");
    stage.style.removeProperty("--oe-workspace-measured-tail");
  };
}

export function WorkbenchLayout({ earthView, onEarthView, rememberEarthLine, earthLocated, layout, discovery, mapReading, view, onViewChange, map, conversation, reading, composer, announcement, objectCanvas, onToggleCanvas,
  headerStart, headerEnd, leftStatus, rightStatus, readingTitle, onBack, readingBackRef, conversationScrollRef,
  splitKind = "standard", splitPercent, onSplitChange }: WorkbenchLayoutProps) {
  const width = useSyncExternalStore(subscribeViewport, viewportWidth, serverWidth);
  const narrow = useSyncExternalStore(subscribeViewport, isNarrow, serverMatches);
  const short = useSyncExternalStore(subscribeViewport, isShort, serverMatches);
  const stage = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const conversationPane = useRef<HTMLElement>(null);
  const mapPane = useRef<HTMLElement>(null);
  const reader = useRef<HTMLElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const viewButtons = useRef<HTMLElement>(null);
  const lastFocused = useRef<HTMLElement | null>(null);
  const readingOrigin = useRef<HTMLElement | null>(null);
  const previousView = useRef<WorkbenchView | null>(null);
  const pointer = useRef<{ id: number; offset: number } | null>(null);
  const conversationId = useId();
  const mapId = useId();
  const readingId = useId();
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsButton = useRef<HTMLButtonElement>(null);
  const [sourceView, setSourceView] = useState(false);
  const hasReading = Boolean(reading);
  // Search uses the reading slot, but keeps the map visible even for an empty result.
  const searching = !!discovery && hasReading;
  const readingWithMap = searching || (!!mapReading && hasReading);
  const currentView = readingWithMap && !narrow && layout === "spatial" ? "reading" :
    view === "reading" && !hasReading ? (layout === "home" ? "globe" : "chat") : view;
  const canvas = currentView === "reading" ? objectCanvas : undefined;
  const panes = visiblePanes(layout, currentView, narrow, canvas ?? (readingWithMap ? "side" : undefined));
  const earth = narrow ? undefined : earthView;
  const toggle = useRef<HTMLButtonElement>(null);
  const edgeDrag = useRef<number | null>(null);
  const lastEarth = useRef<EarthView | undefined>(undefined);
  const edgePosition = useRef<{top:number;last:Element | null;splitTop?:number} | undefined>(undefined);
  const savedLine = useRef<{element:Element; offset:number; bottom:boolean} | undefined>(undefined);
  const returnLabel = earth === "wide" ? "返回对话" : earth === "split" ? "收起地球" :
    earthLocated ? "展开地球，查看本轮研究位置" : "展开地球";
  const split = resolveSplit(width, splitKind, splitPercent);
  const showSplit = !narrow && layout === "spatial" && !!onSplitChange && canvas !== "wide";
  const hideDock = short && layout !== "home" && currentView !== "chat" &&
    !(searching && currentView === "reading");
  const panelIds = { chat: searching ? readingId : conversationId, globe: mapId, reading: readingId };
  const tab = searching && currentView === "reading" && !sourceView ? "chat" : currentView;
  const compactTools = useSyncExternalStore(subscribeViewport, needsToolMenu, serverMatches);

  useLayoutEffect(() => { setToolsOpen(false); }, [currentView, compactTools]);
  useLayoutEffect(() => { setSourceView(false); }, [searching, readingTitle]);

  function activateView(id: WorkbenchView) {
    if (!searching || id === "globe") { onViewChange(id); return; }
    onViewChange("reading");
    requestAnimationFrame(() => {
      const scroll = reader.current?.querySelector<HTMLElement>(".oe-workspace-reading-scroll");
      if (!scroll || scroll.closest("[inert]")) return;
      const source = id === "reading" && scroll.querySelector<HTMLElement>("[data-discovery-sources]");
      setSourceView(!!source);
      if (source) {
        source.scrollIntoView({ block: "start" });
        source.focus({ preventScroll: true });
      } else scroll.scrollTop = 0;
    });
  }

  useLayoutEffect(() => {
    if (!stage.current || !dock.current || layout === "home" && currentView === "globe") return;
    return protectScrollTail(stage.current, dock.current);
  }, [layout, currentView]);

  useLayoutEffect(() => {
    const previous = previousView.current;
    previousView.current = currentView;
    if (previous === currentView) return;
    if (currentView === "reading") {
      readingOrigin.current = lastFocused.current;
      (searching ? reader.current : back.current ?? reader.current)?.focus({ preventScroll: true });
    } else if (previous === "reading") {
      const origin = readingOrigin.current;
      readingOrigin.current = null;
      const focused = stage.current?.ownerDocument.activeElement;
      if (focused instanceof HTMLElement && viewButtons.current?.contains(focused) && focused.dataset.view === currentView) return;
      const restore = currentView === "chat" || layout === "home";
      const target = restore && canFocus(origin) ? origin : viewButtons.current?.querySelector<HTMLButtonElement>("[aria-pressed=true]")
        ?? (currentView === "chat" ? conversationPane.current : mapPane.current);
      target?.focus({ preventScroll: true });
    }
  }, [currentView, layout, searching]);

  function rememberLine() {
    const scroll = conversationPane.current?.querySelector<HTMLElement>(".oe-workspace-conversation-scroll");
    if (!scroll || !earth || earth === "wide") return;
    if (earth === "edge") edgePosition.current={top:scroll.scrollTop,last:scroll.querySelector(".v21-turn:last-of-type")};
    if (earth === "split" && edgePosition.current &&
        !sameReadingPosition(edgePosition.current.splitTop, scroll.scrollTop)) {
      // Keep the new visible paragraph instead of rewinding to the old offset.
      edgePosition.current = undefined;
    }
    const top = scroll.getBoundingClientRect().top;
    const elements = scroll.querySelectorAll(".v21-question, p, li, h2, h3, blockquote, table, summary");
    const element = Array.from(elements).find(node => node.getBoundingClientRect().bottom > top + 2);
    savedLine.current = element && {element,offset:element.getBoundingClientRect().top-top,
      bottom:scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight < 3};
  }
  useImperativeHandle(rememberEarthLine, () => rememberLine);
  const resizing = useRef(false);
  function switchEarth(next:EarthView) {
    rememberLine();
    onEarthView?.(next);
    requestAnimationFrame(() => toggle.current?.focus({preventScroll:true}));
  }
  useLayoutEffect(() => {
    const previous = lastEarth.current;
    lastEarth.current = earth;
    if (!earth) edgePosition.current=undefined;
    const resize = resizing.current && previous === "split" && earth === "split";
    resizing.current = false;
    if (!earth || !previous || (previous === earth && !resize)) return;
    const scroll = conversationPane.current?.querySelector<HTMLElement>(".oe-workspace-conversation-scroll");
    const line = savedLine.current;
    if (earth !== "wide" && scroll && line?.element.isConnected) {
      const bounds = line.element.getBoundingClientRect();
      const offset = visibleReadingOffset(line.offset, bounds.height, parseFloat(getComputedStyle(line.element).lineHeight));
      scroll.scrollTop = line.bottom ? scroll.scrollHeight :
        scroll.scrollTop + bounds.top - scroll.getBoundingClientRect().top - offset;
    }
    if (earth === "split" && scroll && edgePosition.current) {
      edgePosition.current.splitTop = scroll.scrollTop;
    }
    if (earth === "edge" && scroll && edgePosition.current &&
      edgePosition.current.last === scroll.querySelector(".v21-turn:last-of-type")) {
      scroll.scrollTop = edgePosition.current.top;
      edgePosition.current = undefined;
    }
    if (earth !== "wide") savedLine.current = undefined;
    if (resize || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const direction = earth === "edge" || previous === "wide" ? -1 : 1;
    for (const [pane, delta] of [[mapPane.current, Math.min(380,width*.24)], [conversationPane.current, Math.min(260,width*.16)]] as const) {
      if (!pane || !pane.animate) continue;
      pane.animate([{transform:"translateX("+direction*delta+"px)",opacity:.25},{transform:"translateX(0)",opacity:1}],
        {duration:380,easing:"cubic-bezier(.22,.75,.2,1)"});
    }
  }, [earth, width, split]);

  function resizeSplit(next: number) {
    if (!onSplitChange || next === split) return;
    if (earth === "split") {
      rememberLine();
      resizing.current = true;
    }
    onSplitChange(next);
  }
  function changeSplit(event: KeyboardEvent<HTMLDivElement>) {
    const next = splitByKey(event.key, split);
    if (next === undefined) return;
    event.preventDefault();
    resizeSplit(next);
  }

  function startSplit(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || pointer.current) return;
    const element = event.currentTarget;
    const bounds = element.getBoundingClientRect();
    pointer.current = { id: event.pointerId, offset: event.clientX - (bounds.left + bounds.width / 2) };
    element.setPointerCapture(event.pointerId);
    element.focus({ preventScroll: true });
    event.preventDefault();
  }

  function moveSplit(event: PointerEvent<HTMLDivElement>) {
    const drag = pointer.current;
    const bounds = stage.current?.getBoundingClientRect();
    if (drag?.id !== event.pointerId || !bounds?.width) return;
    const next = (event.clientX - bounds.left - drag.offset) * 100 / bounds.width;
    resizeSplit(resolveSplit(width, splitKind, Math.round(next * 10) / 10));
  }

  function endSplit(event: PointerEvent<HTMLDivElement>) {
    if (pointer.current?.id !== event.pointerId) return;
    pointer.current = null;
    const bounds = stage.current?.getBoundingClientRect();
    if (earth === "split" && bounds && event.type === "pointerup") {
      const x = (event.clientX - bounds.left) / bounds.width;
      if (x < .24 || x > .72) switchEarth(x < .24 ? "wide" : "edge");
    }
  }

  const style = { "--oe-workspace-split": `${split}%` } as CSSProperties;
  return <main className="oe-workspace" data-layout={layout} data-earth={earth} onKeyDown={event=>{
    if (earth && earth!=="edge" && event.key==="Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing &&
      !(event.target as Element).closest("textarea,input,[role=dialog],[role=menu],[contenteditable]")) {
      event.preventDefault();switchEarth(earth==="wide"?"split":"edge");
    }
  }} data-view={currentView} data-narrow={narrow} data-discovery={searching}
    data-map-reading={readingWithMap} data-de-panel={canvas} data-dock-hidden={hideDock} style={style} onFocusCapture={event => { lastFocused.current = event.target; }}>
    <header className="oe-workspace-header">
      <div className="oe-workspace-header-start">{headerStart}</div>
      {narrow && (layout !== "home" || hasReading) && <nav className="oe-workspace-views" aria-label="切换视图" ref={viewButtons}>
        {views.filter(({ id }) => id !== "reading" || hasReading).map(({ id, label }) => <button type="button"
          key={id} data-view={id} className="oe-workspace-icon-button" aria-label={label} aria-controls={panelIds[id]}
          aria-pressed={tab === id} onClick={() => activateView(id)}>{label}</button>)}
      </nav>}
      <div className="oe-workspace-header-end">
        {narrow && layout !== "home" && leftStatus && <div className="oe-workspace-quick-actions">{leftStatus}</div>}
        {headerEnd}
      </div>
    </header>
    {announcement}
    <div className="oe-workspace-stage" ref={stage}>
      <section id={conversationId} className="oe-workspace-conversation" aria-label="研究对话" ref={conversationPane} tabIndex={-1}
        aria-hidden={!panes.conversation} inert={!panes.conversation}>
        <div className="oe-workspace-conversation-scroll" ref={conversationScrollRef}
          onWheel={()=>{edgePosition.current=undefined}} onTouchMove={()=>{edgePosition.current=undefined}}
          onPointerDown={()=>{edgePosition.current=undefined}}
          onKeyDown={e=>{if(["PageDown","PageUp","ArrowUp","ArrowDown","Home","End"].includes(e.key))edgePosition.current=undefined}}>
          <div className="oe-workspace-conversation-content">{conversation}</div>
        </div>
      </section>
      <section id={mapId} className="oe-workspace-map" aria-label="数据地球" ref={mapPane} tabIndex={-1}
        onClickCapture={()=>{if (earth==="split") rememberLine();}}
        data-compact-tools={compactTools ? (toolsOpen ? "open" : "closed") : undefined}
        onKeyDown={event => {
          if (!toolsOpen || event.key !== "Escape" || event.defaultPrevented) return;
          event.stopPropagation(); setToolsOpen(false); toolsButton.current?.focus();
        }} aria-hidden={!panes.map} inert={!panes.map}>
        {compactTools && <button ref={toolsButton} type="button" className="oe-workspace-tool-switch" aria-label="地图工具"
          data-map-occluder aria-expanded={toolsOpen} onClick={() => setToolsOpen(!toolsOpen)}>
          {toolsOpen ? <X size={18} /> : <SlidersHorizontal size={18} />}
        </button>}
        {map}
      </section>
      <section id={readingId} className="oe-workspace-reading" aria-label="资料与依据" ref={reader} tabIndex={-1}
        aria-hidden={!panes.reading} inert={!panes.reading} onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.keyCode === 229 || !onBack) return;
          event.preventDefault();
          event.stopPropagation();
          onBack();
        }}>
        {(onBack || readingTitle) && <header className="oe-workspace-reading-header">
          {onBack && <button type="button" className="oe-workspace-icon-button" aria-label="返回" ref={element => {
            back.current = element;
            if (readingBackRef) readingBackRef.current = element;
          }}
            onClick={onBack}><ArrowLeft aria-hidden="true" />{searching && <span>返回全球</span>}</button>}
          {readingTitle && <h2>{searching ? "研究与数据检索" : readingTitle}</h2>}
          {canvas && onToggleCanvas && !narrow && <button type="button" className="oe-workspace-icon-button oe-workspace-canvas-toggle"
            aria-label={canvas === "wide" ? "还原与地球并排" : "放大画布"} onClick={onToggleCanvas}>
            {canvas === "wide" ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
          </button>}
        </header>}
        <div className="oe-workspace-reading-scroll">{reading}</div>
      </section>
      {earth && <button type="button" className="oe-earth-toggle" ref={toggle} data-located={!!earthLocated}
        aria-label={returnLabel} aria-controls={mapId} aria-expanded={earth!=="edge"} title={returnLabel}
        onPointerDown={e=>{
          if(!e.isPrimary || e.button!==0)return;
          edgeDrag.current=e.clientX;e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerCancel={()=>{edgeDrag.current=null;}}
        onClick={e=>{
          const dx=e.detail && edgeDrag.current!==null ? e.clientX-edgeDrag.current : 0;
          edgeDrag.current=null;
          if(earth==="edge") switchEarth(dx < -window.innerWidth*.7 ? "wide":"split");
          else if(earth==="wide") switchEarth("split");
          else switchEarth(dx < -70 ? "wide":"edge");
        }}>
        <span>{earth==="edge"?<ChevronLeft/>:<ChevronRight/>}{earth==="wide" && "返回对话"}</span>
      </button>}
      <div className="oe-workspace-divider" hidden={!showSplit} role="separator" tabIndex={0}
        aria-label="调整对话与地图宽度" aria-orientation="vertical" aria-controls={readingWithMap ? readingId : conversationId}
        aria-valuenow={Math.round(split * 10) / 10} aria-valuemin={splitMinimum} aria-valuemax={splitMaximum}
        onKeyDown={changeSplit} onPointerDown={startSplit} onPointerMove={moveSplit}
        onPointerUp={endSplit} onPointerCancel={endSplit} onLostPointerCapture={endSplit} />
    </div>
    <div className="oe-workspace-dock" ref={dock}>
      <div className="oe-workspace-left-status" hidden={!leftStatus || layout === "home" || narrow}>
        {!narrow && leftStatus}
      </div>
      <div className="oe-workspace-composer-slot" hidden={hideDock}>{composer}</div>
      <div className="oe-workspace-right-status" hidden={!rightStatus || !panes.map}>{rightStatus}</div>
    </div>
  </main>;
}
