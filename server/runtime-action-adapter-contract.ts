import type {ChatExecutorId} from "../src/domain/chat-executor-selection";
import type {ModelRequirements,RuntimeModel} from "./runtime-model-catalog";
import type {ChatModel} from "../src/domain/chat-model";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import type {RuntimeExecutorCapabilities} from "../src/domain/runtime-executor-capabilities";
import type {ExecutorBinding,RuntimeActionContext} from "./runtime-action-domain";
import type {RuntimeActionDecision} from "./runtime-action-executor";

/** The phase ID is the durable application identity. Native IDs remain separate. */
export type RuntimeNativeCallMetadata={sessionId:string;threadId?:string;turnId?:string;parentTurnId?:string;rootTurnId:string;inputFingerprint:string;phaseCallId?:string;
 toolCalls:Array<{operationIndex:number;nativeCallId:string;toolName:string}>;
 executorVersion?:string;binarySha256?:string;model?:string};
export type RuntimeExecutorUsage={source:"fixed-loopback"|"provider-response"|"cli-observed";
 invocationCount:number;requestCount?:number;inputBytes:number;inputTokens?:number;outputTokens?:number};
export type FactorClarificationOrigin="requested"|"unbound-factor";
export type RuntimeActionAdapterResult={candidateMaterialPlan?:unknown;factorClarification?:FactorClarificationOrigin;decision:RuntimeActionDecision;native?:RuntimeNativeCallMetadata;usage?:RuntimeExecutorUsage};
export type RuntimeActionPriorCall={phase:number;input:unknown;decision:RuntimeActionDecision|null;ready?:boolean;metadata?:Omit<RuntimeActionAdapterResult,"decision">};
export type RuntimeDecisionCorrection={previousPhase:number;reason:"invalid-json"|"invalid-shape"};
export type RuntimeActionAdapterInput={binding:ExecutorBinding;context:RuntimeActionContext;phase:number;callId:string;
 receipts:RuntimeActionReceipt[];prior:RuntimeActionPriorCall[];requestedReceipts?:RuntimeActionReceipt[];catalogueReceipts?:RuntimeActionReceipt[];researchCheck?:ReturnType<typeof import("./runtime-research-check").runResearchCheck>;humanAnswer?:unknown;decisionCorrection?:RuntimeDecisionCorrection};
export type RuntimeActionStopResult={state:"stopped"|"not-running"|"unconfirmed";mode:"local-process-group"|"abort-http";supplierCancellation:"unconfirmed"};
export type RuntimeActionAdapter={
 capabilities:RuntimeExecutorCapabilities;
 selection?: {executorId:ChatExecutorId;requires:ModelRequirements};
 /** Select fresh runs only. Existing sessions resolve by pinned id/revision. */
 accepts(config:ChatModel):boolean;
 /** Safe local availability check; must not start an executor or request a model. */
 available(model?:RuntimeModel):{available:boolean;reason?:string};
 /** Immutable public version/config facts fixed before the original run starts. */
 bindingMetadata?(config:ChatModel):Record<string,string>;
 decide(input:RuntimeActionAdapterInput,signal:AbortSignal):Promise<RuntimeActionAdapterResult>;
 /** Read a completed application checkpoint only. Missing/unknown returns undefined.
  * This method MUST NOT start/resume the CLI or make a model request. */
 recover?(input:RuntimeActionAdapterInput):Promise<RuntimeActionAdapterResult|undefined>;
 /** Stop only a verified original local process identity. This is not evidence
  * of supplier cancellation; mismatched/missing ownership is unconfirmed. */
 stop?(binding:ExecutorBinding,reason:"cancelled"|"lease-lost"|"shutdown"):Promise<RuntimeActionStopResult>;
};

/** Trusted adapter/runtime stop, never parsed from model output. Per-request
 * refusal can coexist with a phase whose earlier forwarded outcome is unknown. */
export type RuntimeActionExecutionStopFacts={phaseOutcome:"unknown"|"not-sent";forwardedRequests:number;blockedRequests:number;proposalsRecorded:number};
export class RuntimeActionExecutionStopped extends Error {
 constructor(readonly code:"MODEL_BUDGET_EXCEEDED",readonly facts:RuntimeActionExecutionStopFacts){
  super("原执行器已因累计模型预算停止；原请求与操作记录已保留。");
 }
}

const runtimeActionDecisionIssueMessages={
 "invalid-json":"执行器没有返回可读取的 JSON 决策。",
 "invalid-shape":"执行器返回的决策字段或内容不符合格式。",
 "unsupported-capability":"执行器提出了本轮未启用的能力。",
 "invalid-operation-policy":"执行器提出的动作数量或完成方式不符合本轮规则。",
} as const;
export type RuntimeActionDecisionIssue=keyof typeof runtimeActionDecisionIssueMessages;
export type RuntimeActionDecisionShapeIssue="decision-kind"|"answer-fields"|"answer-message"|
 "clarification-fields"|"clarification-content"|"operations-envelope"|"operation-entry"|"operation-action"|
 "receipt-envelope"|"receipt-reference";
export function runtimeActionDecisionIssueMessage(reason:unknown){
 if(typeof reason==="string"&&Object.hasOwn(runtimeActionDecisionIssueMessages,reason))
  return runtimeActionDecisionIssueMessages[reason as RuntimeActionDecisionIssue];
}
