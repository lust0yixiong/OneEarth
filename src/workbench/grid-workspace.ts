import type { CoverageBatch } from "../domain/coverage";
import { getResolution, isValidCell, latLngToCell } from "h3-js";
import { isBoundCoverageSummary, type CoverageSelection } from "../domain/coverage-attachment";
import { gridSpec } from "../domain/grid-input";
import { pair, validGridFilters, validSelection } from "../domain/grid-validation";
import type { Filters } from "../domain/types";
import { CoverageChanged, isCoverageDenied, selectedCoverageState, type CellMaterials, type CoverageHead } from "./coverage";
import type { ResearchRecord } from "../domain/runtime-client";
import type { MapCamera } from "./GeoView";

export type GridSide = "A" | "B";
export type GridLocation = { batch?: CoverageBatch | null; selection: CoverageSelection; filters: Filters; camera: MapCamera };
export type GridRequest = GridLocation & { sequence: number; head?: CoverageHead };
type GridFailure = { kind: "denied" | "conflict" | "expired" | "unavailable"; message: string };
export type GridReceipt = { sequence: number; head: CoverageHead; data: CellMaterials } |
  { sequence: number; failure: GridFailure };
type Slot = { request: GridRequest; receipt?: GridReceipt };
export type GridWorkspace = { focus: GridSide; slots: Partial<Record<GridSide, Slot>> };
export type GridAction =
  | { type: "open"; A: GridRequest; B?: GridRequest }
  | { type: "replace"; side: GridSide; request: GridRequest }
  | { type: "focus"; side: GridSide }
  | { type: "receipt"; side: GridSide; receipt: GridReceipt }
  | { type: "clear" };

export const emptyGridWorkspace: GridWorkspace = { focus: "A", slots: {} };

export function gridWorkspace(state: GridWorkspace, action: GridAction): GridWorkspace {
  switch (action.type) {
    case "open": return { focus: "A", slots: { A: { request: action.A }, ...(action.B && { B: { request: action.B } }) } };
    case "replace": return state.slots[action.side] ? { ...state, slots: { ...state.slots, [action.side]: { request: action.request } } } : state;
    case "focus": return state.slots[action.side] ? { ...state, focus: action.side } : state;
    case "receipt": {
      const slot = state.slots[action.side];
      if (slot?.request.sequence !== action.receipt.sequence) return state;
      return { ...state, slots: { ...state.slots, [action.side]: { ...slot, receipt: action.receipt } } };
    }
    case "clear": return emptyGridWorkspace;
  }
}

export function gridRead(slot: Slot | undefined, head: CoverageHead | undefined) {
  const receipt = slot?.receipt;
  if (!receipt) {
    if (selectedCoverageState(slot?.request.head, head) === "changed") return { state: "changed" } as const;
    return { state: slot ? "loading" : "empty" } as const;
  }
  if ("failure" in receipt) return { state: "failure", failure: receipt.failure } as const;
  const version = selectedCoverageState(receipt.head, head);
  if (version !== "current") return { state: version } as const;
  return { state: "ready", data: receipt.data } as const;
}

export function gridFailure(error: unknown): GridFailure {
  if (error instanceof CoverageChanged) return { kind: error.reason, message: error.message };
  if (isCoverageDenied(error)) return { kind: "denied", message: "当前工作区无法读取此覆盖。" };
  return { kind: "unavailable", message: error instanceof Error ? error.message : "选格暂不可用。" };
}

export function gridSourceAllowed(material: CellMaterials, id: string, mapOnly: boolean) {
  const references = mapOnly ? material.dois : material.references;
  return !!references && [...references.values()].some(ids => ids.includes(id));
}

export function conflictingGrid(material?: CellMaterials) {
  return [material?.productIssue, material?.doiIssue].some(issue => issue?.kind === "conflict" || issue?.kind === "expired");
}

