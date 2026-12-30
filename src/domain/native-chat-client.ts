import type {RunAccess} from "./account-history";
import {accountSignal,hasAccount,guardedChatFetch} from "./account-runtime";
import {advanceConflictError,validAdvanceProof} from "./advance-client";
import type {HistoryReply} from "./history-reply";
import {readResearchFocus,researchFocusEventName,type ResearchFocus} from "./research-region";
import {modelProfileAccessHeader} from "./user-model-profile";
import {chatModelProfileOwner} from "./user-model-profile-client";
import {workspaceCollectionSnapshotPath} from "./workspace-collection-action";
import {fitNativeChatWorkspaceContext} from "./native-chat-request-size";
import {HttpAgent, type AgentSubscriber} from "@ag-ui/client";
import type {Message as AgUiMessage,ResumeEntry,ToolCall} from "@ag-ui/core";
import {ChatResponseError,type ChatPhase} from "./chat-response";
import {readResearchProgress,readResearchProgressState,type ResearchProgress} from "./native-agui-research-progress";
import {nativeAgUiStepLabel,type NativeAgUiStep} from "./native-agui-progress";
import type {RuntimePhase} from "./runtime-status";
import {nativeAgUiPath, nativeAgUiProtocolVersion, oneEarthAgUiVersion, readOneEarthAgUiInterruptRecord, readOneEarthAgUiResult,readOneEarthAgUiEnding,
  type OneEarthAgUiForwardedProps, type OneEarthAgUiInterruptRecord} from "./native-ag-ui";
import {readResearchDelivery,type ResearchDelivery} from "./research-delivery";
import {acquireTaskAccess,parseResearchRecord,loadResearchRecord,readRecordWorkspaceReceipt,researchRecordId,type ResearchRecord} from "./runtime-client";
import {matchesWorkspaceToolCall,nativeWorkspaceTool,nativeWorkspaceToolName,readPendingWorkspaceTools,readWorkspaceToolRecord,
  unverifiedWorkspaceToolResult,workspaceToolCall,workspaceToolCallId,workspaceToolCallsPath,workspaceToolResult} from "./native-workspace-tool";
import {workspaceObservationTarget} from "./workspace-published-layer";
import type {WorkspaceReceipt} from "./turn-context";
import {matchesTaskIdentity, readTaskLifecycle, type TaskLifecycle} from "./task-lifecycle-client";
import type {DiscoveryResponse,ProviderReasoningSnapshot} from "./types";
import {nativeSummaryReader} from "./native-summary-client";
import {readWorkspaceActionEffect,workspacePageHeader,type WorkspaceActionEffect} from "./workspace-action-effect";
import {readChatArchiveAccessKey} from "./session-storage";
import {workspaceDiscoveryAccessHeader,validWorkspaceDiscoveryKey} from "./workspace-discovery";

function boundWorkspaceActionEffect(value:unknown,run:ChatRun) {
  const effect=readWorkspaceActionEffect(value,run.runId);
  return effect?.conversationId===run.threadId && effect.turnId===run.turnId ? effect : undefined;
}

function effectsFromSnapshot(snapshot:unknown,run:ChatRun) {
  const oneearth=(snapshot as {oneearth?:{workspaceEffect?:unknown;workspaceEffects?:unknown[]}}|undefined)?.oneearth;
  const values=oneearth?.workspaceEffects??(oneearth?.workspaceEffect?[oneearth.workspaceEffect]:[]);
  return values.flatMap(value=>{const effect=boundWorkspaceActionEffect(value,run);return effect?[effect]:[];});
}


export type ChatRun = {threadId: string; runId: string; turnId: string};
type CompletedChat = {response: DiscoveryResponse; interrupt?: OneEarthAgUiInterruptRecord; record?: ResearchRecord; researchDelivery?:ResearchDelivery; workspaceCall?:ToolCall};
type ResumeConflict = {conflict: true; locationId?: string};
type WorkspaceConflict = {workspaceConflict:true; pendingRuns:string[]};
type PublicStepProgress = {phase:ChatPhase;runtimePhase:RuntimePhase};
const publicStepProgress:Record<NativeAgUiStep,PublicStepProgress> = {
  foreground:{phase:"foreground",runtimePhase:{phase:"executing"}},
  "preparing-model":{phase:"foreground",runtimePhase:{phase:"preparing-model"}},
  "finalizing-answer":{phase:"foreground",runtimePhase:{phase:"finalizing-answer"}},
  "research-queued":{phase:"research",runtimePhase:{phase:"queued"}},
  "research-executing":{phase:"research",runtimePhase:{phase:"executing"}},
  "discovery-wait":{phase:"research",runtimePhase:{phase:"waiting-discovery",operation:"discover"}},
  "source-read-wait":{phase:"research",runtimePhase:{phase:"waiting-discovery",operation:"read"}},
  "discovery-unconfirmed":{phase:"research",runtimePhase:{phase:"waiting-discovery",operation:"discover",acceptance:"unconfirmed"}},
  "source-read-unconfirmed":{phase:"research",runtimePhase:{phase:"waiting-discovery",operation:"read",acceptance:"unconfirmed"}},
  "research-resuming":{phase:"research",runtimePhase:{phase:"resuming"}},
  "executor-wait":{phase:"foreground",runtimePhase:{phase:"waiting-executor"}},
  "workspace-wait":{phase:"research",runtimePhase:{phase:"waiting-workspace"}},
};
type ChatProgress = {
  onAccepted: () => void;
  onDraft: (text: string) => void;
  onSummary: (snapshot: ProviderReasoningSnapshot) => void;
  onResearchProgress: (progress:ResearchProgress) => void;
  onResearchFocus?: (focus:ResearchFocus) => void;
  onWorkspaceEffect?: (effect:WorkspaceActionEffect) => void;
  onStep: (step:PublicStepProgress & {stage:string}) => void;
  onLifecycle: (lifecycle: TaskLifecycle) => void;
};

