import {isDeepStrictEqual} from "node:util";
import {readExecutorAuthority} from "./executor-run-authority";
import {readExecutorLoopTool,selectExecutorLoopAdapter,ExecutorLoopAdmissionInterrupted,ExecutorLoopAdmissionRejected,type ExecutorLoopAdapters} from "./executor-loop-contract";
import {modelExecutionContext} from "./model-execution-context";
import type {PostgresChatMessages} from "./postgres-chat-messages";
import type {RuntimeOperationsStore} from "./runtime-operations";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {TaskStore} from "./task-store";
import {WorkspaceDiscoveryConflict,type WorkspaceDiscovery} from "./workspace-discovery-operations";
import {WorkspaceResearchConflict} from "./workspace-research-state";
import {workspaceDiscoveryReply} from "./ag-ui-persistence";
import {executorContext,executorLoopDecisionPayload} from "./executor-loop";
import {assertPublicAnswerSafe} from "./public-answer-stream";

type RecoveryTasks=TaskStore&{chat:PostgresChatMessages;operations:RuntimeOperationsStore};

/** Called only after acquiring the single API ownership lock. A saved model
 * invocation is a fact to reconcile, never permission to issue it again. */
export async function recoverProductPlanning(tasks:RecoveryTasks,discovery:WorkspaceDiscovery,adapters:ExecutorLoopAdapters,
 id:string,body:RuntimeTurnInput):Promise<boolean>{
 if(!tasks.chat.ownsPlanningRecovery(id))throw new ExecutorLoopAdmissionInterrupted("原轮恢复不属于当前 API。");
 const saved=await tasks.operations.transaction(async db=>{
  // The product tables may not exist when this adapter has never been enabled.
  if(!(await db.query("SELECT to_regclass('runtime_product_executor_calls') AS relation")).rows[0]?.relation)return;
  const call=(await db.query<{state:string;input:unknown;decision:unknown;identity:unknown;input_hash:string}>(`SELECT c.state,c.input,c.decision,c.input_hash,s.identity FROM runtime_product_executor_calls c
   JOIN runtime_product_executor_sessions s ON s.run_id=c.run_id WHERE c.run_id=$1 AND c.invocation_id='start'`,[id])).rows[0];
  if(!call)return;
  return {call,authority:await readExecutorAuthority(db,id)};
 });
 if(!saved)return false;
 const context=executorContext(id,body);
 const identity={runId:id,conversationId:body.conversationId,turnId:body.turnId,config:body.config,
  authorized:body.serverExecutorInput??null,query:context.query,...(context.clarification?{clarification:context.clarification}:{})};
 const stored=saved.call.input as {session?:unknown;receipt?:unknown};
 if(!saved.authority||saved.authority.conversation_id!==body.conversationId||saved.authority.turn_id!==body.turnId||
  !isDeepStrictEqual(stored.session,identity)||!isDeepStrictEqual(saved.call.identity,identity)||
  !/^[a-f0-9]{64}$/u.test(saved.call.input_hash)||stored.receipt!==null){
  await tasks.chat.finish(id,"failed",{error:"原持久决策的运行身份或授权无法核对。",code:"EXECUTOR_RESUME_BINDING_INVALID"});return true;
 }
 // A dispatched request without a saved decision is genuinely unknown. Keep
 // its original run, authority and request ledger; no new request is made.
 if(saved.call.state!=="complete"||!saved.call.decision){
  await tasks.chat.append(id,{runtimePhase:{phase:"waiting-executor"},executorRecovery:{state:"unconfirmed",code:"PRODUCT_EXECUTOR_OUTCOME_UNKNOWN"}});return true;
 }
 const adapter=selectExecutorLoopAdapter(adapters,body.config);
 if(!adapter?.capabilities?.approvedContext||!adapter.reconcile){
  await tasks.chat.append(id,{runtimePhase:{phase:"waiting-executor"},executorRecovery:{state:"unconfirmed",code:"EXECUTOR_ADAPTER_UNAVAILABLE"}});return true;
 }
 const signal=AbortSignal.timeout(120_000);
 return modelExecutionContext.run({role:"foreground",taskId:id,tasks},async()=>{
  try{
   let pending=false;
   const outcome=await adapter.reconcile!(context,0,async raw=>{
    signal.throwIfAborted();const tool=readExecutorLoopTool(raw);if(!tool)throw Error("原持久工具参数无法核对。");
    const accepted=await discovery.admitExecutorCycleTool({runId:id,conversationId:body.conversationId,turnId:body.turnId,
     cycleId:0,reconcile:true,accessKey:"",expectedRevision:body.serverExecutorInput!.researchRevision,
     query:tool.query,callId:tool.callId,completion:tool.completion,cancelScope:tool.cancelScope,continuation:tool.continuation,
     adapter:{kind:adapter.kind,revision:adapter.revision}});pending=true;return accepted;
   },signal);
   if(!outcome){await tasks.chat.append(id,{runtimePhase:{phase:"waiting-executor"},executorRecovery:{state:"unconfirmed",code:"PRODUCT_EXECUTOR_OUTCOME_UNKNOWN"}});return true;}
   if(pending||(await tasks.operations.listForRun(id)).length){
    await discovery.sealExecutorCycle(id,0,outcome.kind==="answer"?outcome:undefined);return true;
   }
   if(outcome.kind!=="handed-off"){
    assertPublicAnswerSafe(outcome.message);
    const inherited=(body.serverExecutorInput?.materials??[]).map((result,index)=>{
     const binding=body.serverExecutorInput?.materialContexts?.[index];
     if(!binding||(binding.batchId??binding.operationId)!==result.batchId)throw Error("原资料批次缺少对应的真实操作身份。");
     return workspaceDiscoveryReply(binding.operationId,result);
    }),latest=inherited.at(-1);
    await tasks.chat.finish(id,"complete",{result:{...latest,...(executorLoopDecisionPayload(outcome).result as object),...(inherited.length?{
     workspaceDiscoveries:inherited.map(item=>item.workspaceDiscovery),answerNotes:{...latest!.answerNotes,
      references:inherited.flatMap(item=>item.answerNotes.references),webSources:inherited.flatMap(item=>item.answerNotes.webSources)}}:{})}});
   }
   return true;
  }catch(error){
   if(error instanceof ExecutorLoopAdmissionRejected||error instanceof WorkspaceResearchConflict||error instanceof WorkspaceDiscoveryConflict&&error.status!==503){
    await tasks.chat.finish(id,"failed",{error:error.message,code:error.code});
   }else if(!(error instanceof ExecutorLoopAdmissionInterrupted)){
    await tasks.chat.append(id,{runtimePhase:{phase:"waiting-executor"},executorRecovery:{state:"unconfirmed",code:"EXECUTOR_ADMISSION_UNCONFIRMED"}});
   }
   // First admission, cancellation and worker takeover race under the original
   // Chat row. A committed handoff or terminal is retained by its actual owner.
   return true;
  }
 });
}
