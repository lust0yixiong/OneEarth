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
export function isHistoricalCoverage(evidence:GridCoverageEvidence){
 const summary=evidence.summary;
 return !!summary&&typeof summary.candidateCount==="number"&&Number.isSafeInteger(summary.candidateCount)&&summary.candidateCount>=0&&
  typeof summary.candidateIdentity==="string"&&/^[a-f0-9]{64}$/u.test(summary.candidateIdentity);
}
/** Historical batches retain their original identity; public bindings need a verified published head. */
export function coverageAllowsNewDirectoryAction(evidence:GridCoverageEvidence){
 if(evidence.status!=="ready")return false;
 if(evidence.watermark&&evidence.watermark.coverageRevision!==evidence.revision)return false;
 if(isHistoricalCoverage(evidence))return true;
 return coverageResponseAllowsNewDirectoryAction(evidence.watermark,evidence.revision);
}
export function coverageForNewDirectoryAction(evidence:GridCoverageEvidence):GridCoverageEvidence{
 if(evidence.status!=="ready"||coverageAllowsNewDirectoryAction(evidence))return evidence;
 return {cellId:evidence.cellId,gridKey:evidence.gridKey,status:"unknown",reason:"unavailable",
  revision:evidence.revision,summary:evidence.summary,watermark:evidence.watermark??null};
}
