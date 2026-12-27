import { coverageBatchKey, type CoverageBatch } from "../domain/coverage";
import { coverageStatus, readCoverageBody } from "../domain/coverage-freshness";
import { isBoundCoverageSummary, type CoverageAttachment, type CoverageSelection } from "../domain/coverage-attachment";
import { doiIdentifier, paperId } from "../domain/paper-record";
import { sameOriginRequest } from "../domain/same-origin-request";
import type { Filters, GridSpec } from "../domain/types";
import { intensityBand, validIntensitySlot, type IntensityCell, type IntensitySlot } from "./intensity";
export type { IntensityCell, IntensitySlot } from "./intensity";

type PaperHead = { generation: string; revision: string };
export type CoverageHead = { revision: string; doiHead?: PaperHead; current: boolean; notice: string };
export type GridRead = { ready: Set<string>; counts: Map<string, number>; doiCounts?: Map<string, number>; pending: number };
export type CellMaterials = {
  coverage: CoverageAttachment;
  products?: string[];
  references?: Map<string, string[]>;
  dois?: Map<string, string[]>;
  doiHead?: PaperHead;
  productIssue?: CellIssue;
  doiIssue?: CellIssue;
  requestIds: { scope?: string; products?: string; doi?: string };
};

export class CoverageChanged extends Error {
  constructor(readonly reason: "conflict" | "expired" = "conflict", readonly requestId?: string) {
    super(reason === "expired" ? "原覆盖范围已过期，请重取并重新确认选格。" : "覆盖版本发生冲突，请重取并重新确认选格。");
  }
}
type CellIssue = { kind: "conflict" | "expired" | "denied" | "unavailable" | "unknown" | "pending"; message: string };
class CellReadError extends Error {
  constructor(readonly kind: CellIssue["kind"], message: string, readonly requestId?: string) { super(message); }
}

export function isCoverageDenied(error: unknown) {
  return error instanceof CellReadError && error.kind === "denied";
}

const revisionId = /^[a-f0-9]{64}$/;
const scopeId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const nonnegative = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const sourceId = (value: unknown): value is string => typeof value === "string" && (paperId(value) || /^haina:\d+$/.test(value));

async function request(path: string, signal: AbortSignal, fetcher: typeof fetch, input?: unknown) {
  const response = await sameOriginRequest("/api/coverage/" + path, {
    cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
    ...(input === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }),
  }, fetcher);
  signal.throwIfAborted();
  const requestId = response.headers.get("X-OneEarth-Request-Id") || undefined;
  if (response.status === 409 || response.status === 410) throw new CoverageChanged(response.status === 410 ? "expired" : "conflict", requestId);
  if ([401, 403, 404].includes(response.status)) throw new CellReadError("denied", "当前工作区无法读取此覆盖。", requestId);
  if (response.status >= 500) throw new CellReadError("unavailable", "覆盖暂不可用。", requestId);
  if (response.status === 400 && path === "scopes" && isRecord(input) && isRecord(input.batch) &&
      Array.isArray(input.batch.ids) && !input.batch.ids.length)
    throw new CellReadError("unknown", "当前入口未接受空批次，请核对入口兼容性。已保留空限定。", requestId);
  const body = await readCoverageBody(response);
  signal.throwIfAborted();
  return { body, requestId };
}

function readHead(body: unknown): CoverageHead {
  if (!isRecord(body) || typeof body.revision !== "string" || !revisionId.test(body.revision)) throw Error("覆盖修订未知。");
  const { watermark, current, notice, freshness } = coverageStatus(body);
  const doiHead = freshness === "current" && watermark?.local;
  return { revision: body.revision, current, notice, ...(doiHead ? { doiHead: { generation: doiHead.generation, revision: doiHead.revision } } : {}) };
}

function sameHead(value: unknown, expected: PaperHead) {
  return isRecord(value) && value.generation === expected.generation && value.revision === expected.revision;
}

