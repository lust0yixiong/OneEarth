import {readCoverageBody, requirePublishedCoverage} from "./coverage-freshness";
import {sameOriginRequest} from "./same-origin-request";
import type {GridCoverageScope} from "./grid-coverage";
import type {CoverageScopeSummary} from "./coverage";
import type {CandidateSet, Filters, Selection} from "./types";
import {validGridFilters,validSelection} from "./grid-validation";

export type CoverageSelection = Pick<Selection, "grid" | "id" | "point">;

type BoundCoverageSummary = CoverageScopeSummary & {selection: CoverageSelection};
export type CoverageAttachment = GridCoverageScope & {summary: BoundCoverageSummary};

export class CoverageScopeChanged extends Error {}

export function isBoundCoverageSummary(
  value: unknown, cellId: string, gridKey: string,
): value is BoundCoverageSummary {
  const summary = value as Partial<CoverageScopeSummary> | null | undefined;
  const selection = summary?.selection;
  if (!summary || !selection || selection.id !== cellId || selection.grid?.key !== gridKey) return false;
  const {candidateCount, candidateIdentity} = summary;
  if (candidateCount === null) {
    if (candidateIdentity !== null) return false;
  } else if (typeof candidateCount !== "number" || !Number.isSafeInteger(candidateCount) || candidateCount < 0 ||
             typeof candidateIdentity !== "string" || !/^[0-9a-f]{64}$/.test(candidateIdentity)) {
    return false;
  }
  // The spatial service resolves case membership when it registers the
  // scope. A reader validates the returned shape without loading a catalogue.
  return (summary.metric==="products"||summary.metric==="scenes")&&validSelection(selection)&&
    (summary.caseId===null||typeof summary.caseId==="string"&&!!summary.caseId.trim())&&
    (summary.layer==="all"||summary.layer==="verified"||summary.layer==="joint"||summary.layer==="paired")&&
    validGridFilters(summary.filters,summary.caseId===null?1:Number.MAX_SAFE_INTEGER);
}

export async function attachCoverageScope(
  filters: Filters, batch: CandidateSet | null, selection: CoverageSelection, revision: string, signal: AbortSignal,
): Promise<{coverageScope: CoverageAttachment; selection: CoverageSelection}> {
  const response = await sameOriginRequest("/api/coverage/scopes", {
    method: "POST",
    headers: {"Content-Type":"application/json"},
    body: JSON.stringify({filters, batch, selection, revision}),
    signal,
  });
  if (response.status === 400 && batch?.ids.length === 0)
    throw Error("当前入口未接受空批次，请核对入口兼容性。已保留空限定。");
  if ([409, 410].includes(response.status)) {
    throw new CoverageScopeChanged("覆盖数据已更新。地图正在重新读取，请再次选择是否附加此范围。");
  }
  const payload = await readCoverageBody(response);
  const {id, revision: actual, scope} = payload ?? {};
  if (typeof actual!=="string" || !/^[0-9a-f]{64}$/.test(actual)) {
    throw Error("覆盖未知，时空服务未确认此范围。");
  }
  if (actual !== revision) {
    throw new CoverageScopeChanged("覆盖数据已更新。地图正在重新读取，请再次选择是否附加此范围。");
  }
  if (!batch) requirePublishedCoverage(payload);
  const expectedCount = batch ? new Set(batch.ids).size : null;
  if (typeof id !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ||
      !isBoundCoverageSummary(scope, selection.id, selection.grid.key) ||
      scope.selection.point[0] !== selection.point[0] || scope.selection.point[1] !== selection.point[1] ||
      scope.candidateCount !== expectedCount) {
    throw Error("覆盖未知，时空服务未确认此范围。");
  }
  return {
    selection: structuredClone(scope.selection),
    coverageScope: {id, revision, summary: structuredClone(scope)},
  };
}

/** Wait only for the already registered cell at its exact coverage revision. */
export async function waitForBoundCoverage(scope:CoverageAttachment,selection:CoverageSelection,signal:AbortSignal) {
  const body=JSON.stringify({id:scope.id,revision:scope.revision,grid:selection.grid,
    cells:[selection.id],requireSelection:true});
  for(;;){
    signal.throwIfAborted();
    const response=await sameOriginRequest("/api/coverage/cells",{method:"POST",headers:{"Content-Type":"application/json"},signal,body});
    const result=await readCoverageBody(response);
    requirePublishedCoverage(result);
    if(result.revision!==scope.revision || !isBoundCoverageSummary(result.scope,selection.id,selection.grid.key) ||
      result.scope.candidateCount!==scope.summary.candidateCount ||
      result.scope.candidateIdentity!==scope.summary.candidateIdentity || result.scope.metric!==scope.summary.metric || result.scope.selection.point[0]!==selection.point[0] ||
      result.scope.selection.point[1]!==selection.point[1] || !Array.isArray(result.ready))throw Error("时空服务未确认原地面范围。");
    if(result.ready.includes(selection.id))return;
    if(!result.pending)throw Error("时空服务未返回原地面网格的覆盖。");
    await new Promise<void>(resolve=>setTimeout(resolve,150));
  }
}
