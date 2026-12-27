import {serviceCall,ServiceDenied} from "./service-access";
import type { Coordinate, SourceProfile } from "../src/domain/types";

/** The normalization result owned by the spatial service (same shape as the former local helper). */
export interface NormalizedPaperSpace {
  points: Coordinate[];
  area?: SourceProfile["area"];
  coverage: string;
  world: boolean;
  broad: boolean;
}

export type PaperSpaceNormalizer = (
  spatials: readonly unknown[],
  signal?: AbortSignal,
) => Promise<NormalizedPaperSpace[]>;

export interface PaperSpaceNormalizeOptions {
  origin?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export type PaperSpaceNormalizeErrorCode =
  | "INVALID_ORIGIN"
  | "INVALID_REQUEST"
  | "TOO_MANY_ITEMS"
  | "REQUEST_TOO_LARGE"
  | "RESPONSE_TOO_LARGE"
  | "FORBIDDEN"
  | "UNAVAILABLE"
  | "TIMEOUT"
  | "INVALID_RESPONSE";

/** A payload-free error: callers can classify failures without logging raw source spatial fields. */
export class PaperSpaceNormalizeError extends Error {
  constructor(readonly code: PaperSpaceNormalizeErrorCode, message: string) {
    super(message);
    this.name = "PaperSpaceNormalizeError";
  }
}

export const paperSpaceNormalizePath = "/internal/paper/normalize";
export const paperSpaceNormalizeMaxBytes = 2_097_152;
export const paperSpaceNormalizeMaxItems = 4096;
const defaultOrigin = "http://127.0.0.1:5276";
const defaultTimeoutMs = 5_000;

function fail(code: PaperSpaceNormalizeErrorCode, message: string): never {
  throw new PaperSpaceNormalizeError(code, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function loopbackOrigin(configured?: string): string {
  const raw = configured ?? process.env.ONEEARTH_SPATIAL_URL ?? defaultOrigin;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail("INVALID_ORIGIN", "空间规范化服务地址无效。");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    fail("INVALID_ORIGIN", "空间规范化服务仅允许回环基址。");
  }
  const host = url.hostname.toLowerCase();
  if (!["127.0.0.1", "localhost", "[::1]", "::1", "[::ffff:127.0.0.1]"].includes(host)) {
    fail("INVALID_ORIGIN", "空间规范化服务仅允许回环基址。");
  }
  // Strip trailing slashes from the base before appending the fixed internal path.
  if (url.pathname.replace(/\/+$/u, "") !== "") {
    fail("INVALID_ORIGIN", "空间规范化服务仅允许回环基址。");
  }
  return url.origin;
}

async function limitedBody(response: Response): Promise<Uint8Array> {
  const declared = response.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/u.test(declared) || Number(declared) > paperSpaceNormalizeMaxBytes) {
      await response.body?.cancel().catch(() => undefined);
      fail("RESPONSE_TOO_LARGE", "空间规范化服务响应超过 2 MiB 上限。");
    }
  }
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > paperSpaceNormalizeMaxBytes) {
        await reader.cancel().catch(() => undefined);
        fail("RESPONSE_TOO_LARGE", "空间规范化服务响应超过 2 MiB 上限。");
      }
      parts.push(value);
    }
  } catch (error) {
    if (error instanceof PaperSpaceNormalizeError) throw error;
    fail("UNAVAILABLE", "空间规范化服务响应读取失败。");
  }
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    buffer.set(part, offset);
    offset += part.byteLength;
  }
  return buffer;
}

function validPosition(value: unknown): value is [number, number] {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const [lon, lat] = value;
  return typeof lon === "number" && typeof lat === "number" &&
    Number.isFinite(lon) && Number.isFinite(lat);
}

function validRing(value: unknown): value is number[][] {
  if (!Array.isArray(value) || value.length < 4 || !value.every(validPosition)) return false;
  const first = value[0] as number[];
  const last = value[value.length - 1] as number[];
  return first[0] === last[0] && first[1] === last[1];
}

function validPolygonCoordinates(value: unknown): value is number[][][] {
  return Array.isArray(value) && value.length > 0 && value.every(validRing);
}

function validMultiPolygonCoordinates(value: unknown): value is number[][][][] {
  return Array.isArray(value) && value.length > 0 && value.every(validPolygonCoordinates);
}

function validArea(value: unknown): value is NonNullable<SourceProfile["area"]> {
  if (!isRecord(value)) return false;
  if (!Object.keys(value).every(key => ["type", "coordinates", "bbox"].includes(key))) return false;
  if (value.bbox !== undefined) {
    if (!Array.isArray(value.bbox) || value.bbox.length !== 4 ||
        !value.bbox.every(entry => typeof entry === "number" && Number.isFinite(entry))) return false;
  }
  if (value.type === "Polygon") return validPolygonCoordinates(value.coordinates);
  if (value.type === "MultiPolygon") return validMultiPolygonCoordinates(value.coordinates);
  return false;
}

