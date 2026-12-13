import {AccountButton} from "./components/AccountGate";
import {usePresentation} from "./shell/use-presentation";
import {Start} from './shell/Start';
import {Split,Surface,useShell} from './shell/Surface';
import { useState, useEffect, useLayoutEffect, useRef, useCallback, lazy, Suspense, type CSSProperties } from "react";
import { SettingsPage } from "./components/SettingsPage";
import { useDataAccessNavigation } from "./components/use-data-access-navigation";
import { ArrowLeft, Globe, Rows3, BookOpen, Settings, X, Info, Menu } from "lucide-react";
import { useWorkspace, WorkspaceProvider } from "./domain/store";
const HourlyMap=lazy(()=>import("./shell/Hourly").then(m=>({default:m.HourlyMap})));
const GlobeView = lazy(() =>
  import("./components/GlobeView").then((m) => ({ default: m.GlobeView })),
);
const DiscoverView = lazy(() =>
  import("./components/DiscoverView").then((m) => ({
    default: m.DiscoverView,
  })),
);
const CasesView = lazy(() =>
  import("./components/CasesView").then((m) => ({ default: m.CasesView })),
);

import { useChatLayout } from "./components/ChatBoundary";
import { ChatPanel } from "./components/ChatPanel";
import {useHainaPublicLayer,type HainaPublicLayer} from "./components/use-haina-public-layer";
import { DatasetInspector } from "./components/DatasetInspector";
import { DataInspector } from "./components/DataInspector";
import { EvidenceReader } from "./components/EvidenceReader";
import { SourcePreviewOutlet,SourcePreviewProvider } from "./components/SourcePreviewHost";

import type { View } from "./domain/types";
import { version } from "../package.json";

const productGoal = "让地球成为一个整体，可被理解，可被计算";
const promoHome = new URL(`http://${location.hostname}:5176/`);
const fromPromo = Boolean(document.referrer) && new URL(document.referrer).origin === promoHome.origin;

