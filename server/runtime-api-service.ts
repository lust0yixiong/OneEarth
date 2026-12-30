import {AccountAccessError} from "./account-store";
import {workspaceIdPattern} from "../src/domain/workspace-research-state";
import {researchAdvanceRoutes,readableLinearHead} from "./research-advance";
import {currentArchiveReader} from "./account-ownership";
import {runtimeRequest} from "./runtime-request";
import {createPublicQuestions} from "./chat-home-rq1-public";
import {publicQuestionIndex} from "./public-question-index";
import {workspaceFiles} from "./workspace-files";
import {accountHistory} from "./account-history";
import {inviteAdmin} from "./invite-admin";
import {accountHistoryPath} from "../src/domain/account-history";
import {taskObservationDeliveryView} from "./observation-delivery";
import {createAccountAccess} from "./account-routes";
import {createChatHomeE1604Wiring, type ChatHomeE1604WiringOptions} from "./chat-home-e1604-wiring";
import {authorizedFlashApi} from "./flash-api";
import {userModelProfiles} from "./user-model-profiles";
import {userModelProfileRoutes} from "./user-model-profile-routes";
import {loadRuntimeModelCatalog} from "./runtime-model-catalog";
import {bindWorkspaceCollectionSnapshot,workspaceCollectionSnapshotRoutes} from "./workspace-collection-snapshots";
import {persistedLegacyExecutorContinuation} from "./runtime-action-legacy-continuation";
import {runtimeActionInventory,runtimeActionInventoryRoutes} from "./runtime-action-inventory";
import {createRuntimeActions,workspaceResearchActionHandlers} from "./runtime-action-factory";
import {catalogueActionRoutes} from "./runtime-map-operation";
import {productClarificationHistory} from "./postgres-product-clarification";
import {readExecutorAuthority,equalExecutorKey} from "./executor-run-authority";
import {recoverProductPlanning} from "./product-planning-recovery";
import {AgUiInputError} from "./ag-ui-input";
import {productExecutorAdapters} from "./product-executor";
import express from "express";
import { mkdirSync } from "node:fs";
import { resultSnapshots } from "./result-snapshots";
import { taskStatusRoutes } from "./task-store";
import { postgresTaskStore, type RuntimeAdvanceMode } from "./postgres-task-store";
import { runtimePaperRoutes } from "./runtime-paper-routes";
import { queryHainaCatalog, queryPapers } from "./discovery-a2a-client";
import { runtimeWorkbenchQueries } from "./runtime-workbench-queries";
import { recoverObservationRecord } from "./runtime-observation";
import { observationMaterialsRoutes } from "./runtime-observation-authority";
import { recoverObservationResearchRecord } from "./runtime-observation-research";
import { runtimeWebToolStore } from "./runtime-web-tool-store";
import { runtimeWebToolChannel } from "./runtime-web-tool-router";
import { agUiWorkbench } from "./ag-ui-workbench";
import { agUiWorkspaceInventory } from "./ag-ui-workspace-inventory";
import { nativeAgUiMaxBodyBytes,nativeAgUiPath } from "../src/domain/native-ag-ui";
import { prepareRuntimeChat } from "./runtime-chat-turn";
import { runtimeServices } from "./runtime-services";
import { closeRuntimeModelCapacity } from "./runtime-model-capacity";
import { cataloguePresentationRoutes } from "./catalogue-presentation";
import {resolveCaseObservation} from "./case-observations";
import {resolveLayerObservation} from "./layer-observations";
import {workspaceResearchStateRoutes,workspaceResearchStateStore} from "./workspace-research-state";
import {workspaceEffectRoutes} from "./workspace-effect-routes";
import {runtimeMapOperations} from "./runtime-map-operation";
import {workspaceDiscoveryOperations,workspaceDiscoveryRoutes} from "./workspace-discovery-operations";
import {projectWorkspaceDiscoveryRun} from "./ag-ui-persistence";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {executorLoopForInput,prepareExecutorLoop} from "./executor-loop";
import type {ExecutorLoopAdapters} from "./executor-loop-contract";

