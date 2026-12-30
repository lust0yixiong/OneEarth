import {hasRunningLease,lockRunningLease} from "./runtime-lease-check";
import {accountsEnabled,lockWorkspaceAdmissionAccount} from "./account-ownership";
import {RuntimeFreshAdmissionPaused} from "./runtime-fresh-admission";
import {runtimeActionAdmission} from "./runtime-action-admission";
import {authorizedDiscoveryDelegationQuery,discoveryActionDomain} from "./workspace-discovery-action-domain";
import {authorizeExecutorAuthority,executorSourceBinding,executorAccessHash,readExecutorAuthority} from "./executor-run-authority";
import {createHash,randomUUID,timingSafeEqual} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type {Router,Response} from "express";
import type {PoolClient} from "pg";
import {workspaceIdPattern} from "../src/domain/workspace-research-state";
import {readWorkspaceDiscoveryAccepted,readWorkspaceDiscoveryAction,readWorkspaceDiscoveryReference,readWorkspaceDiscoveryResult,
  validWorkspaceDiscoveryKey,workspaceDiscoveryAccessHeader,type WorkspaceDiscoveryAccepted,type WorkspaceDiscoveryAction,
  type WorkspaceDiscoveryReference,type WorkspaceDiscoveryView} from "../src/domain/workspace-discovery";
import type {RuntimeOperation,RuntimeOperationsStore} from "./runtime-operations";
import type {TaskStore} from "./task-store";
import type {WorkspaceDiscoveryArchiveBinding} from "./workspace-discovery-archive";
import {lockWorkspaceResearchState,WorkspaceResearchConflict} from "./workspace-research-state";
import {modelSafeText} from "./model-context-safety";
import {assertPublicAnswerSafe} from "./public-answer-stream";
import {ExecutorLoopAdmissionInterrupted,readExecutorLoopHandoff,type ExecutorLoopHandoff} from "./executor-loop-contract";
import {modelExecutionContext} from "./model-execution-context";
import type {PostgresChatMessages} from "./postgres-chat-messages";
import {TaskConflict} from "./task-store";
import {runtimeTaskLease} from "./runtime-task-lease";
import {cancelledWorkspaceDiscoveryReceipt} from "./workspace-discovery-cancellation";
import type {Payload} from "./task-store";

const operationKind="discover-materials";
const dispatchWindow=180_000;
const digest=(data:string)=>createHash("sha256").update(data).digest("hex");
const id=(value:unknown):value is string=>typeof value==="string"&&workspaceIdPattern.test(value);

export class WorkspaceDiscoveryConflict extends Error {
  constructor(readonly status:404|409|503,readonly code:string,message:string){super(message);}
}
const missing=()=>new WorkspaceDiscoveryConflict(404,"DISCOVERY_OPERATION_NOT_FOUND","找不到这项资料发现操作。");
const conflict=()=>new WorkspaceDiscoveryConflict(409,"WORKSPACE_ACTION_ID_CONFLICT","该动作编号已用于另一份提交。");

function authorized(op:RuntimeOperation|undefined,conversationId:string,accessKey:unknown):op is RuntimeOperation{
  if(!op||op.kind!==operationKind||op.conversationId!==conversationId||!validWorkspaceDiscoveryKey(accessKey))return false;
  const hash=op.input.accessHash;
  return typeof hash==="string"&&validWorkspaceDiscoveryKey(hash)&&
    timingSafeEqual(Buffer.from(hash,"hex"),Buffer.from(executorAccessHash(accessKey),"hex"));
}
function publicView(op:RuntimeOperation):WorkspaceDiscoveryView {
  const result=readWorkspaceDiscoveryResult(op.result?.result);
  return {version:1,operationId:op.operationId,actionId:String(op.input.actionId),conversationId:op.conversationId,
    status:op.status,query:String(op.input.query),revision:Number(op.input.researchRevision),...(result?{result}:{})};
}
async function previous(db:PoolClient,conversationId:string,actionId:string){
  return (await db.query<{digest:string;decision:unknown}>(`SELECT digest,decision FROM runtime_workspace_research_actions
    WHERE conversation_id=$1 AND action_id=$2`,[conversationId,actionId])).rows[0];
}
type Run={runId:string;turnId:string};
type ExecutorLoop=ExecutorLoopHandoff["executorLoop"];
type ExecutorToolAdmission=Run&{conversationId:string;expectedRevision:number;accessKey:string;query:string;callId:string;
  adapter:ExecutorLoop["adapter"];continuation:ExecutorLoop["continuation"];
  cycleId?:number;authorizationOperationId?:string;reconcile?:boolean;completion?:"await-result"|"independent";cancelScope?:"run"|"independent"};
