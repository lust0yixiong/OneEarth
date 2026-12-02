import type {ChatModel} from "../../src/domain/chat-model";
import {acceptsRuntimeModel,configuredModelFor,type ModelRequirements,type RuntimeModel,type RuntimeModelCatalog} from "../runtime-model-catalog";
import {mkdirSync,existsSync,realpathSync,lstatSync} from "node:fs";
import {createHash} from "node:crypto";
import {join} from "node:path";
import {isDeepStrictEqual} from "node:util";
import type {RuntimeOperationsStore} from "../runtime-operations";
import type {RuntimeActionAdapter,RuntimeActionAdapterInput,RuntimeActionAdapterResult} from "../runtime-action-adapter-contract";
import {RuntimeActionExecutionStopped} from "../runtime-action-adapter-contract";
import {buildRuntimeActionPublicInput,publicRuntimeActionReceipt} from "../runtime-action-public-input";
import {RuntimeActionDecisionInvalid,assertRuntimeActionPhase,type RuntimeActionDecision} from "../runtime-action-executor";
import {TaskConflict} from "../task-store";
import {ModelRequestNotSent} from "../model-request-delivery";
import {assertModelContextSafe} from "../model-context-safety";
import {modelExecutionContext} from "../model-execution-context";
import {nativeInvocation} from "./invocation";
import {nativeProviderBridge,NativeBudgetRejected,type NativeProviderObservation,type NativePublicContinuation} from "./provider-bridge";
import {runtimeModelBudgetLimits} from "../runtime-model-budget";
import {nativeCheckpointStore} from "./checkpoint";
import {nativeExecutorConfig,nativeAvailability,type NativeExecutorConfig} from "./config";
import {nativeTools,nativeProposalDecision,nativeRecordedDecision,nativeInstructions,type NativeKind} from "./protocol";
import {runNativeProcess,stopNativeProcess} from "./process";