export function gridMarkers(state: GridWorkspace): CoverageSelection[] {
  // The focused endpoint wins only the draw position. Receipts and request identities stay distinct.
  const other = state.focus === "A" ? "B" : "A";
  const entries = [state.slots[other]?.request.selection, state.slots[state.focus]?.request.selection];
  const byCell = new Map<string, CoverageSelection>();
  for (const selection of entries) {
    if (selection) byCell.set(JSON.stringify([selection.grid.key, selection.id]), selection);
  }
  return [...byCell.values()];
}

export function originalTurnRecord(record: ResearchRecord | undefined,
  turn: { runId: string; threadId: string; turnId: string }, conversation: string) {
  if (record?.id === turn.runId && record.turnId === turn.turnId &&
      record.conversationId === conversation && conversation === turn.threadId) return record;
}

export function archivedSelection(record: ResearchRecord | undefined) {
  const range = record?.researchRange;
  const selected = range?.selection;
  if (range?.kind !== "grid" || !selected?.grid || !pair(selected.point)) return;
  const summary = range.coverageScope?.summary;
  if (!isBoundCoverageSummary(summary, selected.id, selected.grid.key) ||
      summary.selection.point[0] !== selected.point[0] || summary.selection.point[1] !== selected.point[1]) return;
  return summary.selection;
}

export function restoreGridFilters(value: unknown): Filters | undefined {
  if (!validGridFilters(value, 1)) return;
  const { need, type, source, place, period, depth, maxDem, utcWindow } = value as Filters;
  return { need, type, source, place, period, depth, maxDem, ...(utcWindow === undefined ? {} : { utcWindow }) };
}

/** Tab restoration carries navigation and filter values only. It never restores a scope receipt. */
export function storeGridLocation({ selection, filters, camera, batch }: GridLocation) {
  const base = { id: selection.id, point: selection.point, filters, camera };
  if (!batch) return base;
  const { ids, caseId, layer, selection: selected, metric, sceneKey, lookups } = batch;
  return { ...base, batch: { ids, caseId, layer, selection: selected, metric, sceneKey, lookups } };
}

export function restoreGridLocation(value: unknown): GridLocation | undefined {
  if (!value || typeof value !== "object") return;
  const { id, point, filters: storedFilters, camera } = value as Record<string, unknown>;
  const filters = restoreGridFilters(storedFilters);
  const { batch } = value as { batch?: CoverageBatch | null };
  if (batch != null && (!Array.isArray(batch.ids) || batch.ids.length > 10000 ||
      !batch.ids.every(id => typeof id === "string" && id.length > 0 && id.length <= 500) ||
      !(batch.caseId === null || typeof batch.caseId === "string") ||
      !["all", "joint", "verified", "paired"].includes(batch.layer) ||
      !validSelection(batch.selection) || batch.selection?.simulated ||
      (batch.metric !== undefined && batch.metric !== "products" && batch.metric !== "scenes") ||
      (batch.sceneKey !== undefined && typeof batch.sceneKey !== "string") ||
      (batch.lookups !== undefined && !Array.isArray(batch.lookups)))) return;
  if (typeof id !== "string" || !isValidCell(id) || !pair(point) || !filters ||
      !camera || typeof camera !== "object" || !("center" in camera) || !("zoom" in camera) ||
      !pair(camera.center) || typeof camera.zoom !== "number" || !Number.isFinite(camera.zoom) ||
      camera.zoom < 1 || camera.zoom > 2200) return;
  const level = getResolution(id);
  const withinGlobe = ([lon, lat]: [number, number]) => Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
  if (level < 2 || level > 7 || !withinGlobe(point) || !withinGlobe(camera.center) || latLngToCell(point[1], point[0], level) !== id) return;
  return {
    ...(batch && { batch }),
    selection: { id, point, grid: gridSpec("h3", level) },
    filters,
    camera: { center: camera.center, zoom: camera.zoom },
  };
}
