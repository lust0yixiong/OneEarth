import {navigationFlightFromSteps,validNavigationViewReceipt} from "./navigation-arrival";
import {accountAccessHash,lockWorkspaceAdmissionAccount} from "./account-ownership";
import {coverageResponseAllowsNewDirectoryAction} from "./coverage-freshness";
import {normalizeResearchCoverage,sameResearchFilters} from "../src/domain/workspace-research-state";
import {matchesFlightGround} from "../src/domain/flight-catalogue";
import {readResearchRangeScope} from "../src/domain/research-range";
import {gridSpec} from "../src/domain/spatial";
import {resolveMapNavigation} from "./spatial-research-client";
import type {RuntimeNavigationResolution,RuntimeNavigationResult} from "../src/domain/runtime-action";
import {assertRuntimeFreshAdmissionOpen,RuntimeFreshAdmissionPaused} from "./runtime-fresh-admission";
import {validCatalogueViewReceipt} from "./catalogue-view-transition";
export {readCompletedCatalogueViewTransition} from "./catalogue-view-transition";
import {readControlApplicationInTransaction,readMapApplicationInTransaction,workspaceMapApplicationsSchema} from "./workspace-map-application";
export {readMapApplicationInTransaction} from "./workspace-map-application";
import {readCatalogueOperationSource} from "./workspace-catalogue-query-operation";
import {isDeepStrictEqual} from "node:util";
import {cataloguePresentationTarget,boundCatalogueMapBatch,readCataloguePresentationWrite,type CatalogueOperationResult,type CatalogueOperationState} from "../src/domain/catalogue-presentation";
import type {RuntimeCatalogueTarget} from "../src/domain/runtime-action";
import type {RuntimeActionContext,RuntimeActionDomain} from "./runtime-action-domain";
import express,{type Router} from "express";
import {runtimeActionAdmission,lockVerifiedActionInTransaction,runtimeActionDigest} from "./runtime-action-admission";
import {validContext} from "./validation";
import {defaultChatModel} from "../src/domain/chat-model";
import {createClarificationPrompt} from "../src/domain/clarification";
import {validWorkspaceDiscoveryKey,workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {workspaceIdPattern} from "../src/domain/workspace-research-state";
import {createHash} from "node:crypto";
import {TaskConflict} from "./task-store";
import {randomUUID} from "node:crypto";
import type {PoolClient} from "pg";
import {flightCatalogueIntent,validFlightMapReceipt,type FlightMapReceipt} from "../src/domain/flight-catalogue";
import type {ResearchRangeInput} from "../src/domain/research-range";
import type {DiscoveryResponse} from "../src/domain/types";
import {readWorkspaceEffectReceipt,workspaceCollectionReceiptMatches,workspaceControlReceiptMatches,type WorkspaceCollectionCommand,type WorkspaceControlCommand,type WorkspaceControlApplication,type WorkspaceCatalogueApplicationWrite,type WorkspaceCatalogueApplication,type WorkspaceActionEffect,type WorkspaceEffectCommand,type WorkspaceEffectReceipt} from "../src/domain/workspace-action-effect";
import {workspacePageHash} from "./ag-ui-input";
import {finishAgUi,writeAgUiWorkspaceEffect} from "./ag-ui-persistence";
import {mergeWorkspaceEffectReceipt,retainedWorkspaceEffectResult,workspaceEffectCommand} from "./postgres-workspace-effects";
import type {RuntimeOperation,RuntimeOperationBody,RuntimeOperationsStore,RuntimeOperationStep} from "./runtime-operations";
import {presentationMessage,readFlightCatalogue} from "./runtime-workspace-effect";
import type {RuntimeServices,RuntimeTurnInput} from "./runtime-turn";
import {TaskParked,type Payload} from "./task-store";

import {verifyMapControlPublication} from "./workspace-control-action";

const kind="workspace-map";
const waitMs=45_000;
type MapInput={collection?:WorkspaceCollectionCommand;control?:WorkspaceControlCommand;body:RuntimeTurnInput;retained:DiscoveryResponse;pageHash:string;executorAction?:boolean;executionRunId?:string;executionTurnId?:string;source?:RuntimeCatalogueTarget;navigation?:{place:string;expectedView:NonNullable<RuntimeTurnInput["context"]["workspaceView"]>}};
type Checkpoint={stepId:string;scope?:ResearchRangeInput["scope"]};
type BrowserRequest={command:WorkspaceEffectCommand;startedAt:number};
type CatalogueRequest={flight:Extract<FlightMapReceipt,{state:"arrived"}>;place:string;present:boolean};
type MapOperation=RuntimeOperation&{input:MapInput};

function mapOperation(op:RuntimeOperationBody|undefined): op is RuntimeOperation & MapOperation {
  return op?.kind===kind&&typeof (op.runId??op.input.executionRunId)==="string"&&typeof (op.turnId??op.input.executionTurnId)==="string";
}
function mapTargetRevision(op:MapOperation,step:RuntimeOperationStep){
  const command=(step.request as BrowserRequest).command;
  if(command.kind!=="catalogue-presentation")return;
  return command.targetRevision??runtimeActionDigest({target:command.target,view:op.input.body.context.workspaceView,researchRevision:op.input.researchRevision});
}
function browserWait(command:WorkspaceEffectCommand,owner:string){
  const startedAt=Date.now();
  return {stepId:randomUUID(),kind:"browser" as const,request:{command,startedAt},owner,expiresAt:startedAt+waitMs};
}
function effectFor(op:MapOperation,step:RuntimeOperationStep,includeCommand=false):WorkspaceActionEffect|undefined {
  if(step.kind!=="browser"||step.expiresAt===undefined)return;
  let {command}=step.request as BrowserRequest;
  const runId=op.activeRunId??op.runId??op.input.executionRunId!,turnId=op.activeTurnId??op.turnId??op.input.executionTurnId!;
  if(command.kind==="catalogue-presentation")command={...command,targetRevision:mapTargetRevision(op,step),target:{...command.target,runId,turnId}};
  const receipt=readWorkspaceEffectReceipt(step.receipt?.payload);
  const status=step.state==="failed"?"cancelled":step.state;
  return {version:1,conversationId:op.conversationId,runId,turnId,...(op.input.executorAction?{runtimeAction:true as const}:{}),
    actionId:op.operationId,operationId:op.operationId,effectId:step.stepId,stepId:step.stepId,stepOrder:step.ordinal,
    kind:command.kind,status,expiresAt:step.expiresAt,...(receipt?{receipt,receiptLate:step.receipt?.late??false}:{}),
    ...(includeCommand&&status==="waiting"&&step.expiresAt>Date.now()?{command}:{})};
}
async function effectWithApplication(db:PoolClient,op:MapOperation,step:RuntimeOperationStep,effect:WorkspaceActionEffect){
  if(effect.kind==="workspace-control"){
    const controlApplication=await readControlApplicationInTransaction(db,op.operationId,step.stepId);
    return {...effect,...(controlApplication?{controlApplication}:{})};
  }
  if(effect.kind!=="catalogue-presentation")return effect;
  const application=await readMapApplicationInTransaction(db,op.operationId,step.stepId);
  return {...effect,...(application?{application}:{})};
}
async function projectEffect(db:PoolClient,op:MapOperation,step:RuntimeOperationStep,command=false){
  const effect=effectFor(op,step,command);
  if(effect&&(op.activeRunId??op.runId))await writeAgUiWorkspaceEffect(db,effect.runId,await effectWithApplication(db,op,step,effect),effect.command);
}
async function finishRun(db:PoolClient,op:MapOperation,status:"complete"|"failed"|"cancelled",result:Payload){
  if(op.input.executorAction)return; // The original executor consumes operation facts and owns product Chat delivery.
  const now=Date.now();
  const changed=await db.query("UPDATE runtime_chat_messages SET status=$2,terminal=$3,updated=$4 WHERE id=$1 AND status='handed_off'",
    [op.runId,status,result,now]);
  if(!changed.rowCount)throw Error("原工作台运行无法完成。");
  await finishAgUi(db,op.runId!,status,result);
  await db.query("INSERT INTO runtime_chat_events(id,at,payload) VALUES ($1,$2,$3)",
    [op.runId,now,{...result,runtimePhase:{phase:status}}]);
}

export function runtimeMapOperations(operations:RuntimeOperationsStore){
  return {
    initialize:()=>operations.transaction(async db=>{await db.query(workspaceMapApplicationsSchema);}),
    application:(conversationId:string,operationId:string,stepId:string,token:string,fact:WorkspaceCatalogueApplicationWrite)=>operations.transaction(async db=>{
      const op=await operations.readInTransaction(db,operationId,true);
      if(!mapOperation(op)||op.conversationId!==conversationId)return {status:404 as const};
      const step=await operations.readStepInTransaction(db,operationId,stepId,true);
      if(!step||step.kind!=="browser"||workspacePageHash(token)!==step.owner)return {status:404 as const};
      const {command,startedAt}=step.request as BrowserRequest;
      if(fact.observedAt<startedAt-10000||fact.observedAt>Date.now()+10000||step.expiresAt!==undefined&&fact.observedAt>step.expiresAt)return {status:409 as const};
      if(command.kind==="workspace-control"){
        if(!op.input.control||fact.targetRevision!==command.targetRevision)return {status:409 as const};
        const application:WorkspaceControlApplication={...fact,kind:command.kind,operationId,stepId};
        const prior=await readControlApplicationInTransaction(db,operationId,stepId);
        if(prior)return isDeepStrictEqual(prior,application)?{status:200 as const,application:prior}:{status:409 as const};
        await db.query("INSERT INTO runtime_workspace_map_applications(operation_id,step_id,page_hash,target_revision,application) VALUES($1,$2,$3,$4,$5)",[operationId,stepId,step.owner,fact.targetRevision,application]);
        return {status:200 as const,application};
      }
      if(command.kind!=="catalogue-presentation"||fact.targetRevision!==mapTargetRevision(op,step))return {status:409 as const};
      const prior=await readMapApplicationInTransaction(db,operationId,stepId);
      if(prior)return isDeepStrictEqual({state:prior.state,observedAt:prior.observedAt,targetRevision:prior.targetRevision},fact)?{status:200 as const,application:prior}:{status:409 as const};
      const target=command.target;
      const application:WorkspaceCatalogueApplication={...fact,operationId,stepId,sourceRunId:target.sourceRunId??target.runId,sourceTurnId:target.sourceTurnId??target.turnId,
        batchId:target.batchId,coverageRevision:target.coverageRevision,items:target.items};
      await db.query("INSERT INTO runtime_workspace_map_applications(operation_id,step_id,page_hash,target_revision,application) VALUES($1,$2,$3,$4,$5)",[operationId,stepId,step.owner,fact.targetRevision,application]);
      return {status:200 as const,application};
    }),
    start:(runId:string,body:RuntimeTurnInput,pageHash:string,command:WorkspaceEffectCommand,result:DiscoveryResponse)=>
      operations.transaction(async db=>{
        const {rows:[message]}=await db.query<{body:string}>(
          "SELECT body FROM runtime_chat_messages WHERE id=$1 AND status='planning' FOR UPDATE",[runId]);
        if(!message)return false;
        const original=JSON.parse(message.body) as RuntimeTurnInput;
        if(original.conversationId!==body.conversationId||original.turnId!==body.turnId)throw Error("原工作台运行归属不一致。");
        const retained=retainedWorkspaceEffectResult(result);
        if(command.kind==="flight")retained.message="已保存本轮飞行目标，等待原页面的实际到达回执。";
        const wait=browserWait(command,pageHash),operationId=randomUUID();
        const op=await operations.createInTransaction(db,{operationId,runId,
          conversationId:body.conversationId,turnId:body.turnId,kind,input:{body:original,retained,pageHash},wait,
          checkpoint:{stepId:wait.stepId,cancelledResult:retained,failedResult:retained}});
        if(!mapOperation(op))throw Error("未能接收原工作台操作。");
        const step=await operations.readStepInTransaction(db,operationId,wait.stepId);
        if(!step)throw Error("未能保存原工作台待办。");
        await db.query("UPDATE runtime_chat_messages SET status='handed_off',updated=$2 WHERE id=$1",[runId,Date.now()]);
        await projectEffect(db,op,step,true);
        return true;
      }),
    async readOperation(operationId:string,token?:string){
      const op=await operations.read(operationId);
      if(!mapOperation(op))return [];
      const effects:WorkspaceActionEffect[]=[];
      for(const step of await operations.steps(operationId)){
        const effect=effectFor(op,step,op.currentStepId===step.stepId&&workspacePageHash(token)===step.owner);
        if(effect)effects.push(await operations.transaction(db=>effectWithApplication(db,op,step,effect)));
      }
      return effects;
    },
    async readAll(runId:string,token?:string){
      const all=(await operations.listForRun(runId)).filter(mapOperation);
      const effects:WorkspaceActionEffect[]=[];
      for(const op of all)for(const step of await operations.steps(op.operationId)){
        const effect=effectFor(op,step,op.currentStepId===step.stepId&&workspacePageHash(token)===step.owner);
        if(effect)effects.push(await operations.transaction(db=>effectWithApplication(db,op,step,effect)));
      }
      return effects;
    },
    async read(runId:string,token?:string){
      const all=(await operations.listForRun(runId)).filter(mapOperation);
      const op=all.at(-1);
      if(!op)return;
      const current=(await operations.steps(op.operationId)).filter(step=>step.kind==="browser").at(-1);
      if(!current)return;
      const effect=effectFor(op,current,op.currentStepId===current.stepId&&workspacePageHash(token)===current.owner);
      return effect?await operations.transaction(db=>effectWithApplication(db,op,current,effect)):undefined;
    },
    async history(runId:string){
      const all=(await operations.listForRun(runId)).filter(mapOperation),effects:WorkspaceActionEffect[]=[];
      for(const op of all)for(const step of await operations.steps(op.operationId)){
        const effect=effectFor(op,step);if(effect)effects.push(await operations.transaction(db=>effectWithApplication(db,op,step,effect)));
      }
      return effects.length?effects:undefined;
    },
    receipt:(conversationId:string,operationId:string,stepId:string,token:string,receipt:WorkspaceEffectReceipt)=>
      operations.transaction(async db=>{
        const op=await operations.readInTransaction(db,operationId,true);
        if(!mapOperation(op))return;
        if(op.conversationId!==conversationId)return {status:404 as const};
        const step=await operations.readStepInTransaction(db,operationId,stepId,true);
        if(!step||step.kind!=="browser"||workspacePageHash(token)!==step.owner)return;
        const effect=effectFor(op,step);
        if(!effect)return {status:404 as const};
        const {command,startedAt}=step.request as BrowserRequest;
        const adjusted=command.kind==="catalogue-presentation"?{...command,target:{...command.target,runId:effect.runId,turnId:effect.turnId}}:command;
        const application=await readMapApplicationInTransaction(db,operationId,stepId);
        if(receipt.kind==="catalogue-presentation"&&receipt.application&&(!application||receipt.application.state!==application.state))return {status:409 as const};
        if(receipt.kind==="catalogue-presentation"&&receipt.resultingView&&!validCatalogueViewReceipt(op,step,command,receipt,application,Date.now()))return {status:409 as const};
        if(op.input.navigation&&receipt.kind==="flight"&&receipt.flight.state==="arrived"&&(command.kind!=="flight"||!validNavigationViewReceipt(command,receipt,startedAt,effect.expiresAt)))return {status:409 as const};
        if(receipt.kind==="workspace-collection"&&(!op.input.collection||command.kind!=="workspace-collection"||
          !workspaceCollectionReceiptMatches(command,receipt,operationId)))return {status:409 as const};
        if(receipt.kind==="workspace-control"){
          if(!op.input.control||command.kind!=="workspace-control"||!workspaceControlReceiptMatches(command,receipt))return {status:409 as const};
          const saved=await readControlApplicationInTransaction(db,operationId,stepId);
          if(!saved||saved.state!==receipt.state||saved.observedAt>receipt.observedAt||
            receipt.rendering&&receipt.rendering.observedAt<saved.observedAt)return {status:409 as const};
        }
        if(!step.receipt&&receipt.kind==="catalogue-presentation"&&
          receipt.presentation.items.some(item=>item.observedAt>effect.expiresAt))return {status:409 as const};
        const canonicalReceipt=receipt.kind==="catalogue-presentation"?{kind:receipt.kind,presentation:receipt.presentation,...(receipt.resultingView?{resultingView:receipt.resultingView}:{})}:receipt;
        const fact=mergeWorkspaceEffectReceipt({...effect,command:adjusted},canonicalReceipt,startedAt,Date.now());
        if(!fact||fact.kind==="catalogue-presentation"&&(command.kind!=="catalogue-presentation"||
          fact.presentation.items.length!==command.target.items.length))return {status:409 as const};
        const accepted=await operations.receiptInTransaction(db,{operationId,stepId,kind:"browser",owner:step.owner,
          receiptId:stepId,payload:fact});
        if(!accepted.step||accepted.status==="missing")return {status:404 as const};
        if(accepted.status==="conflict")return {status:409 as const};
        const saved=effectFor(op,accepted.step);
        if(!saved)throw Error("已保存的工作台回执无法读取。");
        return {status:200 as const,effect:await effectWithApplication(db,op,accepted.step,saved)};
      }).then(async result=>{
        if(result?.status===200)await operations.transaction(async db=>{
          const op=await operations.readInTransaction(db,operationId),step=await operations.readStepInTransaction(db,operationId,stepId);
          if(mapOperation(op)&&step)await projectEffect(db,op,step);
        }).catch(()=>{}); // Fact is durable; the ordinary read projection can recover a missed event.
        return result;
      }),
    async cancelRun(runId:string,payload:Payload){
      const all=(await operations.listForRun(runId)).filter(mapOperation).filter(op=>!op.input.executorAction);
      if(!all.length)return;
      return operations.transaction(async db=>{
        let changed=false;
        for(const op of all){
          const locked=await operations.readInTransaction(db,op.operationId,true);
          if(!mapOperation(locked)||locked.input.executorCancelScope==="independent")continue;
          const result={...payload,result:retainedResult(locked,await operations.stepsInTransaction(db,op.operationId))};
          if(await operations.cancelInTransaction(db,op.operationId,result)){
            changed=true;await finishRun(db,locked,"cancelled",result);
          }
        }
        return changed;
      });
    },
  };
}

function retainedResult(op:MapOperation,steps:RuntimeOperationStep[]){
  const query=steps.filter(step=>step.kind==="service"&&step.state==="received").at(-1)?.receipt?.payload.result;
  return query as DiscoveryResponse|undefined??op.input.retained;
}

export async function failWorkspaceMapOperation(operations:RuntimeOperationsStore,op:RuntimeOperation){
  if(!mapOperation(op))return false;
  return operations.transaction(async db=>{
    const original=await operations.readInTransaction(db,op.operationId,true);
    if(!mapOperation(original))return false;
    const last=(await operations.stepsInTransaction(db,op.operationId)).at(-1);
    if(original.input.executorAction&&!await lockVerifiedActionInTransaction(db,original,{expectedStepId:last?.stepId,allowedStates:["waiting","received","expired","failed","cancelled"]}))return false;
    const result={error:"工作台操作未完成，已保存的结果仍可查看。",code:"operation_failed",
      result:retainedResult(original,await operations.stepsInTransaction(db,op.operationId))};
    return operations.finishInTransaction(db,op.operationId,"failed",result,tx=>finishRun(tx,original,"failed",result));
  });
}

export async function runWorkspaceMapOperation(services:RuntimeServices,operations:RuntimeOperationsStore,op:RuntimeOperation,
  checkpoint:Payload|undefined,signal:AbortSignal,emit:(event:Payload)=>void){
  if(!mapOperation(op))return {error:"工作台操作身份无效。",code:"operation_invalid"};
  if(op.input.collection)return runAdmittedWorkspaceCollection(operations,op,signal);
  if(op.input.control)return runAdmittedWorkspaceControl(operations,op,signal);
  if(op.input.navigation)return runAdmittedMapNavigation(services,operations,op,checkpoint,signal);
  const origin=op;
  const {operationId,input:{body,retained,pageHash}}=op;
  const runId=op.runId??op.input.executionRunId!;
  const saved=checkpoint as Checkpoint|undefined;
  let step=saved&&await operations.readStep(operationId,saved.stepId);
  async function finish(result:Payload){
    const status=result.error?"failed":"complete";
    const changed=await operations.transaction(async db=>{
      if(origin.input.executorAction&&!await lockVerifiedActionInTransaction(db,origin,
        {expectedStepId:step?.stepId??saved?.stepId,allowedStates:["received","expired","failed","cancelled"]}))return false;
      const application=step&&await readMapApplicationInTransaction(db,operationId,step.stepId);
      const withApplication={...result,businessApplication:application??{state:"unconfirmed"}};
      return operations.finishInTransaction(db,operationId,status,withApplication,tx=>finishRun(tx,origin,status,withApplication));
    });
    if(!changed)signal.throwIfAborted();
    return new TaskParked();
  }
  if(!step||!saved)return finish({error:"原操作检查点不可用。",code:"operation_checkpoint_unavailable",result:retained});
  if(step.state==="waiting"&&step.expiresAt!==undefined&&step.expiresAt<=Date.now()){
    step=await operations.transaction(async db=>{
      const expired=await operations.expireInTransaction(db,operationId,saved.stepId);
      return expired;
    })??await operations.readStep(operationId,saved.stepId);
    if(!step)return new TaskParked();
    await operations.transaction(db=>projectEffect(db,op,step!)).catch(()=>{});
  }
  if(step.state==="expired"){
    const prior=retainedResult(op,await operations.steps(operationId));
    return finish({result:{...prior,message:step.kind==="service"?"目录步骤已超时。已保存的操作记录仍可查看。":
      (step.request as BrowserRequest).command.kind==="flight"?"等待原页面的飞行到达回执已超时，本轮未查询目录。":
      prior.message+"\n\n等待原页面绘制已超时。未确认的条目未计作已绘制。"}});
  }
  if(step.state==="cancelled"||step.state==="failed")return new TaskParked();
  signal.throwIfAborted();
  if(step.kind==="browser"){
    if(step.state!=="received")return new TaskParked();
    const receipt=readWorkspaceEffectReceipt(step.receipt?.payload);
    if(!receipt)return finish({error:"原页面回执不可用。",code:"operation_receipt_unavailable",result:retained});
    if(receipt.kind==="catalogue-presentation"){
      const prior=retainedResult(op,await operations.steps(operationId));
      return finish({result:{...prior,message:prior.message+"\n\n"+presentationMessage(receipt.presentation.items)},
        presentation:receipt.presentation,
        rendering:{state:receipt.presentation.items.every(item=>item.state==="rendered")?"rendered":receipt.presentation.items.some(item=>item.state==="superseded")?"superseded":"failed",items:receipt.presentation.items}});
    }
    if(receipt.kind!=="flight")return finish({error:"原页面回执类型不符。",code:"operation_receipt_unavailable",result:retained});
    const flight=receipt.flight;
    if(!validFlightMapReceipt(flight)||flight.state!=="arrived")return finish({result:{...retained,message:
      flight.state==="superseded"?"飞行已被后续地图操作替代，本轮未查询目录。":
      "原页面未能确认飞行到达和地面范围，本轮未查询目录。"}});
    const {command}=step.request as BrowserRequest;
    const request:CatalogueRequest={flight,place:command.kind==="flight"?command.placeLabel:"",
      present:flightCatalogueIntent(body.query)?.present===true};
    const stepId=randomUUID();
    await operations.wait(operationId,{stepId,kind:"service",request,expiresAt:Date.now()+waitMs},
      {stepId,cancelledResult:retained,failedResult:retained},{wakeAt:Date.now()});
    return new TaskParked();
  }
  if(step.kind!=="service")return finish({error:"原工作台步骤类型无效。",code:"operation_step_invalid",result:retained});
  if(step.state==="waiting"){
    const dispatch=await operations.prepareDispatch(operationId,step.stepId);
    if(!dispatch){
      await operations.reschedule(operationId,step.stepId,Date.now());
      return new TaskParked();
    }
    const request=step.request as CatalogueRequest;
    // Coverage and catalogue are versioned read operations. The frozen scope in
    // the checkpoint and stable request ID keep retries on the same result batch.
    const result=await readFlightCatalogue(services,{...request,body,runId,retained,batchId:dispatch.requestId,scope:saved.scope,
      saveScope:scope=>services.tasks.saveStep?.(operationId,{...saved,scope,cancelledResult:retained,failedResult:retained})},
      signal,emit);
    if(result instanceof TaskParked)return result;
    signal.throwIfAborted();
    await operations.receipt({operationId,stepId:step.stepId,kind:"service",requestId:dispatch.requestId,
      receiptId:dispatch.requestId,payload:result},{requireLease:true});
    return new TaskParked();
  }
  const result=step.receipt?.payload;
  if(!result)return finish({error:"原目录结果不可用。",code:"operation_result_unavailable",result:retained});
  const response=result.result as DiscoveryResponse|undefined;
  const command=response&&workspaceEffectCommand(response,{runId,conversationId:op.conversationId,turnId:op.turnId??op.input.executionTurnId!});
  if(command?.kind!=="catalogue-presentation")return finish(result);
  const wait=browserWait(command,pageHash);
  const next=await operations.transaction(db=>operations.waitInTransaction(db,operationId,wait,
    {stepId:wait.stepId,cancelledResult:response,failedResult:response}));
  if(next)await operations.transaction(db=>projectEffect(db,op,next,true)).catch(()=>{});
  return new TaskParked();
}


async function runAdmittedWorkspaceCollection(operations:RuntimeOperationsStore,op:MapOperation,signal:AbortSignal){
 const stepId=typeof op.checkpoint?.stepId==="string"?op.checkpoint.stepId:undefined;
 const saved=stepId&&await operations.readStep(op.operationId,stepId);
 if(!saved||saved.kind!=="browser")return new TaskParked();
 signal.throwIfAborted();
 await operations.transaction(async db=>{
  const current=saved.state==="waiting"&&saved.expiresAt!==undefined&&saved.expiresAt<=Date.now()
   ?await operations.expireInTransaction(db,op.operationId,saved.stepId)??saved:saved;
  if(!await lockVerifiedActionInTransaction(db,op,{expectedStepId:current.stepId,allowedStates:["received","expired"]}))return;
  const receipt=readWorkspaceEffectReceipt(current.receipt?.payload);
  const confirmed=receipt?.kind==="workspace-collection"&&!current.receipt?.late&&workspaceCollectionReceiptMatches(op.input.collection!,receipt,op.operationId);
  await operations.finishInTransaction(db,op.operationId,confirmed?"complete":"failed",confirmed?{collection:receipt,result:op.input.retained}:
   {result:op.input.retained,error:"原页面未能确认工作台资料动作。",code:"WORKSPACE_COLLECTION_UNCONFIRMED"});
  if(current.state==="expired")await projectEffect(db,op,current);
 });
 return new TaskParked();
}

async function runAdmittedWorkspaceControl(operations:RuntimeOperationsStore,op:MapOperation,signal:AbortSignal){
 const command=op.input.control!;
 // Accepting the current step clears the live waiting pointer. The
 // checkpoint still names the same immutable step for worker continuation.
 const stepId=typeof op.checkpoint?.stepId==="string"?op.checkpoint.stepId:undefined;
 if(!stepId)return new TaskParked();
 let step=await operations.readStep(op.operationId,stepId);
 if(!step)return new TaskParked();
 signal.throwIfAborted();
 if(step.state==="waiting"&&step.expiresAt!==undefined&&step.expiresAt<=Date.now()){
  step=await operations.transaction(db=>operations.expireInTransaction(db,op.operationId,stepId))??step;
  if(step.kind==="browser")await operations.transaction(db=>projectEffect(db,op,step!)).catch(()=>{});
 }
 const locked=(db:PoolClient,states:string[])=>lockVerifiedActionInTransaction(db,op,{expectedStepId:stepId,allowedStates:states});
 const finish=(error?:string)=>operations.transaction(async db=>{
  if(!await locked(db,["received","expired"]))return;
  const receipt=readWorkspaceEffectReceipt(step!.receipt?.payload);
  const application=await readControlApplicationInTransaction(db,op.operationId,stepId);
  const validReceipt=receipt?.kind==="workspace-control"&&!step!.receipt?.late&&workspaceControlReceiptMatches(command,receipt);
  await operations.finishInTransaction(db,op.operationId,error?"failed":"complete",{
   result:op.input.retained,...(application?{businessApplication:application}:{}),...(validReceipt?{control:receipt}:{}),
   ...(error?{error,code:"WORKSPACE_CONTROL_UNCONFIRMED"}:{})});
 });
 if(step.state==="expired"){await finish("等待原页面或原发布修订的回执已超时。");return new TaskParked();}
 if(step.kind==="service"&&step.state==="waiting"){
  if(!await operations.transaction(db=>locked(db,["waiting"])))return new TaskParked();
  const dispatch=await operations.prepareDispatch(op.operationId,stepId);if(!dispatch)return new TaskParked();
  const valid=await verifyMapControlPublication(command.expectedView,command.action,signal);
  signal.throwIfAborted();
  await operations.transaction(async db=>{
   if(!await locked(db,["waiting"]))return;
   await operations.receiptInTransaction(db,{operationId:op.operationId,stepId,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,
    payload:{verified:valid,...(valid?{targetRevision:command.targetRevision}:{})}},{requireLease:true});
  });
 }else if(step.kind==="service"&&step.state==="received"){
  if(step.receipt?.late||step.receipt?.payload.verified!==true||step.receipt.payload.targetRevision!==command.targetRevision){
   await finish("原地图控件选项或发布修订无法核对。");
  }else await operations.transaction(async db=>{
   if(!await locked(db,["received"]))return;
   const wait=browserWait(command,op.input.pageHash),retained=op.input.retained;
   const next=await operations.waitInTransaction(db,op.operationId,wait,
    {stepId:wait.stepId,cancelledResult:retained,failedResult:retained});
   if(next)await projectEffect(db,op,next,true);
  });
 }else if(step.kind==="browser"&&step.state==="received"){
  const receipt=readWorkspaceEffectReceipt(step.receipt?.payload);
  await finish(receipt?.kind==="workspace-control"&&!step.receipt?.late?undefined:"原浏览器控件回执无法核对。");
 }
 return new TaskParked();
}

/** Pure admitted navigation finishes only its operation. It never calls the
 * legacy planner, adopts a scope or queries the arrival catalogue. */
async function runAdmittedMapNavigation(services:RuntimeServices,operations:RuntimeOperationsStore,op:MapOperation,
 checkpoint:Payload|undefined,signal:AbortSignal){
 const saved=checkpoint as Checkpoint|undefined;
 let step=saved&&await operations.readStep(op.operationId,saved.stepId);
 const retained=op.input.retained;
 const allResolution=async()=>{
  const service=(await operations.steps(op.operationId)).find(item=>item.kind==="service"&&item.receipt&&!item.receipt.late);
  return service?.receipt?.payload.resolution as RuntimeNavigationResolution|undefined;
 };
 const finish=async(navigation:RuntimeNavigationResult,error?:string,arrivalScope?:unknown)=>{
  await operations.transaction(async db=>{
   if(!step||!await lockVerifiedActionInTransaction(db,op,{expectedStepId:step.stepId,allowedStates:["received","expired"]}))return;
   await operations.finishInTransaction(db,op.operationId,error?"failed":"complete",
    {result:retained,navigation,...(arrivalScope?{arrivalScope}:{}),...(error?{error,code:"NAVIGATION_TARGET_UNAVAILABLE"}:{})});
  });
  return new TaskParked();
 };
 if(!saved||!step)return new TaskParked();
 signal.throwIfAborted();
 if(step.state==="waiting"&&step.expiresAt!==undefined&&step.expiresAt<=Date.now()){
  step=await operations.transaction(db=>operations.expireInTransaction(db,op.operationId,step!.stepId))??step;
  if(step.kind==="browser")await operations.transaction(db=>projectEffect(db,op,step!)).catch(()=>{});
 }
 if(step.state==="expired"){
  if(step.request.capability==="authorize-navigation-arrival"){
   const arrival=navigationFlightFromSteps(op,await operations.steps(op.operationId));
   if(arrival)return finish({status:"arrived",resolution:arrival.resolution,flight:arrival.flight});
  }
  return finish({status:"expired",resolution:await allResolution()});
 }
 if(step.state==="failed"||step.state==="cancelled")return new TaskParked();
 if(step.kind==="browser"){
  if(step.state!=="received")return new TaskParked();
  const receipt=readWorkspaceEffectReceipt(step.receipt?.payload);
  const resolution=await allResolution();
  if(!resolution||receipt?.kind!=="flight"||step.receipt?.late)return finish({status:"unavailable",resolution},"原导航回执无法核对。");
  if(receipt.flight.state==="arrived"&&(op.input.runtimeAction as any)?.target?.arrivalCatalogue){
   const arrival=navigationFlightFromSteps(op,await operations.steps(op.operationId));
   if(!arrival)return finish({status:"unavailable",resolution},"原到达回执与原定位派发无法核对，未取得目录查询范围。");
   const stepId=randomUUID();
   await operations.transaction(async db=>{
    if(!await lockVerifiedActionInTransaction(db,op,{expectedStepId:step!.stepId,allowedStates:["received"]}))return;
    await operations.waitInTransaction(db,op.operationId,{stepId,kind:"service",request:{capability:"authorize-navigation-arrival",flightStepId:arrival.step.stepId,startedAt:Date.now()},expiresAt:Date.now()+waitMs},
     {stepId,cancelledResult:retained,failedResult:retained},{wakeAt:Date.now()});
   });
   return new TaskParked();
  }
  return finish({status:receipt.flight.state==="arrived"?"arrived":receipt.flight.state==="superseded"?"superseded":receipt.flight.state==="cancelled"?"cancelled":"unavailable",resolution,flight:receipt.flight});
 }
 if(step.kind!=="service")return new TaskParked();
 if(step.request.capability==="authorize-navigation-arrival"){
  const arrival=navigationFlightFromSteps(op,await operations.steps(op.operationId));
  if(!arrival||step.request.flightStepId!==arrival.step.stepId)return finish({status:"unavailable"},"原到达步骤无法核对，未取得目录查询范围。");
  if(step.state==="waiting"){
   if(!await operations.transaction(db=>lockVerifiedActionInTransaction(db,op,{expectedStepId:step!.stepId,allowedStates:["waiting"]})))return new TaskParked();
   const dispatch=await operations.prepareDispatch(op.operationId,step.stepId);if(!dispatch)return new TaskParked();
   const ground=arrival.flight.ground,selection={id:ground.id,point:ground.point,grid:gridSpec("h3",ground.level)};
   const attachment=await services.coverage.registerSelection?.(op.input.body.context.filters,selection,signal);
   signal.throwIfAborted();
   const summary=attachment&&typeof attachment!=="string"?attachment.summary:undefined;
   const scopeInput=attachment&&typeof attachment!=="string"&&coverageResponseAllowsNewDirectoryAction(attachment.watermark,attachment.revision)&&summary&&matchesFlightGround(ground,summary.selection)&&sameResearchFilters(summary.filters,op.input.body.context.filters)&&
    summary.caseId===null&&summary.layer==="all"&&summary.metric==="products"&&summary.candidateCount===null&&summary.candidateIdentity===null?
    {kind:"grid",selection,place:arrival.resolution.label,conditionRevision:Math.max(1,Number(op.input.researchRevision)),coverageScope:{id:attachment.id,revision:attachment.revision,summary:normalizeResearchCoverage(summary)}}:undefined;
   const scope=readResearchRangeScope(scopeInput);
   await operations.transaction(async db=>{
    if(!await lockVerifiedActionInTransaction(db,op,{expectedStepId:step!.stepId,allowedStates:["waiting"]}))return;
    await operations.receiptInTransaction(db,{operationId:op.operationId,stepId:step!.stepId,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,
     payload:scope?{scope}:{unavailable:true}},{requireLease:true});
   });
   return new TaskParked();
  }
  const scope=step.receipt?.payload.scope as any;
  return finish({status:"arrived",resolution:arrival.resolution,flight:arrival.flight,...(scope?{arrival:{coverageRevision:scope.coverageScope.revision,ground:arrival.flight.ground}}:{})},undefined,scope);
 }
 if(step.state==="waiting"){
  const valid=await operations.transaction(db=>lockVerifiedActionInTransaction(db,op,{expectedStepId:step!.stepId,allowedStates:["waiting"]}));
  if(!valid)return new TaskParked();
  const dispatch=await operations.prepareDispatch(op.operationId,step.stepId);if(!dispatch)return new TaskParked();
  const resolution=await resolveMapNavigation(services,op.input.navigation!.place,signal);
  signal.throwIfAborted();
  await operations.transaction(async db=>{
   if(!await lockVerifiedActionInTransaction(db,op,{expectedStepId:step!.stepId,allowedStates:["waiting"]}))return;
   await operations.receiptInTransaction(db,{operationId:op.operationId,stepId:step!.stepId,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,
    payload:resolution?{resolution}:{unavailable:true}},{requireLease:true});
  });
  return new TaskParked();
 }
 const resolution=step.receipt?.payload.resolution as RuntimeNavigationResolution|undefined;
 if(step.receipt?.late||!resolution)return finish({status:"unavailable"},"没有取得该地名或坐标的可靠定位，未移动地图。");
 const command:WorkspaceEffectCommand={kind:"flight",camera:resolution.camera,placeLabel:resolution.label,expectedView:op.input.navigation!.expectedView,targetRevision:runtimeActionDigest({operationId:op.operationId,resolution,view:op.input.navigation!.expectedView})};
 const wait=browserWait(command,op.input.pageHash);
 await operations.transaction(async db=>{
  if(!await lockVerifiedActionInTransaction(db,op,{expectedStepId:step!.stepId,allowedStates:["received"]}))return;
  const next=await operations.waitInTransaction(db,op.operationId,wait,{stepId:wait.stepId,cancelledResult:retained,failedResult:retained});
  if(next)await projectEffect(db,op,next,true);
 });
 return new TaskParked();
}


/** Only a persisted, explicitly referenced catalogue can become a rendering target.
 * Public discovery items and client candidate lists are deliberately not sources. */
async function originalCatalogue(db:PoolClient,sourceRunId:string,conversationId:string){
  const operation=await readCatalogueOperationSource(db,sourceRunId,conversationId);
  if(operation)return {...operation.target,accessRunId:operation.accessRunId,accessHash:operation.accessHash??null};
  const {rows:[row]}=await db.query<{body:string;result:DiscoveryResponse|null;access_hash:string|null}>(`
    SELECT COALESCE(m.body,t.body) body,a.access_hash,
      CASE WHEN m.status='complete' THEN m.terminal->'result' WHEN t.status='complete' THEN
        (SELECT e.payload->'result' FROM runtime_events e WHERE e.id=t.id AND e.payload ? 'result' ORDER BY e.seq DESC LIMIT 1)
      END result
    FROM runtime_tasks t FULL JOIN runtime_chat_messages m ON m.id=t.id
    LEFT JOIN runtime_executor_run_authority a ON a.run_id=COALESCE(m.id,t.id)
    WHERE COALESCE(m.id,t.id)=$1`,[sourceRunId]);
  if(!row?.result||JSON.parse(row.body).conversationId!==conversationId)return;
  const body=JSON.parse(row.body) as RuntimeTurnInput;
  if(!body.turnId)return;
  const linked=row.result.catalogueSource;
  if(linked){
    const actual=await readCatalogueOperationSource(db,linked.operationId,conversationId);
    if(!actual||actual.accessRunId!==linked.accessRunId||!isDeepStrictEqual(row.result.resultBatch,actual.target.result.resultBatch)||
      !isDeepStrictEqual(row.result.gridCoverage,actual.target.result.gridCoverage)||!isDeepStrictEqual(row.result.hainaRecords,actual.target.result.hainaRecords))return;
    // This persisted parent Chat can grant its source through its own read cap;
    // direct reads of the source operation still use the immutable original cap.
    return {...actual.target,accessRunId:sourceRunId,accessHash:row.access_hash};
  }
  return {sourceRunId,sourceTurnId:body.turnId,sourceBatchId:row.result.resultBatch?.batchId??"",result:row.result,accessRunId:sourceRunId,accessHash:row.access_hash};
}
export async function buildCatalogueTargets(db:PoolClient,body:RuntimeTurnInput,accessHash:string):Promise<Record<string,RuntimeCatalogueTarget>>{
  const targets:Record<string,RuntimeCatalogueTarget>={};
  if(!body.previousTaskId)return targets;
  const source=await originalCatalogue(db,body.previousTaskId,body.conversationId);
  if(!source||source.accessHash&&source.accessHash!==accessHash)return targets;
  const owner={runId:source.sourceRunId,conversationId:body.conversationId,turnId:source.sourceTurnId};
  if(!cataloguePresentationTarget(source.result,owner))return targets;
  const {accessHash:_hash,accessRunId:_accessRun,...target}=source;
  targets["catalogue:"+target.sourceRunId+":"+target.sourceBatchId]=target;
  return targets;
}
export async function prepareCatalogueAction(db:PoolClient,context:RuntimeActionContext,action:Extract<import("../src/domain/runtime-action").RuntimeAction,{capability:"present_catalogue"}>){
  if(!context.body||!context.pageHash)throw new TaskConflict("目录绘制缺少原页面或执行轮身份。");
  const {lockWorkspaceResearchState}=await import("./workspace-research-state");
  const research=await lockWorkspaceResearchState(db,context.conversationId);
  if(research.revision!==context.frozen.researchRevision||context.frozen.scope!==undefined&&!isDeepStrictEqual(context.frozen.scope,research.range?.scope))
    throw new TaskConflict("原研究修订或范围已经变化，请重新核对绘制目标。");
  const allowed=context.catalogueTargets?.[action.targetRef];
  if(!allowed||!isDeepStrictEqual(allowed,action.target))throw new TaskConflict("目录目标不在原轮授权中。");
  const current=await originalCatalogue(db,allowed.sourceRunId,context.conversationId);
  if(!current||current.sourceTurnId!==allowed.sourceTurnId||current.sourceBatchId!==allowed.sourceBatchId||
    !isDeepStrictEqual(current.result,allowed.result))throw new TaskConflict("原目录批次已变化或无法核对。");
  const runId=context.originRunId??context.operationId;
  const turnId=context.turnId??context.body.turnId;
  const owner={runId,conversationId:context.conversationId,turnId};
  const source={runId:allowed.sourceRunId,conversationId:context.conversationId,turnId:allowed.sourceTurnId};
  const target=cataloguePresentationTarget(allowed.result,owner,source);
  if(!target)throw new TaskConflict("只有原权威目录、覆盖修订和完整条目版本可以请求绘制。");
  const result={...allowed.result,workspaceOperation:{kind:"present-catalogue" as const,batchId:allowed.sourceBatchId}};
  if(!boundCatalogueMapBatch(result,source))throw new TaskConflict("原目录授权无法核对。");
  const command:WorkspaceEffectCommand={kind:"catalogue-presentation",target,result,...(context.body.context.workspaceView?{expectedView:context.body.context.workspaceView}:{}),targetRevision:runtimeActionDigest({target,view:context.body.context.workspaceView,researchRevision:context.frozen.researchRevision})};
  const startedAt=Date.now(),retained=retainedWorkspaceEffectResult(result);
  const confirmationPrompt=createClarificationPrompt("confirmation",
    "确认在当前地球页面呈现原目录「"+(result.resultBatch?.query??"目录批次").slice(0,150)+"」的 "+target.items.length+
    " 个条目？包括："+target.items.map(item=>result.hainaRecords?.find(record=>"haina:"+record.id===item.datasetId)?.name??"目录条目").join("、").slice(0,220)+
    "。这会调整当前目录视图；只呈现目录条目和所属区域，不加载栅格或观测影像。")!;
  if(context.originRunId&&context.confirmed)await writeAgUiWorkspaceEffect(db,context.originRunId,{version:1,conversationId:context.conversationId,
    runId:context.originRunId,turnId,runtimeAction:true,actionId:context.operationId,operationId:context.operationId,effectId:context.stepId,
    stepId:context.stepId,stepOrder:1,kind:"catalogue-presentation",status:"waiting",expiresAt:startedAt+waitMs},command);
  return {kind,confirmationPrompt,input:{body:context.body,retained,pageHash:context.pageHash,executionRunId:runId,executionTurnId:turnId,executorAction:true,source:allowed},
    wait:{stepId:context.stepId,kind:"browser" as const,request:{command,startedAt},owner:context.pageHash,expiresAt:startedAt+waitMs},
    checkpoint:{stepId:context.stepId,cancelledResult:retained,failedResult:retained},wakeAt:startedAt+waitMs};
}
export function catalogueActionDomain():RuntimeActionDomain{
  return {capabilities:["present_catalogue"],prepare(db,context,action){
    if(action.capability!=="present_catalogue")throw new TaskConflict("目录领域不受理此能力。");
    return prepareCatalogueAction(db,context,action);
  },receipt(op){
    if(op.kind!==kind||!["complete","failed","cancelled"].includes(op.status)||!op.input.executorAction)return;
    const result=op.result;
    const source=op.input.source as RuntimeCatalogueTarget|undefined;
    if(!source)return;
    const target=cataloguePresentationTarget(source.result,{runId:source.sourceRunId,conversationId:op.conversationId,turnId:source.sourceTurnId});
    if(!target)return;
    const presentation=readCataloguePresentationWrite(result?.presentation);
    const observed=(result?.rendering as {state?:unknown}|undefined)?.state;
    const status:CatalogueOperationState=op.status==="cancelled"?"cancelled":
      observed==="rendered"||observed==="superseded"||observed==="failed"?observed:op.status==="failed"?"failed":"expired";
    const business=(result?.businessApplication as {state?:unknown}|undefined)?.state;
    const fact:CatalogueOperationResult={status,
      source:{sourceRunId:source.sourceRunId,sourceTurnId:source.sourceTurnId,sourceBatchId:source.sourceBatchId,coverageRevision:target.coverageRevision,items:target.items},
      ...(presentation?{presentation}:{}),businessApplication:{state:business==="applied"?"applied":business==="not-applied"?"not-applied":"unconfirmed",batchId:source.sourceBatchId},
      rendering:{state:status,items:presentation?.items??[]}};
    return {operationId:op.operationId,stepId:op.currentStepId??String(op.checkpoint?.stepId??op.input.runtimeActionStepId),capability:"present_catalogue",
      status:op.status as "complete"|"failed"|"cancelled",result:fact};
  }};
}

/** Existing workspace action endpoint; map and range route handlers pass other
 * domain kinds through instead of hiding one another's accepted actions. */
export function catalogueActionRoutes(router:Router,operations:RuntimeOperationsStore,
 admission:ReturnType<typeof runtimeActionAdmission>){
 const map=runtimeMapOperations(operations);
 const identity=(conversationId:string,actionId:string)=>"ui:"+conversationId+":"+actionId;
 const keyHash=accountAccessHash;
 router.put("/api/workspaces/:conversationId/actions/:operationId/effects/:stepId/application",express.json({limit:"2kb"}),async(req,res)=>{
  const {conversationId,operationId,stepId}=req.params,token=req.get("X-OneEarth-Workspace-Page");
  const {readWorkspaceCatalogueApplicationWrite}=await import("../src/domain/workspace-action-effect");
  const fact=req.is("application/json")?readWorkspaceCatalogueApplicationWrite(req.body):undefined;
  if(![conversationId,operationId,stepId].every(value=>workspaceIdPattern.test(value))||!fact){res.status(400).json({error:"工作台应用事实格式无效。"});return;}
  if(!token||!/^[a-f0-9]{64}$/.test(token)){res.sendStatus(404);return;}
  try{const saved=await map.application(conversationId,operationId,stepId,token,fact);res.set("Cache-Control","no-store").status(saved.status).json(saved.status===200?saved.application:{error:"原页面、目标或已存应用事实不一致。"});}
  catch{res.status(503).json({error:"原应用事实暂时无法保存。"});}
 });
 async function view(op:RuntimeOperation,token?:string){
  const effects=await map.readOperation(op.operationId,token);
  const application=effects.flatMap(effect=>effect.application?[effect.application]:[]).at(-1);
  const applicationState=application?.state??(op.result?.businessApplication as {state?:unknown}|undefined)?.state??"unconfirmed";
  return {conversationId:op.conversationId,actionId:op.input.actionId,operationId:op.operationId,
   stepId:op.currentStepId??op.checkpoint?.stepId,status:op.status==="cancelled"||op.status==="failed"?"rejected":op.status==="complete"?
     applicationState==="applied"?"applied":applicationState==="not-applied"?"rejected":"unconfirmed":"accepted",
   applicationState,operationStatus:op.status,effects,result:op.result};
 }
 router.post("/api/workspaces/:conversationId/actions",express.json({limit:"96kb"}),async(req,res,next)=>{
  if(req.body?.kind!=="present-catalogue"){next();return;}
  const conversationId=String(req.params.conversationId),value=req.body,key=req.get(workspaceDiscoveryAccessHeader);
  const token=value.workspacePage?.token;
  res.set("Cache-Control","no-store");
  if(!workspaceIdPattern.test(conversationId)||!value||Object.keys(value).some(k=>!["kind","actionId","sourceRunId","sourceBatchId","targetRef","expectedResearchRevision","context","workspacePage","sourceReference"].includes(k))||
    ![value.actionId,value.sourceRunId,value.sourceBatchId].every(id=>typeof id==="string"&&workspaceIdPattern.test(id))||
    value.targetRef!=="catalogue:"+value.sourceRunId+":"+value.sourceBatchId||!validContext(value.context)||
    typeof token!=="string"||!/^[a-f0-9]{64}$/.test(token)||!Number.isSafeInteger(value.expectedResearchRevision)||value.expectedResearchRevision<0){
   res.status(400).json({error:"原目录绘制动作格式无效。"});return;
  }
  if(!validWorkspaceDiscoveryKey(key)){res.status(404).json({error:"找不到原工作台操作。"});return;}
  const sourceReference=value.sourceReference;
  if(!sourceReference||Object.keys(sourceReference).some(k=>!["accessRunId","accessKey"].includes(k))||
    !workspaceIdPattern.test(sourceReference.accessRunId)||!validWorkspaceDiscoveryKey(sourceReference.accessKey)){
    res.status(404).json({error:"找不到原目录来源授权。"});return;
  }
  const sourceHash=keyHash(sourceReference.accessKey);
  const {sourceReference:_rawSource,...request}=value;
  const operationId=randomUUID(),stepId=randomUUID();
  const body:RuntimeTurnInput={query:"按原目录批次呈现条目",conversationId,turnId:value.actionId,previousTaskId:value.sourceRunId,
    context:value.context,history:[],config:defaultChatModel};
  const context:RuntimeActionContext={operationId,stepId,conversationId,actionId:value.actionId,accessHash:keyHash(key),confirmed:true,
   body,pageHash:workspacePageHash(token),frozen:{researchRevision:value.expectedResearchRevision},
   request:{...request,sourceReference:{accessRunId:sourceReference.accessRunId,accessHash:sourceHash},workspacePage:{hash:workspacePageHash(token)}}};
  try{
   const id=identity(conversationId,value.actionId);
   let op=await operations.transaction(db=>admission.lookup(db,id,context));
   if(!op)op=await operations.transaction(async db=>{
    await lockWorkspaceAdmissionAccount(db,conversationId);
    // Serialize the conversation revision with normal range adoption/clear.
    const {lockWorkspaceResearchState}=await import("./workspace-research-state");
    const state=await lockWorkspaceResearchState(db,conversationId);
    const concurrent=await admission.lookup(db,id,context);
    if(concurrent)return concurrent;
    assertRuntimeFreshAdmissionOpen();
    if(state.revision!==value.expectedResearchRevision)throw new TaskConflict("研究范围已变化，请核对后再请求绘制。");
    context.frozen={researchRevision:state.revision,...(state.range?{scope:state.range.scope}:{})};
    const original=await originalCatalogue(db,value.sourceRunId,conversationId);
    if(!original||original.accessRunId!==sourceReference.accessRunId||original.accessHash&&original.accessHash!==sourceHash)
      throw new TaskConflict("原目录来源访问能力不匹配。");
    context.catalogueTargets=await buildCatalogueTargets(db,body,sourceHash);
    const target=context.catalogueTargets[value.targetRef];
    if(!target)throw new TaskConflict("找不到已获准的原权威目录批次。");
    return admission.admit(db,id,context,{capability:"present_catalogue",targetRef:value.targetRef,target},{actionId:value.actionId},"explicit-ui");
   });
   res.status(op.status==="complete"?200:202).json(await view(op,token));
  }catch(error){
   if(error instanceof RuntimeFreshAdmissionPaused){res.status(error.status).json({error:error.message,code:error.code});return;}
   res.status(error instanceof TaskConflict?409:503).json({error:error instanceof Error?error.message:"目录绘制动作暂时无法受理。"});
  }
 });
 router.delete("/api/workspaces/:conversationId/actions/:actionId",async(req,res,next)=>{
  const conversationId=String(req.params.conversationId),actionId=String(req.params.actionId),key=req.get(workspaceDiscoveryAccessHeader);
  if(![conversationId,actionId].every(id=>workspaceIdPattern.test(id))||!validWorkspaceDiscoveryKey(key)){next();return;}
  try{
   const op=await operations.transaction(async db=>{
    const row=(await db.query<{operation_id:string}>("SELECT operation_id FROM runtime_action_admissions WHERE identity=$1 AND conversation_id=$2",[identity(conversationId,actionId),conversationId])).rows[0];
    if(!row)return;
    const original=await operations.readInTransaction(db,row.operation_id,true);
    if(original&&!mapOperation(original))return "other-domain" as const;
    if(!mapOperation(original)||original.input.accessHash!==keyHash(key))return;
    await operations.cancelInTransaction(db,original.operationId,{code:"operation_cancelled",result:retainedResult(original,await operations.stepsInTransaction(db,original.operationId))});
    return operations.readInTransaction(db,original.operationId);
   });
   if(op==="other-domain"){next();return;}
   if(!op){res.status(404).json({error:"找不到原目录操作。"});return;}
   res.set("Cache-Control","no-store").json(await view(op));
  }catch{res.status(503).json({error:"原目录操作取消结果暂时无法核对。"});}
 });
 router.get("/api/workspaces/:conversationId/actions/:actionId",async(req,res,next)=>{
  const conversationId=String(req.params.conversationId),actionId=String(req.params.actionId),key=req.get(workspaceDiscoveryAccessHeader);
  if(![conversationId,actionId].every(id=>workspaceIdPattern.test(id))||!validWorkspaceDiscoveryKey(key)){next();return;}
  try{
   const op=await operations.transaction(async db=>{
    const row=(await db.query<{operation_id:string}>("SELECT operation_id FROM runtime_action_admissions WHERE identity=$1 AND conversation_id=$2",[identity(conversationId,actionId),conversationId])).rows[0];
    return row&&operations.readInTransaction(db,row.operation_id);
   });
   if(op?.kind!==kind){next();return;}
   if(op.input.accessHash!==keyHash(key)){res.status(404).json({error:"找不到原工作台操作。"});return;}
   res.set("Cache-Control","no-store").json(await view(op,req.get("X-OneEarth-Workspace-Page")));
  }catch{res.status(503).json({error:"原目录绘制记录暂时无法读取。"});}
 });
}

export async function projectMapEffectInitial(db:PoolClient,op:RuntimeOperation,step:RuntimeOperationStep){
  if(!mapOperation(op))return;
  const effect=effectFor(op,step);
  const runId=op.activeRunId??op.runId,turnId=op.activeTurnId??op.turnId??op.input.executionTurnId;
  if(!effect||!runId||!turnId)return;
  const command=(step.request as BrowserRequest).command;
  const adjusted=command.kind==="catalogue-presentation"?{...command,target:{...command.target,runId,turnId}}:command;
  await writeAgUiWorkspaceEffect(db,runId,{...effect,runId,turnId},adjusted);
}
