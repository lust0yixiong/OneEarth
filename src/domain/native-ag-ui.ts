import {PROTOCOL_VERSION} from "@ag-ui/core";
import {validClarificationPrompt,type ClarificationAnswer,type ClarificationPrompt} from "./clarification";
import {readResearchDelivery,type ResearchDelivery} from "./research-delivery";
import type {DiscoveryResponse,QuestionCheck} from "./types";
export type {WorkspaceDiscoveryRunReference} from "./workspace-discovery";

export const nativeAgUiMaxBodyBytes=256*1024;
export const nativeAgUiPath = "/api/ag-ui";
export const nativeAgUiProtocolVersion = PROTOCOL_VERSION;
export const oneEarthAgUiVersion = 1;

type JsonRecord = Record<string, unknown>;

export type OneEarthAgUiForwardedProps<T extends object = JsonRecord> = {
  oneearth: {
    version: typeof oneEarthAgUiVersion;
    submission: T;
  };
};

export type OneEarthAgUiResult = {
  oneearth: {
    version: typeof oneEarthAgUiVersion;
    messageId: string;
    response: DiscoveryResponse;
    researchDelivery?: ResearchDelivery;
  };
};

export type OneEarthAgUiResumePayload = Pick<ClarificationAnswer,"optionId"|"text">;
export type OneEarthQuestionCheckResumePayload =
  | {choice:"original"|"proposed";dataQuestion?:never}
  | {choice:"edited";dataQuestion:string};

export type OneEarthOperationReply = {operationId:string;stepId:string};

type InterruptIdentity = {
  id: string;
  status: "pending" | "resolved" | "cancelled" | "unavailable";
  resumedBy?: string;
  operation?: OneEarthOperationReply;
  runtimeAction?:true;
};
export type OneEarthAgUiInterruptRecord = InterruptIdentity & (
  | {kind?:"clarification";prompt:ClarificationPrompt}
  | {kind:"question-check";questionCheck:QuestionCheck}
);

const nativeId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function readOneEarthOperationReply(value:unknown):OneEarthOperationReply|undefined {
  if (!isRecord(value) || Object.keys(value).length!==2 || typeof value.operationId!=="string" ||
    typeof value.stepId!=="string" || !nativeId.test(value.operationId) || !nativeId.test(value.stepId)) return;
  return {operationId:value.operationId,stepId:value.stepId};
}

function readOneEarthEnvelope(value: unknown): JsonRecord | undefined {
  if (!isRecord(value) || !isRecord(value.oneearth)) return;
  return value.oneearth.version === oneEarthAgUiVersion ? value.oneearth : undefined;
}

export function readOneEarthAgUiSubmission(forwardedProps: unknown): JsonRecord | undefined {
  const submission = readOneEarthEnvelope(forwardedProps)?.submission;
  return isRecord(submission) ? submission : undefined;
}

export function readOneEarthAgUiEnding(result: unknown, messageId: string) {
  const envelope = readOneEarthEnvelope(result);
  if (envelope?.messageId !== messageId || !isRecord(envelope.response) || typeof envelope.response.message !== "string") return;
  const researchDelivery=readResearchDelivery(envelope.researchDelivery);
  if(envelope.researchDelivery!==undefined&&!researchDelivery)return;
  const response=envelope.response as unknown as DiscoveryResponse;
  return {response,...(researchDelivery?{researchDelivery}:{})};
}

export function readOneEarthAgUiResult(result: unknown, messageId: string): DiscoveryResponse | undefined {
  return readOneEarthAgUiEnding(result,messageId)?.response;
}

export function readOneEarthAgUiInterruptRecord(value: unknown, runId: string): OneEarthAgUiInterruptRecord | undefined {
  if (!isRecord(value) || !nativeId.test(runId) || value.id !== runId) return;
  const {status,resumedBy} = value;
  if (status !== "pending" && status !== "resolved" && status !== "cancelled" && status !== "unavailable") return;
  if (resumedBy !== undefined && (typeof resumedBy !== "string" || resumedBy === runId || !nativeId.test(resumedBy))) return;
  if ((status === "pending" || status === "unavailable") && resumedBy !== undefined) return;
  if (status === "resolved" && resumedBy === undefined) return;
  const operation=readOneEarthOperationReply(value.operation);
  if(value.operation!==undefined&&!operation||value.runtimeAction!==undefined&&value.runtimeAction!==true)return;
  const identity:InterruptIdentity={id:runId,status,...(resumedBy ? {resumedBy} : {}),...(operation?{operation}:{}),...(value.runtimeAction===true?{runtimeAction:true as const}:{})};
  if (value.kind==="question-check") {
    const check=value.questionCheck;
    if (!isRecord(check) || !isQuestion(check.originalQuestion) || !isQuestion(check.proposedQuestion)) return;
    return {...identity,kind:"question-check",questionCheck:{originalQuestion:check.originalQuestion,proposedQuestion:check.proposedQuestion}};
  }
  if ((value.kind===undefined || value.kind==="clarification") && validClarificationPrompt(value.prompt)) {
    return {...identity,...(value.kind ? {kind:value.kind} : {}),prompt:value.prompt};
  }
}

function isQuestion(value:unknown):value is string {
  return typeof value==="string" && !!value.trim() && value.length<=4000 && !value.includes("\0");
}
