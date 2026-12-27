import {createHash} from "node:crypto";
import {isDeepStrictEqual as same} from "node:util";
import type {DurableDelegation} from "./runtime-step";
import {discoveryRequestFingerprint} from "./discovery-request-fingerprint";
import {sourceReadKind} from "./discovery-materials-contract";

export type DelegationScope={
 runId?:string;operationId?:string;stepId:string;workspaceRef:string;subjectRef:string;
 authorizationRef:string;budgetRef:string;deadline?:number;
};
// These are references into the original task domain. A lease holder is not
// the authorizing principal and must never replace it after a restart.
export function delegationScope(task:{runId?:string;operationId?:string;conversationId:string},stepId:string,deadline?:number):DelegationScope{
 const id=task.operationId??task.runId!;
 return {...(task.runId?{runId:task.runId}:{}),...(task.operationId?{operationId:task.operationId}:{}),stepId,workspaceRef:task.conversationId,
  subjectRef:"task-owner/"+id,authorizationRef:"admission/"+id,budgetRef:"task/"+id+"/"+stepId,...(deadline!==undefined?{deadline}:{})};
}
type Action="submit"|"continue"|"lookup"|"read"|"subscribe"|"cancel";
type Deployment={providerId:string;revision:string;ledgerId:string;serviceVersion:string;
 protocolBinding:"HTTP+JSON";protocolVersion:"1.0";skillId:string;skillVersion:string};
export type DelegationOwner=Deployment&{
 routeFingerprint:string;scope:DelegationScope;messageId:string;inputHash:string;fingerprint:string;recovery:"lookup-only"|"legacy";
 parent?:{messageId:string;taskId:string;contextId:string;revision:string;fingerprint:string;afterSeq:number};
 evidence?:string;
};
type Route=Omit<Deployment,"skillId"|"skillVersion">&{
 origin:string;skills:Record<string,string>;permissions:Action[];expiresAt:number;
 streaming?:boolean;replaces?:string[];recoveryTokenEnv?:string;
};
type HistoricalReceipt={owner:DelegationOwner;taskId:string;contextId?:string;source:string};
type Trust={routes:Route[];receipts?:HistoricalReceipt[]};
export class OwnershipError extends Error{
 constructor(readonly reason:"unconfirmed"|"unavailable"|"denied"|"conflict"){
  super({unconfirmed:"原发现委托归属尚未确认。",unavailable:"原发现服务或受理账本不可用。",
   denied:"当前无权执行原发现委托操作。",conflict:"原发现委托身份发生冲突。"}[reason]);
 }
}
const valid=(s:unknown):s is string=>typeof s==="string"&&!!s.trim()&&s.length<=1200;
function unique<T>(values:T[],missing:"unavailable"|"unconfirmed"="unavailable"){
 if(values.length!==1)throw new OwnershipError(values.length?"conflict":missing);
 return values[0];
}
// Operator-controlled deployment history. The default URL selects only a new
// admission. Neither checkpoints nor agent cards supply network destinations.
function trust():Trust{
 try{
  const config=JSON.parse(process.env.ONEEARTH_DISCOVERY_ROUTES??"{}") as Trust;
  if(Array.isArray(config.routes)&&config.routes.every(r=>r&&valid(r.revision)&&valid(r.providerId)&&valid(r.ledgerId)&&
   valid(r.serviceVersion)&&valid(r.origin)&&r.skills&&Array.isArray(r.permissions)&&Number.isSafeInteger(r.expiresAt)&&
   (!r.replaces||Array.isArray(r.replaces)))&&(!config.receipts||Array.isArray(config.receipts)))return config;
 }catch{}
 throw new OwnershipError("unavailable");
}
function deployment(route:Route,skillId:string):Deployment{
 const {providerId,revision,ledgerId,serviceVersion,protocolBinding,protocolVersion}=route;
 const skillVersion=route.skills[skillId];
 if(protocolBinding!=="HTTP+JSON"||protocolVersion!=="1.0"||serviceVersion!=="1.0.0"||skillVersion!=="v1")
  throw new OwnershipError("unavailable");
 return {providerId,revision,ledgerId,serviceVersion,protocolBinding,protocolVersion,skillId,skillVersion};
}
function routeFingerprint(route:Route){
 return createHash("sha256").update(JSON.stringify([route.origin,route.recoveryTokenEnv])).digest("hex");
}
function matches(route:Route,owner:DelegationOwner){
 const expected=deployment(route,owner.skillId);
 return Object.entries(expected).every(([key,value])=>owner[key as keyof Deployment]===value);
}
export function resolveOwner(owner:DelegationOwner|undefined,action:Action){
 if(!owner||!owner.scope||!valid(owner.messageId)||!valid(owner.inputHash)||!valid(owner.fingerprint)||
    !["oneearth.discovery","oneearth.source.read"].includes(owner.skillId))throw new OwnershipError("unconfirmed");
 const {routes}=trust();
 const original=unique(routes.filter(r=>r.revision===owner.revision));
 if(!matches(original,owner)||routeFingerprint(original)!==owner.routeFingerprint)throw new OwnershipError("unavailable");
 // A rotation is authoritative only with an explicit predecessor and the
 // same provider, compatible interface, skill and original ledger.
 const successors=routes.filter(r=>r.replaces?.includes(owner.revision));
 const current=successors.length?unique(successors):original;
 if(routes.filter(r=>r.revision===current.revision).length!==1||!matches(current,{...owner,revision:current.revision})||
    routes.some(r=>r!==current&&r.replaces?.includes(current.revision)))throw new OwnershipError("unavailable");
 const url=URL.parse(current.origin);
 if(!url||url.protocol!=="http:"||url.hostname!=="127.0.0.1"||url.origin!==current.origin||
    routes.some(r=>r.origin===current.origin&&(r.providerId!==current.providerId||r.ledgerId!==current.ledgerId)))
  throw new OwnershipError("unavailable");
 if(!current.permissions.includes(action)||action==="subscribe"&&current.streaming!==true||
    current.expiresAt<=Date.now()||owner.scope.deadline!==undefined&&owner.scope.deadline<=Date.now())throw new OwnershipError("denied");
 let token:string|undefined;
 if(action==="lookup"){
  const name=current.recoveryTokenEnv;
  if(!name||!/^ONEEARTH_DISCOVERY_(?:[A-Z0-9_]+_)?RECOVERY_TOKEN$/.test(name)||
    !(token=process.env[name])||token.length<32)throw new OwnershipError("denied");
 }
 return {base:url.origin,token};
}

