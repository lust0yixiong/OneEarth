import {OwnershipError,verifyOwner,delegationScope,type DelegationOwner} from "./discovery-delegation-owner";
import {DiscoveryA2AError,lookupOwnedDiscovery,stopAcceptedDiscovery} from "./discovery-a2a-client";
import {AsyncLocalStorage} from "node:async_hooks";
import {createHash,randomUUID} from "node:crypto";
import {TaskParked,type TaskStore,type Payload} from "./task-store";
import {productDatabase} from "./product-database";
import {runtimeTurnFingerprint,type RuntimeTurnInput} from "./runtime-turn-handoff";
import {ModelCapacityUnavailable} from "./runtime-model-capacity";
import type {DiscoveryBinding,DiscoveryA2AOptions,MaterialEvent} from "./discovery-a2a-client";

const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value,(_k,v)=>v&&typeof v==="object"&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v)).digest("hex");
const runtimeTurnStepKind="runtime-turn-step.v1";
export const workspaceDiscoveryStepKind="workspace-discovery-step.v1";
type PendingDiscovery=Pick<DurableDelegation,"messageId"|"inputHash">;
type CancellationCheck={
 reconciled?:boolean;nextCheckAt?:number;manualOnly?:boolean;
 pendingV1?:PendingDiscovery[];pendingLegacy?:PendingDiscovery[];
 checks?:Pick<DurableDelegation,"messageId"|"owner"|"receipt"|"issue">[];
};
export class DiscoveryContinuityError extends Error{
 readonly code="DISCOVERY_CONTINUITY_UNCONFIRMED";
 constructor(){super("原发现委托的协议或派发状态待核，请核对原配置与受理记录。未自动重新提交。");}
}
export type DurableDelegation={
 protocol?:"a2a"|"v1";v1Attempted?:true;v1Completed?:true;
 owner?:DelegationOwner;parent?:Pick<DiscoveryBinding,"discoveryId"|"contextId"|"owner">;
 receipt?:{taskId:string;contextId?:string;state?:string};issue?:"unconfirmed"|"unavailable"|"denied"|"conflict";
 operation:"discover"|"read";messageId:string;inputHash:string;grant?:string;reserved?:boolean;submitted?:boolean;submittedAt?:number;submissionAttempts?:number;binding?:DiscoveryBinding;lastSeq?:number;result?:unknown;events:MaterialEvent[];seen?:Record<string,{id:string;fingerprint:string}>;request?:{kind:string;input:Record<string,unknown>;taskId?:string};polls?:number;envelope?:string};
export type WorkspaceDiscoveryStepState=Payload&{kind:typeof workspaceDiscoveryStepKind;delegation:DurableDelegation;cancellation?:CancellationCheck};
function isWorkspaceDiscoveryStep(value:Payload|undefined):value is WorkspaceDiscoveryStepState {
 return value?.kind===workspaceDiscoveryStepKind;
}
type SavedModel={schema:string;inputHash:string;semanticHash:string;clock?:number;started?:boolean;value?:string};
/** Only two server-owned countdown fields may decrease between folds. No
 * material, scope, target, receipt, historical state or timestamp is omitted. */
