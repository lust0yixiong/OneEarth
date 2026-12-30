import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { geoDistance, geoOrthographic, geoPath, type GeoPermissibleObjects } from "d3-geo";
import { navigation, resolution } from "../data/evidence/globe-navigation.mjs";
import { cellAt, cellShape, gridSpec, overviewCells } from "../data/evidence/research-grid.mjs";
import { createCoverageViewport, inGlobeDisc, inViewport, unitVector, type ViewportCell } from "../globe/viewport-pool";
import { orthographicCellPath } from "../globe/orthographic-cell";
import type { Coordinate, GridSpec } from "../domain/types";
import type { CoverageSelection } from "../domain/coverage-attachment";
import { mapFrameKey, type IntensityFrame } from "./intensity";
import { globeRadius, paintBase, paintCoast, paintStudyGrid, productColor } from "./geo-surface";
import { openSharedArc, projectSharedArcs, type HomeArc } from "./geo-overlay/shared-doi";
import { projectQuestion, type MapQuestion } from "./geo-overlay/question-frame";
import { GeoMapTools, GeoOverlay, hitGeoOverlay, type GeoMapOperation, type GeoOverlayActivation,
  type GeoFloatCard, type GeoOverlayProps, type GeoOverlayFrame, type GeoProjection, type GeoRect } from "./geo-overlay";
import { rainPainter, rainPlan, type RainFrame, type RainViewport } from "./rain-preview";
import type { ResultProductCoverage } from "./geo-overlay/useResultProductCoverage";
import type { EmbeddingFrame } from "./embedding";
import { embeddingPainter } from "./embedding-painter";
import type { LandingHighlight } from "./use-landing-highlight";
import { globeMotion, gridReading, type ResearchCell } from "./home-globe-motion";

export type MapCamera = { center: Coordinate; zoom: number; animate?: boolean };
export type MapViewport = { grid: GridSpec; cells: string[] };
export type MapCoverage = { products: ReadonlyMap<string, number>; dois: ReadonlyMap<string, number> };
export const homeCamera: MapCamera = { center: [90, 27], zoom: 1 };

export type MapEndpoints = {
  endpoints: readonly { id: string; side: "A" | "B"; cellKey: string; point: Coordinate }[];
  activeId: string;
  activate: (event: { id: string; side: "A" | "B" }) => void;
};
type WorkbenchOverlayFrame = GeoOverlayFrame & Pick<GeoOverlayProps, "card" | "relationHover">;
const emptyFrame: WorkbenchOverlayFrame = { size: { width: 0, height: 0 } };

type Props = {
  initialCamera: MapCamera;
  homeIdle?: boolean;
  landingDisc?: boolean;
  homeArcs?: readonly HomeArc[];
  researchCells?: ReadonlyMap<string, ResearchCell>;
  homeOverlay?: boolean;
  gridPreview?: string;
  searchActive?: boolean;
  focus?: MapCamera;
  selections: readonly CoverageSelection[];
  adopted: CoverageSelection | undefined;
  coverage: MapCoverage;
  /** The same-revision, authorized R2 intensity projection. No count substitution. */
  intensity?: IntensityFrame;
  landingHighlight?: LandingHighlight | ResultProductCoverage;
  /** Set only while the separate product count legend is visible. */
  productCoverage?: boolean;
  callout?: MapQuestion;
  comparison?: MapEndpoints;
  maximized: boolean;
  onMaximize: () => void;
  embedding?: EmbeddingFrame;
  rain?: RainFrame;
  trackRain?: boolean;
  onRainViewport?: (view: RainViewport) => void;
  outlines: GeoPermissibleObjects | undefined;
  onViewport: (view: MapViewport) => void;
  onCamera: (camera: MapCamera, transient?: boolean) => void;
  onSelect: (selection: CoverageSelection) => void;
  onShowLayers: () => void;
};

function landingArcs(props: Props) {
  return props.homeIdle && !props.homeOverlay && !props.searchActive && !props.maximized &&
    !props.embedding && !props.gridPreview && !props.comparison ? props.homeArcs : undefined;
}