const refusedStatuses = new Set([400, 401, 403, 404, 406, 410, 413, 415, 422, 429]);
const taskStates = new Set(["queued", "running", "complete", "failed", "cancelled"]);
const sourceRefusals:Readonly<Record<string,string>>={
  EXECUTOR_OBSERVATION_REATTACH_REQUIRED:"当前浏览器不能核验原观测读据的读取权限。原档仍可查看。请重新附加原观测文件和版本后提问。",
  WORKSPACE_COLLECTION_SNAPSHOT_NOT_FOUND:"无法核对本轮原资料集合，请回到原页面重新提交。",
  EXECUTOR_SOURCE_NOT_AUTHORIZED:"无法核对所选原轮的读取权限，请从同一会话的原档重新引用。",
  EXECUTOR_ANSWER_REFERENCE_NOT_FOUND:"无法核对所选原出处，请从同一会话的原答复重新引用。",
  EXECUTOR_ANSWER_REFERENCE_CHANGED:"所选序号或出处与原答复不一致，请重新引用。",
  EXECUTOR_DATASET_FORBIDDEN:"当前工作区已无法使用所选资料，请重新核对。",
  EXECUTOR_DATASET_NOT_FOUND:"无法核对所选数据集的已发布身份，请重新打开原资料后引用。",
  EXECUTOR_DATASET_CHANGED:"所选数据集的身份或版次已变化，请重新打开资料后引用。",
  EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED:"本轮暂时无法核实资料的使用资格，请先重新核对。",
  EXECUTOR_DATASET_UNAVAILABLE:"暂时无法核对数据集的发布记录，请稍后重试。",
  EXECUTOR_DATASET_BATCH_VERSION_UNCONFIRMED:"原批次没有保存版次，请从发布目录重新引用。",
  EXECUTOR_DATASET_VERSION_UNCONFIRMED:"无法核对所选资料的版次，请重新打开资料后引用。",
  DISCOVERY_OPERATION_NOT_FOUND:"无法核对所选资料批次，请从原查找记录重新引用。",
  DISCOVERY_USE_ORIGINAL_OPERATION:"资料查找已受理，请查看原操作。",
  WORKSPACE_ACTION_ID_CONFLICT:"查找编号已对应另一份输入，请核对后重新提交。",
  WORKSPACE_DISCOVERY_UNAVAILABLE:"资料查找暂时不可用。",
  EXECUTOR_CAPABILITY_UNSUPPORTED:"当前对话暂不支持使用所选资料，请保留原资料记录并稍后继续。",
  MODEL_PROFILE_UNKNOWN:"无法读取当前模型服务，请在设置中核对已保存的配置。",
  RUN_ID_CONFLICT:"本轮编号已对应另一份请求，请重新提交。",
};

// Only errors created at these two boundaries carry these meanings. A GET
// or an accepted SSE run can report exactly the same public error code.
const rejectedPosts=new WeakSet<ChatResponseError>();
export function isRejectedChatPost(error:unknown):boolean{
  return error instanceof ChatResponseError && rejectedPosts.has(error);
}
const advanceRefusals=new WeakSet<ChatResponseError>();
const preDispatchFailures=new WeakSet<ChatResponseError>();
export function isDefiniteAdvanceRefusal(error:unknown):boolean{
  return error instanceof ChatResponseError&&advanceRefusals.has(error);
}
export function isBeforeChatPostFailure(error:unknown):boolean{
  return error instanceof ChatResponseError&&preDispatchFailures.has(error);
}