export {nativeRuntimeActionSchema} from "./checkpoint";
export function createNativeRuntimeActionAdapters(operations:RuntimeOperationsStore,catalog:RuntimeModelCatalog,configs:NativeExecutorConfig[]=[nativeExecutorConfig("codex"),nativeExecutorConfig("claude")]):RuntimeActionAdapter[]{
 const checkpoints=nativeCheckpointStore(operations);
 return configs.map(config=>create(config.kind,config));
 function create(kind:NativeKind,config:NativeExecutorConfig):RuntimeActionAdapter{
  const identity={id:kind==="codex"?"codex-native":"claude-code-native",revision:kind==="codex"?"codex-native.v1":"claude-code-native.v1"};
  const requires:ModelRequirements={protocol:kind==="codex"?"responses":"messages",capability:"tool-calling"};
  const lookup=(choice:ChatModel)=>{
   const model=configuredModelFor(catalog,kind,choice);
   if(!model||!acceptsRuntimeModel(requires,model))throw new TaskConflict("原模型配置不存在或协议不匹配。");
   return model;
  };
  const metadata=(choice:ChatModel,model:RuntimeModel,endpoint=model.endpoint)=>({
   executorVersion:config.version,binarySha256:config.sha256,model:model.modelId,
   providerMode:endpoint.startsWith("https:")?"official-https":"fixed-loopback",
   transportRevision:createHash("sha256").update(endpoint).digest("hex"),
   ...(choice.modelServiceId?{modelServiceId:model.modelServiceId,modelRevision:model.revision}:{}),
  });
  function assertBinding(input:RuntimeActionAdapterInput){
   const choice=input.binding.config,model=lookup(choice),saved=input.binding.adapter.metadata;
   const same=isDeepStrictEqual(saved,metadata(choice,model))||
    !choice.modelServiceId&&isDeepStrictEqual(saved,metadata(choice,model,model.endpoint.replace(/\/$/u,"")));
   if(input.binding.adapter.id!==identity.id||input.binding.adapter.revision!==identity.revision||!same)
    throw new TaskConflict("原生执行器原版本、模型或二进制绑定不匹配。");
   return model;
  }
  return {
   selection:{executorId:kind,requires},
   capabilities:{identity,executor:kind,transport:kind==="codex"?"codex-app-server":"claude-stream-json",actions:["find_materials","query_catalogue","adopt_research_range","clear_research_range","present_catalogue"],inputs:["query","authorized-history","human-answer","selected-scope","case-observation","layer-observation"],tools:"native-mcp",continuation:"full-current-receipts",recovery:"application-checkpoint-only",stop:"local-process-group",usage:"cli-observed",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},
   accepts:choice=>choice.executor===kind&&(!choice.provider||choice.provider==="native")&&choice.endpoint===undefined,
   available:()=>nativeAvailability(config),
   bindingMetadata:choice=>metadata(choice,lookup(choice)),
   async recover(input){assertBinding(input);return checkpoints.recover(input);},
   async stop(binding,_reason){
    if(binding.adapter.id!==identity.id||binding.adapter.revision!==identity.revision)return {state:"unconfirmed",mode:"local-process-group",supplierCancellation:"unconfirmed"};
    const records=await checkpoints.processes(binding.sessionId),states=[];
    for(const record of records)states.push(await stopNativeProcess(record));
    return {state:states.includes("unconfirmed")?"unconfirmed":states.includes("stopped")?"stopped":"not-running",mode:"local-process-group",supplierCancellation:"unconfirmed"};
   },
   async decide(input,signal){
    const model=assertBinding(input);signal.throwIfAborted();
    const availability=nativeAvailability(config);if(!availability.available||!model.token&&!model.anonymous)throw new ModelRequestNotSent("configuration","native-runtime-availability");
    let publicInput:ReturnType<typeof buildRuntimeActionPublicInput>,tools:ReturnType<typeof nativeTools>,originalReceipts:Array<{phase:number;receipts:unknown[]}>;
    const prior=input.phase?input.prior.find(row=>row.phase===input.phase-1)?.metadata?.native:undefined;
    if(input.phase&&(!prior||!prior.turnId||!prior.rootTurnId||prior.executorVersion!==config.version||prior.binarySha256!==config.sha256||prior.model!==model.modelId))throw new TaskConflict("原生执行器原会话检查点尚未确认；不会新建或重发原模型请求。");
    try{
     publicInput=buildRuntimeActionPublicInput(input);
     originalReceipts=input.prior.flatMap(row=>{
      const saved=row.input as {receipts?:import("../../src/domain/runtime-action").RuntimeActionReceipt[]};
      return saved?.receipts?.length?[{phase:row.phase,receipts:saved.receipts.map(publicRuntimeActionReceipt)}]:[];
     });
     tools=nativeTools(input.binding,input.context,!!prior,originalReceipts.map(p=>p.phase));
     assertModelContextSafe(JSON.stringify({instructions:nativeInstructions,input:publicInput,tools,originalReceipts}));
    }catch{throw new ModelRequestNotSent("input","native-runtime-public-input");}
    const existing=await checkpoints.inspect(input);if(existing?.result)return existing.result;
    if(existing)throw new TaskConflict("原生调用结果尚未确认；不会自动启动或续接模型。");
    const knownHistory=await checkpoints.history(input),humanContinuation=input.humanAnswer!==undefined&&input.prior.at(-1)?.decision?.kind==="clarify";
    const root=realpathSync(config.stateRoot!);
    if(lstatSync(config.stateRoot!).isSymbolicLink())throw new ModelRequestNotSent("configuration","native-runtime-state-root");
    const runDirectory=join(root,input.binding.sessionId),directory=join(runDirectory,"phase-"+input.phase);
    // Each original runtime session owns one isolated native profile. Existing
    // local state is required for resume; absence never starts a replacement.
    if(prior&&(!existsSync(join(runDirectory,"config"))||[runDirectory,join(runDirectory,"config")].some(path=>lstatSync(path).isSymbolicLink()||!lstatSync(path).isDirectory())))throw new TaskConflict("原生执行器原会话本地状态缺失；不会创建替代会话。");
    const proposals:Array<{decision:RuntimeActionDecision;nativeCallId:string;toolName:string;arguments:unknown}>=[];
    const command={kind,binary:config.binary,model:model.modelId,runDirectory,directory,timeoutMs:config.timeoutMs,
     input:publicInput,tools,originalReceipts,instructions:nativeInstructions,prior,callId:input.callId,originTurnId:input.binding.originTurnId,activeTurnId:input.context.body?.turnId??input.binding.originTurnId,humanContinuation,requireReceipts:!!prior&&!humanContinuation};
    const visible={input:publicInput,tools,instructions:nativeInstructions},inputBytes=Buffer.byteLength(JSON.stringify(visible));
    const executionId=modelExecutionContext.getStore()?.taskId??input.binding.originRunId;
    let observedRequests:NativeProviderObservation[]=[];
    const terminal=await nativeInvocation(executionId,visible,signal,async(guarded,{attachProcess,reserve})=>{
     const claimed=await checkpoints.claim(input);if(claimed.result)throw new TaskConflict("原调用已完成，请只读恢复原检查点。");if(!claimed.fresh)throw new TaskConflict("原生调用已被领取，不能再次派发。");
     await checkpoints.visibleInput(input,visible);
     if(!prior)mkdirSync(runDirectory,{mode:0o700});mkdirSync(directory,{mode:0o700});
     const reserveOriginal=async(body:Buffer)=>{try{return await reserve(body);}catch(error){
      const budget=await operations.transaction(async db=>(await db.query<{requests:number;input_bytes:number}>("SELECT requests,input_bytes FROM runtime_model_budgets WHERE task_id=$1",[input.binding.budgetOwnerId])).rows[0]);
      if(budget&&(budget.requests>=runtimeModelBudgetLimits.requestCount||budget.input_bytes+body.length>runtimeModelBudgetLimits.totalBytes||body.length>runtimeModelBudgetLimits.requestBytes))throw new NativeBudgetRejected();throw error;
     }};
     const bridge=await nativeProviderBridge(model,directory,guarded,reserveOriginal,tools.map(t=>t.name),[runDirectory,root],publicInput as NativePublicContinuation,knownHistory);observedRequests=bridge.observations;
     try{return await runNativeProcess({...command,endpoint:bridge.endpoint,token:bridge.token},guarded,{
     process:p=>checkpoints.process(input,p),session:value=>checkpoints.session(input,value),attachProcess,
     async proposal(proposal){
      const decision=nativeProposalDecision(proposal,tools);
      if(proposals.some(p=>p.nativeCallId===proposal.nativeCallId))throw new RuntimeActionDecisionInvalid("原生执行器重复提交同一工具调用。");
      if(proposals.length>=8||decision.kind==="clarify"&&proposals.length||proposals.some(p=>p.decision.kind==="clarify"))throw new RuntimeActionDecisionInvalid("原生阶段不能混合澄清和操作。");
      const prospective=decision.kind==="operations"?{kind:"operations" as const,operations:[...proposals.flatMap(p=>p.decision.kind==="operations"?p.decision.operations:[]),...decision.operations]}:decision;
      assertRuntimeActionPhase(prospective);
      await checkpoints.proposal(input,proposal);
      proposals.push({decision,nativeCallId:proposal.nativeCallId,toolName:proposal.toolName,arguments:proposal.arguments});
      return {status:"proposal-recorded",admitted:false,nativeCallId:proposal.nativeCallId,instruction:"Runtime has only recorded this proposal. End this turn. Durable acceptance and actual results arrive in the original-session continuation."};
     },
    });}catch(error){if(bridge.blockedBudgetRequests){const facts={phaseOutcome:bridge.observations.length?"unknown" as const:"not-sent" as const,forwardedRequests:bridge.observations.length,blockedRequests:bridge.blockedBudgetRequests,proposalsRecorded:proposals.length};await checkpoints.executionStop(input,facts);throw new RuntimeActionExecutionStopped("MODEL_BUDGET_EXCEEDED",facts);}throw error;}finally{await bridge.close();}});
    signal.throwIfAborted();
    // Any proposal makes this phase's pre-receipt prose ineligible for delivery.
    let decision:RuntimeActionDecision;try{decision=nativeRecordedDecision(proposals,tools,terminal.text);}catch{throw new RuntimeActionDecisionInvalid("原生执行器实际工具提案或答复格式无效。");}
    const allUsage=observedRequests.length>0&&observedRequests.every(r=>r.inputTokens!==undefined&&r.outputTokens!==undefined),inputTokens=allUsage?observedRequests.reduce((sum,r)=>sum+r.inputTokens!,0):undefined,outputTokens=allUsage?observedRequests.reduce((sum,r)=>sum+r.outputTokens!,0):undefined;
    const result:RuntimeActionAdapterResult={decision,native:{sessionId:terminal.sessionId,threadId:terminal.sessionId,turnId:terminal.turnId,rootTurnId:terminal.rootTurnId,...(terminal.parentTurnId?{parentTurnId:terminal.parentTurnId}:{}),inputFingerprint:checkpoints.fingerprint(input),phaseCallId:input.callId,executorVersion:config.version,binarySha256:config.sha256,model:model.modelId,
     toolCalls:proposals.flatMap((p,index)=>p.decision.kind==="operations"?[{operationIndex:index,nativeCallId:p.nativeCallId,toolName:p.toolName}]:[])},
     usage:{source:model.endpoint.startsWith("https:")?"provider-response":"fixed-loopback",invocationCount:1,requestCount:observedRequests.length,inputBytes,...(Number.isSafeInteger(inputTokens)&&Number.isSafeInteger(outputTokens)?{inputTokens,outputTokens}:{})}};
    await checkpoints.complete(input,result,terminal);return result;
   },
  };
 }
}
