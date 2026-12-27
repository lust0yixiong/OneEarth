import {serviceCall} from "./service-access";
import { randomUUID } from "node:crypto";
import { paperId } from "../src/domain/paper-record";
import type { Coordinate } from "../src/domain/types";
import {
  paperProjectionPageLimit, paperProjectionQueryKind, paperProjectionResultKind,
  type PaperMapEntry, type PaperProjectionHead, type PaperProjectionQuery, type PaperProjectionResult, type SpatialGrantQuery,
} from "./paper-projection-contract";
import {
  samePaperProjectionHead,
  type PaperProjectionSyncErrorCode, type PaperProjectionSyncErrorStage,
} from "./paper-projection-watermark";
import type { SpatialPaperEntry, SpatialPaperUpdate } from "./spatial-paper-store";

export type ProjectionQuery = (input: PaperProjectionQuery, signal: AbortSignal) => Promise<unknown>;
export type GrantQuery = (input: SpatialGrantQuery, signal: AbortSignal) => Promise<unknown>;
export class ProjectionDenied extends Error {}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const count = (value: unknown): value is number => number(value) && Number.isSafeInteger(value) && value >= 0;
type Area = NonNullable<PaperMapEntry["profile"]["area"]>;

function withinAxis(value: unknown, limit: 180 | 90): value is number {
  // Densified rectangle interpolation can overshoot an endpoint by two floating-point steps.
  const twoSteps = (limit === 180 ? 256 : 128) * Number.EPSILON;
  return number(value) && Math.abs(value) <= limit + twoSteps;
}
function point(value: unknown): value is Coordinate {
  return Array.isArray(value) && value.length === 2 && withinAxis(value[0], 180) && withinAxis(value[1], 90);
}
function polygon(value: unknown): value is Coordinate[][] {
  return Array.isArray(value) && value.length > 0 && value.every(ring => {
    if (!Array.isArray(ring) || ring.length < 4 || !ring.every(point)) return false;
    const first = ring[0], last = ring[ring.length - 1];
    // Check closure before rounding: clamping two endpoints must not repair an open ring.
    return first[0] === last[0] && first[1] === last[1];
  });
}
function area(value: unknown): value is Area {
  return object(value) &&
    (value.bbox === undefined || (Array.isArray(value.bbox) && value.bbox.length === 4 &&
      point(value.bbox.slice(0, 2)) && point(value.bbox.slice(2)))) &&
    (value.type === "Polygon" ? polygon(value.coordinates)
      : value.type === "MultiPolygon" && Array.isArray(value.coordinates) &&
        value.coordinates.length > 0 && value.coordinates.every(polygon));
}
function boundedPoint([longitude, latitude]: number[]): Coordinate {
  return [Math.max(-180, Math.min(180, longitude)), Math.max(-90, Math.min(90, latitude))];
}
function boundedArea(shape: Area): Area {
  const coordinates = (rings: number[][][]) => rings.map(ring => ring.map(boundedPoint));
  const bbox = shape.bbox ? {
    bbox: [...boundedPoint(shape.bbox.slice(0, 2)), ...boundedPoint(shape.bbox.slice(2))] as [number, number, number, number],
  } : {};
  return shape.type === "Polygon"
    ? { ...shape, ...bbox, coordinates: coordinates(shape.coordinates) }
    : { ...shape, ...bbox, coordinates: shape.coordinates.map(coordinates) };
}

function entry(value: unknown): SpatialPaperEntry {
  if (!object(value) || !text(value.id) || !paperId(value.id) || !text(value.dsKey) ||
      !text(value.title) || !text(value.type) || !text(value.source) || typeof value.published !== "boolean" ||
      !Array.isArray(value.points) || !value.points.every(point) || !object(value.profile))
    throw Error("Invalid paper coverage projection entry");
  const { profile } = value;
  const { role, spatial, coverage, areaBasis, extent, area: shape, years, utcWindow } = profile;
  if (typeof coverage !== "string" || (role !== "data" && role !== "index") ||
      (spatial !== "coverage" && spatial !== "nonspatial" && spatial !== "restricted") ||
      (areaBasis !== undefined && areaBasis !== "bounding-box" && areaBasis !== "geometry") ||
      (extent !== undefined && extent !== "world") || (shape !== undefined && !area(shape)) ||
      (years !== undefined && (!Array.isArray(years) || years.length !== 2 || !Number.isInteger(years[0]) ||
        !(years[1] === null || (Number.isInteger(years[1]) && years[1] >= years[0])))) ||
      (utcWindow !== undefined && (!Array.isArray(utcWindow) || utcWindow.length !== 2 ||
        !utcWindow.every(number) || utcWindow[0] >= utcWindow[1])))
    throw Error("Invalid paper coverage projection geometry or time");
  return {
    id: value.id, dsKey: value.dsKey, title: value.title, type: value.type, source: value.source,
    points: value.points.map(boundedPoint), published: value.published,
    ...(value.published && value.publicMap === true ? { publicMap: true } : {}),
    profile: { role, spatial, coverage, areaBasis, extent, area: shape === undefined ? undefined : boundedArea(shape), years, utcWindow } as PaperMapEntry["profile"],
  };
}