export async function submitNativeChat<T extends object>(
  run: ChatRun, question: string, submission: T,
  abortController: AbortController, progress: ChatProgress, accessKey:string, resume?: ResumeEntry,
  toolMessages:AgUiMessage[]=[], workspacePageToken?:string, beforeChatPost?:()=>void,
): Promise<CompletedChat | ResumeConflict | WorkspaceConflict | undefined> {
  const supplied=submission as {identityVersion?:unknown;advanceProof?:unknown};
  const v2=Object.hasOwn(submission,"identityVersion")||Object.hasOwn(submission,"advanceProof");
  let sent=false;
  let cutoffError:unknown;
  try{
    if(v2){
      if(resume||supplied.identityVersion!==2||!validAdvanceProof(supplied.advanceProof)||!hasAccount())
        throw new ChatResponseError("请核对账号与本轮会话凭据。","ADVANCE_INPUT_INVALID");
      accountSignal.throwIfAborted();
      abortController.signal.throwIfAborted();
    }
    const output=await submitNativeChatOnce(run,question,submission,abortController,progress,accessKey,
      resume,toolMessages,workspacePageToken,v2,()=>{
        try{
          if(v2||beforeChatPost){
            if(v2)accountSignal.throwIfAborted();
            abortController.signal.throwIfAborted();
            beforeChatPost?.();
            abortController.signal.throwIfAborted();
            if(v2)accountSignal.throwIfAborted();
          }
          // From this point a missing receipt MUST go to original-ID lookup.
          sent=true;
        }catch(error){cutoffError=error;throw error;}
      });
    if((v2||beforeChatPost)&&!sent)throw new ChatResponseError("聊天请求尚未发送。","CHAT_NOT_SENT");
    return output;
  }catch(error){
    if(sent||(!v2&&!beforeChatPost))throw error;
    const cause=cutoffError??error;
    const local=cause instanceof ChatResponseError?new ChatResponseError(cause.message,cause.code):
      new ChatResponseError("聊天请求尚未发送，请核对当前输入。","CHAT_NOT_SENT");
    preDispatchFailures.add(local);
    throw local;
  }
}

