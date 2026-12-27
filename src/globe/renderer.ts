import type {QuestionAnchorFrame} from "./desktop-question-anchors";
import type {ViirsPublication} from "../domain/haina-published-raster";
import type {CesiumDatasetPick} from "./cesium-dataset-layers";
import type {PublishedRasterTarget} from "../domain/published-raster-observation";
import {atlasEdgeLight,atlasLight,atlasOpeningMesh,atlasSurfaceShade} from "./desktop-atlas-style";
import {loadDesktopRelief} from "./desktop-relief";
import {createViirsPainter,type ViirsRaster} from "./haina-viirs-painter";
import {hainaBoundsOnScreen,type HainaViewport} from "./haina-viewport";
import {pointInHainaFootprint,type HainaPatch} from "../domain/haina-published-raster";
import {inPublicBounds,type PublicLayerPoint,type PublicLayerSelection} from "../domain/haina-public-layer";
import {createRainPainter} from "./rain-layer";
import type {RainTiles} from "./rain-tiles";
import {rainCell,rainGrid,rainFactors} from "../domain/rainfall";
import { rememberClientError } from "../domain/client-error";
import {answerEvidence} from "../domain/answer-map";
import {createCameraMotion} from "./camera-motion";
import {createHoverIntent,type GridHover} from "./grid-hover";
import {createFieldPainter} from "./regional-layer";
import {createGeoImagePainter,type GeoImageFrame} from "./geo-image-layer";
import {createDistributionPainters} from "./distribution-painters";
import {resolveDistributionMode,type DistributionMode} from "../domain/distribution-modes";
import { clusterOverlay, paperOverlay } from "./distribution-overlays";
import {createAsyncCoverageViewport} from './async-viewport';
import {createCoverageClient} from "./coverage-client";
import {backgroundCoverageProduct,regionRecords} from "../domain/product-distribution";
import {drawObservationLabels,drawCellCounts} from "./observation-labels";
import {coarseObservationGrid} from "../domain/observation-grid";
import { observationAssets, catalogRevision } from "../domain/datasets";
import { observationById, observationGeometry } from "../domain/push-observations";
import { visibleObservation } from "../domain/results";
import { earthSearchId, inventoryId } from "../domain/earth-search";
import { catalogEvidenceGrid, includesArea, outsideMappedSelection } from "../domain/results";
import { createWindParticles, drawWindSurface, type WindTheme } from "./wind-layer";
import { getWindData, windFrame, windManifest } from "../domain/wind";
import { drawGrid } from "../data/evidence/research-grid.mjs";
import { drawDataLayer } from "./data-layer";
import {
  geoOrthographic,
  geoGraticule10,
  geoPath,
  geoDistance,
  geoArea,
  geoCentroid,
} from "d3-geo";
import { feature } from "topojson-client";
import atlas from "world-atlas/land-110m.json";
import { cellArea } from "h3-js";
import { createGridStore } from "../data/evidence/grid-store.mjs";
import { createS2Store, s2IdAt } from "../data/evidence/s2-store.mjs";
import { drawResearchMap } from "../data/evidence/research-spatial.mjs";
import { navigation, resolution } from "../data/evidence/globe-navigation.mjs";
import type backgroundData from "../data/evidence/background-overview.json";
import {
  gridSpec,
  cellAt,
  cellShape,
  indexFor,
  spatialEntries,
  getModel,
} from "../domain/spatial";
import type {
  DataView,
  VisualizationState,
  Camera,
  Filters,
  GridSpec,
  GridSystem,
  MapLayer,
  Selection,
  Coordinate,
} from "../domain/types";
type PublicOverlay=Pick<Scene,"publicPoints"|"publicImage"|"publicRaster"|"publicSample"|"publicPick"|"publicPatches"|"publicViirs"|"publicViirsPublication">;
export type GlobeLayerRender=
  | (PublicOverlay & {id:string;kind:"public";selection:PublicLayerSelection})
  | {id:string;kind:"field";selection:{id:string;frame:number};image?:GeoImageFrame|null;publishedRaster?:PublishedRasterTarget;texture?:Uint8ClampedArray|null;rain?:RainTiles|null}
  | {id:string;kind:"wind";selection:VisualizationState}
  | {id:string;kind:"data";selection:DataView;filters:Filters;gridSelection:Selection|null};

