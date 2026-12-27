import {serviceCall,ServiceDenied} from "./service-access";
import {
  observationMatchesMaxBytes,
  observationMatchesMaxItems,
  observationMatchesPath,
  observationMatchesTimeoutMs,
  readObservationMatchRequest,
  validateObservationMatchResponse,
  type ObservationMatchRequest,
  type ObservationMatchResponse,
} from "./spatial-observation-contract";

export type ObservationSpatialErrorCode =
  | "INVALID_ORIGIN"
  | "INVALID_REQUEST"
  | "TOO_MANY_CANDIDATES"
  | "REQUEST_TOO_LARGE"
  | "RESPONSE_TOO_LARGE"
  | "TIMEOUT"
  | "FORBIDDEN"
  | "UNAVAILABLE"
  | "VERSION_MISMATCH"
  | "INVALID_RESPONSE";

/** Payload-free client failure: raw geometries, candidates and server bodies are never included. */
export class ObservationSpatialError extends Error {
  constructor(readonly code: ObservationSpatialErrorCode, message: string) {
    super(message);
    this.name = "ObservationSpatialError";
  }
}

export interface ObservationSpatialClientOptions {
  origin?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export interface ObservationSpatialClient {
  match(request: ObservationMatchRequest, signal?: AbortSignal): Promise<ObservationMatchResponse>;
}

const defaultOrigin = "http://127.0.0.1:5276";

function fail(code: ObservationSpatialErrorCode, message: string): never {
  throw new ObservationSpatialError(code, message);
}

function loopbackOrigin(configured?: string): string {
  const raw = configured ?? process.env.ONEEARTH_SPATIAL_URL ?? defaultOrigin;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail("INVALID_ORIGIN", "空间匹配服务地址无效。");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    fail("INVALID_ORIGIN", "空间匹配服务仅允许回环基址。");
  }
  const host = url.hostname.toLowerCase();
  if (!["127.0.0.1", "localhost", "[::1]", "::1", "[::ffff:127.0.0.1]"].includes(host)) {
    fail("INVALID_ORIGIN", "空间匹配服务仅允许回环基址。");
  }
  if (url.pathname.replace(/\/+$/u, "") !== "") {
    fail("INVALID_ORIGIN", "空间匹配服务仅允许回环基址。");
  }
  return url.origin;
}

async function limitedBody(
  response: Response,
  timeoutSignal: AbortSignal,
  callerSignal?: AbortSignal,
): Promise<Uint8Array> {
  const declared = response.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/u.test(declared) || Number(declared) > observationMatchesMaxBytes) {
      await response.body?.cancel().catch(() => undefined);
      fail("RESPONSE_TOO_LARGE", "空间匹配服务响应超过 2 MiB 上限。");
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
      if (total > observationMatchesMaxBytes) {
        await reader.cancel().catch(() => undefined);
        fail("RESPONSE_TOO_LARGE", "空间匹配服务响应超过 2 MiB 上限。");
      }
      parts.push(value);
    }
  } catch (error) {
    if (error instanceof ObservationSpatialError) throw error;
    if (callerSignal?.aborted) throw error;
    if (timeoutSignal.aborted) fail("TIMEOUT", "空间匹配服务超时。");
    fail("UNAVAILABLE", "空间匹配服务响应读取失败。");
  }
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    buffer.set(part, offset);
    offset += part.byteLength;
  }
  return buffer;
}

/**
 * One bounded batch per query; exact request/response context and snapshot version matching.
 * There is no local geometry calculation, cache, partial adoption, or unfiltered fallback.
 */