async function submitNativeChatOnce<T extends object>(
  {threadId, runId, turnId}: ChatRun, question: string, submission: T,
  abortController: AbortController, progress: ChatProgress, accessKey:string, resume:ResumeEntry|undefined,
  toolMessages:AgUiMessage[], workspacePageToken:string|undefined, v2:boolean, markDispatch:()=>void,
): Promise<CompletedChat | ResumeConflict | WorkspaceConflict | undefined> {
  const selected=(submission as {executorSelection?:{modelServiceId?:string}}).executorSelection;
  const profileOwner=chatModelProfileOwner(selected?.modelServiceId);
  const forwardedProps: OneEarthAgUiForwardedProps<T> = {oneearth: {version: oneEarthAgUiVersion,
    submission:workspacePageToken ? {...submission,workspacePage:{token:workspacePageToken}} : submission}};
  const url = new URL(nativeAgUiPath, location.origin).href;
  let posted = false;
  const legacyAccountWrite=!v2&&!resume&&hasAccount();
  let advanceRefusal: ChatResponseError | undefined;
  let originalOnly=false;
  let httpStatus: number | undefined;
  let conflictLocation: string | undefined;
  let workspaceConflict: WorkspaceConflict | undefined;
  let researchConflict: ChatResponseError | undefined;
  let sourceRefusal: ChatResponseError | undefined;
  const sourceRequested=Object.hasOwn(submission,"discoveryAction") || Object.hasOwn(submission,"discoveryReference") ||
    Object.hasOwn(submission,"discoveryRunReference") || Object.hasOwn(submission,"answerReferenceSources") ||
    (submission as {context?:{attachedScope?:{kind:string}[]}}).context?.attachedScope?.some(item=>item.kind==="dataset");
  let startSeen = false;
  let started = false;
  let sealed = false;
  let openStep: string | undefined;
  let assistant = false;
  let textEnded = false;
  let draft = "";
  let tool: {id:string;args:string;ended:boolean}|undefined;
  let invalidTool=false;
  let result: CompletedChat | undefined;
  let failure: ChatResponseError | undefined;
  const agent = new HttpAgent({
    url, threadId, initialMessages: [...toolMessages,{id: turnId, role: "user", content: question}],
    fetch: async (target, options) => {
      if (posted || target !== url || options?.method !== "POST")
        throw Error("本轮只允许一次原生 Chat 提交。");
      posted = true;
      const headers = new Headers(options.headers);
      headers.set(workspaceDiscoveryAccessHeader,accessKey);
      if(profileOwner)headers.set(modelProfileAccessHeader,profileOwner);
      let body=options.body;
      if(v2&&typeof body!=="string")throw new ChatResponseError("无法确认本轮提交正文。","ADVANCE_INPUT_INVALID");
      if(typeof body==="string"){
        try{
          const {largeCollection,body:prepared}=fitNativeChatWorkspaceContext(body);
          body=prepared;
          if(v2){
            const wire=JSON.parse(prepared);
            const data=wire?.forwardedProps?.oneearth?.submission;
            const proof=(submission as {advanceProof?:unknown}).advanceProof;
            if(wire.runId!==runId||wire.threadId!==threadId||data?.identityVersion!==2||
               !validAdvanceProof(data.advanceProof)||!validAdvanceProof(proof)||
               data.advanceProof.version!==proof.version||data.advanceProof.token!==proof.token)
              throw new ChatResponseError("提交凭据与本轮输入不一致。","ADVANCE_INPUT_INVALID");
          }
          if(largeCollection){
            if(!workspacePageToken)throw new ChatResponseError("原资料集合缺少原页面身份，尚未执行。","workspace_collection_page_missing");
            const response=await fetch(workspaceCollectionSnapshotPath(threadId,runId),{
              method:"POST",headers:{"Content-Type":"application/json",[workspaceDiscoveryAccessHeader]:accessKey,[workspacePageHeader]:workspacePageToken},
              body:JSON.stringify({turnId,snapshot:largeCollection}),mode:"same-origin",referrerPolicy:"same-origin",redirect:"error",cache:"no-store",
              signal:AbortSignal.any([abortController.signal,AbortSignal.timeout(10000)]),
            }).catch(error=>{
              if(!v2)throw error;
              throw new ChatResponseError("无法登记本轮原资料集合，尚未执行。","workspace_collection_snapshot_unconfirmed");
            });
            const bound=response.ok&&await response.json().catch(()=>undefined);
            if(!bound||bound.runId!==runId||bound.conversationId!==threadId||bound.turnId!==turnId||bound.revision!==largeCollection.revision)
              throw new ChatResponseError("无法登记本轮原资料集合，尚未执行。","workspace_collection_snapshot_unconfirmed");
          }
        }
        catch(error){if(error instanceof ChatResponseError)sourceRefusal=error;throw error;}
      }
      // WebKit uses the referrer policy to determine Origin for same-origin POSTs.
      const init: RequestInit = {...options,body,headers,mode:"same-origin",referrerPolicy:"same-origin",redirect:"error",cache:"no-store"};
      const response = await guardedChatFetch(target, init, markDispatch);
      httpStatus = response.status;
      if([401,403,404,409,410,422,503].includes(httpStatus)){
        const detail=await response.clone().json().catch(()=>undefined);
        if(v2&&httpStatus===409){
          // A duplicate is never a grant to follow an arbitrary Location.
          // The caller recovers only the originally persisted run.
          if(detail?.code==="RUN_ALREADY_ACCEPTED"){originalOnly=true;return response;}
          if(detail?.code==="RUN_ID_CONFLICT"){
            sourceRefusal=new ChatResponseError("本轮编号已对应另一份输入，请按原编号核对。","RUN_ID_CONFLICT");
            rejectedPosts.add(sourceRefusal);
            return response;
          }
        }
        if(httpStatus===409&&!response.redirected&&!response.headers.has("Location")&&
           detail&&typeof detail==="object"&&!Array.isArray(detail)&&Object.hasOwn(detail,"code")&&
           Object.keys(detail).every(key=>key==="code"||key==="error")&&
           (!Object.hasOwn(detail,"error")||typeof detail.error==="string")){
          // The missing-proof refusal belongs only to a legacy account POST.
          // A v2 request did carry proof. Keep its original-ID recovery path.
          if(legacyAccountWrite&&detail.code==="ADVANCE_REFRESH_REQUIRED"){
            sourceRefusal=new ChatResponseError("本次未提交。请保留输入，刷新页面并核对原研究后再提交。",detail.code);
            return response;
          }
          if(v2){
            advanceRefusal=advanceConflictError(detail.code);
            if(advanceRefusal){advanceRefusals.add(advanceRefusal);return response;}
          }
        }
        // A resumed run uses its saved dataset binding, without resending the attachment.
        const datasetRefusal=resume&&typeof detail?.code==="string"&&detail.code.startsWith("EXECUTOR_DATASET_");
        if((sourceRequested||datasetRefusal||detail?.code==="RUN_ID_CONFLICT"||detail?.code==="EXECUTOR_OBSERVATION_REATTACH_REQUIRED"||detail?.code==="WORKSPACE_COLLECTION_SNAPSHOT_NOT_FOUND") && typeof detail?.code==="string" && Object.hasOwn(sourceRefusals,detail.code)){
          sourceRefusal=new ChatResponseError(sourceRefusals[detail.code],detail.code);
        }else if(detail?.code==="WORKSPACE_TOOL_RESULTS_REQUIRED"){
          const pendingRuns=(Array.isArray(detail.pendingToolCallIds) ? detail.pendingToolCallIds.slice(0,64) : [])
            .flatMap((id:unknown)=>{
              if(typeof id!=="string")return [];
              const run=id.slice("workspace:".length);
              return researchRecordId.test(run) && id===workspaceToolCallId(run) ? [run] : [];
            });
          workspaceConflict={workspaceConflict:true,pendingRuns};
        }else if(detail?.code==="WORKSPACE_REVISION_CONFLICT" || detail?.code==="WORKSPACE_STATE_UNAVAILABLE"){
          researchConflict=new ChatResponseError(
            detail.code==="WORKSPACE_REVISION_CONFLICT"
              ? "会话研究范围已变化，请核对后重新提交。" : "暂时无法核对会话研究范围，请重新提交。",
            detail.code,
          );
        }else if(resume && httpStatus===409){
          const location=response.headers.get("Location");
          if(location!==null){
            const prefix=new URL(url).origin;
            const path=location.startsWith(prefix+"/")?location.slice(prefix.length):location;
            const match=/^\/api\/tasks\/([^/?#]+)$/u.exec(path);
            if(match&&researchRecordId.test(match[1]))conflictLocation=match[1];
            else sourceRefusal=new ChatResponseError("无法核对原确认回执的位置。","RESUME_LOCATION_INVALID");
          }
        }
      }
      return response;
    },
  });
  const readSummary=nativeSummaryReader(runId);
  const subscriber: AgentSubscriber = {
    // Read the whole event sequence so an intervening raw or foreign event breaks a partial group.
    onEvent: ({event})=>{
      if(!started || sealed || abortController.signal.aborted)return;
      const summary=readSummary(event);
      if(summary)progress.onSummary(summary);
    },
    onRunStartedEvent: ({event}) => {
      // OneEarth binds this HTTP response to a single run.
      if(v2&&httpStatus!==200)return;
      if(startSeen){
        started=false;
        result=undefined;
        return;
      }
      startSeen=true;
      started = event.threadId === threadId && event.runId === runId && event.protocolVersion === nativeAgUiProtocolVersion;
      if (started) {
        progress.onAccepted();
        progress.onLifecycle({runtimePhase: {phase: "executing"}});
      }
    },
    onCustomEvent: ({event})=>{
      if(!started||sealed||abortController.signal.aborted||event.subagentRunId!==undefined||event.name!==researchFocusEventName)return;
      const focus=readResearchFocus(event.value);
      if(focus)progress.onResearchFocus?.(focus);
    },
    onStateSnapshotEvent: ({event})=>{
      if(!started || sealed || abortController.signal.aborted ||
        ("subagentRunId" in event && event.subagentRunId!==undefined))return;
      const activity=readResearchProgressState(event.snapshot,runId);
      if(activity)progress.onResearchProgress(activity);
      for(const effect of effectsFromSnapshot(event.snapshot,{threadId,runId,turnId}))progress.onWorkspaceEffect?.(effect);
    },
    onStepStartedEvent: ({event}) => {
      if(!started || sealed || openStep)return;
      const stage=nativeAgUiStepLabel(event.stepName);
      if(!stage)return;
      openStep=event.stepName;
      progress.onStep({...publicStepProgress[event.stepName as NativeAgUiStep],stage});
    },
    onStepFinishedEvent: ({event})=>{
      if(started && !sealed && event.stepName===openStep)openStep=undefined;
    },
    onTextMessageStartEvent: ({event}) => {
      if (started && !sealed && event.messageId === runId && event.role === "assistant") {
        assistant = true;
        textEnded = false;
      }
    },
    onTextMessageContentEvent: ({event}) => {
      if (!started || sealed || !assistant || event.messageId !== runId) return;
      draft += event.delta;
      if (draft.length <= 8000) progress.onDraft(draft);
    },
    onTextMessageEndEvent: ({event}) => {
      if (started && !sealed && assistant && event.messageId === runId) textEnded = true;
    },
    onToolCallStartEvent: ({event})=>{
      if(sealed)return;
      if(!started || !assistant || tool || event.parentMessageId!==runId ||
        event.toolCallId!==workspaceToolCallId(runId) || event.toolCallName!==nativeWorkspaceToolName){
        invalidTool=true;
        return;
      }
      tool={id:event.toolCallId,args:"",ended:false};
    },
    onToolCallArgsEvent: ({event})=>{
      if(sealed)return;
      if(!tool || tool.ended || tool.id!==event.toolCallId || tool.args.length+event.delta.length>32768){
        invalidTool=true;
        return;
      }
      tool.args+=event.delta;
    },
    onToolCallEndEvent: ({event})=>{
      if(sealed)return;
      if(!tool || tool.ended || tool.id!==event.toolCallId){
        invalidTool=true;
        return;
      }
      tool.ended=true;
    },
    onToolCallResultEvent: ()=>{
      // This tool has no browser result on the original response stream.
      if(!sealed)invalidTool=true;
    },
    onRunFinishedEvent: terminal => {
      if (!started || sealed || terminal.event.threadId !== threadId || terminal.event.runId !== runId) return;
      sealed=true;
      if (terminal.outcome === "cancelled") failure = new ChatResponseError("本地任务已取消。", "cancelled");
      if (terminal.outcome === "interrupt") {
        const [item]=terminal.interrupts;
        const response=readOneEarthAgUiResult(terminal.event.result,runId);
        if(!response || !item || terminal.interrupts.length!==1)return;
        const operation=(item as {metadata?:{oneearth?:{operation?:unknown}}}).metadata?.oneearth?.operation;
        const runtimeAction=(item as {metadata?:{oneearth?:{runtimeAction?:unknown}}}).metadata?.oneearth?.runtimeAction;
        const identity={id:item.id,status:"pending",...(operation===undefined ? {} : {operation}),...(runtimeAction===true?{runtimeAction:true}:{})};
        if(item.reason==="oneearth.question-check" && item.message===response.message && !response.clarificationPrompt){
          const interrupt=readOneEarthAgUiInterruptRecord({...identity,kind:"question-check",questionCheck:response.questionCheck},runId);
          if(interrupt?.kind==="question-check" && interrupt.questionCheck.originalQuestion===question)
            result={response,interrupt};
        }else if(item.reason==="oneearth.clarification" && !response.questionCheck && response.clarification===true){
          const interrupt=readOneEarthAgUiInterruptRecord({...identity,prompt:response.clarificationPrompt},runId);
          if(interrupt && interrupt.kind!=="question-check" && item.message===interrupt.prompt.question)
            result={response,interrupt};
        }
        return;
      }
      if (terminal.outcome !== "success") return;
      const ending=readOneEarthAgUiEnding(terminal.result,runId);
      if(!textEnded||!ending||ending.response.message!==draft)return;
      const {response}=ending;
      const outcome=terminal.event.outcome;
      const offered=outcome?.type==="success" ? outcome.pendingToolCallIds : undefined;
      const expected=workspaceToolCall(runId,response);
      const actual:ToolCall|undefined=tool?.ended
        ? {id:tool.id,type:"function",function:{name:nativeWorkspaceToolName,arguments:tool.args}} : undefined;
      const workspaceCall=!invalidTool && offered?.length===1 && offered[0]===expected?.id &&
        actual && expected && matchesWorkspaceToolCall(actual,expected) ? expected : undefined;
      result={...ending,workspaceCall};
    },
    onRunErrorEvent: ({event}) => {
      if(!started)return;
      // An attributed late error invalidates the provisional result before it reaches the store.
      sealed=true;
      result=undefined;
      failure=new ChatResponseError(event.code==="WORKSPACE_REVISION_CONFLICT"
        ? "会话研究范围已变化，本轮未受理新资料操作，请确认范围后继续。" : event.message,event.code);
    },
  };
  try {
    await agent.runAgent({runId, forwardedProps, abortController, tools:[nativeWorkspaceTool], ...(resume ? {resume:[resume]} : {})}, subscriber);
  } catch {
    // A transport or verifier failure can still leave a durable run to recover.
    result = undefined;
  }
  abortController.signal.throwIfAborted();
  if (advanceRefusal) throw advanceRefusal;
  if (originalOnly) return;
  if (failure) throw failure;
  if (result) return result;
  if (workspaceConflict && (!v2 || resume)) return workspaceConflict;
  // A typed admission refusal is distinct from an unavailable original run.
  // Never infer rejection from a 404, a server outage or an SSE failure.
  if (!resume && httpStatus !== undefined && (refusedStatuses.has(httpStatus) && httpStatus !== 404 ||
      httpStatus === 409 && (workspaceConflict || researchConflict?.code === "WORKSPACE_REVISION_CONFLICT" ||
        sourceRefusal && sourceRefusal.code !== "RUN_ID_CONFLICT"))) {
    const refusal = sourceRefusal ?? researchConflict ?? new ChatResponseError(
      "聊天未受理，请核对原记录后再提交（HTTP " + httpStatus + "）。", "submission_rejected");
    rejectedPosts.add(refusal);
    throw refusal;
  }
  if (researchConflict) throw researchConflict;
  if (sourceRefusal) throw sourceRefusal;
  if (resume && httpStatus===409) return {conflict:true,locationId:conflictLocation};
  if (httpStatus !== undefined && refusedStatuses.has(httpStatus)) {
    const message = httpStatus === 403
      ? "工作台入口拒绝了本轮请求（HTTP 403）。"
      : `运行时未受理本轮请求（HTTP ${httpStatus}）。`;
    throw new ChatResponseError(message, "submission_rejected");
  }
}

function waitForTaskRead(delay: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, delay);
    signal.addEventListener("abort", abort, {once: true});
  });
}

