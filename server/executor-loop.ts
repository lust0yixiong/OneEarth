import {executorAuthorizedSources,executorAccessHash,type ExecutorSourceRequest} from "./executor-run-authority";
import {WorkspaceDiscoveryConflict} from "./workspace-discovery-operations";
import type {PoolClient} from "pg";
import {isDeepStrictEqual} from "node:util";
import {ModelCapacityUnavailable} from "./runtime-model-capacity";
import {projectWorkspaceDiscoveryRun,workspaceDiscoveryReply} from "./ag-ui-persistence";
import {
  ExecutorLoopAdmissionRejected,ExecutorLoopAdmissionInterrupted,ExecutorLoopAdmissionRetry,executorDiscoveryTool,executorLoopCheckpointKind,executorLoopReceiptFingerprint,readExecutorLoopHandoff,readExecutorLoopTool,selectExecutorLoopAdapter,
  type ExecutorLoopAdapter,type ExecutorLoopAdapters,type ExecutorLoopContext,type ExecutorLoopPending,type ExecutorLoopReceipt,type ExecutorLoopAnswer,type ExecutorLoopClarification,
} from "./executor-loop-contract";
import {assertModelContextSafe,modelSafeText,modelSafeValue} from "./model-context-safety";
import type {PostgresChatMessages} from "./postgres-chat-messages";
import {assertPublicAnswerSafe} from "./public-answer-stream";
import type {ChatPreparation} from "./runtime-chat-channel";
import {validateTurnStructure} from "./runtime-input";
import {validClarificationPrompt} from "../src/domain/clarification";
import type {RuntimeOperationsStore} from "./runtime-operations";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {TaskParked,type Payload,type TaskStore} from "./task-store";
import type {WorkspaceDiscovery} from "./workspace-discovery-operations";
import type {WorkspaceDiscoveryProjection} from "./workspace-discovery-worker";
import {WorkspaceResearchConflict,type WorkspaceResearchStateStore} from "./workspace-research-state";
import {readWorkspaceDiscoveryResult,validWorkspaceDiscoveryKey,type WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";

export function executorContext(runId:string,body:RuntimeTurnInput):ExecutorLoopContext{
  const query=modelSafeText(body.query);
  assertModelContextSafe(query);
  return {
    runId,conversationId:body.conversationId,turnId:body.turnId,query,
    config:body.config,discoveryTool:executorDiscoveryTool,...(body.serverProductClarification?{clarification:{originalQuestion:body.serverProductClarification.originalQuestion,question:body.serverProductClarification.question,answer:query}}:{}),...(body.serverExecutorInput?{authorized:body.serverExecutorInput}:{}),
  };
}

function answerMessage(value:unknown){
  if(typeof value!=="string"||!value.trim()||Buffer.byteLength(value)>48_000)
    throw Error("执行器没有返回可交付的正文。");
  assertPublicAnswerSafe(value);
  return value.trim();
}

/** The structured decision is preserved; a question is an interrupt, not a final answer. */
export function executorLoopDecisionPayload(decision:ExecutorLoopAnswer|ExecutorLoopClarification):Payload{
 const message=answerMessage(decision.message);
 return {result:{message,...(decision.kind==="clarify"?{clarification:true,clarificationPrompt:decision.prompt}:{})}};
}

/** Saved questions keep their structured card across checkpoint replay. A
 * legacy answer-only checkpoint remains readable without another invocation. */
function finalizedExecutorDecision(finalized:(message:string)=>Payload,message:string,decision:unknown):Payload{
 if(decision&&typeof decision==="object"&&(decision as ExecutorLoopClarification).kind==="clarify"){
  const question=decision as ExecutorLoopClarification;
  if(question.message!==message||!validClarificationPrompt(question.prompt))throw Error("原续接追问结构无法核对。");
  return {result:{...(finalized(message).result as object),...(executorLoopDecisionPayload(question).result as object)}};
 }
 return finalized(message);
}

/** A batch identity is not an operation identity. Keep the authorized source
 * bindings aligned with the material snapshots, including archived legacy data. */
function inheritedMaterialReplies(body:RuntimeTurnInput){
  return (body.serverExecutorInput?.materials??[]).map((result,index)=>{
    const binding=body.serverExecutorInput?.materialContexts?.[index];
    if(!binding||(binding.batchId??binding.operationId)!==result.batchId)
      throw Error("原资料批次缺少对应的真实操作身份。");
    return workspaceDiscoveryReply(binding.operationId,result);
  });
}

export async function prepareExecutorLoop(
  runId:string,body:RuntimeTurnInput,accessKey:unknown,adapter:ExecutorLoopAdapter,
  tasks:TaskStore,discovery:WorkspaceDiscovery,workspaceResearch:Pick<WorkspaceResearchStateStore,"read">,
  product?:{operations:RuntimeOperationsStore;sources?:ExecutorSourceRequest},
):Promise<ChatPreparation>{
  const issue=await validateTurnStructure(tasks,body);
  if(issue)return {error:issue};
  if(!validWorkspaceDiscoveryKey(accessKey))return {error:"本轮需要原工作台操作凭据。"};
  const snapshot=await workspaceResearch.read(body.conversationId);
  let executorAuthority:import("./executor-run-authority").ExecutorRunAuthority|undefined;
  if(product&&adapter.capabilities?.approvedContext){
    if(snapshot.range&&!body.serverWorkspaceResearch)return {error:"请按服务端原动作与修订明确采用当前会话研究范围。"};
    let sources:Awaited<ReturnType<typeof executorAuthorizedSources>>;
    try{sources=await executorAuthorizedSources(product.operations,tasks,body.conversationId,body.previousTaskId,product.sources);}
    catch{throw new WorkspaceDiscoveryConflict(404,"DISCOVERY_OPERATION_NOT_FOUND","找不到本轮获准引用的原资料。");}
    body.serverExecutorInput={researchRevision:snapshot.revision,...(body.serverWorkspaceResearch&&snapshot.range?{scope:modelSafeValue(snapshot.range.scope)}:{}),
      materials:sources.materials,materialContexts:sources.materialContexts,...(sources.history.length?{history:sources.history}:{})};
    const privateKeys=[accessKey,product.sources?.discoveryReference?.accessKey,product.sources?.discoveryRunReference?.accessKey].filter((key):key is string=>typeof key==="string");
    const modelInput=JSON.stringify({query:body.query,authorized:body.serverExecutorInput,clarification:executorContext(runId,body).clarification});
    if(privateKeys.some(key=>modelInput.includes(key)))throw new WorkspaceDiscoveryConflict(409,"DISCOVERY_QUERY_REQUIRES_REDACTION","请移除正文或资料中的原操作凭据信息。");
    executorAuthority={accessHash:executorAccessHash(accessKey),sources:sources.sources,...(sources.parentRunId?{parentRunId:sources.parentRunId}:{})};
  }
  const context=executorContext(runId,body);
  return {kind:"foreground",...(executorAuthority?{executorAuthority}:{}),async run(id,signal){
    if(id!==runId)throw Error("原执行器与运行不匹配。");
    let pending:ExecutorLoopPending|undefined;
    try{
      const outcome=await adapter.start(context,async raw=>{
        signal.throwIfAborted();
        const call=readExecutorLoopTool(raw);
        if(!call)throw Error("原执行器提出的资料查找参数无效。");
        if(snapshot.range&&!adapter.capabilities?.approvedContext)throw Error("本轮资料委托需要明确采用会话研究范围。");
        pending=await discovery.admitExecutorCycleTool({
          cycleId:0,completion:call.completion,cancelScope:call.cancelScope,
          runId,conversationId:body.conversationId,turnId:body.turnId,expectedRevision:snapshot.revision,
          accessKey,callId:call.callId,query:call.query,continuation:call.continuation,
          adapter:{kind:adapter.kind,revision:adapter.revision},
        });
        return pending;
      },signal);
      if(pending){await discovery.sealExecutorCycle(runId,0,outcome.kind==="answer"?{kind:"answer",message:answerMessage(outcome.message)}:undefined);return {kind:"handed-off"};}
      signal.throwIfAborted();
      if(outcome.kind==="handed-off")throw Error("执行器未交付已受理操作或正文。");
      const inherited=inheritedMaterialReplies(body);
      const latest=inherited.at(-1);
      return {kind:"reply",payload:{result:{...latest,...(executorLoopDecisionPayload(outcome).result as object),...(inherited.length?{workspaceDiscoveries:inherited.map(item=>item.workspaceDiscovery),
        answerNotes:{...latest!.answerNotes,references:inherited.flatMap(item=>item.answerNotes.references),webSources:inherited.flatMap(item=>item.answerNotes.webSources)}}:{})}}};
    }catch(error){
      // A committed handoff still owns the run if native acknowledgement or settling fails.
      if(pending)return {kind:"handed-off"};
      if(error instanceof ExecutorLoopAdmissionRejected)return {kind:"reply",payload:{error:error.message,code:error.code}};
      if(error instanceof WorkspaceResearchConflict)return {kind:"reply",payload:{error:error.message,code:error.code}};
      throw error;
    }
  }};
}

/** The first version does not replace a workflow with an explicit parent, attachment or browser action. */
export function executorLoopForInput(adapters:ExecutorLoopAdapters|undefined,input:unknown){
  if(!adapters||!input||typeof input!=="object")return;
  const body=input as RuntimeTurnInput;
  const adapter=selectExecutorLoopAdapter(adapters,body.config);
  if(!adapter||!body.context||body.questionDecision||body.clarificationReply||body.clarificationAnswer&&!body.serverProductClarification||body.serverWorkspaceResearchAction||
    Object.hasOwn(input,"observationCheck")||body.context.layerObservationRef||body.context.caseId||body.context.citation)return;
  if(!adapter.capabilities?.approvedContext&&(body.previousTaskId||body.serverWorkspaceResearch||body.context.attachedScope?.length||body.context.selection))return;
  if(adapter.capabilities?.approvedContext&&body.context.attachedScope?.some(scope=>scope.kind!=="grid"||!body.serverWorkspaceResearch))return;
  return {adapter,body};
}

export function workspaceDiscoveryExecutorProjection(
  chat:Pick<PostgresChatMessages,"queueExecutorLoopResumeInTransaction">,
  direct:WorkspaceDiscoveryProjection=projectWorkspaceDiscoveryRun,
):WorkspaceDiscoveryProjection{
  return async(db:PoolClient,runId:string,status:"complete"|"failed",result?:WorkspaceDiscoveryResult,operationId?:string)=>{
    const queued=await chat.queueExecutorLoopResumeInTransaction(db,runId,status,result,operationId);
    return queued??await direct(db,runId,status,result);
  };
}

export async function resumeExecutorLoop(
  task:{id:string;body:RuntimeTurnInput;checkpoint:Payload},signal:AbortSignal,
  tasks:Pick<TaskStore,"saveStep"|"park">,operations:Pick<RuntimeOperationsStore,"read">&Partial<RuntimeOperationsStore>|undefined,adapters:ExecutorLoopAdapters|undefined,handoff:unknown,discovery?:WorkspaceDiscovery,
):Promise<Payload|TaskParked>{
  const {id,body,checkpoint}=task;
  if(Number.isSafeInteger(checkpoint.cycleId))return resumeExecutorCycle(task,signal,tasks,operations,adapters,discovery);
  const original=readExecutorLoopHandoff(handoff);
  const detached={error:"原执行器续接记录无法核对。",code:"EXECUTOR_RESUME_BINDING_INVALID"};
  if(!original||checkpoint.kind!==executorLoopCheckpointKind||checkpoint.operationId!==original.operationId)return detached;
  const operation=await operations?.read(original.operationId);
  if(!operation||operation.kind!=="discover-materials"||operation.runId!==id||operation.activeRunId!==id||
    operation.conversationId!==body.conversationId||operation.turnId!==body.turnId||operation.activeTurnId!==body.turnId||
    operation.input.executorCallId!==original.executorLoop.callId||
    (operation.status!=="complete"&&operation.status!=="failed"))return detached;
  const result=readWorkspaceDiscoveryResult(operation.result?.result);
  if(operation.status==="complete"&&!result||result&&result.batchId!==operation.operationId)return detached;

  const retained=result?workspaceDiscoveryReply(operation.operationId,result):undefined;
  const finalized=(message:string):Payload=>({result:{...retained,message,...(retained?{answerNotes:{
    ...retained.answerNotes,executor:body.config.executor+" · "+body.config.model,
  }}:{})}});
  if(Object.hasOwn(checkpoint,"answer"))
    return checkpoint.resumeStarted===true?finalizedExecutorDecision(finalized,answerMessage(checkpoint.answer),checkpoint.decision):detached;
  if(checkpoint.resumeStarted===true)return {
    error:"原执行器已开始续接，结果待核实。",code:"EXECUTOR_RESUME_UNCONFIRMED",...(retained?{result:retained}:{}),
  };
  const accept=original.executorLoop;
  const adapter=selectExecutorLoopAdapter(adapters,body.config);
  if(!adapter||adapter.kind!==accept.adapter.kind||adapter.revision!==accept.adapter.revision)return {
    error:"原执行器版本暂不可用。",code:"EXECUTOR_RESUME_ADAPTER_UNAVAILABLE",...(retained?{result:retained}:{}),
  };
  const started={...checkpoint,resumeStarted:true};
  signal.throwIfAborted();
  if(!await tasks.saveStep?.(id,started))return new TaskParked();
  try{
    const reply=await adapter.resume(executorContext(id,body),{
      continuation:accept.continuation,operationId:operation.operationId,
      callId:accept.callId,status:operation.status,...(result?{result}:{}),
    },AbortSignal.any([signal,AbortSignal.timeout(120_000)]));
    signal.throwIfAborted();
    if(reply.kind==="handed-off")throw Error("执行器没有完成原回执后的答复。");
    const message=answerMessage(reply.message);
    if(!await tasks.saveStep?.(id,{...started,answer:message,decision:reply}))return new TaskParked();
    return finalizedExecutorDecision(finalized,message,reply);
  }catch{
    signal.throwIfAborted();
    return {error:"原执行器未完成回执后的答复。",code:"EXECUTOR_RESUME_FAILED",...(retained?{result:retained}:{})};
  }
}


/** Cycle identities survive process replacement; no model call is repeated after
 * a saved start marker. Operation receipts and native session readiness are
 * independent persisted facts. */
async function resumeExecutorCycle(
  {id,body,checkpoint}:{id:string;body:RuntimeTurnInput;checkpoint:Payload},signal:AbortSignal,
  tasks:Pick<TaskStore,"saveStep"|"park">,operations:(Pick<RuntimeOperationsStore,"read">&Partial<RuntimeOperationsStore>)|undefined,
  adapters:ExecutorLoopAdapters|undefined,discovery:WorkspaceDiscovery|undefined,
):Promise<Payload|TaskParked>{
  const cycleId=Number(checkpoint.cycleId),adapter=selectExecutorLoopAdapter(adapters,body.config);
  const cycle=await operations?.executorCycle?.(id,cycleId);
  const invalid={error:"原执行器调用阶段无法核对。",code:"EXECUTOR_RESUME_BINDING_INVALID"};
  if(!cycle||!cycle.operations.length||!operations?.listForRun||!discovery)return invalid;
  const all=(await operations.listForRun(id)).sort((a,b)=>Number(a.input.executorCycle)-Number(b.input.executorCycle)||
    Number(a.input.executorCallOrder)-Number(b.input.executorCallOrder)||a.operationId.localeCompare(b.operationId));
  const phase=all.filter(op=>op.input.executorCycle===cycleId);
  const bindings=phase.map(op=>readExecutorLoopHandoff({kind:"workspace-discovery",operationId:op.operationId,cycleId,executorLoop:op.input.executorLoop}));
  if(bindings.some((binding,i)=>!binding||phase[i].runId!==id||phase[i].activeRunId!==id||phase[i].conversationId!==body.conversationId||
    phase[i].turnId!==body.turnId||phase[i].activeTurnId!==body.turnId||phase[i].input.executorCallId!==binding.executorLoop.callId||
    binding.executorLoop.adapter.kind!==body.config.executor||binding.executorLoop.adapter.revision!==bindings[0]?.executorLoop.adapter.revision))return invalid;
  if(phase.some(op=>{
    const result=readWorkspaceDiscoveryResult(op.result?.result);
    return op.status==="complete"&&!result||op.result?.result!==undefined&&(!result||result.batchId!==op.operationId||result.query!==op.input.query);
  }))return invalid;
  const selected=bindings[0]!;
  const inherited=inheritedMaterialReplies(body);
  const retained=[...inherited,...all.flatMap(op=>{
    const result=readWorkspaceDiscoveryResult(op.result?.result);
    return result&&result.batchId===op.operationId&&result.query===op.input.query?[workspaceDiscoveryReply(op.operationId,result)]:[];
  })].filter((item,index,list)=>list.findIndex(other=>other.workspaceDiscovery.operationId===item.workspaceDiscovery.operationId)===index);
  const finalized=(message:string):Payload=>{
    const latest=retained.at(-1),references=retained.flatMap(result=>result.answerNotes.references),webSources=retained.flatMap(result=>result.answerNotes.webSources);
    return {result:{...latest,message,workspaceDiscoveries:retained.map(result=>result.workspaceDiscovery),
      ...(latest?{answerNotes:{...latest.answerNotes,references,webSources,executor:body.config.executor+" · "+body.config.model}}:{})}};
  };

  const park=async(next:Payload=checkpoint)=>{
    signal.throwIfAborted();
    await tasks.park?.(id,next,Date.now()+200);
    return new TaskParked();
  };
  if(!adapter||adapter.kind!==selected.executorLoop.adapter.kind||adapter.revision!==selected.executorLoop.adapter.revision)
    return {error:"原执行器版本暂不可用。",code:"EXECUTOR_RESUME_ADAPTER_UNAVAILABLE"};
  const priorReceiptFor=(targetCycle:number):ExecutorLoopReceipt|undefined=>{
    if(targetCycle===0)return;
    const previous=all.filter(op=>op.input.executorCycle===targetCycle-1&&op.input.executorCompletion!=="independent");
    if(!previous.length)return;
    const receipts:ExecutorLoopReceipt[]=[];
    for(const op of previous){
      const binding=readExecutorLoopHandoff({kind:"workspace-discovery",operationId:op.operationId,executorLoop:op.input.executorLoop});
      const result=readWorkspaceDiscoveryResult(op.result?.result);
      if(!binding||binding.executorLoop.adapter.kind!==adapter.kind||binding.executorLoop.adapter.revision!==adapter.revision||
        op.runId!==id||op.activeRunId!==id||op.conversationId!==body.conversationId||op.turnId!==body.turnId||op.activeTurnId!==body.turnId||
        op.input.executorCallId!==binding.executorLoop.callId||(op.status!=="complete"&&op.status!=="failed")||
        op.status==="complete"&&!result||op.result?.result!==undefined&&(!result||result.batchId!==op.operationId||result.query!==op.input.query))
        throw new ExecutorLoopAdmissionRejected("EXECUTOR_RESUME_BINDING_INVALID","原受理决策的完整原回执无法核对。");
      receipts.push({operationId:op.operationId,callId:binding.executorLoop.callId,continuation:binding.executorLoop.continuation,status:op.status,...(result?{result}:{})});
    }
    return {...receipts[0],resumeId:id+":"+(targetCycle-1),receipts};
  };
  const authorizeFor=(targetCycle:number,reconcile=false)=>async(raw:unknown)=>{
    signal.throwIfAborted();
    const call=readExecutorLoopTool(raw);if(!call)throw Error("原执行器提出的资料参数无效。");
    const base=all[0];
    return discovery.admitExecutorCycleTool({runId:id,conversationId:body.conversationId,turnId:body.turnId,
      expectedRevision:Number(base.input.researchRevision),accessKey:"",authorizationOperationId:base.operationId,
      cycleId:targetCycle,query:call.query,callId:call.callId,continuation:call.continuation,reconcile,
      adapter:{kind:adapter.kind,revision:adapter.revision},completion:call.completion,cancelScope:call.cancelScope});
  };
  const seal=async(targetCycle:number,outcome?:Payload):Promise<boolean>=>{
    try{return await discovery.sealExecutorCycle(id,targetCycle,outcome);}
    catch(error){
      if(error instanceof ExecutorLoopAdmissionInterrupted)return false;
      throw error;
    }
  };
  if(!cycle.ready){
    try{
      const restored=await adapter.reconcile?.(executorContext(id,body),cycleId,authorizeFor(cycleId,true),signal,priorReceiptFor(cycleId));
      if(restored){
        if(!await seal(cycleId,restored.kind==="answer"?{kind:"answer",message:answerMessage(restored.message)}:undefined))return new TaskParked();
        // Re-read every binding and dependency after the missing admissions committed.
        return resumeExecutorCycle({id,body,checkpoint},signal,tasks,operations,adapters,discovery);
      }
    }catch(error){
      signal.throwIfAborted();
      if(error instanceof ExecutorLoopAdmissionRejected)return {error:error.message,code:error.code,result:finalized("资料操作未获受理，保留已经取得的资料。").result};
      if(error instanceof ExecutorLoopAdmissionInterrupted)return new TaskParked();
      if(Date.now()>=Number(cycle.ready_deadline))return {error:"原持久决策的资料受理恢复未完成，原操作已保留。",code:"EXECUTOR_ADMISSION_RECOVERY_UNCONFIRMED",result:finalized("").result};
      return park({...checkpoint,admissionRecoveryError:"EXECUTOR_ADMISSION_RECOVERY_RETRY"});
    }
    if(!(await Promise.all(bindings.map(binding=>adapter.ready?.(executorContext(id,body),binding!.executorLoop.continuation,signal)))).every(Boolean)){
      if(Date.now()>=Number(cycle.ready_deadline))return {error:"原执行器会话未能确认停驻，原操作资料已保留。",code:"EXECUTOR_SESSION_UNCONFIRMED",result:finalized("执行器会话未确认停驻。").result};
      return park();
    }
    if(!await seal(cycleId))return new TaskParked();
  }
  const dependent=phase.filter(op=>op.input.executorCompletion!=="independent");
  if(dependent.some(op=>op.status==="cancelled"))return {error:"本轮依赖的资料操作已取消。",code:"EXECUTOR_DEPENDENCY_CANCELLED",result:finalized("资料操作已取消，保留已经取得的资料。").result};
  if(dependent.some(op=>op.status!=="complete"&&op.status!=="failed"))return park();
  // Answers produced while admitting these operations have not seen their
  // receipts. Only independent work permits an immediate available answer.
  if(!dependent.length){
    if(cycle.outcome?.kind==="answer")return finalized(answerMessage(cycle.outcome.message));
    // Older product v1 stored an operations-only handoff and could seal before
    // a crash. Confirm those exact admissions; a sealed cycle cannot add work.
    try{
      const confirmed=await adapter.reconcile?.(executorContext(id,body),cycleId,async()=>{throw new ExecutorLoopAdmissionInterrupted("已停驻阶段不能新增操作。");},signal,priorReceiptFor(cycleId));
      if(confirmed?.kind==="answer"){
        if(!await seal(cycleId,{kind:"answer",message:answerMessage(confirmed.message)}))return new TaskParked();
        return finalized(answerMessage(confirmed.message));
      }
    }catch(error){
      signal.throwIfAborted();
      if(error instanceof ExecutorLoopAdmissionRejected)return {error:error.message,code:error.code,result:finalized("").result};
      if(error instanceof ExecutorLoopAdmissionInterrupted)return invalid;
      if(Date.now()<Number(cycle.ready_deadline))return park({...checkpoint,admissionRecoveryError:"EXECUTOR_ADMISSION_RECOVERY_RETRY"});
      return {error:"原独立资料操作的受理确认暂无法恢复。",code:"EXECUTOR_ADMISSION_RECOVERY_UNCONFIRMED",result:finalized("").result};
    }
    return {error:"执行器未交付独立操作之后的答复。",code:"EXECUTOR_INDEPENDENT_ANSWER_REQUIRED"};
  }
  // An independent operation is not a hidden dependency. An executor which
  // handed off only detached work must deliver an answer on its next session.
  const received=(dependent.length?dependent:phase.filter(op=>op.status==="complete"||op.status==="failed"));
  if(!received.length)return park();
  const receipts:ExecutorLoopReceipt[]=received.map(op=>{
    const binding=readExecutorLoopHandoff({kind:"workspace-discovery",operationId:op.operationId,executorLoop:op.input.executorLoop})!;
    const result=readWorkspaceDiscoveryResult(op.result?.result);
    if(op.status==="complete"&&(!result||result.batchId!==op.operationId||result.query!==op.input.query))throw Error("原操作结果身份不匹配。");
    return {operationId:op.operationId,callId:binding.executorLoop.callId,continuation:binding.executorLoop.continuation,
      status:op.status as "complete"|"failed",...(result?{result}:{})};
  });
  const receipt:ExecutorLoopReceipt={...receipts[0],resumeId:id+":"+cycleId,receipts};
  const receiptFingerprint=executorLoopReceiptFingerprint(receipt);
  const originalDispatch=checkpoint.resumeStarted===true&&checkpoint.resumeId===receipt.resumeId&&
    checkpoint.receiptFingerprint===receiptFingerprint;
  const next=await operations.executorCycle?.(id,cycleId+1);
  const nextOperations=next?.operations??[];
  const nextValid=(candidate:typeof next)=>!candidate?.operations.some(op=>{
    const binding=readExecutorLoopHandoff({kind:"workspace-discovery",operationId:op.operationId,cycleId:cycleId+1,executorLoop:op.input.executorLoop});
    const base=all[0];
    return !binding||op.input.executorCycle!==cycleId+1||op.kind!=="discover-materials"||op.runId!==id||op.activeRunId!==id||
      op.conversationId!==body.conversationId||op.turnId!==body.turnId||op.activeTurnId!==body.turnId||
      op.input.executorCallId!==binding.executorLoop.callId||binding.executorLoop.adapter.kind!==adapter.kind||
      binding.executorLoop.adapter.revision!==adapter.revision||op.input.researchRevision!==base.input.researchRevision||
      op.input.accessHash!==base.input.accessHash||!isDeepStrictEqual(op.input.scope,base.input.scope);
  });
  if(!nextValid(next))return invalid;
  const advance=async(candidate:NonNullable<typeof next>,unconfirmed:boolean):Promise<Payload|TaskParked>=>{
    if(!nextValid(candidate)||!candidate.operations.length)return invalid;
    if(unconfirmed&&!await operations.recordExecutorCycleRecovery?.(id,cycleId,{
      state:"unconfirmed",resumeId:receipt.resumeId!,receiptFingerprint,nextCycleId:cycleId+1,
    }))return new TaskParked();
    return park({kind:executorLoopCheckpointKind,cycleId:cycleId+1,operationId:candidate.operations[0].operationId});
  };
  if(!nextOperations.length&&Object.hasOwn(checkpoint,"answer")&&originalDispatch&&
    checkpoint.answerReceiptFingerprint===receiptFingerprint)return finalizedExecutorDecision(finalized,answerMessage(checkpoint.answer),checkpoint.decision);
  const started:Payload={...checkpoint,resumeStarted:true,resumeId:receipt.resumeId,receiptFingerprint,
    admissionRecoveryDeadline:checkpoint.admissionRecoveryDeadline??Date.now()+120_000,
    cancelledResult:finalized("本轮已取消，保留已经取得的原操作资料。").result,failedResult:finalized("原执行器续接结果待核实。").result};
  // A pre-receipt draft must not acquire a receipt binding merely because we
  // save the dispatch marker. Only the adapter's returned decision can set it.
  delete started.answer;
  delete started.answerReceiptFingerprint;
  let handedOff=false;
  const authorize=async(raw:unknown)=>{const pending=await authorizeFor(cycleId+1,true)(raw);handedOff=true;return pending;};
  signal.throwIfAborted();
  if(checkpoint.resumeStarted!==true&&!await tasks.saveStep?.(id,started))return new TaskParked();
  try{
    let restored;
    if(checkpoint.resumeStarted===true&&adapter.reconcile){
      try{restored=await adapter.reconcile(executorContext(id,body),cycleId+1,authorize,signal,receipt);}
      catch(error){
        if(error instanceof ExecutorLoopAdmissionRejected||error instanceof ExecutorLoopAdmissionInterrupted)throw error;
        throw new ExecutorLoopAdmissionRetry("原持久决策受理恢复暂时不可用。");
      }
    }
    const reply=checkpoint.resumeStarted===true
      ?restored??await adapter.recover?.(executorContext(id,body),receipt,signal)
      :await adapter.resume(executorContext(id,body),receipt,AbortSignal.any([signal,AbortSignal.timeout(120_000)]),authorize);
    signal.throwIfAborted();
    // Accepted next work is a durable fact even when the preceding native
    // result is temporarily unreadable. Never replay that preceding invocation.
    const acceptedNext=await operations.executorCycle?.(id,cycleId+1);
    if(nextOperations.length&&!reply)return advance(next!,true);
    if(reply?.kind==="handed-off"||handedOff||acceptedNext?.operations.length){
      if(!acceptedNext?.operations.length)throw Error("执行器没有已受理的后续操作。");
      if(!nextValid(acceptedNext))return invalid;
      if(reply&&!await seal(cycleId+1,reply.kind==="answer"?{kind:"answer",message:answerMessage(reply.message)}:undefined))return new TaskParked();
      return advance(acceptedNext,!reply);
    }
    if(!reply||checkpoint.resumeStarted===true&&!originalDispatch)
      return {error:"原执行器续接结果尚无法核实。",code:"EXECUTOR_RESUME_UNCONFIRMED",result:finalized("").result};
    const message=answerMessage(reply.message);
    if(!await tasks.saveStep?.(id,{...started,answer:message,decision:reply,answerReceiptFingerprint:receiptFingerprint}))return new TaskParked();
    return finalizedExecutorDecision(finalized,message,reply);
  }catch(error){
    signal.throwIfAborted();
    if(error instanceof ModelCapacityUnavailable)return park({...checkpoint,resumeStarted:false});
    if(error instanceof ExecutorLoopAdmissionRejected)return {error:error.message,code:error.code,result:finalized("资料操作未获受理，保留已经取得的资料。").result};
    if(error instanceof ExecutorLoopAdmissionInterrupted)return new TaskParked();
    if(error instanceof ExecutorLoopAdmissionRetry){
      if(Date.now()>=Number(started.admissionRecoveryDeadline))return {error:"原持久决策的资料受理恢复未完成，原操作已保留。",code:"EXECUTOR_ADMISSION_RECOVERY_UNCONFIRMED",result:finalized("").result};
      return park({...started,admissionRecoveryError:"EXECUTOR_ADMISSION_RECOVERY_RETRY"});
    }
    // If authorization committed before the native acknowledgement was lost,
    // preserve the next operation and recover readiness through its descriptor.
    const next=await operations.executorCycle?.(id,cycleId+1);
    if(next?.operations.length)return advance(next,true);
    return {error:"原执行器续接结果待核实。",code:"EXECUTOR_RESUME_UNCONFIRMED",result:finalized("").result};
  }
}