export const GeoView = memo(function GeoView(props: Props) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef(props);
  const camera = useRef(props.initialCamera);
  const focusMap = useRef((_target: MapCamera) => {});
  const redraw = useRef(() => {});
  const pickCenter = useRef(() => {});
  const hoverCell = useRef((_x: number, _y: number) => undefined as CoverageSelection | undefined);
  const hovered = useRef<CoverageSelection | undefined>(undefined);
  const [overlay, setOverlay] = useState<WorkbenchOverlayFrame>(emptyFrame);
  function updateHover(value?: CoverageSelection) {
    hovered.current = value;
    redraw.current();
  }
  const overlayFrame = useRef(overlay);
  const leaders = useRef<GeoOverlayFrame["leaders"]>(undefined);
  const tools = useRef<HTMLDivElement>(null);
  const gridVisible = useRef(true);
  const [visibleGrid, setVisibleGrid] = useState(true);
  const [zoom, setZoom] = useState(props.initialCamera.zoom);
  const operate = useRef((_operation: GeoMapOperation) => {});
  function activate(event: GeoOverlayActivation) {
    if (event.kind === "callout" && event.id === scene.current.callout?.id) scene.current.callout.open();
    if (event.kind === "relation" && overlayFrame.current.callout?.id === scene.current.callout?.id &&
      overlayFrame.current.relations?.some(relation => relation.role === "topic" && event.id === relation.id)) scene.current.callout?.open();
    if (event.kind === "relation") openSharedArc(event.id, overlayFrame.current.relations, landingArcs(scene.current));
    if (event.kind === "endpoint") {
      const selection = scene.current.comparison;
      if (selection?.endpoints.some(endpoint => endpoint.id === event.id && endpoint.side === event.side)) selection.activate(event);
    }
  }
  const [generation, rebuild] = useState(0);
  const [failure, setFailure] = useState("");

  useLayoutEffect(() => { scene.current = props; redraw.current(); }, [props]);
  useLayoutEffect(() => { if (props.focus) focusMap.current(props.focus); }, [props.focus]);
  useEffect(() => {
    const element = canvas.current;
    const targetHost = root.current;
    if (!element || !targetHost) return;
    const host = targetHost;
    const ctx = element.getContext("2d");
    if (!ctx) { setFailure("地球绘制暂不可用。"); return; }
    const life = new AbortController();
    const projection = geoOrthographic().clipAngle(90).precision(0.42);
    const viewport = createCoverageViewport();
    const paintRain = rainPainter();
    const paintEmbedding = embeddingPainter();
    let refining: number | undefined;
    function moved() {
      // Use the bounded preview resolution during a pan, including a wheel
      // gesture with no pointer down. Restore native detail when it settles.
      if (scene.current.embedding) {
        window.clearTimeout(refining);
        refining = window.setTimeout(() => { refining = undefined; schedule(); }, 125);
      }
      schedule();
    }
    const pointers = new Set<number>();
    let lastPaint: readonly unknown[] = [];
    let coastline: Path2D | undefined;
    let frame = 0, width = 0, height = 0, radius = 1;
    let view: ViewportCell[] = [], grid: GridSpec, geometryKey = "", viewKey = "";
    let land: GeoPermissibleObjects | undefined;
    let reportedCamera: MapCamera | undefined;
    let rainKey = "";
    let overlayKey = "";
    let overview: { ids: string[]; key: string } | undefined;
    const idle = () => !!scene.current.homeIdle && !scene.current.maximized;
    const motion = globeMotion(host, camera, idle, schedule, life.signal);
    focusMap.current = motion.focus;
    if (scene.current.focus) motion.focus(scene.current.focus);

    let lastRadius=0;
    function configure() {
      radius = globeRadius(width, height, !!scene.current.searchActive && !scene.current.maximized && window.innerWidth > 780);
      const { center, zoom } = camera.current;
      if(lastRadius!==radius){
        lastRadius=radius;
        host.style.setProperty("--globe-diameter",2*radius+"px");
      }
      return projection.translate([width / 2, height / 2]).rotate([-center[0], -center[1], 0]).scale(radius * zoom);
    }
    const roundView = () => !!scene.current.landingDisc && !scene.current.embedding && !scene.current.maximized;
    function locate(x: number, y: number): CoverageSelection | undefined {
      configure();
      if (Math.hypot(x - width / 2, y - height / 2) >= (roundView() ? radius : projection.scale()) || !projection.invert) return;
      const point = projection.invert([x, y]) as Coordinate;
      if (point.some(value => !Number.isFinite(value))) return;
      const selectedGrid = gridSpec("h3", resolution(camera.current.zoom)) as GridSpec;
      return { id: cellAt(point, selectedGrid), grid: selectedGrid, point };
    }
    function pick(x: number, y: number, touch = false) {
      // The dense globe has selectable cells between the curves. A landing tap
      // must resolve to the same target as the hover card at this coordinate.
      // Standalone controls and the A/B endpoints keep their larger touch area.
      const pointer = touch && !idle() ? "touch" : "mouse";
      const hit = hitGeoOverlay({...overlayFrame.current, leaders:leaders.current}, { x, y }, pointer);
      if (hit) {
        if (hit.kind !== "endpoints") activate(hit);
        else host.querySelector<HTMLButtonElement>(".oe-go-capsule:not([inert]) button")?.focus();
        return;
      }
      const selection = locate(x, y);
      if (selection) scene.current.onSelect(selection);
    }
    // navigation binds three legacy DOM callbacks at construction. Its detached
    // controls only satisfy that interface. All visible controls use operate.
    const legacyControls = document.createElement("div");
    for (const name of ["plus", "minus", "reset"]) {
      const control = document.createElement("button");
      control.setAttribute("data-" + name, "");
      legacyControls.append(control);
    }
    element.addEventListener("wheel", event=>{
      if (!roundView()) return;
      const rect=element.getBoundingClientRect();
      if (Math.hypot(event.clientX-rect.left-width/2,event.clientY-rect.top-height/2)>radius)
        event.stopImmediatePropagation();
    },{capture:true,passive:true,signal:life.signal});
    const navigationApi = navigation({ canvas: element, root: legacyControls, getCamera: () => camera.current.center,
      getScale: () => camera.current.zoom, baseRadius: () => radius, stopFlight: motion.interrupt, pick,
      setCamera: (zoom: number, center: Coordinate) => { camera.current = { center, zoom }; moved(); },
    });
    function stepZoom(direction:1|-1){
      if (!roundView()) return navigationApi.step(direction);
      const next=camera.current.zoom * (direction===1 ? 1.32 : 1/1.32);
      navigationApi.scaleTo(next<1.001?1:next,undefined);
    }
    operate.current = operation => {
      motion.interrupt();
      switch (operation) {
        case "maximize": scene.current.onMaximize(); return;
        case "toggle-grid": gridVisible.current = !gridVisible.current; setVisibleGrid(gridVisible.current); schedule(); return;
        case "reset": {
          motion.reset();
          const {center, zoom} = roundView() ? homeCamera : scene.current.focus ?? scene.current.initialCamera;
          camera.current = {center, zoom}; schedule(); return;
        }
        case "zoom-in": stepZoom(1); return;
        case "zoom-out": stepZoom(-1); return;
      }
    };
    pickCenter.current = () => { const target = locate(width / 2, height / 2); if (target) scene.current.onSelect(target); };
    hoverCell.current = (x,y) => motion.flying || motion.opening ? undefined : locate(x,y);
    const keyboard = (event: KeyboardEvent) => {
      const key = event.key;
      if (key === " " && idle()) { event.preventDefault(); if (!event.repeat) motion.toggle(); return; }
      if (key === "Enter") { event.preventDefault(); pickCenter.current(); return; }
      if (key === "+" || key === "-") { event.preventDefault(); stepZoom(key === "+" ? 1 : -1); return; }
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) return;
      event.preventDefault();
      motion.stop();
      const { center: [lon, lat], zoom } = camera.current;
      const step = 15 / zoom;
      const longitude = lon + (key === "ArrowLeft" ? -step : key === "ArrowRight" ? step : 0);
      const latitude = lat + (key === "ArrowUp" ? step : key === "ArrowDown" ? -step : 0);
      camera.current = { zoom, center: [((longitude + 540) % 360) - 180, Math.max(-89.9, Math.min(89.9, latitude))] };
      schedule();
    };
    element.addEventListener("keydown", keyboard);
    element.addEventListener("pointerdown", event => { pointers.add(event.pointerId); schedule(); }, { signal: life.signal });
    for (const name of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      element.addEventListener(name, event => { pointers.delete(event.pointerId); schedule(); }, { signal: life.signal });
    }

    function render(now: number) {
      frame = 0;
      if (!width || !height || !ctx || life.signal.aborted) return;
      const transient = motion.advance(now, !!pointers.size || !!hovered.current);
      configure();
      const currentCamera = camera.current;
      const { center, zoom } = currentCamera;
      if (reportedCamera !== currentCamera) {
        reportedCamera = currentCamera;
        scene.current.onCamera(currentCamera, transient);
        if (!transient) setZoom(zoom);
      }
      // Keep a verified overview intact through an R2 preview and its
      // return. A search or a different resolution always gets its own view.
      const inspecting = scene.current.homeOverlay || scene.current.gridPreview || (!idle() && scene.current.callout);
      const keepOverview = !!inspecting && !scene.current.searchActive &&
        resolution(zoom) === 2 && overview?.key === viewKey;
      const disc=roundView();
      // A landing zoom should not re-fetch the same verified R2 data.
      // A search still reports only cells within the circular aperture.
      const globalOverview = keepOverview || (idle() && resolution(zoom) === 2);
      const key = [width, height, radius, zoom, ...center, disc, globalOverview, motion.flying, motion.opening].join("/");
      if (scene.current.embedding) {
        // Avoid cell queries at the raster's display-only zoom. On exit the
        // ordinary cell view is derived again from its actual camera.
        geometryKey = "";
        hovered.current = undefined;
      } else if (key !== geometryKey) {
        hovered.current = undefined;
        geometryKey = key;
        grid = gridSpec("h3", resolution(zoom)) as GridSpec;
        view = viewport.read(grid, projection, center, width, height, zoom);
        if (disc && zoom > 1) {
          const normal=unitVector(center);
          view=view.filter(cell=>inGlobeDisc(cell,normal,zoom));
        } else if (zoom < 2 && radius * zoom > Math.min(width,height) / 2) {
          // The R2 overview pool spans a hemisphere. Do not include cells
          // outside the clipped viewport in a search highlight request.
          const normal = unitVector(center);
          view = view.filter(cell => inViewport(cell, projection, normal, width, height));
        }
        // Only the idle R2 sphere starts a global read. The projected
        // hemisphere still changes each frame. Search and other views
        // keep their exact visible cell set. A flight publishes on arrival.
        if (!motion.flying) {
          if (globalOverview && !overview) {
            const ids = (overviewCells(grid) as ViewportCell[]).map(cell => cell.id);
            overview = { ids, key: mapFrameKey(grid.key, ids) };
          }
          const pool = globalOverview ? overview : undefined;
          const ids = pool?.ids ?? [...view].sort((a, b) => geoDistance(center, a.center) - geoDistance(center, b.center)).map(cell => cell.id);
          const viewportKey = pool?.key ?? mapFrameKey(grid.key, ids);
          if (viewportKey !== viewKey) {
            viewKey = viewportKey;
            scene.current.onViewport({ grid, cells: ids });
          }
        }
      }

      const { selections, adopted, outlines, intensity, landingHighlight, embedding } = scene.current;
      const bounds = host.getBoundingClientRect();
      const occluders: GeoRect[] = [];
      for (const node of [tools.current, ...document.querySelectorAll<HTMLElement>("[data-map-occluder]")]) {
        if (!node || node.closest("[hidden]") || getComputedStyle(node).visibility === "hidden") continue;
        const rect = node.getBoundingClientRect();
        const left = Math.max(0, rect.left - bounds.left), top = Math.max(0, rect.top - bounds.top);
        const right = Math.min(width, rect.right - bounds.left), bottom = Math.min(height, rect.bottom - bounds.top);
        if (right > left && bottom > top) occluders.push({ x: left, y: top, width: right - left, height: bottom - top });
      }
      const project = (point: Coordinate): GeoProjection => {
        const xy = projection(point);
        return { point: { x: xy?.[0] ?? 0, y: xy?.[1] ?? 0 },
          visible: !!xy && geoDistance(center, point) < Math.PI / 2 && xy[0] >= 0 && xy[0] <= width && xy[1] >= 0 && xy[1] <= height };
      };
      // The compact tools temporarily cover the topic. Keep its hit test
      // and connector off as well so a touch never opens a hidden question.
      // Manual zoom on the landing globe gives the grid precedence over
      // the larger touch targets of the two relationship layers.
      const hideLabels = motion.opening || embedding || (disc && zoom > 1.08) || host.closest('[data-compact-tools="open"]');
      const label = hideLabels || scene.current.homeOverlay || scene.current.searchActive ? undefined : scene.current.callout;
      const comparison = embedding ? undefined : scene.current.comparison;
      const hoveredCell = !motion.opening && !motion.flying && !embedding && !pointers.size ? hovered.current : undefined;
      const studyFrame = !embedding && !scene.current.rain && gridVisible.current && grid.n === 2 && intensity?.viewportKey === viewKey
        ? intensity : undefined;
      const hoverCount = hoveredCell && scene.current.coverage.dois.get(hoveredCell.id);
      const productCount = hoveredCell && scene.current.coverage.products.get(hoveredCell.id);
      const activeQuestion = label ? projectQuestion(label, project, { width, height }, occluders, radius * zoom) : undefined;
      const arcs = hideLabels || motion.flying ? undefined : landingArcs(scene.current);
      const teal = arcs?.length ? projectSharedArcs(arcs, center, radius * zoom, {width,height}, project, occluders,
        label?.anchors?.map(item => item.point) ?? (label ? [label.point] : [])) : [];
      const relations = teal.length ? [...teal, ...activeQuestion?.relations ?? []] : activeQuestion?.relations;
      const pointer = hoveredCell && !comparison ? project(hoveredCell.point) : undefined;
      const hit = pointer && hitGeoOverlay({ size:{width,height}, occluders, leaders:leaders.current, callout:activeQuestion?.callout, relations }, pointer.point);
      ctx.canvas.style.cursor = hit ? "pointer" : "";
      const relationHover = hit?.kind === "relation" && pointer ? {id:hit.id, point:pointer.point} : undefined;
      const card: GeoFloatCard | undefined = pointer && hoveredCell && !hit ? {
        anchor: pointer, role: "grid",
        content: gridReading(hoveredCell, studyFrame?.bands.get(hoveredCell.id), productCount, hoverCount,
          scene.current.researchCells?.get(hoveredCell.id)),
      } : hit?.kind === "callout" && pointer && activeQuestion ? {
        anchor: pointer, role: "topic", content: activeQuestion.callout.detail,
      } : undefined;
      const labelExclusions: GeoRect[] = [];
      if (comparison) {
        const workspace = host.closest(".oe-workspace");
        const divider = workspace?.querySelector<HTMLElement>(".oe-workspace-divider:not([hidden])");
        const reading = workspace?.querySelector<HTMLElement>('.oe-workspace-reading[aria-hidden="false"]');
        const edge = Math.max(divider?.getBoundingClientRect().right ?? 0,reading?.getBoundingClientRect().right ?? 0);
        if (edge > bounds.left && edge < bounds.right) labelExclusions.push({x:0,y:0,width:edge-bounds.left,height});
      }
      const nextOverlay: WorkbenchOverlayFrame = { size: { width, height }, occluders, labelExclusions, card, relationHover,
        callout:activeQuestion?.callout, relations,
        endpoints: comparison?.endpoints.map(endpoint => ({ ...endpoint, label: "端点 " + endpoint.side, projection: project(endpoint.point) })) };
      const nextOverlayKey = JSON.stringify(nextOverlay);
      if (overlayKey !== nextOverlayKey) {
        overlayKey = nextOverlayKey;
        overlayFrame.current = nextOverlay;
        setOverlay(nextOverlay);
      }
      if (embedding || motion.flying || !scene.current.trackRain) rainKey = "";
      else if (rainKey !== key) {
        rainKey = key;
        scene.current.onRainViewport?.({ center, radius: radius * zoom, width, height });
      }
      if (motion.waiting) return;
      const rain = scene.current.rain;
      const products = scene.current.productCoverage && !rain ? scene.current.coverage.products : undefined;
      const productOutline = landingHighlight && "kind" in landingHighlight && landingHighlight.kind === "products";
      const activeHits = !motion.flying && !pointers.size && landingHighlight?.viewportKey === viewKey ? landingHighlight.hits : undefined;
      // Mouse hover only moves the independent overlay. Repaint cells only
      // when their projection, data, visibility or selection has changed.
      const validRain = rain && Date.parse(rain.scope.expiresAt) > Date.now() ? rain : undefined;
      const moving = !!pointers.size || refining !== undefined;
      const preview = studyFrame && !activeHits?.size && !comparison &&
        scene.current.gridPreview && studyFrame.bands.has(scene.current.gridPreview) ? scene.current.gridPreview : undefined;
      const paintKey = embedding ? [key,land,embedding,embedding.image.width,moving] : [key, land, gridVisible.current, validRain, intensity, products, activeHits, productOutline, preview, outlines, adopted, ...selections];
      if (paintKey.length === lastPaint.length && paintKey.every((value, index) => value === lastPaint[index])) return;
      if (lastPaint[0] !== key || lastPaint[1] !== land) {
        // D3's drawing context expects beginPath. Every projection already
        // starts with a new Path2D, so no path needs to be cleared.
        const shape = land && Object.assign(new Path2D(), { beginPath() {} });
        if (land && shape) geoPath(projection, shape)(land);
        coastline = shape;
      }
      lastPaint = paintKey;
      // The orthographic camera magnifies geography, not the physical
      // aperture. The base, coast rim, picking and read scope share one disc.
      const surface = { width, height, radius, zoom:disc ? 1 : zoom };
      const weight = Math.max(.74, Math.min(1.17, radius / 320));
      const path = geoPath(projection, ctx);
      const cellPath = orthographicCellPath(projection, ctx);
      ctx.save();
      if (motion.opening || ctx.canvas.style.transform) {
        ctx.canvas.style.transform = motion.opening ? "scale(" + motion.scale + ")" : "";
      }
      paintBase(ctx, surface, coastline);
      if (embedding) {
        paintRain.clear();
        try {
          paintCoast(ctx, surface, weight, coastline);
          paintEmbedding.draw(ctx, projection, embedding, width, height, moving);
        } catch {
          paintEmbedding.clear();
          setFailure("图像绘制失败，请重试或重新读取图层。");
        } finally { ctx.restore(); }
        return;
      }
      paintEmbedding.clear();
      const tilePlan = validRain && rainPlan(validRain.scope, { center, radius: radius * zoom, width, height });
      if (rain && tilePlan && tilePlan.level === rain.level && tilePlan.ids.join() === rain.ids.join()) paintRain.draw(ctx, projection, rain, width, height, key);
      else paintRain.clear();
      function openingMesh() { for (const cell of view) cellPath(cell.geometry); }
      if (motion.covered) {
        // The opaque photograph covers the heat and coastline until its reveal starts.
        motion.paint(ctx, radius * zoom, openingMesh);
        ctx.restore();
        return;
      }
      if (studyFrame) {
        const highlight = preview ? new Set([preview]) : productOutline ? undefined : activeHits;
        paintStudyGrid(ctx, view, cellPath, studyFrame, weight, highlight);
      } else if (gridVisible.current) {
        // Product coverage is a separate metric and has its own legend.
        for (const cell of view) {
          ctx.beginPath(); cellPath(cell.geometry);
          const color = !rain && productColor(products?.get(cell.id));
          if (color) {
            ctx.globalAlpha = .96; ctx.fillStyle = color; ctx.fill();
            ctx.globalAlpha = 1;
          }
          ctx.strokeStyle = color ? "rgba(255,255,255,.75)" : "rgba(55,105,147,.15)";
          ctx.lineWidth = weight * (color ? .78 : .47); ctx.stroke();
        }
      }
      paintCoast(ctx, surface, weight, coastline);
      if (activeHits?.size && (productOutline || !studyFrame)) {
        // Never create an intensity for a hit whose study layer is unavailable.
        for (const cell of view) {
          if (!activeHits.has(cell.id)) continue;
          ctx.beginPath(); cellPath(cell.geometry);
          if (productOutline) {
            ctx.strokeStyle = "#fff"; ctx.lineWidth = weight * 4; ctx.stroke();
          }
          ctx.strokeStyle = productOutline ? "#ba761a" : "#087376";
          ctx.lineWidth = weight * (productOutline ? 2.4 : 1.25); ctx.stroke();
        }
      }
      if (outlines) {
        ctx.beginPath(); path(outlines); ctx.strokeStyle = "#4a6e95"; ctx.lineWidth = 1.3; ctx.setLineDash([2, 4]); ctx.stroke(); ctx.setLineDash([]);
      }
      motion.paint(ctx, radius * zoom, openingMesh);
      if (adopted) outline(adopted, "#11777d", false);
      for (const selection of selections) if (selection.id !== preview) outline(selection, "#ad6d24", true);
      ctx.restore();

      function outline(target: CoverageSelection, color: string, pending: boolean) {
        if (!ctx) return;
        ctx.beginPath(); cellPath(cellShape(target.id, target.grid).geometry as ViewportCell["geometry"]);
        ctx.strokeStyle = color; ctx.lineWidth = 2;
        ctx.setLineDash(pending ? [4, 3] : []); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    function schedule() { if (!frame && !life.signal.aborted) frame = requestAnimationFrame(render); }
    const resize = new ResizeObserver(() => {
      width = element.clientWidth; height = element.clientHeight;
      if (!width || !height) return;
      configure();
      lastPaint = [];
      const density = Math.min(Math.max(devicePixelRatio || 1, 1.5), 2);
      element.width = Math.round(width * density); element.height = Math.round(height * density);
      ctx.setTransform(element.width / width, 0, 0, element.height / height, 0, 0);
      schedule();
    });
    resize.observe(element);
    const toolSize = new ResizeObserver(schedule);
    if (tools.current) toolSize.observe(tools.current);
    redraw.current = schedule;
    const lost = (event: Event) => { event.preventDefault(); cancelAnimationFrame(frame); frame = 0; redraw.current = () => {}; setFailure("地球绘制已中断。"); };
    const restored = () => { setFailure(""); rebuild(value => value + 1); };
    element.addEventListener("contextlost", lost);
    element.addEventListener("contextrestored", restored);
    void fetch("/atlas/land.json", { signal: life.signal, mode: "same-origin", redirect: "error" })
      .then(response => response.ok ? response.json() : undefined)
      .then((value: GeoPermissibleObjects | undefined) => { land = value; schedule(); }).catch(() => {});
    return () => {
      life.abort(); window.clearTimeout(refining); cancelAnimationFrame(frame); resize.disconnect(); toolSize.disconnect(); navigationApi.dispose(); paintRain.clear(); paintEmbedding.clear();
      element.removeEventListener("keydown", keyboard);
      element.removeEventListener("contextlost", lost); element.removeEventListener("contextrestored", restored);
      focusMap.current = redraw.current = pickCenter.current = () => {};
      operate.current = () => {};
      element.width = element.height = 0;
    };
  }, [generation]);

  return <div className="v21-geo" ref={root}>
    <canvas key={generation} ref={canvas} tabIndex={0} aria-label="数据地球，点击网格以查看覆盖，方向键旋转，空格暂停或继续首屏自转，回车查看中心格"
      onPointerMove={event => {
        if (props.embedding) return;
        if (event.pointerType === "touch" || event.buttons) { updateHover(); return; }
        const bounds = event.currentTarget.getBoundingClientRect();
        updateHover(hoverCell.current(event.clientX - bounds.left, event.clientY - bounds.top));
      }} onPointerLeave={() => updateHover()} />
    {props.landingDisc && zoom>1.001 && <button className="oe-back-to-globe" type="button" data-map-occluder
      onClick={()=>operate.current("reset")}>返回全球</button>}
    <div className="v21-map-tools" ref={tools}>
      <GeoMapTools maximized={props.maximized} gridVisible={!props.embedding && visibleGrid} canZoomIn={zoom < 2200} canZoomOut={zoom > 1}
        canReset={!failure} canToggleGrid={!failure && !props.embedding} onOperation={operation => operate.current(operation)}
        onShowLayers={props.onShowLayers} onPickCenter={() => pickCenter.current()}
        onToolsChange={() => redraw.current()} />
    </div>
    <GeoOverlay {...overlay} onLeadersChange={value => { leaders.current = value; }} selectedEndpointId={props.comparison?.activeId} onActivate={activate} />
    {failure && <div className="v21-map-failure" role="alert">{failure} <button type="button" onClick={() => { setFailure(""); rebuild(value => value + 1); }}>重新绘制</button></div>}
  </div>;
});
