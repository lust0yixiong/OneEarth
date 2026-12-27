import type { Coordinate } from "../src/domain/types";
import type { Point, Polygon, MultiPolygon } from "geojson";

export const observationMatchesPath = "/internal/spatial/observation-matches";
export const observationMatchesMaxBytes = 2_097_152;
export const observationMatchesMaxItems = 2000;
export const observationMatchesTimeoutMs = 5000;

export type ObservationFootprint = Point | Polygon | MultiPolygon;
export interface ObservationGridSpec {
  system: "h3" | "s2";
  n: number;
  key: string;
  label?: string;
}
export interface ObservationSpatialSelection {
  id: string;
  grid: ObservationGridSpec;
}
export interface ObservationSpatialQuery {
  point?: Coordinate;
  selection?: ObservationSpatialSelection;
}
export interface ObservationMatchCandidate {
  id: string;
  geometry: ObservationFootprint;
  observedAt?: string;
  satellite?: string;
}
export interface ObservationMatchRequest {
  version: string;
  query: ObservationSpatialQuery;
  candidates: ObservationMatchCandidate[];
}
export interface ObservationMatchResult {
  id: string;
  matched: boolean;
}
export interface ObservationMatchResponse {
  version: string;
  results: ObservationMatchResult[];
}

export type ObservationRequestValidation =
  | { ok: true; request: ObservationMatchRequest }
  | { ok: false; code: "bad_request" | "payload_too_large"; message: string };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const found = Object.keys(value);
  return found.length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
}
function boundedKeys(value: Record<string, unknown>, required: readonly string[], optional: readonly string[]): boolean {
  return required.every(key => Object.prototype.hasOwnProperty.call(value, key)) &&
    Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}
function validText(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max &&
    value.trim().length > 0 && !/[\u0000-\u001f\u007f]/u.test(value);
}
function validIdentity(value: unknown, max: number): value is string {
  return validText(value, max) && value === value.trim();
}
export function validObservationCoordinate(value: unknown): value is Coordinate {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [lon, lat] = value;
  return typeof lon === "number" && typeof lat === "number" &&
    Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
}

export function validFootprint(value: unknown): value is ObservationFootprint {
  if (!record(value)) return false;
  if (value.type === "Point") {
    return exactKeys(value, ["type", "coordinates"]) && validObservationCoordinate(value.coordinates);
  }
  if (value.type !== "Polygon" && value.type !== "MultiPolygon") return false;
  if (!exactKeys(value, ["type", "coordinates"])) return false;
  const rings = value.type === "Polygon" ? [value.coordinates] : value.coordinates;
  if (!Array.isArray(rings) || rings.length === 0 || rings.length > 64) return false;
  let vertices = 0;
  for (const polygon of rings) {
    if (!Array.isArray(polygon) || polygon.length === 0) return false;
    for (const ring of polygon) {
      if (!Array.isArray(ring) || ring.length < 4 || !ring.every(validObservationCoordinate)) return false;
      if (JSON.stringify(ring[0]) !== JSON.stringify(ring[ring.length - 1])) return false;
      if (new Set(ring.map(point => (point as number[]).join(","))).size < 3) return false;
      vertices += ring.length;
      if (vertices > 2048) return false;
    }
  }
  return true;
}

export function readObservationSpatialQuery(value: unknown): ObservationSpatialQuery | undefined {
  if (!record(value) || !boundedKeys(value, [], ["point", "selection"])) return;
  const query: ObservationSpatialQuery = {};
  let present = 0;
  if (Object.prototype.hasOwnProperty.call(value, "point")) {
    if (!validObservationCoordinate(value.point)) return;
    query.point = [value.point[0], value.point[1]];
    present++;
  }
  if (Object.prototype.hasOwnProperty.call(value, "selection")) {
    const selection = value.selection;
    if (!record(selection) || !exactKeys(selection, ["id", "grid"])) return;
    const selectionId = selection.id;
    if (!validIdentity(selectionId, 256)) return;
    const grid = selection.grid;
    if (!record(grid) || !boundedKeys(grid, ["system", "n", "key"], ["label"])) return;
    const system = grid.system;
    const n = grid.n;
    const key = grid.key;
    const label = grid.label;
    if ((system !== "h3" && system !== "s2") ||
        typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > 30 ||
        (label !== undefined && !validText(label, 160)) || !validText(key, 128)) return;
    query.selection = {
      id: selectionId,
      grid: { system, n, key, ...(label !== undefined ? { label } : {}) },
    };
    present++;
  }
  if (!present) return;
  return query;
}

export function readObservationMatchRequest(value: unknown): ObservationRequestValidation {
  if (!record(value) || !exactKeys(value, ["version", "query", "candidates"])) {
    return { ok: false, code: "bad_request", message: "请求格式无效。" };
  }
  const version = value.version;
  if (!validIdentity(version, 512)) {
    return { ok: false, code: "bad_request", message: "快照版本无效。" };
  }
  const query = readObservationSpatialQuery(value.query);
  if (!query) return { ok: false, code: "bad_request", message: "空间查询条件无效。" };
  if (!Array.isArray(value.candidates)) return { ok: false, code: "bad_request", message: "候选观测结构无效。" };
  if (value.candidates.length > observationMatchesMaxItems) {
    return { ok: false, code: "payload_too_large", message: "候选观测数量超过上限。" };
  }
  const seen = new Set<string>();
  const candidates: ObservationMatchCandidate[] = [];
  for (const raw of value.candidates) {
    if (!record(raw) || !boundedKeys(raw, ["id", "geometry"], ["observedAt", "satellite"])) {
      return { ok: false, code: "bad_request", message: "候选观测结构无效。" };
    }
    const id = raw.id;
    const geometry = raw.geometry;
    if (!validIdentity(id, 256) || seen.has(id) || !validFootprint(geometry)) {
      return { ok: false, code: "bad_request", message: "候选观测标识或几何无效。" };
    }
    const observedAt = raw.observedAt;
    const satellite = raw.satellite;
    if (observedAt !== undefined && !validText(observedAt, 64)) {
      return { ok: false, code: "bad_request", message: "候选观测时间无效。" };
    }
    if (satellite !== undefined && !validText(satellite, 160)) {
      return { ok: false, code: "bad_request", message: "候选观测卫星标识无效。" };
    }
    seen.add(id);
    candidates.push({
      id,
      geometry,
      ...(observedAt !== undefined ? { observedAt } : {}),
      ...(satellite !== undefined ? { satellite } : {}),
    });
  }
  return {
    ok: true,
    request: { version, query, candidates },
  };
}

export function validateObservationMatchResponse(
  value: unknown,
  request: ObservationMatchRequest,
): value is ObservationMatchResponse {
  if (!record(value) || !exactKeys(value, ["version", "results"]) ||
      value.version !== request.version || !Array.isArray(value.results) ||
      value.results.length !== request.candidates.length) return false;
  for (let index = 0; index < value.results.length; index++) {
    const entry = value.results[index];
    if (!record(entry) || !exactKeys(entry, ["id", "matched"]) ||
        entry.id !== request.candidates[index].id || typeof entry.matched !== "boolean") return false;
  }
  return true;
}