type Projection=(db:PoolClient,runId:string,status:"cancelled",result?:WorkspaceDiscoveryView["result"])=>Promise<boolean>;

export function workspaceDiscoveryOperations(operations:RuntimeOperationsStore,projectRun?:Projection,runtimeStatus?:TaskStore["runtimeStatus"],
  chat?:PostgresChatMessages,sharedAdmission?:ReturnType<typeof runtimeActionAdmission>){
  const admission=sharedAdmission??runtimeActionAdmission(operations,[discoveryActionDomain]);
  async function admitInTransaction(db:PoolClient,conversationId:string,input:WorkspaceDiscoveryAction,accessKey:string,origin?:Run,executorCallId?:string,metadata?:Payload,frozen?:{accessHash:string;revision:number;scope?:unknown}){
    const action=readWorkspaceDiscoveryAction(input);
    if(!action||!id(conversationId)||!validWorkspaceDiscoveryKey(accessKey)&&!frozen)throw missing();
    try{
      if(modelSafeText(action.query)!==action.query)throw Error("unsafe discovery query");
      assertPublicAnswerSafe(action.query);
    }catch{
      throw new WorkspaceDiscoveryConflict(409,"DISCOVERY_QUERY_REQUIRES_REDACTION","请删去问题中的内部地址或凭据信息再提交。");
    }
    const expected=digest(JSON.stringify(action));
    // Do not infer lock ownership from an optional origin. Nested calls re-enter on the same client.
    await lockWorkspaceAdmissionAccount(db,conversationId);
    const state=await lockWorkspaceResearchState(db,conversationId);
    const saved=await previous(db,conversationId,action.actionId);
    if(saved){
      // Executor replays are tied to the locked original run, whose tool call
      // always admits a new action rather than linking an existing operation.
      if(executorCallId!==undefined)throw conflict();
      const accepted=readWorkspaceDiscoveryAccepted(saved.decision);
      if(!accepted)throw conflict();
      const op=await operations.readInTransaction(db,accepted.operationId,!!origin);
      if(!authorized(op,conversationId,accessKey))throw missing();
      if(expected!==saved.digest)throw conflict();
      if(origin&&op.activeRunId!==origin.runId){
        if(op.activeRunId||(op.status!=="running"&&op.status!=="queued")||
          !await operations.linkRunInTransaction(db,op.operationId,{...origin,conversationId}))
          throw new WorkspaceDiscoveryConflict(409,"DISCOVERY_USE_ORIGINAL_OPERATION","该操作已受理，请读取或引用原结果。");
      }
      return accepted;
    }
    if(!frozen&&state.revision!==action.expectedRevision)throw new WorkspaceResearchConflict(state);
    const accepted:WorkspaceDiscoveryAccepted={operationId:randomUUID(),actionId:action.actionId,conversationId,status:"queued"};
    const stepId=randomUUID(),now=Date.now();
    if(executorCallId===undefined){
      // Compatibility facade: new UI and explicit AGUI actions use the same
      // domain preparation and atomic admission ledger as executor proposals.
      // Saved legacy mappings above stay authoritative and are never backfilled.
      try{await admission.admit(db,"ui:"+conversationId+":"+action.actionId,{
        operationId:accepted.operationId,stepId,actionId:action.actionId,conversationId,accessHash:executorAccessHash(accessKey),
        request:action,confirmed:true,...(origin?{originRunId:origin.runId,turnId:origin.turnId}:{}),
        frozen:{researchRevision:state.revision,...(state.range?{scope:state.range.scope}:{})},
      },{capability:"find_materials",query:action.query},{...metadata,runtimeActionStepId:stepId},"explicit-ui");}catch(error){if(error instanceof TaskConflict)throw conflict();throw error;}
    }else{
    await operations.createInTransaction(db,{...origin,operationId:accepted.operationId,conversationId,kind:operationKind,
      input:{actionId:action.actionId,accessHash:frozen?.accessHash??executorAccessHash(accessKey),query:action.query,researchRevision:frozen?.revision??state.revision,
        ...(frozen?(frozen.scope!==undefined?{scope:frozen.scope}:{}):(state.range?{scope:state.range.scope}:{})),
        ...(executorCallId!==undefined?{executorCallId}:{}),...metadata},
      checkpoint:{stepId,phase:"discover",expiresAt:now+dispatchWindow},
      wait:{stepId,kind:"service",request:{capability:operationKind,...(executorCallId!==undefined?{callId:executorCallId}:{})},
        expiresAt:now+dispatchWindow},wakeAt:now});
    }
    await db.query(`INSERT INTO runtime_workspace_research_actions(conversation_id,action_id,digest,origin,decision)
      VALUES ($1,$2,$3,$4,$5)`,[conversationId,action.actionId,expected,origin?{source:"chat",...origin}:{source:"workspace"},accepted]);
    return accepted;
  }

  async function admitExecutorTool({runId,conversationId,turnId,expectedRevision,accessKey,query,callId,adapter,continuation}:ExecutorToolAdmission){
    const executor=modelExecutionContext.getStore();
    if(!chat||executor?.role!=="foreground"||executor.taskId!==runId)
      throw new TaskConflict("工具提交必须来自原前台运行的执行器。");
    if(!id(runId)||!id(conversationId)||!id(turnId)||!validWorkspaceDiscoveryKey(accessKey))throw missing();
    const action=readWorkspaceDiscoveryAction({kind:operationKind,actionId:randomUUID(),expectedRevision,query});
    const definition=readExecutorLoopHandoff({kind:"workspace-discovery",operationId:runId,
      executorLoop:{version:1,completion:"await-result",callId,adapter,continuation}});
    if(!action||!definition||action.query.includes(accessKey)||JSON.stringify(definition).includes(accessKey))
      throw new TaskConflict("原工具调用的内容或续接标识无效。");
    return operations.transaction(async db=>{
      const accountMode=accountsEnabled();
      if(!accountMode)await lockWorkspaceResearchState(db,conversationId);
      const {rows:[original]}=await db.query<{status:string;terminal:boolean;handoff:unknown;research_revision:string|null;question:string}>(`
        SELECT m.status,a.terminal,m.handoff,m.body::jsonb#>>'{serverWorkspaceResearch,revision}' AS research_revision,m.body::jsonb->>'query' AS question
        FROM runtime_chat_messages m JOIN runtime_agui_runs a ON a.id=m.id
        WHERE m.id=$1 AND a.thread_id=$2 AND a.turn_id=$3
          AND m.body::jsonb->>'conversationId'=a.thread_id::text AND m.body::jsonb->>'turnId'=a.turn_id::text
          AND m.body::jsonb#>>'{config,executor}'=$4
        FOR UPDATE OF m`,[runId,conversationId,turnId,definition.executorLoop.adapter.kind]);
      if(!original)throw new TaskConflict("找不到工具调用所属的原运行。");
      if(accountMode){
        await lockWorkspaceAdmissionAccount(db,conversationId);
        await lockWorkspaceResearchState(db,conversationId);
      }

      const existing=await operations.readForRunInTransaction(db,runId);
      if(existing){
        if(!authorized(existing,conversationId,accessKey))throw missing();
        const [step]=await operations.stepsInTransaction(db,existing.operationId);
        if(existing.runId!==runId||existing.activeRunId!==runId||existing.turnId!==turnId||existing.activeTurnId!==turnId||
          existing.input.query!==action.query||existing.input.researchRevision!==expectedRevision||existing.input.executorCallId!==callId||
          !isDeepStrictEqual(original.handoff,{...definition,operationId:existing.operationId})||
          step?.kind!=="service"||step.request.callId!==callId)
          throw new TaskConflict("原工具调用的身份或内容不一致。");
        return {operationId:existing.operationId,callId};
      }
      if(original.status!=="planning"||original.terminal||original.handoff||
        original.research_revision!==null&&original.research_revision!==String(expectedRevision))
        throw new TaskConflict("原前台运行已停止受理这项工具调用。");
      const delegationQuery=authorizedDiscoveryDelegationQuery(original.question,action.query);
      const {operationId}=await admitInTransaction(db,conversationId,action,accessKey,{runId,turnId},callId,
        delegationQuery!==action.query?{delegationQuery}:undefined);
      await chat.handoffWorkspaceDiscoveryInTransaction(db,runId,operationId,Date.now(),definition.executorLoop);
      return {operationId,callId};
    });
  }

  async function admitExecutorCycleTool(input:ExecutorToolAdmission){
    const {runId,conversationId,turnId,callId,adapter,continuation,cycleId=0,authorizationOperationId}=input;
    const executor=modelExecutionContext.getStore(),lease=runtimeTaskLease.getStore();
    const background=executor?.role==="background"&&executor.taskId===runId&&lease?.id===runId;
    if(!chat||executor?.taskId!==runId||executor.role!=="foreground"&&!background)
      throw new TaskConflict("工具提交必须来自原运行的执行器。");
    if(!Number.isSafeInteger(cycleId)||cycleId<0||!id(runId)||!id(conversationId)||!id(turnId))throw missing();
    const action=readWorkspaceDiscoveryAction({kind:operationKind,actionId:randomUUID(),expectedRevision:input.expectedRevision,query:input.query});
    const definition=readExecutorLoopHandoff({kind:"workspace-discovery",operationId:runId,cycleId,
      executorLoop:{version:1,completion:"await-result",callId,adapter,continuation}});
    if(!action||!definition||validWorkspaceDiscoveryKey(input.accessKey)&&
      (action.query.includes(input.accessKey)||JSON.stringify(definition).includes(input.accessKey)))throw conflict();
    // Independence is admitted only for this read-only capability. It never grants
    // write permissions or extends the original run's model/data authority.
    const completion=input.completion??"await-result",cancelScope=input.cancelScope??"run";
    if(!["await-result","independent"].includes(completion)||!["run","independent"].includes(cancelScope)||
      cancelScope==="independent"&&completion!=="independent")throw conflict();
    return operations.transaction(async db=>{
      // Keep the original anonymous path, including its lease-renewal window.
      const anonymousState=accountsEnabled()?undefined:await lockWorkspaceResearchState(db,conversationId);
      const {rows:[original]}=await db.query<{status:string;terminal:boolean;handoff:unknown;body:string;question:string}>(`
        SELECT m.status,a.terminal,m.handoff,m.body,m.body::jsonb->>'query' AS question FROM runtime_chat_messages m
        JOIN runtime_agui_runs a ON a.id=m.id WHERE m.id=$1 AND a.thread_id=$2 AND a.turn_id=$3
          AND m.body::jsonb->>'conversationId'=a.thread_id::text AND m.body::jsonb->>'turnId'=a.turn_id::text
          AND m.body::jsonb#>>'{config,executor}'=$4 FOR UPDATE OF m`,[runId,conversationId,turnId,adapter.kind]);
      if(!original)throw conflict();
      // Match lockActionRun: message, background task, account, then range.
      // Revalidate the lease after any wait at the original fence below.
      if(!anonymousState){
        if(background)await db.query("SELECT id FROM runtime_tasks WHERE id=$1 AND status='running' AND lease_owner=$2 AND lease_fence=$3 FOR UPDATE",
          [runId,lease!.owner,lease!.fence]);
        await lockWorkspaceAdmissionAccount(db,conversationId);
      }
      const research=anonymousState??await lockWorkspaceResearchState(db,conversationId);
      const all=await operations.listForRunInTransaction(db,runId);
      const base=all.find(op=>op.operationId===authorizationOperationId)??all.find(op=>op.input.executorCycle===0);
      const current=await operations.executorCycleInTransaction(db,runId,cycleId);
      const recovering=!background&&input.reconcile===true&&cycleId===0&&chat.ownsPlanningRecovery(runId);
      // Raw browser keys are deliberately not persisted. Restart recovery can
      // use only the original server-owned authority, while this API holds its
      // exclusive startup window and the original Chat row is locked.
      let firstFrozen:{accessHash:string;revision:number;scope?:unknown}|undefined;
      if(recovering){
        const body=JSON.parse(original.body) as import("./runtime-turn-handoff").RuntimeTurnInput;
        const authority=await readExecutorAuthority(db,runId);
        if(!authority||authority.conversation_id!==conversationId||authority.turn_id!==turnId||
          !validWorkspaceDiscoveryKey(authority.access_hash)||!body.serverExecutorInput||
          body.serverExecutorInput.researchRevision!==input.expectedRevision)throw conflict();
        if(!base){
          if(research.revision!==input.expectedRevision)throw new WorkspaceResearchConflict(research);
          if(!isDeepStrictEqual(body.serverExecutorInput.scope,research.range?.scope))throw conflict();
          firstFrozen={accessHash:authority.access_hash,revision:input.expectedRevision,
            ...(body.serverExecutorInput.scope!==undefined?{scope:body.serverExecutorInput.scope}:{})};
        }else if(base.input.accessHash!==authority.access_hash)throw conflict();
      }
      if(background){
        if(!await lockRunningLease(db,runId,lease))throw new ExecutorLoopAdmissionInterrupted("原运行租约已经改变。");
        const saved=await db.query("SELECT checkpoint FROM runtime_steps WHERE id=$1",[runId]);
        const checkpoint=saved.rows[0]?.checkpoint;
        const next=checkpoint?.cycleId===cycleId-1&&checkpoint?.resumeStarted===true;
        const repairing=input.reconcile===true&&checkpoint?.cycleId===cycleId&&checkpoint?.resumeStarted!==true&&current&&!current.ready;
        if(!base||base.conversationId!==conversationId||base.turnId!==turnId||
          base.input.researchRevision!==input.expectedRevision||!next&&!repairing)throw new ExecutorLoopAdmissionInterrupted("原受理恢复阶段已经改变。");
      }else if(await hasRunningLease(db,runId))
        throw new ExecutorLoopAdmissionInterrupted("原运行已经由后台接手。");
      const matches=all.filter(op=>op.input.executorCallId===callId);
      if(matches.length){
        const op=matches[0];
        if(matches.length!==1||op.input.query!==action.query||op.input.executorCycle!==cycleId||
          op.input.executorCompletion!==completion||op.input.executorCancelScope!==cancelScope||
          !isDeepStrictEqual(op.input.executorLoop,definition.executorLoop)||op.turnId!==turnId||op.activeTurnId!==turnId||
          op.runId!==runId||op.activeRunId!==runId||op.conversationId!==conversationId||
          op.input.researchRevision!==input.expectedRevision||base&&(!isDeepStrictEqual(op.input.scope,base.input.scope)||op.input.accessHash!==base.input.accessHash)||
          (!background&&!recovering&&!authorized(op,conversationId,input.accessKey)))throw conflict();
        return {operationId:op.operationId,callId};
      }
      if(original.terminal||!(["planning","handed_off"].includes(original.status)))throw conflict();
      if(!background&&!recovering&&(cycleId!==0||!validWorkspaceDiscoveryKey(input.accessKey)||base&&!authorized(base,conversationId,input.accessKey)))throw missing();
      if(current?.ready)throw new TaskConflict("该执行器调用阶段已经停驻，不能追加操作。");
      const delegationQuery=authorizedDiscoveryDelegationQuery(original.question,action.query);
      const frozen=base?{accessHash:String(base.input.accessHash),revision:Number(base.input.researchRevision),
        ...(base.input.scope!==undefined?{scope:base.input.scope}:{})}:firstFrozen;
      await db.query("INSERT INTO runtime_executor_loop_cycles(run_id,cycle_id) VALUES($1,$2) ON CONFLICT DO NOTHING",[runId,cycleId]);
      const {operationId}=await admitInTransaction(db,conversationId,action,input.accessKey,{runId,turnId},callId,
        {executorCycle:cycleId,executorCallOrder:all.filter(op=>op.input.executorCycle===cycleId).length,executorLoop:definition.executorLoop,executorCompletion:completion,executorCancelScope:cancelScope,
          ...(delegationQuery!==action.query?{delegationQuery}:{})},frozen);
      await chat.handoffExecutorCycleInTransaction(db,runId,{...definition,operationId},Date.now());
      // The task row stays locked, but admission and handoff can outlast the lease.
      if(background&&!await lockRunningLease(db,runId,lease))throw new ExecutorLoopAdmissionInterrupted("原运行租约已经改变。");
      return {operationId,callId};
    });
  }

  async function readableOperation(conversationId:unknown,operationId:unknown,key:unknown){
    if(!id(conversationId)||!id(operationId)||!validWorkspaceDiscoveryKey(key))return;
    const op=await operations.read(operationId);
    if(authorized(op,conversationId,key))return op;
  }

  async function read(conversationId:unknown,operationId:unknown,key:unknown){
    const op=await readableOperation(conversationId,operationId,key);
    if(op)return publicView(op);
  }

  async function cancelledOperationStops(op:RuntimeOperation){
    if(op.status!=="cancelled")return;
    const stops=(await runtimeStatus?.(op.operationId))?.remoteStops;
    return stops?.length?stops:undefined;
  }

  async function cancelLocked(db:PoolClient,op:RuntimeOperation){
    const receipt=cancelledWorkspaceDiscoveryReceipt(op);
    return operations.cancelInTransaction(db,op.operationId,receipt,{project:async(tx,final)=>{
      if(final.input.executorCycle===undefined&&final.activeRunId&&!(await projectRun?.(tx,final.activeRunId,"cancelled",receipt?.result)))
        throw Error("原资料发现答复无法归档取消回执。");
    }});
  }
  return {
    admitInTransaction,admitExecutorTool,admitExecutorCycleTool,
    sealExecutorCycle:(runId:string,cycleId:number,outcome?:Payload)=>operations.transaction(async db=>{
      const execution=modelExecutionContext.getStore(),lease=runtimeTaskLease.getStore();
      if(execution?.taskId!==runId)throw new TaskConflict("执行器停驻不属于原轮。");
      const {rows:[original]}=await db.query(`SELECT m.id FROM runtime_chat_messages m JOIN runtime_agui_runs a ON a.id=m.id
        WHERE m.id=$1 AND m.status='handed_off' AND NOT a.terminal FOR UPDATE OF m`,[runId]);
      if(!original)return false;
      if(execution.role==="background"&&!await lockRunningLease(db,runId,lease))return false;
      const saved=await operations.executorCycleInTransaction(db,runId,cycleId);
      if(saved?.outcome&&outcome&&!isDeepStrictEqual(saved.outcome,outcome))throw new TaskConflict("原执行器停驻结果存在冲突。");
      const sealed=await operations.sealExecutorCycleInTransaction(db,runId,cycleId,outcome);
      if(execution.role==="background"&&!await lockRunningLease(db,runId,lease))throw new ExecutorLoopAdmissionInterrupted("原运行租约已经改变。");
      return sealed;
    }),
    admit:(conversationId:string,action:WorkspaceDiscoveryAction,key:string)=>
      operations.transaction(db=>admitInTransaction(db,conversationId,action,key)),
    read,
    async readStatus(conversationId:unknown,operationId:unknown,key:unknown){
      const op=await readableOperation(conversationId,operationId,key);
      if(!op)return;
      const remoteStops=await cancelledOperationStops(op);
      return {...publicView(op),...(remoteStops?{remoteStops}:{})};
    },
    async statusForAuthorizedRun(runId:string){
      const status=await runtimeStatus?.(runId)??{};
      if(status.runtimePhase?.phase!=="cancelled")return status;
      // Only an execution link can project stop facts into a Chat run.
      // A turn that cites an archived result has no such link.
      const all=operations.listForRun?await operations.listForRun(runId):[await operations.readForRun(runId)].filter((op):op is RuntimeOperation=>!!op);
      const remoteStops=(await Promise.all(all.filter(op=>op.kind===operationKind&&op.activeRunId===runId).map(cancelledOperationStops))).flatMap(stops=>stops??[]);
      return remoteStops.length?{...status,remoteStop:remoteStops[0],remoteStops}:status;
    },
    async authorityForReference(conversationId:string,reference:WorkspaceDiscoveryReference,runKey:unknown){
      if(!validWorkspaceDiscoveryKey(runKey)||!validWorkspaceDiscoveryKey(reference.accessKey))return;
      const binding=executorSourceBinding(await operations.read(reference.operationId),conversationId,reference.batchId,executorAccessHash(reference.accessKey));
      if(binding)return {accessHash:executorAccessHash(runKey),sources:[binding]};
    },
    async authorizeArchive(binding:WorkspaceDiscoveryArchiveBinding,conversationId:unknown,key:unknown) {
      if(binding.executorRunId){
        if(!id(conversationId)||!id(binding.executorRunId))return false;
        return operations.transaction(db=>authorizeExecutorAuthority(db,binding.executorRunId!,conversationId,key));
      }
      const operationIds=binding.operationIds??(binding.operationId?[binding.operationId]:[]);
      if(!operationIds.length||!id(conversationId)||!validWorkspaceDiscoveryKey(key)||operationIds.some(operationId=>!id(operationId)))return false;
      return (await Promise.all(operationIds.map(operationId=>operations.read(operationId))))
        .every(op=>authorized(op,conversationId,key));
    },
    async operationsForRun(runId:unknown,key:unknown){
      if(!id(runId)||!validWorkspaceDiscoveryKey(key))return;
      return operations.transaction(async db=>{
        const {rows:[run]}=await db.query<{conversationId:string;turnId:string}>(`SELECT a.thread_id AS "conversationId",a.turn_id AS "turnId"
          FROM runtime_chat_messages m JOIN runtime_agui_runs a ON a.id=m.id
          WHERE m.id=$1 AND m.body::jsonb->>'conversationId'=a.thread_id::text AND m.body::jsonb->>'turnId'=a.turn_id::text`,[runId]);
        if(!run)return;
        const all=(await operations.listForRunInTransaction(db,runId)).filter(op=>op.kind===operationKind);
        const authority=await authorizeExecutorAuthority(db,runId,run.conversationId,key);
        if(!authority&&(!all.length||all.some(op=>!authorized(op,run.conversationId,key))))return;
        if((await db.query("SELECT 1 FROM runtime_operation_runs WHERE run_id=$1 AND turn_id<>$2",[runId,run.turnId])).rowCount||
          all.some(op=>op.conversationId!==run.conversationId||!authorized(op,run.conversationId,key)))return;
        all.sort((a,b)=>Number(a.input.executorCycle??0)-Number(b.input.executorCycle??0)||Number(a.input.executorCallOrder??0)-Number(b.input.executorCallOrder??0)||a.operationId.localeCompare(b.operationId));
        return {version:1,runId,conversationId:run.conversationId,operations:all.map(publicView)};
      });
    },
    async readAction(conversationId:unknown,actionId:unknown,key:unknown){
      if(!id(conversationId)||!id(actionId)||!validWorkspaceDiscoveryKey(key))return;
      return operations.transaction(async db=>{
        const accepted=readWorkspaceDiscoveryAccepted((await previous(db,conversationId,actionId))?.decision);
        if(!accepted)return;
        if(authorized(await operations.readInTransaction(db,accepted.operationId),conversationId,key))return accepted;
      });
    },
    async readReference(conversationId:string,input:WorkspaceDiscoveryReference){
      const reference=readWorkspaceDiscoveryReference(input);
      if(!reference)return;
      const op=await read(conversationId,reference.operationId,reference.accessKey);
      if(op?.result?.batchId===reference.batchId)return op.result;
    },
    async cancel(conversationId:unknown,operationId:unknown,key:unknown){
      if(!id(conversationId)||!id(operationId)||!validWorkspaceDiscoveryKey(key))return;
      return operations.transaction(async db=>{
        const op=await operations.readInTransaction(db,operationId,true);
        if(authorized(op,conversationId,key))return cancelLocked(db,op);
      });
    },
    async cancelForRun(runId:string,key:unknown){
      if(!id(runId))return;
      return operations.transaction(async db=>{
        const all=await operations.listForRunInTransaction(db,runId);
        const own=all.filter(op=>op.kind===operationKind&&op.activeRunId===runId);
        if(!own.length)return;
        if(own.some(op=>!authorized(op,op.conversationId,key)))return "missing" as const;
        // Cycle runs are cancelled through the original queue's terminal CAS;
        // that same transaction cancels all run-owned operations. Independent
        // operations retain their admitted lifetime.
        if(own.some(op=>op.input.executorCycle!==undefined))return;
        const alias=own.length===1?own[0]:undefined;
        if(!alias)return "missing" as const;
        const op=await operations.readInTransaction(db,alias.operationId,true);
        if(!op)return;
        if(typeof op.input.executorCallId==="string"&&(op.status==="complete"||op.status==="failed"))return;
        return cancelLocked(db,op);
      });
    },
  };
}