export function semanticModelInput(prompt:string){
 const marker=prompt.lastIndexOf("\n{");
 if(marker>=0)try{
  const value=JSON.parse(prompt.slice(marker+1));let clock:number|undefined;
  const resources=value.resources;
  if(resources&&Object.keys(resources).every(key=>["remainingModelCalls","remainingAcquisitions","remainingLocatorReads","remainingToolAttempts","remainingMs"].includes(key))&&Number.isFinite(resources.remainingMs)&&resources.remainingMs>=0){clock=resources.remainingMs;resources.remainingMs="server-countdown";}
  else if(value.readCorrection&&Number.isFinite(value.readCorrection.remainingMs)&&value.readCorrection.remainingMs>=0){clock=value.readCorrection.remainingMs;value.readCorrection.remainingMs="server-countdown";}
  if(clock!==undefined)return {semanticHash:hash({instructions:prompt.slice(0,marker+1),value}),clock};
 }catch{}
 return {semanticHash:hash(prompt)};
}
export type RuntimeStepState=Payload&{kind:typeof runtimeTurnStepKind;fingerprint:string;startedAt:number;models:SavedModel[];delegations:DurableDelegation[];discoveryLog?:{runId:string;messages:string[]};ids:Record<string,string>;windows:number[];cancellation?:CancellationCheck};
export const runtimeStepContext=new AsyncLocalStorage<RuntimeStep>();
export class RuntimeStep{
 replaying=false;private collecting=false;private materialEvent:Payload|undefined;
 private modelIndex=0;private delegationIndex=0;private windowIndex=0;
 constructor(readonly tasks:TaskStore,readonly taskId:string,readonly state:RuntimeStepState,readonly signal:AbortSignal,private emit:(payload:Payload)=>void,private workspaceRef?:string){}
 // A failed write may have committed. Do not reuse the slot or overwrite a
 // different durable version from this in-memory step after losing its acknowledgement.
 private discoveryWrite?:{index:number;pending:boolean;before:string};
 async save(){
  const write=this.discoveryWrite;
  if(write){
   this.signal.throwIfAborted();
   if(write.pending)throw new DiscoveryContinuityError();
   const stored=await this.tasks.step?.(this.taskId);
   if(!isRuntimeStep(stored)||!Array.isArray(stored.delegations)||hash(stored.delegations[write.index]??null)!==write.before)
    throw new DiscoveryContinuityError();
  }
  await this.saveState(this.state);
 }
 private async saveState(state:RuntimeStepState){
  this.signal.throwIfAborted();
  if(Buffer.byteLength(JSON.stringify(state))>8*1024*1024)throw Error("研究步骤超过持久恢复范围；已取得材料仍保留在原档。");
  if(!await this.tasks.saveStep?.(this.taskId,state,this.materialEvent))throw Error("研究步骤已结束或失去执行所有权，未继续执行。");
  this.materialEvent=undefined;
 }
 // The store receives an isolated candidate. Only publish the confirmed fields
 // to the original objects, including when no web grant was needed.
 async saveDiscovery(entry:DurableDelegation,change:{grant:string|undefined;reserved:true}|{v1Attempted:true}|{v1Completed:true}|undefined,signal:AbortSignal){
  const {delegations,discoveryLog:log}=this.state;
  const index=change?delegations.indexOf(entry):delegations.length;
  if(this.discoveryWrite||!log||index<0)throw new DiscoveryContinuityError();
  const write={index,pending:true,before:hash(delegations[index]??null)};
  this.discoveryWrite=write;
  try{
   signal.throwIfAborted();
   const draft=structuredClone(this.state);
   if(change)Object.assign(draft.delegations[index],change);
   else{draft.delegations.push(structuredClone(entry));draft.discoveryLog!.messages.push(entry.messageId);}
   await this.saveState(draft);
   if(this.state.delegations!==delegations||this.state.discoveryLog!==log||
      (change?delegations[index]!==entry:delegations.length!==index))throw new DiscoveryContinuityError();
   if(change)Object.assign(entry,change);
   else{delegations.push(entry);log.messages.push(entry.messageId);}
   this.discoveryWrite=undefined;
  }catch(error){
   write.pending=false;
   signal.throwIfAborted();this.signal.throwIfAborted();
   if(error instanceof DiscoveryContinuityError||error instanceof TaskParked||
      error instanceof DiscoveryA2AError&&error.reason==="RUNTIME_PERSISTENCE_FAILED")throw error;
   const failure=new DiscoveryA2AError("原步骤未能持久化。",false,undefined,"RUNTIME_PERSISTENCE_FAILED");
   Object.defineProperty(failure,"cause",{value:error});
   throw failure;
  }
 }
 stableId(key:string){return this.state.ids[key]??=randomUUID();}
 budget(milliseconds:number){const i=this.windowIndex++;return this.state.windows[i]??=Date.now()+milliseconds;}
 async model(prompt:string,schema:unknown,run:()=>Promise<string>){
  const i=this.modelIndex++,signature=hash(schema??null),semantic=semanticModelInput(prompt);let saved=this.state.models[i];
  if(saved){if(saved.schema!==signature||saved.semanticHash!==semantic.semanticHash||saved.clock!==undefined&&semantic.clock!==undefined&&semantic.clock>saved.clock)throw Error("恢复的模型语义输入与原调用不一致，未复用或重新执行。");if(saved.value!==undefined){this.emit({stepReceipt:{kind:"model",ordinal:i,reused:true,inputFingerprint:saved.inputHash}});return saved.value;}if(saved.started)throw Error("原模型调用结果尚未确认，未自动重新执行。");}
  else this.state.models[i]=saved={schema:signature,inputHash:hash(prompt),...semantic};
  saved.started=true;await this.save();
  try{const value=await run();this.signal.throwIfAborted();saved.value=value;await this.save();return value;}
  catch(error){if(error instanceof ModelCapacityUnavailable){saved.started=false;await this.park("queued");}throw error;}
 }
 // The ordinary discovery id is stable (unlike the proposed id for a source read).
 // Only a new admission tracks the full sequence. Never backfill it from a legacy snapshot.
 async discovery(messageId:string,input:unknown,protocol:"a2a"|"v1",signal=this.signal){
  if(this.discoveryWrite)throw new DiscoveryContinuityError();
  const {delegations,discoveryLog:log}=this.state,i=this.delegationIndex;
  if(!Array.isArray(delegations)||delegations.some((e,j)=>!e||j!==i&&e.messageId===messageId))throw new DiscoveryContinuityError();
  const entry=delegations[i],inputHash=hash(input);
  if(log&&(log.runId!==this.taskId||!Array.isArray(log.messages)||
     hash(log.messages)!==hash(delegations.filter(e=>e.operation==="discover").map(e=>e.messageId))))throw new DiscoveryContinuityError();
  if(entry){
   // Legacy v1 left only the reservation. An original A2A request and an attempt
   // or acceptance are required before the existing owner/receipt checks can run.
   if(entry.operation!=="discover"||entry.messageId!==messageId||entry.inputHash!==inputHash||
      protocol!=="a2a"||entry.protocol!==undefined&&entry.protocol!=="a2a"||entry.v1Attempted||
      entry.issue==="conflict"||entry.request?.kind!=="oneearth.discovery.request.v1"||!entry.request.input||
      entry.request.input.runtimeWebToolGrant!==entry.grant||
      entry.binding&&(!entry.binding.discoveryId||entry.binding.transport!=="a2a")||
      entry.receipt&&!entry.receipt.taskId||
      !(entry.submitted===true||(entry.submissionAttempts??0)>0||entry.binding||entry.receipt))
    throw new DiscoveryContinuityError();
   this.delegationIndex++;
   return {entry,fresh:false};
  }
  if(!log||i!==delegations.length)throw new DiscoveryContinuityError();
  const fresh:DurableDelegation={operation:"discover",messageId,inputHash,protocol,events:[]};
  await this.saveDiscovery(fresh,undefined,signal);
  this.delegationIndex++;
  return {entry:fresh,fresh:true};
 }
 async delegation(operation:"read",messageId:string,input:unknown){
  const i=this.delegationIndex++,inputHash=hash(input);let entry=this.state.delegations[i];
  if(entry&&(entry.operation!==operation||entry.inputHash!==inputHash)){
   entry.issue="conflict";await this.save();throw Error("恢复的委托与原授权输入不一致，未重新发送。");
  }
  if(!entry){entry={operation,messageId,inputHash,events:[]};this.state.delegations[i]=entry;await this.save();}
  return entry;
 }
 async captureMaterial(material:NonNullable<MaterialEvent["sourceReadProgress"]>){if(this.replaying)return;this.retain({sourceReadProgress:material});this.materialEvent={researchMaterials:material};if(!this.collecting)await this.save();}
 async hydrate<T>(run:()=>Promise<T>){this.replaying=true;try{return await run();}finally{this.replaying=false;}}
 private retain(event:MaterialEvent){
  const material=event.sourceReadResult||event.sourceReadProgress||event.result;
  if(!material)return;
  const prior=this.state.cancelledResult as any||{},papers=new Map((prior.paperRecords||[]).map((p:any)=>[p.id,p]));
  for(const paper of material.papers||[])papers.set(paper.id,paper);
  const searches=[...(prior.runTrace?.searches||[])];for(const run of material.searches||[])if(!searches.some(old=>hash(old)===hash(run)))searches.push(run);
  const retained={message:"研究已取消；以下仅为取消前已保存的材料，本轮答复尚未完成。",paperRecords:[...papers.values()],runTrace:{started:this.state.startedAt,stages:["仅保留中断前实际材料"],calls:[],searches}};
  this.state.cancelledResult=retained;this.state.failedResult={...retained,message:"研究执行未完成；以下仅为已保存的材料。"};
 }
 options(entry:DurableDelegation,original:DiscoveryA2AOptions):DiscoveryA2AOptions{
  return {...original,durable:entry,recovery:"lookup-only",
   scope:delegationScope({runId:this.taskId,conversationId:this.workspaceRef!},entry.messageId,this.state.windows[this.windowIndex-1]),persist:()=>this.save(),authorizeReplay:async()=>{await this.save();return original.authorizeReplay?original.authorizeReplay():true;},park:()=>this.park("waiting-discovery",entry),
   onAccepted:async binding=>{if(entry.binding){await this.hydrate(async()=>{await original.onAccepted?.(binding);});return;}await original.onAccepted?.(binding);entry.binding={...binding};await this.save();},
   onCheckpoint:async binding=>{if(hash(entry.binding)===hash(binding)){await this.hydrate(async()=>{await original.onCheckpoint?.(binding);});return;}await original.onCheckpoint?.(binding);entry.binding={...binding};await this.save();},
   onReplay:async event=>{await this.hydrate(async()=>{await original.onEvent?.(event);});},
   onEvent:async event=>{this.collecting=true;try{await original.onEvent?.(event);}finally{this.collecting=false;}this.retain(event);
    if(event.result||event.sourceReadResult||event.sourceReadProgress||event.planned){if(!entry.events.some(old=>old.seq===event.seq))entry.events.push(event);if(entry.events.length>32)entry.events.shift();}
    if(event.result||event.sourceReadResult)entry.result=event.result??event.sourceReadResult;
    if(event.seq!==undefined)entry.lastSeq=Math.max(entry.lastSeq??0,event.seq);await this.save();},
  };
 }
 async park(phase:"waiting-discovery"|"queued",source?:DurableDelegation|DurableDelegation["operation"]):Promise<never>{
  this.signal.throwIfAborted();
  const operation=typeof source==="string"?source:source?.operation;
  const unconfirmed=phase==="waiting-discovery"&&(operation==="discover"||operation==="read")&&
   typeof source==="object"&&!!(source.submitted||source.submissionAttempts)&&!source.binding&&!source.receipt&&
   (source.issue==="unconfirmed"||source.issue==="unavailable");
  const runtimePhase={phase,...(operation?{operation}:{}),...(unconfirmed?{acceptance:"unconfirmed" as const}:{})};
  if(!await this.tasks.park?.(this.taskId,this.state,Date.now()+1000,{workerReleased:true,runtimePhase}))throw Error("研究步骤未能安全让出。");
  throw new TaskParked();
 }
}
export function isRuntimeStep(value:unknown):value is RuntimeStepState{return !!value&&typeof value==="object"&&(value as RuntimeStepState).kind===runtimeTurnStepKind;}
export async function createRuntimeStep(tasks:TaskStore,id:string,body:RuntimeTurnInput,checkpoint:Payload|undefined,signal:AbortSignal,emit:(payload:Payload)=>void){
 const stored=await tasks.step?.(id);
 if(stored!==undefined&&checkpoint!==undefined&&hash(stored)!==hash(checkpoint))throw new DiscoveryContinuityError();
 if(checkpoint===undefined)checkpoint=stored;
 if(checkpoint!==undefined&&!isRuntimeStep(checkpoint))throw new DiscoveryContinuityError();
 const fingerprint=runtimeTurnFingerprint(body);
 const state:RuntimeStepState=isRuntimeStep(checkpoint)?structuredClone(checkpoint):{kind:runtimeTurnStepKind,fingerprint,startedAt:Date.now(),models:[],delegations:[],discoveryLog:{runId:id,messages:[]},ids:{},windows:[]};
 if(state.fingerprint!==fingerprint)throw Error("研究恢复输入与原步骤不一致。");
 const step=new RuntimeStep(tasks,id,state,signal,emit,body.conversationId);await step.save();return step;
}

