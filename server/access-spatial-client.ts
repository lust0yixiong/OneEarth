import {validFitRequest, validSpaceFit, type FitRequest, type SpaceFit} from "../src/domain/spatial-fit";
import {serviceCall} from "./service-access";
import type {QueryHighlightInput} from "../src/domain/data-access";
import {runtimeRequestHeaders} from "./runtime-request";
import { createHash } from "node:crypto";

/** Runtime-only client for the spatial service batch mappability decision. */
export interface AccessSpatialMappabilityHead {
  generation: string;
  revision: string;
}

export interface AccessSpatialMappabilityItem {
  key: string;
  assetId: string;
  datasetId: string;
  hainaName?: string;
  footprint?: unknown;
}

export interface AccessSpatialMappabilityResult {
  space?:SpaceFit;
  key: string;
  mappable: boolean | null;
}

export interface AccessSpatialMappabilityResponse {
  head: AccessSpatialMappabilityHead;
  items: AccessSpatialMappabilityResult[];
}

export type AccessSpatialMappabilityErrorCode =
  | "INVALID_ORIGIN"
  | "INVALID_REQUEST"
  | "REQUEST_TOO_LARGE"
  | "RESPONSE_TOO_LARGE"
  | "FORBIDDEN"
  | "METHOD_NOT_ALLOWED"
  | "HEAD_MISMATCH"
  | "PUBLICATION_UNAVAILABLE"
  | "TIMEOUT"
  | "UNAVAILABLE"
  | "INVALID_RESPONSE";

/** Payload-free error: callers can classify failures without exposing item or response content. */
export class AccessSpatialMappabilityError extends Error {
  constructor(
    readonly code: AccessSpatialMappabilityErrorCode,
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = "AccessSpatialMappabilityError";
  }
}

export interface AccessSpatialMappabilityClientOptions {
  origin?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  negativeCache?: boolean;
  head?: AccessSpatialMappabilityHead;
}

export interface AccessSpatialMappabilityRequestOptions {
  fit?:FitRequest;
  head?: AccessSpatialMappabilityHead;
  signal?: AbortSignal;
}

export type AccessSpatialMappabilityResolver = (
  items: readonly AccessSpatialMappabilityItem[],
  signal?: AbortSignal,
  fit?:FitRequest,
) => Promise<AccessSpatialMappabilityResponse>;

export const accessSpatialMappabilityPath = "/internal/spatial/mappability";
export const accessSpatialMappabilityMaxItems = 256;
export const accessSpatialMappabilityMaxBytes = 2_097_152;
export const accessSpatialMappabilityTimeoutMs = 5_000;
const defaultOrigin = "http://127.0.0.1:5476";
const negativeBaseMs = 15_000;
const negativeCapMs = 60_000;
const negativeMaxEntries = 256;
const control = /[\u0000-\u001f\u007f]/u;

interface NegativeEntry {
  until: number;
  nextMs: number;
  code: AccessSpatialMappabilityErrorCode;
  message: string;
}

const negativeCache = new Map<string, NegativeEntry>();

function fail(code: AccessSpatialMappabilityErrorCode, message: string, retryAfterMs?: number): never {
  throw new AccessSpatialMappabilityError(code, message, retryAfterMs);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const found = Object.keys(value);
  return found.length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function loopbackOrigin(configured?: string): string {
  const raw = configured ?? process.env.ONEEARTH_SPATIAL_URL ?? defaultOrigin;
  if (typeof raw !== "string" || raw.length === 0 || raw.trim() !== raw || raw.endsWith("/")) {
    fail("INVALID_ORIGIN", "空间服务仅允许回环基址。");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail("INVALID_ORIGIN", "空间服务地址无效。");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    fail("INVALID_ORIGIN", "空间服务仅允许回环基址。");
  }
  // URL normalizes an empty path to "/"; only the exact origin without a slash is accepted.
  if (url.pathname !== "/" || raw !== url.origin) fail("INVALID_ORIGIN", "空间服务仅允许回环基址。");
  const host = url.hostname.toLowerCase();
  if (!["127.0.0.1", "localhost", "[::1]", "::1", "[::ffff:127.0.0.1]"].includes(host)) {
    fail("INVALID_ORIGIN", "空间服务仅允许回环基址。");
  }
  return url.origin;
}

function validHeadString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 2000 && !control.test(value);
}

function validHeadValue(value: unknown): value is AccessSpatialMappabilityHead {
  return isRecord(value) && exactKeys(value, ["generation", "revision"]) &&
    validHeadString(value.generation) && validHeadString(value.revision);
}

