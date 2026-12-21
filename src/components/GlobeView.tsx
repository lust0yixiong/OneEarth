import {defaultHomeQuestions,type PublishedHomeQuestion,type QuestionRotationPage} from "../domain/chat-home";
import {paintQuestionAnchors,questionAnchorArcs,questionAnchorRadius,type QuestionAnchorFrame} from "../globe/desktop-question-anchors";
import {useHomeQuestionRotation} from "./use-home-question-rotation";
import type {DesktopPlace} from "../shell/desktop-place";
import {desktopPlace} from "../shell/desktop-place";
import {emptyFilters as desktopEmptyFilters} from "../domain/spatial";
import {ActionIcon} from "../shell/ActionIcon";
import { accountLocal, hasAccount } from "../domain/account-runtime";
import {GridResult} from "../shell/GridResult";
import {FocusView} from "../shell/FocusView";
import {selectionStatus} from "../shell/selection-status";
import {useSurface} from "../shell/context";
import {isImeKey} from "../domain/ime-key";
import {useResearchRegionView} from "./use-research-region-view";
import {visibleCatalogueEntityIds} from "../domain/catalogue-frame-observation";
import {localLayerObservationRevisions,type LayerObservationRef} from "../domain/layer-observations";
import {samePublishedRaster,type PublishedRasterPresentation,type PublishedRasterTarget} from "../domain/published-raster-observation";
import type {CatalogueFrameObservation} from "../domain/catalogue-presentation";
import {c40CityFlight,datasetLayerFromView} from "../domain/globe-dataset-layers";
import { createPortal } from "react-dom";
import {HainaPublicLayerLegend} from "./HainaPublicLayerLegend";
import type {HainaPublicLayer} from "./use-haina-public-layer";
import {GlobeLayerMenu} from "./GlobeLayerMenu";
import {GlobeLayerResources,useGlobeLayerResources} from "./GlobeLayerResources";
import {useHainaViirsSample,useHainaViirsTiles} from "./use-haina-viirs";
import {coverageCamera,hainaPatchView,type HainaPatch} from "../domain/haina-published-raster";
import {ResearchRegionLayer} from "./ResearchRegionLayer";
import {gridScope,timeScope} from "../domain/question-scope";
import {attachCoverageScope,CoverageScopeChanged} from "../domain/coverage-attachment";
import {RainfallControls} from "./RainfallControls";
import {publishedRainPeriod} from "../domain/rain-catalog";
import {rainCoverageLabel, refreshRainCatalog, useRainCatalog} from "./use-rain-catalog";
import {useCatalogRevision} from "./use-catalog-revision";
import {answerEvidence,answerPinReference} from "../domain/answer-map";
import {useFieldData} from "./use-field-data";
import {useC40Layer} from "./use-c40-layer";
import {useForestLayer} from "./use-forest-layer";
import {datasetLayers,globeCases,layerFrameCount,type C40City} from "../domain/regional-cases";
import type {WorkspaceViewAction, WorkspaceViewChoice, WorkspaceViewContext, WorkspaceViewPublication} from "../domain/workspace-view-context";
import type {CesiumDatasetPick} from "../globe/cesium-dataset-layers";
import {sampleField,palettes} from "../globe/regional-layer";
import { GridDataPopover } from "./GridDataPopover";
import {GridHoverOverview} from "./GridHoverOverview";
import {indexGridAccess} from "../domain/grid-hover-summary";
import type {GridHover} from "../globe/grid-hover";
import {productKey,checkedScenes,observationUnit,products,backgroundCoverageProduct,globalProduct} from "../domain/product-distribution";
import {LayerTime} from "../shell/LayerTimeHost";
import {GlobeTimeline} from "./GlobeTimeline";
import {ForestTimeline} from "./ForestTimeline";
import {observationBatchCamera,observationById,observationStamp} from "../domain/push-observations";
import {
  selectedDistribution,
  makeCandidates,
  includesArea,
  spatialGroups,
  sceneScale,
  makeMappedCandidates,
  outsideMappedSelection,
} from "../domain/results";
import {
  assets,
  distinctAssets,
  assetById,
  activeHainaRecordVersion,
  assetIdentity,
  identitiesForRecords,
  catalogRevision,
} from "../domain/datasets";
import { BatchSpatialSummary } from "./BatchSpatialSummary";
import { WindControls, WindLegend } from "./WindControls";
import { BASEMAPS, basemapBbox, basemapStyle, loadBasemap, type BasemapId } from "../globe/basemaps";
import type { GeoImageFrame } from "../globe/geo-image-layer";
import {
  getWindData,
  loadWindData,
  windForecastHours,
  windFrame,
  windManifest,
  windTimeLabel,
  windVector,
} from "../domain/wind";
import { DatasetActions } from "./DatasetActions";
import {
  frontsFor,
  dataSelection,
  variableInfo,
  selectedStation,
  ctdSamples,
} from "../domain/visualization";
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Globe,
  RefreshCw,
  MapPin,
  LocateFixed,
  Plus,
  Minus,
  ChevronDown,
  X,
  ArrowUpRight,
  List,
  Layers,
  Info,
  PanelRight,
  Focus,
} from "lucide-react";
import { createRenderer, type FrameInfo, type GlobeLayerRender, type Scene } from "../globe/renderer";
import { createCesiumRenderer } from "../globe/cesium-renderer";
import { cesiumLimitLabels, strictCesiumMode } from "../globe/cesium-mode";
import { useWorkspace } from "../domain/store";
import { caseById } from "../domain/catalog";
import {
  cellAt,
  emptyFilters,
  getModel,
  fitCamera,
  localEntries,
} from "../domain/spatial";
import { useGeoOrientation } from "./use-geo-orientation";
import type { CandidateSet, Coordinate, MapLayer, Selection, VisualizationState } from "../domain/types";
import { useWindTheme } from "../domain/wind-theme";
import {DistributionModePicker} from "./DistributionModePicker";
import {DistributionLegend} from "./DistributionLegend";
import {useDistributionMode} from "./use-distribution-mode";
import {distributionModes,distributionModeIds,distributionModeRestriction,supportsDistributionMode,resolveDistributionMode,type DistributionContext} from "../domain/distribution-modes";
import {countBand} from "../domain/distribution-heat";

type ObservedLayerPick=Extract<CesiumDatasetPick,{kind:"rain"|"ctd"|"glacier-front"}>;
type ObservedLayerTarget=
  | {hit:Extract<ObservedLayerPick,{kind:"rain"}>;selection:Selection;year:number;month:number;sourceRevision:string}
  | {hit:Extract<ObservedLayerPick,{kind:"ctd"}>;selection:Selection;targetDepth:number}
  | {hit:Extract<ObservedLayerPick,{kind:"glacier-front"}>;selection:Selection;view:NonNullable<Scene["dataView"]>};

function layerControl(id: string, label: string, options: WorkspaceViewChoice[], value: string, ordered: boolean) {
  const current = options.find(option => option.id === value);
  return current ? [{id, label, options, current, ordered}] : [];
}

function rasterSelection(id:string,cities:ReturnType<typeof useC40Layer>,dates:ReturnType<typeof useForestLayer>) {
  if(id==="c40" && cities.city && cities.revision) return {
    target:{datasetId:datasetLayers.c40,valueId:cities.city.id,publicationRevision:cities.revision},
    image:cities.image, failed:cities.frameError,
  };
  if(id==="forest" && dates.frame && dates.revision) return {
    target:{datasetId:datasetLayers.forest,valueId:dates.frame.date,publicationRevision:dates.revision},
    image:dates.image, failed:dates.imageError,
  };
}

