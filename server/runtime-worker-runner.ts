import {runWorkspaceWebResearch} from "./workspace-web-research";
import {runWorkspaceObservationOperation,workspaceObservationOperationKind} from "./workspace-observation-action";
import {runtimeActionCheckpointKind} from "./runtime-action-session";
import {runRuntimeResearchAction,runWorkspaceCatalogueQueryOperation,workspaceResearchOperationKind,type RuntimeActionLoop} from "./runtime-action-factory";
import {createRuntimeStep,runtimeStepContext,reconcileRuntimeStops,DiscoveryContinuityError} from "./runtime-step";
import {modelExecutionContext} from "./model-execution-context";
import {executeTurn,resumePlannedTurn,type RuntimeServices} from "./runtime-turn";
import {runtimeObservation,type RuntimeObservationEngine} from "./runtime-observation";
import {runtimeObservationResearch,ObservationGeneral} from "./runtime-observation-research";
import {observationOrdinaryInput,type ObservationAuthority} from "./runtime-observation-authority";
import {TaskParked,type Payload} from "./task-store";
import {readChatResearchHandoff} from "./runtime-chat-turn";
import {runWorkspaceActionEffect} from "./runtime-workspace-effect";
import type {WorkspaceEffectsStore} from "./postgres-workspace-effects";
import type {RuntimeOperationsStore} from "./runtime-operations";
import {failWorkspaceMapOperation,runWorkspaceMapOperation} from "./runtime-map-operation";
import {runWorkspaceDiscoveryOperation,type WorkspaceDiscoveryProjection} from "./workspace-discovery-worker";
import {resumeExecutorLoop,workspaceDiscoveryExecutorProjection} from "./executor-loop";
import {executorLoopCheckpointKind,type ExecutorLoopAdapters} from "./executor-loop-contract";
import type {PostgresChatMessages} from "./postgres-chat-messages";
import {workspaceDiscoveryOperations,type WorkspaceDiscovery} from "./workspace-discovery-operations";