const identityOf = ({threadId,runId,turnId}:ChatRun)=>({id:runId,conversationId:threadId,turnId});

async function readNativeTask(runId:string,signal:AbortSignal,workspacePageToken?:string,historyKey?:string) {
  if(!researchRecordId.test(runId))return;
  const accessKey=historyKey ?? await readChatArchiveAccessKey(runId);
  const response=await fetch("/api/tasks/"+runId,{signal:AbortSignal.any([signal,AbortSignal.timeout(5000)]),
    cache:"no-store",redirect:"error",headers:{
      ...(workspacePageToken?{[workspacePageHeader]:workspacePageToken}:{}),
      ...(accessKey?{[workspaceDiscoveryAccessHeader]:accessKey}:{}),
    }}).catch(()=>undefined);
  if(!response?.ok)return;
  return response.json().catch(()=>undefined);
}

/** A single status read for a previously accepted turn. Do not reissue
 * the request, acquire a new grant, or replace the visible answer. */
export async function confirmOriginalAdmission(run:ChatRun,signal:AbortSignal){
  const key=await readChatArchiveAccessKey(run.runId,true);
  signal.throwIfAborted();
  if(!key)return false;
  const task=await readNativeTask(run.runId,signal,undefined,key);
  signal.throwIfAborted();
  return matchesTaskIdentity(task,identityOf(run))&&taskStates.has(task.status);
}