function sameHead(a: AccessSpatialMappabilityHead | undefined, b: AccessSpatialMappabilityHead): boolean {
  return !a || (a.generation === b.generation && a.revision === b.revision);
}

function normalizeItems(items: readonly AccessSpatialMappabilityItem[]): AccessSpatialMappabilityItem[] {
  if (!Array.isArray(items)) fail("INVALID_REQUEST", "空间可映射请求结构无效。");
  const seen = new Set<string>();
  return items.map(raw => {
    if (!isRecord(raw)) fail("INVALID_REQUEST", "空间可映射请求条目无效。");
    const { key, assetId, datasetId } = raw;
    if (typeof key !== "string" || key.length === 0 || key.length > 2000 || control.test(key) ||
        typeof assetId !== "string" || assetId.length === 0 || assetId.length > 512 ||
        typeof datasetId !== "string" || datasetId.length === 0 || datasetId.length > 1000) {
      fail("INVALID_REQUEST", "空间可映射请求条目无效。");
    }
    if(raw.hainaName!==undefined&&typeof raw.hainaName!=="string")fail("INVALID_REQUEST","海纳资料标识无效。");
    if (seen.has(key)) fail("INVALID_REQUEST", "空间可映射请求条目键重复。");
    seen.add(key);
    return { key, assetId, datasetId, hainaName: raw.hainaName, footprint: raw.footprint };
  });
}

function takeBatch(items: readonly AccessSpatialMappabilityItem[], cursor: number,
  head: AccessSpatialMappabilityHead | undefined): { batch: AccessSpatialMappabilityItem[]; next: number; body: string } {
  const batch: AccessSpatialMappabilityItem[] = [];
  const prefix = head
    ? `{"head":${JSON.stringify({ generation: head.generation, revision: head.revision })},"items":[`
    : `{"items":[`;
  let bytes = Buffer.byteLength(prefix, "utf8") + 2;
  let next = cursor;
  while (batch.length < accessSpatialMappabilityMaxItems && next < items.length) {
    const item = items[next];
    const encoded = JSON.stringify(item);
    const size = Buffer.byteLength(encoded, "utf8") + (batch.length ? 1 : 0);
    if (bytes + size > accessSpatialMappabilityMaxBytes) {
      if (!batch.length) fail("REQUEST_TOO_LARGE", "空间可映射请求超过大小限制。");
      break;
    }
    batch.push(item);
    bytes += size;
    next++;
  }
  return { batch, next, body: `${prefix}${batch.map(item => JSON.stringify(item)).join(",")}]}` };
}

async function limitedBody(response: Response): Promise<Uint8Array> {
  const declared = response.headers.get("content-length");
  if (declared !== null) {
    if (!/^\d+$/u.test(declared) || Number(declared) > accessSpatialMappabilityMaxBytes) {
      await response.body?.cancel().catch(() => undefined);
      fail("RESPONSE_TOO_LARGE", "空间可映射服务响应超过大小限制。");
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
      if (total > accessSpatialMappabilityMaxBytes) {
        await reader.cancel().catch(() => undefined);
        fail("RESPONSE_TOO_LARGE", "空间可映射服务响应超过大小限制。");
      }
      parts.push(value);
    }
  } catch (error) {
    if (error instanceof AccessSpatialMappabilityError) throw error;
    fail("UNAVAILABLE", "空间可映射服务响应读取失败。");
  }
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    buffer.set(part, offset);
    offset += part.byteLength;
  }
  return buffer;
}

function validJsonHeaders(response: Response): void {
  const contentType = response.headers.get("content-type") ?? "";
  const [media, ...parameters] = contentType.split(";").map(part => part.trim().toLowerCase());
  const charset = parameters
    .map(part => part.replace(/^"/u, "").replace(/"$/u, ""))
    .find(part => part.startsWith("charset="))?.slice("charset=".length);
  if (media !== "application/json" || charset !== "utf-8") {
    fail("INVALID_RESPONSE", "空间可映射服务响应类型无效。");
  }
  const cacheControl = (response.headers.get("cache-control") ?? "")
    .split(",").map(part => part.trim().toLowerCase());
  if (!cacheControl.includes("no-store")) {
    fail("INVALID_RESPONSE", "空间可映射服务响应缓存头无效。");
  }
  const encoding = response.headers.get("content-encoding");
  if (encoding && encoding.trim().toLowerCase() !== "identity") {
    fail("INVALID_RESPONSE", "空间可映射服务响应编码无效。");
  }
}