function head(value: Record<string, unknown>, operation: "head" | "page"): PaperProjectionHead {
  const { revision, generation, versionCount, publishedCount } = value;
  if (value.operation !== operation || !text(revision) || !text(generation) ||
      !count(versionCount) || !count(publishedCount) || publishedCount > versionCount)
    throw Error("Invalid paper coverage projection head");
  return { revision, generation, versionCount, publishedCount };
}

export class ProjectionBaseUnavailable extends Error {}
export class ProjectionGenerationChanged extends Error {}
export class ProjectionUninitialized extends Error {}

export class SpatialPaperSyncError extends Error {
  readonly code: PaperProjectionSyncErrorCode;
  readonly stage: PaperProjectionSyncErrorStage;
  readonly observedHead: PaperProjectionHead | null;

  constructor(
    message: string,
    code: PaperProjectionSyncErrorCode,
    stage: PaperProjectionSyncErrorStage,
    observedHead: PaperProjectionHead | null,
  ) {
    super(message);
    this.code = code;
    this.stage = stage;
    this.observedHead = observedHead;
  }
}

function hasA2aReason(error: Record<string, unknown>, reason: string): boolean {
  return error.status === "FAILED_PRECONDITION" &&
    Array.isArray(error.details) &&
    error.details.some(detail => object(detail) && detail.domain === "a2a-protocol.org" && detail.reason === reason);
}

const ordinaryOrigins=new WeakMap<ProjectionQuery,string>();
export function discoveryPaperProjection(
  origin = process.env.ONEEARTH_DISCOVERY_URL || "http://127.0.0.1:5275",
  fetcher: typeof fetch = fetch,
): ProjectionQuery {
  const query:ProjectionQuery=(input,signal)=>projectionMessage(origin,fetcher,input,signal);
  ordinaryOrigins.set(query,origin);
  return query;
}

export function discoverySpatialGrants(
  origin = process.env.ONEEARTH_DISCOVERY_URL || "http://127.0.0.1:5275",
  token = process.env.ONEEARTH_DISCOVERY_PROJECTION_TOKEN,
  mapToken = process.env.ONEEARTH_SPATIAL_MAP_TOKEN,
  fetcher: typeof fetch = fetch,
): GrantQuery {
  return async (input, signal) => {
    const url = new URL(origin);
    if (url.origin !== origin || url.protocol !== "http:" || url.hostname !== "127.0.0.1" || !url.port ||
        !token || token === mapToken || !/^[-A-Za-z0-9._~+/]{32,512}={0,2}$/u.test(token))
      throw Error("Independent discovery projection channel unavailable");
    return projectionMessage(origin, fetcher, input, signal, token);
  };
}