export function selectedCoverageState(expected: CoverageHead | undefined, current: CoverageHead | undefined) {
  if (!expected || !current) return "unknown";
  if (expected.revision !== current.revision ||
      (expected.doiHead && current.doiHead && !sameHead(current.doiHead, expected.doiHead))) return "changed";
  if (!expected.current || !current.current || !!expected.doiHead !== !!current.doiHead) return "unknown";
  return "current";
}

function counts(value: unknown, ready: ReadonlySet<string>): Map<string, number> | undefined {
  if (!Array.isArray(value)) return;
  const output = new Map<string, number>();
  for (const row of value) {
    if (!Array.isArray(row) || row.length !== 2 || !ready.has(row[0]) || output.has(row[0]) || !nonnegative(row[1]) || row[1] === 0) return;
    output.set(row[0], row[1]);
  }
  return output;
}

function readReady(body: unknown, head: CoverageHead, requested: string[]) {
  if (!isRecord(body) || body.revision !== head.revision) throw new CoverageChanged();
  const requestedSet = new Set(requested);
  if (!Array.isArray(body.ready) || body.ready.some(id => !requestedSet.has(id)) || !nonnegative(body.pending)) throw Error("网格覆盖回执无效。");
  if (body.watermark !== undefined && !coverageStatus(body).watermark) throw Error("网格覆盖回执的版本无法核对。");
  const ready = new Set<string>(body.ready);
  if (ready.size !== body.ready.length || body.pending !== requestedSet.size - ready.size) throw Error("网格就绪与等待数不一致。");
  return { body, ready, pending: body.pending };
}

function readDoiCounts(body: Record<string, unknown>, expected: PaperHead, ready: Set<string>) {
  const status = coverageStatus(body);
  if (status.freshness !== "current" || !sameHead(status.watermark?.local, expected)) throw new CoverageChanged();
  const doi = body.datasetDois;
  if (!isRecord(doi) || !isRecord(doi.head)) throw new CellReadError("unknown", "未返回同格 DOI 明细。");
  if (!sameHead(doi.head, expected)) throw new CoverageChanged();
  const doiCounts = counts(doi.cells, ready);
  if (!doiCounts) throw new CellReadError("unknown", "DOI 去重计数无法核对。");
  return { doi, doiCounts };
}

export function readGrid(input: unknown, head: CoverageHead, requested: string[], metric: "products" | "doi" = "products"): GridRead {
  const { body, ready, pending } = readReady(input, head, requested);
  if (metric === "doi") {
    if (!head.doiHead) throw new CellReadError("unknown", "当前发布头未核定 DOI。");
    return { ready, counts: new Map(), doiCounts: readDoiCounts(body, head.doiHead, ready).doiCounts, pending };
  }
  const products = counts(body.cells, ready);
  if (!products) throw Error("网格产品计数无效。");
  if (!head.current || !coverageStatus(body).current) for (const id of ready) if (!products.has(id)) ready.delete(id);
  return { ready, counts: products, pending };
}

function doiInput(head: CoverageHead, filters: Filters) {
  return head.doiHead && (!filters.source || filters.source === "paper") ? { includeDatasetDois: true, doiHead: head.doiHead } : {};
}

export function permitsIntensity(head: CoverageHead | undefined, grid: GridSpec | undefined, filters: Filters) {
  return !!head?.current && !!head.doiHead && grid?.system === "h3" && grid.n === 2 && grid.key === "h2" &&
    filters.need === -1 && !filters.type && !filters.source && !filters.place && !filters.period && !filters.utcWindow && !filters.depth && filters.maxDem === null;
}

