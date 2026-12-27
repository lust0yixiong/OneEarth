import type { GeoProjection } from "d3-geo";
import { gunzipSync } from "fflate";
import { rainCell, rainColor, rainFactors, rainGrid, rainLevel, rainTileSize, rainTileXY, rainVisibleTiles } from "../domain/rainfall";
import { sameOriginRequest } from "../domain/same-origin-request";
import { sha256Bytes } from "../domain/sha256-bytes";
import type { Coordinate } from "../domain/types";

type Bounds = [number, number, number, number];
export type RainViewport = { center: Coordinate; radius: number; width: number; height: number };
export type RainPlan = { level: number; ids: number[]; boxes: Bounds[] };
export type RainScope = { revision: string; months: string[]; bounds: Bounds; levels: number[]; expiresAt: string;
  unit: "mm/day"; attribution: "NASA GPM IMERG Final V07B"; doi: "10.5067/GPM/IMERG/3B-MONTH/07" };
export type RainChunk = { hash: string; size: number; route: string };
export type RainFrame = { scope: RainScope; month: string; level: number; ids: number[]; tiles: ReadonlyMap<number, Uint16Array> };
const monthId = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const world: Bounds = [-180, -90, 180, 90];
const digest = /^[a-f0-9]{64}$/;

export function rainScope(value: unknown, now = Date.now()): RainScope | undefined {
  if (!value || typeof value !== "object") return;
  const scope = value as Record<string, unknown>;
  const { revision, months, bounds, levels, expiresAt, unit, attribution, doi } = scope;
  if (typeof revision !== "string" || !digest.test(revision) || !Array.isArray(months) || !months.length ||
      !months.every(month => typeof month === "string" && monthId.test(month)) || new Set(months).size !== months.length ||
      !Array.isArray(bounds) || bounds.length !== 4 || !world.every((edge, index) => edge === bounds[index]) ||
      !Array.isArray(levels) || !levels.length || levels.some(level => level !== 0 && level !== 1 && level !== 2) ||
      new Set(levels).size !== levels.length || typeof expiresAt !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(expiresAt) ||
      !(Date.parse(expiresAt) > now) || new Date(expiresAt).toISOString().slice(0, 19) !== expiresAt.slice(0, 19) ||
      unit !== "mm/day" || attribution !== "NASA GPM IMERG Final V07B" || doi !== "10.5067/GPM/IMERG/3B-MONTH/07") return;
  return { revision, months: [...months].sort(), bounds: [...world],
    levels: [...levels].sort((a, b) => a - b), expiresAt, unit, attribution, doi };
}

export function sameRainScope(expected: RainScope, actual?: RainScope) {
  return !!actual && actual.revision === expected.revision && actual.months.join() === expected.months.join() &&
    actual.levels.join() === expected.levels.join() && actual.bounds.join() === expected.bounds.join() &&
    actual.expiresAt === expected.expiresAt;
}

export function activeRainScope(scope: RainScope, month: string, level?: number) {
  return Date.parse(scope.expiresAt) > Date.now() && scope.months.includes(month) && (level === undefined || scope.levels.includes(level));
}

export function rainTileBounds(level: number, id: number): Bounds {
  const { x, y } = rainTileXY(level, id);
  const span = rainTileSize * rainGrid.step * rainFactors[level];
  return [-180 + x * span, 90 - (y + 1) * span, -180 + (x + 1) * span, 90 - y * span];
}

export function rainPlan(scope: RainScope, view: RainViewport): RainPlan | undefined {
  const desired = rainLevel(view.radius);
  const level = scope.levels.filter(item => item <= desired).at(-1);
  if (level === undefined || view.width <= 0 || view.height <= 0) return;
  const ids = rainVisibleTiles(level, view.center, view.radius, view.width / 2, view.height / 2, view.width, view.height);
  if (!ids.length) return;
  return { level, ids, boxes: rainQueryBoxes(level, ids) };
}

/** Group required columns into contiguous longitude intervals, without
 * bridging gaps across the antimeridian or computing coverage from replies. */
