import type {DiscoveryResponse} from "../src/domain/types";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {resolveWorkspaceForestPublication} from "./workspace-forest-publication";
import {resolveWorkspaceC40Publication} from "./workspace-c40-publication";
import {AgUiInputError} from "./ag-ui-input";

/** Before a human claim, consult the same domain publication authority used
 * again at execution. Reposting the old browser view is never current proof. */
export async function assertAgUiConfirmationPublication(original:RuntimeTurnInput,result:DiscoveryResponse|undefined,signal:AbortSignal){
 const action=result?.workspacePending?.proposedAction;
 const origin=result?.workspacePending?.proposalOrigin;
 const view=original.context.workspaceView;
 const control=view?.activeLayer?.controls.find(item=>item.id===action?.controlId);
 if(!action||!origin)throw new AgUiInputError("原确认缺少持久的待执行对象。",409,"WORKSPACE_CONFIRMATION_TARGET_CONFLICT");
 const publication=control?.publication;
 if(!publication&&action.publicationRevision===undefined)return;
 const conflict=()=>new AgUiInputError("原确认的发布目录、目标或修订已改变，请刷新后重新确认。",409,"WORKSPACE_CONFIRMATION_TARGET_CONFLICT");
 if(!publication||publication.revision!==action.publicationRevision||view?.activeLayer?.id!==action.layerId||
  origin.layerId!==action.layerId||origin.controlId!==action.controlId||control?.current.id!==origin.valueId)throw conflict();
 if(publication.kind==="forest-frames"&&action.layerId==="forest"&&action.controlId==="time"){
  const current=await resolveWorkspaceForestPublication(view,signal);
  if(current.proof?.revision!==action.publicationRevision||current.lookup?.({mode:"exact",date:action.valueId}).choice?.id!==action.valueId)throw conflict();
 }else if(publication.kind==="c40-cities"&&action.layerId==="c40"&&action.controlId==="city"){
  const current=await resolveWorkspaceC40Publication(view,action.valueId,signal,{semanticDecision:true});
  if(current.proof?.revision!==action.publicationRevision||current.lookup?.(action.valueId).choice?.id!==action.valueId)throw conflict();
 }else throw conflict();
}