function validateItem(value: unknown, index: number): NormalizedPaperSpace {
  if (!isRecord(value)) fail("INVALID_RESPONSE", "空间规范化服务响应结构无效。");
  const allowed = ["points", "area", "coverage", "world", "broad"];
  if (!Object.keys(value).every(key => allowed.includes(key)) ||
      !["points", "coverage", "world", "broad"].every(key => Object.prototype.hasOwnProperty.call(value, key))) {
    fail("INVALID_RESPONSE", "空间规范化服务响应结构无效。");
  }
  const { points, coverage, world, broad } = value;
  if (!Array.isArray(points) || !points.every(validPosition) ||
      typeof coverage !== "string" || typeof world !== "boolean" || typeof broad !== "boolean") {
    fail("INVALID_RESPONSE", "空间规范化服务响应结构无效。");
  }
  const hasArea = Object.prototype.hasOwnProperty.call(value, "area");
  if (hasArea && !validArea(value.area)) {
    fail("INVALID_RESPONSE", "空间规范化服务响应范围几何无效。");
  }
  // Preserve service order; the validation above guarantees every entry is [lon,lat].
  return {
    points: points as Coordinate[],
    ...(hasArea ? { area: value.area as NonNullable<SourceProfile["area"]> } : {}),
    coverage,
    world,
    broad,
  };
}

/**
 * Normalize a whole snapshot batch through the spatial service's loopback endpoint.
 * There is no cache, no local geometry fallback and no partial adoption: any malformed,
 * oversized, redirected or non-2xx response rejects the complete batch.
 */
export async function normalizePaperSpaces(
  spatials: readonly unknown[],
  options: PaperSpaceNormalizeOptions = {},
): Promise<NormalizedPaperSpace[]> {
  if (!Array.isArray(spatials)) fail("INVALID_REQUEST", "空间规范化请求结构无效。");
  if (spatials.length > paperSpaceNormalizeMaxItems) {
    fail("TOO_MANY_ITEMS", "空间规范化批量超过 4096 项上限。");
  }
  if (spatials.length === 0) return [];
  const base = loopbackOrigin(options.origin);
  let body = "";
  try {
    body = JSON.stringify({
      items: spatials.map(spatial => ({ spatial: spatial === undefined ? null : spatial })),
    });
  } catch {
    fail("INVALID_REQUEST", "空间规范化请求包含不可序列化的原始空间字段。");
  }
  if (typeof body !== "string") fail("INVALID_REQUEST", "空间规范化请求结构无效。");
  if (Buffer.byteLength(body, "utf8") > paperSpaceNormalizeMaxBytes) {
    fail("REQUEST_TOO_LARGE", "空间规范化请求超过 2 MiB 上限。");
  }
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) fail("INVALID_REQUEST", "空间规范化超时配置无效。");
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const deadline = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
  const fetcher = options.fetchImpl ?? fetch;
  let permit:ReturnType<typeof serviceCall>;
  let response: Response | undefined;
  try {
    permit=serviceCall("normalize",base);
    response = await fetcher(new URL(base + paperSpaceNormalizePath), {
      method: "POST",
      headers: {
        "Authorization":permit.authorization,
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Accept-Encoding": "identity",
        "Cache-Control": "no-store",
        "Pragma": "no-cache",
      },
      body,
      signal: deadline,
      redirect: "error",
      credentials: "omit",
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if(error instanceof ServiceDenied&&error.status===403)fail("FORBIDDEN","空间规范化未获准。");
    if (error instanceof DOMException && error.name === "TimeoutError") {
      fail("TIMEOUT", "空间规范化服务超时。");
    }
    fail("UNAVAILABLE", "空间规范化服务暂不可用。");
  }
  if (!response) fail("UNAVAILABLE", "空间规范化服务暂不可用。");
  if (response.redirected || response.status !== 200) {
    await response.body?.cancel().catch(() => undefined);
    if(response.status===403)fail("FORBIDDEN","空间规范化未获准。");
    fail("UNAVAILABLE", "空间规范化服务返回非成功状态。");
  }
  const contentType = response.headers.get("content-type") ?? "";
  const [media, ...parameters] = contentType.split(";").map(part => part.trim().toLowerCase());
  const charset = parameters
    .map(part => part.replace(/^"/u, "").replace(/"$/u, ""))
    .find(part => part.startsWith("charset="))?.slice("charset=".length);
  if (media !== "application/json" || charset !== "utf-8" || response.headers.get("x-oneearth-service") !== "spatial") {
    await response.body?.cancel().catch(() => undefined);
    fail("INVALID_RESPONSE", "空间规范化服务响应头不合。");
  }
  const cacheControl = (response.headers.get("cache-control") ?? "")
    .split(",").map(part => part.trim().toLowerCase());
  if (!cacheControl.includes("no-store")) {
    await response.body?.cancel().catch(() => undefined);
    fail("INVALID_RESPONSE", "空间规范化服务响应禁止缓存头缺失。");
  }
  const encoding = response.headers.get("content-encoding");
  if (encoding && encoding.trim().toLowerCase() !== "identity") {
    await response.body?.cancel().catch(() => undefined);
    fail("INVALID_RESPONSE", "空间规范化服务响应编码无效。");
  }
  let text = "";
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await limitedBody(response));
  } catch (error) {
    if (error instanceof PaperSpaceNormalizeError) throw error;
    fail("INVALID_RESPONSE", "空间规范化服务响应编码无效。");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    fail("INVALID_RESPONSE", "空间规范化服务响应不是有效 JSON。");
  }
  if (!isRecord(parsed) || !Object.keys(parsed).every(key => key === "items") ||
      !Array.isArray(parsed.items) || parsed.items.length !== spatials.length) {
    fail("INVALID_RESPONSE", "空间规范化服务响应数量或结构无效。");
  }
  deadline.throwIfAborted();
  permit.check();
  return parsed.items.map(validateItem);
}

export function createPaperSpaceNormalizeClient(
  options: Omit<PaperSpaceNormalizeOptions, "signal"> = {},
): PaperSpaceNormalizer {
  return (spatials, signal) => normalizePaperSpaces(spatials, {
    ...options,
    ...(signal ? { signal } : {}),
  });
}