function readIntensity(body: unknown, expected: CoverageHead & { doiHead: PaperHead }, filters: Filters, ids: string[], slot: IntensitySlot) {
  const { body: result, ready, pending } = readReady(body, expected, ids);
  const current = readHead(result);
  if (!sameHead(current.doiHead, expected.doiHead)) throw new CoverageChanged();
  const coverage = result.scope;
  const data = result.studyIntensity;
  if (!isRecord(coverage) || coverage.selection !== null || coverage.candidateCount !== null || coverage.candidateIdentity !== null ||
      coverage.metric !== "products" || !isRecord(coverage.filters) || !matchesFilters(coverage.filters as unknown as Filters, filters) ||
      !isRecord(data) || pending || ready.size !== ids.length || !Array.isArray(data.cells) || data.cells.length !== ids.length)
    throw new CellReadError("unknown", "研究热度的范围或格点尚未核实。");
  if (!sameHead(data.head, expected.doiHead) || data.year !== slot.year || data.singleYear !== slot.singleYear) throw new CoverageChanged();
  const values = new Map<string, IntensityCell>();
  for (const row of data.cells) {
    if (!Array.isArray(row) || row.length !== 3 || !ready.has(row[0]) || values.has(row[0]) ||
        typeof row[1] !== "number" || !Number.isInteger(row[2]) || intensityBand(row[1]) !== row[2])
      throw new CellReadError("unknown", "研究热度或原色带档位无法核实。");
    values.set(row[0], { value: row[1], band: row[2] });
  }
  return values;
}

