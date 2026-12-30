import { validResearchSurface, type Reading, type ViewRef } from "../domain/research-surface";
import type { BrowserTurnFrame } from "../domain/turn-context";

type Scene = { globe: boolean; chat: boolean; reading?: ViewRef["kind"]; prior?: {runId:string; turnId:string} };

// Freeze visible placements once, before sending. Titles, text, credentials and data grants stay out.
export function frameForScene(scene:Scene, capturedAt = Date.now()):BrowserTurnFrame | undefined {
  const views:Reading[]=[];
  const panels:NonNullable<BrowserTurnFrame["panels"]>=[];
  if(scene.chat) {
    panels.push("chat");
    views.push({kind:"Conversation",placement:"inline",...(scene.prior ? {answerId:scene.prior.runId} : {})});
  }
  if(scene.reading) {
    panels.push(scene.reading==="EvidenceView"?"evidence":scene.reading==="ResourceList"?"research-lists":"inspector");
    views.push({kind:scene.reading,form:"canvas",placement:"canvas"});
  }
  if(scene.globe) views.push({kind:"GeoView",placement:"canvas"});
  if(!views.length) return;
  const presentation={layout:views.length>1?"both":scene.chat?"chat":"canvas",axis:"horizontal",views} as const;
  if(!validResearchSurface(presentation)) return;
  return {version:1,capturedAt,panels,presentation,
    ...(scene.prior ? {related:[{taskId:scene.prior.runId,turnId:scene.prior.turnId,relation:"reply" as const}]} : {})};
}

export function captureScene(panel: string | undefined, prior?: Scene["prior"]) {
  const visible=(part:string)=>!!document.querySelector(".oe-workspace-"+part+'[aria-hidden="false"]');
  const reading = panel && visible("reading") ? panel==="search" || panel==="topic" || panel==="study" || panel==="grid" ? "ResourceList" :
    panel==="paper" ? "DatasetView" : panel==="evidence" || panel==="saved-reference" ? "EvidenceView" :
    panel==="comparison" ? "DataTable" : undefined : undefined;
  return frameForScene({globe:visible("map"),chat:visible("conversation") && !!prior,reading,prior});
}
