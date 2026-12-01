import {loadWorkspaceResearchState} from "./runtime-client";
import type {ClarificationAnswer,ClarificationPrompt} from "./clarification";
import type {WorkspaceResearchState} from "./workspace-research-state";

export function needsWorkspaceResearchForReply(claim:{runtimeAction?:true;prompt:ClarificationPrompt},reply:ClarificationAnswer,abandon:boolean) {
  return !abandon && claim.runtimeAction===true && claim.prompt.kind==="confirmation" &&
    reply.optionId==="approve" && reply.text===undefined;
}

/** Refresh display state before capturing a reply; this read never authorizes an action. */
export async function refreshWorkspaceResearchForReply(conversationId:string,options:{
  isCurrent:()=>boolean;
  publish:(snapshot:WorkspaceResearchState)=>void;
},signal:AbortSignal):Promise<boolean> {
  if(signal.aborted || !options.isCurrent())return false;
  const snapshot=await loadWorkspaceResearchState(conversationId,signal);
  if(signal.aborted || !options.isCurrent())return false;
  options.publish(snapshot);
  return !signal.aborted && options.isCurrent();
}