const badRequest: express.ErrorRequestHandler = (_error, _req, res, next) => {
  if (res.headersSent) { next(_error); return; }
  res.status(400).json({error:"运行时任务请求无效。"});
};

export interface RuntimeApiOptions {
  readonly advanceMode?: RuntimeAdvanceMode;
  /** Internal, explicit and irreversible for this database. */
  readonly persistAdvanceEnforcement?: boolean;
  mapToken?:string;
  comparisonToken?:string;
  executorLoopAdapters?: ExecutorLoopAdapters;
  /** Narrow e1604 product binding/authorization/delivery injection for the existing routes. */
  chatHomeE1604?: ChatHomeE1604WiringOptions;
}

/** The workbench serves the business API and mounts the tool callback on loopback. */
export async function createRuntimeApi(state: string, options:RuntimeApiOptions={}) {
  const {advanceMode,persistAdvanceEnforcement}=options;
  if(persistAdvanceEnforcement===true && advanceMode!=="enforce")
    throw Error("持久收紧须明确指定 enforce。");
  mkdirSync(state, {recursive:true, mode:0o700});
  const dispose: (() => void | Promise<void>)[] = [];
  dispose.push(closeRuntimeModelCapacity);
  let stop: Promise<void> | undefined;
  let close: Promise<void> | undefined;
  const stopWork: (() => void | Promise<void>)[] = [];
  const stopAccepting = () => stop ??= stopWorkers();
  async function stopWorkers() {
    const results = await Promise.allSettled(stopWork.map(async quit => { await quit(); }));
    const failed = results.find(result => result.status === "rejected");
    if (failed) throw failed.reason;
  }
  const closeResources = () => close ??= cleanUp();
  async function cleanUp() {
    let failure = await stopAccepting().catch((error: unknown) => ({error}));
    for (const cleanup of dispose.reverse()) {
      try { await cleanup(); } catch (error) { failure ??= {error}; }
    }
    if (failure) throw failure.error;
  }

  try {
    const tasks = await postgresTaskStore("runtime", advanceMode);
    dispose.push(() => tasks.close());
    if(!tasks.operations)throw Error("运行时业务操作存储不可用。");
    const adapters=options.executorLoopAdapters??await productExecutorAdapters(tasks.operations);
    const modelProfiles=userModelProfiles(state);
    const modelCatalog=options.executorLoopAdapters?undefined:loadRuntimeModelCatalog(process.env,modelProfiles);
    const runtimeActions=modelCatalog?await createRuntimeActions(tasks,modelCatalog):undefined;
    if(runtimeActions)stopWork.push(()=>runtimeActions.stopActive());
    const mapOperations=runtimeMapOperations(tasks.operations);
    await mapOperations.initialize();
    const workspaceDiscovery=workspaceDiscoveryOperations(tasks.operations,projectWorkspaceDiscoveryRun,tasks.runtimeStatus,tasks.chat,runtimeActions?.admission);
    const webTools = await runtimeWebToolStore();
    dispose.push(() => webTools.close());
    const webChannel = await runtimeWebToolChannel(webTools);
    stopWork.push(() => webChannel.close());
    const services = runtimeServices(state, tasks, webTools);
    dispose.push(() => services.push.close());
    stopWork.push(() => services.push.endStreams());
    const queries = runtimeWorkbenchQueries(state, queryPapers, queryHainaCatalog, services.push,options.mapToken,options.comparisonToken);
    dispose.push(() => queries.close());
    const workspaceResearch=await workspaceResearchStateStore();
    dispose.push(workspaceResearch.close);
    services.workspaceResearch=workspaceResearch;
    const account=await createAccountAccess();
    dispose.push(account.close);
    const chatHome=createChatHomeE1604Wiring(account,state,options.chatHomeE1604);
    dispose.push(chatHome.revoke);
    const snapshots = await resultSnapshots();
    dispose.push(() => snapshots.close());

    const business = express.Router();
    business.use(runtimeRequest,account.router,account.privateApi);
    if(account.store)business.use(inviteAdmin(account.store));
    const canReadTask=async(id:string,conversationId:string,req:express.Request)=>{
      if(!await currentArchiveReader())return false;
      const authority=await tasks.operations.transaction(db=>readExecutorAuthority(db,id));
      if(authority&&(authority.conversation_id!==conversationId||!equalExecutorKey(authority.access_hash,req.get(workspaceDiscoveryAccessHeader))))return false;
      const archive=await tasks.chat.workspaceDiscoveryArchive(id);
      return !archive||workspaceDiscovery.authorizeArchive(archive,conversationId,req.get(workspaceDiscoveryAccessHeader));
    };
    if(account.store)researchAdvanceRoutes(business,account.store.pool,canReadTask);
    if(account.store)business.get(accountHistoryPath, accountHistory(account.store.pool));
    if(modelCatalog)business.use("/api/runtime/model-profiles",userModelProfileRoutes(modelProfiles,modelCatalog.models));
    if(runtimeActions)business.get("/api/runtime/executors",(_req,res)=>res.set("Cache-Control","no-store").json({executors:runtimeActions.executors(),models:runtimeActions.models(),profiles:runtimeActions.profiles()}));
    // Coverage and feed routes own their streaming formats and body limits.
    business.use(queries.router);
    business.use("/api/results", snapshots.router);
    business.use(["/api/paper-records", nativeAgUiPath], express.json({limit:nativeAgUiMaxBodyBytes}));
    business.use("/api/workspaces",express.json({limit:"24kb"}));
    if(runtimeActions){
      catalogueActionRoutes(business,tasks.operations,runtimeActions.admission);
      workspaceCollectionSnapshotRoutes(business,tasks.operations);
    }
    if(account.store){
      const pool=account.store.pool;
      const guard:express.RequestHandler=async(req,res,next)=>{
        const thread=String(req.params.conversationId);
        if(!workspaceIdPattern.test(thread)){res.sendStatus(404);return;}
        try{await readableLinearHead(pool,thread);next();}
        catch(error){
          if(error instanceof AgUiInputError){res.status(error.status).json({code:error.code});return;}
          res.sendStatus(error instanceof AccountAccessError?404:503);
        }
      };
      business.get("/api/workspaces/:conversationId/research-state",guard);
    }
    workspaceResearchStateRoutes(business,workspaceResearch,runtimeActions?workspaceResearchActionHandlers(tasks.operations,runtimeActions.admission):undefined);
    if(runtimeActions)runtimeActionInventoryRoutes(business,runtimeActionInventory(tasks.operations,runtimeActions.admission));
    workspaceDiscoveryRoutes(business,workspaceDiscovery);
    workspaceEffectRoutes(business,{write:async(...input)=>
      (await mapOperations.receipt(...input))??tasks.workspaceEffects.write(...input)});
    business.put("/api/tasks/:taskId/tool-calls/:toolCallId/receipt", express.json({limit:"16kb"}));
    business.use("/api/paper-records", runtimePaperRoutes());
    business.use(observationMaterialsRoutes());
    const chat = await agUiWorkbench(business, tasks, async (id,input,caseObservation,layerObservation,operationKey,sources,pageHash) => {
      const body=input as import("./runtime-turn-handoff").RuntimeTurnInput;
      const parent=body.previousTaskId?(await tasks.terminal(body.previousTaskId))?.result as Record<string,unknown>|undefined:undefined;
      const productCardHistory=body.previousTaskId&&parent?.clarificationPrompt!==undefined
        ?await productClarificationHistory(tasks.operations,body.previousTaskId,body.conversationId):false;
      const actionPath=runtimeActions?.enabled(body);
      const reservedParent=!!parent&&(parent.clarificationPrompt!==undefined&&!productCardHistory||parent.questionCheck!==undefined||parent.workspacePending!==undefined||
        !actionPath&&(parent.observationCheckResult!==undefined||parent.caseObservation!==undefined||parent.layerObservation!==undefined));
      const legacy=reservedParent&&!body.serverRuntimeAction&&!body.serverProductClarification
       ?persistedLegacyExecutorContinuation(body,body.previousTaskId?await tasks.get(body.previousTaskId):undefined,parent):undefined;
      if(sources?.paperHead&&(!actionPath||legacy))
       throw new AgUiInputError("当前执行器无法核验论文附件的发布版本。",422,"EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED");
      if(legacy&&await tasks.operations.transaction(db=>readExecutorAuthority(db,legacy.parentRunId)))throw new AgUiInputError("原执行器卡片需要原授权与标准续接，不能降级为旧轮处理。",409,"EXECUTOR_CONTINUATION_IDENTITY_UNCONFIRMED");
      if(legacy){
       body.config=legacy.config;body.deepseekTools=legacy.deepseekTools;
       const prepared=await prepareRuntimeChat(services,id,body,tasks.chat.latestCompleted,{publicAnswer:true,caseObservation,layerObservation});
       return "error" in prepared?prepared:{...prepared,legacyExecutorBudget:legacy.budget};
      }
      if(runtimeActions&&body.config.adapterId&&!runtimeActions.enabled(body)&&!body.serverProductClarification)throw new AgUiInputError("当前运行时暂停新执行器轮受理。",503,"EXECUTOR_NEW_RUNS_DISABLED");
      if(actionPath&&reservedParent&&!body.serverRuntimeAction)throw new AgUiInputError("原卡片续接身份尚未核对，请使用原运行的标准续接与凭据。",409,"EXECUTOR_CONTINUATION_IDENTITY_UNCONFIRMED");
      if(body.context.workspaceCollectionReference){
       await bindWorkspaceCollectionSnapshot(tasks.operations,id,body,operationKey,pageHash);
      }
      if(actionPath)return runtimeActions!.prepare(id,body,operationKey,workspaceResearch,sources,pageHash,{...(body.context.caseObservationRef!==undefined?{caseObservation}:{}),...(body.context.layerObservationRef!==undefined?{layerObservation}:{})});
      const native=caseObservation||layerObservation||reservedParent&&!body.serverProductClarification?undefined:executorLoopForInput(adapters,input);
      if(!native&&(sources?.discoveryRunReference||sources?.discoveryReference))throw new AgUiInputError("此原任务需要既有的确认或观测续接流程。",422,"EXECUTOR_CAPABILITY_UNSUPPORTED");
      if(native){
       const parent=body.serverProductClarification;
       if(parent&&native.adapter.revision!==parent.revision)throw new AgUiInputError("原追问执行器版本暂不可用。",409,"PRODUCT_CLARIFICATION_ADAPTER_UNAVAILABLE");
       return prepareExecutorLoop(id,native.body,operationKey,native.adapter,tasks,workspaceDiscovery,workspaceResearch,native.adapter.capabilities?.approvedContext?{operations:tasks.operations,sources}:undefined);
      }
      if(!reservedParent&&!body.serverProductClarification&&!authorizedFlashApi(body.config))
        throw new AgUiInputError("当前执行器没有已启用的受控适配器，请选择可用执行器后重试。",422,"EXECUTOR_ADAPTER_UNAVAILABLE");
      return prepareRuntimeChat(services,id,input,tasks.chat.latestCompleted,{publicAnswer:true,caseObservation,layerObservation});
    },
      resolveCaseObservation,resolveLayerObservation,workspaceResearch,true,mapOperations,workspaceDiscovery,body=>!!runtimeActions?.enabled(body)||!!executorLoopForInput(adapters,body)?.adapter.capabilities?.approvedContext,tasks.operations,async(id,body)=>await runtimeActions?.recoverPlanning(id,body)||recoverProductPlanning(tasks,workspaceDiscovery,adapters,id,body),runtimeActions?.configForSelection,modelCatalog?.authorize);
    stopWork.push(() => chat.close());
    cataloguePresentationRoutes(business,tasks.cataloguePresentation);
    agUiWorkspaceInventory(business, tasks, tasks.chat.agUiPendingWorkspaceCalls,
      async id => typeof await tasks.chat.agUiFingerprint(id) === "string",account.store?canReadTask:undefined);
    business.delete("/api/tasks/:taskId",async(req,res,next)=>{
      const cancelled=await workspaceDiscovery.cancelForRun(req.params.taskId.toLowerCase(),req.get(workspaceDiscoveryAccessHeader));
      if(cancelled===undefined){next();return;}
      res.set("Cache-Control","no-store");
      if(cancelled==="missing"){res.status(404).json({error:"任务不存在。"});return;}
      res.sendStatus(cancelled?204:409);
    });
    taskStatusRoutes(business, "/api/tasks", {...tasks,
      runtimeStatus:workspaceDiscovery.statusForAuthorizedRun,
      get:async id=>{
        const task=await tasks.get(id);
        return task&&JSON.parse(task.body)?.type!=="workspace-operation"?task:undefined;
      },
      finish:async(id,status,result)=>{
        if(status==="cancelled"&&!JSON.parse((await tasks.get(id))?.body??"{}").serverRuntimeAction){
          const answer=await mapOperations.cancelRun(id,result);
          if(answer!==undefined)return answer;
        }
        return tasks.finish(id,status,result);
      }},
      {researchRecords:true,chatIdentity:true,
        readCatalogueOperation:(conversationId,operationId,req)=>workspaceDiscovery.read(conversationId,operationId,req.get(workspaceDiscoveryAccessHeader)),
        currentReader:currentArchiveReader,
        authorizeTask:(task,req)=>canReadTask(task.id,JSON.parse(task.body).conversationId,req),
        observationView:(task,result)=>taskObservationDeliveryView(tasks,task,result,
          async()=>!!await tasks.operations.transaction(db=>readExecutorAuthority(db,task.id))),
        readInterrupt:id=>tasks.chat.agUiInterrupt(id),
        readResumeParent:id=>tasks.chat.resumeParent(id),
        readResearchDelivery:tasks.chat.researchDelivery,
        readWorkspaceTool:id=>tasks.chat.agUiWorkspaceRecord(id),
        readCataloguePresentation:tasks.cataloguePresentation.read,
        readWorkspaceEffect:async(...input)=>(await mapOperations.read(...input))??tasks.workspaceEffects.read(...input),
        readWorkspaceEffects:mapOperations.history,
        recoverRecord:async task=>(await recoverObservationRecord(tasks,task))??recoverObservationResearchRecord(tasks,task),
        onCancelled:id=>{chat.cancel(id);void runtimeActions?.stopRun(id,"cancelled").catch(()=>console.error("OneEarth could not persist native local stop confirmation"));}});
    const publicQuestions=createPublicQuestions(publicQuestionIndex());
    if(publicQuestions.enabled){
      business.all(publicQuestions.rotationRoute,publicQuestions.getRotation);
      business.all(publicQuestions.route,publicQuestions.getMaterials);
    }
    business.use(["/api/settings/chat-home","/api/chat-home","/api/source-preview"],express.json({limit:"192kb"}));
    business.use(workspaceFiles(state,!!account.store,undefined,{
      ...chatHome.providers,publicQuestionReferences:publicQuestions.questionReferences,
    }));
    business.use(badRequest);

    const internal = express.Router();
    internal.use(webChannel.router);
    internal.use(badRequest);
    if(persistAdvanceEnforcement===true){
      if(!account.store)throw Error("匿名实例不能持久收紧推进策略。");
      await tasks.chat.persistAdvanceEnforcement();
    }
    void chatHome.ensureTrustedCardPublished().catch(()=>{});
    return {business, internal, stopAccepting, close:closeResources, chatHomeProviders:chatHome.providers, revokeChatHome:chatHome.revoke};
  } catch (error) {
    await closeResources().catch(() => console.error("OneEarth could not release runtime API resources"));
    throw error;
  }
}
