import { getResolution, isValidCell } from "h3-js";
import type { AccessPage, AccessQuery, QueryHighlight, QueryHighlightInput } from "../domain/data-access";
import { highlightQueryIntent, type DiscoveryPartition } from "./discovery-query";

export type HighlightScope = Omit<QueryHighlightInput, "queryId" | "domain"> & {
  surface: string;
  subject: string;
  workspace: string;
  purpose: string;
  catalogueRevision: number;
  catalogueKey: string;
  partition: DiscoveryPartition;
  query: Omit<AccessQuery, "highlight">;
};

type Ready = Extract<QueryHighlight, { state: "ready" }>;
type HighlightState =
  | Pick<Ready, "state" | "queryId" | "hits" | "partial">
  | { state: "unknown" | "pending" | "unavailable" | "unsupported" | "expired" | "denied" };
export type HighlightReply = { status: number; catalogueRevision?: unknown; catalogueKey?: string; highlight?: unknown };
export type HighlightTicket = Readonly<{ sequence: number; signal: AbortSignal; request: QueryHighlightInput; query: Omit<AccessQuery, "highlight"> }>;

const unknown = { state: "unknown" } as const;
const queryIdPattern = /^[a-f0-9]{64}$/u;
const maxCells = 512;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function only(value: Record<string, unknown>, allowed: readonly string[]) {
  return Object.keys(value).every(key => allowed.includes(key));
}

function opaque(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.trim() === value && !/[\u0000-\u001f\u007f]/u.test(value);
}

function canonical(value: unknown) {
  return JSON.stringify(value, (_key, item: unknown) => record(item)
    ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
    : item);
}

export function highlightCatalogueKey(page: AccessPage) {
  return JSON.stringify([page.catalogues?.paper, page.catalogues?.haina].map(source => [source?.state ?? null, source?.revision ?? null]));
}

function binding(scope: HighlightScope) {
  const { surface, subject, workspace, purpose, catalogueRevision, catalogueKey, head, coverageRevision, grid, cells, partition } = scope;
  const intent = highlightQueryIntent(scope.query, partition);
  if (!intent || (scope.allowPartial !== undefined && scope.allowPartial !== true) ||
      ![surface, subject, workspace, purpose, catalogueKey, head.generation, head.revision, coverageRevision].every(opaque) ||
      !Number.isSafeInteger(catalogueRevision) || catalogueRevision < 0 || grid.system !== "h3" || grid.n !== 2 || grid.key !== "h2" ||
      cells.length < 1 || cells.length > maxCells || new Set(cells).size !== cells.length ||
      cells.some(cell => !/^[0-9a-f]{15}$/u.test(cell) || !isValidCell(cell) || getResolution(cell) !== grid.n)) return;

  const { page, limit, ...conditions } = intent.query;
  const request: QueryHighlightInput = {
    grid: { system: grid.system, key: grid.key, n: grid.n },
    cells: [...cells],
    ...(scope.allowPartial && { allowPartial: true as const }),
    coverageRevision,
    head: { generation: head.generation, revision: head.revision }, domain: intent.domain,
  };
  const authorizationKey = canonical([surface, subject, workspace, purpose, catalogueRevision, catalogueKey, partition, intent.domain, conditions,
    request.grid, coverageRevision, request.head, request.allowPartial]);
  return { authorizationKey, requestKey: canonical([authorizationKey, page, limit, [...cells].sort()]), request, query: intent.query };
}