export function rainQueryBoxes(level: number, ids: readonly number[]): Bounds[] {
  const byColumn = new Map<number, number[]>();
  for (const id of ids) {
    const { x } = rainTileXY(level, id);
    const column = byColumn.get(x) ?? [];
    column.push(id);
    byColumn.set(x, column);
  }
  const groups: Bounds[] = [];
  for (const column of [...byColumn.keys()].sort((a, b) => a - b)) {
    const tiles = (byColumn.get(column) ?? []).map(id => rainTileBounds(level, id));
    if (!tiles.length) continue;
    const west = tiles[0][0], east = tiles[0][2];
    const south = Math.min(...tiles.map(tile => tile[1]));
    const north = Math.max(...tiles.map(tile => tile[3]));
    const previous = groups.at(-1);
    if (previous && previous[2] === west) {
      previous[1] = Math.min(previous[1], south);
      previous[2] = east;
      previous[3] = Math.max(previous[3], north);
    } else groups.push([west, south, east, north]);
  }
  return groups;
}

export function registeredRainTiles(parts: readonly (readonly RainChunk[])[], month: string, plan: RainPlan) {
  const [year, monthNumber] = month.split("-");
  if (!monthId.test(month) || ![0, 1, 2].includes(plan.level) || !plan.ids.length ||
      plan.boxes.length !== parts.length || new Set(plan.ids).size !== plan.ids.length)
    throw Error("图层瓦片范围不完整。");
  const pattern = new RegExp(`^/precip-data/${year}/${monthNumber}-final-[a-f0-9]{12}/${plan.level}/(\\d+)-(\\d+)\\.bin\\.gz$`);
  const hits = new Map<number, RainChunk>();
  const paths = new Map<number, RainChunk>();
  const ids = new Set(plan.ids);
  const width = rainGrid.columns / rainFactors[plan.level] / rainTileSize;
  const height = rainGrid.rows / rainFactors[plan.level] / rainTileSize;
  for (const [index, chunks] of parts.entries()) {
    const seen = new Set<number>();
    const [west, south, east, north] = plan.boxes[index];
    for (const chunk of chunks) {
      const match = pattern.exec(chunk.route);
      if (!match) throw Error("图层登记瓦片的月份、版本或级别不符。");
      const x = Number(match[1]), y = Number(match[2]);
      if (!Number.isSafeInteger(x) || x >= width || !Number.isSafeInteger(y) || y >= height)
        throw Error("图层登记瓦片坐标无法核对。");
      const id = y * width + x;
      const [w, s, e, n] = rainTileBounds(plan.level, id);
      const intersects = Math.max(west, w) <= Math.min(east, e) ||
        (west === -180 && e === 180) || (east === 180 && w === -180);
      if (!intersects || Math.max(south, s) > Math.min(north, n)) throw Error("图层登记瓦片超出请求范围。");
      if (seen.has(id)) throw Error("同一查询分段返回重复瓦片。");
      seen.add(id);
      const prior = paths.get(id);
      if (prior && (prior.route !== chunk.route || prior.hash !== chunk.hash || prior.size !== chunk.size))
        throw Error("同一瓦片返回多个登记版本。");
      paths.set(id, chunk);
      if (ids.has(id)) hits.set(id, chunk);
    }
  }
  if (hits.size !== ids.size) throw Error("该图层缺少本次读取所需瓦片。");
  return hits;
}

export function decodeRainTile(bytes: Uint8Array) {
  const size = rainTileSize * rainTileSize * 2;
  if (bytes.length < 18 || bytes[0] !== 31 || bytes[1] !== 139) throw Error("只收到解压后内容，无法核对原分块。");
  if (new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(bytes.length - 4, true) !== size)
    throw Error("原图层分块长度无法核对。");
  const tile = gunzipSync(bytes, { out: new Uint8Array(size) });
  if (tile.byteLength !== rainTileSize * rainTileSize * 2) throw Error("原图层分块长度无法核对。");
  const view = new DataView(tile.buffer, tile.byteOffset, tile.byteLength);
  return Uint16Array.from({ length: rainTileSize * rainTileSize }, (_, index) => view.getUint16(index * 2, true));
}

export function sameRainHeaders(headers: Headers, scope: RainScope) {
  return headers.get("X-OneEarth-Display-Revision") === scope.revision &&
    headers.get("X-OneEarth-Display-Expires-At") === scope.expiresAt && Date.parse(scope.expiresAt) > Date.now();
}