const nav: { id: View; label: string; icon: typeof Globe }[] = [
  { id: "earth", label: "数据地球", icon: Globe },
  { id: "discover", label: "数据触达", icon: Rows3 },
  { id: "cases", label: "案例", icon: BookOpen },
];
function Workspace() {
  const { state: s, resultLink, patch, openCatalog, openEarth, openMappedCatalog } = useWorkspace();
  const shell=useShell();
  const legacyHaina=useHainaPublicLayer(s.view==="earth" && !s.linkStatus && !s.globeLayers.length ? s.publicLayer : null);
  const [layerHaina,setLayerHaina]=useState<HainaPublicLayer|null>(null);
  const haina=layerHaina?.catalogue.manifest?.datasetId===s.publicLayer?.id&&layerHaina
    ? layerHaina : legacyHaina;
  const [dataAccessNavigation] = useDataAccessNavigation();
  const [about, setAbout] = useState(false);
  const [mapToolsHost, setMapToolsHost] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!mapToolsHost) return;
    const app = mapToolsHost.closest<HTMLElement>(".app");
    const resize = new ResizeObserver(() => {
      app?.style.setProperty("--map-tools-height", mapToolsHost.offsetHeight + "px");
    });
    resize.observe(mapToolsHost);
    return () => { resize.disconnect(); app?.style.removeProperty("--map-tools-height"); };
  }, [mapToolsHost]);
  const [previewOverride, setPreviewOverride] = useState<{
    sessionId:typeof s.sessionId; inspector:typeof s.inspector; evidence:typeof s.evidence; visible:boolean;
  }>();
  const [compactNavigation,setCompactNavigation]=useState(false);
  const chatMaximized = shell.value.layout==="chat";
  useEffect(()=>{
    if(!compactNavigation)return
    const dismiss=(event:PointerEvent)=>{
      if(event.target instanceof Element&&!event.target.closest('#workspace-navigation,.workbench-menu-toggle'))setCompactNavigation(false)
    }
    document.addEventListener('pointerdown',dismiss)
    return ()=>document.removeEventListener('pointerdown',dismiss)
  },[compactNavigation])
  const hasPreviewContent = Boolean(s.inspector || s.evidence);
  const previewOpen = previewOverride?.sessionId===s.sessionId &&
    previewOverride.inspector===s.inspector && previewOverride.evidence===s.evidence
    ? previewOverride.visible : hasPreviewContent;
  const openSourcePreview=useCallback(()=>setPreviewOverride(undefined),[]);
  const docked = s.chatOpen && previewOpen;
  // A locate command must reveal GeoView even if the source drawer just
  // returned its inspector to the dock. Preserve the preview for reopening.
  const lastReveal=useRef(s.mapRevealId);
  useLayoutEffect(()=>{
    if(lastReveal.current===s.mapRevealId)return;
    lastReveal.current=s.mapRevealId;
    if(!s.mapRevealId || s.view!=="earth" || shell.value.paired)return;
    if(hasPreviewContent)setPreviewOverride({sessionId:s.sessionId,inspector:s.inspector,evidence:s.evidence,visible:false});
    if(shell.value.active)shell.value.show("");
    if(shell.value.hourly)shell.value.setHourly(null);
    if(shell.value.layout==="chat")shell.value.layoutTo("both");
  },[s.mapRevealId,s.view,s.sessionId,s.inspector,s.evidence,hasPreviewContent,shell.value]);
  usePresentation(shell.value,docked);
  const chatLayout = useChatLayout(s.chatOpen,chatMaximized,docked,s.view==="earth");
  const stacked = s.chatOpen && chatLayout.overlay && (s.view==="earth" || chatMaximized);
  useEffect(()=>{setCompactNavigation(false);},[stacked]);
  const showWorkspace=()=>{
    shell.value.show("");shell.value.setHourly(null);
    setCompactNavigation(false);
  };
  const {x,y,height}=chatLayout.frame;
  const {previewWidth}=chatLayout;
  const previewLeft=x-previewWidth-10;
  const workspaceStyle=docked&&!stacked ? {
    ...chatLayout.style,
    "--preview-left": previewLeft+"px",
    "--preview-top": y+"px",
    "--preview-width": previewWidth+"px",
    "--preview-height": height+"px",
  } as CSSProperties : chatLayout.style;
  const inspector=s.inspector && <DatasetInspector haina={haina} docked={s.chatOpen} visible={!s.chatOpen||docked}
    key={"assetId" in s.inspector ? s.inspector.assetId :
      "catalogueRecord" in s.inspector ? s.inspector.catalogueRecord.id :
      "batch" in s.inspector ? s.inspector.batch.title : "comparison"}/>;
  const [settings,setSettings] = useState(location.hash === "#/settings");
  useEffect(()=>{
    const update=()=>setSettings(location.hash === "#/settings");
    window.addEventListener("hashchange",update);
    return ()=>window.removeEventListener("hashchange",update);
  },[]);
  const openSettings=()=>{
    history.pushState({...history.state,fromWorkspace:true},"","#/settings");
    setSettings(true);
  };
  const closeSettings=()=>{
    if (history.state?.fromWorkspace) history.back();
    else {history.replaceState(history.state,"",location.pathname+location.search);setSettings(false);}
  };
  if (s.linkStatus) return (
    <main className="loading-surface" role={s.linkStatus === "failed" ? "alert" : "status"}>
      {s.linkStatus === "loading" ? "正在载入这批结果…" : <section>
        <h1>无法打开这批结果</h1><p>{s.error}</p>
        <button onClick={() => location.reload()}>重试读取</button>
        <button onClick={() => { patch({linkStatus:null, error:null}); openCatalog(); }}>浏览全部资料</button>
      </section>}
    </main>
  );
  return (<Surface.Provider value={{...shell.value,show:id=>{
      if(id&&docked)setPreviewOverride({sessionId:s.sessionId,inspector:s.inspector,evidence:s.evidence,visible:false});
      shell.value.show(id);
    }}}>
    <Start publication={s.paperFeed?.revision} visible={shell.atHome&&!settings} enter={shell.enter} resume={shell.started} busy={shell.busy} error={s.error}/>
    <SourcePreviewProvider frame={s.chatOpen?{x:0,y:64,width:innerWidth*shell.ratio/100,height:innerHeight-64}:null} hasPreview={docked&&hasPreviewContent}
    onOpenPreview={openSourcePreview}>
    {settings && <SettingsPage onBack={closeSettings} resetLayout={()=>{chatLayout.reset();shell.resize(42);shell.value.layoutTo("both")}}/>}
    <div {...shell.targets} inert={settings||shell.atHome} aria-hidden={settings||shell.atHome||undefined}
      data-paired={shell.value.paired && docked} data-landing={shell.atHome} data-layout={shell.value.layout} data-view={s.view} data-overlay={!!shell.value.active}
      className={[
        "app oe-shell",
        !s.chatOpen && "chat-collapsed",
        chatMaximized && "chat-maximized",
        chatLayout.resizing && "chat-resizing",
        chatLayout.moving && "chat-moving",
        docked && "workbench-docked",
        stacked && "workbench-stacked",
        !s.chatOpen && previewOpen && s.evidence && (s.inspector || s.dataView) && "preview-with-data",
      ]
        .filter(Boolean)
        .join(" ")}
      style={{...workspaceStyle,"--split":shell.ratio+"%"} as CSSProperties}
    >
      <header className="app-header">
        <button
          className="wordmark"
          onClick={shell.home}
          aria-label="OneEarth 首页"
        >
          <img
            src="/atlas/OneEarth.png"
            alt="OneEarth"
            width="853"
            height="244"
          />
        </button>
        <div className="header-actions">
          {<button className="workbench-menu-toggle" type="button" aria-label="工作台菜单"
            aria-expanded={compactNavigation} aria-controls="workspace-navigation"
            onKeyDown={event=>{if(event.key==="Escape")setCompactNavigation(false);}}
            onClick={()=>setCompactNavigation(!compactNavigation)}><Menu size={18}/></button>}
          {resultLink.notice && <small role="status">{resultLink.notice}
            {!resultLink.notice.startsWith("正在") && <button onClick={resultLink.retry}>重试保存链接</button>}
          </small>}
          {fromPromo && <a className="promo-home-link" href={promoHome.href}>
            <ArrowLeft size={14} aria-hidden="true" />
            返回主页
          </a>}

        </div>
      </header>
      <nav id="workspace-navigation" className="app-nav" aria-label="主导航" data-compact-open={compactNavigation}
        onKeyDown={event=>{
          if(event.key!=="Escape" || event.defaultPrevented)return;
          event.preventDefault();
          setCompactNavigation(false);
          document.querySelector<HTMLElement>(".workbench-menu-toggle")?.focus();
        }}>
        {nav.filter(({ id }) => id !== "discover" || dataAccessNavigation).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            aria-label={label}
            title={label}
            className={s.view === id ? "active" : ""}
            aria-current={s.view === id ? "page" : undefined}
            onClick={()=>{
              showWorkspace();
              if(id==="discover")openMappedCatalog();
              else if(id==="earth")openEarth();
              else patch({view:id,evidence:null});
              shell.value.layoutTo(id==="earth"?"both":"canvas");
            }}
          >
            <Icon size={21} strokeWidth={1.6} />
            <span>{label}</span>
          </button>
        ))}
        <div className="nav-bottom">
          <AccountButton />
          <button onClick={()=>{setCompactNavigation(false);setAbout(!about)}}><Info size={19}/><span>关于 OneEarth</span></button>
          <button className="model-settings-trigger" title="设置" aria-label="设置" onClick={()=>{setCompactNavigation(false);openSettings();}}><Settings size={19}/><span>设置</span></button>
        </div>
      </nav>
      <Split value={shell.ratio} resize={shell.resize}/>
      <div id="oe-composer" ref={shell.setComposer} />
      <div id="oe-stage" ref={shell.setStage} hidden={!shell.value.active || docked}/>
      <main className="main-workspace" inert={s.chatOpen && !shell.value.paired && (docked || !!shell.value.active || chatMaximized)}>
        <div className="main-surface">
          <Suspense
            fallback={<div className="loading-surface">正在载入空间数据…</div>}
          >
            {shell.value.hourly&&s.view==="earth"?<HourlyMap/>:s.view === "discover" ? (
              <DiscoverView />
            ) : s.view === "cases" ? (
              <CasesView />
            ) : (
              <GlobeView haina={legacyHaina} onLayerHaina={setLayerHaina}
                compactCanvas={stacked || (shell.value.layout==="both" && innerWidth<1150)}
                compactWindControls={chatLayout.overlay || docked}
                rightInset={0} toolsHost={mapToolsHost} />
            )}
          </Suspense>
        </div>
        {s.inspector ? !s.chatOpen && previewOpen && inspector : (
          s.view === "earth" && <DataInspector />
        )}
        {s.view === "earth" && ((!s.chatOpen && s.inspector) || s.dataView) && <div className="map-tools-dock" ref={setMapToolsHost} />}
      </main>
      {s.chatOpen && (docked || hasPreviewContent) && <SourcePreviewOutlet><div className="workbench-preview" id="workbench-preview" hidden={!docked}>
        {inspector}
        <EvidenceReader docked visible={docked}/>
        {!hasPreviewContent && <section className="workbench-preview-empty" aria-label="资料预览">
          <h2>资料预览</h2>
          <button className="workbench-preview-dismiss" type="button" aria-label="关闭资料预览"
            onClick={()=>setPreviewOverride({sessionId:s.sessionId,inspector:s.inspector,evidence:s.evidence,visible:false})}><X size={16}/></button>
          <p>从回答或「来源与依据」打开资料。</p>
        </section>}
      </div></SourcePreviewOutlet>}
      <ChatPanel historyRequest={shell.historyRequest} layout={chatLayout} stacked={stacked} previewOpen={docked}
        onTogglePreview={()=>setPreviewOverride({sessionId:s.sessionId,inspector:s.inspector,evidence:s.evidence,visible:!previewOpen})}
        maximized={chatMaximized} onToggleMaximized={()=>shell.value.layoutTo(chatMaximized?"both":"chat")}/>
      {!s.chatOpen && previewOpen && <EvidenceReader />}
      {s.error && (
        <div className="error-notice" role="alert">
          <Info size={16} />
          <span>{s.error}</span>
          <button onClick={() => patch({ error: null })} aria-label="关闭提示">
            <X size={14} />
          </button>
        </div>
      )}
      {about && (
        <div className="about-popover">
          <button onClick={() => setAbout(false)} aria-label="关闭版本说明">
            <X size={14} />
          </button>
          <header className="about-heading">
            <img
              className="about-brand"
              src="/atlas/OneEarth.png"
              alt="OneEarth"
            />
          </header>
          <div className="about-story">
            <p>OneEarth 持续推动多源开放数据的时空对齐与关联，并为异构数据构建统一表征。</p>
          </div>
          <p className="about-goal"><span>目标：</span><strong>{productGoal}。</strong></p>
          <p className="about-release">
            当前版本 v{version} · <span>评测报告（待发布）</span>
          </p>
        </div>
      )}
    </div>
  </SourcePreviewProvider></Surface.Provider>);
}
export default function App() {
  return (
    <WorkspaceProvider>
      <Workspace />
    </WorkspaceProvider>
  );
}