function accessFor(runId:string,access?:RunAccess){
  if(!access)return;
  if(!hasAccount()||access.runId!==runId||!validWorkspaceDiscoveryKey(access.accessKey)||
     !Number.isSafeInteger(access.expiresAt)||access.expiresAt<=Date.now())throw Error("原任务临时访问已失效。");
  return access.accessKey;
}

async function readNativeArchive(run:ChatRun,signal:AbortSignal,history?:HistoryReply,access?:RunAccess):Promise<CompletedChat|undefined> {
  const key=history?.check(run)??accessFor(run.runId,access);
  const record=key ? await parseResearchRecord(await fetch("/api/tasks/"+run.runId+"/record",{
    headers:{[workspaceDiscoveryAccessHeader]:key},signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),
    mode:"same-origin",cache:"no-store",redirect:"error",
  }),run.runId) : await loadResearchRecord(run.runId,signal).catch(()=>undefined);
  signal.throwIfAborted();
  if(!record)return;
  if(!matchesTaskIdentity(record,identityOf(run)))throw Error("归档与原问题的会话或轮次不匹配。");
  const interrupt=readOneEarthAgUiInterruptRecord(record.interrupt,run.runId);
  if((record.interrupt!==undefined && !interrupt) ||
    (interrupt?.kind==="question-check" && interrupt.questionCheck.originalQuestion!==record.question))
    throw Error("原任务的追问记录无效。");
  return {response:record.result,interrupt,record,researchDelivery:record.researchDelivery};
}