export function verifyOwner(entry:DurableDelegation,scope:DelegationScope|undefined,parent?:DelegationOwner,afterSeq?:number,
 recovery:"lookup-only"|"legacy"="lookup-only"){
 const {request,messageId,inputHash,binding}=entry;
 if(!request||!scope||!valid(scope.workspaceRef)||!valid(scope.stepId)||!valid(scope.runId??scope.operationId)||
  !valid(messageId)||!valid(inputHash)||scope.deadline!==undefined&&!Number.isSafeInteger(scope.deadline))throw new OwnershipError("unconfirmed");
 const {kind,input,taskId}=request;
 if(kind!==(entry.operation==="read"?sourceReadKind:"oneearth.discovery.request.v1"))throw new OwnershipError("conflict");
 const fingerprint=discoveryRequestFingerprint(kind,input,taskId);
 const skillId=entry.operation==="read"?"oneearth.source.read":"oneearth.discovery";
 let owner=entry.owner;
 let historical:HistoricalReceipt|undefined;
 if(!owner){
  if(entry.submitted||entry.submissionAttempts||entry.receipt||binding){
   const receipt=unique((trust().receipts??[]).filter(r=>r?.owner?.messageId===messageId),"unconfirmed");
   if(!valid(receipt.source)||!valid(receipt.taskId)||!valid(receipt.owner.revision)||receipt.contextId!==undefined&&!valid(receipt.contextId)||
      !["lookup-only","legacy"].includes(receipt.owner.recovery))throw new OwnershipError("unconfirmed");
   owner={...receipt.owner,evidence:receipt.source};
   if(binding&&(binding.discoveryId!==receipt.taskId||binding.contextId&&receipt.contextId!==binding.contextId)||
      entry.receipt&&(entry.receipt.taskId!==receipt.taskId||entry.receipt.contextId&&entry.receipt.contextId!==receipt.contextId))throw new OwnershipError("conflict");
   historical=receipt;
  }else{
   let route:Route;
   if(taskId){
    if(!parent||!entry.parent?.contextId||parent.messageId===messageId||!Number.isSafeInteger(afterSeq)||
       parent.scope.workspaceRef!==scope.workspaceRef)throw new OwnershipError("unconfirmed");
    resolveOwner(parent,"continue");
    route=unique(trust().routes.filter(r=>r.revision===parent.revision));
   }else{
    const selected=URL.parse(process.env.ONEEARTH_DISCOVERY_URL||"http://127.0.0.1:5275")?.origin;
    route=unique(trust().routes.filter(r=>r.origin===selected));
   }
   owner={...deployment(route,skillId),routeFingerprint:routeFingerprint(route),scope,messageId,inputHash,fingerprint,recovery,
    ...(taskId&&parent?{parent:{messageId:parent.messageId,taskId,contextId:entry.parent!.contextId!,
      revision:parent.revision,fingerprint:parent.fingerprint,afterSeq:afterSeq!}}:{})};
  }
 }
 if(owner.messageId!==messageId||owner.inputHash!==inputHash||owner.fingerprint!==fingerprint||
   owner.skillId!==skillId||!same(scope,owner.scope)||
   owner.parent?.taskId!==taskId||!["legacy","lookup-only"].includes(owner.recovery)||
   binding&&(binding.messageId!==messageId||
    binding.owner&&!same(binding.owner,owner)||entry.receipt&&(entry.receipt.taskId!==binding.discoveryId||
     entry.receipt.contextId!==undefined&&binding.contextId!==undefined&&entry.receipt.contextId!==binding.contextId))||
   taskId&&(entry.parent?.discoveryId!==taskId||entry.parent.contextId!==owner.parent?.contextId||
    entry.receipt&&(entry.receipt.taskId!==taskId||entry.receipt.contextId&&entry.receipt.contextId!==owner.parent?.contextId)||
    binding&&(binding.discoveryId!==taskId||binding.contextId&&binding.contextId!==owner.parent?.contextId)||
    parent&&(owner.parent?.revision!==parent.revision||
    owner.parent?.messageId!==parent.messageId||owner.parent?.fingerprint!==parent.fingerprint||
    owner.parent?.afterSeq!==afterSeq||owner.providerId!==parent.providerId||owner.ledgerId!==parent.ledgerId)))throw new OwnershipError("conflict");
 if(historical){
  if(taskId&&historical.taskId!==taskId)throw new OwnershipError("conflict");
  resolveOwner(owner,"read");
  entry.receipt={taskId:historical.taskId,contextId:historical.contextId};
 }
 entry.owner=owner;
 return owner;
}