export async function readRainTile(chunk: RainChunk, scope: RainScope, signal: AbortSignal, fetcher = fetch) {
  signal.throwIfAborted();
  const declaredRoute = /^\/precip-data\/(\d{4})\/(0[1-9]|1[0-2])-final-[a-f0-9]{12}\/([012])\/(?:\d+)-(?:\d+)\.bin\.gz$/.exec(chunk.route);
  if (!declaredRoute || !digest.test(chunk.hash) || !activeRainScope(scope, declaredRoute[1] + "-" + declaredRoute[2], Number(declaredRoute[3])))
    throw Error("图层瓦片不在已核范围内。");
  const response = await sameOriginRequest(chunk.route, { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]), cache: "no-store" }, fetcher);
  const encoding = response.headers.get("Content-Encoding");
  if (!response.ok || !sameRainHeaders(response.headers, scope) ||
      response.headers.get("Content-Type") !== "application/octet-stream" || (encoding !== null && encoding.toLowerCase() !== "identity") ||
      response.headers.get("etag") !== `"${chunk.hash}"`) throw Error("图层瓦片版本已变化或暂不可读。");
  const bytes = new Uint8Array(await response.arrayBuffer());
  signal.throwIfAborted();
  if (bytes[0] !== 31 || bytes[1] !== 139 || bytes.length !== chunk.size) throw Error("未收到完整的原始压缩瓦片。");
  const actual = await sha256Bytes(bytes);
  signal.throwIfAborted();
  if (actual !== chunk.hash) throw Error("图层瓦片散列无法核对。");
  if (!sameRainHeaders(response.headers, scope)) throw Error("图层瓦片范围已过期。");
  return decodeRainTile(bytes);
}

export function currentRainFrame<T>(reading: { ticket: T; frame: RainFrame } | undefined, ticket: T | undefined,
  scope: RainScope | undefined, month: string, authorized: boolean) {
  if (!authorized || !reading || !ticket || reading.ticket !== ticket || !scope ||
      !sameRainScope(reading.frame.scope, scope) || reading.frame.month !== month ||
      !activeRainScope(scope, month, reading.frame.level) ||
      reading.frame.ids.length === 0 || reading.frame.tiles.size !== new Set(reading.frame.ids).size ||
      !reading.frame.ids.every(id => reading.frame.tiles.has(id))) return;
  return reading.frame;
}

export function rainValue(raw: number | undefined) { return raw === undefined || raw === 65535 ? null : raw / 100; }

export function rainPainter() {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  let previous: RainFrame | undefined;
  let previousCamera = "";
  const palette = Array.from({ length: 1501 }, (_, code) => {
    const color = rainColor(code / 100);
    return color.startsWith("#") ? [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16)) : color.match(/\d+/g)?.map(Number) ?? [];
  });
  function clear() {
    if (!previous) return;
    previous = undefined;
    previousCamera = "";
    canvas.width = canvas.height = 0;
  }
  function draw(target: CanvasRenderingContext2D, projection: GeoProjection, frame: RainFrame, width: number, height: number, cameraKey: string) {
    if (!context || !projection.invert || !frame.tiles.size) return;
    if (previous !== frame || previousCamera !== cameraKey) {
      const scale = Math.min(1, 330 / Math.max(width, height));
      const w = canvas.width = Math.max(1, Math.round(width * scale));
      const h = canvas.height = Math.max(1, Math.round(height * scale));
      const image = context.createImageData(w, h);
      const [cx, cy] = projection.translate();
      const r2 = projection.scale() ** 2;
      const factor = rainFactors[frame.level];
      const columns = rainGrid.columns / factor / rainTileSize;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const point: Coordinate = [(x + .5) * width / w, (y + .5) * height / h];
        if ((point[0] - cx) ** 2 + (point[1] - cy) ** 2 >= r2) continue;
        const location = projection.invert(point);
        if (!location) continue;
        const native = rainCell(location);
        const col = Math.floor(native.column / factor), row = Math.floor(native.row / factor);
        const id = Math.floor(row / rainTileSize) * columns + Math.floor(col / rainTileSize);
        const raw = frame.tiles.get(id)?.[row % rainTileSize * rainTileSize + col % rainTileSize];
        if (raw === undefined || raw === 65535) continue;
        const i = (y * w + x) * 4;
        const [r, g, b] = palette[Math.min(1500, raw)];
        image.data[i] = r; image.data[i + 1] = g; image.data[i + 2] = b; image.data[i + 3] = 255;
      }
      context.putImageData(image, 0, 0);
      previous = frame;
      previousCamera = cameraKey;
    }
    target.save();
    target.imageSmoothingEnabled = false;
    target.drawImage(canvas, 0, 0, width, height);
    target.restore();
  }
  return { draw, clear };
}
