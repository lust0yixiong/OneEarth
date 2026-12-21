import {
  BoundingRectangle, Cartesian2, Cartesian3, Ellipsoid, Material, Matrix4, PerspectiveFrustum, ViewportQuad,
  type Scene as CesiumScene,
} from "cesium";
// @ts-expect-error Cesium 1.147 exports its renderer Texture without a public declaration.
import {Texture as CesiumTexture} from "cesium";
import {geoArea, geoDistance, geoInterpolate, geoOrthographic} from "d3-geo";
import type {MultiPolygon, Polygon, Position} from "geojson";
import {catalogRevision} from "../domain/datasets";
import {heatColor, heatIntensity, smoothHeatField} from "../domain/distribution-heat";
import {catalogCellColor, catalogEvidenceGrid} from "../domain/results";
import {cellShape} from "../domain/spatial";
import type {Camera, Coordinate, GridSpec} from "../domain/types";
import {createAsyncCoverageViewport} from "./async-viewport";
import {createCoverageClient} from "./coverage-client";
import type {Scene} from "./renderer";
import type {ViewportCell} from "./viewport-pool";

const maxVisibleCells = 8192;
const movingOverlayMaxSide = 1600;
const movingHeatMaxSide = 480;
const restingHeatMaxSide = 640;
const heatPalette = Array.from({length: 256}, (_, i) => heatColor(i / 255));

type ProjectedCell = { id: string; outline: Path2D; area: number; onScreen: boolean };
type ScreenProjection = (scaledPoint: Cartesian3, result: Cartesian2) => boolean;
type ViewportLayout = {
  key: string;
  toScreen: ScreenProjection;
  catalogue: ProjectedCell[];
  mesh: ProjectedCell[];
  meshOutline?: Path2D;
  scale: number;
  limb?: Path2D;
  pending: boolean;
  limited: boolean;
};
type PaintedDistribution = {mode: "grid" | "heatmap"; grid: string; count: number; mesh: number};
type RasterTexture = {
  readonly width: number;
  readonly height: number;
  copyFrom(options: {source: HTMLCanvasElement}): void;
};
const Texture = CesiumTexture as new (options: {context: unknown; source: HTMLCanvasElement}) => RasterTexture;
const worldShapes = new WeakMap<ViewportCell["geometry"], {ring: Cartesian3[]; area: number}>();

function windowProjection(scene: CesiumScene, ellipsoid: Ellipsoid, current: Camera, width: number, height: number) {
  const {camera} = scene;
  const radius = ellipsoid.minimumRadius;
  const altitude = Math.max(1, camera.positionCartographic.height);
  const horizon = Math.acos(radius / (radius + altitude));
  let cap = 0;
  for (const x of [0, width]) for (const y of [0, height]) {
    const corner = camera.pickEllipsoid(new Cartesian2(x, y), ellipsoid);
    if (!corner) { cap = horizon; continue; }
    const ground = ellipsoid.cartesianToCartographic(corner);
    if (ground) cap = Math.max(cap, geoDistance(current.center, [ground.longitude * 180 / Math.PI, ground.latitude * 180 / Math.PI]));
  }
  const fov = camera.frustum instanceof PerspectiveFrustum ? camera.frustum.fovy : undefined;
  const focal = fov ? height / (2 * Math.tan(fov / 2)) : Math.min(width, height);
  const turned = Math.abs(Math.sin(camera.heading)) > .002 || Math.abs(Math.sin(camera.roll)) > .002;
  const searchWidth = turned ? Math.max(width, height) : width;
  const searchHeight = turned ? searchWidth : height;
  // This orthographic cap deliberately overselects. Actual projection below
  // uses the Cesium camera; only geometry intersecting the canvas gets queried.
  const projection = geoOrthographic().rotate([-current.center[0], -current.center[1]])
    .translate([searchWidth / 2, searchHeight / 2])
    .scale(Math.max(1, .98 * focal * radius / (altitude + radius * (1 - Math.cos(cap)))));
  return {projection, searchWidth, searchHeight};
}