const desktopFilters=desktopEmptyFilters();
export function GlobeView({haina:legacyHaina,onLayerHaina,rightInset=0,compactCanvas=false,compactWindControls=false,toolsHost,
  desktopEntry=false,desktopLanding=false,onDesktopSelect,desktopQuestions,desktopQuestionItems,desktopQuestionRotation,selectedQuestionPositions,onDesktopQuestion,desktopDirectory,desktopQuestionBrowse=false,desktopDirectoryStatusRef}:{
  haina:HainaPublicLayer;onLayerHaina?:(haina:HainaPublicLayer|null)=>void;rightInset?:number;compactCanvas?:boolean;compactWindControls?:boolean;toolsHost?:HTMLElement|null;
  desktopEntry?:boolean;desktopLanding?:boolean;onDesktopSelect?:(selection:NonNullable<Scene["selection"]>)=>void;
  desktopQuestions?:readonly string[];desktopQuestionItems?:readonly PublishedHomeQuestion[];
  desktopQuestionRotation?:QuestionRotationPage;
  selectedQuestionPositions?:PublishedHomeQuestion;
  onDesktopQuestion?:(query:string,published?:PublishedHomeQuestion)=>void;
  desktopDirectory?:DesktopPlace;desktopQuestionBrowse?:boolean;desktopDirectoryStatusRef?:(node:HTMLDivElement|null)=>void;
}) {
  const {
    state: s,
    patch,
    setFilters,
    attachScope, adoptCurrentResearchRange,
    openVisualization,inspectAsset,inspectCandidates,flyToGrid,focusAnswerEvidence,flyToEvidence,
    leaveDetail, registerWorkspaceSurface, noteManualNavigation, reportGlobeCamera, focusGlobeLayer, setGlobeLayerVisible, observePublishedRasters,observeCatalogueFrame,
    settleCatalogueFlight,cancelCatalogueFlight,
  } = useWorkspace();
  const flyToResearchRegion=useResearchRegionView();
  const stackMode=s.globeLayers.length>0;
  const visibleLayers=useMemo(()=>s.globeLayers.filter(layer=>layer.visible),[s.globeLayers]);
  const focusedLayer=visibleLayers.find(layer=>layer.id===s.globeLayerFocus);
  const {resources,report}=useGlobeLayerResources();
  const resource=focusedLayer&&resources.get(focusedLayer.id)?.resource;
  const focusedResource=resource?.selection===focusedLayer?.selection?resource:undefined;
  const layerHaina=focusedResource?.kind==="public"?focusedResource.haina:null;
  const haina=layerHaina??legacyHaina;
  useLayoutEffect(()=>{onLayerHaina?.(layerHaina);},[onLayerHaina,layerHaina]);
  useEffect(()=>{
    if(focusedLayer?.kind==="field"&&focusedLayer.selection.id!=="c40"&&s.globeLayerFit===focusedLayer.id)
      patch({globeLayerFit:null});
  },[focusedLayer,s.globeLayerFit,patch]);
  const visibleWind=stackMode?visibleLayers.some(layer=>layer.kind==="wind"):!!s.visualization;
  const orientation=useGeoOrientation(s.camera.center,s.camera.zoom);
  const locationBar=useRef<HTMLDivElement>(null);
  const [locationBottom,setLocationBottom]=useState(100);
  useEffect(()=>{
    const element=locationBar.current;if(!element)return;
    const measure=()=>setLocationBottom(element.offsetTop+element.offsetHeight+12);
    const observer=new ResizeObserver(measure);observer.observe(element);measure();
    return ()=>observer.disconnect();
  },[]);
  const geoOrientation=orientation.locate;
  const revision=useCatalogRevision();
  const activeAnswer=s.messages.find(m=>m.id===s.mapResult?.answerId) ??
    (s.pendingMapPresentation?.id===s.mapResult?.answerId ? s.pendingMapPresentation : null);
  const answerReferences=useMemo(()=>activeAnswer?.answerNotes?.references
    ? activeAnswer.answerNotes.references.flatMap((r,i)=>r.kind==="asset"?[{assetId:r.id,number:i+1}]:[])
    : (activeAnswer?.answerNotes?.sources || []).map((r,i)=>({assetId:r.id,number:i+1})),[activeAnswer]);
  const focusedBatch=useMemo(()=>s.mapResult?{...s.mapResult,filters:s.filters,layer:s.layer}:null,[s.mapResult,s.filters,s.layer]);
  const mappedEvidence=useMemo(()=>focusedBatch?answerEvidence(focusedBatch):new Map(),[focusedBatch,revision]);
  const catalogueMembership=!!s.mapResult?.selection&&s.mapResult.resultBatch?.kind==="catalogue"&&
    s.mapResult.resultBatch.channels.some(channel=>channel.source==="authoritative-grid-catalogue"&&(channel.status==="done"||channel.status==="partial"));
  const focusedEvidence=useMemo(()=>focusedBatch && s.mapFocus && s.mapFocus.answerId===focusedBatch.answerId
    ? mappedEvidence.get(s.mapFocus.assetId):undefined,[focusedBatch,s.mapFocus,mappedEvidence]);
  const windCanvas = useRef<HTMLCanvasElement>(null);
  const placePin = useRef<HTMLDivElement>(null);
  const [windLoad, setWindLoad] = useState({
    ready: !!getWindData(),
    error: "",
  });
  const [windRetry, setWindRetry] = useState(0);
  const [windTheme, changeWindTheme] = useWindTheme();
  const [mapOptionsOpen,setMapOptionsOpen]=useState(false);
  const mapFooter = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null),
    globeRoot=useRef<HTMLElement>(null),
    controls = useRef<HTMLDivElement>(null),
    cesiumHost = useRef<HTMLDivElement>(null),
    renderer = useRef<(ReturnType<typeof createRenderer> & {retryViirs?:()=>void;requestRasterFrame?:(observe:(targets:PublishedRasterTarget[])=>void)=>void}) | null>(null),
    cesiumFlight = useRef<ReturnType<typeof createCesiumRenderer>["flyTo"] | null>(null);
  useLayoutEffect(()=>{
    const root=globeRoot.current,toolbar=controls.current,footer=mapFooter.current;
    if(!root||!toolbar)return;
    const update=()=>{
      root.style.setProperty("--map-toolbar-height",toolbar.offsetHeight+"px");
      root.style.setProperty("--map-toolbar-width",toolbar.offsetWidth+"px");
      const bounds=root.getBoundingClientRect();
      const footerTop=footer&&root.contains(footer) ? footer.getBoundingClientRect().top-bounds.top : bounds.height;
      root.style.setProperty("--map-popover-bottom",Math.max(0,Math.min(footerTop,bounds.height)-8)+"px");
    };
    const observer=new ResizeObserver(update);
    observer.observe(toolbar,{box:"border-box"});
    if(footer)observer.observe(footer,{box:"border-box"});
    observer.observe(root,{box:"border-box"});
    update();
    return ()=>{
      observer.disconnect();
      root.style.removeProperty("--map-toolbar-height");
      root.style.removeProperty("--map-toolbar-width");
      root.style.removeProperty("--map-popover-bottom");
    };
  },[toolsHost,mapOptionsOpen,desktopDirectory,desktopQuestionBrowse]);
  const publicLayer=s.publicLayer;
  const basicCesiumScene = !s.caseId && s.overview !== "simulation" && !visibleLayers.length &&
    !s.publicLayer && !s.fieldLayer && !s.dataView && !s.visualization &&
    s.filters.source !== "constellation" && s.mapResult?.metric !== "scenes";
  const cesiumProof = strictCesiumMode ||
    (import.meta.env.VITE_ONEEARTH_CESIUM_PROOF === "1" && basicCesiumScene);
  const hainaView=haina.view;
  const hainaManifest=haina.catalogue.manifest;
  const viirsPublication=hainaManifest?.mode==="viirs"?hainaManifest:undefined;
  const hainaCoverage=hainaManifest?.mode==="coverage"?hainaManifest:undefined;
  const paintedRasters=useRef<{targets:PublishedRasterTarget[];at:number}>({targets:[],at:0});
  const [frame,setFrame]=useState<FrameInfo>({gridLabel:"H3 R2",level:2,visibleCells:0,loading:"",anchor:null});
  const desktopClick=useRef(onDesktopSelect);
  desktopClick.current=desktopLanding?onDesktopSelect:undefined;
  const questionCard=useRef<HTMLButtonElement>(null);
  const globeReady=desktopLanding&&(frame.desktopOpening===false||
    (cesiumProof&&canvas.current?.dataset.painted==="true"));
  const hasPublishedRound=!!desktopQuestionRotation?.total;
  const rotationQuestion=useHomeQuestionRotation(desktopQuestionRotation,globeReady,questionCard);
  const [questionIndex,setQuestionIndex]=useState(0);
  useEffect(()=>{
    if(!globeReady||hasPublishedRound||!(desktopQuestions?.length||desktopQuestionItems?.length))return;
    const timer=window.setInterval(()=>{
      if(document.visibilityState==="visible"&&!questionCard.current?.matches(":hover,:focus"))
        setQuestionIndex(i=>i+1);
    },5500);
    return ()=>clearInterval(timer);
  },[globeReady,hasPublishedRound,desktopQuestions,desktopQuestionItems]);
  const legacyFlightQuestions:{query:string;point?:Coordinate;published?:PublishedHomeQuestion}[]=desktopQuestionItems?.length
    ? desktopQuestionItems.map(published=>({query:published.title,published}))
    : (desktopQuestions??[]).flatMap(query=>{
      const place=desktopPlace(query);
      return place?[{query,point:place.center}]:[];
    });
  const flightQuestion:{query:string;point?:Coordinate;published?:PublishedHomeQuestion}|undefined=!globeReady?undefined
    :hasPublishedRound?rotationQuestion&&{query:rotationQuestion.title,published:rotationQuestion}
    :legacyFlightQuestions[questionIndex%legacyFlightQuestions.length];
  const anchoredQuestion=desktopLanding?flightQuestion?.published:selectedQuestionPositions;
  const publishedAnchors=anchoredQuestion?.anchors;
  const anchorIdentity=anchoredQuestion?JSON.stringify([anchoredQuestion.questionKey,anchoredQuestion.questionVersion,
    anchoredQuestion.source.namespace,anchoredQuestion.source.revision,anchoredQuestion.catalogue?.generation,anchoredQuestion.catalogue?.revision]):undefined;
  const publishedAnchorLayer=useRef<SVGSVGElement>(null);
  const desktopQuestionPaint=useRef<QuestionAnchorFrame|null>(null);
  useLayoutEffect(()=>{
    const layer=publishedAnchorLayer.current;
    if(!publishedAnchors?.length||!layer)return;
    const arcs=questionAnchorArcs(publishedAnchors);
    layer.setAttribute("opacity","0");
    layer.dataset.anchorState="pending";
    const animation={arcStarts:new WeakMap()};
    const reduceMotion=matchMedia("(prefers-reduced-motion: reduce)");
    desktopQuestionPaint.current=(project,width,height)=>paintQuestionAnchors(
      layer,questionCard.current,publishedAnchors,arcs,project,width,height,animation,performance.now(),reduceMotion.matches,
    );
    renderer.current?.render();
    return ()=>{
      desktopQuestionPaint.current=null;
      layer.setAttribute("opacity","0");
    };
  },[publishedAnchors,anchorIdentity,cesiumProof]);
  const questionPoint=flightQuestion?.point&&renderer.current?.projectVisible(flightQuestion.point);
  const viewWidth=canvas.current?.clientWidth??0;
  const questionX=questionPoint?Math.max(8,Math.min(viewWidth-222,questionPoint[0]+34)):0;
  const questionY=questionPoint?Math.max(14,questionPoint[1]-100):0;
  const legacyViirs=useHainaViirsTiles(!cesiumProof&&!stackMode?viirsPublication:undefined,frame.publicViewport);
  const decodedViirs=focusedResource?.kind==="public"?focusedResource.viirs:legacyViirs;
  const viirs=cesiumProof&&viirsPublication ? {
    ...decodedViirs, ready:frame.viirs?.ready??false, failed:frame.viirs?.failed??false, empty:frame.viirs?.empty??false,
    retry:()=>renderer.current?.retryViirs?.(),
  } : decodedViirs;
  const [hainaSample,setHainaSample]=useState<{view:typeof hainaView;point:Coordinate}|null>(null);
  const publicSample=hainaSample?.view===hainaView ? hainaSample?.point : undefined;
  const viirsSample=useHainaViirsSample(viirsPublication,publicSample);
  const chooseHainaPatch=(id:string)=>{
    if(!publicLayer || !hainaCoverage?.patches.some(patch=>patch.id===id))return;
    setHainaSample(null);
    if(haina.patch?.id===id)return;
    patch({publicLayer:{id:publicLayer.id,view:hainaPatchView(id),month:haina.month},globeLayerFit:"haina:"+publicLayer.id});
  };
  const chooseHainaMonth=(month:string)=>{
    if(!publicLayer||!hainaCoverage?.months.includes(month))return;
    setHainaSample(null);
    patch({publicLayer:{...publicLayer,month}});
  };
  const locateHaina=()=>{
    if(!hainaView||!hainaManifest)return;
    patch({camera:{center:hainaView.center,zoom:hainaView.zoom,reason:hainaManifest.title+" · "+hainaView.label},flight:null});
  };
  useEffect(()=>{
    if(!publicLayer||!hainaView||!hainaManifest)return;
    const fit=s.globeLayerFit==="haina:"+publicLayer.id;
    const normalizedMonth=hainaView.kind==="patch"?hainaView.month:undefined;
    const canonical=publicLayer.view!==hainaView.id||normalizedMonth!==publicLayer.month;
    if(!fit&&!canonical)return;
    patch({
      ...(fit?{globeLayerFit:null,camera:{center:hainaView.center,zoom:hainaView.zoom,reason:hainaManifest.title+" · "+hainaView.label},flight:null}:{}),
      ...(canonical?{publicLayer:{...publicLayer,view:hainaView.id,month:normalizedMonth}}:{})});
  },[publicLayer,hainaView,hainaManifest,patch,s.globeLayerFit]);
  const selectedLayer=s.fieldLayer;
  const focusedField=focusedResource?.kind==="field"?focusedResource:undefined;
  const legacyPublication=useRainCatalog(!stackMode&&selectedLayer?.id==="rain");
  const publication=focusedField?.publication??legacyPublication;
  const rainCatalog=publication.status==="ready"?publication.catalog:undefined;
  const rainPeriod=selectedLayer?.id==="rain" && rainCatalog
    ? publishedRainPeriod(rainCatalog,selectedLayer.year,selectedLayer.frame)
    : null;
  const needsRainPeriod=rainPeriod && selectedLayer
    && (selectedLayer.year!==rainPeriod.year || selectedLayer.frame!==rainPeriod.frame);
  const layer=focusedField?.layer ?? (needsRainPeriod && selectedLayer ? {...selectedLayer,...rainPeriod} : selectedLayer);
  useEffect(()=>{
    if(needsRainPeriod && layer)patch({fieldLayer:layer});
  },[needsRainPeriod,layer,patch]);
  const shell=useSurface();
  // Continue in exact-grid mode after an atlas pick unless a user preference exists.
  const [gridSession,rememberGrid]=useState<string>();
  useEffect(()=>{if(shell.atlasIndex)rememberGrid(s.sessionId);},[shell.atlasIndex,s.sessionId]);
  const [preferredStyle,setDistributionStyle]=useDistributionMode(desktopEntry || shell.atlasIndex || gridSession===s.sessionId ? "grid":undefined);
  const distributionContext:DistributionContext=s.mapResult?.selection?"fixed-cell":s.mapResult?.metric==="scenes"?"scenes":"catalog";
  const requestedDistribution = resolveDistributionMode(preferredStyle,distributionContext);
  const cesiumDistribution = strictCesiumMode && basicCesiumScene;
  const distributionStyle = cesiumProof && (!cesiumDistribution || requestedDistribution === "contours")
    ? "grid" : requestedDistribution;
  const fieldIds = stackMode
    ? visibleLayers.flatMap(item=>item.kind==="field"?[item.selection.id]:[])
    : s.fieldLayer?[s.fieldLayer.id]:[];
  const unsupportedCesium = strictCesiumMode ? [
    !cesiumDistribution && !s.dataView && s.mesh && "grid-mesh",
    cesiumDistribution && requestedDistribution === "contours" && "contours",
    fieldIds.some(id=>id!=="forest"&&id!=="c40"&&id!=="rain") && "field-raster",
    visibleLayers.length > 1 && fieldIds.some(id=>id==="rivers"||id==="lightning") && "layer-stack-picking",
    s.caseId && !s.dataView && !(s.caseId === "wind" && s.visualization) && "regional-case",
    s.overview === "simulation" && "simulation",
    s.filters.source === "constellation" && "constellation",
    s.mapResult?.metric === "scenes" && "observation-scenes",
  ].filter((limit): limit is string => typeof limit === "string") : [];
  const smoothedMode=distributionModes[distributionStyle].smoothed && !publicLayer && !layer && !s.caseId && !s.dataView && !s.visualization && s.overview==="catalog";
  const legacyFieldData=useFieldData(!stackMode?layer:null,!stackMode?rainCatalog:undefined);
  const fieldData=focusedField?.fieldData??legacyFieldData;
  const [animate,setAnimate]=useState(false);
  useEffect(()=>setAnimate(false),[layer?.id,layer?.year]);
  useEffect(()=>{
    if(!animate || !layer || layerFrameCount(layer.id)<=1 || !fieldData.field || fieldData.field.rain?.loading || fieldData.field.rain?.error)return;
    const timer=setTimeout(()=>patch({fieldLayer:{...layer,frame:fieldData.field?.rain?fieldData.field.rain.nextMonth(layer.frame):(layer.frame+1)%layerFrameCount(layer.id)}}),layer.id==="rain"?650:240);
    return ()=>clearTimeout(timer);
  },[animate,layer,fieldData.field,fieldData.revision,patch]);
  const forestLayer=layer?.id==="forest" ? layer : null;
  const legacyForest=useForestLayer(!stackMode?forestLayer:null,animate);
  const forest=focusedField?.forest??legacyForest;
  const forestMode=!!forestLayer;
  useEffect(()=>{
    if(!forestLayer || !animate || !forest.image || forest.index<0) return;
    const next=forest.manifest?.frames[forest.index+1];
    if(!next){setAnimate(false);return;}
    const timer=setTimeout(()=>patch({fieldLayer:{...forestLayer,date:next.date}}),900);
    return ()=>clearTimeout(timer);
  },[forestLayer,animate,forest.image,forest.index,forest.manifest,patch]);
  const c40Layer=layer?.id==="c40" ? layer : null;
  const legacyC40=useC40Layer(!stackMode?c40Layer:null);
  const c40=focusedField?.c40??legacyC40;
  const c40Mode=!!c40Layer;
  useEffect(()=>{
    const city=c40.city;
    if(!c40Layer||!city)return;
    const fit=!!focusedLayer && s.globeLayerFit===focusedLayer.id;
    const normalize=(c40Layer.city!==undefined&&c40Layer.city!==city.id)
      || (c40Layer.city===undefined&&c40Layer.frame!==0);
    if(fit||normalize)patch({
      ...(fit?{globeLayerFit:null,flight:c40CityFlight(city)}:{}),
      ...(normalize?{fieldLayer:{...c40Layer,city:city.id}}:{})});
  },[c40Layer,c40.city,focusedLayer,s.globeLayerFit,patch]);
  const fieldImage=forest.image ?? c40.image;
  const probe=layer && fieldData.field && (fieldData.field.rain || fieldData.field.data) && s.selection ? sampleField(layer.id,layer.frame,fieldData.field,s.selection.point,s.camera.zoom):null;
  const [basemapId,setBasemapId]=useState<BasemapId|null>(()=>{
    try{const stored=accountLocal().getItem("oneearth.basemap.v1");return BASEMAPS.some(style=>style.id===stored)?stored as BasemapId:null;}catch{return null;}
  });
  const [basemapFrame,setBasemapFrame]=useState<GeoImageFrame|null>(null);
  const [basemapOpen,setBasemapOpen]=useState(false);
  const [directoryPolicy,setDirectoryPolicy]=useState(false);
  const [directoryVisible,setDirectoryVisible]=useState(true);
  const directoryPolicyButton=useRef<HTMLButtonElement>(null);
  useEffect(()=>{setDirectoryVisible(true);},[desktopDirectory,desktopQuestionBrowse]);
  const catalogueMap=!desktopLanding&&!s.caseId&&!layer&&!publicLayer&&
    !s.visualization&&!s.dataView&&!stackMode&&s.overview==="catalog";
  const desktopCatalogue=!!desktopDirectory&&catalogueMap;
  const questionCatalogue=desktopQuestionBrowse&&catalogueMap;
  const catalogueControls=desktopCatalogue||questionCatalogue;
  function closeDirectoryPolicy(){
    if(!directoryPolicy)return false;
    setDirectoryPolicy(false);
    directoryPolicyButton.current?.focus({preventScroll:true});
    return true;
  }
  const layerMenuButton=useRef<HTMLButtonElement>(null);
  function closeLayerMenu(){
    setBasemapOpen(false);
    setDirectoryPolicy(false);
    layerMenuButton.current?.focus({preventScroll:true});
  }
  const [basemapError,setBasemapError]=useState("");
  const [basemapLoading,setBasemapLoading]=useState(false);
  const [viewportRevision,setViewportRevision]=useState(0);
  useEffect(()=>{
    const onResize=()=>setViewportRevision(value=>value+1);
    window.addEventListener("resize",onResize);
    return ()=>window.removeEventListener("resize",onResize);
  },[]);
  useEffect(()=>{
    try{basemapId?accountLocal().setItem("oneearth.basemap.v1",basemapId):accountLocal().removeItem("oneearth.basemap.v1");}catch{/* Private mode */}
  },[basemapId]);
  useEffect(()=>{
    if(!basemapId){setBasemapFrame(null);setBasemapError("");setBasemapLoading(false);renderer.current?.render();return;}
    const element=canvas.current;
    if(!element)return;
    const controller=new AbortController();
    setBasemapLoading(true);
    const timer=window.setTimeout(()=>{
      const bounds=basemapBbox(s.camera.center,s.camera.zoom,element.clientWidth,element.clientHeight);
      loadBasemap(basemapId,bounds,controller.signal).then(frame=>{
        if(controller.signal.aborted)return;
        setBasemapFrame(frame);setBasemapError("");setBasemapLoading(false);renderer.current?.render();
      }).catch(()=>{
        if(controller.signal.aborted)return;
        setBasemapError("底图暂时无法载入，已保留当前视图。");setBasemapLoading(false);
      });
    },380);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[basemapId,s.camera.center[0],s.camera.center[1],s.camera.zoom,s.chatOpen,viewportRevision]);
  useEffect(()=>{renderer.current?.render();},[basemapFrame]);
  const publicPoints=haina.data?.points;
  const publicImage=haina.data?.image;
  const publicRaster=publicImage||viirs.raster?hainaView?.id:undefined;
  const publicPick=(point:Coordinate,target?:HainaPatch)=>{
    if(target && hainaCoverage && target.id!==haina.patch?.id)chooseHainaPatch(target.id);
    else if(hainaView?.kind!=="points")setHainaSample({view:hainaView,point});
  };
  const rasterInputs:NonNullable<ReturnType<typeof rasterSelection>>[]=[];
  const drawLayers=stackMode?visibleLayers.map((entry):GlobeLayerRender=>{
    if(entry.kind==="public"){
      const loaded=resources.get(entry.id)?.resource;
      const ready=loaded?.kind==="public"&&loaded.selection===entry.selection?loaded:undefined;
      const focused=entry.id===s.globeLayerFocus;
      const manifest=ready?.haina.catalogue.manifest;
      return {id:entry.id,kind:entry.kind,selection:entry.selection,
        publicImage:ready?.haina.data?.image,publicPoints:ready?.haina.data?.points,
        publicPatches:manifest?.mode==="coverage"?manifest.patches:undefined,publicViirs:ready?.viirs.raster,
        publicViirsPublication:manifest?.mode==="viirs"?manifest:undefined,
        publicRaster:ready?.haina.view?.id,publicSample:focused?publicSample:undefined,publicPick:focused?publicPick:undefined};
    }
    if(entry.kind==="field"){
      const loaded=resources.get(entry.id)?.resource;
      const ready=loaded?.kind==="field"&&loaded.selection===entry.selection?loaded:undefined;
      const raster=ready && rasterSelection(entry.selection.id,ready.c40,ready.forest);
      if(raster)rasterInputs.push(raster);
      return {id:entry.id,kind:entry.kind,selection:ready?.layer??entry.selection,
        publishedRaster:raster?.target,image:ready?.forest.image??ready?.c40.image,texture:ready?.fieldData.texture,rain:ready?.fieldData.field?.rain};
    }
    return entry;
  }):undefined;
  const legacyRaster=!stackMode && layer && rasterSelection(layer.id,c40,forest);
  if(legacyRaster)rasterInputs.push(legacyRaster);
  const presentRasters=():PublishedRasterPresentation[]=>rasterInputs.flatMap<PublishedRasterPresentation>(({target,image,failed})=>{
    const last=paintedRasters.current;
    if(failed)return [{...target,state:"load-failed",observedAt:Date.now()} as const];
    if(!image)return [{...target,state:"loading",observedAt:Date.now()} as const];
    return last.targets.some(item=>samePublishedRaster(item,target))
      ? [{...target,state:"rendered",observedAt:last.at} as const] : [];
  });
  const rasterReading=useRef(presentRasters);
  rasterReading.current=presentRasters;
  useEffect(()=>observePublishedRasters(presentRasters()));
  const [observedLayerPick,setObservedLayerPick]=useState<ObservedLayerTarget|null>(null);
  const legacyLayer=stackMode?null:datasetLayerFromView(s);
  const selectedLayerId=focusedLayer?.id??legacyLayer?.id;
  const activeLayerPick=(()=>{
    if(!observedLayerPick||observedLayerPick.hit.layerId!==selectedLayerId||s.selection!==observedLayerPick.selection)return;
    if("month" in observedLayerPick)
      return layer?.id==="rain"&&layer.year===observedLayerPick.year&&layer.frame===observedLayerPick.month&&
        fieldData.field?.rain?.manifest.months[layer.frame]?.source.sha256===observedLayerPick.sourceRevision
        ? observedLayerPick : undefined;
    if("targetDepth" in observedLayerPick)
      return s.dataView?.kind==="ctd"&&s.dataView.stationId===observedLayerPick.hit.sample.name&&
        s.dataView.depth===observedLayerPick.targetDepth&&s.dataView.variable===observedLayerPick.hit.variable ? observedLayerPick : undefined;
    return s.dataView===observedLayerPick.view ? observedLayerPick : undefined;
  })();
  useEffect(()=>{
    if(observedLayerPick&&!activeLayerPick)setObservedLayerPick(null);
  },[observedLayerPick,activeLayerPick]);

  const onDatasetPick:Scene["onDatasetPick"]=(hit,grid)=>{
    const matchingLayer=visibleLayers.find(layer=>layer.id===hit.layerId);
    if(hit.kind==="wind"){
      if(matchingLayer?.kind==="wind" && matchingLayer.id!==s.globeLayerFocus)focusGlobeLayer(matchingLayer.id);
      return matchingLayer?.kind==="wind" || !stackMode&&s.visualization?.id===hit.layerId;
    }
    if(hit.kind==="rain"||hit.kind==="field"){
      const entry=matchingLayer?.kind==="field"?matchingLayer:legacyLayer?.kind==="field"&&legacyLayer.id===hit.layerId?legacyLayer:null;
      if(!entry)return false;
      const selection={id:cellAt(hit.point,grid),grid,point:hit.point};
      const loaded=resources.get(entry.id)?.resource;
      const ready=loaded?.kind==="field"&&loaded.selection===entry.selection?loaded:undefined;
      const field=ready?.layer??entry.selection;
      const month=(ready?.fieldData.field?.rain??(!stackMode?fieldData.field?.rain:undefined))?.manifest.months[field.frame];
      if(hit.kind==="rain"&&(field.id!=="rain"||field.year===undefined||!month))return false;
      if(stackMode&&entry.id!==s.globeLayerFocus)focusGlobeLayer(entry.id);
      patch({selection});
      setObservedLayerPick(hit.kind==="rain"&&field.year!==undefined&&month
        ? {hit,selection,year:field.year,month:field.frame,sourceRevision:month.source.sha256}:null);
      return true;
    }
    if(hit.kind==="ctd"||hit.kind==="glacier-front"){
      const entry=matchingLayer?.kind==="data"?matchingLayer:legacyLayer?.kind==="data"&&legacyLayer.id===hit.layerId?legacyLayer:null;
      if(!entry)return false;
      const view=entry.selection;
      const point=hit.kind==="ctd"?hit.sample.center:hit.point;
      const selection={id:cellAt(point,grid),grid,point};
      if(hit.kind==="ctd"&&view.kind==="ctd"){
        if(stackMode&&entry.id!==s.globeLayerFocus)focusGlobeLayer(entry.id);
        patch({selection,dataView:{...view,stationId:hit.sample.name}});
        setObservedLayerPick({hit,selection,targetDepth:view.depth});
        return true;
      }
      if(hit.kind==="glacier-front"&&view.kind==="front"){
        if(stackMode&&entry.id!==s.globeLayerFocus)focusGlobeLayer(entry.id);
        patch({selection});
        setObservedLayerPick({hit,selection,view});
        return true;
      }
      return false;
    }
    const entry=matchingLayer?.kind==="public"?matchingLayer:undefined;
    const resource=entry && resources.get(entry.id)?.resource;
    const source=resource?.kind==="public" && resource.selection===entry?.selection ? resource.haina
      : !stackMode && hit.layerId==="haina:"+publicLayer?.id ? haina : null;
    if(!source?.view || hit.kind==="point" && !source.data?.points?.some(point=>point.id===hit.pointId))return false;
    const focusChanged=entry && entry.id!==s.globeLayerFocus;
    if(focusChanged)focusGlobeLayer(entry.id);
    if(hit.kind==="point"){
      if(focusChanged){
        patch({publicLayer:{...entry.selection,point:hit.pointId}});
        if(assetById.has(entry.id))inspectDatasetLayer(entry.id,source.catalogue.manifest?.title??source.view.label,["实体数据","海纳专区"]);
      }else selectHainaPoint(hit.pointId);
    }else if(hit.patch && hit.patch.id!==source.patch?.id){
      const selected=entry?.selection??publicLayer;
      if(!selected)return false;
      setHainaSample(null);
      patch({publicLayer:{...selected,view:hainaPatchView(hit.patch.id),month:source.month},globeLayerFit:hit.layerId});
    }else{
      setHainaSample({view:source.view,point:hit.point});
    }
    return true;
  };
  const scene={...s,datasetLayers:drawLayers,datasetFocus:s.globeLayerFocus,onDatasetPick,
    desktopEntry, desktopLanding, desktopAtlas:desktopLanding||desktopCatalogue, catalogueVisible:!catalogueControls||directoryVisible,
    desktopQuestionFrame:publishedAnchors?.length?
      (...args:Parameters<QuestionAnchorFrame>)=>desktopQuestionPaint.current?.(...args)??false:undefined,
    researchRegion:publicLayer?null:s.researchRegion,publicPoints,publicImage,publicRaster,publicSample,publicPick,
    publicPatches:hainaCoverage?.patches,publicViirs:viirs.raster,publicViirsPublication:viirsPublication,
    catalogStyle:distributionStyle,rightInset,compactCanvas,windTheme,answerReferences,
    fieldTexture:fieldData.texture,fieldImage,fieldRaster:legacyRaster?legacyRaster.target:undefined,fieldRain:fieldData.field?.rain,basemap:basemapFrame,basemapId:basemapId??undefined,
    ...(desktopLanding ? {caseId:null, mapResult:null, selection:null, fieldLayer:null, publicLayer:null,
      dataView:null, visualization:null, researchRegion:null, overview:"catalog" as const, gridSystem:"h3" as const,
      datasetLayers:undefined, basemap:null, filters:desktopFilters, catalogStyle:"grid" as const, mesh:true} : {})};
  const latest=useRef(scene);
  latest.current=scene;
  const c = caseById(s.caseId);
  const [gridList, setGridList] = useState<CandidateSet | null>(null);
  const scopeRequest=useRef<AbortController | null>(null);
  useEffect(()=>{
    return ()=>{
      if (scopeRequest.current) {
        scopeRequest.current.abort();
        scopeRequest.current=null;
        patch({attachingMapScope:false});
      }
    };
  },[s.sessionId,patch]);
  const [hover,setHover]=useState<GridHover|null>(null);
  const listButton = useRef<HTMLButtonElement>(null);
  const closeGridList = () => {
    setGridList(null);
    requestAnimationFrame(() => listButton.current?.focus({preventScroll:true}));
  };
  useLayoutEffect(()=>{
    if(!gridList || s.evidence || !globeRoot.current?.closest(".workbench-stacked"))return;
    const stack = globeRoot.current.querySelector<HTMLElement>(".grid-popover-stack");
    if (!stack) return;
    stack.scrollTop = 0;
    stack.querySelector<HTMLButtonElement>('#grid-data-popover .popover-heading button')?.focus({preventScroll:true});
  },[gridList,s.evidence]);
  useEffect(() => {
    setGridList(null);
  }, [s.sessionId, s.selection, s.filters, s.layer, s.mapResult, s.visualization, s.dataView, s.overview, s.caseId, s.source]);
  useEffect(() => {
    if (!gridList || s.evidence || s.inspector || shell.active) return;
    const escape = (event: KeyboardEvent) => {
      if(event.key!=="Escape" || event.defaultPrevented || isImeKey(event) ||
        document.querySelector("dialog:modal"))return;
      event.preventDefault();
      closeGridList();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [gridList, s.evidence,s.inspector,shell.active]);
  const [policy, setPolicy] = useState(false);
  const [globeRenderFailed, setGlobeRenderFailed] = useState(false);
  const [globeRetry, setGlobeRetry] = useState(0);
  useEffect(() => {
    const element = canvas.current, root = controls.current, host = cesiumHost.current;
    if (!root || (cesiumProof ? !host : !element)) return;
    const readScene = () => latest.current as Scene;
    const updateCamera = reportGlobeCamera;
    const select = (selection: NonNullable<Scene["selection"]>) => {
      setMapOptionsOpen(false);
      const {dataView,filters}=latest.current;
      const samples=dataView ? dataSelection(dataView,filters,selection) : [];
      patch(dataView?.kind==="ctd" && samples.length===1
        ? {selection,dataView:{...dataView,stationId:samples[0].name}} : {selection});
      desktopClick.current?.(selection);
    };
    const frameRendered = (info: FrameInfo) => {
      paintedRasters.current={targets:info.paintedRasters ?? [],at:Date.now()};
      observePublishedRasters(rasterReading.current());
      setFrame(info);
    };
    const reportError = (error: Error | null) => {
      if(error)paintedRasters.current={targets:[],at:0};
      if (cesiumProof) setGlobeRenderFailed(!!error);
      else patch({error:error?.message || null});
    };
    const observePaint=(observation:CatalogueFrameObservation)=>{
      const renderedCanvas=canvas.current,section=globeRoot.current,batch=latest.current.mapResult?.resultBatch;
      // Cesium directory entities can truthfully present membership in the
      // authorized region even when the item has no known data footprint. The
      // renderer callback proves installed entities after postRender; a React
      // answer-map-pin is neither required nor sufficient evidence.
      if(!section||!renderedCanvas||!section.isConnected||!renderedCanvas.isConnected||document.visibilityState!=="visible"||
        renderedCanvas.dataset.globeEngine!=="cesium"||!renderedCanvas.clientWidth||!renderedCanvas.clientHeight||!batch)return false;
      const bounds=renderedCanvas.getBoundingClientRect();
      if(!bounds.width||!bounds.height)return false;
      const revision=batch.conditions?.find(condition=>/^权威覆盖修订：[a-f0-9]{64}$/.test(condition))?.slice("权威覆盖修订：".length);
      if(!revision)return false;
      const visible=visibleCatalogueEntityIds(observation,{runId:batch.taskId,batchId:batch.batchId,coverageRevision:revision,
        width:renderedCanvas.clientWidth,height:renderedCanvas.clientHeight},activeHainaRecordVersion,(x,y)=>{
          const px=bounds.left+x*bounds.width/renderedCanvas.clientWidth,py=bounds.top+y*bounds.height/renderedCanvas.clientHeight;
          const hit=document.elementFromPoint(px,py);
          return !!hit&&(hit===renderedCanvas||renderedCanvas.contains(hit));
        });
      if(visible.length){observeCatalogueFrame({...observation,datasetIds:visible});return true;}
      return false;
    };
    try {
      const candidate = cesiumProof && host
        ? createCesiumRenderer(host,readScene,updateCamera,select,frameRendered,reportError,noteManualNavigation,observePaint)
        : null;
      if (candidate) {
        canvas.current = candidate.canvas;
        setGlobeRenderFailed(false);
      }
      const engine = candidate ?? createRenderer(element!,root,readScene,updateCamera,select,frameRendered,
        windCanvas.current || undefined,reportError,setHover,noteManualNavigation);
      renderer.current = engine;
      cesiumFlight.current=candidate?.flyTo??null;
      const navigateCesium = (event: MouseEvent) => {
        if (!candidate || !(event.target instanceof Element)) return;
        const control = event.target.closest("button");
        if (control?.hasAttribute("data-reset")) candidate.reset();
        else if (control?.hasAttribute("data-plus")) candidate.zoom(1);
        else if (control?.hasAttribute("data-minus")) candidate.zoom(-1);
      };
      if (candidate) root.addEventListener("click", navigateCesium);
      return () => {
        if (candidate) root.removeEventListener("click", navigateCesium);
        engine.dispose();
        if (candidate && canvas.current === candidate.canvas) canvas.current = null;
        renderer.current = null;
        cesiumFlight.current=null;
      };
    } catch (e) {
      reportError(e instanceof Error ? e : new Error("数据地球暂时无法绘制。"));
    }
  }, [cesiumProof,globeRetry,patch,noteManualNavigation,reportGlobeCamera,observePublishedRasters,observeCatalogueFrame]);
  useEffect(()=>{
    const flight=s.flight;
    if(!flight){renderer.current?.stopFlight();return;}
    if(flight.kind!=="catalogue"){renderer.current?.flyTo(flight.camera);return;}
    const notify=(receipt:Parameters<typeof settleCatalogueFlight>[1])=>settleCatalogueFlight(flight.id,receipt);
    if(cesiumFlight.current)cesiumFlight.current(flight.camera,notify);
    else notify({state:"ground-unavailable",observedAt:Date.now()});
    return ()=>{notify({state:"superseded",observedAt:Date.now()});renderer.current?.stopFlight();};
  },[s.flight?.id,settleCatalogueFlight]);
  // A place flight only moves the camera; keep a labeled, pulsing pin on the target
  // so the destination is visible without changing the research region layer.
  useEffect(()=>{
    const marker=placePin.current;
    if(!marker||!s.flight||s.flight.kind!=="place")return;
    const center=s.flight.camera.center;
    const place=()=>{
      const element=canvas.current,point=renderer.current?.projectVisible(center);
      if(!point||!element){marker.style.display="none";return;}
      const visible=point[0]>=0&&point[0]<=element.clientWidth&&point[1]>=0&&point[1]<=element.clientHeight;
      marker.style.display=visible?"block":"none";
      if(visible){marker.style.left=point[0]+"px";marker.style.top=point[1]+"px";}
    };
    place();
    const timer=window.setInterval(place,200),element=canvas.current;
    element?.addEventListener("pointermove",place);
    element?.addEventListener("wheel",place,{passive:true});
    window.addEventListener("resize",place);
    return ()=>{
      window.clearInterval(timer);
      element?.removeEventListener("pointermove",place);
      element?.removeEventListener("wheel",place);
      window.removeEventListener("resize",place);
    };
  },[s.flight?.id,s.camera.center[0],s.camera.center[1],s.camera.zoom]);
  useEffect(() => {
    if (!visibleWind) return;
    let cancelled = false;
    setWindLoad({ ready: !!getWindData(), error: "" });
    void loadWindData()
      .then(() => {
        if (!cancelled) {
          setWindLoad({ ready: true, error: "" });
          renderer.current?.render();
        }
      })
      .catch((error) => {
        if (!cancelled)
          setWindLoad({
            ready: false,
            error:
              error instanceof Error ? error.message : "风场暂时无法载入。",
          });
      });
    return () => {
      cancelled = true;
    };
  }, [visibleWind, windRetry]);
  useEffect(
    () => {renderer.current?.clearHover();renderer.current?.render();},
    [
      s.camera,
      s.caseId,
      s.filters,
      s.layer,
      s.selection,
      s.gridSystem,
      s.mesh,
      s.source,
      s.overview,
      s.mapResult,
      s.mapFocus,s.researchRegion,answerReferences,revision,
      s.pushFeed,
      s.paperFeed,
      s.dataView,
      visibleLayers,resources,s.globeLayerFocus,s.visualization,layer,publicLayer,publicPoints,publicImage,publicSample,viirs.raster,viirsPublication,hainaCoverage,fieldData.texture,fieldImage,fieldData.revision,fieldData.field,
      distributionStyle,
      questionCatalogue&&directoryVisible,
      rightInset,compactCanvas,
      windTheme,
    ],
  );
  const model = c ? getModel(c.id) : null;
  const catalogMode = !publicLayer && !layer && !c && s.overview === "catalog";
  const pushMode=catalogMode && s.filters.source==="constellation";
  const coarsePush=(s.mapResult?.selection?.grid ? (s.mapResult.selection.grid.system==="h3" ? s.mapResult.selection.grid.n<=3 : s.mapResult.selection.grid.n<=6) : frame.level<=3);
  const mappedIds = useMemo(()=>s.mapResult ? identitiesForRecords(s.mapResult.ids) : null,[s.mapResult,revision]);
  const snapshot = () => {
    const scope = {
      caseId: s.mapResult?.caseId || s.caseId,
      title: s.selection
        ? "所选网格的候选数据"
        : s.mapResult?.title || c?.title || "全球数据目录",
      filters: s.filters,
      selection: s.selection,
      layer: s.layer,
      camera: s.camera,
      gridSystem: s.gridSystem,
    };
    return s.mapResult
      ? makeMappedCandidates(s.mapResult, scope)
      : makeCandidates(scope);
  };
  const timedIds=useMemo(()=>{
    if(!s.filters.period) return null;
    const scope={caseId:s.mapResult?.caseId||s.caseId,title:"时段",filters:s.filters,selection:s.mapResult?.selection||null,layer:s.layer,camera:s.camera,gridSystem:s.gridSystem};
    return identitiesForRecords((s.mapResult?makeMappedCandidates(s.mapResult,scope):makeCandidates(scope)).ids);
  },[s.filters,s.mapResult,s.layer,s.caseId,s.pushFeed]);
  const catalogItems = useMemo(()=>distinctAssets(
    (s.mapResult?s.mapResult.ids.flatMap(id=>assetById.get(id)||[]):assets).filter(
      (a) =>
        a.kind !== "requirement" &&
        (!s.mapResult?.caseId || s.mapResult.caseId === a.caseId) &&
        (!mappedIds || mappedIds.has(assetIdentity(a))) &&
        (!s.filters.source || a.origins.includes(s.filters.source)) &&
        (!s.filters.type || a.categories.includes(s.filters.type)),
    ),
  ),[s.mapResult,s.filters,mappedIds,revision]);
  const hoverIndex=useMemo(()=>indexGridAccess(catalogItems),[catalogItems]);
  const axisRecords=useMemo(()=>catalogItems.flatMap(a=>observationById(a.id)||[]),[catalogItems]);
  const years=useMemo(()=>{const now=new Date().getUTCFullYear();const starts=assets.flatMap(a=>a.profile?.years?[a.profile.years[0]]:[]);return [Math.min(1900,...starts,s.filters.period?.[0]??now),Math.max(now,s.filters.period?.[1]??now)] as [number,number];},[s.filters.period]);
  const visibleItems=useMemo(()=>timedIds?catalogItems.filter(a=>timedIds.has(assetIdentity(a))):catalogItems,[timedIds,catalogItems]);
  const pushedRecords = useMemo(()=>visibleItems.flatMap(a=>observationById(a.id)||[]),[visibleItems]);
  const selectedScope = useMemo(()=>
    (catalogMode || c) && !s.dataView && !s.visualization && s.selection
      ? snapshot()
      : null,[catalogMode,c,s.dataView,s.visualization,s.selection,s.filters,s.layer,s.mapResult,s.gridSystem,revision]);
  const selectedBatch=useMemo(()=>selectedScope?{...selectedScope,camera:s.camera}:null,[selectedScope,s.camera]);
  const sceneMode=s.mapResult?.metric==="scenes";
  const countedCatalog=catalogMode && !sceneMode && !s.dataView && !s.visualization;
  const indexedScope=catalogMode && !s.dataView && !s.visualization;
  const coverageSelection=frame.coverageSelection;
  const selectedCoverage=coverageSelection?.selection === s.selection &&
    coverageSelection?.filters === s.filters && coverageSelection?.batch === s.mapResult ? coverageSelection : undefined;
  const rangeApplied=selectionStatus(s,selectedCoverage?.revision)==="applied";
  const setSelectedRevision=shell?.setSelectedRevision;
  useLayoutEffect(()=>{
    setSelectedRevision?.(selectedCoverage?.revision);
    return ()=>setSelectedRevision?.(undefined);
  },[setSelectedRevision,selectedCoverage?.revision]);
  const selectedCount=s.selection && frame.coloredSelection===s.selection.grid.key+"/"+s.selection.id?frame.coloredProducts:undefined;
  const countLegend=(pushMode || s.mapResult?.ids.some(id=>!!observationById(id)))?"格内已核观测记录数":"格内已核观测景数";
  const showOverview=!!s.mapResult || pushMode || !!s.filters.type || !catalogMode;
  const selectedAssets = useMemo(()=>selectedScope?.ids.map(id=>assetById.get(id)!) || [],[selectedScope]);
  const selectedScenes=useMemo(()=>selectedScope ? checkedScenes(selectedScope) : [],[selectedScope]);
  const outsideFrozen =
    !!s.mapResult && outsideMappedSelection(s.mapResult, s.selection);
  const showingSavedResultGrid=cesiumProof && !!activeAnswer?.candidates?.resultBatch &&
    !!frame.answerPins?.length && !!s.selection &&
    s.selection.id===s.mapResult?.selection?.id && s.selection.grid.key===s.mapResult.selection.grid.key;
  async function askSelectedScope() {
    const selection=s.selection;
    if (!selection || scopeRequest.current) return;
    const place=geoOrientation(selection.point).split("（")[0];
    if (!indexedScope) {
      attachScope(gridScope(selection,place),...timeScope(s.filters));
      return;
    }
    if (selection.grid.system==="h3") {
      await adoptCurrentResearchRange();
      return;
    }
    if (!selectedCoverage) {
      patch({error:"覆盖未知，暂时无法附加此范围。请等待地图读取后重试。"});
      return;
    }
    const controller=new AbortController();
    scopeRequest.current=controller;
    patch({attachingMapScope:true});
    try {
      const scoped=await attachCoverageScope(s.filters,s.mapResult,selection,selectedCoverage.revision,
        AbortSignal.any([controller.signal,AbortSignal.timeout(8000)]));
      if (!controller.signal.aborted) attachScope(gridScope(scoped.selection,place,scoped.coverageScope));
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof CoverageScopeChanged) renderer.current?.invalidateCoverage();
      patch({error:error instanceof Error && !["TimeoutError","TypeError"].includes(error.name)
        ? error.message : "覆盖未知，暂时无法附加此范围。请重试。"});
    } finally {
      if (scopeRequest.current===controller) {
        scopeRequest.current=null;
        patch({attachingMapScope:false});
      }
    }
  }
  const cellGroups = useMemo(()=>spatialGroups(selectedAssets, {
    lookups: s.mapResult?.lookups,
    caseId: s.caseId || s.mapResult?.caseId,
    filters: s.filters,
    layer: s.layer,
    selection: selectedScope?.selection,
  }),[selectedAssets,s.mapResult?.lookups,s.caseId,s.mapResult?.caseId,s.filters,s.layer,selectedScope?.selection]);
  const localHits = cellGroups.local;
  const distribution=useMemo(()=>selectedScope?selectedDistribution(selectedScope):null,[selectedScope]);
  const globalHits=distribution?.globals||[];
  const bandHits = useMemo(()=>selectedAssets.filter(backgroundCoverageProduct),[selectedAssets]);
  const areaHits = cellGroups.coverage.filter(a=>!globalProduct(a,s.filters) && !backgroundCoverageProduct(a));
  const inArea =
    c &&
    s.selection &&
    includesArea(c.id, s.filters, s.layer, s.selection.point);
  const local = c ? localEntries(c.id, s.filters, s.layer, s.selection) : [];
  const shownFronts =
    s.dataView?.kind === "front"
      ? new Set(frontsFor(s.dataView, s.filters).map((f) => f.key))
      : null;
  const entries = shownFronts
    ? local.filter((entry) => entry.key && shownFronts.has(entry.key))
    : local;
  const dataSamples = s.dataView
    ? dataSelection(s.dataView, s.filters, s.selection)
    : [];
  const dataInfo =
    s.dataView?.kind === "ctd" ? variableInfo(s.dataView.variable) : null;
  const windProbe =
    s.visualization && s.selection && getWindData()
      ? windVector(
          getWindData()!,
          windFrame(s.visualization),
          ...s.selection.point,
        )
      : null;
  const inspectDatasetLayer = (id: string, title: string, conditions: string[]) => {
    const batch = s.mapResult?.ids.length === 1 && s.mapResult.ids[0] === id
      ? s.mapResult
      : { title, originKind: "catalog" as const, ids: [id], caseId: null,
          filters: s.filters, selection: s.selection, layer: s.layer, camera: s.camera,
          gridSystem: s.gridSystem, catalogConditions: conditions };
    inspectAsset(id, batch.filters, batch.selection, batch);
    shell.pairLayerDetails(id);
  };
  const inspectForest = () => inspectDatasetLayer("haina:1846764", "大兴安岭", ["实体数据", "检索词「大兴安岭」"]);
  const inspectC40 = () => inspectDatasetLayer("haina:1846639", "C40", ["实体数据", "检索词「C40」"]);
  const hainaAssetId=publicLayer ? "haina:"+publicLayer.id : undefined;
  const inspectHaina=hainaManifest && hainaAssetId && assetById.has(hainaAssetId)
    ? ()=>inspectDatasetLayer(hainaAssetId,hainaManifest.title,["实体数据","海纳专区"]) : undefined;
  const hainaInspecting=!!hainaAssetId && !!s.inspector && "assetId" in s.inspector && s.inspector.assetId===hainaAssetId;
  const selectedHainaPoint=publicPoints?.find(point=>point.id===publicLayer?.point);
  const selectHainaPoint=(point:string)=>{
    if(!publicLayer)return;
    if(publicLayer.point!==point)patch({publicLayer:{...publicLayer,point}});
    if(!hainaInspecting)inspectHaina?.();
  };
  useEffect(()=>{
    if(!hainaInspecting || !selectedHainaPoint)return;
    // Opening the standard inspector and docking the footer can clip a point
    // that was still visible at click time. Wait for the canvas to be resized.
    let frame=requestAnimationFrame(()=>{
      frame=requestAnimationFrame(()=>{
        const element=canvas.current,engine=renderer.current;
        if(!engine || !element)return;
        const point=engine.projectVisible(selectedHainaPoint.coordinate);
        const width=Number(element.dataset.focusWidth);
        if(point && point[0]>=8 && point[0]<=width-8 && point[1]>=8 && point[1]<=element.clientHeight-8)return;
        patch({camera:{...engine.currentCamera(),center:selectedHainaPoint.coordinate,reason:selectedHainaPoint.label},flight:null});
      });
    });
    return ()=>cancelAnimationFrame(frame);
  },[hainaInspecting,selectedHainaPoint,patch]);

  const switchC40City = (id: string) => {
    const city = c40.cities.get(id);
    if (!c40Layer || !city) return false;
    if (c40.city?.id === id) return true;
    patch({fieldLayer:{...c40Layer,frame:0,city:id},flight:c40CityFlight(city)});
    return true;
  };
  const resolvePublishedChoice = (publication:WorkspaceViewPublication, id:string) => {
    if (publication.kind==="forest-frames")
      return forestLayer && publication.revision===forest.revision && publication.total===forest.dateIndices.size
        && forest.dateIndices.has(id) ? {id,label:id} : undefined;
    if (!c40Layer || !c40.revision || publication.revision!==c40.revision ||
        publication.total!==c40.cities.size) return;
    const city=c40.cities.get(id);
    return city ? {id:city.id,label:city.name} : undefined;
  };
  const chooseForestDate = (date: string) => {
    if (!forestLayer || !forest.manifest) return false;
    setAnimate(false);
    patch({fieldLayer: {...forestLayer,date}});
    return true;
  };
  const rain = layer?.id === "rain" ? fieldData.field?.rain : undefined;
  const chooseRainFrame = (frame: number) => {
    if (layer?.id !== "rain" || !rain?.available(frame)) return false;
    setAnimate(false);
    patch({fieldLayer: {...layer, frame}});
    return true;
  };
  const chooseRainYear = (year: number) => {
    if (layer?.id !== "rain" || !rain?.catalog.years.some(entry => entry.year === year)) return false;
    const period = publishedRainPeriod(rain.catalog, year, layer.frame);
    if (!period) return false;
    setAnimate(false);
    patch({fieldLayer: {...layer, ...period}});
    return true;
  };
  const chooseWindLevel = (level: VisualizationState["level"]) => {
    if (!s.visualization || !windManifest.levels.some(option => option.id === level)) return false;
    patch({visualization: {...s.visualization, level}});
    return true;
  };
  const chooseWindForecast = (forecastHour: VisualizationState["forecastHour"]) => {
    if (!s.visualization || !windForecastHours.includes(forecastHour)) return false;
    patch({visualization: {...s.visualization, forecastHour}});
    return true;
  };
  const applyControl = (action: WorkspaceViewAction) => {
    const {layerId, controlId, valueId} = action;
    if (layerId === "c40" && controlId === "city")
      return switchC40City(valueId);
    if (layerId === "forest" && controlId === "time")
      return forest.dateIndices.has(valueId) && chooseForestDate(valueId);
    if (layerId === "rain" && controlId === "year") return chooseRainYear(Number(valueId));
    if (layerId === "rain" && controlId === "time")
      return chooseRainFrame(rain?.manifest.months.findIndex(month => month && rainDate(rain.manifest.year, month.month) === valueId) ?? -1);
    if (layerId === "gfs-wind" && controlId === "level") return chooseWindLevel(valueId as VisualizationState["level"]);
    if (layerId === "gfs-wind" && controlId === "forecast-hour") return chooseWindForecast(Number(valueId) as VisualizationState["forecastHour"]);
    return false;
  };
  function rainDate(year: number, month: number) {
    return year + "-" + String(month).padStart(2, "0");
  }
  useLayoutEffect(() => registerWorkspaceSurface(() => {
    let activeLayer: WorkspaceViewContext["activeLayer"];
    const rasterPresentations=presentRasters();
    if (publicLayer) {
      activeLayer = {id:"haina-"+publicLayer.id,title:hainaManifest?.title??"海纳公开图层",datasetId:"haina:"+publicLayer.id,
        status:haina.catalogue.error||haina.data?.error||viirs.failed||hainaCoverage&&(!hainaView||hainaView.kind==="patch"&&!hainaView.image)
          ? "unavailable" : haina.data||viirs.ready ? "ready" : "loading",controls:[],
        ...(hainaManifest && hainaView ? {display:[{label:"资料时间",value:haina.month??hainaManifest.period},
          {label:hainaView.kind==="patch"?"已选图斑":"图层范围",value:hainaView.kind==="tiles"?"随视野显示":hainaView.label}]} : {})};
    } else if (s.visualization) {
      const view = s.visualization;
      const status = windLoad.error ? "unavailable" : windLoad.ready ? "ready" : "loading";
      const level = windManifest.levels.map(({id,label}) => ({id,label}));
      const time = windForecastHours.map(hour => ({
        id: String(hour), label: "F" + String(hour).padStart(3, "0") + " · " +
          windTimeLabel(windFrame({...view, forecastHour: hour as VisualizationState["forecastHour"]})),
      }));
      activeLayer = {id: view.id, title: "全球风场 · NCEP GFS", datasetId: view.id, status,
        display: [
          {label: "有效时间", value: windTimeLabel(windFrame(view))},
          {label: "风场变量", value: "风速与风向 · m/s"},
          {label: "原网格", value: "全球 1°"},
          {label: "风场流线", value: view.playing ? "播放中" : "已暂停"},
        ],
        controls: status === "ready" ? [
          ...layerControl("level", "风场垂直层次", level, view.level, false),
          ...layerControl("forecast-hour", "预报时效", time, String(view.forecastHour), true),
        ] : []};
    } else if (layer) {
      const status = layer.id === "c40"
        ? c40.catalogError ? "unavailable" : c40.manifest ? "ready" : "loading"
        : forestLayer ? forest.catalogError ? "unavailable" : forest.manifest ? "ready" : "loading"
        : fieldData.field ? "ready" : fieldData.error ||
          (layer.id === "rain" && (publication.status === "unavailable" || publication.status === "ready" && !rainPeriod))
          ? "unavailable" : "loading";
      activeLayer = {id: layer.id, title: globeCases[layer.id].title, datasetId: datasetLayers[layer.id], status, controls: []};
      if (c40Layer && c40.city && c40.manifest) {
        const {city,manifest,revision} = c40;
        const selected=manifest.cities.findIndex(option=>option.id===city.id);
        const current={id:city.id,label:city.name};
        const total=manifest.cities.length;
        const choices=revision ? manifest.cities.slice(Math.max(0,selected-2),selected+3)
          : total<=36 ? manifest.cities : [];
        const options=status==="ready" ? choices.map(option=>({id:option.id,label:option.name})) : [];
        activeLayer.display = [
          {label: "快照日期", value: manifest.snapshot},
          ...(matchMedia("(max-width: 600px)").matches ? [] :
            [{label: "当前城市的多边形中心", value: city.samples.toLocaleString()}]),
          {label: "城市图层", value: c40.frameError ? "切片载入失败" : rasterPresentations.some(p=>p.datasetId===datasetLayers.c40 && p.state==="rendered")
            ? "已绘制在画布上" : c40.image ? "图像已读取，尚未确认当前画布显示" : "正在加载"},
          {label: "颜色图例", value: "R · PC1，G · PC2，B · PC3"},
        ];
        activeLayer.controls = [{id:"city",label:"C40 城市",current,options,ordered:true,
          ...(revision && options.length ? {publication:{kind:"c40-cities",revision,total}} : {})}];
      } else if (forestLayer && forest.manifest) {
        const {frames:stages,grid,embedding} = forest.manifest;
        const nearby = forest.index < 0 ? [] : stages.slice(Math.max(0,forest.index-10),forest.index+11);
        const revision=forest.revision;
        const legacy = revision ? [] : stages.filter(frame=>/^2023-\d{2}-15$/.test(frame.date));
        const choices = [...new Set([...nearby,...legacy].map(frame=>frame.date))].sort();
        const current={id:forest.date,label:forest.date};
        activeLayer.display = [
          {label: "图例", value: "大兴安岭森林 · 嵌入 PCA"},
          {label: "原网格", value: grid.resolution + "°"},
          {label: "当前日期", value: forest.date},
          {label: "已发布日期范围", value: stages[0].date+" 至 "+stages[stages.length-1].date},
          {label: "日期图层", value: forest.imageError ? "载入失败" : rasterPresentations.some(p=>p.datasetId===datasetLayers.forest && p.state==="rendered")
            ? "已绘制在画布上" : forest.image ? "图像已读取，尚未确认当前画布显示" : forest.frame ? "正在加载" : "当日无数据"},
          {label: "颜色图例", value: ["R", "G", "B"].map((channel, index) =>
            channel + " · PC" + (index + 1) + " " + (embedding.variance[index]*100).toFixed(1) + "%").join("，")},
          {label: "播放状态", value: animate ? "播放中" : "已暂停"},
        ];
        if (forest.index>=0) {
          const options=status==="ready" ? choices.map(date=>({id:date,label:date})) : [];
          activeLayer.controls=[{id:"time",label:"森林嵌入时相",current,options,ordered:true,
            ...(options.length && revision && stages.length<=10000
              ? {publication:{kind:"forest-frames",revision,total:stages.length}} : {})}];
        }
      } else if (rain) {
        const {year, months} = rain.manifest;
        const month = months[layer.frame];
        activeLayer.display = [
          {label: "图例", value: "月平均日降水量 · mm/天"},
          {label: "原网格", value: "全球海陆 0.1°"},
          ...(month ? [{label: "当月资料", value: "GPM IMERG · " + month.source.run + " · " + month.source.version}] : []),
          {label: "播放状态", value: animate ? "播放中" : "已暂停"},
        ];
        const published = rain.catalog.years;
        const selectedYear = published.findIndex(entry => entry.year === year);
        const offset = Math.min(Math.max(0, selectedYear - 17), Math.max(0, published.length - 36));
        activeLayer.controls = [
          ...layerControl("year", "降水年份", published.slice(offset, offset + 36)
            .map(entry => ({id: String(entry.year), label: entry.year + " 年"})), String(year), true),
          ...layerControl("time", "降水月份", months.flatMap(month => {
            if (!month) return [];
            const date = rainDate(year, month.month);
            const through = !month.complete && /^\d{4}-\d{2}-\d{2}$/.test(month.through) ? " · 截至 " + month.through : "";
            return [{id: date, label: date + through}];
          }), rainDate(year, layer.frame + 1), true),
        ];
      }
    } else if (s.dataView) {
      const detail = s.dataView;
      const isCtd = detail.kind === "ctd";
      const summary = isCtd
        ? [detail.stationId, variableInfo(detail.variable).label, detail.depth + " m"].join(" · ")
        : [detail.glacier, detail.epoch === "compare" ? "首末时相对照" : detail.epoch === "first" ? "首期前缘" : "末期前缘"].join(" · ");
      activeLayer = {id: detail.kind, title: isCtd ? "CTD 剖面" : "冰川前缘",datasetId:selectedLayerId,status: "ready",
        controls: [{id: "content", label: "当前内容", current: {id: detail.kind, label: summary}, options: [], ordered: false}]};
    }
    let layerObservation:LayerObservationRef|undefined;
    if (activeLayerPick && canvas.current?.dataset.globeEngine==="cesium") {
      if ("month" in activeLayerPick) {
        layerObservation=rain?.observation(activeLayerPick.month,activeLayerPick.hit.point);
      } else if ("targetDepth" in activeLayerPick) {
        const {sample,variable}=activeLayerPick.hit;
        layerObservation={kind:"ctd",datasetId:"pangaea:891386",revision:localLayerObservationRevisions.ctd,
          stationId:sample.name,sampledAt:sample.date,variable,depthM:sample.depth};
      } else {
        const {objectId,observedOn}=activeLayerPick.hit;
        layerObservation={kind:"glacier-front",datasetId:"zenodo:15241675:fronts",revision:localLayerObservationRevisions.front,
          objectId,observedOn};
      }
    }
    return {
      surface: "earth", camera: renderer.current?.currentCamera(), activeLayer, applyControl, resolvePublishedChoice,rasterPresentations,requestRasterFrame:()=>renderer.current?.requestRasterFrame?.(targets=>{
        paintedRasters.current={targets,at:Date.now()};
        observePublishedRasters(rasterReading.current());
      }),selectedCoverage,
      layerObservation,
      ...(canvas.current?.dataset.globeEngine==="cesium"?{catalogueRenderer:"cesium" as const}:{}),
      panels: {layerMenu:basemapOpen},candidateBatch:gridList??undefined,candidateListExpanded:!!gridList&&!s.evidence,
      display: [{label: "视野中心的界面标注", value: orientation.label},
        ...(!activeLayer && catalogMode ? [{label: "分布方式", value: distributionModes[distributionStyle].label}] : [])],
      ...(gridList && !s.evidence ? {focus:{kind:"batch",title:"网格候选"}, candidates:{count:gridList.ids.length,title:"网格候选"}} : {}),
    };
  }));

  const openGridList = () => {
    const batch = { ...(selectedBatch || snapshot()) };
    if (s.visualization) batch.ids = windProbe ? ["wind-0"] : [];
    if (s.dataView?.kind === "ctd") batch.ids = dataSamples.length ? ["Q19-4"] : [];
    if (s.dataView?.kind === "front") batch.ids = entries.length ? ["Q20-1"] : [];
    setGridList(batch);
  };
  // Spatial membership and authorized range adoption stay in GlobeView.
  const inlineGrid=!!(shell.gridHost && countedCatalog && !layer && s.selection && !showingSavedResultGrid);
  const hasBatch=!!selectedBatch;
  useEffect(()=>{
    if(inlineGrid&&hasBatch)openGridList();
  },[inlineGrid,hasBatch,s.sessionId,s.selection,s.filters,s.layer,s.mapResult,s.visualization,s.dataView,s.overview,s.caseId,s.source]);
  const gridCard=!layer && s.selection && (frame.anchor||inlineGrid) && !showingSavedResultGrid && (
        <div
          className="grid-popover-stack"
          style={{
            "--anchor-x": `${(frame.anchor?.x||0) + 15}px`,
            "--anchor-y": `${Math.max((frame.anchor?.y||0) - 65, 12)}px`,
            "--map-inset": `${rightInset}px`,
          } as CSSProperties}
        >
          <div className="map-popover">
          <div className="popover-heading">
            <span>
              {s.selection.grid.label} ·{" "}
              {s.visualization ? "位置风速" : "选中网格"}
            </span>
            <button
              aria-label="清除选格"
              onClick={() => patch({ selection: null })}
            >
              <X size={14} />
            </button>
          </div>
          <button className="fly-to-grid" onClick={()=>flyToGrid(s.selection!)}><ActionIcon name="pin" size={13}/>定位此网格</button>
          <small className="picked-location">
            {geoOrientation(s.selection.point).split("（")[0]} ·{" "}
            {s.selection.point
              .map(
                (v, i) =>
                  Math.abs(v).toFixed(2) +
                  "°" +
                  (i ? (v < 0 ? "S" : "N") : v < 0 ? "W" : "E"),
              )
              .join(" ")}
          </small>
          {countedCatalog && selectedCoverage?.notice && <div role="status" className="oe-index-change">{selectedCoverage.notice}</div>}
          {inlineGrid && shell.atlasIndex && selectedCoverage && selectedCount!==undefined &&
            (selectedCoverage.revision!==shell.atlasIndex.revision || shell.atlasIndex.count!==selectedCount) &&
            <div role="status" className="oe-index-change">空间索引已更新{shell.atlasIndex.count!==selectedCount?
              " · 格内可定位数据集由 "+shell.atlasIndex.count+" 种变为 "+selectedCount+" 种":""}</div>}
          <strong hidden={inlineGrid&&!!gridList&&!outsideFrozen}>
            {(catalogMode || c) && !s.dataView && !s.visualization
              ? outsideFrozen
                ? "点击位置在原选格之外"
                : countedCatalog ? selectedCount===undefined ? "正在读取格内可定位数据集…" : "格内可定位数据集 "+selectedCount+" 种"
                : catalogMode && s.filters.source==="paper" ? selectedAssets.length+" 份论文研究数据" : "关联 "+(distribution?.total||0)+" 种产品"+(selectedScenes.length?" · 已核 "+selectedScenes.length+" "+observationUnit(selectedScenes):"")
              : s.visualization
                ? windProbe
                  ? windProbe.speed.toFixed(2) + " m/s"
                  : "风场正在载入"
                : c
                  ? s.dataView?.kind === "ctd"
                    ? dataSamples.length
                      ? (
                          dataSamples.reduce((n, s) => n + s.value, 0) /
                          dataSamples.length
                        ).toFixed(4) +
                        " " +
                        dataInfo!.unit
                      : "此格无有效采样值"
                    : inArea && !entries.length
                      ? model?.areaTitle
                      : entries.length + " 条定位依据"
                  : s.selection.counts?.length
                    ? (s.source < 0 ? s.selection.counts.reduce((a, b) => a + b, 0) : s.selection.counts[s.source] ?? 0)
                        .toLocaleString() + " 条模拟记录"
                    : "正在读取来源统计…"}
          </strong>
          {countedCatalog && !outsideFrozen && selectedCount!==undefined && <div className="cell-color-basis">
            {smoothedMode ? "本格精确数量；热度按邻域计数平滑生成" : selectedCount===0 ? "本格不着色 · 覆盖资料另列" : "网格着色依据 · "+countBand(selectedCount)!.label+" 档"}
          </div>}
          <p>
            {countedCatalog && !outsideFrozen && <span className="cell-hit-row cell-related-total">
              {s.mapResult?"关联产品共":"当前已载入的关联产品"} {distribution?.total||0} 种（含覆盖与范围说明）
            </span>}
            {(catalogMode || c) && !s.dataView && !s.visualization ? (
              outsideFrozen ? (
                "此批次限定于已保存的原格。可解除原选格，查看这些资料在其他位置的依据。"
              ) : pushMode ? (
                selectedAssets.length ? selectedAssets.slice(0,3).map(a=>{
                  const r=observationById(a.id)!;
                  return <span key={a.id} className="cell-hit-row">{r.satellite} · {observationStamp(r)}</span>;
                }) : "当前观测足迹未与此格相交。"
              ) : (
                <>
                  {s.mapResult?.selection && (
                    <span className="cell-hit-row">
                      按原格 {s.mapResult.selection.grid.label} 统计
                    </span>
                  )}
                  {localHits.length > 0 && (
                    <span className="cell-hit-row">
                      {localHits
                        .slice(0, 2)
                        .map((a) => a.title)
                        .join("、")}
                      {localHits.length > 2 ? " 等" : ""}
                    </span>
                  )}
                  <span className="cell-hit-row">
                    全球覆盖 {products(globalHits).size} 种{catalogMode && "（不参与着色）"}
                    {globalHits.length > 0 && " · "+globalHits.slice(0,2).map(a=>a.title).join("、")}
                  </span>
                  {!!frame.clusterKeys?.length && <span className="cell-hit-row">局地聚集 · {frame.clusterKeys.length} 种产品：{[...new Set(selectedAssets.filter(a=>frame.clusterKeys!.includes(productKey(a) || "")).map(a=>a.title))].join("、")}</span>}
                  {!!bandHits.length && <span className="cell-hit-row">元数据覆盖说明 {products(bandHits).size} 种（不参与着色）</span>}
                  {catalogMode && !!globalHits.length && !!bandHits.length && <span className="cell-hit-row cell-count-note">覆盖类别可重叠，关联总数按产品去重</span>}
                  {areaHits.length > 0 && (
                    <span className="cell-hit-row">
                      相关范围或研究区域 {areaHits.length} 项 ·{" "}
                      {areaHits.slice(0, 2).map((a) => a.title).join("、")}{areaHits.length > 2 && " 等"}
                    </span>
                  )}
                  {entries.length > 0 && (
                    <span className="cell-hit-row">
                      格内 {entries.length} 条定位依据
                    </span>
                  )}
                </>
              )
            ) : s.visualization ? (
              windProbe ? (
                `${s.selection.point.map((v) => v.toFixed(3)).join(", ")}° · u ${windProbe.u.toFixed(2)} · v ${windProbe.v.toFixed(2)} m/s，风向来向 ${windProbe.from.toFixed(0)}°。数值来自原 1° 风场的双线性插值。`
              ) : (
                "载入完成后可读取此位置的风矢量。"
              )
            ) : c ? (
              s.dataView?.kind === "ctd" ? (
                dataSamples.length ? (
                  dataSamples.length +
                  " 个站次 · 最近实测层 " +
                  (dataSamples.length === 1
                    ? dataSamples[0].depth +
                      " m · " +
                      dataSamples[0].name.split("_").pop()
                    : Math.min(...dataSamples.map((s) => s.depth)) +
                      "–" +
                      Math.max(...dataSamples.map((s) => s.depth)) +
                      " m · 格内均值")
                ) : (
                  "当前采样日与目标深度下没有命中观测。"
                )
              ) : entries.length ? (
                entries
                  .slice(0, 2)
                  .map((e) => e.label)
                  .join("、")
              ) : inArea ? (
                "点击位置在所示范围内，可查看范围依据。"
              ) : (
                "当前条件下暂无已核数据命中。"
              )
            ) : (
              "来源计数来自同一批模拟记录，网格相交分别统计。"
            )}
          </p>
          {inlineGrid&&<details className="grid-method"><summary>统计口径</summary>
            <p>{smoothedMode?"热度显示邻域平滑值，列表按当前格计数。":"着色按格内可定位的数据集种数分档。"}全球覆盖和范围说明单独列出，覆盖不代表本格已有实测值。</p>
          </details>}
          <div className="popover-actions">
            <button
              ref={listButton}
              aria-expanded={!!gridList && !s.evidence}
              aria-controls={gridList ? "grid-data-popover" : undefined}
              onClick={gridList ? closeGridList : openGridList}
              disabled={
                s.visualization
                  ? !windProbe
                  : s.dataView?.kind === "ctd"
                    ? !dataSamples.length
                    : false
              }
            >
              <List size={12} />
              {gridList?"收起数据":"查看数据"}
            </button>
            <button
              disabled={s.attachingMapScope || (indexedScope && (outsideFrozen || rangeApplied))}
              onClick={() => void askSelectedScope()}
            >
              {s.attachingMapScope ? "正在附加范围…" : indexedScope ? (rangeApplied ? "已应用此范围" : "用此范围提问") : "引用位置提问"}
              <ArrowUpRight size={12} />
            </button>
          </div>
          </div>
          {gridList && (
            <div className="grid-evidence-anchor" hidden={!inlineGrid&&!!s.evidence}>
              <GridDataPopover batch={gridList} source={s.source} onClose={closeGridList} indexedCount={selectedCount} organizeByLocation={countedCatalog} compactFilters={!!inlineGrid} coverageBatch={s.mapResult} coverageRevision={selectedCoverage?.revision} />
            </div>
          )}
        </div>
      );
  const directoryFilters = catalogueControls && <fieldset className="desktop-directory-filters">
    <legend>目录筛选</legend>
    <label><span>全景数据来源</span><select aria-label="全景数据来源" value={s.filters.source} onChange={event=>{
      const source=event.target.value;
      if(source===s.filters.source)return;
      if(questionCatalogue){
        patch({filters:{...s.filters,source}});
        return;
      }
      const records=source==="constellation"?assets.flatMap(asset=>observationById(asset.id)||[]):[];
      patch({overview:"catalog",mapResult:null,mapFocus:null,origin:null,selection:null,source:-1,
        evidence:null,inspector:null,filters:{...emptyFilters(),source},layer:"all",
        ...(records.length?{camera:observationBatchCamera(records)}:{})});
    }}>
      <option value="">全部来源</option>
      {s.filters.source==="expert" && <option value="expert" hidden>科学家推荐</option>}
      <option value="public">开放触达</option><option value="haina">海纳数据枢纽</option>
      {!hasAccount() && <option value="constellation" disabled={strictCesiumMode}>
        {strictCesiumMode ? "三体星座（当前地图暂不支持）" : "三体星座"}</option>}
      <option value="paper">论文研究数据</option>
    </select></label>
    <label><span>显示方式</span><select aria-label="显示方式" value={distributionStyle}
      disabled={cesiumProof&&!strictCesiumMode} onChange={event=>{
        const mode=distributionModeIds.find(id=>id===event.target.value);
        if(mode&&mode!==distributionStyle&&supportsDistributionMode(mode,distributionContext)&&
          !(strictCesiumMode&&mode==="contours"))setDistributionStyle(mode);
      }}>
      {distributionModeIds.map(id=><option key={id} value={id}
        disabled={!supportsDistributionMode(id,distributionContext)||(strictCesiumMode&&id==="contours")}>
        {distributionModes[id].label}</option>)}
    </select></label>
    {distributionContext!=="catalog" && <small>{distributionModeRestriction(distributionContext)}</small>}
    <label><span>网格体系</span><select aria-label="网格体系" value={s.gridSystem} onChange={event=>{
      const gridSystem=event.target.value as "h3"|"s2";
      if(gridSystem!==s.gridSystem)patch(questionCatalogue?{gridSystem}:{gridSystem,selection:null});
    }}><option value="h3">H3 网格</option><option value="s2">S2 网格</option></select></label>
    <div className="desktop-grid-level"><span>当前网格</span><strong>{frame.gridLabel}</strong>
      <button type="button" ref={directoryPolicyButton} aria-label="查看网格选级规则"
        aria-controls="desktop-grid-policy" aria-expanded={directoryPolicy}
        onClick={()=>setDirectoryPolicy(open=>!open)}><Info size={14}/></button></div>
    <div id="desktop-grid-policy" hidden={!directoryPolicy}>
      <p>{s.camera.reason}</p>
      <p>H3 R2–R7 / S2 L5、L6、L8、L9、L12 按近似面积对应六档视野。缩放更新显示层级，选中网格保留原范围。</p>
    </div>
    <label><span>网格线</span><input type="checkbox" checked={s.mesh}
      disabled={strictCesiumMode&&!cesiumDistribution}
      onChange={event=>{if(event.target.checked!==s.mesh)patch({mesh:event.target.checked});}}/></label>
  </fieldset>;
  const footer = <div className={toolsHost && (catalogMode||forestMode||c40Mode||publicLayer) ? "catalog-distribution" : undefined}>
      <div className="map-footer" ref={mapFooter}>
        {forestLayer && forest.manifest ? <ForestTimeline manifest={forest.manifest} date={forest.date} playing={animate}
          choose={chooseForestDate}
          toggle={()=>setAnimate(!animate)}/> : forestLayer ? <div className="field-controls">
            {forest.catalogError ? <button onClick={forest.retryCatalog}>日期目录载入失败 · 重试</button>
              : <small role="status">正在加载森林日期目录…</small>}
          </div> :
          (catalogMode||c) && !s.visualization && !s.dataView && <LayerTime label={pushMode?"观测场景时间筛选":c?"案例年份筛选":"数据目录月份筛选"}><GlobeTimeline onAskTime={()=>attachScope(...timeScope(s.filters))} key={pushMode?"scene":c?.id||"catalog"} filters={s.filters} years={years} mode={pushMode?"scene":c?"year":"month"} records={axisRecords} onChange={changes=>setFilters(changes)}/></LayerTime>}
        {layer?.id==="rain" && (rain ? <RainfallControls grid={rain} month={layer.frame} playing={animate} chooseYear={chooseRainYear} point={s.selection?.point}
          toggle={()=>setAnimate(!animate)} choose={chooseRainFrame}/> :
          <div className="field-controls">
            <strong>{globeCases.rain.title}</strong>
            <small role="status">{rainCoverageLabel(publication)}</small>
            {publication.status==="unavailable" ?
              <button onClick={()=>void refreshRainCatalog()}>重试发布目录</button> :
              rainPeriod && (fieldData.error ? <button onClick={()=>{void refreshRainCatalog();fieldData.retry();}}>图层载入失败 · 重试</button> :
                <small>正在载入降水图层…</small>)}
          </div>)}
        {layer && layer.id!=="rain" && layer.id!=="forest" && layer.id!=="c40" && <div className="field-controls">
          <strong>{globeCases[layer.id].title}</strong>
          {fieldData.field ? <>
            <div className="field-time"><button aria-label={animate?"暂停图层":"播放图层"} onClick={()=>setAnimate(!animate)}>{animate?"暂停":"播放"}</button>
              <output>{fieldData.field.data?.dates[layer.frame]}</output>
              <input aria-label="图层时间轴" type="range" min={0} max={layerFrameCount(layer.id)-1} value={layer.frame} onChange={e=>{setAnimate(false);patch({fieldLayer:{...layer,frame:+e.target.value}})}}/>
            </div>
            <div className="field-scale">0 <i style={{background:"linear-gradient(to right,"+palettes[layer.id].map(rgb=>"rgb("+rgb+")").join(",")+")"}}/> {globeCases[layer.id].max.toLocaleString()}+ {globeCases[layer.id].unit}</div>
            {s.selection && <output aria-label="图层取值">{s.selection.point.map(v=>v.toFixed(2)+"°").join(", ")} · {probe? [probe.name,probe.value.toLocaleString(),globeCases[layer.id].unit].filter(Boolean).join(" "):"此处无数据"}</output>}
            <a href={"?view=cases&atlas="+layer.id+"&detail=1"}>区域细节 ↗</a>
          </> : fieldData.error?<button onClick={fieldData.retry}>载入失败 · 重试</button>:<small>正在载入数据…</small>}
        </div>}
        <button className="workbench-map-options" type="button" aria-expanded={mapOptionsOpen}
          aria-controls="globe-map-options" onClick={()=>setMapOptionsOpen(!mapOptionsOpen)}>地图选项</button>
        <div className="map-controls-row" id="globe-map-options" data-compact-open={mapOptionsOpen}>
        {publicLayer ? <HainaPublicLayerLegend selection={publicLayer} layer={haina}
          sample={publicSample??null}
          chooseView={view=>{setHainaSample(null);patch({publicLayer:{id:publicLayer.id,view},globeLayerFit:"haina:"+publicLayer.id});}}
          choosePatch={chooseHainaPatch} chooseMonth={chooseHainaMonth} viirs={viirs} viirsSample={viirsSample}
          overview={()=>{if(hainaCoverage)patch({camera:coverageCamera(hainaCoverage),flight:null});}} choosePoint={point=>selectHainaPoint(point.id)}
          locate={locateHaina} inspect={inspectHaina}/>
          : forestLayer && forest.manifest ? <div className="map-legend forest-legend-bar">
          <span className="forest-legend-title">大兴安岭森林 · 嵌入 PCA</span>
          {forest.imageError ? <button onClick={forest.retryImage} data-forest-frame={forest.frame?.date}
            data-image-status="failed">当日图层载入失败 · 重试</button>
            : forest.frame && <span role="status" data-forest-frame={forest.frame.date}
                data-image-status={forest.image?"loaded":"loading"}>
                {forest.image?"当日图层已载入":"正在加载当日图层…"}
              </span>}
          <button className="forest-info-toggle" aria-label="刷新森林日期目录" title="刷新森林日期目录"
            onClick={forest.retryCatalog} disabled={forest.catalogLoading}><RefreshCw size={13}/></button>
          {forest.catalogError && <span role="status">日期目录暂未更新</span>}
          <span><i className="forest-channel" style={{background:"#d64572"}}/>R · PC1 {(forest.manifest.embedding.variance[0]*100).toFixed(1)}%</span>
          <span><i className="forest-channel" style={{background:"#4f9e6d"}}/>G · PC2 {(forest.manifest.embedding.variance[1]*100).toFixed(1)}%</span>
          <span><i className="forest-channel" style={{background:"#4f7fc4"}}/>B · PC3 {(forest.manifest.embedding.variance[2]*100).toFixed(1)}%</span>
          <button className="forest-info-toggle" onClick={inspectForest}><Info size={13}/>数据速览</button>
        </div> : c40Mode && c40.manifest && c40.city ? <div className="map-legend forest-legend-bar c40-legend-bar">
          <label className="c40-space c40-city-switch" title={"数据快照 " + c40.manifest.snapshot}>
            <MapPin size={13}/>
            <select aria-label="C40 城市" value={c40.city.id} onChange={e=>switchC40City(e.target.value)}>
              {c40.manifest.cities.map(city=><option key={city.id} value={city.id}>{city.name}</option>)}
            </select>
            <ChevronDown size={12} className="c40-caret" aria-hidden="true"/>
          </label>
          <span className="c40-space-meta c40-snapshot">{c40.manifest.snapshot}</span>
          <span className="c40-space-meta c40-count">{c40.city.samples.toLocaleString()} 个多边形中心</span>
          <button className="forest-info-toggle" aria-label="刷新 C40 城市目录" title="刷新 C40 城市目录"
            onClick={c40.refreshCatalog} disabled={c40.catalogLoading}><RefreshCw size={13}/></button>
          {c40.catalogError && <span className="c40-space-meta" role="status">目录暂未更新</span>}
          {c40.frameError ? <button className="forest-info-toggle" onClick={c40.retryFrame}>图层载入失败 · 重试</button>
            : !c40.image && <span className="c40-space-meta" role="status">正在加载城市图层…</span>}
          <span className="c40-separator" aria-hidden="true"/>
          <span><i className="forest-channel" style={{background:"#d64572"}}/>R · PC1</span>
          <span><i className="forest-channel" style={{background:"#4f9e6d"}}/>G · PC2</span>
          <span><i className="forest-channel" style={{background:"#4f7fc4"}}/>B · PC3</span>
          <button className="forest-info-toggle" onClick={inspectC40}><Info size={13}/>数据速览</button>
        </div> : c40Mode ? <div className="map-legend c40-legend-bar">
          {c40.catalogError ? <button className="forest-info-toggle" onClick={c40.refreshCatalog}>城市目录载入失败 · 重试</button>
            : <span className="c40-space-meta" role="status">正在加载 C40 城市目录…</span>}
        </div> : !layer && <div className={"map-legend"+(smoothedMode?" heatmap-legend":"")}>
          {!catalogMode && <span className="legend-color" />}
          <span>
            {s.visualization
              ? "风场可视化 · NOAA GFS"
              : s.dataView?.kind === "ctd"
                ? dataInfo!.label + " · 采样网格均值（" + dataInfo!.unit + "）"
                : s.dataView?.kind === "front"
                  ? "实际前缘线 · 首期棕色 / 末期绿色"
                  : c
                    ? model?.area
                      ? "金色为范围 · 绿色深浅按格内定位依据条数"
                      : "绿色深浅按格内定位依据条数"
                    : sceneMode ? countLegend : catalogMode
                      ? (cesiumProof && !cesiumDistribution ? "所选格网 · 权威目录覆盖" : distributionModes[distributionStyle].legendTitle)
                      : "模拟记录密度（条/km²）"}
          </span>
          {activeLayerPick && "targetDepth" in activeLayerPick && <output aria-label="已选观测">
            {activeLayerPick.hit.sample.name} · {activeLayerPick.hit.sample.date.slice(0,10)} · {activeLayerPick.hit.sample.depth} m · {activeLayerPick.hit.sample.value} {dataInfo?.unit}
          </output>}
          {activeLayerPick && "view" in activeLayerPick && <output aria-label="已选观测">
            {activeLayerPick.view.kind==="front"&&activeLayerPick.view.glacier} · {activeLayerPick.hit.observedOn}
          </output>}
          {catalogMode && !sceneMode ? (
            cesiumProof && !cesiumDistribution ? null : <DistributionLegend mode={distributionStyle}/>
          ) : catalogMode ? (
            <span className="distribution-ramp" role="img" aria-label="观测数量由少到多" title="点选网格查看精确观测数量。">
              <span>少</span><i style={{background:`linear-gradient(to right, ${sceneScale.map(bin=>bin.sceneColor).join(",")})`}}/><span>多</span>
            </span>
          ) : (
            !catalogMode && !c && <span className="density-ramp" />
          )}
          {catalogMode && !sceneMode && s.mapResult?.clusterOverlay && <span className="cluster-legend">局地聚集</span>}
          {catalogMode && s.filters.source==="paper" && s.mapResult && !s.mapResult.selection && <span className="paper-legend">论文研究数据的空间依据</span>}
          {(!pushMode || coarsePush) && <small>
            {frame.visibleCells.toLocaleString()}{" "}
            {s.visualization
              ? "个原网格值 / 幅"
              : s.dataView?.kind === "front"
                ? "条前缘"
                : c
                  ? "命中格"
                  : "可见格"}
          </small>}
        </div>}
        {publicLayer ? <div className="grid-toolbar">
          <button className="distribution-source-picker" onClick={s.origin ? leaveDetail : ()=>openVisualization("catalog",null)}>
            <Layers size={14}/>{s.origin?.view==="discover" ? "返回数据触达" : s.origin ? "返回进入前的结果" : "返回数据分布"}
          </button>
        </div> : <div className="grid-toolbar">
          {!layer && !s.visualization && !s.dataView && !c ? <label className="distribution-source-picker">
            <Layers size={14}/><span>数据分布</span>
            <select aria-label="全景数据来源" value={s.filters.source} onChange={e=>{
              const source=e.target.value;
              const records=source==="constellation"?assets.flatMap(a=>observationById(a.id)||[]):[];
              patch({overview:"catalog",mapResult:null,mapFocus:null,origin:null,selection:null,source:-1,
                evidence:null,inspector:null,filters:{...emptyFilters(),source},layer:"all",
                ...(records.length?{camera:observationBatchCamera(records)}:{})});
            }}>
              <option value="">全部来源</option>
              {s.filters.source==="expert" && <option value="expert" hidden>科学家推荐</option>}
              <option value="public">开放触达</option><option value="haina">海纳数据枢纽</option>
              {!hasAccount() && <option value="constellation" disabled={strictCesiumMode}>
                {strictCesiumMode ? "三体星座（当前地图暂不支持）" : "三体星座"}
              </option>}<option value="paper">论文研究数据</option>
            </select>
          </label> : <button className="distribution-source-picker" onClick={()=>openVisualization("catalog",null)}><Layers size={14}/>返回数据分布</button>}
          {catalogMode && (!cesiumProof || strictCesiumMode) && <DistributionModePicker
            value={strictCesiumMode && requestedDistribution==="contours" ? "grid" : requestedDistribution}
            context={distributionContext} allowContours={!strictCesiumMode} onChange={setDistributionStyle}/>}
          <select
            aria-label="网格体系"
            value={s.gridSystem}
            onChange={(e) =>
              patch({
                gridSystem: e.target.value as "h3" | "s2",
                selection: null,
              })
            }
          >
            <option value="h3">H3 网格</option>
            <option value="s2">S2 网格</option>
          </select>
          <span className="toolbar-divider" />
          <strong>{frame.productCell && "浏览网格 "}{frame.gridLabel}</strong>
          <button
            className="grid-policy-button"
            aria-label="查看网格选级规则"
            aria-expanded={policy}
            aria-controls={policy ? "grid-policy-description" : undefined}
            onClick={() => setPolicy(!policy)}
          >
            <Info size={14} />
          </button>
          <span className="toolbar-divider" />
          <label>
            <input
              type="checkbox"
              checked={s.mesh}
              onChange={(e) => patch({ mesh: e.target.checked })}
            />
            网格线
          </label>
        </div>}
        </div>
        {frame.loading && (!publicLayer || !toolsHost) && (
          <div className="map-hint">{frame.loading}</div>
        )}

        {!publicLayer && policy && (
          <div className="grid-policy-popover" id="grid-policy-description">
            <strong>为什么显示这一级？</strong>
            <p>{s.camera.reason}</p>
            <p>
              H3 R2–R7 / S2 L5、L6、L8、L9、L11、L12
              按近似面积对应六档视野。缩放更新显示层级，选中网格保留原范围。
            </p>
          </div>
        )}
      </div>
  </div>;
  return (
    <section
      ref={globeRoot}
      className={"earth-view" + (toolsHost?" globe-docked":"") + (publicLayer ? (toolsHost ? " haina-public-mode haina-docked" : " haina-public-mode") : "") + (s.visualization ? " wind-mode" : "")+((catalogMode||forestMode||c40Mode||publicLayer)?" catalog-distribution":"")}
      data-wind-theme={s.visualization ? windTheme : undefined}
      data-globe-policy={strictCesiumMode ? "cesium-only" : undefined}
      data-globe-unsupported={unsupportedCesium.join(" ") || undefined}
      data-desktop-catalog={desktopEntry&&catalogMode&&!s.dataView&&!s.visualization||undefined}
      aria-label="数据地球"
    >
      <GlobeLayerResources layers={visibleLayers} focus={s.globeLayerFocus} playing={animate} catalogues={s.publishedFieldCatalogues}
        viewport={cesiumProof?undefined:frame.publicViewport} report={report}/>
      <div className="earth-canvas-wrap">
        {!!publishedAnchors?.length&&<svg ref={publishedAnchorLayer} key={anchorIdentity}
            className="desktop-question-line desktop-question-anchors" aria-hidden="true" opacity="0"
            data-valid-anchors={publishedAnchors.length} data-anchor-state="pending">
            <path data-question-underlay=""/>
            <path data-question-arcs=""/>
            {[0,1,2].map(band=><path key={band} data-question-trail={band}/>)}
            <path data-question-head-halo=""/>
            <path data-question-head=""/>
            <path data-question-leader="" pathLength="1"/>
            {publishedAnchors.map(({kind,group},i)=><g key={i}>
              <circle data-question-pulse="" r="6" style={{animationDelay:-i*190+"ms"}} visibility="hidden"/>
              <circle data-kind={kind} data-group={group} cx="0" cy="0" r={questionAnchorRadius[kind]} visibility="hidden"/>
            </g>)}
          </svg>}
        {flightQuestion && (flightQuestion.published || questionPoint && questionPoint[0] > 0 && questionPoint[0] < viewWidth &&
          questionPoint[1] > 0 && questionPoint[1] < (canvas.current?.clientHeight ?? 0)) && <>
          {questionPoint && <svg className="desktop-question-line" aria-hidden="true">
            <path d={`M${questionPoint.join(" ")} Q${questionPoint[0]-25} ${questionY}, ${questionX+8} ${questionY+26}`}/>
            <circle cx={questionPoint[0]} cy={questionPoint[1]} r="3"/>
          </svg>}
          <button ref={questionCard} key={flightQuestion.published?.questionKey} type="button" className="desktop-question-flight"
            data-question-key={flightQuestion.published?.questionKey} aria-label={flightQuestion.query}
            data-valid-anchors={flightQuestion.published?publishedAnchors?.length??0:undefined}
            data-anchor-state={flightQuestion.published?publishedAnchors?.length?"pending":"unlocated":undefined}
            style={questionPoint?{left:questionX,top:questionY}:{left:"auto",right:18,top:"24%"}}
            onClick={()=>{
              if(!onDesktopQuestion)return;
              onDesktopQuestion(flightQuestion.query,flightQuestion.published);
            }}>
            {flightQuestion.published&&<span className="desktop-question-card-dot" aria-hidden="true"/>}
            <span className="desktop-question-card-title">{flightQuestion.query}</span>
            {flightQuestion.published&&<ArrowUpRight size={13} aria-hidden="true"/>}
          </button>
        </>}
        {globeReady&&!!desktopQuestions?.length&&<details className="desktop-legacy-questions">
          <summary className="desktop-resume">首页推荐问题</summary>
          <ul className="desktop-material-suggestions">
            {desktopQuestions.slice(0,defaultHomeQuestions.length).map(query=><li key={query}>
              <button type="button" onClick={()=>onDesktopQuestion?.(query)}>{query}</button>
            </li>)}
          </ul>
        </details>}
        {cesiumProof ? <div className="cesium-proof-host" ref={cesiumHost} style={{left:-rightInset}}/> :
          <canvas ref={canvas} role="img"
            aria-label={publicLayer?"海纳公开图层的数据地球":"可旋转、缩放与点选网格的数据地球"}/> }
        {!cesiumProof && <canvas ref={windCanvas} className="wind-particles-canvas" aria-hidden="true"/>}
        {!desktopLanding && s.flight?.kind==="place" && (
          <div ref={placePin} className="place-pin" role="img" aria-label={"定位标记："+(s.flight.label||"目标位置")}>
            <span className="place-pin-pulse" aria-hidden="true" />
            <span className="place-pin-dot" aria-hidden="true" />
            {s.flight.label && <span className="place-pin-label">{s.flight.label}</span>}
          </div>
        )}
      </div>

      {unsupportedCesium.length > 0 && <div className="cesium-capability-notice" role="status">
        Cesium 尚未实现{unsupportedCesium.map(limit => cesiumLimitLabels[limit]).join("、")}。
      </div>}

      {publicLayer&&frame.publicPoints===publicPoints&&frame.publicMarkers?.map(marker=>
        <button key={marker.id} type="button" className="haina-point-marker"
          aria-label={"火山："+marker.label} aria-pressed={publicLayer.point===marker.id}
          style={{left:marker.x,top:marker.y}} title={marker.label}
          onClick={()=>selectHainaPoint(marker.id)}/>)}
      {!publicLayer && hover && canvas.current && <GridHoverOverview hover={hover} filters={s.filters} batch={s.mapResult}
        index={hoverIndex} locate={geoOrientation} width={canvas.current.clientWidth-rightInset} height={canvas.current.clientHeight}
        pushConfigured={s.pushFeed?.offline?undefined:s.pushFeed?.configured}/>}

      {activeAnswer && frame.answerPins?.map((pin,i)=><button key={pin.assetId+":"+i}
        data-answer-id={activeAnswer.id} data-asset-id={pin.assetId} data-batch-id={activeAnswer.candidates?.resultBatch?.batchId}
        className={"answer-map-pin"+(pin.kind==="range"?" range":"")+(s.mapFocus?.assetId===pin.assetId?" focused":"")}
        style={{left:pin.x,top:pin.y}} aria-label={(pin.kind==="range"?"目录范围依据 ":"球上依据 ")+pin.number+"："+(assetById.get(pin.assetId)?.title || "资料")}
        onPointerEnter={()=>focusAnswerEvidence(activeAnswer,pin.assetId)} onPointerLeave={()=>focusAnswerEvidence(activeAnswer,null)}
        onFocus={()=>focusAnswerEvidence(activeAnswer,pin.assetId)} onBlur={()=>focusAnswerEvidence(activeAnswer,null)}
        onClick={()=>{
          focusAnswerEvidence(activeAnswer,pin.assetId,true);
          const reference=answerPinReference(activeAnswer,s.messages,pin);
          if(reference)attachScope(reference);
          else patch({chatOpen:true});
          document.querySelector(`[data-message-id="${CSS.escape(reference?.messageId??activeAnswer.id)}"] .answer-citation[data-asset-id="${CSS.escape(pin.assetId)}"]`)?.scrollIntoView({block:"nearest"});
        }}>{pin.kind==="range"?"范围 ":""}{pin.number}</button>)}
      {frame.productCell?.anchor && (
        <span className="product-cell-label" style={{ left: frame.productCell.anchor.x, top: frame.productCell.anchor.y }}>
          {frame.productCell.level} · {frame.productCell.count} 种产品参与着色
        </span>
      )}
      {s.visualization && (
        <>
          <WindControls
            key={compactWindControls ? "dialog" : "inline"}
            compact={compactWindControls}
            theme={windTheme}
            onThemeChange={changeWindTheme}
            chooseLevel={chooseWindLevel}
            chooseForecast={chooseWindForecast}
            ready={windLoad.ready}
            error={windLoad.error}
            retry={() => setWindRetry((value) => value + 1)}
          />
          {!compactWindControls && <WindLegend theme={windTheme} />}
        </>
      )}
      {frame.emptyCoveragePeriod === s.filters && !s.selection && <div className="map-coverage-empty" role="status">
        <span>当前视野与所选时段暂无可定位数据</span>
        <button type="button" onClick={() => setFilters({period:null,utcWindow:null})}>恢复全部时间</button>
      </div>}
      {cesiumProof && globeRenderFailed && <div className="globe-render-error" role="alert"
        style={{left:`calc(50% - ${rightInset / 2}px)`}}>
        <span>数据地球暂时无法绘制。</span>
        <button type="button" onClick={() => {
          setGlobeRenderFailed(false);
          setGlobeRetry(attempt => attempt + 1);
        }}>重试绘制</button>
      </div>}
      <div ref={locationBar} className="earth-location" aria-label="当前视野位置"
        style={{maxWidth:`calc(100% - ${rightInset}px - var(--map-toolbar-width, 40px) - var(--map-location-gap, 60px))`}}>
        <div className="geographic-context">
          <MapPin size={13} />
          <span className="location-path" title={orientation.label}>视野中心 · {orientation.label}</span>
          <small>
            {Math.abs(s.camera.center[0]).toFixed(2)}°
            {s.camera.center[0] < 0 ? "W" : "E"}　
            {Math.abs(s.camera.center[1]).toFixed(2)}°
            {s.camera.center[1] < 0 ? "S" : "N"}
          </small>
          {orientation.country && orientation.requestedLevel>0 && <details className="location-provenance" key={s.camera.center.join(",")+"/"+orientation.label}
            onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))e.currentTarget.open=false;}}>
            <summary aria-label="行政区位置依据"><Info size={12}/>{orientation.areas.length?"区划参考":orientation.pending?"定位中":orientation.error?"区划暂不可用":"区划未细分"}</summary>
            <div className="location-provenance-panel">
              <strong>{orientation.label}</strong>
              {orientation.areas.map(area=><p key={area.level+area.id}>{area.name}<small>{area.year} 年区划</small><small>{area.source} · {area.license}</small></p>)}
              {!!orientation.areas.length && <p>区划名称依据各层数据所载年份，可能与现行区划不同。视野放大后，显示到已提供且能核对的位置层级。</p>}
              {(orientation.error || orientation.partial) && <p>部分细分边界暂未载入，当前保留已核对的层级。</p>}
              {orientation.pending && <p>正在后台载入细分边界…</p>}
              {!orientation.pending && !orientation.error && !orientation.areas.length && <p>该点没有可核对的更细边界，保留图集位置。</p>}
              <a href="https://www.geoboundaries.org/" target="_blank" rel="noreferrer">行政边界来源：geoBoundaries</a>
            </div>
          </details>}
        </div>
        {!publicLayer && s.researchRegion && <ResearchRegionLayer layer={s.researchRegion}
          toggle={()=>patch({researchRegion:{...s.researchRegion!,visible:!s.researchRegion!.visible}})}
          locate={()=>flyToResearchRegion(s.researchRegion!.region,s.researchRegion!.messageId)}/>}
      </div>
      {publicLayer || s.visualization || layer ? null : c ? (
        <div className="earth-task-card">
          <div className="task-label">
            <span>
              {c.id} · {c.verified ? "已核来源" : "来源目录"}
            </span>
            <button
              aria-label="退出当前研究"
              onClick={() =>
                patch({
                  caseId: null,
                  filters: emptyFilters(),
                  selection: null,
                  layer: "all",
                  camera: {
                    center: [105, 25],
                    zoom: 1,
                    reason: "全球数据分布总览",
                  },
                })
              }
            >
              <X size={14} />
            </button>
          </div>
          {(shell.layout==="canvas" || shell.paired || !!s.messages.length || !!s.selection || shell.study || shell.hourly) &&
            <h2>{c.title}</h2>}
          <p>
            {s.dataView?.kind === "ctd"
              ? dataInfo!.label +
                " · " +
                selectedStation(s.dataView).date.slice(0, 10) +
                " · 目标深度 " +
                s.dataView.depth +
                " m"
              : s.dataView?.kind === "front"
                ? s.dataView.glacier +
                  " · " +
                  (s.dataView.epoch === "compare" ? "首末前缘对照" : "单期前缘")
                : !c.verified
                  ? c.region + " · 尚无已核局地记录"
                  : model?.caption}
          </p>
          {c.id === "wind" && <DatasetActions caseId="wind" index={0} />}
          {s.origin && !s.dataView && (
            <button className="candidate-link" onClick={leaveDetail}>
              返回候选列表
            </button>
          )}
          {!s.dataView && (
            <button
              className="candidate-link"
              onClick={() => inspectCandidates(snapshot())}
            >
              查看研究所需资料
            </button>
          )}
          {(c.verified || s.dataView) && (
            <div className="task-options">
              {s.dataView ? (
                <button onClick={leaveDetail}>
                  {s.origin ? "返回进入前的结果" : "返回证据分布"}
                </button>
              ) : (
                <select
                  aria-label="球面输出"
                  value={s.layer}
                  onChange={(e) =>
                    patch({
                      layer: e.target.value as MapLayer,
                      selection: null,
                    })
                  }
                >
                  <option value="all">证据分布</option>
                  <option value="verified">实读数据</option>
                  <option value="joint">共同可用</option>
                  {c.id === "Q02" && (
                    <option value="paired">DEM 与边界同地</option>
                  )}
                </select>
              )}
              <button
                onClick={() =>
                  patch({
                    camera: fitCamera(c.id, s.filters, s.layer) || s.camera,
                    selection: null,
                  })
                }
              >
                <LocateFixed size={13} />
                定位全貌
              </button>
            </div>
          )}
          {model?.places && (
            <div className="place-links">
              {model.places.map(([label, term]) => (
                <button
                  key={term}
                  aria-pressed={s.filters.place === term}
                  onClick={() =>
                    setFilters(
                      { place: s.filters.place === term ? "" : term },
                      true,
                    )
                  }
                >
                  {label}
                  <ArrowUpRight size={11} />
                </button>
              ))}
            </div>
          )}
          {s.layer === "joint" && (
            <div className="map-gap">当前材料尚未通过全部联合使用条件。</div>
          )}
          {s.filters.period && (
            <button
              className="filter-chip"
              onClick={() => setFilters({ period: null })}
            >
              {s.filters.period.join("–")} 年 <X size={11} />
            </button>
          )}
          {s.filters.depth && (
            <button
              className="filter-chip"
              onClick={() => setFilters({ depth: null })}
            >
              {s.filters.depth.join("–")} m <X size={11} />
            </button>
          )}
          {s.filters.maxDem !== null && (
            <button
              className="filter-chip"
              onClick={() => setFilters({ maxDem: null })}
            >
              DEM ≤ {s.filters.maxDem} m<X size={11} />
            </button>
          )}
        </div>
      ) : showOverview && (
        <div className={"earth-overview"+(pushMode?" push-overview":"")} style={s.researchRegion && catalogMode?{top:locationBottom,bottom:"auto"}:undefined}>
          <span className="overview-rule" />
      {s.mapResult?.answerId && <div className="globe-answer-context">
        <div className="globe-answer-summary" role="status"><MapPin size={13}/><span>{s.mapFocus && focusedEvidence
          ? (assetById.get(s.mapFocus.assetId)?.title || "所选资料")+(focusedEvidence.kind==="local"?" · 数据位置已高亮":focusedEvidence.kind==="global"?" · 全球覆盖已高亮":focusedEvidence.coverageGeometries?.length?" · 目录范围已高亮":" · 数据位置待核")
          : "正在显示："+s.mapResult.title}</span>
          <button onClick={()=>patch({mapResult:null,mapFocus:null})} aria-label="解除本轮结果范围"><X size={13}/></button>
        </div>
        {activeAnswer && <div className="globe-answer-reference-list" role="group" aria-label="本轮地图依据">
          {catalogueMembership&&<small data-catalogue-membership-note>区域和编号表示原授权范围内的目录成员；无独立几何的条目坐标尚未核实，未加载观测影像。</small>}
          {answerReferences.map(ref=>{const evidence=mappedEvidence.get(ref.assetId);if(!evidence)return null;
            return <button key={ref.number} className={(s.mapFocus?.assetId===ref.assetId?"focused ":"")+(evidence.kind==="unlocated"?"unlocated":"")}
              title={(assetById.get(ref.assetId)?.title || "资料")+(evidence.kind==="range"?" · 目录范围，非精确数据位置":"")}
              onPointerEnter={()=>focusAnswerEvidence(activeAnswer,ref.assetId)} onPointerLeave={()=>focusAnswerEvidence(activeAnswer,null)}
              onClick={()=>flyToEvidence(activeAnswer,ref.assetId)}>{evidence.kind==="global"?"全球":evidence.kind==="range"?"范围":evidence.kind==="unlocated"?(catalogueMembership?"目录成员":"待定位"):"位置"}〔{ref.number}〕</button>;
          })}
        </div>}
      </div>}

          {catalogMode ? (
            <>
              {s.mapResult && !s.mapResult.answerId && <p className="batch-title" title={s.mapResult.title}>{s.mapResult.title} · {s.filters.source==="paper" ? visibleItems.length+" 份论文研究数据" : products(visibleItems).size+" 种产品"}</p>}
              {pushMode ? <>
                <p className="push-count">{products(visibleItems).size} 种产品 · {pushedRecords.length} 条观测 · {new Set(pushedRecords.map(r=>r.satellite)).size} 颗卫星</p>
                <small>{pushedRecords.length?(pushedRecords.every(r=>r.test)?"联调数据 · ":"")+
                  (s.mapResult?"当前结果":"接收目录 · 每日刷新") : s.mapResult ? "本轮没有符合条件的星座观测" : s.pushFeed?.offline?"接收服务暂不可用":s.pushFeed?"等待星座推送 · 每日刷新":"正在读取观测"}</small>
                {pushedRecords.length>0 && <div className="push-extent">
                  <button onClick={()=>patch({camera:{...observationBatchCamera(pushedRecords),zoom:1},selection:null})}>全球分布</button>
                  <button onClick={()=>patch({camera:observationBatchCamera(pushedRecords),selection:null})}>定位观测</button>
                </div>}
              </> : null}

              {s.mapResult?.selection && (
                <div className="frozen-grid-note">
                  <span>原选网格 · {s.mapResult.selection.grid.label}{frame.productCell && ` · ${frame.productCell.count} 种产品参与着色`}</span>
                  <button
                    onClick={() =>
                      patch({
                        mapResult: {
                          ...s.mapResult!,
                          selection: null,
                          originKind: s.mapResult!.caseId
                            ? "research"
                            : "catalog",
                          title: "原批资料 · 重新选格",
                        },
                        selection: null,
                      })
                    }
                  >
                    解除原选格
                  </button>
                </div>
              )}
              {s.mapResult && s.origin && (
                <button className="candidate-link" onClick={leaveDetail}>
                  返回候选列表
                </button>
              )}
              {s.filters.type && <button className="candidate-link" aria-label={"清除形态筛选："+s.filters.type} onClick={()=>setFilters({type:""})}>
                {s.filters.type} <X size={11}/>
              </button>}
            </>
          ) : (
            <>
              <p>探索多源地学数据的空间分布</p>
              <strong>
                10,000,000<span>条空间记录</span>
              </strong>
              <small>模拟分布 · 从科学问题进入已核数据与线索</small>
              <div className="source-switch">
                <select
                  aria-label="全景数据来源"
                  value={s.source}
                  onChange={(e) => patch({ source: +e.target.value })}
                >
                  <option value={-1}>全部来源</option>
                  <option value={0}>海纳收录示例</option>
                  <option value={1}>论文线索示例</option>
                  <option value={2}>科学家推荐示例</option>
                </select>
              </div>
            </>
          )}
        </div>
      )}
      <div className="earth-side-controls" ref={controls}>
        {s.flight?.kind==="catalogue" && <button type="button" aria-label="取消飞行查目录" title="取消飞行查目录" onClick={cancelCatalogueFlight}>
          ×
        </button>}
        <button type="button" className="map-chat-toggle" aria-label={s.chatOpen?"收起 Chat":"打开 Chat"} title={s.chatOpen?"收起对话":"展开对话"}
          aria-expanded={s.chatOpen} aria-controls="oneearth-chat-panel"
          onClick={()=>patch({chatOpen:!s.chatOpen})}><PanelRight size={18}/></button>
        <FocusView label="地图"/>
        <button ref={layerMenuButton} type="button" data-basemap aria-label={catalogueControls?"图层与底图，目录筛选":"切换底图"}
          aria-description={catalogueControls?"管理数据图层、底图、数据来源与网格":"管理数据图层与底图"}
          title="图层与底图" aria-expanded={basemapOpen} aria-haspopup="dialog"
          onClick={()=>{if(basemapOpen)closeLayerMenu();else setBasemapOpen(true);}}>
          <ActionIcon name="data" size={18} />
        </button>
        <span />
        <button data-reset aria-label="恢复全球视图" title="恢复全球视图">
          <Globe size={18} />
        </button>
        {catalogueControls && <button type="button" aria-label={questionCatalogue?"显示地图分布":"显示目录定位"}
          title={questionCatalogue?"显示或隐藏地图分布":"显示或隐藏目录定位"}
          aria-pressed={directoryVisible} onClick={()=>setDirectoryVisible(visible=>!visible)}><Layers size={18}/></button>}
        <button type="button" className="map-locate-research" aria-label={desktopCatalogue?"恢复目录视野":"回到研究范围"}
          title={desktopCatalogue?"恢复目录视野":"回到研究范围"} disabled={!desktopCatalogue&&!s.researchRegion}
          onClick={()=>{
            if(desktopCatalogue&&desktopDirectory){
              renderer.current?.flyTo({center:desktopDirectory.center,zoom:1.1,reason:"目录定位 · "+desktopDirectory.label});
              return;
            }
            const research=s.researchRegion;
            if(research)flyToResearchRegion(research.region,research.messageId);
          }}><Focus size={18}/></button>
        <span />
        <button data-plus aria-label="放大地球">
          <Plus size={19} />
        </button>
        <button data-minus aria-label="缩小地球">
          <Minus size={19} />
        </button>
      </div>
      {basemapOpen && <GlobeLayerMenu basemapId={basemapId} basemapError={basemapError}
        layers={s.globeLayers} focus={s.globeLayerFocus} chooseFocus={focusGlobeLayer} setVisibility={setGlobeLayerVisible}
        chooseBasemap={id=>{setBasemapId(id);closeLayerMenu();}} close={closeLayerMenu}
        catalogueControls={directoryFilters} closeExpanded={catalogueControls?closeDirectoryPolicy:undefined}/>}
      {basemapId && basemapLoading && <div className="basemap-status">正在载入底图…</div>}
      {basemapId && !basemapLoading && basemapError && <div className="basemap-status error">{basemapError}</div>}
      {basemapId && basemapFrame && (
        <div className="basemap-attribution" title={basemapStyle(basemapId)?.attribution}>
          {basemapStyle(basemapId)?.name} · 底图 © Esri
        </div>
      )}
      {inlineGrid ? createPortal(<GridResult label={s.selection!.grid.label} count={outsideFrozen?undefined:selectedCount}
        onClear={()=>patch({selection:null})}>{gridCard}</GridResult>,shell.gridHost!) : gridCard}
      {s.dataView?.kind === "ctd" && (
        <div className="data-map-scale">
          <span>仅着色有样本的网格 · 最近实测层 ±5 m</span>
          <div className="scalar-color-ramp" />
          <div>
            <small>{dataInfo!.min.toFixed(2)}</small>
            <small>
              {dataInfo!.max.toFixed(2)} {dataInfo!.unit}
            </small>
          </div>
          {!ctdSamples(s.dataView, s.filters).length && (
            <p>本采样日没有符合该深度与变量的有效值。</p>
          )}
        </div>
      )}
      {catalogueControls
        ? <div className="desktop-directory-map-status" data-directory-marks-hidden={!directoryVisible||undefined} ref={desktopDirectoryStatusRef}/>
        : toolsHost ? createPortal(footer, toolsHost) : footer}
    </section>
  );
}
