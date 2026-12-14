import type {State} from "../domain/store";
import {canAdoptCurrentSelection} from "../domain/research-range";
import {sameResearchFilters} from "../domain/workspace-research-state";

type View=Parameters<typeof canAdoptCurrentSelection>[0] &
  Pick<State,"filters"|"researchRange"|"researchRangeRevision"|"researchRangeActionId">;

// Only compare the frame for the current selection, filters and batch.
// The workspace snapshot doesn't retain the IDs behind a frozen batch digest.
export function selectionStatus(view:View,revision?:string){
  const {selection, researchRange, mapResult}=view;
  if(!selection || !canAdoptCurrentSelection(view))return "none";
  if(!researchRange)return "pending";
  const {selection:applied,coverageScope,conditionRevision}=researchRange.scope;
  const {summary}=coverageScope;
  if(applied.id!==selection.id || applied.grid.key!==selection.grid.key ||
    applied.point[0]!==selection.point[0] || applied.point[1]!==selection.point[1] ||
    !sameResearchFilters(view.filters,summary.filters) ||
    (revision && revision!==coverageScope.revision) ||
    (mapResult!=null)!==(summary.candidateCount!==null))return "pending";
  if(mapResult || summary.candidateIdentity!==null || !revision || !view.researchRangeActionId ||
    conditionRevision!==view.researchRangeRevision)return "unverified";
  return "applied";
}