export async function loadNativeWorkspaceMessages(threadId:string,anchors:(string|undefined)[],signal:AbortSignal) {
  for(const candidate of new Set(anchors)){
    if(!candidate || !researchRecordId.test(candidate))continue;
    const key=hasAccount()?await readChatArchiveAccessKey(candidate,true):undefined;
    signal.throwIfAborted();
    const response=await fetch(workspaceToolCallsPath(threadId,candidate),{
      ...(key?{headers:{[workspaceDiscoveryAccessHeader]:key}}:{}),
      cache:"no-store",redirect:"error",signal:AbortSignal.any([signal,AbortSignal.timeout(5000)]),
    });
    // A history entry from before AG-UI is not an inventory anchor.
    if(response.status===404)continue;
    if(!response.ok)throw Error("原工作台回执目录暂不可读。");
    const pending=readPendingWorkspaceTools(await response.json(),threadId,candidate);
    if(!pending || pending.length>64)throw Error("原工作台回执目录无效。");
    const receipts:{id:string;receipt:WorkspaceReceipt}[]=[];
    const pairs=await Promise.all(pending.map(async ({runId,toolCallId}):Promise<AgUiMessage[]>=>{
      const task=await readNativeTask(runId,signal);
      if(task?.id!==runId || task.conversationId!==threadId || task.status!=="complete" ||
        typeof task.turnId!=="string" || !researchRecordId.test(task.turnId))
        throw Error("原工作台调用不属于当前会话。");
      const archive=(await readNativeArchive({runId,threadId,turnId:task.turnId},signal))?.record;
      const tool=archive && readWorkspaceToolRecord(archive.workspaceTool,runId,archive.result);
      if(!archive || !tool || tool.call.id!==toolCallId)throw Error("原工作台工具调用暂不可核对。");
      const target=workspaceObservationTarget(archive.result);
      const receipt=readRecordWorkspaceReceipt(archive);
      if(receipt)receipts.push({id:runId,receipt});
      const result=tool.result ?? (receipt && workspaceToolResult(receipt,!!target)) ?? unverifiedWorkspaceToolResult(runId);
      return [{id:runId,role:"assistant",content:archive.result.message,toolCalls:[tool.call]},result];
    }));
    return {anchor:candidate,messages:pairs.flat(),receipts};
  }
  return {anchor:undefined,messages:[],receipts:[]};
}

