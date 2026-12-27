import {currentArchiveReader} from "./account-ownership";
import {assertServiceDatasets} from "./runtime-dataset-input";
import {AccountAccessError} from "./account-store";
import {agUiObservationDelivery} from "./ag-ui-observation-delivery";
import {protectedObservationDelivery} from "./observation-delivery";
import type {ChatExecutorSelection} from "../src/domain/chat-executor-selection";
import type {ChatModel} from "../src/domain/chat-model";
import {assertRuntimeFreshAdmissionOpen,RuntimeFreshAdmissionPaused} from "./runtime-fresh-admission";
import {assertRuntimeActionPrivateInput} from "./runtime-action-privacy";
import {bindRuntimeActionResume} from "./runtime-action-session";
import {readExecutorAuthority,equalExecutorKey,executorAccessHash} from "./executor-run-authority";
import {validWorkspaceDiscoveryKey} from "../src/domain/workspace-discovery";
import {bindProductClarification} from "./postgres-product-clarification";
import type {RuntimeOperationsStore} from "./runtime-operations";
import type {ExecutorSourceRequest} from "./executor-run-authority";
import {nativeWorkspaceReceiptRoutes} from "./ag-ui-workspace";
import {AgUiWorkspacePendingError} from "./postgres-ag-ui-workspace";
import {bindAgUiResume} from "./ag-ui-interrupt";
import {validateTurnStructure} from "./runtime-input";
import {authorizedFlashApi} from "./flash-api";
import type {Router,Response} from "express";
import {setTimeout as delay} from "node:timers/promises";
import type {TaskStore,Payload} from "./task-store";
import {TaskConflict} from "./task-store";
import type {PostgresChatMessages,DiscoveryChatAdmission} from "./postgres-chat-messages";
import type {ChatPreparation} from "./runtime-chat-channel";
import {TaskCancelled} from "./task-cancellation";
import {modelExecutionContext} from "./model-execution-context";
import {requestPerformance,type ExecutorTiming} from "./request-performance";
import {publicAnswerContext} from "./public-answer-stream";
import {workspaceDiscoveryReply} from "./ag-ui-persistence";
import {modelProfileOwner} from "./user-model-profiles";
import {userModelServiceId} from "../src/domain/user-model-profile";
import {allowsPersonalModelRequest} from "./access";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {WorkspaceDiscoveryConflict,type WorkspaceDiscovery} from "./workspace-discovery-operations";
import {AgUiInputError,readAgUiInput} from "./ag-ui-input";
import {nativeAgUiPath} from "../src/domain/native-ag-ui";
import {bindCaseObservation,type CaseObservationBinding,type ResolveCaseObservation} from "./runtime-case-observation";
import {bindLayerObservation,type LayerObservationBinding,type ResolveLayerObservation} from "./runtime-layer-observation";
import {workspaceReply} from "./runtime-chat-channel";
import {hasExplicitTurnRange} from "../src/domain/research-range";
import {WorkspaceResearchConflict,type WorkspaceResearchStateStore} from "./workspace-research-state";
import {retainedWorkspaceEffectResult,workspaceEffectCommand} from "./postgres-workspace-effects";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {DiscoveryResponse} from "../src/domain/types";
import type {runtimeMapOperations} from "./runtime-map-operation";

/** Native producer: standard frames are persisted directly by the original
 * acceptance/finish transactions, never reconstructed from NDJSON events. */
