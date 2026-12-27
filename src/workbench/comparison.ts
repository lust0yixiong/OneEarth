import { cellToLatLng } from "h3-js";
import { ComparisonError, readComparison, searchComparison } from "../domain/comparison-client";
import type { AccessQuery } from "../domain/data-access";
import type { CoverageSelection } from "../domain/coverage-attachment";
import { gridSpec } from "../domain/grid-input";
import { randomId } from "../domain/id";
import type { ComparisonList, ComparisonRelation, ComparisonRequest, ComparisonScope, ComparisonView } from "../domain/research-object";
import type { Filters } from "../domain/types";
import { newWorkspaceOperationAccessKey } from "../domain/workspace-discovery-client";
import type { CoverageHead } from "./coverage";

export type { ComparisonEndpoint, ComparisonView } from "../domain/research-object";
export type ComparisonOffer = Extract<ComparisonList, { state: "ready" }>;
export type ComparisonQuery = { conversationId: string; key: string };
export type ComparisonEntry = { query: ComparisonQuery; offer: ComparisonOffer; relation: ComparisonRelation; filters: Filters };
type Action = ComparisonRequest & { expected: {
  mode: ComparisonView["mode"];
  relationVersion: string;
  expiresAt: string;
  scope?: Pick<ComparisonScope, "scopeId" | "version">;
  memberIds?: ReturnType<typeof pairOf>;
} };
type Outcome = ComparisonView | { state: "unknown" | "unavailable" | "denied" | "expired" | "conflict" | "invalid" | "missing" };

export function comparisonQuery(conversationId: string): ComparisonQuery {
  return { conversationId, key: newWorkspaceOperationAccessKey() };
}

export function currentComparison(scope: ComparisonScope, head: CoverageHead | undefined, now = Date.now()) {
  const paper = head?.doiHead;
  return Date.parse(scope.expiresAt) > now && !!head?.current && scope.coverageRevision === head.revision &&
    scope.head.generation === paper?.generation && scope.head.revision === paper.revision;
}

export function sameComparisonScope(a: ComparisonScope, b: ComparisonScope) {
  return a.scopeId === b.scopeId && a.version === b.version && a.coverageRevision === b.coverageRevision &&
    a.head.generation === b.head.generation && a.head.revision === b.head.revision;
}

export async function lookupComparisonList(query: AccessQuery, context: ComparisonQuery, signal: AbortSignal,
  pagination?: ComparisonOffer, fetcher?: typeof fetch) {
  const result = await searchComparison({ ...query, comparison: { conversationId: context.conversationId,
    ...(pagination?.nextCursor && { cursor: pagination.nextCursor }) } }, context.key, signal, fetcher);
  const offer = result.comparison;
  if (pagination && offer?.state === "ready" && !sameComparisonScope(pagination, offer))
    return { ...result, comparison: { state: "expired" as const } };
  return result;
}

/** The center positions the authorized H3 cell and is not the study's location. */
export function comparisonCell(id: string): CoverageSelection {
  const [lat, lon] = cellToLatLng(id);
  return { id, grid: gridSpec("h3", 2), point: [lon, lat] };
}

function pairOf(view: ComparisonView): [string, string] {
  return [view.endpoints[0].memberId, view.endpoints[1].memberId];
}

export function matchesComparisonView(view: ComparisonView, entry: ComparisonEntry, action: Action) {
  const expected = action.expected;
  return view.mode === expected.mode && view.relationId === action.relationId &&
    view.relationVersion === expected.relationVersion && view.receipt.actionId === action.actionId &&
    view.coverageRevision === entry.offer.coverageRevision &&
    view.head.generation === entry.offer.head.generation && view.head.revision === entry.offer.head.revision &&
    (!expected.scope || (view.scopeId === expected.scope.scopeId && view.version === expected.scope.version)) &&
    (!expected.memberIds || view.endpoints.every((endpoint, index) => endpoint.memberId === expected.memberIds?.[index]));
}

export function createComparisonAction(entry: ComparisonEntry, kind: Action["kind"], scope?: ComparisonView,
  initial?: ComparisonView, cursor?: string): Action {
  if (kind === "read" && !scope) throw Error("The read requires a current comparison view.");
  if (cursor !== undefined && (kind !== "read" || !cursor || cursor !== scope?.nextCursor))
    throw Error("The cursor was not issued for the current comparison view.");
  const readPair = kind === "read" && scope && cursor === undefined ? pairOf(scope) : undefined;
  const original = kind === "return" ? initial : undefined;
  const originalPair = original ? pairOf(original) : entry.relation.memberIds;
  return { actionId: randomId(), kind, scopeId: scope?.scopeId ?? entry.offer.scopeId,
    relationId: entry.relation.relationId, version: scope?.version ?? entry.offer.version,
    ...(kind === "open" && { memberIds: entry.relation.memberIds }),
    ...(cursor && { cursor }),
    ...(readPair && { memberIds: readPair }),
    expected: {
      mode: kind === "expand" ? "expanded" : kind === "read" ? scope?.mode ?? "entry" : "entry",
      relationVersion: original?.relationVersion ?? scope?.relationVersion ?? entry.relation.relationVersion,
      expiresAt: scope?.expiresAt ?? entry.offer.expiresAt,
      scope: kind === "read" ? scope : original,
      memberIds: kind === "open" || kind === "return" ? originalPair : readPair,
    },
  };
}
export type ComparisonAction = ReturnType<typeof createComparisonAction>;

export function rereadComparisonAction(action: Action): ComparisonRequest {
  const { actionId, scopeId, relationId, version } = action;
  return { actionId, scopeId, relationId, version, kind: "read" };
}

export async function requestComparison(entry: ComparisonEntry, action: Action, read: boolean, signal: AbortSignal,
  fetcher?: typeof fetch): Promise<Outcome> {
  signal.throwIfAborted();
  const expires = Date.parse(action.expected.expiresAt);
  if (!(expires > Date.now())) return { state: "expired" };
  try {
    const { expected: _expected, ...input } = action;
    const result = await readComparison(entry.query.conversationId, read ? rereadComparisonAction(action) : input,
      entry.query.key, signal, fetcher);
    signal.throwIfAborted();
    if (expires <= Date.now()) return { state: "expired" };
    return matchesComparisonView(result, entry, action) ? result : { state: "conflict" };
  } catch (error) {
    signal.throwIfAborted();
    if (!(error instanceof ComparisonError)) return { state: "unavailable" };
    switch (error.code) {
      case "COMPARISON_INVALID": return { state: "invalid" };
      case "COMPARISON_FORBIDDEN": return { state: "denied" };
      case "COMPARISON_CHANGED": return { state: "conflict" };
      case "COMPARISON_EXPIRED": return { state: "expired" };
      case "COMPARISON_NOT_FOUND": return { state: "missing" };
      default: return { state: read ? "unavailable" : "unknown" };
    }
  }
}
