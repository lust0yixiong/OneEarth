import {derivePaperProjectionWatermark} from "../paper-projection-watermark";

export function coverageWatermarkFixture(revision:string,kind:"current"|"lagging_history"|"lagging_published"|"unknown"="current"){
 const at="2026-12-13T10:00:00.000Z",head={generation:"g0",revision:"r0",publishedCount:1,versionCount:1};
 const upstream=kind==="lagging_history"?{...head,generation:"g1",versionCount:2}:
  kind==="lagging_published"?{...head,generation:"g1",revision:"r1",publishedCount:2,versionCount:2}:head;
 return derivePaperProjectionWatermark({local:{...head,committedAt:at},upstream:{...upstream,observedAt:at},
  upstreamReachable:kind!=="unknown",inFlight:false,coverageRevision:revision,
  lastAttemptAt:at,lastVerifiedAt:at,lastSyncedAt:at,lastError:null});
}