const localStopLocks=new Set<string>();
/** A short, non-blocking reconciliation lock; no task transaction spans HTTP. */
async function withStopLock(id:string,run:()=>Promise<void>){
 if(!process.env.ONEEARTH_RUNTIME_DATABASE_URL){if(localStopLocks.has(id))return;localStopLocks.add(id);try{await run();}finally{localStopLocks.delete(id);}return;}
 const pool=productDatabase("RUNTIME"),client=await pool.connect().catch(async error=>{await pool.end();throw error;});let held=false;
 try{held=!!(await client.query("SELECT pg_try_advisory_lock(7142542,hashtext($1)) AS held",[id])).rows[0]?.held;if(held)await run();}
 finally{if(held)await client.query("SELECT pg_advisory_unlock(7142542,hashtext($1))",[id]).catch(()=>{});client.release();await pool.end();}
}
export const stopRecheckIntervalMs=30_000;
/** Cancellation is a new durable fact; it never resumes a cancelled fold. */
export async function reconcileRuntimeStops(
 tasks:Pick<TaskStore,"get"|"dueRemoteStops"|"cancelledSteps"|"step"|"runtimeStatus"|"recordRemoteStop"|"cancelStep">,now=Date.now,
){
 const known=await tasks.dueRemoteStops?.(now()-stopRecheckIntervalMs)??[];
 const cancelled=await tasks.cancelledSteps?.({kinds:[runtimeTurnStepKind,workspaceDiscoveryStepKind],checkAt:now()})??[];
 for(const id of new Set([...known.map(stop=>stop.id),...cancelled.map(saved=>saved.id)]))await withStopLock(id,async()=>{
  const task=await tasks.get(id);
  if(task?.status!=="cancelled")return;
  const due=new Set((await tasks.dueRemoteStops?.(now()-stopRecheckIntervalMs,id)??[]).map(s=>s.discoveryTaskId));
  const checkpoint=await tasks.step?.(id);
  if(!isRuntimeStep(checkpoint)&&!isWorkspaceDiscoveryStep(checkpoint)){
   for(const discoveryTaskId of due)await tasks.recordRemoteStop?.(id,{discoveryTaskId,state:"unconfirmed"});
   return;
  }
  // Only ordinary turns used v1. Legacy reservations prove neither dispatch nor a stop.
  const pendingV1:PendingDiscovery[]=[],pendingLegacy:PendingDiscovery[]=[];
  if(isRuntimeStep(checkpoint))for(const entry of checkpoint.delegations){
   const {messageId,inputHash}=entry;
   if(entry.v1Attempted===true){
    if(entry.v1Completed!==true)pendingV1.push({messageId,inputHash});
   }else if(entry.operation==="discover"&&entry.protocol===undefined&&entry.reserved===true&&
            !entry.binding&&!entry.receipt&&!entry.submitted&&!entry.submissionAttempts&&!entry.owner&&!entry.request&&!entry.envelope){
    pendingLegacy.push({messageId,inputHash});
   }
  }
  const manual=pendingV1.length+pendingLegacy.length>0;
  const prior=checkpoint.cancellation;
  if(!due.size&&(prior?.reconciled&&!manual||(prior?.nextCheckAt??0)>now()))return;
  // Operation queue rows contain only a marker. The cancellation query
  // supplies the original workspace/run references from runtime_operations.
  let marker;
  try{marker=JSON.parse(task.body);}catch{return;}
  const body=marker?.type==="workspace-operation"?cancelled.find(row=>row.id===id)?.body:marker;
  if(!body)return;
  const checks=prior?.checks??[];
  // A due task can outlive its scan result. Recheck the single original
  // delegation under the stop lock before using the operation's identity.
  if(isWorkspaceDiscoveryStep(checkpoint)){
   const entry=checkpoint.delegation;
   if(!entry||typeof entry!=="object"||Array.isArray(entry)||!Array.isArray(checks)||checks.some(c=>!c?.messageId))return;
   if(prior?.reconciled){
    if(marker.type!=="workspace-operation"||marker.operationId!==id||prior.manualOnly||
       prior.nextCheckAt!==undefined&&(!Number.isSafeInteger(prior.nextCheckAt)||prior.nextCheckAt>now())||
       !entry.messageId||!entry.request?.input||!["discover","read"].includes(entry.operation)||
       !entry.binding&&!entry.receipt&&!entry.submitted&&!entry.submissionAttempts)return;
    const matches=checks.filter(c=>c.messageId===entry.messageId),saved=matches[0];
    const remote=entry.binding?.discoveryId??entry.receipt?.taskId??saved?.receipt?.taskId;
    if(typeof remote!=="string"||!remote.trim()||!due.has(remote)||matches.length>1||
       saved&&Object.keys(saved).some(k=>!["messageId","owner","receipt","issue"].includes(k))||
       saved&&Object.hasOwn(saved,"owner")&&(!saved.owner||entry.owner&&hash(saved.owner)!==hash(entry.owner))||
       entry.binding&&(entry.binding.transport!=="a2a"||entry.binding.messageId!==entry.messageId||entry.binding.discoveryId!==remote)||
       entry.receipt&&entry.receipt.taskId!==remote||saved&&Object.hasOwn(saved,"receipt")&&saved.receipt?.taskId!==remote)return;
   }
  }
  const entries=isRuntimeStep(checkpoint)?checkpoint.delegations:[checkpoint.delegation];
  const tracked=new Map((await tasks.runtimeStatus?.(id))?.remoteStops?.map(stop=>[stop.discoveryTaskId,stop.state]));
  let reconciled=true;
  for(const entry of entries){
   if(isRuntimeStep(checkpoint)&&(entry.protocol==="v1"||entry.v1Attempted===true))continue;
   if(!entry.binding&&!entry.submitted&&!entry.submissionAttempts&&!entry.receipt)continue;
   const saved=checks.find(c=>c.messageId===entry.messageId);
   if(saved)Object.assign(entry,saved);
   let discoveryTaskId=entry.binding?.discoveryId??entry.receipt?.taskId;
   if(discoveryTaskId&&tracked.get(discoveryTaskId)==="confirmed"){due.delete(discoveryTaskId);continue;}
   // A rejected checkpoint (e.g. an account disabled mid-sweep) ends
   // this task's work only. Never retry it as a transport failure.
   const declined=new Error("取消查证未能写入原步骤。");
   const rememberCheck=()=>{
    const fact={messageId:entry.messageId,owner:entry.owner,receipt:entry.receipt,issue:entry.issue};
    const index=checks.findIndex(c=>c.messageId===entry.messageId);
    if(index<0)checks.push(fact);else checks[index]=fact;
   };
   const saveCheck=async()=>{
    rememberCheck();
    return tasks.cancelStep?.(id,{checks,reconciled:false,...(prior?.manualOnly?{manualOnly:false}:{})});
   };
   const persist=async()=>{if(!await saveCheck())throw declined;};
   // Recheck after an intervening await without replacing facts or emitting an event.
   const recheck=async()=>{if(!await tasks.cancelStep?.(id,{}))throw declined;};
   try{
    if(entry.issue==="conflict")throw new OwnershipError("conflict");
    const scope=isRuntimeStep(checkpoint)?
      delegationScope({runId:id,conversationId:body.conversationId},entry.messageId,entry.owner?.scope.deadline):
      delegationScope({operationId:id,runId:body.runId,conversationId:body.conversationId},
        String(checkpoint.stepId??""),typeof checkpoint.deadline==="number"?checkpoint.deadline:entry.owner?.scope.deadline);
    verifyOwner(entry,scope,entry.parent?.owner,entry.owner?.parent?.afterSeq);
    delete entry.issue;
    if(!entry.binding&&!entry.receipt){
     await recheck();
     if((await lookupOwnedDiscovery(entry,AbortSignal.timeout(3000))).state!=="accepted")throw new OwnershipError("unconfirmed");
    }
    discoveryTaskId=entry.binding?.discoveryId??entry.receipt?.taskId;
    if(!discoveryTaskId)throw new OwnershipError("unconfirmed");
    await persist();
    due.delete(discoveryTaskId);
    if(tracked.get(discoveryTaskId)==="confirmed")continue;
    let beforeRead:typeof recheck|undefined;
    if(!tracked.has(discoveryTaskId)&&tasks.recordRemoteStop){
     if(!await tasks.recordRemoteStop(id,{discoveryTaskId,state:"pending"})){reconciled=false;continue;}
     beforeRead=recheck;
    }
    const remoteState=await stopAcceptedDiscovery(entry,persist,{
     beforeRead,beforeFollowUp:recheck,
     // Keep the terminal GET in checks, but never gate its ledger write on another grant.
     rememberTerminal:tasks.recordRemoteStop?rememberCheck:undefined,
    });
    if(!remoteState)throw new OwnershipError("unconfirmed");
    // A duplicate or declined write is not evidence of a committed
    // confirmation. Re-read the authoritative ledger on the next pass.
    if(tasks.recordRemoteStop&&!await tasks.recordRemoteStop(id,{discoveryTaskId,state:"confirmed",remoteState})){
     reconciled=false;continue;
    }
    // Local stores have no stop ledger. Keep the actual terminal reply if another
    // obligation will cause this checkpoint to be scanned again.
    if(manual&&!tasks.recordRemoteStop&&entry.receipt&&entry.receipt.state!==remoteState){
     entry.receipt={...entry.receipt,state:remoteState};
     await persist();
    }
    tracked.set(discoveryTaskId,"confirmed");
   }catch(error){
    if(error===declined)return;
    reconciled=false;
    entry.issue=error instanceof OwnershipError?error.reason:
     error instanceof DiscoveryA2AError&&error.reason==="BINDING_CONFLICT"?"conflict":
     error instanceof DiscoveryA2AError&&(error.status===401||error.status===403)?"denied":"unavailable";
    if(!await saveCheck())return;
    if(discoveryTaskId){
     due.delete(discoveryTaskId);
     await tasks.recordRemoteStop?.(id,{discoveryTaskId,state:"unconfirmed"});
    }
   }
  }
  for(const discoveryTaskId of due)await tasks.recordRemoteStop?.(id,{discoveryTaskId,state:"unconfirmed"});
  // The due list is paged and throttled. A deferred obligation still
  // belongs to this cancellation, even if absent from this checkpoint.
  if(due.size||[...tracked.values()].some(state=>state!=="confirmed"))reconciled=false;
  // Decide manual-only status only after checking every A2A entry and stop.
  const review=manual||prior?.manualOnly?{pendingV1,pendingLegacy,manualOnly:manual&&reconciled}:{};
  await tasks.cancelStep?.(id,{checks,reconciled:reconciled&&!manual,...review,
   ...(!reconciled?{nextCheckAt:now()+stopRecheckIntervalMs}:{})});
 });
}