export type WorkspaceDiscovery=ReturnType<typeof workspaceDiscoveryOperations>;

export function workspaceDiscoveryRoutes(router:Router,discovery:WorkspaceDiscovery){
  const noCache=(res:Response)=>res.set("Cache-Control","no-store");
  const notFound=(res:Response)=>res.status(404).json({code:"DISCOVERY_OPERATION_NOT_FOUND",error:"找不到这项资料发现操作。"});
  router.get("/api/tasks/:runId/operations",async(req,res)=>{
    noCache(res);
    const result=await discovery.operationsForRun(req.params.runId,req.get(workspaceDiscoveryAccessHeader));
    if(!result){notFound(res);return;}res.json(result);
  });
  router.post("/api/workspaces/:conversationId/actions",async(req,res,next)=>{
    if(req.body?.kind!==operationKind){next();return;}
    noCache(res);
    const action=readWorkspaceDiscoveryAction(req.body),key=req.get(workspaceDiscoveryAccessHeader);
    if(!req.is("application/json")){res.sendStatus(415);return;}
    if(!action||!id(req.params.conversationId)||!validWorkspaceDiscoveryKey(key)){
      res.status(400).json({code:"DISCOVERY_ACTION_INVALID",error:"资料发现动作或访问凭据格式无效。"});return;
    }
    try{
      const accepted=await discovery.admit(req.params.conversationId,action,key);
      res.status(202).location("/api/workspaces/"+accepted.conversationId+"/operations/"+accepted.operationId).json(accepted);
    }catch(error){
      if(error instanceof WorkspaceDiscoveryConflict||error instanceof RuntimeFreshAdmissionPaused){res.status(error.status).json({code:error.code,error:error.message});return;}
      if(error instanceof WorkspaceResearchConflict){res.status(409).json({code:error.code,error:error.message,state:error.state});return;}
      res.status(503).json({code:"DISCOVERY_OPERATION_UNAVAILABLE",error:"资料发现暂时不能受理。"});
    }
  });
  router.get("/api/workspaces/:conversationId/actions/:actionId",async(req,res)=>{
    noCache(res);
    const accepted=await discovery.readAction(req.params.conversationId,req.params.actionId,req.get(workspaceDiscoveryAccessHeader));
    if(!accepted){notFound(res);return;}
    res.json(accepted);
  });
  const path="/api/workspaces/:conversationId/operations/:operationId";
  router.get([path,path+"/record"],async(req,res)=>{
    noCache(res);
    const archived=req.path.endsWith("/record");
    const read=archived?discovery.read:discovery.readStatus;
    const found=await read(req.params.conversationId,req.params.operationId,req.get(workspaceDiscoveryAccessHeader));
    if(!found||archived&&!found.result){notFound(res);return;}
    res.json(found);
  });
  router.delete(path,async(req,res)=>{
    noCache(res);
    const cancelled=await discovery.cancel(req.params.conversationId,req.params.operationId,req.get(workspaceDiscoveryAccessHeader));
    if(cancelled===undefined){notFound(res);return;}
    res.sendStatus(cancelled?204:409);
  });
}