export function coverageAccess(fetcher: typeof fetch = fetch) {
  type Binding = { id: string; identity: string | null };
  const scopes = new Map<string, Binding>();
  const head = async (signal: AbortSignal) => readHead((await request("revision", signal, fetcher)).body);
  async function scope(filters: Filters, expected: CoverageHead, signal: AbortSignal, batch: CoverageBatch | null, selection?: CoverageSelection) {
    const { body, requestId } = await request("scopes", signal, fetcher, { filters, revision: expected.revision, batch, ...(selection ? { selection } : {}) });
    if (body.revision !== expected.revision) throw new CoverageChanged();
    if (typeof body.id !== "string" || !scopeId.test(body.id)) throw Error("覆盖范围编号无效。");
    const identity = body.scope?.candidateIdentity ?? null;
    if (batch && (!isRecord(body.scope) || body.scope.candidateCount !== new Set(batch.ids).size ||
        typeof identity !== "string" || !revisionId.test(identity) || body.scope.metric !== (batch.metric ?? "products") ||
        body.scope.layer !== batch.layer || body.scope.caseId !== batch.caseId || !isRecord(body.scope.filters) ||
        !matchesFilters(body.scope.filters as unknown as Filters, filters) || (!selection && body.scope.selection !== null)))
      throw Error("时空服务未确认候选批次。");
    if (!batch && body.scope && (body.scope.candidateCount !== null || body.scope.candidateIdentity !== null))
      throw Error("时空服务未确认未限定范围。");
    return { body, requestId, identity };
  }
  async function viewScope(filters: Filters, expected: CoverageHead, signal: AbortSignal, batch: CoverageBatch | null = null) {
    const key = JSON.stringify([expected.revision, expected.doiHead, filters, coverageBatchKey(batch)]);
    const existing = scopes.get(key);
    if (existing) return existing;
    const { body, identity } = await scope(filters, expected, signal, batch);
    const binding = { id: body.id as string, identity };
    signal.throwIfAborted();
    if (scopes.size >= 4) scopes.delete(scopes.keys().next().value!);
    scopes.set(key, binding);
    return binding;
  }
  return {
    head,
    clear: () => scopes.clear(),
    async viewport(expected: CoverageHead, filters: Filters, grid: GridSpec, ids: string[], signal: AbortSignal, metric: "products" | "doi" = "products", batch: CoverageBatch | null = null) {
      const option = metric === "doi" ? doiInput(expected, filters) : {};
      if (metric === "doi" && !option.includeDatasetDois) return;
      if (!ids.length || ids.length > 512 || new Set(ids).size !== ids.length)
        throw new CellReadError("unknown", "覆盖请求需要 1 至 512 个不同网格。");
      const { id, identity } = await viewScope(filters, expected, signal, batch);
      const { body } = await request("cells", signal, fetcher, { id, revision: expected.revision, grid, cells: ids, ...option });
      if (batch && (body.scope?.candidateIdentity !== identity || body.scope.candidateCount !== new Set(batch.ids).size ||
          body.scope.metric !== (batch.metric ?? "products") || body.scope.selection !== null ||
          body.scope.caseId !== batch.caseId || body.scope.layer !== batch.layer ||
          !body.scope.filters || !matchesFilters(body.scope.filters, filters))) throw new CoverageChanged();
      const read = readGrid(body, expected, ids, metric);
      if (batch?.ids.length === 0 && (read.counts.size || read.doiCounts?.size)) throw Error("空批次返回了非空计数。");
      return read;
    },
    async intensity(expected: CoverageHead, filters: Filters, grid: GridSpec, ids: string[], slot: IntensitySlot, signal: AbortSignal) {
      const doiHead = expected.doiHead;
      if (!doiHead || !permitsIntensity(expected, grid, filters)) return;
      if (!validIntensitySlot(slot) ||
          !ids.length || ids.length > 512 || new Set(ids).size !== ids.length) throw new CellReadError("unknown", "研究热度的网格或年份无效。");
      const { id } = await viewScope(filters, expected, signal);
      const { body, requestId } = await request("cells", signal, fetcher, { id, revision: expected.revision, grid, cells: ids,
        doiHead, includeStudyIntensity: true, year: slot.year, singleYear: slot.singleYear });
      return { values: readIntensity(body, { ...expected, doiHead }, filters, ids, slot), requestId };
    },
    async materials(expected: CoverageHead, filters: Filters, selection: CoverageSelection, signal: AbortSignal, batch: CoverageBatch | null = null): Promise<CellMaterials> {
      if (!expected.current) throw Error("当前发布未核实，暂不可采用或读取格内来源。");
      const { body: issued, requestId: issuedRequestId } = await scope(filters, expected, signal, batch, selection);
      if (!readHead(issued).current || !isBoundCoverageSummary(issued.scope, selection.id, selection.grid.key) ||
          !matchesSelection(issued.scope.selection, selection) || (!batch && issued.scope.candidateCount !== null) ||
          !matchesFilters(issued.scope.filters, filters) || issued.scope.metric !== "products")
        throw Error("时空服务未确认原选格。");
      if (expected.doiHead && !sameHead(readHead(issued).doiHead, expected.doiHead)) throw new CoverageChanged();
      const coverage = { id: issued.id, revision: expected.revision, summary: issued.scope };
      const input = { id: issued.id, revision: expected.revision, grid: selection.grid, cells: [selection.id],
        requireSelection: true, includeProducts: true, includeReferences: true };
      const option = doiInput(expected, filters);
      const result: CellMaterials = { coverage, doiHead: option.doiHead, requestIds: { scope: issuedRequestId } };
      async function readDetail(metric: "products" | "doi") {
        if (metric === "doi" && !option.doiHead) {
          result.doiIssue = { kind: "unknown", message: "当前条件下无可核验的公开地图 DOI 发布头。" };
          return;
        }
        try {
          for (let attempt = 0; attempt < 12; attempt++) {
            const { body, requestId } = await request("cells", signal, fetcher, metric === "doi" ? { ...input, ...option } : input);
            result.requestIds[metric] = requestId;
            const status = readHead(body);
            if (!status.current || (expected.doiHead && !sameHead(status.doiHead, expected.doiHead))) throw new CoverageChanged();
            if (!isBoundCoverageSummary(body.scope, selection.id, selection.grid.key) || !matchesSelection(body.scope.selection, selection) ||
                !matchesFilters(body.scope.filters, issued.scope.filters) || body.scope.candidateCount !== issued.scope.candidateCount || body.scope.candidateIdentity !== issued.scope.candidateIdentity ||
                body.scope.metric !== issued.scope.metric || body.scope.caseId !== issued.scope.caseId || body.scope.layer !== issued.scope.layer)
              throw new CellReadError("unknown", "时空服务未确认原选格范围回执。");
            const { ready } = readReady(body, expected, input.cells);
            if (!ready.has(selection.id)) { await wait(160, signal); continue; }
            if (metric === "doi") {
              const { doi, doiCounts } = readDoiCounts(body, option.doiHead!, ready);
              const members = readMembers(doi.members, selection.id, doiCounts.get(selection.id) ?? 0, true);
              if (batch?.ids.length === 0 && members.length) throw Error("空批次返回了 DOI。");
              result.dois = readReferences(doi.references, selection.id, members, true);
            } else {
              const products = counts(body.cells, ready);
              if (!products) throw new CellReadError("unknown", "格内产品计数无效。");
              const members = readMembers(body.members, selection.id, products.get(selection.id) ?? 0, false);
              const references = readReferences(body.references, selection.id, members, false);
              if (batch?.ids.length === 0 && members.length) throw Error("空批次返回了成员。");
              result.products = members;
              result.references = references;
            }
            return;
          }
          throw new CellReadError("pending", "原格仍在计算，请稍后重读。");
        } catch (error) {
          signal.throwIfAborted();
          if (error instanceof CoverageChanged || error instanceof CellReadError) result.requestIds[metric] = error.requestId ?? result.requestIds[metric];
          const issue: CellIssue = {
            kind: error instanceof CoverageChanged ? error.reason : error instanceof CellReadError ? error.kind : "unknown",
            message: error instanceof Error ? error.message : "覆盖未知。",
          };
          if (metric === "doi") result.doiIssue = issue;
          else result.productIssue = issue;
        }
      }
      await Promise.all([readDetail("products"), readDetail("doi")]);
      signal.throwIfAborted();
      return result;
    },
  };
}