function readReply(reply: HighlightReply, request: QueryHighlightInput, scope: HighlightScope): HighlightState {
  if (!Number.isInteger(reply.status)) return unknown;
  if (reply.status === 401 || reply.status === 403) return { state: "denied" };
  if (reply.status === 409 || reply.status === 410) return { state: "expired" };
  if (reply.status !== 200) return { state: "unavailable" };
  if (reply.highlight === undefined) return { state: "unsupported" };
  if (!record(reply.highlight)) return unknown;
  const { state, queryId, head, coverageRevision, grid, hits, partial } = reply.highlight;
  if (state === "unavailable" || state === "unsupported" || state === "expired")
    return only(reply.highlight, ["state"]) ? { state } : unknown;
  if (state !== "ready" || typeof queryId !== "string" || !queryIdPattern.test(queryId) ||
      !record(head) || !record(grid) || !Array.isArray(hits) ||
      !only(reply.highlight, ["state", "queryId", "head", "coverageRevision", "grid", "hits", "partial"]) ||
      (partial !== undefined && (partial !== true || request.allowPartial !== true)) ||
      !only(head, ["generation", "revision"]) || !only(grid, ["system", "key", "n", "label"]) ||
      (grid.label !== undefined && grid.label !== "H3 R2")) return unknown;
  if (!Number.isSafeInteger(reply.catalogueRevision) ||
      ![reply.catalogueKey, head.generation, head.revision, coverageRevision, grid.system, grid.key].every(opaque) ||
      !Number.isInteger(grid.n)) return unknown;
  if (reply.catalogueRevision !== scope.catalogueRevision || reply.catalogueKey !== scope.catalogueKey ||
      head.generation !== request.head.generation || head.revision !== request.head.revision ||
      coverageRevision !== request.coverageRevision || grid.system !== request.grid.system ||
      grid.key !== request.grid.key || grid.n !== request.grid.n ||
      (request.queryId !== undefined && queryId !== request.queryId)) return { state: "expired" };
  const visible = new Set(request.cells);
  if (hits.length > visible.size || new Set(hits).size !== hits.length ||
      !hits.every((hit): hit is string => typeof hit === "string" && visible.has(hit))) return unknown;
  return { state, queryId, hits: [...hits], ...(partial && { partial: true as const }) };
}

export function createSearchHighlight() {
  let sequence = 0;
  let active: { requestKey: string; controller: AbortController; ticket: HighlightTicket } | undefined;
  let token: { authorizationKey: string; queryId: string } | undefined;
  let result: HighlightState = unknown;
  let refreshRequired = false;

  function cancel(ticket?: HighlightTicket) {
    if (ticket && active?.ticket !== ticket) return;
    active?.controller.abort();
    active = undefined;
    result = unknown;
  }

  function invalidate() {
    cancel();
    token = undefined;
    refreshRequired = false;
  }

  function begin(scope: HighlightScope, headsRefreshed = false): HighlightTicket | undefined {
    cancel();
    const next = binding(scope);
    if (!next) { token = undefined; return; }
    if (token?.authorizationKey !== next.authorizationKey) token = undefined;
    if (refreshRequired && !headsRefreshed) return;
    refreshRequired = false;
    const controller = new AbortController();
    const request = token ? { ...next.request, queryId: token.queryId } : next.request;
    const ticket = Object.freeze({ sequence: ++sequence, signal: controller.signal, request, query: structuredClone(next.query) });
    active = { requestKey: next.requestKey, controller, ticket };
    result = { state: "pending" };
    return ticket;
  }

  return {
    begin,
    cancel,
    invalidate,
    receive(ticket: HighlightTicket, scope: HighlightScope, reply: HighlightReply) {
      if (active?.ticket !== ticket || ticket.signal.aborted || result.state !== "pending") return;
      const current = binding(scope);
      if (!current || active.requestKey !== current.requestKey) { invalidate(); return; }
      result = readReply(reply, ticket.request, scope);
      token = result.state === "ready" ? { authorizationKey: current.authorizationKey, queryId: result.queryId } : undefined;
      if (result.state === "expired") refreshRequired = true;
    },
    snapshot: () => result,
  };
}

export async function searchVisibleHits(scope: HighlightScope, signal: AbortSignal,
  load: (ticket: HighlightTicket) => Promise<HighlightReply>,
  model = createSearchHighlight(), headsRefreshed = false,
): Promise<Exclude<HighlightState, { state: "ready" }> | { state: "ready"; hits: readonly string[]; partial?: true }> {
  if (!scope.cells.length || new Set(scope.cells).size !== scope.cells.length) { model.invalidate(); return unknown; }
  const hits: string[] = [];
  // A partial match describes the source data, never a failed viewport batch.
  let partial = false;
  let ticket: HighlightTicket | undefined;
  const cancel = () => { if (ticket) model.cancel(ticket); };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    for (let offset = 0; offset < scope.cells.length; offset += maxCells) {
      signal.throwIfAborted();
      const batch = { ...scope, cells: scope.cells.slice(offset, offset + maxCells) };
      ticket = model.begin(batch, offset === 0 && headsRefreshed);
      if (!ticket) return unknown;
      const response = await load(ticket).catch(() => ({ status: 503 }));
      signal.throwIfAborted();
      if (ticket.signal.aborted) return unknown;
      model.receive(ticket, batch, response);
      const result = model.snapshot();
      if (result.state !== "ready") return result;
      partial ||= result.partial === true;
      hits.push(...result.hits);
    }
    return { state: "ready", hits, ...(partial && { partial: true as const }) };
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}
