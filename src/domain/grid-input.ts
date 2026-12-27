import type {CandidateSet,Filters,Selection} from "./types";
import {
  gridSpec,
  cellAt,
  cellShape,
} from "../data/evidence/research-grid.mjs";
export {gridSpec,cellAt,cellShape};

export const emptyFilters = (): Filters => ({
  need: -1,
  type: "",
  source: "",
  place: "",
  period: null,
  depth: null,
  maxDem: null,
});

export function outsideMappedSelection(
  frozen: CandidateSet,
  live: Selection | null,
) {
  const original = frozen.selection;
  return !!(
    original &&
    live &&
    (live.simulated || cellAt(live.point, original.grid) !== original.id)
  );
}