function rows(value: unknown, cell: string): unknown[] | undefined {
  return Array.isArray(value) && value.length === 1 && value[0]?.[0] === cell && Array.isArray(value[0]?.[1]) ? value[0][1] : undefined;
}

function readMembers(value: unknown, cell: string, count: number, doi: boolean): string[] {
  const data = rows(value, cell);
  if (!data?.every((item): item is string => typeof item === "string" && !!item && (!doi || doiIdentifier(item) === item)) ||
      data.length !== count || new Set(data).size !== count) throw new CellReadError("unknown", "原格成员与计数无法核对。");
  return data;
}

function readReferences(value: unknown, cell: string, members: string[], doi: boolean) {
  const data = rows(value, cell);
  if (!data) throw new CellReadError("unknown", "原格缺少明确的来源行。");
  const result = new Map<string, string[]>();
  const ids = new Set<string>();
  const remaining = new Set(members);
  for (const row of data) {
    if (!Array.isArray(row) || row.length !== 2 || !remaining.delete(row[0]) || !Array.isArray(row[1]) ||
        row[1].some(id => typeof id !== "string" || !id)) throw new CellReadError("unknown", "原格来源与成员无法核对。");
    if (doi) {
      if (!row[1].length) throw new CellReadError("unknown", "公开地图来源身份无法核对。");
      for (const id of row[1]) {
        if (!paperId(id) || ids.has(id)) throw new CellReadError("unknown", "公开地图来源身份无法核对。");
        ids.add(id);
      }
    }
    result.set(row[0], row[1].filter(sourceId));
  }
  if (remaining.size) throw new CellReadError("unknown", "原格缺少部分成员的来源行。");
  return result;
}

function matchesSelection(left: CoverageSelection, right: CoverageSelection) {
  return left.id === right.id && left.grid.system === right.grid.system && left.grid.key === right.grid.key &&
    left.grid.n === right.grid.n && left.grid.label === right.grid.label && left.point[0] === right.point[0] && left.point[1] === right.point[1];
}

function matchesFilters(left: Filters, right: Filters) {
  return left.need === right.need && left.type === right.type && left.source === right.source && left.place === right.place &&
    left.maxDem === right.maxDem && ["period", "utcWindow", "depth"].every(key => {
      const field = key as "period" | "utcWindow" | "depth";
      return JSON.stringify(left[field] ?? null) === JSON.stringify(right[field] ?? null);
    });
}

export function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
}