export async function matchObservationCandidates(
  input: ObservationMatchRequest,
  options: ObservationSpatialClientOptions = {},
): Promise<ObservationMatchResponse> {
  const parsed = readObservationMatchRequest(input);
  if (!parsed.ok) {
    const rawCandidates = (input as { candidates?: unknown } | null | undefined)?.candidates;
    const tooMany = parsed.code === "payload_too_large" ||
      (Array.isArray(rawCandidates) && rawCandidates.length > observationMatchesMaxItems);
    fail(tooMany ? "TOO_MANY_CANDIDATES" : "INVALID_REQUEST", tooMany ? "候选观测数量超过上限。" : "空间匹配请求无效。");
  }
  const request = parsed.request;
  if (request.candidates.length === 0) return { version: request.version, results: [] };
  const base = loopbackOrigin(options.origin);
  let body = "";
  try {
    body = JSON.stringify(request);
  } catch {
    fail("INVALID_REQUEST", "空间匹配请求包含不可序列化内容。");
  }
  if (typeof body !== "string") fail("INVALID_REQUEST", "空间匹配请求无效。");
  if (Buffer.byteLength(body, "utf8") > observationMatchesMaxBytes) {
    fail("REQUEST_TOO_LARGE", "空间匹配请求超过 2 MiB 上限。");
  }
  const timeoutMs = options.timeoutMs ?? observationMatchesTimeoutMs;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) fail("INVALID_REQUEST", "空间匹配超时配置无效。");
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const deadline = options.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
  const fetcher = options.fetchImpl ?? fetch;
  let permit:ReturnType<typeof serviceCall>;
  let response: Response | undefined;
  try {
    permit=serviceCall("observation-matches",base,request.candidates.map(item=>item.id));
    response = await fetcher(new URL(base + observationMatchesPath), {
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
    if(error instanceof ServiceDenied&&error.status===403)fail("FORBIDDEN","观测匹配未获准。");
    if (error instanceof DOMException && error.name === "TimeoutError") {
      fail("TIMEOUT", "空间匹配服务超时。");
    }
    fail("UNAVAILABLE", "空间匹配服务暂不可用。");
  }
  if (!response) fail("UNAVAILABLE", "空间匹配服务暂不可用。");
  if (response.redirected) {
    await response.body?.cancel().catch(() => undefined);
    fail("UNAVAILABLE", "空间匹配服务返回重定向。");
  }
  if (response.status===403) {
    await response.body?.cancel().catch(()=>undefined);
    fail("FORBIDDEN","观测匹配未获准。");
  }
  if (response.status === 409) {
    await response.body?.cancel().catch(() => undefined);
    fail("VERSION_MISMATCH", "空间匹配快照版本不一致。");
  }
  if (response.status !== 200 || response.headers.get("x-oneearth-service") !== "spatial") {
    await response.body?.cancel().catch(() => undefined);
    if (response.status === 413) fail("REQUEST_TOO_LARGE", "空间匹配服务拒绝超限请求。");
    fail("UNAVAILABLE", "空间匹配服务暂不可用。");
  }
  const contentType = response.headers.get("content-type") ?? "";
  const [media, ...parameters] = contentType.split(";").map(part => part.trim().toLowerCase());
  const charset = parameters
    .map(part => part.replace(/^"/u, "").replace(/"$/u, ""))
    .find(part => part.startsWith("charset="))?.slice("charset=".length);
  if (media !== "application/json" || charset !== "utf-8") {
    await response.body?.cancel().catch(() => undefined);
    fail("INVALID_RESPONSE", "空间匹配服务响应头不合。");
  }
  const cacheControl = (response.headers.get("cache-control") ?? "")
    .split(",").map(part => part.trim().toLowerCase());
  if (!cacheControl.includes("no-store")) {
    await response.body?.cancel().catch(() => undefined);
    fail("INVALID_RESPONSE", "空间匹配服务响应禁止缓存头缺失。");
  }
  const encoding = response.headers.get("content-encoding");
  if (encoding && encoding.trim().toLowerCase() !== "identity") {
    await response.body?.cancel().catch(() => undefined);
    fail("INVALID_RESPONSE", "空间匹配服务响应编码无效。");
  }
  let text = "";
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await limitedBody(response, timeoutSignal, options.signal));
  } catch (error) {
    if (error instanceof ObservationSpatialError) throw error;
    fail("INVALID_RESPONSE", "空间匹配服务响应编码无效。");
  }
  let parsedResponse: unknown;
  try {
    parsedResponse = JSON.parse(text);
  } catch {
    fail("INVALID_RESPONSE", "空间匹配服务响应不是有效 JSON。");
  }
  if (!parsedResponse || typeof parsedResponse !== "object" || Array.isArray(parsedResponse)) {
    fail("INVALID_RESPONSE", "空间匹配服务响应结构无效。");
  }
  const responseVersion = (parsedResponse as { version?: unknown }).version;
  if (typeof responseVersion !== "string") {
    fail("INVALID_RESPONSE", "空间匹配服务响应版本缺失。");
  }
  if (responseVersion !== request.version) {
    fail("VERSION_MISMATCH", "空间匹配快照版本不一致。");
  }
  if (!validateObservationMatchResponse(parsedResponse, request)) {
    fail("INVALID_RESPONSE", "空间匹配服务响应结构或顺序无效。");
  }
  deadline.throwIfAborted();
  permit.check();
  return parsedResponse;
}

export function observationSpatialClient(options: ObservationSpatialClientOptions = {}): ObservationSpatialClient {
  return {
    match: (request, signal) => matchObservationCandidates(request, {
      ...options,
      ...(signal ? { signal } : {}),
    }),
  };
}