// The catalogue uses a 3D perspective-only scene. Compose its transform once
// per layout, including the conversion from the unit ellipsoid to world space.
function screenProjection(scene: CesiumScene, ellipsoid: Ellipsoid, width: number, height: number): ScreenProjection {
  const {camera} = scene;
  const scaledView = Matrix4.multiplyByScale(camera.viewMatrix, ellipsoid.radii, new Matrix4());
  const viewProjection = Matrix4.multiply(camera.frustum.projectionMatrix, scaledView, new Matrix4());
  const halfWidth = width / 2, halfHeight = height / 2;
  return ({x, y, z}, result) => {
    const w = viewProjection[3] * x + viewProjection[7] * y + viewProjection[11] * z + viewProjection[15];
    const depth = viewProjection[2] * x + viewProjection[6] * y + viewProjection[10] * z + viewProjection[14];
    if (depth < 0 || w <= 0) return false;
    const screenX = viewProjection[0] * x + viewProjection[4] * y + viewProjection[8] * z + viewProjection[12];
    const screenY = viewProjection[1] * x + viewProjection[5] * y + viewProjection[9] * z + viewProjection[13];
    result.x = halfWidth + halfWidth * (screenX / w);
    result.y = halfHeight - halfHeight * (screenY / w);
    return true;
  };
}

function cellProjector(toScreen: ScreenProjection, ellipsoid: Ellipsoid, sensor: Cartesian3, width: number, height: number) {
  const vertices: Cartesian2[] = [];
  const inside = new Cartesian3(), outside = new Cartesian3(), midpoint = new Cartesian3();
  const front = (point: Cartesian3) => Cartesian3.dot(point, sensor) >= 1;

  function horizonPoint(a: Cartesian3, b: Cartesian3) {
    Cartesian3.clone(a, inside);
    Cartesian3.clone(b, outside);
    for (let step = 0; step < 9; step++) {
      Cartesian3.normalize(Cartesian3.midpoint(inside, outside, midpoint), midpoint);
      Cartesian3.clone(midpoint, front(midpoint) ? inside : outside);
    }
    return inside;
  }

  return (cell: ViewportCell): ProjectedCell | undefined => {
    let shape = worldShapes.get(cell.geometry);
    if (!shape) {
      const ring = cell.geometry.coordinates[0].map((point: Position) => ellipsoid.transformPositionToScaledSpace(
        Cartesian3.fromDegrees(point[0], point[1], 0, ellipsoid), new Cartesian3()));
      shape = {ring, area: geoArea(cell.geometry)};
      worldShapes.set(cell.geometry, shape);
    }
    const {ring, area} = shape;
    if (ring.length < 3) return;

    let length = 0;
    let a = ring[0], aFront = front(a);
    for (let i = 1; i <= ring.length; i++) {
      const b = ring[i % ring.length], bFront = front(b);
      if (aFront) {
        if (!toScreen(a, vertices[length] ??= new Cartesian2())) return;
        length++;
      }
      if (aFront !== bFront) {
        const edge = aFront ? horizonPoint(a, b) : horizonPoint(b, a);
        if (!toScreen(edge, vertices[length] ??= new Cartesian2())) return;
        length++;
      }
      a = b;
      aFront = bFront;
    }
    if (length < 3) return;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < length; i++) {
      const {x, y} = vertices[i];
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    // Keep a narrow margin for the smoothing kernel across canvas edges.
    if (maxX < -12 || maxY < -12 || minX > width + 12 || minY > height + 12) return;
    const outline = new Path2D();
    outline.moveTo(vertices[0].x, vertices[0].y);
    for (let i = 1; i < length; i++) outline.lineTo(vertices[i].x, vertices[i].y);
    outline.closePath();
    return {id: cell.id, outline, area, onScreen: maxX >= 0 && maxY >= 0 && minX <= width && minY <= height};
  };
}