/** Both explicit capabilities and ordinary research use this production worker. */
export function runtimeWorkerRunner(services:RuntimeServices,engine?:RuntimeObservationEngine,options:Omit<Parameters<typeof runtimeObservation>[0],"tasks"|"engine">&{
  authority?:ObservationAuthority;chatHandoff?:(id:string)=>Promise<Payload|undefined>;workspaceEffects?:Pick<WorkspaceEffectsStore,"execution">;
  operations?:RuntimeOperationsStore;runtimeActions?:RuntimeActionLoop;
  workspaceDiscoveryProjection?:WorkspaceDiscoveryProjection;
  executorLoopAdapters?:ExecutorLoopAdapters;
  executorLoopDiscovery?:WorkspaceDiscovery;
  executorLoopChat?:PostgresChatMessages;
}={}){
  const {chatHandoff,workspaceEffects,operations,runtimeActions,workspaceDiscoveryProjection,executorLoopAdapters,executorLoopChat,executorLoopDiscovery,...observationOptions}=options;
  const loopDiscovery=executorLoopDiscovery??(operations&&executorLoopChat?workspaceDiscoveryOperations(operations,undefined,services.tasks.runtimeStatus,executorLoopChat):undefined);
  const projectDiscovery=executorLoopChat?workspaceDiscoveryExecutorProjection(executorLoopChat,workspaceDiscoveryProjection):workspaceDiscoveryProjection;
  const observation=runtimeObservation({tasks:services.tasks,engine,...observationOptions});
  const research=runtimeObservationResearch({tasks:services.tasks,engine,...observationOptions});
  return {maintenance:async()=>{await reconcileRuntimeStops(services.tasks);if(engine||process.env.ONEEARTH_SKILL_SERVICE_TOKEN){await observation.reconcileCancelled();await research.reconcileCancelled();}},
    run:async(task:{id:string;body:any;checkpoint?:Payload},signal:AbortSignal,emit:(payload:Payload)=>void)=>modelExecutionContext.run({role:"background",taskId:task.id,tasks:services.tasks},async()=>{
      if(task.body.type==="workspace-operation"){
        let operation:Awaited<ReturnType<RuntimeOperationsStore["read"]>>;
        try{operation=await operations?.read(task.id);}
        catch(error){
          if(task.body.kind==="discover-materials")return new TaskParked();
          throw error;
        }
        if(!operations||!operation)return {error:"原业务操作不可用。",code:"operation_unavailable"};
        if(operation.checkpoint?.kind==="runtime-action-confirmation.v2"){
          const step=operation.currentStepId?await operations.readStep(operation.operationId,operation.currentStepId):undefined;
          if(step?.kind==="human"&&step.state==="waiting"&&step.expiresAt!==undefined&&step.expiresAt<=Date.now()){
            await operations.transaction(async db=>{await operations.expireInTransaction(db,operation!.operationId,step.stepId);await operations.finishInTransaction(db,operation!.operationId,"failed",{error:"原确认已过期。",code:"ACTION_CONFIRMATION_EXPIRED"});});
          }
          return new TaskParked();
        }
        if(operation.kind==="research-web")return runWorkspaceWebResearch(services,operations,operation,signal);
        if(operation.kind===workspaceObservationOperationKind)return runWorkspaceObservationOperation(operations,operation,signal);
        if(operation.kind==="query-catalogue")return runWorkspaceCatalogueQueryOperation(services,operations,operation,signal);
        if(operation.kind===workspaceResearchOperationKind)return runRuntimeResearchAction(operations,operation,signal);
        if(operation.kind==="discover-materials")
          return runWorkspaceDiscoveryOperation(services,operations,operation,signal,operation.input.executorSessionId?async()=>true:projectDiscovery);
        if(operation.kind==="workspace-map"){
          try{return await runWorkspaceMapOperation(services,operations,operation,task.checkpoint,signal,emit);}
          catch(error){
            if(signal.aborted)throw error;
            await failWorkspaceMapOperation(operations,operation);
            return new TaskParked();
          }
        }
        return {error:"原业务操作未登记可执行能力。",code:"operation_handler_unavailable"};
      }
      if(task.checkpoint?.kind===runtimeActionCheckpointKind){
        if(!runtimeActions)return new TaskParked();
        return runtimeActions.run(task.id,task.body,Number(task.checkpoint.phase),signal);
      }
      if(task.checkpoint?.kind===executorLoopCheckpointKind)
        return resumeExecutorLoop({...task,checkpoint:task.checkpoint},signal,services.tasks,operations,executorLoopAdapters,await chatHandoff?.(task.id),loopDiscovery);
      if(task.checkpoint?.kind==="workspace-action-effect.v1"){
        if(!workspaceEffects)return {error:"原工作台待办不可用。",code:"workspace_effect_unavailable"};
        return runWorkspaceActionEffect(services,workspaceEffects,{...task,checkpoint:task.checkpoint},signal,emit);
      }
      if(task.body.observationCheck!==undefined)return observation.run(task,signal);
      if(task.checkpoint?.kind==="observation-research-step.v1"){
        const result=await research.run(task,signal);if(!(result instanceof ObservationGeneral))return result;
        signal.throwIfAborted();
        // After this atomic transition, a process interruption must follow the
        // ordinary turn's policy instead of replaying arbitrary normal work.
        if(!await services.tasks.clearStep?.(task.id))return new TaskParked();
        signal.throwIfAborted();
        if(await chatHandoff?.(task.id))return {result:{message:result.unavailable
          ?"本轮引用的观测资料目前不可用，请重新选择可以读取的版本。"
          :"发现服务未将本轮请求判为可用该观测资料回答。请说明要核对的变量或另选来源。",clarification:true}};
        const body=observationOrdinaryInput(task.body,result.unavailable,result.observationParent);
        return executeTurn(services,task.id,body,signal,emit,{observationUnavailable:result.unavailable});
      }
      const handoff=await chatHandoff?.(task.id);
      const planned=handoff?readChatResearchHandoff(handoff):undefined;
      const body=planned?.body??task.body;
      try{
        if(!services.tasks.saveStep||!services.tasks.park){
          if(task.checkpoint!==undefined||await services.tasks.step?.(task.id)!==undefined)throw new DiscoveryContinuityError();
          return planned?resumePlannedTurn(services,task.id,body,planned.plan,signal,emit):executeTurn(services,task.id,body,signal,emit);
        }
        const step=await createRuntimeStep(services.tasks,task.id,body,task.checkpoint,signal,emit);
        return await runtimeStepContext.run(step,()=>planned?resumePlannedTurn(services,task.id,body,planned.plan,signal,emit):executeTurn(services,task.id,body,signal,emit));
      }catch(error){
        if(error instanceof TaskParked)return error;
        if(error instanceof DiscoveryContinuityError)return {error:error.message,code:error.code};
        throw error;
      }

    })};
}
