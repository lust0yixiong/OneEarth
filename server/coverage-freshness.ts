import type {GridCoverageEvidence} from "../src/domain/grid-coverage";
import {readPaperProjectionWatermark} from "./paper-projection-watermark";

/** Interpret the watermark on this response, never a cached revision alone. */
export function coverageResponseWatermark(value:unknown,revision:string|undefined){
 const watermark=readPaperProjectionWatermark(value);
 return watermark&&watermark.coverageRevision===revision?watermark:null;
}
export function coverageResponseAllowsNewDirectoryAction(value:unknown,revision:string|undefined){
 const watermark=coverageResponseWatermark(value,revision);
 return watermark?.freshness==="current"||watermark?.freshness==="lagging_history";
}
/** A saved candidate identity describes a selection, not permission to use it again. */
export function coverageAllowsNewDirectoryAction(evidence:GridCoverageEvidence){
 return evidence.status==="ready"&&coverageResponseAllowsNewDirectoryAction(evidence.watermark,evidence.revision);
}
export function coverageForNewDirectoryAction(evidence:GridCoverageEvidence):GridCoverageEvidence{
 if(evidence.status!=="ready"||coverageAllowsNewDirectoryAction(evidence))return evidence;
 return {cellId:evidence.cellId,gridKey:evidence.gridKey,status:"unknown",reason:"unavailable",
  revision:evidence.revision,summary:evidence.summary,watermark:evidence.watermark??null};
}