/** A scaled ellipsoid is the unit sphere; its visible limb satisfies p·sensor=1. */
function projectLimb(toScreen: ScreenProjection, sensor: Cartesian3) {
  const length = Cartesian3.magnitude(sensor);
  if (length <= 1) return;
  const direction = Cartesian3.divideByScalar(sensor, length, new Cartesian3());
  const from = Cartesian3.mostOrthogonalAxis(direction, new Cartesian3());
  const u = Cartesian3.normalize(Cartesian3.cross(direction, from, new Cartesian3()), new Cartesian3());
  const v = Cartesian3.cross(direction, u, new Cartesian3());
  const center = Cartesian3.divideByScalar(direction, length, new Cartesian3());
  const radius = Math.sqrt(1 - 1 / length ** 2);
  const limb = new Path2D();
  const scaled = new Cartesian3(), horizontal = new Cartesian3(), vertical = new Cartesian3(), point = new Cartesian2();
  for (let i = 0; i < 256; i++) {
    const angle = i * 2 * Math.PI / 256;
    Cartesian3.multiplyByScalar(u, radius * Math.cos(angle), horizontal);
    Cartesian3.multiplyByScalar(v, radius * Math.sin(angle), vertical);
    Cartesian3.add(horizontal, vertical, scaled);
    Cartesian3.add(center, scaled, scaled);
    if (!toScreen(scaled, point)) return;
    if (i) limb.lineTo(point.x, point.y);
    else limb.moveTo(point.x, point.y);
  }
  limb.closePath();
  return limb;
}

function projectRegionOutline(toScreen: ScreenProjection, scene: CesiumScene, ellipsoid: Ellipsoid, geometry: Polygon | MultiPolygon) {
  const sensor = ellipsoid.transformPositionToScaledSpace(scene.camera.positionWC);
  const outline = new Path2D();
  const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
  const world = new Cartesian3(), scaled = new Cartesian3(), windowPoint = new Cartesian2();
  for (const rings of polygons) for (const ring of rings) {
    let penDown = false;
    for (let index = 1; index < ring.length; index++) {
      const a = ring[index - 1] as Coordinate, b = ring[index] as Coordinate;
      const arc = geoInterpolate(a, b);
      const segments = Math.max(1, Math.ceil(geoDistance(a, b) * 360 / Math.PI));
      for (let step = index === 1 ? 0 : 1; step <= segments; step++) {
        const [lon, lat] = arc(step / segments);
        Cartesian3.fromDegrees(lon, lat, 0, ellipsoid, world);
        ellipsoid.transformPositionToScaledSpace(world, scaled);
        if (Cartesian3.dot(scaled, sensor) < 1 || !toScreen(scaled, windowPoint)) { penDown = false; continue; }
        if (penDown) outline.lineTo(windowPoint.x, windowPoint.y);
        else outline.moveTo(windowPoint.x, windowPoint.y);
        penDown = true;
      }
    }
  }
  return outline;
}

function prepareCanvas(buffer: HTMLCanvasElement, w: number, h: number, ratio: number, readPixels = false) {
  if (buffer.width !== w || buffer.height !== h) {
    buffer.width = w;
    buffer.height = h;
  }
  const ctx = buffer.getContext("2d", {willReadFrequently: readPixels})!;
  ctx.resetTransform();
  ctx.clearRect(0, 0, w, h);
  ctx.scale(ratio, ratio);
  return ctx;
}