function parseResponse(text: string, expected: readonly AccessSpatialMappabilityItem[],
  expectedHead: AccessSpatialMappabilityHead | undefined, fit?:FitRequest): AccessSpatialMappabilityResponse {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    fail("INVALID_RESPONSE", "空间可映射服务响应不是有效 JSON。");
  }
  if (!isRecord(value) || !exactKeys(value, fit?["head","items","cellId","coverageRevision"]:["head", "items"]) || !validHeadValue(value.head) ||
      !Array.isArray(value.items) || value.items.length !== expected.length) {
    fail("INVALID_RESPONSE", "空间可映射服务响应结构无效。");
  }
  if (fit && (value.cellId!==fit.selection.id || value.coverageRevision!==fit.coverageRevision))
    fail("HEAD_MISMATCH","选区或覆盖版本不一致。");
  if (!sameHead(expectedHead, value.head)) fail("HEAD_MISMATCH", "空间发布头已变化。");
  const items: AccessSpatialMappabilityResult[] = value.items.map((raw, index) => {
    if (!isRecord(raw) || !exactKeys(raw, fit?["key","mappable","space"]:["key", "mappable"]) ||
        typeof raw.key !== "string" || raw.key !== expected[index].key ||
        !(raw.mappable === true || raw.mappable === false || raw.mappable === null)) {
      fail("INVALID_RESPONSE", "空间可映射服务响应条目无效。");
    }
    if(fit){
      if(!validSpaceFit(raw.space))fail("INVALID_RESPONSE","选区回执无效。");
      return {key:raw.key,mappable:raw.mappable,space:raw.space};
    }
    return { key: raw.key, mappable: raw.mappable };
  });
  return { head: { generation: value.head.generation, revision: value.head.revision }, items };
}

function cacheable(error: AccessSpatialMappabilityError): boolean {
  return error.code === "HEAD_MISMATCH" || error.code === "PUBLICATION_UNAVAILABLE" ||
    error.code === "TIMEOUT" || error.code === "UNAVAILABLE" || error.code === "INVALID_RESPONSE" ||
    error.code === "RESPONSE_TOO_LARGE";
}

function rememberFailure(key: string, error: AccessSpatialMappabilityError): void {
  if (!cacheable(error)) return;
  const prior = negativeCache.get(key);
  const ttl = Math.min(negativeCapMs, Math.max(negativeBaseMs, prior?.nextMs ?? negativeBaseMs));
  negativeCache.delete(key);
  negativeCache.set(key, {
    until: Date.now() + ttl,
    nextMs: Math.min(negativeCapMs, ttl * 2),
    code: error.code,
    message: error.message,
  });
  while (negativeCache.size > negativeMaxEntries) {
    const oldest = negativeCache.keys().next().value;
    if (oldest === undefined) break;
    negativeCache.delete(oldest);
  }
}

function cachedFailure(key: string): AccessSpatialMappabilityError | undefined {
  const entry = negativeCache.get(key);
  if (!entry) return undefined;
  if (entry.until <= Date.now()) return undefined;
  return new AccessSpatialMappabilityError(entry.code, entry.message, entry.until - Date.now());
}

function requestHeaders(bodyLength: number): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "Content-Length": String(bodyLength),
  };
}

