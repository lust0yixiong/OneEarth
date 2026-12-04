import type {RuntimeModelCatalog} from "./runtime-model-catalog";
import {loadRuntimeModelCatalog} from "./runtime-model-catalog";
import {buildRuntimeWebTargets,confirmedWorkspaceWebFallback,workspaceCatalogueFallback,workspaceWebResearchDomain} from "./workspace-web-research";
import {workspaceCollectionActionDomain} from "./workspace-collection-operation";
import {workspaceControlActionDomain} from "./workspace-control-action";
import {explicitMapNavigation} from "./navigation-command-grant";
import {arrivalCatalogueFromOperation} from "./navigation-arrival";
import {navigationActionDomain,buildNavigationTargets} from "./workspace-navigation-operation";
import {createRuntimeActionRegistry,flashRuntimeActionAdapters} from "./runtime-action-registry";
import {createNativeRuntimeActionAdapters} from "./native-executors";
import {canonicalResearchRangeControl,readOwnResearchRangeState,sameOwnResearchOperation} from "./runtime-range-view";
import {isDeepStrictEqual} from "node:util";
import {readResearchRangeScope} from "../src/domain/research-range";
import {runtimeActionDigest} from "./runtime-action-admission";
import type {RuntimeActionContext} from "./runtime-action-domain";
import type {RuntimeOperationsStore} from "./runtime-operations";
import {runtimeActionLoop,type RuntimeActionLoop} from "./runtime-action-loop";
import {workspaceRangeActionDomain,buildWorkspaceRangeTargets,buildWorkspaceRangeTargetsFromOperation,runWorkspaceResearchOperation,workspaceResearchOperationKind,workspaceResearchActionHandlers} from "./workspace-research-operation";
import {catalogueActionDomain,buildCatalogueTargets,readCompletedCatalogueViewTransition} from "./runtime-map-operation";
import {queryCatalogueActionDomain,runWorkspaceCatalogueQueryOperation,buildCatalogueTargetsFromOperation} from "./workspace-catalogue-query-operation";
import {observationActionDomain} from "./workspace-observation-action";
import {lockVerifiedActionInTransaction} from "./runtime-action-admission";
export {workspaceResearchActionHandlers};
export function buildCatalogueQueryTargets(context:Pick<RuntimeActionContext,"frozen"|"body"|"conversationId">):NonNullable<RuntimeActionContext["catalogueQueryTargets"]>{
 if(explicitMapNavigation(context.body?.query??"")?.arrivalCatalogue)return {};
 const explicit=context.body?.context.attachedScope?.find(item=>item.kind==="grid");
 const explicitScope=explicit?{...explicit,conditionRevision:explicit.kind==="grid"?explicit.conditionRevision??1:1}:undefined;
 const source=context.body?.serverExecutorInput?.selectedContext?.selectedScope?.source==="server-verified-explicit"?explicitScope:context.frozen.scope??explicitScope;
 const scope=readResearchRangeScope(source);if(!scope)return {};
 const target={capability:"query_catalogue" as const,scope,expectedResearchRevision:context.frozen.researchRevision};
 return {["scope:"+runtimeActionDigest({conversationId:context.conversationId,target})]:target};
}
export async function deriveRuntimeActionPhaseContext(operations:RuntimeOperationsStore,context:RuntimeActionContext,all:import("./runtime-operations").RuntimeOperation[],phase:number):Promise<RuntimeActionContext>{
  const latest=all.filter(op=>sameOwnResearchOperation(context,op)&&op.status==="complete"&&Number(op.input.executorCycle)<phase)
   .sort((a,b)=>Number(a.input.executorCycle)-Number(b.input.executorCycle)||Number(a.input.executorCallOrder)-Number(b.input.executorCallOrder)).at(-1);
  return operations.transaction(async db=>{
   let derived=context,hasOwnRange:boolean|undefined;
   if(latest){
    const state=await readOwnResearchRangeState(db,context,latest);if(!state)throw Error("原范围业务回执无法核对。");
    hasOwnRange=!!state.range;
    const rangeTargets=await buildWorkspaceRangeTargetsFromOperation(db,context.body!,latest);
    const frozen={researchRevision:state.revision,...(state.range?{scope:state.range.scope}:{})};
    derived={...derived,frozen,rangeTargets,catalogueQueryTargets:buildCatalogueQueryTargets({...context,frozen}),
     body:{...context.body!,serverExecutorInput:{...context.body!.serverExecutorInput!,researchRevision:state.revision,...(state.range?{scope:state.range.scope}:{scope:undefined})}}};
   }
   if(derived.webTargets&&derived.body){
    const web=all.filter(op=>Number(op.input.executorCycle)<phase).flatMap(op=>{
     const receipt=workspaceWebResearchDomain().receipt(op);
     return receipt?.capability==="research_web"&&receipt.result?[receipt.result]:[];
    });
    const webTargets=buildRuntimeWebTargets(derived.body,web,confirmedWorkspaceWebFallback(derived,all,phase),derived.executorBinding?.discoverySourceAuthority?.policy);
    derived={...derived,webTargets:webTargets&&derived.independentDiscoveryBlocked?{...webTargets,search:false}:webTargets};
   const catalogueFallbackAfterWeb=workspaceCatalogueFallback(derived,all,phase);
   if(catalogueFallbackAfterWeb)derived={...derived,catalogueFallbackAfterWeb};
   }
   const rangeView=(view:import("../src/domain/workspace-view-context").WorkspaceViewContext|undefined)=>hasOwnRange===undefined?view:canonicalResearchRangeControl(view,hasOwnRange);
   if(hasOwnRange!==undefined&&derived.body)derived={...derived,body:{...derived.body,context:{...derived.body.context,workspaceView:rangeView(derived.body.context.workspaceView)}}};
   const catalogueTargets={...derived.catalogueTargets};
   for(const op of all.filter(op=>op.kind==="query-catalogue"&&op.status==="complete"&&Number(op.input.executorCycle)<phase))Object.assign(catalogueTargets,await buildCatalogueTargetsFromOperation(db,op));
   derived={...derived,catalogueTargets};
   for(const op of all.filter(op=>op.kind==="workspace-map"&&op.status==="complete"&&Number(op.input.executorCycle)<phase)){
    const arrival=await arrivalCatalogueFromOperation(db,op,derived);if(!arrival)continue;
    derived={...derived,catalogueQueryTargets:{...derived.catalogueQueryTargets,[arrival.targetRef]:arrival.target},
     body:{...derived.body!,context:{...derived.body!.context,workspaceView:arrival.resultingView}}};
   }
   for(const op of all.filter(op=>op.kind==="workspace-map"&&op.status==="complete"&&Number(op.input.executorCycle)<phase)){
    const transition=await readCompletedCatalogueViewTransition(db,op,derived.pageHash);
    if(!transition)continue;
    if(!derived.executorBinding||op.input.executorSessionId!==derived.executorBinding.sessionId||op.runId!==derived.executorBinding.originRunId||op.turnId!==derived.executorBinding.originTurnId||op.conversationId!==derived.conversationId)throw new Error("原目录视图过渡不属于同一执行器会话。");
    if(!derived.body||!isDeepStrictEqual(derived.body.context.workspaceView,rangeView(transition.beforeView)))throw new Error("原目录视图过渡与本轮核准基线不一致。");
    derived={...derived,body:{...derived.body,context:{...derived.body.context,workspaceView:rangeView(transition.resultingView)}}};
   }
   return derived;
  });

}
export async function createRuntimeActions(tasks:Parameters<typeof runtimeActionLoop>[0],catalog:RuntimeModelCatalog=loadRuntimeModelCatalog()){
 return runtimeActionLoop(tasks,[workspaceRangeActionDomain(tasks.operations),catalogueActionDomain(),queryCatalogueActionDomain(),navigationActionDomain(),observationActionDomain(),workspaceControlActionDomain(),workspaceCollectionActionDomain(),workspaceWebResearchDomain()],async(db,body,accessHash)=>({navigationTargets:buildNavigationTargets(body),catalogueQueryTargets:buildCatalogueQueryTargets({conversationId:body.conversationId,body,frozen:{researchRevision:body.serverExecutorInput!.researchRevision,scope:body.serverExecutorInput!.scope}}),rangeTargets:await buildWorkspaceRangeTargets(db,body),catalogueTargets:await buildCatalogueTargets(db,body,accessHash)}),(context,all,phase)=>deriveRuntimeActionPhaseContext(tasks.operations,context,all,phase),undefined,createRuntimeActionRegistry([...flashRuntimeActionAdapters(undefined,catalog),...createNativeRuntimeActionAdapters(tasks.operations,catalog)],catalog));
}
export async function runRuntimeResearchAction(operations:RuntimeOperationsStore,operation:Parameters<typeof runWorkspaceResearchOperation>[1],signal:AbortSignal){
 return runWorkspaceResearchOperation(operations,operation,signal,lockVerifiedActionInTransaction);
}
export {workspaceResearchOperationKind};
export type {RuntimeActionLoop};

export {runWorkspaceCatalogueQueryOperation};