export function createCesiumDistribution(scene: CesiumScene, canvas: HTMLCanvasElement, changed: () => void) {
  const ellipsoid = scene.globe.ellipsoid;
  const coverage = createCoverageClient(changed);
  let layout: ViewportLayout | undefined, layoutRevision = 0, renderKey = "";
  const topology = createAsyncCoverageViewport(() => {
    layout = undefined;
    changed();
  });
  let lastRegion: Scene["researchRegion"];
  const overlay = document.createElement("canvas");
  const intensity = document.createElement("canvas");
  const {context} = scene as CesiumScene & {context: unknown};
  const material = Material.fromType(Material.ImageType);
  const quad = scene.primitives.add(new ViewportQuad(new BoundingRectangle(), material));
  quad.show = false;
  let texture: RasterTexture | undefined;
  let staged: PaintedDistribution | undefined, painted: PaintedDistribution | undefined;
  let needsUpload = false;
  let cellsVisible = 0;
  let strength = new Float32Array(), heatScratch = {middle: new Float32Array(), output: new Float32Array()};
  const stamp = () => {
    if (!quad.show || !painted) {
      delete canvas.dataset.globeDistribution;
      delete canvas.dataset.globeDistributionCount;
      delete canvas.dataset.globeDistributionMesh;
      delete canvas.dataset.globeDistributionGrid;
      return;
    }
    canvas.dataset.globeDistribution = painted.mode;
    canvas.dataset.globeDistributionCount = String(painted.count);
    canvas.dataset.globeDistributionMesh = String(painted.mesh);
    canvas.dataset.globeDistributionGrid = painted.grid;
  };
  const sizeQuad = () => {
    quad.rectangle.width = canvas.width;
    quad.rectangle.height = canvas.height;
    if (!quad.show || !needsUpload) return;
    // The Image material would replace the whole texture on each canvas update.
    if (texture?.width === overlay.width && texture.height === overlay.height) {
      texture.copyFrom({source: overlay});
    } else {
      texture = new Texture({context, source: overlay});
      // The material owns the assigned texture and releases it on swap or disposal.
      material.uniforms.image = texture;
    }
    painted = staged;
    needsUpload = false;
  };
  const stopStamp = scene.postRender.addEventListener(stamp);
  const stopResize = scene.preRender.addEventListener(sizeQuad);

  function paint(width: number, height: number, mode: PaintedDistribution["mode"], counts: Map<string, number>,
    catalogue: ProjectedCell[], meshOutline: Path2D | undefined, lowAlpha: boolean, scenes: boolean, zoom: number,
    projectionScale: number, limb: Path2D | undefined, ratio: number, heatLimit: number,
    region?: {outline: Path2D; approximate: boolean}) {
    const w = Math.ceil(width * ratio), h = Math.ceil(height * ratio);
    const ctx = prepareCanvas(overlay, w, h, ratio);
    if (mode === "grid") {
      ctx.globalAlpha = lowAlpha ? .62 : 1;
      for (const cell of catalogue) {
        const color = catalogCellColor(counts.get(cell.id) ?? 0, scenes);
        if (!color) continue;
        ctx.fillStyle = color;
        ctx.fill(cell.outline);
        ctx.lineWidth = .65;
        ctx.strokeStyle = scenes && meshOutline ? "#256781" : color;
        ctx.stroke(cell.outline);
      }
      ctx.globalAlpha = 1;
    } else if (counts.size) {
      // Keep the cost of smoothing bounded while painting paths at the output resolution.
      const heatRatio = Math.min(ratio, heatLimit / Math.max(width, height));
      const heatWidth = Math.ceil(width * heatRatio), heatHeight = Math.ceil(height * heatRatio);
      const raster = prepareCanvas(intensity, heatWidth, heatHeight, heatRatio, true);
      for (const cell of catalogue) {
        const shade = Math.round(255 * heatIntensity(counts.get(cell.id) ?? 0));
        if (!shade) continue;
        raster.fillStyle = raster.strokeStyle = `rgb(${shade},${shade},${shade})`;
        raster.fill(cell.outline);
        raster.lineWidth = .5;
        raster.stroke(cell.outline);
      }
      const rgba = raster.getImageData(0, 0, heatWidth, heatHeight).data;
      const sampleCount = heatWidth * heatHeight;
      if (strength.length !== sampleCount) {
        strength = new Float32Array(sampleCount);
        heatScratch = {middle: new Float32Array(sampleCount), output: new Float32Array(sampleCount)};
      }
      for (let i = 0; i < strength.length; i++) strength[i] = rgba[4 * i] * rgba[4 * i + 3] / 65025;
      const sample = catalogue.find(cell => counts.has(cell.id));
      const sigma = sample ? Math.max(.8, Math.min(3, projectionScale * Math.sqrt(sample.area) * .35 * heatRatio)) : 1;
      const smoothed = smoothHeatField(strength, heatWidth, heatHeight, sigma, heatScratch);
      const image = raster.createImageData(heatWidth, heatHeight);
      for (let i = 0; i < smoothed.length; i++) {
        const value = smoothed[i];
        if (value < .025) continue;
        const color = heatPalette[Math.min(255, Math.round(value * 255))];
        const offset = i * 4;
        image.data[offset] = color[0];
        image.data[offset + 1] = color[1];
        image.data[offset + 2] = color[2];
        image.data[offset + 3] = Math.round((lowAlpha ? 235 * .62 : 235) * Math.min(1, value / .2));
      }
      if (heatWidth === w && heatHeight === h) {
        ctx.putImageData(image, 0, 0);
      } else {
        raster.putImageData(image, 0, 0);
        ctx.drawImage(intensity, 0, 0, width, height);
      }
    }
    if (meshOutline) {
      ctx.strokeStyle = zoom < 2 ? "rgba(59,98,88,.11)" : "rgba(54,99,97,.20)";
      ctx.lineWidth = zoom < 2 ? .48 : .6;
      ctx.stroke(meshOutline);
    }
    if (region) {
      ctx.save();
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(255,255,255,.92)";
      ctx.stroke(region.outline);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#2c715a";
      if (region.approximate) ctx.setLineDash([7, 5]);
      ctx.stroke(region.outline);
      ctx.restore();
    }
    if (limb) {
      ctx.save();
      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = "#fff";
      ctx.fill(limb);
      ctx.restore();
    }
    needsUpload = true;
    quad.show = true;
  }

  function disable() {
    quad.show = false;
    staged = undefined;
    painted = undefined;
    needsUpload = false;
    layout = undefined;
    renderKey = "";
    cellsVisible = 0;
    delete canvas.dataset.coveragePending;
    delete canvas.dataset.coverageSource;
    stamp();
  }

  return {
    update(state: Scene, displayGrid: GridSpec, current: Camera, interacting: boolean) {
      const width = canvas.clientWidth, height = canvas.clientHeight;
      const ordinaryCatalogue = !state.caseId && state.overview !== "simulation" && !state.dataView &&
        !state.publicLayer && !state.fieldLayer && !state.visualization && !state.datasetLayers?.length;
      const nativeMesh=!!state.dataView&&state.mesh;
      if ((!ordinaryCatalogue&&!nativeMesh) || !width || !height) {
        disable();
        return {visibleCells: 0, loading: "", regionOutline: false, emptyPeriod: false};
      }
      const evidenceGrid = nativeMesh ? displayGrid : catalogEvidenceGrid(displayGrid,state.mapResult);
      const frozen = nativeMesh ? undefined : state.mapResult?.selection;
      const scenes = state.mapResult?.metric === "scenes";
      const mode = !nativeMesh && !frozen && !scenes && state.catalogStyle === "heatmap" ? "heatmap" : "grid";
      const {heading, pitch, roll} = scene.camera;
      const frustum = scene.camera.frustum;
      const key = JSON.stringify([width, height, current.center, current.zoom, heading, pitch, roll,
        frustum instanceof PerspectiveFrustum ? frustum.fov : null, displayGrid.key,
        evidenceGrid.key, frozen?.id, state.mesh, nativeMesh]);
      if (layout?.key !== key) {
        const {projection, searchWidth, searchHeight} = windowProjection(scene, ellipsoid, current, width, height);
        const toScreen = screenProjection(scene, ellipsoid, width, height);
        const sensor = ellipsoid.transformPositionToScaledSpace(scene.camera.positionWC, new Cartesian3());
        let pending = false, limited = false;
        const projectCell = cellProjector(toScreen, ellipsoid, sensor, width, height);
        function project(cells: ViewportCell[]) {
          const visible: ProjectedCell[] = [];
          for (const cell of cells) {
            const projected = projectCell(cell);
            if (!projected) continue;
            if (visible.length >= maxVisibleCells) { limited = true; break; }
            visible.push(projected);
          }
          return visible;
        }
        function viewport(grid: GridSpec) {
          const cells = topology.read(grid, projection, current.center, searchWidth, searchHeight, current.zoom);
          pending ||= topology.pending;
          return cells;
        }
        const catalogue = nativeMesh ? [] : project(frozen ? [cellShape(frozen.id, frozen.grid)] : viewport(evidenceGrid));
        const mesh = !state.mesh ? [] : !nativeMesh && !frozen && evidenceGrid.key === displayGrid.key
          ? catalogue : project(viewport(displayGrid));
        // Build the mesh once per projection. Coverage can arrive in
        // several batches without changing where the grid lines are drawn.
        const meshOutline = mesh.length ? new Path2D() : undefined;
        if (meshOutline) for (const cell of mesh) meshOutline.addPath(cell.outline);
        layout = {key, toScreen, catalogue, mesh, meshOutline, scale: projection.scale(), limb: projectLimb(toScreen, sensor), pending, limited};
        layoutRevision++;
      }
      const {toScreen, catalogue, mesh, meshOutline, scale, limb, pending, limited} = layout;
      const ids = catalogue.map(cell => cell.id);
      const publicationKey = catalogRevision() + "/" + (state.paperFeed?.revision ?? "");
      const result = nativeMesh ? undefined : coverage.read(evidenceGrid, ids, state.filters, state.mapResult, publicationKey, interacting);
      if(nativeMesh){
        delete canvas.dataset.coveragePending;
        delete canvas.dataset.coverageSource;
      }else{
        canvas.dataset.coveragePending=String(result?.pending||pending||limited);
        canvas.dataset.coverageSource="server-index";
      }
      const counts = new Map([...(result?.cells??[])].filter(([id,count])=>count>0&&result?.ready.has(id)));
      const longestSide = Math.max(width, height);
      const nativeRatio = Math.min(canvas.width / width, canvas.height / height, 4096 / longestSide);
      // Keep grid boundaries readable during motion. Only the smoothed heat
      // field uses a small intermediate raster.
      const ratio = interacting ? Math.min(nativeRatio, movingOverlayMaxSide / longestSide)
        : pending || result?.pending ? Math.min(1, nativeRatio) : nativeRatio;
      const heatLimit = interacting ? movingHeatMaxSide : restingHeatMaxSide;
      const region = state.researchRegion?.visible ? state.researchRegion.region : null;
      const geometry = region?.status === "located" ? region.geometry : null;
      const paintedCounts=state.catalogueVisible===false?new Map<string,number>():counts;
      const fingerprint = JSON.stringify([layoutRevision, mode, result?.revision, !!state.basemap, ratio, state.catalogueVisible,
        mode === "heatmap" ? heatLimit : null, [...counts]]);
      if (fingerprint !== renderKey || state.researchRegion !== lastRegion) {
        renderKey = fingerprint;
        lastRegion = state.researchRegion;
        cellsVisible = catalogue.filter(cell => cell.onScreen && counts.has(cell.id)).length;
        if (paintedCounts.size || mesh.length || geometry) {
          const outline = geometry ? {outline: projectRegionOutline(toScreen, scene, ellipsoid, geometry), approximate: region?.precision === "approximate"} : undefined;
          paint(width, height, mode, paintedCounts, catalogue, meshOutline, !!state.basemap, scenes, current.zoom, scale, limb, ratio, heatLimit, outline);
          staged = paintedCounts.size || mesh.length
            ? {mode, grid: evidenceGrid.key, count: state.catalogueVisible===false?0:cellsVisible, mesh: mesh.filter(cell => cell.onScreen).length} : undefined;
        } else {
          quad.show = false;
          staged = undefined;
          painted = undefined;
          needsUpload = false;
        }
      }
      const loading = result?.pending || pending || limited
        ? result?.error || (limited ? "可见网格超出绘制上限，请放大查看。" : pending ? "正在细化可见网格…" : "正在读取网格分布…")
        : result?.notice ?? "";
      const emptyPeriod = !!(state.filters.period || state.filters.utcWindow) && !!result &&
        !result.pending && result.canReportEmpty && !pending && !limited &&
        ids.length > 0 && cellsVisible === 0;
      return {visibleCells: cellsVisible, loading, regionOutline: !!geometry, emptyPeriod};
    },
    invalidate() {
      coverage.invalidate();
    },
    dispose() {
      stopStamp();
      stopResize();
      coverage.dispose();
      topology.dispose();
      scene.primitives.remove(quad);
      material.destroy();
    },
  };
}
