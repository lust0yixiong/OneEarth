import type {ExecutorAuthorizedContext} from "./executor-run-authority";
import {isDeepStrictEqual} from "node:util";
import {createHash} from "node:crypto";
import {validChatModel,type ChatModel} from "../src/domain/chat-model";
import {workspaceDiscoveryQuery,type WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {workspaceIdPattern} from "../src/domain/workspace-research-state";
import {modelSafeValue} from "./model-context-safety";
import type {ClarificationPrompt} from "../src/domain/clarification";

export const executorDiscoveryTool = {
  name:"find_materials",
  description:"查找公开研究资料。返回待办后，本轮等待原操作的资料回执，再决定如何答复。可以根据已取得的原回执继续提出资料操作。",
  inputSchema:{
    type:"object",additionalProperties:false,required:["query"],
    properties:{query:{type:"string",minLength:1,maxLength:1200}},
  },
} as const;

export type ExecutorLoopIdentity = {kind:ChatModel["executor"];revision:string};
export type ExecutorLoopContinuation = Record<string,unknown>;
export type ExecutorLoopContext = {
  runId:string;conversationId:string;turnId:string;query:string;config:ChatModel;
  discoveryTool:typeof executorDiscoveryTool;authorized?:ExecutorAuthorizedContext;clarification?:{originalQuestion:string;question:string;answer:string};
};
export type ExecutorLoopTool = {
  name:typeof executorDiscoveryTool.name;callId:string;query:string;continuation:ExecutorLoopContinuation;
  completion?:"await-result"|"independent";cancelScope?:"run"|"independent";
};
export type ExecutorLoopPending = {operationId:string;callId:string};
export type ExecutorLoopAnswer={
 kind:"answer";message:string;
 researchSummary?:import("./research-summary").ResearchSummary;
 researchUpdate?:import("./research-summary").ResearchUpdate;
 retainedFindings?:string[];
 researchReview?:import("./research-answer-review").ResearchAnswerReview;
 researchWorkPlan?:import("./research-work-plan").ResearchWorkPlan;
 researchEvidence?:import("./research-handoff-evidence").ResearchEvidenceUse[];
};
export type ExecutorLoopClarification = {kind:"clarify";message:string;prompt:ClarificationPrompt;responseSchema:unknown};
export type ExecutorLoopDecision = ExecutorLoopAnswer|ExecutorLoopClarification|{kind:"handed-off"};
export type ExecutorLoopReceipt = ExecutorLoopPending & {
  continuation:ExecutorLoopContinuation;status:"complete"|"failed";result?:WorkspaceDiscoveryResult;
  resumeId?:string;receipts?:ExecutorLoopReceipt[];
};
/** Bind cached decisions to the exact original receipt set dispatched into
 * this stable native resume. Canonical keys survive PostgreSQL jsonb ordering. */
export function executorLoopReceiptFingerprint(receipt:ExecutorLoopReceipt){
  const encoded=JSON.stringify(receipt,(_key,value)=>value&&typeof value==="object"&&!Array.isArray(value)
    ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value);
  return createHash("sha256").update(encoded).digest("hex");
}

/** A durable policy refusal is different from a lost or still unknown result. */
export class ExecutorLoopAdmissionRejected extends Error {
  constructor(readonly code:string,message:string){super(message);}
}
/** No admission outcome may be committed after the original run lost ownership. */
export class ExecutorLoopAdmissionInterrupted extends Error {}
export class ExecutorLoopAdmissionRetry extends Error {}

export type ExecutorLoopAdapter = ExecutorLoopIdentity & {
  supports(config:ChatModel):boolean;
  capabilities?:{approvedContext:true;transport:"responses-api";session:"application-postgres";decision:"text-json-validated"};
  start(context:ExecutorLoopContext,authorize:(request:ExecutorLoopTool)=>Promise<ExecutorLoopPending>,signal:AbortSignal):
    Promise<ExecutorLoopDecision>;
  resume(context:ExecutorLoopContext,receipt:ExecutorLoopReceipt,signal:AbortSignal,
    authorize?:(request:ExecutorLoopTool)=>Promise<ExecutorLoopPending>):Promise<ExecutorLoopDecision>;
  /** Re-enter only an already persisted decision; never initiate a model call.
   * The runtime supplies the original run's fenced admission callback. */
  reconcile?(context:ExecutorLoopContext,cycleId:number,
    authorize:(request:ExecutorLoopTool)=>Promise<ExecutorLoopPending>,signal:AbortSignal,receipt?:ExecutorLoopReceipt):Promise<ExecutorLoopDecision|undefined>;
  ready?(context:ExecutorLoopContext,continuation:ExecutorLoopContinuation,signal:AbortSignal):Promise<boolean>;
  recover?(context:ExecutorLoopContext,receipt:ExecutorLoopReceipt,signal:AbortSignal):Promise<ExecutorLoopDecision|undefined>;
};
export type ExecutorLoopAdapters = Readonly<Partial<Record<ChatModel["executor"],ExecutorLoopAdapter>>>;
export type ExecutorLoopHandoff = {
  kind:"workspace-discovery";operationId:string;cycleId?:number;
  executorLoop:{
    version:1;completion:"await-result";callId:string;adapter:ExecutorLoopIdentity;continuation:ExecutorLoopContinuation;
  };
};

export const executorLoopCheckpointKind = "executor-loop-resume.v1";
const callIdPattern = /^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,127}$/u;
const revisionPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,79}$/u;
function object(value:unknown):value is Record<string,unknown>{
  return value!==null&&typeof value==="object"&&!Array.isArray(value);
}
function continuationFrom(value:unknown):ExecutorLoopContinuation|undefined{
  if(!object(value)||Object.keys(value).length===0)return;
  try{
    const json=JSON.stringify(value);
    if(Buffer.byteLength(json)>4096)return;
    const clean=JSON.parse(json) as ExecutorLoopContinuation;
    if(isDeepStrictEqual(value,clean)&&isDeepStrictEqual(clean,modelSafeValue(clean)))return clean;
  }catch{
    // A native session descriptor must survive serialization and redaction unchanged.
  }
}
export function readExecutorLoopTool(value:unknown):ExecutorLoopTool|undefined{
  if(!object(value)||value.name!==executorDiscoveryTool.name||
    typeof value.callId!=="string"||!callIdPattern.test(value.callId))return;
  const query=workspaceDiscoveryQuery(value.query);
  const continuation=continuationFrom(value.continuation);
  if(value.completion!==undefined&&value.completion!=="await-result"&&value.completion!=="independent"||
    value.cancelScope!==undefined&&value.cancelScope!=="run"&&value.cancelScope!=="independent")return;
  if(query&&continuation)return {name:executorDiscoveryTool.name,callId:value.callId,query,continuation,
    ...(value.completion!==undefined?{completion:value.completion as "await-result"|"independent"}:{}),
    ...(value.cancelScope!==undefined?{cancelScope:value.cancelScope as "run"|"independent"}:{})};
}
export function readExecutorLoopHandoff(value:unknown):ExecutorLoopHandoff|undefined{
  if(!object(value)||value.kind!=="workspace-discovery"||
    typeof value.operationId!=="string"||!workspaceIdPattern.test(value.operationId)||!object(value.executorLoop))return;
  const {version,completion,callId,adapter}=value.executorLoop;
  const continuation=continuationFrom(value.executorLoop.continuation);
  if(version!==1||completion!=="await-result"||typeof callId!=="string"||!callIdPattern.test(callId)||
    !object(adapter)||(adapter.kind!=="codex"&&adapter.kind!=="claude")||
    typeof adapter.revision!=="string"||!revisionPattern.test(adapter.revision)||!continuation)return;
  if(value.cycleId!==undefined&&(!Number.isSafeInteger(value.cycleId)||Number(value.cycleId)<0))return;
  return {kind:"workspace-discovery",operationId:value.operationId,...(value.cycleId!==undefined?{cycleId:Number(value.cycleId)}:{}),
    executorLoop:{version,completion,callId,adapter:{kind:adapter.kind,revision:adapter.revision},continuation}};
}
export function selectExecutorLoopAdapter(adapters:ExecutorLoopAdapters|undefined,config:unknown){
  if(!validChatModel(config))return;
  const adapter=adapters?.[config.executor];
  if(adapter?.kind===config.executor&&revisionPattern.test(adapter.revision)&&adapter.supports(config))return adapter;
}
