import {workspaceIdPattern} from "./workspace-research-state";
import type {RuntimeOperationView} from "./runtime-operation-client";
import type {RuntimeOperationInventoryItem} from "./runtime-action-inventory";

export type ResearchRevisionIdentity={revision:number;actionId:string|null};
export type RangePresentationInvalidation={ordinal:number} & (
 |{kind:"research-range";conversationId:string;before:ResearchRevisionIdentity;after:ResearchRevisionIdentity}
 |{kind:"other"}
);
export type VerifiedResearchTransition=NonNullable<RuntimeOperationInventoryItem["researchTransition"]>;
export function readVerifiedResearchTransition(value:unknown):VerifiedResearchTransition|undefined{
 if(!value||typeof value!=="object"||Array.isArray(value))return;
 const v=value as Record<string,unknown>,id=(v:unknown)=>typeof v==="string"&&workspaceIdPattern.test(v);
 if(Object.keys(v).some(key=>!["stepId","beforeRevision","beforeActionId","revision","actionId"].includes(key))||
   !id(v.stepId)||!id(v.actionId)||!Number.isSafeInteger(v.beforeRevision)||Number(v.beforeRevision)<0||
   !Number.isSafeInteger(v.revision)||v.revision!==Number(v.beforeRevision)+1||
   (v.beforeRevision===0?v.beforeActionId!==null:!id(v.beforeActionId)))return;
 return {stepId:v.stepId as string,beforeRevision:v.beforeRevision as number,beforeActionId:v.beforeActionId as string|null,revision:v.revision as number,actionId:v.actionId as string};
}
export type MapRangeGuardRead={conversationId:string;navigation:number;presentation:number;research:ResearchRevisionIdentity|undefined};
/** The protected GET is a read, not a lock on the browser. A navigation, scope
 * or presentation change while it was in flight invalidates that read. */
export function sameMapRangeGuardRead(before:MapRangeGuardRead,after:MapRangeGuardRead,pageNavigation:number){
 return pageNavigation===before.navigation&&before.conversationId===after.conversationId&&before.navigation===after.navigation&&
  before.presentation===after.presentation&&before.research!==undefined&&after.research!==undefined&&
  before.research.revision===after.research.revision&&before.research.actionId===after.research.actionId;
}
type RangeInventoryItem=RuntimeOperationView;
const same=(a:ResearchRevisionIdentity,b:ResearchRevisionIdentity)=>a.revision===b.revision&&a.actionId===b.actionId;

/** Advance only the original page's missed range-invalidations. Every ordinal
 * and every +1 business revision must be explained by an earlier same-session
 * original operation in the protected current-run inventory. A gap is unknown,
 * never permission to reset the page to today's state. */
export function inheritOwnResearchInvalidations(input:{conversationId:string;from:number;to:number;before:ResearchRevisionIdentity|undefined;
 current:ResearchRevisionIdentity;journal:readonly RangePresentationInvalidation[];operations:readonly RangeInventoryItem[];mapOperationId:string;mapStepId:string}):ResearchRevisionIdentity|undefined{
 const {conversationId,from,to,before,current,operations,mapOperationId,mapStepId}=input;
 if(!before||!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||to<=from||to-from>256)return;
 const map=operations.find(op=>op.operationId===mapOperationId);
 if(!map||!map.runId||!map.turnId||map.conversationId!==conversationId||map.capability!=="present_catalogue"||!["queued","running"].includes(map.status)||
   map.frozenResearchRevision!==current.revision||!map.steps.some(step=>step.stepId===mapStepId&&step.kind==="browser"&&step.state==="waiting"))return;
 let identity=before;
 const consumed=new Set<string>();
 for(let ordinal=from+1;ordinal<=to;ordinal++){
  const matches=input.journal.filter(event=>event.ordinal===ordinal);if(matches.length!==1)return;
  const event=matches[0];if(event.kind!=="research-range"||event.conversationId!==conversationId||!same(event.before,identity)||event.after.revision<=identity.revision)return;
  while(identity.revision<event.after.revision){
   const next=operations.filter(op=>{
    const transition=op.researchTransition;
    return op.conversationId===conversationId&&op.runId===map.runId&&op.turnId===map.turnId&&op.phase<map.phase&&op.status==="complete"&&
     (op.capability==="adopt_research_range"||op.capability==="clear_research_range")&&!consumed.has(op.operationId)&&transition&&
     transition.beforeRevision===identity.revision&&transition.beforeActionId===identity.actionId&&transition.revision===identity.revision+1&&
     op.steps.some(step=>step.stepId===transition.stepId&&step.kind==="service"&&step.state==="received"&&step.receipt?.late===false);
   });
   if(next.length!==1)return;
   const op=next[0],transition=op.researchTransition!;consumed.add(op.operationId);
   identity={revision:transition.revision,actionId:transition.actionId};
  }
  if(!same(identity,event.after))return;
 }
 return same(identity,current)?identity:undefined;
}