async function postBatch(origin: string, body: string, timeoutMs: number,
  fetchImpl: typeof fetch, signal: AbortSignal | undefined,
  expectedHead: AccessSpatialMappabilityHead | undefined,
  expected: readonly AccessSpatialMappabilityItem[],
  useNegativeCache: boolean, fit?:FitRequest): Promise<AccessSpatialMappabilityResponse> {
  const permit=serviceCall("mappability",origin,[...expected.flatMap(item=>[item.assetId,item.datasetId]),...(fit?[fit.selection.id]:[])]);
  const bodyHash = createHash("sha256").update(body).digest("hex");
  const key = JSON.stringify([
    origin,permit.revision,
    expectedHead ? [expectedHead.generation, expectedHead.revision] : null,
    bodyHash,
  ]);
  if (useNegativeCache) {
    const cached = cachedFailure(key);
    if (cached) throw cached;
  }
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new DOMException("The operation timed out.", "TimeoutError"));
  }, timeoutMs);
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  let response: Response;
  try {
    response = await fetchImpl(new URL(origin + accessSpatialMappabilityPath), {
      method: "POST",
      headers: {...requestHeaders(Buffer.byteLength(body, "utf8")),Authorization:permit.authorization},
      body,
      signal: controller.signal,
      redirect: "error",
      credentials: "omit",
    });
  } catch (error) {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
    if (signal?.aborted) throw error;
    const failure = timedOut || (controller.signal.reason instanceof DOMException && controller.signal.reason.name === "TimeoutError")
      ? new AccessSpatialMappabilityError("TIMEOUT", "空间可映射服务超时。")
      : new AccessSpatialMappabilityError("UNAVAILABLE", "空间可映射服务暂不可用。");
    if (useNegativeCache) rememberFailure(key, failure);
    throw failure;
  }
  try {
    if (response.redirected) {
      await response.body?.cancel().catch(() => undefined);
      throw new AccessSpatialMappabilityError("INVALID_RESPONSE", "空间可映射服务响应重定向无效。");
    }
    if (response.status !== 200 || response.headers.get("x-oneearth-service") !== "spatial") {
      await response.body?.cancel().catch(() => undefined);
      if (response.status === 400) throw new AccessSpatialMappabilityError("INVALID_REQUEST", "空间可映射请求格式无效。");
      if (response.status === 409) throw new AccessSpatialMappabilityError("HEAD_MISMATCH", "空间发布头已变化。");
      if (response.status === 503) throw new AccessSpatialMappabilityError("PUBLICATION_UNAVAILABLE", "空间发布头暂不可用。");
      if (response.status === 403) throw new AccessSpatialMappabilityError("FORBIDDEN", "空间可映射服务拒绝访问。");
      if (response.status === 405) throw new AccessSpatialMappabilityError("METHOD_NOT_ALLOWED", "空间可映射服务方法不允许。");
      if (response.status === 413) throw new AccessSpatialMappabilityError("REQUEST_TOO_LARGE", "空间可映射请求超过大小限制。");
      throw new AccessSpatialMappabilityError("UNAVAILABLE", "空间可映射服务返回非成功状态。");
    }
    validJsonHeaders(response);
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(await limitedBody(response));
    } catch (error) {
      if (error instanceof AccessSpatialMappabilityError) throw error;
      throw new AccessSpatialMappabilityError("INVALID_RESPONSE", "空间可映射服务响应编码无效。");
    }
    const parsed = parseResponse(text, expected, expectedHead,fit);
    permit.check();
    if (useNegativeCache) negativeCache.delete(key);
    return parsed;
  } catch (error) {
    await response.body?.cancel().catch(() => undefined);
    const failure = error instanceof AccessSpatialMappabilityError
      ? error
      : new AccessSpatialMappabilityError("UNAVAILABLE", "空间可映射服务暂不可用。");
    if (useNegativeCache) rememberFailure(key, failure);
    throw failure;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

export async function resolveAccessSpatialMappability(
  items: readonly AccessSpatialMappabilityItem[],
  options: AccessSpatialMappabilityClientOptions & AccessSpatialMappabilityRequestOptions = {},
): Promise<AccessSpatialMappabilityResponse> {
  const normalized = normalizeItems(items);
  const fit=options.fit;
  if(fit!==undefined && (!validFitRequest(fit)||normalized.length>60))fail("INVALID_REQUEST","选区核验参数无效。");
  const initialHead = options.head === undefined ? undefined : options.head;
  if (initialHead !== undefined && !validHeadValue(initialHead)) fail("INVALID_REQUEST", "空间可映射请求版本无效。");
  const origin = loopbackOrigin(options.origin);
  const timeoutMs = options.timeoutMs ?? accessSpatialMappabilityTimeoutMs;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) fail("INVALID_REQUEST", "空间可映射超时配置无效。");
  const fetchImpl = options.fetchImpl ?? fetch;
  const useNegativeCache = options.negativeCache !== false;
  let head = initialHead;
  let cursor = 0;
  let first = true;
  const permit=serviceCall("mappability",origin,[...normalized.flatMap(item=>[item.assetId,item.datasetId]),...(fit?[fit.selection.id]:[])]);
  const results: AccessSpatialMappabilityResult[] = [];
  while (first || cursor < normalized.length) {
    options.signal?.throwIfAborted();permit.check();
    const { batch, next, body:rawBody } = takeBatch(normalized, cursor, first ? initialHead : head);
    const body=fit?JSON.stringify({...JSON.parse(rawBody),fit:{selection:fit.selection,coverageRevision:fit.coverageRevision}}):rawBody;
    if (first) first = false;
    if (Buffer.byteLength(body, "utf8") > accessSpatialMappabilityMaxBytes) {
      fail("REQUEST_TOO_LARGE", "空间可映射请求超过大小限制。");
    }
    const response = await postBatch(origin, body, timeoutMs, fetchImpl, options.signal,
      cursor === 0 ? initialHead : head, batch, useNegativeCache,fit);
    if (cursor === 0) head = response.head;
    else if (head && !sameHead(head, response.head)) fail("HEAD_MISMATCH", "空间发布头已变化。");
    head = response.head;
    results.push(...response.items);
    cursor = next;
    if (cursor >= normalized.length) break;
  }
  if (!head) fail("INVALID_RESPONSE", "空间可映射服务响应缺少发布头。");
  options.signal?.throwIfAborted();permit.check();
  return { head, items: results };
}

