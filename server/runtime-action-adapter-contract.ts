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
// Only these server-owned labels can cross the durable correction boundary.
// Never feed a rejected supplier field, quote or exception back into a prompt.
const repairHints={
 "catalogue-route":"资料目录可在现有授权范围内独立查找。依据本轮回执说明结果或缺口，不能要求开放网络，不能把缺少地图目标当成目录不可用。",
 "internal-wording":"请用普通用户能理解的业务用语说明查询、结果和限制。去掉内部指令、字段名、目标编号及执行器诊断。",
 "answer-focus":"本轮需要直接回答用户最后的问题。先给出能核实的结论；没有对应原文则明确缺哪项证据。不要重复检索、转回旧任务或拿工作计划代替答案。",
 "table-boundary":"本轮限原表或已有候选。只用当前可核对的条目、批次和原行名，拒绝引入表外产品。缺表或身份不明请澄清，不发新检索。",
 "research-correction":"请按用户最近纠正的原话区分对象和术语。撤回混称或等同判断，用户未指定的假说保留待核。",
 "research-claim":"派生关系、唯一性或论文结论缺少同一原文的直接依据。去掉绝对断言，说明能确认的事实、适用条件和还需核实的依据。",
 "access-proof":"本轮回执不能证明已下载、文件可直接取得、许可或样本通过。仅陈述记录所示的目录状态和仍须核实的条件。",
 "reading-state":"请逐条核对 researchTurn.web。已读网页与未读 PDF 分开；搜索命中、超时、部分结果均不证明完整读取或区域内不存在资料。",
 "repeat-catalogue":"已有相同检索的有效回执。复用原批次；只在确有新条件时提出不同的查询。",
 "source-ref":"引用未绑定。ref 只能逐字复制本轮 researchEvidence.ref，不能用序号、URL 或上轮代号。",
 "source-shape":"来源字段不符。最多六项。普通 answer 用 evidence，交接用 firstAction.sources，audited_method 用 sources。不要混用字段。",
 "source-witness":"引文、定位或观测值未通过核验。有 sentences 时从同一条复制 ref 和 sentenceId，不填原句或定位。表格、拼接内容、搜索摘要不能作原句。无法核对时仅列入口并撤回依赖该引文的断言。",
 "document-binding":"原件身份未绑定。有 sentences 时改用同一条的 ref 和 sentenceId，省略 document 和 witness。否则仅定位，不作实读断言。",
 "web-level":"普通 answer 的网页 evidence 只能是 {ref,use,level:\"locator\"}，不得附 witness 或 claim。需要原句时按本阶段允许的 sources 表单核对原件。",
 "claim":"claim 必须是 message 中唯一、完整、逐字一致且有实读见证的句子。不能核实则省略该主张及对应更新。",
 "handoff-step":"核对 firstAction 的 purpose、work、deliverable、readyWhen 非空文本及 gaps 数组，不在交接正文或 use 自填目录标记。",
 "method-selection":"按当前复核格式选择已核方法。audited_method.sources 只填 ref 和本阶段允许的见证，不填 use、level、claim 或自定方法。",
 "duplicate-search":"同一公开检索已有回执。复用原回执，缺原文时只读已授权入口，缺证据则明确限制，勿重复提交同一检索。",
} as const;
export type DecisionRepair=keyof typeof repairHints;
export function isDecisionRepair(value:unknown):value is DecisionRepair{
 return typeof value==="string"&&Object.hasOwn(repairHints,value);
}
export function decisionRepairHint(value:unknown){
 return isDecisionRepair(value)?repairHints[value]:"";
}
export type RuntimeDecisionCorrection={previousPhase:number;reason:"invalid-json"|"invalid-shape";repair?:DecisionRepair};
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
