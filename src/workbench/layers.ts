import type { FeatureCollection, MultiLineString } from "geojson";
import type { CoverageSelection } from "../domain/coverage-attachment";
import { cellShape } from "../data/evidence/research-grid.mjs";
import { rainCell, rainGrid, rainTileCell } from "../domain/rainfall";
import { activeRainScope, rainScope, rainTileBounds, rainValue, readRainTile, registeredRainTiles, sameRainHeaders, sameRainScope,
  type RainChunk, type RainFrame, type RainPlan, type RainScope } from "./rain-preview";
import { sameOriginRequest } from "../domain/same-origin-request";

export type SpatialLayer = { id: string; entity_id: string; version: string; title: string; source: string; displayScope?: RainScope };
type Bounds = [number, number, number, number];

export async function readLayers(signal: AbortSignal): Promise<SpatialLayer[]> {
  const { value: layers, headers } = await layerReply("/api/spatial/layers", signal);
  if (!Array.isArray(layers) || layers.some(layer => !layer || ![layer.id, layer.entity_id, layer.version, layer.title, layer.source].every(value => typeof value === "string" && value)))
    throw Error("图层目录无法核对。");
  return layers.map(layer => {
    const scope = isImerg(layer) ? rainScope(layer.displayScope) : undefined;
    return { id: layer.id, entity_id: layer.entity_id, version: layer.version, title: layer.title, source: layer.source,
      ...(scope && sameRainHeaders(headers, scope) && { displayScope: scope }) };
  });
}

async function layerReply(path: string, signal: AbortSignal) {
  const response = await sameOriginRequest(path, { cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) });
  if (response.status === 401 || response.status === 403 || response.status === 404) throw Error("当前工作区无法读取此图层。");
  if (response.status === 409 || response.status === 410) throw Error("图层范围已失效，请重新读取。");
  if (!response.ok) throw Error("图层暂不可用。");
  const value = await response.json();
  signal.throwIfAborted();
  return { value, headers: response.headers };
}

export const isImerg = (layer: SpatialLayer) => layer.id === "imerg" && layer.entity_id === "nasa:imerg-monthly";

export async function verifyLayer(layer: SpatialLayer, signal: AbortSignal) {
  const actual = (await readLayers(signal)).find(item => item.id === layer.id && item.entity_id === layer.entity_id);
  if (!actual || actual.version !== layer.version || (isImerg(layer) &&
      (!layer.displayScope || !sameRainScope(layer.displayScope, actual.displayScope)))) throw Error("图层范围已失效，请重新选择预览。");
}

function gridBounds(selection: CoverageSelection): Bounds {
  const coordinates = cellShape(selection.id, selection.grid).geometry.coordinates[0] as number[][];
  const lon = coordinates.map(point => point[0]);
  const lat = coordinates.map(point => point[1]);
  const west = Math.min(...lon), east = Math.max(...lon);
  const south = Math.max(-90, Math.min(...lat)), north = Math.min(90, Math.max(...lat));
  if (east - west <= 180) return [west, south, east, north];
  return [Math.min(...lon.filter(x => x >= 0)), south, Math.max(...lon.filter(x => x < 0)), north];
}

async function layerChunks(layer: SpatialLayer, day: string, level: number, bounds: Bounds, signal: AbortSignal) {
  const scope = layer.displayScope;
  const month = day.slice(0, 7);
  if (isImerg(layer) && (!scope || !activeRainScope(scope, month, level))) throw Error("该图层时段或级别未获准预览。");
  const start = scope ? month + "-01" : day;
  const end = scope ? new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10) : day;
  const query = new URLSearchParams({ bbox: bounds.join(","), start, end, level: String(level) });
  const { value, headers } = await layerReply(`/api/spatial/layers/${encodeURIComponent(layer.id)}/chunks?${query}`, signal);
  if (scope && (!sameRainHeaders(headers, scope) || !sameRainScope(scope, rainScope(value?.displayScope)))) throw Error("图层分块范围无法核对。");
  if (!Array.isArray(value?.chunks) || value.chunks.some((chunk: RainChunk) => !chunk ||
      !/^[a-f0-9]{64}$/.test(chunk.hash) || typeof chunk.route !== "string" || !Number.isSafeInteger(chunk.size) || chunk.size <= 0))
    throw Error("图层分块回执无效。");
  return value.chunks as RainChunk[];
}

export async function previewLayer(layer: SpatialLayer, selection: CoverageSelection, day: string, signal: AbortSignal) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) throw Error("请选择图层日期。");
  await verifyLayer(layer, signal);
  const level = isImerg(layer) || selection.grid.n >= 5 ? 2 : selection.grid.n >= 4 ? 1 : 0;
  const { id, offset } = rainTileCell(selection.point, 2);
  const bounds = isImerg(layer) ? rainTileBounds(2, id) : gridBounds(selection);
  const chunks = await layerChunks(layer, day, level, bounds, signal);
  let values: Uint16Array | undefined;
  if (isImerg(layer) && layer.displayScope) {
    const registered = registeredRainTiles([chunks], day.slice(0, 7), { level, ids: [id], boxes: [bounds] });
    const native = registered.get(id);
    if (!native) throw Error("未返回原格点的精确 L2 瓦片。");
    values = await readRainTile(native, layer.displayScope, signal);
  }
  await verifyLayer(layer, signal);
  let reading;
  if (values) {
    const { west, north } = rainCell(selection.point);
    const east = west + rainGrid.step, south = north - rainGrid.step;
    reading = { value: rainValue(values[offset]), unit: "mm/day", period: day.slice(0, 7),
      point: [west + rainGrid.step / 2, north - rainGrid.step / 2], outline: [[west, south], [east, south], [east, north], [west, north], [west, south]] };
  }
  const features: FeatureCollection<MultiLineString> | undefined = reading ? { type: "FeatureCollection",
    features: [{ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: [reading.outline] } }] } : undefined;
  return { layer, day, chunks: chunks.length, features, reading };
}

export async function readRainFrame(layer: SpatialLayer, month: string, plan: RainPlan, signal: AbortSignal): Promise<RainFrame> {
  const scope = layer.displayScope;
  if (!isImerg(layer) || !scope || !activeRainScope(scope, month, plan.level)) throw Error("图层范围暂不可用。");
  await verifyLayer(layer, signal);
  const parts = await Promise.all(plan.boxes.map(box => layerChunks(layer, month + "-01", plan.level, box, signal)));
  const registered = registeredRainTiles(parts, month, plan);
  const tiles = new Map<number, Uint16Array>();
  const entries = [...registered];
  for (let offset = 0; offset < entries.length; offset += 6) {
    const batch = await Promise.all(entries.slice(offset, offset + 6).map(async ([id, chunk]) => [id, await readRainTile(chunk, scope, signal)] as const));
    for (const [id, values] of batch) tiles.set(id, values);
  }
  await verifyLayer(layer, signal);
  signal.throwIfAborted();
  return { scope, month, level: plan.level, ids: plan.ids, tiles };
}

export type LayerPreview = {layer: SpatialLayer; day: string; chunks: number; features?: FeatureCollection<MultiLineString>; reading?: Awaited<ReturnType<typeof previewLayer>>["reading"]; embedding?: import("./embedding").EmbeddingFrame};