async function projectionMessage(origin:string, fetcher:typeof fetch, input:PaperProjectionQuery|SpatialGrantQuery,
  signal:AbortSignal, token?:string) {
    signal.throwIfAborted();
    if (("purpose" in input) !== !!token) throw Error("Invalid projection channel");
    const call=token?undefined:serviceCall(input.operation==="page"?"projection-page":
      process.env.ONEEARTH_ROLE==="spatial"?"projection-head":"catalogue-head",origin);
    const response = await fetcher(new URL("/message:send", origin), {
      method: "POST", redirect: "error", credentials:"omit", cache:"no-store",
      headers: { "A2A-Version": "1.0", "Content-Type": "application/a2a+json", Accept: "application/a2a+json",
        ...(call&&{Authorization:call.authorization}),
        ...("purpose" in input && {Authorization:"Bearer "+token, "X-OneEarth-Map-Purpose":input.purpose}) },
      body: JSON.stringify({ message: {
        messageId: randomUUID(), role: "ROLE_USER", parts: [{ data: { kind: paperProjectionQueryKind, input } }],
      } }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (token && (response.status===403 || response.status===409)) {
      await response.body?.cancel().catch(()=>{});
      if (response.status===403) throw new ProjectionDenied();
      throw new ProjectionGenerationChanged();
    }
    const media = response.headers.get("content-type")?.split(";")[0].trim();
    if (media !== "application/json" && media !== "application/a2a+json") throw Error("Invalid paper projection response media");
    const result: unknown = await response.json();
    if (!response.ok) {
      const error = object(result) && object(result.error) ? result.error : result;
      if (object(error) && hasA2aReason(error, "CATALOG_BASE_UNAVAILABLE"))
        throw new ProjectionBaseUnavailable("Discovery cannot provide a delta from the local generation");
      if (object(error) && hasA2aReason(error, "CATALOG_GENERATION_CHANGED"))
        throw new ProjectionGenerationChanged("Discovery paper catalog generation changed during pagination");
      if (response.status === 503 && object(error) && error.status === "UNAVAILABLE")
        throw new ProjectionUninitialized("Discovery paper catalog is unavailable or uninitialized");
      throw Error("Discovery paper projection failed (HTTP " + response.status + ")");
    }
    const message = object(result) ? result.message : undefined;
    if (response.status !== 200 || !object(result) || result.error !== undefined || result.task !== undefined ||
        !object(message) || message.role !== "ROLE_AGENT" || !text(message.messageId) || !text(message.contextId) ||
        message.taskId !== undefined || !Array.isArray(message.parts) || message.parts.length !== 1)
      throw Error("Paper projection must arrive as one direct A2A Message");
    const part: unknown = message.parts[0];
    if (!object(part) || !object(part.data) || part.data.kind !== paperProjectionResultKind)
      throw Error("Invalid A2A paper projection result");
    call?.check();
    return part.data.value;
}

async function readProjectionHead(query: ProjectionQuery, signal: AbortSignal): Promise<PaperProjectionHead> {
  signal.throwIfAborted();
  let reply: unknown;
  try {
    reply = await query({ operation: "head" }, signal);
    signal.throwIfAborted();
  } catch (error) {
    if (signal.aborted || error instanceof SpatialPaperSyncError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    const code: PaperProjectionSyncErrorCode = error instanceof ProjectionUninitialized
      ? "DISCOVERY_UNINITIALIZED" : "DISCOVERY_UNREACHABLE";
    throw new SpatialPaperSyncError(message, code, "head", null);
  }
  try {
    if (!object(reply)) throw Error("Invalid paper coverage projection head");
    return head(reply, "head");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new SpatialPaperSyncError(message, "PROJECTION_VALIDATION_FAILED", "head", null);
  }
}

export async function fetchSpatialPaperUpdate(
  query: ProjectionQuery,
  current: PaperProjectionHead | null,
  signal: AbortSignal,
  options?: { onHead?: (observed: PaperProjectionHead) => void; forceFull?: boolean },
): Promise<SpatialPaperUpdate | null> {
  const origin=ordinaryOrigins.get(query);
  // Pin the ordinary sync grant across all pages, the full-read fallback and the last head.
  if(origin){
    const permit=serviceCall("projection-head",origin);
    const issue=query;
    query=async(input,signal)=>{
      permit.check();signal.throwIfAborted();
      const result=await issue(input,signal);
      permit.check();signal.throwIfAborted();
      return result;
    };
  }
  const target=await readProjectionHead(query,signal);
  signal.throwIfAborted();
  if (current?.generation === target.generation) {
    if (!samePaperProjectionHead(current, target)) {
      throw new SpatialPaperSyncError(
        "Paper coverage projection changed under the same generation",
        "GENERATION_HEAD_MISMATCH",
        "head",
        null,
      );
    }
    if (!options?.forceFull) {
      options?.onHead?.(target);
      return null;
    }
  }
  options?.onHead?.(target);
  async function pages(baseGeneration?: string): Promise<SpatialPaperUpdate> {
    const entries: SpatialPaperEntry[] = [];
    let expectedDelta:number|undefined;
    const published = new Set<string>();
    let cursor = "";
    do {
      signal.throwIfAborted();
      let raw: unknown;
      try {
        raw = await query({
          operation: "page", generation: target.generation, cursor, limit: paperProjectionPageLimit,
          ...(baseGeneration === undefined ? {} : { baseGeneration }),
        }, signal);
      } catch (error) {
        if (signal.aborted || error instanceof ProjectionBaseUnavailable || error instanceof SpatialPaperSyncError) throw error;
        const message = error instanceof Error ? error.message : String(error);
        if (error instanceof ProjectionGenerationChanged) {
          throw new SpatialPaperSyncError(message, "CATALOG_GENERATION_CHANGED", "page", null);
        }
        throw new SpatialPaperSyncError(message, "PROJECTION_PAGE_FAILED", "page", target);
      }
      signal.throwIfAborted();
      try {
        if (!object(raw) || !samePaperProjectionHead(target, head(raw, "page")) || raw.baseGeneration !== baseGeneration ||
            !Array.isArray(raw.entries) || raw.entries.length > paperProjectionPageLimit)
          throw Error("Paper coverage projection pages do not describe the same generation");
        const page = raw as unknown as Extract<PaperProjectionResult, { operation: "page" }>;
        // A legacy sender cannot prove the completeness of a delta. Discard
        // the entire reply, including its cursor, and use the pinned full read.
        if (baseGeneration!==undefined && cursor==="" && page.deltaTotal===undefined)
          throw new ProjectionBaseUnavailable("Missing change count on the first delta page");
        if (page.deltaTotal!==undefined) {
          if (baseGeneration===undefined || !count(page.deltaTotal) || page.deltaTotal>target.versionCount ||
              (cursor!=="" && page.deltaTotal!==expectedDelta)) throw Error("Inconsistent paper projection delta count");
          expectedDelta=page.deltaTotal;
        }
        let last = cursor;
        for (const value of page.entries) {
          const row = entry(value);
          if (row.id <= last || (row.published && published.has(row.dsKey)))
            throw Error("Paper coverage projection has out-of-order or duplicate entries");
          if (row.published) published.add(row.dsKey);
          entries.push(row);
          last = row.id;
        }
        if (entries.length > target.versionCount || published.size > target.publishedCount ||
            (page.nextCursor !== null && (page.nextCursor !== last || last === cursor)))
          throw Error("Paper coverage projection pagination did not advance");
        cursor = page.nextCursor ?? "";
      } catch (error) {
        if (error instanceof SpatialPaperSyncError || error instanceof ProjectionBaseUnavailable) throw error;
        const message = error instanceof Error ? error.message : String(error);
        throw new SpatialPaperSyncError(message, "PROJECTION_VALIDATION_FAILED", "validate", target);
      }
    } while (cursor);
    if (baseGeneration!==undefined && (expectedDelta===undefined || entries.length!==expectedDelta))
      throw new SpatialPaperSyncError("Incomplete paper projection delta", "PROJECTION_VALIDATION_FAILED", "validate", target);
    if (baseGeneration === undefined && (entries.length !== target.versionCount || published.size !== target.publishedCount))
      throw new SpatialPaperSyncError("Full paper coverage projection is incomplete", "PROJECTION_VALIDATION_FAILED", "validate", target);
    signal.throwIfAborted();
    const latest=await readProjectionHead(query,signal);
    signal.throwIfAborted();
    if (!samePaperProjectionHead(target,latest))
      throw new SpatialPaperSyncError("Paper catalogue changed during transfer","CATALOG_GENERATION_CHANGED","page",null);
    return { ...target, entries, ...(baseGeneration === undefined ? {} : { baseGeneration }) };
  }
  try {
    return await pages(options?.forceFull ? undefined : current?.generation);
  } catch (error) {
    if (error instanceof ProjectionBaseUnavailable) {
      if (!current || options?.forceFull) throw new SpatialPaperSyncError(error.message, "CATALOG_BASE_UNAVAILABLE", "page", target);
      try {
        return await pages();
      } catch (fallbackError) {
        if (fallbackError instanceof ProjectionBaseUnavailable) {
          throw new SpatialPaperSyncError(fallbackError.message, "CATALOG_BASE_UNAVAILABLE", "page", target);
        }
        throw fallbackError;
      }
    }
    throw error;
  }
}