export async function agUiWorkbench(app:Router,tasks:TaskStore&{chat:PostgresChatMessages},prepare:(id:string,input:unknown,observation?:CaseObservationBinding,layerObservation?:LayerObservationBinding,operationKey?:string,sources?:ExecutorSourceRequest,pageHash?:string)=>Promise<ChatPreparation>,
 resolveObservation?:ResolveCaseObservation,resolveLayerObservation?:ResolveLayerObservation,workspaceResearch?:WorkspaceResearchStateStore,
 requireWorkspacePage=false,mapOperations?:Pick<ReturnType<typeof runtimeMapOperations>,"start">,
 workspaceDiscovery?:Pick<WorkspaceDiscovery,"admitInTransaction"|"readReference"|"authorizeArchive"|"authorityForReference">,productExecutor?:(body:RuntimeTurnInput)=>boolean,productOperations?:RuntimeOperationsStore,recovery?:(id:string,body:RuntimeTurnInput)=>Promise<boolean>,configForSelection?:(selection:ChatExecutorSelection,profileOwner?:string)=>ChatModel,
 authorizeProfile?:(id:string,owner?:string)=>boolean){
 const {chat}=tasks;await chat.acquire(recovery);nativeWorkspaceReceiptRoutes(app,chat);let stopping=false;
 const active=new Map<string,{controller:AbortController;done:Promise<void>}>();
 function start(id:string,prepared:Exclude<ChatPreparation,{error:string}>,body:RuntimeTurnInput,pageHash:string|undefined){
  const controller=new AbortController(),signal=AbortSignal.any([controller.signal,AbortSignal.timeout(125000)]),timings:ExecutorTiming[]=[];
  let pending=Promise.resolve(),persistFailed=false,retained:Payload|undefined;
  const enqueue=(write:()=>Promise<unknown>)=>{pending=pending.then(async()=>{if(!persistFailed)await write();}).catch(()=>{persistFailed=true;controller.abort();});};
  const done=(async()=>{
   try{
    const outcome=await requestPerformance.run(timings,()=>modelExecutionContext.run({role:"foreground",taskId:id,tasks},()=>publicAnswerContext.run(authorizedFlashApi(body.config)&&!protectedObservationDelivery(body)?{onText:delta=>enqueue(async()=>{
     if(!await chat.appendAgUiText(id,delta))throw Error("公开正文未被原运行采纳。");
    })}:undefined,()=>{
     if(prepared.kind==="research")return Promise.resolve({kind:"research" as const,checkpoint:prepared.checkpoint});
     return prepared.run(id,signal,event=>enqueue(()=>chat.append(id,event)));
    })));
    await pending;signal.throwIfAborted();
    if(outcome.kind==="handed-off")return;
    if(outcome.kind==="research")await chat.promote(id,"handoff" in outcome?outcome.handoff:undefined,outcome.checkpoint);
    else {
     retained=outcome.payload;
     const result=retained.result as DiscoveryResponse|undefined;
     const command=!retained.error&&workspaceEffectCommand(result,{runId:id,conversationId:body.conversationId,turnId:body.turnId});
     if(command&&result){
      if(pageHash){
       if(mapOperations)await mapOperations.start(id,body,pageHash,command,result);
       else await chat.waitForWorkspaceEffect(id,body,pageHash,command,result);
       return;
      }
      if(requireWorkspacePage){
       const original=retainedWorkspaceEffectResult(result);
       await chat.finish(id,"complete",{result:{...original,message:command.kind==="flight"?
        "飞行和目录查询须从具备当前页面凭据的工作台发起。未执行本轮操作。":
        original.message+"\n\n已保留目录结果。当前页面无法核对原窗口，未执行球面呈现。"}});
       return;
      }
     }
     await chat.finish(id,outcome.payload.error?"failed":"complete",workspaceReply(id,outcome.payload));
    }
   }catch{
    await pending;if(controller.signal.reason instanceof TaskCancelled)return;
    await chat.finish(id,"failed",{...retained,error:stopping?"服务中断了本轮运行。":signal.aborted?"本轮运行已超时或中断。":"本轮未形成经过核验的答复。",code:stopping?"chat_interrupted":persistFailed?"public_delivery_failed":"run_failed"});
   }
  })().catch(()=>console.error("OneEarth AG-UI could not persist the original run ending")).finally(()=>active.delete(id));
  active.set(id,{controller,done});
 }
 async function stream(id:string,res:Response,body:RuntimeTurnInput,checkpoint?:Payload){
  if(res.destroyed||res.writableEnded)return;
  let cursor=0,closed=false,lastWrite=Date.now();const controller=new AbortController();
  const close=()=>{closed=true;controller.abort();};res.once("close",close);
  const project=agUiObservationDelivery(id,body,checkpoint,async event=>{
   if(closed)return;
   if(!res.write("data: "+JSON.stringify(event)+"\n\n")){
    await new Promise<void>(resolve=>{const done=()=>{res.off("drain",done);res.off("close",done);resolve();};res.once("drain",done);res.once("close",done);});
   }
   lastWrite=Date.now();
  });
  res.status(200).set({"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-store","X-Accel-Buffering":"no"});res.flushHeaders();
  try{while(!closed){
   const events=await chat.agUiEvents(id,cursor);
   for(const {seq,event} of events){
    if(closed)return;
    if(event.type==="RUN_FINISHED"&&!await currentArchiveReader()){
     if(!closed)res.end('data: {"type":"RUN_ERROR","code":"ACCESS_EXPIRED","message":"当前会话不可读。"}\n\n');
     return;
    }
    await project(event);
    cursor=seq;if(event.type==="RUN_FINISHED"||event.type==="RUN_ERROR"){res.end();return;}
   }
   if(!closed&&Date.now()-lastWrite>=10000){res.write(": keep-alive\n\n");lastWrite=Date.now();}
   if(!events.length&&!closed)await delay(40,undefined,{signal:controller.signal});
  }}catch{if(!closed)res.destroy();}finally{res.off("close",close);}
 }
 async function allowPreviousRun(input:ReturnType<typeof readAgUiInput>,res:Response,operationKey?:string){
  res.set("Cache-Control","no-store");
  const archive=await chat.workspaceDiscoveryArchive(input.id);
  if(!archive){
   const authority=await productOperations?.transaction(db=>readExecutorAuthority(db,input.id));
   if(!authority||authority.conversation_id===input.body.conversationId&&equalExecutorKey(authority.access_hash,operationKey))return true;
   res.status(404).json({error:"找不到这项原运行。",code:"DISCOVERY_OPERATION_NOT_FOUND"});return false;
  }
  res.set("Cache-Control","no-store");
  const discovery=input.discovery;
  const key=archive.executorRunId?(operationKey??(discovery?.kind==="reference"?discovery.reference.accessKey:undefined)):discovery?.kind==="action"?discovery.accessKey:discovery?.reference.accessKey??operationKey;
  if(await workspaceDiscovery?.authorizeArchive(archive,input.body.conversationId,key))return true;
  res.status(404).json({error:"找不到这项资料发现操作。",code:"DISCOVERY_OPERATION_NOT_FOUND"});
  return false;
 }
 // A concurrent winner can commit after the first lookup. Its authorization
 // and request fingerprint, not the losing request, decide the response.
 async function duplicate(input:ReturnType<typeof readAgUiInput>,res:Response,key?:string){
  if(!await allowPreviousRun(input,res,key))return;
  const same=await chat.agUiFingerprint(input.id)===input.fingerprint;
  res.status(409).set("Location","/api/tasks/"+input.id).json({
   error:same?"该运行已受理，请只读原状态与归档。":"该运行编号已用于另一份提交。",
   code:same?"RUN_ALREADY_ACCEPTED":"RUN_ID_CONFLICT"});
 }
 app.post(nativeAgUiPath,async(req,res)=>{
  if(!req.is("application/json")){res.status(415).json({error:"AG-UI 需要 application/json。"});return;}
  if(!req.accepts("text/event-stream")){res.status(406).json({error:"AG-UI 需要 text/event-stream。"});return;}
  if(stopping){res.status(503).json({error:"正在停止接收运行。"});return;}
  const operationKey=req.get(workspaceDiscoveryAccessHeader);
  let decoded:ReturnType<typeof readAgUiInput>|undefined;
  try{
   decoded=readAgUiInput(req.body);
   const {id,fingerprint,resume}=decoded;
   const previous=await tasks.get(id);
   if(previous){await duplicate(decoded,res,operationKey);return;}
   if(!resume)assertRuntimeFreshAdmissionOpen();
   if(decoded.executorSelection){
    if(!configForSelection)throw new AgUiInputError("当前运行时暂停新执行器轮受理。",503,"EXECUTOR_NEW_RUNS_DISABLED");
    if(userModelServiceId(decoded.executorSelection.modelServiceId)&&!allowsPersonalModelRequest(req))
     throw new AgUiInputError("请通过 HTTPS 或在服务器本机使用个人模型服务。",403,"MODEL_SETTINGS_SECURE_ACCESS");
    decoded.body.config=configForSelection(decoded.executorSelection,modelProfileOwner(req,res));
   }
   if(!resume&&decoded.body.previousTaskId){
    const parent=await tasks.get(decoded.body.previousTaskId),parentBody=parent?JSON.parse(parent.body) as RuntimeTurnInput:undefined;
    if(parentBody?.serverRuntimeAction&&(await chat.agUiInterrupt(decoded.body.previousTaskId))?.status==="pending")throw new AgUiInputError("请明确回答或放弃原执行器确认卡。",409,"ACTION_CONFIRMATION_REQUIRED");
   }
   if(resume&&productOperations){
    const parent=await productOperations.transaction(db=>readExecutorAuthority(db,resume.interruptId));
    if(parent&&(parent.conversation_id!==decoded.body.conversationId||
       !equalExecutorKey(parent.access_hash,decoded.clarificationReference?.accessKey)))
     throw new AgUiInputError("无法核对原追问的读取权限。",404,"EXECUTOR_SOURCE_NOT_AUTHORIZED");
   }
   const pendingWorkspaceToolCallIds=await chat.checkAgUiWorkspace(decoded.body.conversationId,decoded.body.previousTaskId,decoded.workspaceReplies);
   const resumed=await bindAgUiResume(tasks,decoded.body,resume);
   const actionBody=productOperations?await productOperations.transaction(db=>bindRuntimeActionResume(db,resumed,resume,decoded!.clarificationReference?.accessKey,decoded!.body.context)):undefined;
   const body=actionBody??(productOperations?await bindProductClarification(productOperations,resumed,resume,decoded.clarificationReference?.accessKey):resumed);
   if(resume?.status==="resolved"&&body.config?.modelServiceId&&userModelServiceId(body.config.modelServiceId)&&
     (!allowsPersonalModelRequest(req)||!authorizeProfile?.(body.config.modelServiceId,modelProfileOwner(req,res))))
    throw new AgUiInputError("原模型服务授权不可用。",409,"EXECUTOR_MODEL_BINDING_CHANGED");
   if((body.serverProductClarification||body.serverRuntimeAction)&&(!validWorkspaceDiscoveryKey(operationKey)||equalExecutorKey(body.serverProductClarification?.accessHash??body.serverRuntimeAction?.claimParentHash,operationKey)))
    throw new AgUiInputError("补答运行须使用与原卡不同的独立访问凭据。",409,"PRODUCT_CLARIFICATION_CHILD_KEY_CONFLICT");
   if(body.serverRuntimeAction&&validWorkspaceDiscoveryKey(operationKey))assertRuntimeActionPrivateInput({query:body.query,humanAnswer:body.serverRuntimeAction.humanAnswer},[body.serverRuntimeAction.context.accessHash],[operationKey]);
   if(resume?.status!=="cancelled"&&Array.isArray(body.context?.attachedScope))assertServiceDatasets(body.context.attachedScope);
   const agUiAdmission={threadId:body.conversationId,turnId:body.turnId,fingerprint,workspaceTool:decoded.workspaceTool,
    workspaceReplies:decoded.workspaceReplies,pendingWorkspaceToolCallIds,previousTaskId:decoded.body.previousTaskId,...(resume?{resume}:{})};
   const discovery=decoded.discovery;
   const productReference=discovery?.kind==="reference"&&productExecutor?.(body);
   if(!resume&&!discovery&&!decoded.discoveryRunReference&&decoded.body.previousTaskId&&await chat.workspaceDiscoveryArchive(decoded.body.previousTaskId))
     throw new WorkspaceDiscoveryConflict(404,"DISCOVERY_OPERATION_NOT_FOUND","继续引用原资料需要同会话原轮凭据。");
   if(decoded.discoveryRunReference&&!productExecutor?.(body))throw new AgUiInputError("所选模型组合未注册授权历史资料的执行能力。",422,"EXECUTOR_CAPABILITY_UNSUPPORTED");
   if(decoded.paperHead&&discovery&&!productReference)
    throw new AgUiInputError("此资料操作不能核验论文附件。",422,"EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED");
   if(discovery&&!productReference){
    res.set("Cache-Control","no-store");
    if(!workspaceDiscovery){res.status(503).json({error:"会话发现暂时不可用。",code:"WORKSPACE_DISCOVERY_UNAVAILABLE"});return;}
    const issue=await validateTurnStructure(tasks,body);if(issue)throw new AgUiInputError(issue);
    let txAdmission:DiscoveryChatAdmission,referenceAuthority:import("./executor-run-authority").ExecutorRunAuthority|undefined;
    if(discovery.kind==="action"){
     txAdmission={kind:"operation",admit:db=>workspaceDiscovery.admitInTransaction(
      db,body.conversationId,discovery.action,discovery.accessKey,{runId:id,turnId:body.turnId})};
    }else{
     const selected=await workspaceDiscovery.readReference(body.conversationId,discovery.reference);
     if(!selected){
      res.status(404).json({error:"找不到当前会话中选定的已保存资料批次。",code:"DISCOVERY_OPERATION_NOT_FOUND"});return;
     }
     referenceAuthority=await workspaceDiscovery.authorityForReference(body.conversationId,discovery.reference,operationKey??discovery.reference.accessKey);
     if(!referenceAuthority){res.status(404).json({error:"找不到本轮获准的原资料或读回凭据。",code:"DISCOVERY_OPERATION_NOT_FOUND"});return;}
     txAdmission={kind:"reference",result:workspaceDiscoveryReply(discovery.reference.operationId,selected,true)};
    }
    const admitted=await chat.admit(id,body,4,{...agUiAdmission,workspaceTool:false},undefined,txAdmission,referenceAuthority);
    if(!admitted){res.status(429).set("Retry-After","2").json({error:"前台正在处理其他运行。"});return;}
    if(!admitted.started){await duplicate(decoded,res,operationKey);return;}
    await stream(id,res,body);return;
   }
   if((decoded.research||decoded.researchAction)&&!workspaceResearch){
    res.status(503).json({error:"会话研究范围暂时无法读取。",code:"WORKSPACE_STATE_UNAVAILABLE"});return;
   }
   const attachments=body.context?.attachedScope;
   const reference=decoded.research&&body.context&&
     (attachments===undefined||Array.isArray(attachments)&&attachments.every(item=>item&&typeof item==="object")&&!hasExplicitTurnRange(attachments))
     ?decoded.research:undefined;
   if(reference){
    const state=await workspaceResearch!.bind(body.conversationId,reference);
    const {scope}=state.range;
    body.context={...body.context,selection:scope.selection,gridSystem:scope.selection.grid.system,
      attachedScope:[...(attachments??[]),scope]};
    body.serverWorkspaceResearch=reference;
   }
   if(decoded.researchAction)body.serverWorkspaceResearchAction=decoded.researchAction;
   // Strictly validate the branch with an asynchronous source read before allowing it to start.
   if(body.context?.layerObservationRef!==undefined){
    const issue=await validateTurnStructure(tasks,body);if(issue)throw new AgUiInputError(issue);
   }
   const observation=resume?undefined:bindCaseObservation(body.context,resolveObservation);
   const layerObservation=resume?undefined:await bindLayerObservation(body.context,resolveLayerObservation);
   const cancellationAuthority=(body.serverProductClarification||body.serverRuntimeAction)&&resume?.status==="cancelled"
    ?{accessHash:executorAccessHash(operationKey!),sources:[],parentRunId:body.serverProductClarification?.parentRunId??(body as RuntimeTurnInput).previousTaskId}:undefined;
   const prepared=resume?.status==="cancelled"?{kind:"research" as const}:await prepare(id,body,observation,layerObservation,operationKey,{
     ...(decoded.paperHead?{paperHead:decoded.paperHead}:{}),
     ...(productReference&&discovery?.kind==="reference"?{discoveryReference:discovery.reference}:{}),
     ...(body.serverProductClarification&&decoded.clarificationReference?{discoveryRunReference:decoded.clarificationReference}:{}),
     ...(decoded.discoveryRunReference?{discoveryRunReference:decoded.discoveryRunReference}:{}),
     ...(decoded.answerReferenceSources?{answerReferenceSources:decoded.answerReferenceSources}:{}),
    },decoded.pageHash);
   if(resume?.status==="cancelled"){const issue=await validateTurnStructure(tasks,body);if(issue)throw new AgUiInputError(issue);}

   if("error" in prepared){res.status(resume?409:400).json({error:prepared.error});return;}
   if(resume?.operation&&!body.serverRuntimeAction&&resume.status==="resolved"&&(prepared.kind!=="research"||prepared.checkpoint!==undefined)){
    res.status(409).json({error:"原发现操作无法按保存的条件续行。",code:"OPERATION_RESUME_UNAVAILABLE"});return;
   }
   const checkpoint=prepared.kind==="research"&&"checkpoint" in prepared?prepared.checkpoint:undefined;
   const observationAuthority=protectedObservationDelivery(body,undefined,checkpoint)&&validWorkspaceDiscoveryKey(operationKey)?
    {accessHash:executorAccessHash(operationKey),sources:[],parentRunId:agUiAdmission.previousTaskId}:undefined;
   if(resume?.status!=="cancelled"&&body.serverRuntimeAction?.context.paperUse&&!await currentArchiveReader())
    throw new AgUiInputError("当前工作区已无法核验该附件。",403,"EXECUTOR_DATASET_FORBIDDEN");
   const admitted=await chat.admit(id,{...body,...(observation?{serverCaseObservation:observation}:{}),
    ...(layerObservation?{serverLayerObservation:layerObservation}:{})},4,agUiAdmission,reference,undefined,
    cancellationAuthority??(prepared.kind==="foreground"?prepared.executorAuthority:undefined)??observationAuthority,
    "legacyExecutorBudget" in prepared?prepared.legacyExecutorBudget:undefined);
   if(!admitted){res.status(429).set("Retry-After","2").json({error:"前台正在处理其他运行。"});return;}
   if(!admitted.started){await duplicate(decoded,res,operationKey);return;}
   if(!resume?.operation){
    if(resume?.status==="cancelled")await tasks.finish(id,"cancelled",{error:"研究者明确放弃原追问。",code:"cancelled"});
    else start(id,prepared,body,decoded.pageHash);
   }
   await stream(id,res,body,checkpoint);
  }catch(error){
   if(res.headersSent){res.destroy();return;}
   if(error instanceof AccountAccessError){res.status(error.status).json({error:error.message});return;}
   if(error instanceof AgUiWorkspacePendingError){res.status(409).json({error:error.message,code:"WORKSPACE_TOOL_RESULTS_REQUIRED",pendingToolCallIds:error.pendingToolCallIds});return;}
   if(error instanceof WorkspaceResearchConflict){res.status(409).json({error:error.message,code:error.code,state:error.state});return;}
   if(error instanceof WorkspaceDiscoveryConflict){res.status(error.status).json({error:error.message,code:error.code});return;}
   if(error instanceof AgUiInputError||error instanceof RuntimeFreshAdmissionPaused){res.status(error.status).json({error:error.message,...(error.code?{code:error.code}:{})});return;}
   if(error instanceof TaskConflict){
    if(decoded&&await tasks.get(decoded.id)){await duplicate(decoded,res,operationKey);return;}
    res.status(409).json({error:error.message});return;
   }
   res.status(503).json({error:"运行未能持久受理。"});
  }
 });
 return {cancel(id:string){active.get(id.toLowerCase())?.controller.abort(new TaskCancelled());},async close(){stopping=true;for(const row of active.values())row.controller.abort();await Promise.allSettled([...active.values()].map(row=>row.done));}};
}