export async function readNativeInterrupt(run:ChatRun,signal:AbortSignal,expectedKind?:OneEarthAgUiInterruptRecord["kind"],
  onRecord?:(record:ResearchRecord)=>void,history?:HistoryReply,access?:RunAccess) {
  const task=await readNativeTask(run.runId,signal,undefined,history?.begin(run)??accessFor(run.runId,access));
  if(!matchesTaskIdentity(task,identityOf(run)) || task.status!=="complete")
    throw Error("暂时无法核对原追问状态。");
  if(history && (task.workspaceEffect || task.workspaceEffects?.length || task.waitingForOriginalPage))
    throw Error("原页面操作仅供查看。");
  const archive=await readNativeArchive(run,signal,history,access);
  const interrupt=archive?.interrupt;
  if(!interrupt || (interrupt.kind==="question-check")!==(expectedKind==="question-check"))
    throw Error("原任务没有可核验的原生追问。");
  if(archive?.record) { history?.validate(run,archive.record,interrupt); onRecord?.(archive.record); }
  return interrupt;
}

// A cross-device child grant is bound to the verified object returned here.
// It must not enter navigation state, local history or a later submission.
const childGrants=new WeakMap<ChatRun,RunAccess>();
export async function readClaimedNativeTurn(parent:ChatRun,claim:OneEarthAgUiInterruptRecord,signal:AbortSignal,
  attempted?:ChatRun,locationId?:string,access?:RunAccess):Promise<ChatRun|undefined> {
  const runId=claim.resumedBy;
  if(!runId||!researchRecordId.test(runId)||runId===parent.runId||claim.id!==parent.runId||
    attempted&&attempted.threadId!==parent.threadId||locationId!==undefined&&locationId!==runId||
    (claim.status!=="resolved" && claim.status!=="cancelled"))return;
  if(!access&&hasAccount()&&!await readChatArchiveAccessKey(runId,true)){
    signal.throwIfAborted();
    access=await acquireTaskAccess(runId,signal);
  }
  const task=await readNativeTask(runId,signal,undefined,accessFor(runId,access));
  if(task?.resumeParentRunId!==parent.runId)return;
  const turnId=task.turnId;
  const child={runId,threadId:parent.threadId,turnId};
  if(typeof turnId!=="string" || !researchRecordId.test(turnId) || turnId===parent.turnId ||
    !matchesTaskIdentity(task,identityOf(child)) || !taskStates.has(task.status) ||
    (runId===attempted?.runId && turnId!==attempted.turnId))return;
  signal.throwIfAborted();
  if(task.status==="complete"&&!await readNativeArchive(child,signal,undefined,access))return;
  signal.throwIfAborted();
  if(access)childGrants.set(child,access);
  return child;
}

export async function recoverNativeChat(
  run:ChatRun, signal:AbortSignal, progress:Pick<ChatProgress,"onAccepted"|"onLifecycle"> &
    Pick<Partial<ChatProgress>,"onResearchProgress"|"onWorkspaceEffect">, workspacePageToken?:string,access?:RunAccess,
):Promise<CompletedChat> {
  access??=childGrants.get(run);
  const unavailableTimeout=60_000;
  let until=Date.now()+unavailableTimeout;
  const identity=identityOf(run);
  let delay=350;
  do {
    signal.throwIfAborted();
    const task=await readNativeTask(run.runId,signal,workspacePageToken,accessFor(run.runId,access));
    if(matchesTaskIdentity(task,identity) && taskStates.has(task.status)){
      if(task.status==="queued" || task.status==="running"){
        for(const effect of effectsFromSnapshot({oneearth:task},run))progress.onWorkspaceEffect?.(effect);
      }
      // Only missing or inconsistent results time out. A confirmed active
      // research run can outlast the recovery window after a page reload.
      if(task.status==="queued" || task.status==="running")until=Date.now()+unavailableTimeout;
      progress.onAccepted();
      const facts=readTaskLifecycle(task);
      if(facts)progress.onLifecycle(facts);
      if(task.status==="queued" || task.status==="running"){
        const activity=readResearchProgress(task.researchProgress,run.runId);
        if(activity)progress.onResearchProgress?.(activity);
      }
      if(task.status==="cancelled")throw new ChatResponseError("本地任务已取消。","cancelled");
      if(task.status==="failed")throw new ChatResponseError("本轮任务未完成。","run_failed");
      if(task.status==="complete"){
        const completed=await readNativeArchive(run,signal,undefined,access);
        const announced=readResearchDelivery(task.researchDelivery);
        if(completed&&(task.researchDelivery===undefined||announced)&&
          JSON.stringify(announced)===JSON.stringify(completed.researchDelivery))return completed;
      }
    }
    await waitForTaskRead(delay,signal);
    delay=Math.min(2000,delay*2);
  }while(Date.now()<until);
  throw Error("暂时无法读取原任务的终态。");
}