export function createAccessSpatialMappabilityClient(
  options: AccessSpatialMappabilityClientOptions = {},
): AccessSpatialMappabilityResolver {
  return (items, signal, fit) => resolveAccessSpatialMappability(items, {
    fit,
    ...options,
    ...(signal ? { signal } : {}),
  });
}

export type HighlightItem={assetId:string;datasetId:string};
export type HighlightRead=(source:"paper"|"haina",scope:QueryHighlightInput,items:HighlightItem[],signal:AbortSignal)=>
 Promise<{matched:boolean;cells:string[];hainaRevision?:string;partial?:true}>;

/** No positive/negative result cache. Each read checks the supplied publication
 * and purpose, even for an empty source. Never attach browser credentials. */
export function queryHighlightReader(origin:string,token?:string,fetcher:typeof fetch=fetch):HighlightRead{
 return async(source,{head,coverageRevision,grid,cells,allowPartial},items,signal)=>{
  if(allowPartial!==undefined&&allowPartial!==true)fail("INVALID_REQUEST","检索高亮参数无效。");
  if(!token||!/^[-A-Za-z0-9._~+/]{32,512}={0,2}$/u.test(token)||
     !/^http:\/\/127\.0\.0\.1:[0-9]+$/u.test(origin))fail("FORBIDDEN","未核实检索高亮用途。");
  const url=loopbackOrigin(origin)+accessSpatialMappabilityPath;
  if(items.length>accessSpatialMappabilityMaxItems)fail("REQUEST_TOO_LARGE","超过单批上限。");
  const wire=JSON.stringify({operation:"query-highlight",source,head,coverageRevision,grid,cells,
   ...(allowPartial?{allowPartial}:{}),
   items:items.map(({assetId,datasetId})=>({assetId,datasetId}))});
  const size=Buffer.byteLength(wire);
  if(size>accessSpatialMappabilityMaxBytes)fail("REQUEST_TOO_LARGE","超过单批上限。");
  const reply=await fetcher(url,{method:"POST",credentials:"omit",redirect:"error",cache:"no-store",body:wire,
   signal:AbortSignal.any([signal,AbortSignal.timeout(accessSpatialMappabilityTimeoutMs)]),
   headers:{...requestHeaders(size),...runtimeRequestHeaders(),Authorization:"Bearer "+token,
    "X-OneEarth-Map-Purpose":"query-highlight","Accept-Encoding":"identity"}});
  try{
   if(reply.redirected||reply.headers.get("x-oneearth-service")!=="spatial")fail("INVALID_RESPONSE","时空回执身份不符。");
   if(reply.status===409||reply.status===410)fail("HEAD_MISMATCH","发布版本已变化。");
   if(reply.status===422||reply.status===403)fail("FORBIDDEN","用途或精度未获支持。");
   if(reply.status!==200)fail("UNAVAILABLE","检索高亮暂不可用。");
   validJsonHeaders(reply);
   const value:unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(await limitedBody(reply)));
   signal.throwIfAborted();
   const hainaRevision=reply.headers.get("x-oneearth-haina-revision");
   if(source==="haina"?(!hainaRevision||!/^[0-9a-f]{64}$/u.test(hainaRevision)):hainaRevision!==null)
    fail("INVALID_RESPONSE","高亮目录版本未核实。");
   let last=-1;
   const partial=isRecord(value)&&Object.hasOwn(value,"partial");
   if(!isRecord(value)||!exactKeys(value,["head","coverageRevision","matched","cells",...(partial?["partial"]:[])])||
     (partial&&(!allowPartial||value.partial!==true||!items.length||(items.length===1&&value.matched)))||
     !validHeadValue(value.head)||!sameHead(head,value.head)||value.coverageRevision!==coverageRevision||
     typeof value.matched!=="boolean"||!Array.isArray(value.cells)||new Set(value.cells).size!==value.cells.length||
     value.cells.some(cell=>{
      const pos=typeof cell==="string"?cells.indexOf(cell):-1;
      if(pos<=last)return true;
      last=pos;return false;
     })||
     (!value.matched&&value.cells.length>0)||(!items.length&&value.matched))fail("INVALID_RESPONSE","检索高亮回执不一致。");
   return {matched:value.matched,cells:value.cells,...(hainaRevision?{hainaRevision}:{}),...(partial?{partial:true as const}:{})};
  }finally{await reply.body?.cancel().catch(()=>{});}
 };
}