export interface Scene {
  desktopEntry?:boolean;
  desktopLanding?:boolean;
  desktopQuestionFrame?:QuestionAnchorFrame;
  desktopAtlas?:boolean;
  catalogueVisible?:boolean;
  datasetLayers?:GlobeLayerRender[];
  datasetFocus?:string|null;
  onDatasetPick?:(pick:CesiumDatasetPick,grid:GridSpec)=>boolean;
  flight?:{kind?:"research-region"|"place"|"grid"|"layer-control"}|null;
  researchRegion?:import("../domain/research-region").ResearchRegionLayer|null;
  observationGlobe?:boolean;
  onObservationPick?:(x:number,y:number)=>void;
  answerReferences?: {assetId:string;number:number}[];
  pending?:boolean;
  mapFocus?: {answerId:string;assetId:string;locked:boolean}|null;
  catalogStyle?: DistributionMode;
  paperFeed?:{revision?:string}|null;
  fieldLayer?: {id:string;frame:number}|null;
  publicLayer?: PublicLayerSelection|null;
  publicPoints?:PublicLayerPoint[];
  publicImage?:GeoImageFrame;
  publicRaster?:string;
  publicSample?:Coordinate;
  publicPick?:(point:Coordinate,patch?:HainaPatch)=>void;
  publicPatches?:HainaPatch[];
  publicViirs?:ViirsRaster;
  publicViirsPublication?:ViirsPublication;
  fieldTexture?:Uint8ClampedArray|null;
  fieldImage?:GeoImageFrame|null;
  fieldRaster?:PublishedRasterTarget;
  basemap?:GeoImageFrame|null;
  basemapId?:string;
  fieldRain?:RainTiles|null;
  windTheme: WindTheme;
  mapResult?: import("../domain/types").CandidateSet | null;
  overview?: "catalog" | "simulation";
  visualization?: VisualizationState | null;
  rightInset?: number;
  compactCanvas?: boolean;
  caseId: string | null;
  camera: Camera;
  gridSystem: GridSystem;
  filters: Filters;
  layer: MapLayer;
  selection: Selection | null;
  mesh: boolean;
  source: number;
  dataView: DataView | null;
}
export interface FrameInfo {
  desktopOpening?:boolean;
  paintedRasters?:PublishedRasterTarget[];
  viirs?:{ready:boolean;failed:boolean;empty:boolean};
  publicPoints?:PublicLayerPoint[];
  publicMarkers?:{id:string;label:string;x:number;y:number}[];
  publicViewport?:HainaViewport;
  answerPins?: {assetId:string;number:number;x:number;y:number;kind:"local"|"range"}[];
  clusterKeys?: string[];
  coloredProducts?: number;
  coloredSelection?: string;
  coverageSelection?: {selection: Selection; filters: Filters; batch: Scene["mapResult"]; revision: string; notice?: string};
  emptyCoveragePeriod?: Filters;
  productCell?: { level: string; count: number; anchor: { x: number; y: number } | null };
  gridLabel: string;
  level: number;
  visibleCells: number;
  loading: string;
  anchor: { x: number; y: number } | null;
}
export function createRenderer(
  canvas: HTMLCanvasElement,
  controls: HTMLElement,
  getScene: () => Scene,
  onCamera: (c: Camera) => void,
  onSelect: (s: Selection) => void,
  onFrame: (f: FrameInfo) => void,
  windCanvas?: HTMLCanvasElement,
  onError?: (error: Error | null) => void,
  onHover?: (hover:GridHover|null) => void,
  onManualNavigation?: () => void,
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("浏览器未提供 Canvas 绘图环境");
  const desktopBackdrop=canvas.closest<HTMLElement>(".main-workspace");
  let backdropCircle="";
  let drawingFailed = false;
  let hoverIntent:ReturnType<typeof createHoverIntent<GridHover>>|undefined;
  let hovered:GridHover|null=null;
  let disposed = false,
    frame = 0,
    projection = geoOrthographic();
  const drawField=createFieldPainter();
  const drawGeoImage=createGeoImagePainter();
  let rainPainter:ReturnType<typeof createRainPainter>|undefined;
  const distributionPainters=createDistributionPainters();
  const particles = windCanvas ? createWindParticles(windCanvas) : null;
  const land = feature(atlas as any, (atlas as any).objects.land);
  const graticule = geoGraticule10();
  const basemapPaths=new WeakMap<object,{key:string;path:Path2D}>();
  const h3Store = createGridStore(schedule);
  let s2Store: ReturnType<typeof createS2Store> | undefined;
  const getS2Store = () => s2Store ??= createS2Store(schedule);
  let background: typeof backgroundData | undefined;
  let backgroundRows: {id: string; row: number[]}[] = [];
  let backgroundPending: Promise<void> | undefined;
  let drawPolitical: typeof import("../data/evidence/geo-orientation.mjs").drawPolitical | undefined;
  let firstFrame = true;
  let desktopRelief: Awaited<ReturnType<typeof loadDesktopRelief>>;
  let reliefStarted: number|undefined;
  let reliefRequested = false;
  let reliefSettled = false;
  let initialDesktopView = true;
  let lastAmbientTime:number|undefined;
  let ambientHeld = false;
  let wasDesktopLanding = false;
  const reduceMotion=matchMedia("(prefers-reduced-motion: reduce)");
  function desktopOpening(now:number,scene:Scene) {
    if(!scene.desktopEntry || !scene.desktopLanding || reduceMotion.matches)return 4470;
    if(!reliefRequested){
      reliefRequested=true;
      void loadDesktopRelief().then(relief=>{
        if(disposed){relief?.dispose();return;}
        if(relief && getScene().desktopLanding){
          desktopRelief=relief;
          reliefStarted=performance.now();
        }else relief?.dispose();
      }).catch(error=>rememberClientError(error,"desktop-relief")).finally(()=>{
        reliefSettled=true;
        schedule();
      });
    }
    return reliefStarted===undefined?4470:Math.min(4470,now-reliefStarted);
  }
  import("../data/evidence/geo-orientation.mjs").then(atlas => {
    if (!disposed) { drawPolitical = atlas.drawPolitical; schedule(); }
  }).catch(error => rememberClientError(error, "globe-orientation"));
  function loadBackground() {
    backgroundPending ??= import("../data/evidence/background-overview.json").then(module => {
      if (!disposed) {
        background = module.default;
        const grid = gridSpec("h3", 2);
        backgroundRows = background.world.map(row => ({id: cellAt([row[0],row[1]],grid), row}));
        schedule();
      }
    }).catch(error => {
      rememberClientError(error, "globe-simulation");
      if (!disposed) onError?.(new Error("模拟网格暂时无法载入，请重试。"));
    }).finally(() => { backgroundPending = undefined; });
    return backgroundPending;
  }
  const areaCache = new Map<string, number>();
  const coverageClient = createCoverageClient(schedule);
  const selectedCoverageClient = createCoverageClient(schedule);
  let regionView:{revision:number;filters:Filters;batch:Scene["mapResult"];regions:ReturnType<typeof regionRecords>}|undefined;
  let focusView:{batch:Scene["mapResult"];filters:Filters;layer:MapLayer;revision:number;evidence:ReturnType<typeof answerEvidence>}|undefined;
  const motion=createCameraMotion({read:()=>getScene().camera,commit:onCamera,
    changed:()=>{markInteraction();schedule();},
    canFly:()=>{
      const {pending,flight}=getScene();
      // A pending answer must not interrupt an explicit navigation already underway.
      return !disposed && (!pending || flight?.kind==="grid" || flight?.kind==="research-region" ||
        flight?.kind==="place" || flight?.kind==="layer-control");
    },
    flightChanged:flying=>{canvas.dataset.flying=String(flying);if(flying)hoverIntent?.cancel();}});
  const stopFlight=motion.stopFlight;
  const flyTo=(target:Camera)=>{
    if(getScene().desktopLanding && target.reason!=="全球总览")ambientHeld=true;
    motion.flyTo(target);
  };
  let interacting = false,pendingNavigation=false;
  let interactionTimer: ReturnType<typeof setTimeout> | undefined;
  const markInteraction = () => {
    hoverIntent?.cancel();
    interacting = true;
    clearTimeout(interactionTimer);
    interactionTimer = setTimeout(() => { interacting = false; motion.settle();schedule(); }, 160);
  };
  const coverageViewport=createAsyncCoverageViewport(schedule);
  let overlays: { key: string; cluster?: ReturnType<typeof clusterOverlay>; paper?: ReturnType<typeof paperOverlay> } | undefined;
  let observationRevision=0;
  let width = 0,
    height = 0,
    canvasBleed = 0,
    canvasTopBleed = 0;
  const radius = () =>
    Math.max(
      1,
      Math.min(
        (width || canvas.clientWidth) - (getScene().rightInset || 0),
        height || canvas.clientHeight,
      ) * (getScene().desktopEntry ? 0.481 : 0.455),
    );
  function paint(
    geometry: any,
    fill: string | CanvasGradient | null,
    stroke: string | null,
    alpha = 1,
    lineWidth = 0.6,
  ) {
    ctx!.globalAlpha = alpha;
    let path:Path2D|undefined;
    if(typeof Path2D!=="undefined" && (geometry===land || geometry===graticule)) {
      const key=JSON.stringify([projection.rotate(),projection.translate(),projection.scale(),projection.clipExtent()]);
      let cached=basemapPaths.get(geometry);
      if(cached?.key!==key){
        const next=new Path2D();
        geoPath(projection,{beginPath:()=>{},moveTo:next.moveTo.bind(next),lineTo:next.lineTo.bind(next),arc:next.arc.bind(next),closePath:next.closePath.bind(next)})(geometry);
        cached={key,path:next};basemapPaths.set(geometry,cached);
      }
      path=cached.path;
    } else {ctx!.beginPath();geoPath(projection, ctx!)(geometry);}
    if (fill) {
      ctx!.fillStyle = fill;
      if(path)ctx!.fill(path);else ctx!.fill();
    }
    if (stroke) {
      ctx!.strokeStyle = stroke;
      ctx!.lineWidth = lineWidth;
      if(path)ctx!.stroke(path);else ctx!.stroke();
    }
    ctx!.globalAlpha = 1;
  }
  function schedule() {
    if (disposed || frame) return;
    frame = requestAnimationFrame(() => {
      try {
        draw();
        if (drawingFailed) { drawingFailed = false; onError?.(null); }
      }
      catch (error) {
        frame = 0;
        drawingFailed = true;
        canvas.width = canvas.width;
        rememberClientError(error, "globe");
        onError?.(new Error("地球绘制中断，请点击恢复全球视图重试。"));
      }
    });
  }
  const drawViirs=createViirsPainter();
  let publicViewport:HainaViewport|undefined;
  const imagePainters=new Map<string,ReturnType<typeof createGeoImagePainter>>();
  let patchTargets:{patch:HainaPatch;x:number;y:number;coarse:boolean}[]=[];
  function mapViewport(scene:Scene,width:number,height:number):HainaViewport|undefined {
    const publicLayers=scene.datasetLayers?.filter(layer=>layer.kind==="public");
    const datasetId=publicLayers
      ? publicLayers.find(layer=>layer.selection.id===1835833)?.selection.id
        ?? publicLayers.find(layer=>layer.selection.id===1846104)?.selection.id
      : scene.publicLayer?.id;
    if(datasetId!==1835833&&datasetId!==1846104)return undefined;
    const center=scene.camera.center,radius=projection.scale();
    if(publicViewport?.datasetId===datasetId && publicViewport.width===width && publicViewport.height===height
      && publicViewport.radius===radius && publicViewport.center[0]===center[0] && publicViewport.center[1]===center[1])return publicViewport;
    return {datasetId,center,radius,width,height};
  }

  function drawPatchDirectory(selection:PublicLayerSelection,patches:HainaPatch[],viewport:HainaViewport,interactive:boolean) {
    const selected=selection.view?.replace("-","_");
    for(const patch of patches){
      if(!hainaBoundsOnScreen(patch.bounds,viewport)||geoDistance(viewport.center,patch.center)>=Math.PI/2)continue;
      const [x,y]=projection(patch.center)!;
      const [west,south,east,north]=patch.bounds;
      const coarse=Math.max(east-west,north-south)*viewport.radius*Math.PI/180<12;
      const color=patch.id===selected?"#ad570e":"#2f7764";
      if(coarse){
        ctx!.save();
        ctx!.beginPath();ctx!.arc(x,y,patch.id===selected?4.5:3.5,0,Math.PI*2);
        ctx!.fillStyle=color;ctx!.fill();ctx!.strokeStyle="#fff";ctx!.lineWidth=1;ctx!.stroke();
        ctx!.restore();
      }else{
        paint({type:"Polygon",coordinates:[patch.footprint]},
          null,color,0.92,patch.id===selected?1.8:1.2);
      }
      if(interactive)patchTargets.push({patch,x,y,coarse});
    }
  }

  function patchAt(point:Coordinate,x:number,y:number,selected:string|undefined) {
    const geographic=patchTargets.filter(({patch})=>
      inPublicBounds(point,patch.bounds)&&pointInHainaFootprint(point,patch.footprint));
    if(geographic.length){
      return geographic.find(candidate=>candidate.patch.id===selected)?.patch
        ?? geographic.reduce((closest,item)=>Math.hypot(item.x-x,item.y-y)<Math.hypot(closest.x-x,closest.y-y)?item:closest).patch;
    }
    let distance=Infinity, nearest:HainaPatch|undefined;
    for(const candidate of patchTargets){
      if(!candidate.coarse)continue;
      const next=Math.hypot(candidate.x-x,candidate.y-y);
      const markerRadius=candidate.patch.id===selected?5:4;
      if(next<=markerRadius&&next<distance){distance=next;nearest=candidate.patch;}
    }
    return nearest;
  }

  function drawPointSelection([x,y]:[number,number]) {
    ctx!.save();
    ctx!.beginPath();
    ctx!.arc(x,y,7,0,2*Math.PI);
    ctx!.fillStyle="#fff1cf";
    ctx!.fill();
    ctx!.strokeStyle="#ad570e";
    ctx!.lineWidth=2;
    ctx!.stroke();
    ctx!.restore();
  }
  function drawStack(scene:Scene,stack:GlobeLayerRender[],focusWidth:number,g:GridSpec,showMesh:boolean,
    publicMarkers:NonNullable<FrameInfo["publicMarkers"]>) {
    const {center,zoom}=scene.camera;
    const wind=stack.find(layer=>layer.kind==="wind");
    const windData=wind&&getWindData();
    const dedicatedWind=stack.length===1&&wind&&!scene.basemap;
    const dark=dedicatedWind&&scene.windTheme!=="light";
    paint({type:"Sphere"},dark?"#092637":"#dcebf2",dark?"#749fad":"#9bb6c3");
    paint(land,dark?"#a4b8a709":"#f5f8f4",dark?"#b9d3cb88":"#b4c6bf");
    if(scene.basemap)drawGeoImage(ctx!,projection,scene.basemap,width,height,interacting);
    if(zoom<15)paint(graticule,null,dark?"#b5d7d22b":"#bad0d7",0.65);

    const rasterCount=stack.filter(layer=>layer.kind==="public"?layer.publicImage||layer.publicViirs:
      layer.kind==="field"?layer.image||layer.texture||layer.rain:
      layer.kind==="wind"&&layer.selection.color&&windData).length;
    const opacity=rasterCount>1?.66:1;
    const drawn:string[]=[];
    const paintedRasters:PublishedRasterTarget[]=[];
    let visibleCells=0;
    ctx!.save();
    ctx!.beginPath();ctx!.rect(0,0,focusWidth,height);ctx!.clip();
    ctx!.beginPath();ctx!.arc(...projection.translate(),projection.scale(),0,Math.PI*2);ctx!.clip();
    for(const layer of stack){
      let rendered=false;
      const frameImage=layer.kind==="public"?layer.publicImage:layer.kind==="field"?layer.image:undefined;
      ctx!.save();ctx!.globalAlpha=opacity;
      if(frameImage){
        let painter=imagePainters.get(layer.id);
        if(!painter){painter=createGeoImagePainter();imagePainters.set(layer.id,painter);}
        const visible=painter(ctx!,projection,frameImage,focusWidth,height,interacting);
        if(visible && layer.kind==="field" && layer.publishedRaster)paintedRasters.push(layer.publishedRaster);
        rendered=true;
      }
      if(layer.kind==="public"){
        if(layer.publicViirs){
          drawViirs(ctx!,projection,layer.publicViirs,focusWidth,height,interacting);
          canvas.dataset.publicTileLevel=String(layer.publicViirs.level);
          rendered=true;
        }
        if(rendered&&layer.id===scene.datasetFocus)
          canvas.dataset.publicRaster=layer.publicRaster??(layer.publicViirs?"global":"");
      }else if(layer.kind==="field"){
        if(layer.rain){
          rainPainter??=createRainPainter(schedule);
          const level=rainPainter.draw(ctx!,projection,layer.rain,layer.selection.frame,focusWidth,height,focusWidth,interacting);
          canvas.dataset.rainStep=String(rainFactors[level]*rainGrid.step);
          canvas.dataset.rainLoading=String(layer.rain.loading);
          rendered=true;
        }else if(layer.texture){
          drawField(ctx!,projection,layer.texture,focusWidth,height,interacting);
          rendered=true;
        }
      }else if(layer.kind==="wind"&&windData){
        if(layer.selection.color)drawWindSurface(ctx!,projection,windData,windFrame(layer.selection),focusWidth,height,scene.windTheme);
        rendered=true;
      }
      ctx!.restore();
      if(rendered)drawn.push(layer.id);
    }
    if(stack.some(layer=>layer.kind==="data"||layer.kind==="field")){
      ctx!.save();ctx!.globalAlpha=stack.some(layer=>layer.kind==="field"&&layer.selection.id==="rain")?.4:1;
      drawPolitical?.(ctx!,projection,interacting?1:zoom);ctx!.restore();
    }
    // Point symbols, exact coverage edges and observation lines stay legible above the rasters.
    for(const layer of stack){
      const focused=layer.id===scene.datasetFocus;
      if(layer.kind==="data"){
        const count=drawDataLayer(ctx!,projection,center,layer.selection,layer.filters,g,false,
          focusWidth,height,zoom,focused?layer.gridSelection:null);
        if(focused)visibleCells=count;
        drawn.push(layer.id);
      }
      if(layer.kind!=="public")continue;
      if(layer.publicPatches&&publicViewport){
        drawPatchDirectory(layer.selection,layer.publicPatches,publicViewport,focused);
        if(!drawn.includes(layer.id))drawn.push(layer.id);
      }
      if(layer.publicPoints){
        for(const point of layer.publicPoints){
          if(geoDistance(center,point.coordinate)>=Math.PI/2)continue;
          const p=projection(point.coordinate);
          if(!p||p[0]<8||p[0]>focusWidth-8||p[1]<8||p[1]>height-8)continue;
          if(focused)publicMarkers.push({id:point.id,label:point.label,x:p[0],y:p[1]});
          else{
            ctx!.beginPath();ctx!.arc(p[0],p[1],4,0,Math.PI*2);
            ctx!.fillStyle="#94521a";ctx!.fill();ctx!.strokeStyle="#fff7e5";ctx!.lineWidth=1;ctx!.stroke();
          }
        }
        if(!drawn.includes(layer.id))drawn.push(layer.id);
      }
      if(focused&&layer.publicSample&&geoDistance(center,layer.publicSample)<Math.PI/2){
        const p=projection(layer.publicSample);
        if(p&&p[0]>=0&&p[0]<=focusWidth&&p[1]>=0&&p[1]<=height){
          drawPointSelection(p);
          canvas.dataset.publicSample=layer.publicSample.join(",");
        }
      }
    }
    const focus=stack.find(entry=>entry.id===scene.datasetFocus);
    if(showMesh)drawGrid(ctx!,projection,center,g,focusWidth,height,zoom);
    if(scene.selection&&focus&&(focus.kind==="wind"||focus.kind==="field")){
      if(focus.kind==="field"&&focus.selection.id==="rain"){
        const {west,north}=rainCell(scene.selection.point),{step}=rainGrid;
        paint({type:"Polygon",coordinates:[[[west,north],[west+step,north],[west+step,north-step],[west,north-step],[west,north]]]},null,"#864c18",1,1.8);
      }else paint(cellShape(scene.selection.id,scene.selection.grid).geometry,null,"#975411",1,1.5);
    }
    ctx!.restore();
    for(const id of imagePainters.keys())if(!stack.some(layer=>layer.id===id))imagePainters.delete(id);
    canvas.dataset.globeLayers=JSON.stringify(drawn);
    if(focus?.kind==="wind")visibleCells=windData?windManifest.width*windManifest.height:0;
    return {visibleCells,paintedRasters,loading:focus?.kind==="wind"&&!windData?"正在载入真实 GFS 风场…":""};
  }

  function draw() {
    frame = 0;
    if (disposed) return;
    const current=getScene();
    if(current.desktopLanding!==wasDesktopLanding){
      lastAmbientTime=undefined;
      if(current.desktopLanding)ambientHeld=false;
      wasDesktopLanding=!!current.desktopLanding;
    }
    const now=performance.now();
    let camera=motion.camera();
    if(current.desktopLanding && initialDesktopView){
      initialDesktopView=false;
      if(!current.flight && !reduceMotion.matches){
        camera={...camera,center:[90,27]};
        motion.preview(camera);
      }
    }
    const ambient=current.desktopLanding&&(!reliefRequested||reliefSettled)&&!reduceMotion.matches&&!ambientHeld&&!document.hidden&&
      canvas.dataset.flying!=="true"&&!interacting&&!canvas.parentElement?.matches(":hover")&&
      !(document.activeElement instanceof HTMLTextAreaElement)&&
      !document.activeElement?.matches(".desktop-question-flight,.desktop-history-card,[data-history-hit],[data-history-node-hit]");
    if(ambient){
      const elapsed=lastAmbientTime===undefined?0:Math.min(46,now-lastAmbientTime);
      lastAmbientTime=now;
      if(elapsed){
        const lon=(camera.center[0]+2.12*elapsed/1000+540)%360-180;
        camera={...camera,center:[lon,camera.center[1]]};
        motion.preview(camera);
      }
    }else lastAmbientTime=undefined;
    const scene={...current,camera};
    if(!scene.pending)pendingNavigation=false;
    const stack=scene.datasetLayers;
    const catalog = !stack?.length && !scene.dataView && !scene.caseId && !scene.fieldLayer && !scene.publicLayer && !scene.visualization && scene.overview !== "simulation";
    // The catalogue's grid is its common foundation, including while the
    // distribution is loading or the user is rotating a smoothed view.
    const showMesh = scene.mesh;
    canvas.dataset.gridVisible=String(showMesh);
    canvas.dataset.basemap=scene.basemap?(scene.basemapId||"on"):"";
    const backdropMode=scene.desktopEntry&&catalog&&!scene.basemap?(scene.desktopLanding?"landing":"workbench"):undefined;
    if(desktopBackdrop){
      if(backdropMode&&desktopBackdrop.dataset.desktopGlobeEffects!==backdropMode)
        desktopBackdrop.dataset.desktopGlobeEffects=backdropMode;
      else if(!backdropMode&&desktopBackdrop.hasAttribute("data-desktop-globe-effects")){
        delete desktopBackdrop.dataset.desktopGlobeEffects;
        backdropCircle="";
      }
    }
    const wrap=canvas.parentElement;
    const logicalWidth=wrap?.clientWidth??canvas.clientWidth, logicalHeight=wrap?.clientHeight??canvas.clientHeight;
    const zoomedLanding=scene.desktopLanding&&scene.camera.zoom>1&&
      Math.min(logicalWidth-(scene.rightInset||0),logicalHeight)*.481*scene.camera.zoom>Math.min(logicalWidth,logicalHeight)/2;
    wrap?.toggleAttribute("data-desktop-zoom-overflow",zoomedLanding);
    const bitmapWidth=canvas.clientWidth,bitmapHeight=canvas.clientHeight;
    canvasBleed=backdropMode==="workbench"||zoomedLanding?Math.max(0,-canvas.offsetLeft):0;
    canvasTopBleed=zoomedLanding?Math.max(0,-canvas.offsetTop):0;
    width=canvasBleed?logicalWidth:bitmapWidth;
    height=canvasTopBleed?logicalHeight:bitmapHeight;
    if (!width || !height) return;
    const baseOnly = firstFrame && !stack?.length && !scene.caseId && !scene.dataView && !scene.fieldLayer && !scene.publicLayer && !scene.visualization;
    firstFrame = false;
    // Pointer coordinates and evidence stay in CSS pixels. Avoid four times the
    // raster work on Retina displays during motion; restore sharpness at rest.
    const dpr = Math.min(devicePixelRatio, interacting?1:2);
    const w = Math.round(bitmapWidth * dpr),
      h = Math.round(bitmapHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx!.setTransform(dpr, 0, 0, dpr, canvasBleed*dpr, canvasTopBleed*dpr);
    ctx!.clearRect(-canvasBleed, -canvasTopBleed, bitmapWidth, bitmapHeight);
    const openingTime=desktopOpening(now,scene);
    if(scene.desktopLanding && reliefRequested && !reliefSettled && !reduceMotion.matches)return;
    const opening=openingTime<4470;
    const zoom=scene.camera.zoom;
    const center=scene.camera.center;
    if(opening||ambient) schedule();
    canvas.dataset.opening=String(opening);
    const band = resolution(zoom);
    const g = gridSpec(scene.gridSystem, band);
    projection
      .rotate(center.map((n) => -n) as [number, number])
      .translate([(width - (scene.rightInset || 0)) / 2, height / 2])
      .scale(radius() * zoom)
      .clipExtent([
        [-canvasBleed, -canvasTopBleed],
        [bitmapWidth-canvasBleed, bitmapHeight-canvasTopBleed],
      ]);
    if(backdropMode&&desktopBackdrop){
      // Use the same frame's circle as the base globe and the opening relief.
      const [x,y]=projection.translate(), r=projection.scale();
      const circle=[x,y,r,height,scene.desktopLanding].join(",");
      if(circle!==backdropCircle){
        backdropCircle=circle;
        desktopBackdrop.style.setProperty("--desktop-globe-x",x+"px");
        desktopBackdrop.style.setProperty("--desktop-globe-y",y+"px");
        desktopBackdrop.style.setProperty("--desktop-globe-radius",r+"px");
        desktopBackdrop.style.setProperty("--desktop-globe-bottom",y+r+"px");
        // The landing backdrop has its own paint margin, without resizing the map.
        const spill=scene.desktopLanding?Math.min(r*.061+2,innerHeight*.05):0;
        const shadowDepth=Math.min(r*.061,Math.max(0,height+spill-y-r-1.5));
        desktopBackdrop.style.setProperty("--desktop-globe-shadow-depth",shadowDepth+"px");
      }
    }
    if(scene.observationGlobe){
      paint({type:"Sphere"},"#f5f7f7","#c6d2cf",1,0.8);
      paint(land,"#fcfcf9","#b9c6c1",1,0.7);
      ctx!.save();ctx!.globalAlpha=0.52;
      drawPolitical?.(ctx,projection,interacting?1:zoom);ctx!.restore();
      observationRevision++;
      canvas.dataset.painted="true";
      return;
    }
    let clusterKeys: string[] | undefined;
    let coloredProducts: number | undefined;
    let coverageSelection: FrameInfo["coverageSelection"];
    let coloredSelection: string | undefined;
    let productCell: FrameInfo["productCell"];
    let loading = "",
      visibleCells = 0, paintedRasters:PublishedRasterTarget[]=[];
    const publicMarkers:FrameInfo["publicMarkers"]=[];
    const focusWidth=Math.max(1,width-(scene.rightInset||0));
    publicViewport=mapViewport(scene,focusWidth,height);
    patchTargets=[];
    canvas.dataset.publicRaster="";
    delete canvas.dataset.publicSample;
    delete canvas.dataset.publicTileLevel;
    delete canvas.dataset.globeLayers;
    if(stack?.length){
      ({visibleCells,loading,paintedRasters}=drawStack(scene,stack,focusWidth,g,showMesh,publicMarkers));
    } else if(scene.publicLayer){
      paint({type:"Sphere"},"#dcebf2","#9bb6c3");
      paint(land,"#f5f8f4","#b4c6bf");
      if(scene.basemap)drawGeoImage(ctx!,projection,scene.basemap,width,height,interacting);
      if(zoom<15)paint(graticule,null,"#bad0d7",0.55);
      if(scene.publicViirs){
        drawViirs(ctx!,projection,scene.publicViirs,focusWidth,height,interacting);
        canvas.dataset.publicRaster=scene.publicRaster??"global";
        canvas.dataset.publicTileLevel=String(scene.publicViirs.level);
      }
      if(scene.publicImage){
        drawGeoImage(ctx!,projection,scene.publicImage,width,height,interacting);
        canvas.dataset.publicRaster=scene.publicRaster??"";
      }
      if(scene.publicPatches&&publicViewport)drawPatchDirectory(scene.publicLayer,scene.publicPatches,publicViewport,true);
      if(scene.publicSample && geoDistance(center,scene.publicSample)<Math.PI/2){
        const point=projection(scene.publicSample);
        if(point && point[0]>=0 && point[0]<=width-(scene.rightInset??0) && point[1]>=0 && point[1]<=height){
          drawPointSelection(point);
          canvas.dataset.publicSample=scene.publicSample.join(",");
        }
      }
      for(const point of scene.publicPoints??[]){
        if(geoDistance(center,point.coordinate)>=Math.PI/2)continue;
        const p=projection(point.coordinate);
        if(!p)continue;
        const [x,y]=p;
        if(x>=8&&x<=width-(scene.rightInset??0)-8&&y>=8&&y<=height-8)
          publicMarkers.push({id:point.id,label:point.label,x,y});
      }
    } else if(scene.fieldLayer?.id==="forest"||scene.fieldLayer?.id==="c40"){
      paint({type:"Sphere"},"#dcebf2","#9bb6c3");
      paint(land,"#f5f8f4","#b4c6bf");
      if(scene.basemap)drawGeoImage(ctx!,projection,scene.basemap,width,height,interacting);
      if(scene.fieldImage && drawGeoImage(ctx!,projection,scene.fieldImage,focusWidth,height,interacting) && scene.fieldRaster)
        paintedRasters.push(scene.fieldRaster);
      if(zoom<15)paint(graticule,null,"#bad0d7",0.55);
      drawPolitical?.(ctx!,projection,interacting?1:zoom);
      if(showMesh)drawGrid(ctx!,projection,center,g,width,height,zoom);
      if(scene.selection)paint(cellShape(scene.selection.id,scene.selection.grid).geometry,null,"#975411",1,1.5);
    } else if(scene.fieldLayer){
      paint({type:"Sphere"},"#c9e1e7","#90b1b7");
      if(scene.basemap)drawGeoImage(ctx!,projection,scene.basemap,width,height,interacting);
      if(scene.fieldRain){
        rainPainter??=createRainPainter(schedule);
        const level=rainPainter.draw(ctx!,projection,scene.fieldRain,scene.fieldLayer.frame,width,height,width-(scene.rightInset||0),interacting);
        canvas.dataset.rainStep=String(rainFactors[level]*rainGrid.step);
        canvas.dataset.rainLoading=String(scene.fieldRain.loading);
        ctx!.save();ctx!.globalAlpha=.4;
        drawPolitical?.(ctx!,projection,interacting?1:zoom);ctx!.restore();
      }
      else if(scene.fieldTexture)drawField(ctx!,projection,scene.fieldTexture,width,height,interacting);
      else if(!scene.basemap)paint(land,"#e8e9dc","#93a99e");
      if(showMesh)drawGrid(ctx!,projection,center,g,width,height,zoom);
      if(scene.selection && scene.fieldLayer.id==="rain"){
        const {west,north}=rainCell(scene.selection.point);
        const {step}=rainGrid;
        paint({type:"Polygon",coordinates:[[[west,north],[west+step,north],[west+step,north-step],[west,north-step],[west,north]]]},null,"#864c18",1,1.8);
      }else if(scene.selection)paint(cellShape(scene.selection.id,scene.selection.grid).geometry,null,"#975411",1,1.5);
    } else if (scene.visualization) {
      const data = getWindData();
      const light = scene.windTheme === "light";
      paint({ type: "Sphere" }, light ? "#dcebf2" : "#092637", light ? "#92b0bd" : "#749fad");
      ctx!.save();
      ctx!.beginPath();
      ctx!.arc(...projection.translate(), projection.scale(), 0, Math.PI * 2);
      ctx!.clip();
      if (data && scene.visualization.color)
        drawWindSurface(
          ctx!,
          projection,
          data,
          windFrame(scene.visualization),
          width,
          height,
          scene.windTheme,
        );
      paint(land, light ? (scene.visualization.color && data ? null : "#f1f5ef") : "#a4b8a709", light ? "#315f749c" : "#b9d3cb88");
      paint(graticule, null, light ? "#38718633" : "#b5d7d22b");
      if (showMesh)
        drawGrid(ctx!, projection, center, g, width, height, zoom);
      if (scene.selection)
        paint(
          cellShape(scene.selection.id, scene.selection.grid).geometry,
          light ? "#fff2be44" : "#f6db5b18",
          light ? "#a24d13" : "#fff2a1",
          1,
          1.4,
        );
      ctx!.restore();
      visibleCells = data ? windManifest.width * windManifest.height : 0;
      loading = data ? "" : "正在载入真实 GFS 风场…";
    } else {
      ctx!.save();
      ctx!.shadowColor = "#37698735";
      // At landing scale the outer glow is painted by the separate, extended backdrop.
      ctx!.shadowBlur = interacting||(backdropMode==="landing"&&!zoomedLanding)?0:30;
      const [atlasX,atlasY]=projection.translate();
      const atlasRadius=projection.scale();
      const atlasTheme=scene.desktopAtlas&&catalog&&!scene.basemap;
      const landingOptics=atlasTheme&&scene.desktopLanding&&!opening&&!zoomedLanding;
      paint({ type: "Sphere" }, atlasTheme?atlasLight(ctx!,atlasX,atlasY,atlasRadius):"#dcebf2", landingOptics?null:"#9bb6c3");
      ctx!.restore();
      if(landingOptics)paint({type:"Sphere"},atlasSurfaceShade(ctx!,atlasX,atlasY,atlasRadius),null);
      paint(land, atlasTheme?"#91b2ad39":"#f5f8f4", atlasTheme?null:"#b4c6bf");
      // The raster basemap covers the visible cap; vector coastlines and graticule
      // stay on top so orientation does not depend on imagery being available.
      if(scene.basemap)drawGeoImage(ctx!,projection,scene.basemap,width,height,interacting);
      if (zoom < 15 && !atlasTheme) paint(graticule, null, "#bad0d7", 0.7);
      if (!catalog) drawPolitical?.(ctx, projection, interacting ? 1 : zoom);
      ctx!.save();
      ctx!.beginPath();
      ctx!.arc(...projection.translate(), projection.scale(), 0, Math.PI * 2);
      ctx!.clip();
      if (baseOnly) {
        // Let the browser paint the globe before computing catalogue footprints.
        if(showMesh)drawGrid(ctx!,projection,center,g,width,height,zoom);
        schedule();
      } else if (scene.dataView) {
        visibleCells = drawDataLayer(
          ctx!,
          projection,
          center,
          scene.dataView,
          scene.filters,
          g,
          showMesh,
          width,
          height,
          zoom,
          scene.selection,
        );
      } else if (scene.caseId) {
        const model = getModel(scene.caseId);
        const entries = spatialEntries(
          scene.caseId,
          scene.filters,
          scene.layer,
        );
        const index = indexFor(scene.caseId, scene.filters, scene.layer, g);
        visibleCells = index.size;
        drawResearchMap({
          ctx,
          projection,
          camera: center,
          g,
          w: width,
          h: height,
          z: zoom,
          mesh: showMesh,
          layer: scene.layer,
          model: includesArea(scene.caseId, scene.filters, scene.layer)
            ? model
            : { ...model, area: undefined },
          entries,
          index,
          selected: scene.selection
            ? { id: scene.selection.id, grid: scene.selection.grid }
            : null,
        });
      } else if (scene.overview !== "simulation") {
        // A saved grid is the unit of its evidence. The independent display
        // mesh can change scale or system without expanding that footprint.
        const evidenceGrid = catalogEvidenceGrid(g, scene.mapResult);
        const pushMode=scene.mapResult?.metric==="scenes";
        const coarse=coarseObservationGrid(evidenceGrid);
        const frozen=scene.mapResult?.selection;
        const visible=frozen ? [cellShape(frozen.id,frozen.grid)] : coverageViewport.read(evidenceGrid,projection,center,width-(scene.rightInset||0),height,zoom);
        const viewportPending=!frozen && coverageViewport.pending;
        canvas.dataset.viewportPending=String(viewportPending);
        const ids=visible.map(cell=>cell.id);
        if(!frozen && scene.selection?.grid.key===evidenceGrid.key && !ids.includes(scene.selection.id))ids.unshift(scene.selection.id);
        const publicationKey=scene.paperFeed?.revision
          ? catalogRevision()+"/"+scene.paperFeed.revision : catalogRevision();
        const coverage=coverageClient.read(evidenceGrid,ids,scene.filters,scene.mapResult,publicationKey,interacting);
        const cells=coverage.cells;
        canvas.dataset.coveragePending=String(coverage.pending||viewportPending);
        canvas.dataset.coverageSource="server-index";
        if(coverage.pending||viewportPending)loading=coverage.error || (viewportPending?"正在细化可见网格…":"正在读取网格分布…");
        else if(coverage.notice)loading=coverage.notice;
        let regions:ReturnType<typeof regionRecords>=[];
        if(scene.mapResult?.clusterOverlay || (!coarse && (scene.mapResult || scene.filters.source==="constellation"))) {
          if(!regionView || regionView.revision!==catalogRevision() || regionView.filters!==scene.filters || regionView.batch!==scene.mapResult)
            regionView={revision:catalogRevision(),filters:scene.filters,batch:scene.mapResult,regions:regionRecords(scene.filters,scene.mapResult)};
          regions=regionView.regions;
        }
        if (scene.selection && (!frozen || (frozen.id===scene.selection.id && frozen.grid.key===scene.selection.grid.key))) {
          // A retained selection keeps its original grid when navigation zooms
          // to another level. Its headline still reads the indexed exact count.
          const selected=scene.selection.grid.key===evidenceGrid.key ? coverage : !frozen ?
            selectedCoverageClient.read(scene.selection.grid,[scene.selection.id],scene.filters,scene.mapResult,publicationKey,interacting) : undefined;
          if (selected?.revision) coverageSelection={
            selection:scene.selection,filters:scene.filters,batch:scene.mapResult,revision:selected.revision,notice:selected.notice,
          };
          if(!pushMode) {
            coloredSelection=scene.selection.grid.key+"/"+scene.selection.id;
            coloredProducts=selected?.ready.has(scene.selection.id)?selected.cells.get(scene.selection.id)??0:undefined;
          }
          if(selected?.notice)loading=selected.notice;
          if(selected?.pending && !loading)loading=selected.error || "正在读取所选网格计数…";
        }
        for (const areaCase of scene.mapResult?.selection ? [] : ["Q07"]) {
          if (scene.mapResult?.caseId && scene.mapResult.caseId !== areaCase)
            continue;
          const model = getModel(areaCase);
          if (
            !includesArea(areaCase, scene.filters, scene.layer) ||
            !model.area
          )
            continue;
          const relation = areaCase === earthSearchId ? inventoryId : areaCase + "-" + model.areaNeed;
          if (scene.mapResult && !scene.mapResult.ids.includes(relation))
            continue;
          ctx!.setLineDash([4, 3]);
          paint(model.area, areaCase === earthSearchId ? "#24876b30" : null, areaCase === earthSearchId ? "#17664e" : areaCase === "wind" ? "#5b91a7" : "#a48449");
          ctx!.setLineDash([]);
        }
        const frozenSelection = scene.mapResult?.selection;
        const displayMode=resolveDistributionMode(scene.catalogStyle || "heatmap",frozenSelection?"fixed-cell":pushMode?"scenes":"catalog");
        canvas.dataset.distributionStyle=displayMode;
        const paintedCounts=new Map<string,number>();
        const cellLabels:{x:number;y:number;count:number}[]=[];
        for (const [id, count] of cells) {
          const shape = cellShape(id, evidenceGrid);
          if (scene.mapResult?.selection) {
            const [[left, top], [right, bottom]] = geoPath(projection).bounds(shape.geometry);
            if (left > width || right < 0 || top > height || bottom < 0) continue;
          } else {
            if (geoDistance(center, shape.center) > Math.PI / 2) continue;
            const [x, y] = projection(shape.center)!;
            if (x < 0 || x > width || y < 0 || y > height) continue;
          }
          visibleCells++;
          paintedCounts.set(id,count);
          if(pushMode && coarse && geoDistance(center,shape.center)<Math.PI/2){
            const [x,y]=projection(shape.center)!;
            cellLabels.push({x,y,count});
          }
        }
        // Over imagery the catalogue tint stays lighter, otherwise the basemap is barely visible.
        ctx!.save();
        // A local research extent can fill the entire viewport. Keep boundaries
        // readable underneath dense cells without changing the scale or counts.
        const localHeat=displayMode==="heatmap" && scene.researchRegion?.visible &&
          scene.researchRegion.region.status==="located";
        const opacity=localHeat ? 1-.55*Math.max(0,Math.min(1,(scene.camera.zoom-2)/5)) : 1;
        ctx!.globalAlpha=Math.min(scene.basemap ? .62 : 1,opacity)*(atlasTheme ? .97 : 1);
        if(scene.catalogueVisible!==false)distributionPainters[displayMode]({ctx:ctx!,projection,grid:evidenceGrid,counts:paintedCounts,width,height,dragging:interacting,scenes:pushMode,mesh:showMesh,atlas:atlasTheme});
        ctx!.restore();
        if (showMesh) {
          ctx!.save();
          if (frozenSelection && frozenSelection.grid.key !== g.key) ctx!.globalAlpha *= 0.35;
          const meshStyle=atlasTheme?{width:.56,stroke:"#37699335"}:undefined;
          if(canvasBleed&&zoom>=2){
            // Draw geometry through the visual margin without expanding indexed coverage.
            ctx!.save();
            ctx!.beginPath();
            ctx!.rect(-canvasBleed,-canvasTopBleed,bitmapWidth,bitmapHeight);
            ctx!.rect(0,0,width,height);
            ctx!.clip("evenodd");
            drawGrid(ctx,projection,center,g,width,height,zoom,undefined,interacting||ambient,meshStyle,
              -canvasBleed,zoomedLanding?bitmapWidth-canvasBleed:0,-canvasTopBleed,bitmapHeight-canvasTopBleed);
            ctx!.restore();
            ctx!.beginPath();ctx!.rect(0,0,width,height);ctx!.clip();
          }
          drawGrid(ctx, projection, center, g, width, height, zoom,evidenceGrid.key===g.key && !frozenSelection?visible:undefined,interacting||ambient,meshStyle);
          ctx!.restore();
        }
        paint(land, null, atlasTheme?"#2e6d84a3":"#516d7466");
        drawPolitical?.(ctx, projection, interacting ? 1 : zoom);
        const showClusters = scene.mapResult?.clusterOverlay === true;
        const paperBatch = !frozenSelection && scene.filters.source === "paper" ? scene.mapResult : null;
        if (!pushMode && (showClusters || paperBatch)) {
          const key = JSON.stringify([evidenceGrid.key, scene.filters, scene.mapResult, regions.map(r=>[r.asset.id,r.scene]), observationAssets().map(a=>a.id)]);
          if (overlays?.key !== key) overlays = {
            key, cluster: showClusters ? clusterOverlay(evidenceGrid,scene.filters,scene.mapResult,regions) : undefined,
            paper: paperBatch ? paperOverlay(evidenceGrid,scene.filters,paperBatch) : undefined,
          };
          if (overlays.cluster) {
            paint(overlays.cluster.geometry,null,"#fff8df",1,3.7);
            paint(overlays.cluster.geometry,null,"#965119",1,2);
            const labels = [];
            for (const [id, products] of overlays.cluster.clusters) {
              const point = cellShape(id,evidenceGrid).center;
              if (geoDistance(center,point) >= Math.PI / 2) continue;
              const [x,y] = projection(point)!;
              labels.push({x,y,count:products.size});
            }
            drawCellCounts(ctx!,labels,width-(scene.rightInset || 0),height,true);
            if (scene.selection) clusterKeys = [...(overlays.cluster.clusters.get(scene.selection.id) || [])];
          }
          if (overlays.paper) {
            ctx!.setLineDash([4,3]);
            for (const shape of [...overlays.paper.areas,overlays.paper.geometry]) paint(shape,null,"#754b94",1,2);
            ctx!.setLineDash([]);
          }
        }
        if(scene.catalogueVisible!==false&&cellLabels.length) drawCellCounts(ctx!,cellLabels,width-(scene.rightInset || 0),height);
        if (!scene.mapResult?.selection && !coarse) {
          const visible=observationAssets(scene.mapResult?.ids).flatMap(a=>{
            const r=observationById(a.id)!;
            return visibleObservation(r,scene.filters,scene.layer) ? [r] : [];
          });
          for(const r of regions) if(!observationById(r.asset.id) && !backgroundCoverageProduct(r.asset))paint(r.area,null,"#347762",1,0.8);
          for(const r of visible) {
            if(r.geometry.type!=="Point") paint(observationGeometry(r),"#2395bb3b","#196686",1,1.8);
          }
          drawObservationLabels(ctx!,projection,visible,center,width-(scene.rightInset || 0),height);
        }
        if (frozenSelection && !pushMode) {
          const geometry = cellShape(frozenSelection.id, frozenSelection.grid).geometry;
          paint(geometry, null, "#ffffffcc", 1, 4);
          paint(geometry, null, "#245448", 1, 2);
          const extent = projection.clipExtent();
          const focusWidth = Math.max(1, width - (scene.rightInset || 0));
          projection.clipExtent([[-canvasBleed, 0], [focusWidth, height]]);
          const [x, y] = geoPath(projection).centroid(geometry);
          projection.clipExtent(extent);
          if(coverage.ready.has(frozenSelection.id)) productCell = { level: evidenceGrid.label, count: cells.get(frozenSelection.id) ?? 0,
            anchor: Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null };
        } else if (frozenSelection) {
          const inside = scene.selection && !outsideMappedSelection(scene.mapResult!, scene.selection);
          paint(cellShape(frozenSelection.id, frozenSelection.grid).geometry, inside ? "#cd922a40" : null, "#805f36", 1.6);
        } else if (scene.selection) {
          const shape=cellShape(scene.selection.id,scene.selection.grid).geometry;
          paint(shape, null, "#ffffff", 1, 3.6);
          paint(shape, "#d68a2f2b", "#114186", 1, 1.65);
        }
      } else {
        const marks: {
          id: string;
          center: Coordinate;
          count: number;
          density: number;
        }[] = [];
        const edge =
          g.system === "h3"
            ? [182.5, 69, 26, 9.9, 3.7, 1.4][band - 2]
            : Math.sqrt(510065621 / (6 * 4 ** g.n));
        const cap =
          Math.asin(
            Math.min(1, Math.hypot(width, height) / (2 * projection.scale())),
          ) +
          (2 * edge) / 6371;
        const add = (
          id: string,
          lon: number,
          lat: number,
          count: number,
          area?: number,
        ) => {
          const point: [number, number] = [lon, lat];
          if (geoDistance(center, point) > Math.PI / 2) return;
          const [x, y] = projection(point)!;
          const padding = ((projection.scale() * edge) / 6371) * 2;
          if (
            x < -padding ||
            x > width + padding ||
            y < -padding ||
            y > height + padding
          )
            return;
          const cacheKey = g.key + id;
          if (!areaCache.has(cacheKey))
            areaCache.set(
              cacheKey,
              g.system === "h3"
                ? cellArea(id, "km2")
                : geoArea(cellShape(id, g).geometry) * 6371.0088 ** 2,
            );
          if (areaCache.size > 40000) areaCache.clear();
          marks.push({
            id,
            center: point,
            count,
            density: count / (area || areaCache.get(cacheKey) || 1),
          });
        };
        if (g.system === "h3" && band === 2) {
          if (!background) { loadBackground(); loading = "正在载入模拟网格"; }
          for (const {id, row} of backgroundRows) {
            const counts = (background!.meta as Record<string, number[]>)[id];
            add(
              id,
              row[0],
              row[1],
              scene.source < 0 ? row[2] : counts[scene.source],
            );
          }
        } else {
          const store = g.system === "s2" ? getS2Store() : h3Store;
          loading = store.visit(
            g.n,
            center,
            cap,
            (lon: number, lat: number, u: Uint32Array, i: number) => {
              const id =
                g.system === "s2"
                  ? s2IdAt(u, i)
                  : u[i].toString(16) + u[i + 1].toString(16).padStart(8, "0");
              add(
                id,
                lon,
                lat,
                scene.source < 0
                  ? u[i + 4] + u[i + 5] + u[i + 6]
                  : u[i + 4 + scene.source],
              );
            },
          );
        }
        visibleCells = marks.length;
        const path = geoPath(projection, ctx!);
        for (const m of marks) {
          if (!m.count) continue;
          const intensity = Math.min(1, Math.log2(1 + 1000 * m.density) / 11);
          ctx!.beginPath();
          path(cellShape(m.id, g).geometry);
          ctx!.fillStyle = `rgba(35,133,83,${0.045 + 0.85 * intensity * intensity})`;
          ctx!.fill();
          if (showMesh) {
            ctx!.lineWidth = 0.45;
            ctx!.strokeStyle = "rgba(28,79,55,.13)";
            ctx!.stroke();
          }
        }
        if (scene.selection)
          paint(
            cellShape(scene.selection.id, scene.selection.grid).geometry,
            "#d0933b22",
            "#a26b2d",
          );
      }
      ctx!.restore();
    }
    const visibleWind=stack ? stack.find(layer=>layer.kind==="wind")?.selection : scene.visualization;
    particles?.update(
      visibleWind
        ? {
            view: visibleWind,
            theme: scene.windTheme,
            projection,
            camera: center,
            width,
            height,
          }
        : null,
    );
    const focus=scene.mapFocus,batch=scene.mapResult;
    const answerPins:NonNullable<FrameInfo["answerPins"]>=[];
    canvas.dataset.answerId=batch?.answerId || "";
    canvas.dataset.focusedAsset="";
    canvas.dataset.focusedKind="";
    canvas.dataset.answerGlobal="0";
    if(catalog && batch?.answerId) {
      if(focusView?.batch!==batch || focusView.filters!==scene.filters || focusView.layer!==scene.layer || focusView.revision!==catalogRevision())
        focusView={batch,filters:scene.filters,layer:scene.layer,revision:catalogRevision(),evidence:answerEvidence({...batch,filters:scene.filters,layer:scene.layer})};
      const refs=(scene.answerReferences || []).slice(0,20);
      const globals=refs.filter(ref=>focusView!.evidence.get(ref.assetId)?.kind==="global");
      canvas.dataset.answerGlobal=String(globals.length);
      if(globals.length)paint({type:"Sphere"},null,"#71629f",1,2);
      const ranges=new Set(refs.flatMap(ref=>focusView!.evidence.get(ref.assetId)?.coverageGeometries || []));
      ctx!.setLineDash([6,4]);
      for(const geometry of ranges)paint(geometry,null,"#7461a0",1,1.4);
      ctx!.setLineDash([]);
      // Coverage outlines are distinct from local samples and never change counts.
      for(const ref of (scene.answerReferences || []).slice(0,20)) {
        const evidence=focusView.evidence.get(ref.assetId);
        if(!evidence || !["local","range"].includes(evidence.kind))continue;
        for(const geometry of (evidence.kind==="local"?evidence.geometries:evidence.coverageGeometries || []).slice(0,3)) {
          const point=geoCentroid(geometry) as Coordinate;
          if(evidence.kind==="local" && (!point.every(Number.isFinite) || geoDistance(center,point)>=Math.PI/2))continue;
          const p=evidence.kind==="range"?geoPath(projection).centroid(geometry):projection(point);
          if(!p || p[0]<14 || p[0]>width-(scene.rightInset || 0)-14 || p[1]<14 || p[1]>height-14)continue;
          if(answerPins.some(pin=>pin.assetId===ref.assetId && Math.hypot(pin.x-p[0],pin.y-p[1])<30))continue;
          let y=p[1];
          while(answerPins.some(pin=>Math.hypot(pin.x-p[0],pin.y-y)<24))y-=24;
          answerPins.push({...ref,x:p[0],y,kind:evidence.kind as "local"|"range"});
        }
      }
      const evidence=focus?.answerId===batch.answerId?focusView.evidence.get(focus.assetId):undefined;
      if(evidence?.kind==="local") {
        for(const geometry of evidence.geometries) {
          if(geometry.type==="Point") {
            const point=geometry.coordinates as Coordinate;
            if(geoDistance(center,point)>=Math.PI/2)continue;
            const p=projection(point);if(!p)continue;
            drawPointSelection(p);
          } else paint(geometry,"rgba(255,188,73,.18)","#ad570e",1,2);
        }
        canvas.dataset.focusedAsset=focus!.assetId;
        canvas.dataset.focusedKind="local";
      } else if(evidence?.kind==="global" || evidence?.coverageGeometries?.length) {
        ctx!.setLineDash(evidence.kind==="range"?[7,4]:[]);
        for(const geometry of evidence.kind==="global"?[{type:"Sphere"}]:evidence.coverageGeometries!)paint(geometry,null,"#b56817",1,3);
        ctx!.setLineDash([]);
        canvas.dataset.focusedAsset=focus!.assetId;
        canvas.dataset.focusedKind=evidence.kind;
      }
    }
    // Independent question-region overlay: never enters coverage counts, cells,
    // candidate filters, or the purple/orange source-evidence highlights.
    const region=scene.researchRegion?.visible?scene.researchRegion.region:null;
    canvas.dataset.researchRegion=region?.status==="located"?region.label:"";
    canvas.dataset.researchRegionPrecision=region?.status==="located"?region.precision:"";
    if(region?.status==="located"){
      ctx!.save();
      ctx!.lineJoin="round";ctx!.lineCap="round";
      const shape=region.geometry || {type:"Sphere"};
      // White casing keeps a narrow teal boundary visible on any distribution.
      paint(shape,null,"rgba(255,255,255,.95)",1,5);
      ctx!.setLineDash(region.precision==="approximate"?[7,5]:[]);
      paint(shape,null,"#007d91",1,2.5);
      ctx!.restore();
    }
    if(desktopRelief && opening){
      const [x,y]=projection.translate(),r=projection.scale();
      desktopRelief.draw(ctx!,scene.camera,x,y,r,width,height,openingTime);
      if(showMesh && openingTime>920){
        ctx!.save();
        ctx!.globalAlpha=Math.min(1,(openingTime-920)/650,(4470-openingTime)/700);
        drawGrid(ctx,projection,center,g,width,height,zoom,undefined,true,
          {width:.78,stroke:atlasOpeningMesh(ctx!,x,y,r,openingTime)});
        ctx!.restore();
      }
    }
    if(scene.desktopLanding&&scene.desktopAtlas&&catalog&&!scene.basemap&&!opening&&!zoomedLanding){
      const [x,y]=projection.translate(),r=projection.scale();
      ctx!.save();
      ctx!.globalAlpha=1;
      ctx!.beginPath();ctx!.arc(x,y,r,0,Math.PI*2);
      ctx!.fillStyle=atlasEdgeLight(ctx!,x,y,r);
      ctx!.fill();
      ctx!.beginPath();ctx!.arc(x,y,Math.max(0,r-.5),0,Math.PI*2);
      ctx!.lineWidth=1.1;ctx!.strokeStyle="#eaf7ffbd";ctx!.stroke();
      ctx!.restore();
    }
    if(hovered)paint(cellShape(hovered.selection.id,hovered.selection.grid).geometry,"#eef8f222","#38785b",1,1.4);
    let anchor = null;
    if (
      scene.selection &&
      geoDistance(center, scene.selection.point) < Math.PI / 2
    ) {
      const p = projection(scene.selection.point)!;
      if (p[0] >= -canvasBleed && p[0] <= width && p[1] >= 0 && p[1] <= height)
        anchor = { x: Math.max(0,p[0]), y: p[1] };
    }
    const focusedPublic=stack?.find(layer=>layer.id===scene.datasetFocus&&layer.kind==="public");
    if(!opening&&scene.desktopQuestionFrame){
      const overlayLeft=scene.desktopLanding?0:canvasBleed;
      if(scene.desktopQuestionFrame(point=>{
        const pixel=geoDistance(center,point)<Math.PI/2?projection(point):null;
        return pixel?[pixel[0]+overlayLeft,pixel[1]]:null;
      },width+overlayLeft,height))schedule();
    }
    onFrame({ desktopOpening:opening, paintedRasters, publicPoints:focusedPublic?.kind==="public" ? focusedPublic.publicPoints : scene.publicPoints, publicMarkers, publicViewport, answerPins,clusterKeys, coloredProducts, coloredSelection, coverageSelection, productCell, gridLabel: g.label, level: band, visibleCells, loading, anchor });
    canvas.dataset.painted = "true";
    canvas.dataset.focusWidth = String(width - (scene.rightInset || 0));
    if(canvasBleed)canvas.dataset.visualLeftBleed=String(canvasBleed);
    else delete canvas.dataset.visualLeftBleed;
  }
  let selectVersion = 0;
  async function pick(x: number, y: number) {
    if(getScene().observationGlobe){ getScene().onObservationPick?.(x,y); return; }
    const [originX, originY] = projection.translate();
    if (Math.hypot(x - originX, y - originY) > projection.scale()) return;
    const scene = {...getScene(),camera:motion.camera()};
    motion.settle();
    const point = projection.invert!([x, y]);
    if(!point||!point.every(Number.isFinite))return;
    const focused=scene.datasetLayers?.find(layer=>layer.id===scene.datasetFocus);
    if(focused?.kind==="public"||!scene.datasetLayers&&scene.publicLayer){
      if(x<0||x>width-(scene.rightInset||0)||y<0||y>height)return;
      const selection=focused?.kind==="public"?focused.selection:scene.publicLayer!;
      const source=focused?.kind==="public"?focused:scene;
      source.publicPick?.(point,source.publicPatches?patchAt(point,x,y,selection.view?.replace("-","_")):undefined);
      return;
    }
    if(scene.datasetLayers?.length && !focused)return;
    const g = gridSpec(scene.gridSystem, resolution(scene.camera.zoom));
    const id = cellAt(point, g);
    const version = ++selectVersion;
    const selection: Selection = { id, grid: g, point };
    if (scene.caseId || scene.overview !== "simulation") {
      onSelect(selection);
      return;
    }
    onSelect({ ...selection, simulated: true });
    try {
      if (g.system === "h3" && g.n === 2 && !background) await loadBackground();
      const meta =
        g.system === "h3" && g.n === 2
          ? (background?.meta as Record<string, number[]> | undefined)?.[id]
          : await (g.system === "s2" ? getS2Store() : h3Store).meta(id);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      if (
        disposed ||
        version !== selectVersion ||
        getScene().caseId ||
        getScene().gridSystem !== g.system ||
        getScene().selection?.id !== id
      )
        return;
      onSelect({
        ...selection,
        simulated: true,
        counts: meta?.slice(0, 3) || [0, 0, 0],
        sampleIds: meta?.slice(3) || [],
      });
    } catch {
      if (
        version === selectVersion &&
        !disposed &&
        getScene().gridSystem === g.system &&
        getScene().selection?.id === id
      )
        onSelect({ ...selection, simulated: true, counts: [] });
    }
  }
  const nav = navigation({
    canvas,
    root: controls,
    getCamera: () => motion.camera().center,
    getScale: () => motion.camera().zoom,
    baseRadius: radius,
    getOrigin: () => projection.translate(),
    getLeftBleed: () => canvasBleed,
    getTopBleed: () => canvasTopBleed,
    pick,
    setCamera: (zoom: number, center: Coordinate) => {
      onManualNavigation?.();
      if(getScene().desktopLanding)ambientHeld=true;
      motion.move({
        center,
        zoom,
        reason: "当前视野按缩放显示网格。已选网格沿用原始范围。",
      });
      if(getScene().pending && !pendingNavigation){pendingNavigation=true;motion.settle();}
    },
    stopFlight,
  });
  const hoverEnabled=()=>{
    const s=getScene();
    return !!onHover && !s.observationGlobe && !s.datasetLayers?.length && !s.caseId && !s.dataView && !s.fieldLayer && !s.publicLayer && !s.visualization &&
      s.overview!=="simulation" && s.mapResult?.metric!=="scenes" && !interacting && canvas.dataset.flying!=="true";
  };
  function onGlobe(x:number,y:number) {
    const [ox,oy]=projection.translate();
    return width>0 && height>0 && x>=-canvasBleed && y>=-canvasTopBleed && x<=canvas.clientWidth-canvasBleed-(getScene().rightInset||0) && y<=canvas.clientHeight-canvasTopBleed && Math.hypot(x-ox,y-oy)<projection.scale();
  }
  if(onHover)hoverIntent=createHoverIntent<GridHover>({
    resolve:(x,y)=>{
      if(disposed || !hoverEnabled() || !onGlobe(x,y))return null;
      const point=projection.invert!([x,y]) as Coordinate;
      if(!point?.every(Number.isFinite))return null;
      const s=getScene(),grid=catalogEvidenceGrid(gridSpec(s.gridSystem,resolution(motion.camera().zoom)),s.mapResult);
      const id=cellAt(point,grid);
      if(s.mapResult?.selection && id!==s.mapResult.selection.id)return null;
      return {selection:{id,grid,point:cellShape(id,grid).center as Coordinate},x,y};
    },
    show:value=>{hovered=value;onHover(value);schedule();},
    hide:()=>{hovered=null;onHover(null);schedule();},
  });
  const cancelHover=()=>{hoverIntent?.cancel();delete canvas.dataset.gridHoverable;};
  const pointerMove=(event:PointerEvent)=>{
    if(!hoverIntent)return;
    const rect=canvas.getBoundingClientRect();
    if(!rect.width || !rect.height)return;
    const x=(event.clientX-rect.left)*canvas.clientWidth/rect.width-canvasBleed;
    const y=(event.clientY-rect.top)*canvas.clientHeight/rect.height-canvasTopBleed;
    if(event.buttons || event.pointerType==="touch" || !hoverEnabled() || !onGlobe(x,y)){cancelHover();return;}
    canvas.dataset.gridHoverable="true";hoverIntent.move(x,y);
  };
  const visibility=()=>{lastAmbientTime=undefined;if(document.hidden)cancelHover();else schedule();};
  const resumeAmbient=()=>{if(getScene().desktopLanding)schedule();};
  const canvasStage=canvas.parentElement;
  canvasStage?.addEventListener("pointerleave",resumeAmbient);
  document.addEventListener("focusout",resumeAmbient);
  if(onHover){
    canvas.addEventListener("pointermove",pointerMove);
    for(const event of ["pointerdown","pointerleave","pointercancel","wheel"] as const)canvas.addEventListener(event,cancelHover,{passive:true});
    window.addEventListener("blur",cancelHover);document.addEventListener("visibilitychange",visibility);
  }
  const contextLost = () => onError?.(new Error("绘图环境正在恢复，请稍候。"));
  const contextRestored = () => { onError?.(null); schedule(); };
  canvas.addEventListener("contextlost", contextLost);
  canvas.addEventListener("contextrestored", contextRestored);
  const observer = new ResizeObserver(()=>{cancelHover();schedule();});
  observer.observe(canvas);
  schedule();
  return {
    render: schedule,
    invalidateCoverage() {
      coverageClient.invalidate();
      selectedCoverageClient.invalidate();
    },
    clearHover:cancelHover,
    get observationRevision(){return observationRevision;},
    currentCamera: () => motion.camera(),
    projectVisible(point:Coordinate){
      if(!width || geoDistance(motion.camera().center,point)>=Math.PI/2)return null;
      return projection(point);
    },
    flyTo,stopFlight,
    zoom: (sign: number) => nav.step(sign),
    reset: () => {onManualNavigation?.();stopFlight();motion.move({ center: [105, 25], zoom: 1, reason: "全球总览" });motion.settle();},
    dispose() {
      disposed = true;
      cancelHover();
      canvasStage?.removeEventListener("pointerleave",resumeAmbient);
      canvasStage?.removeAttribute("data-desktop-zoom-overflow");
      document.removeEventListener("focusout",resumeAmbient);
      if(onHover){
        canvas.removeEventListener("pointermove",pointerMove);
        for(const event of ["pointerdown","pointerleave","pointercancel","wheel"] as const)canvas.removeEventListener(event,cancelHover);
        window.removeEventListener("blur",cancelHover);document.removeEventListener("visibilitychange",visibility);
      }
      stopFlight();
      cancelAnimationFrame(frame);
      clearTimeout(interactionTimer);
      coverageClient.dispose();
      distributionPainters.dispose();
      coverageViewport.dispose();
      selectedCoverageClient.dispose();
      observer.disconnect();
      canvas.removeEventListener("contextlost", contextLost);
      canvas.removeEventListener("contextrestored", contextRestored);
      selectVersion++;
      nav.dispose?.();
      particles?.dispose();
      rainPainter?.dispose();
      desktopRelief?.dispose();
      if(desktopBackdrop){
        delete desktopBackdrop.dataset.desktopGlobeEffects;
        for(const property of ["x","y","radius","bottom","shadow-depth"])
          desktopBackdrop.style.removeProperty("--desktop-globe-"+property);
      }
    },
  };
}
