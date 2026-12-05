import {ExecutorFailure,type ExecutorDiagnostic} from "./executor-failure";
import type {ModelResponsesTerminalOutcome} from "./runtime-model-budget";

/** A local witness, not an inference from provider error text. Callers may
 * construct this only before dispatch, including a personal connection whose
 * HTTP headers and body have yet to be handed to its socket. */
export type ModelRequestNotSentReason="input"|"configuration"|"budget"|"preparation";
export class ModelRequestNotSent extends Error{
 readonly code="EXECUTOR_REQUEST_NOT_SENT";
 readonly delivery="not-sent" as const;
 constructor(readonly reason:ModelRequestNotSentReason,readonly stage:string){
  super(reason==="input"?"本轮模型输入未通过发送前核验，未发送模型请求。":reason==="configuration"?"本轮模型配置不可用，未发送模型请求。":reason==="budget"?"本轮模型请求的发送前字节预算核验未完成，未发送模型请求。":"本轮模型请求在本地准备阶段被拒绝，未发送模型请求。");
 }
}

export const modelHttpRejectionCode="EXECUTOR_HTTP_RESPONSE_REJECTED";
export function rejectedModelHttpStatus(delivery:unknown):number|undefined{
 if(!delivery||typeof delivery!=="object")return;
 const {state,status,outcome}=delivery as Record<string,unknown>;
 if(state==="http-response"&&outcome==="rejected"&&typeof status==="number"&&Number.isSafeInteger(status)&&status>=300&&status<=599)return status;
}
export const modelHttpRejectionMessage=(status:number)=>"模型服务返回 HTTP "+status+"，原请求已结束。";
/** The direct Responses transport observed final response headers. */
export class ModelHttpResponseRejected extends ExecutorFailure{
 constructor(readonly status:number,diagnostic:ExecutorDiagnostic){super(diagnostic);}
}

export const modelResponsesTerminalCode="EXECUTOR_RESPONSES_TERMINAL_FAILURE";
export const modelResponsesTerminalMessage=(outcome:ModelResponsesTerminalOutcome)=>
 outcome==="provider-failed"?"模型服务报告原请求失败。":"模型服务结束了原请求，回复未完成。";

/** The direct transport validated a terminal frame on the original HTTP response. */
export class ModelResponsesTerminalFailure extends ExecutorFailure{
 override readonly code=modelResponsesTerminalCode;
 constructor(readonly outcome:ModelResponsesTerminalOutcome,diagnostic:ExecutorDiagnostic){
  super(diagnostic);
  this.message=modelResponsesTerminalMessage(outcome);
 }
}

type ModelDirectTerminal={state:"http-response";status:number;outcome:"rejected"}|
 {state:"http-response";status:200;outcome:ModelResponsesTerminalOutcome|"completed-empty"};
export function readModelDirectTerminal(delivery:unknown):ModelDirectTerminal|undefined{
 const rejected=rejectedModelHttpStatus(delivery);
 if(rejected!==undefined)return {state:"http-response",status:rejected,outcome:"rejected"};
 if(!delivery||typeof delivery!=="object")return;
 const {state,status,outcome}=delivery as Record<string,unknown>;
 if(state==="http-response"&&status===200&&(outcome==="provider-failed"||outcome==="provider-incomplete"||outcome==="completed-empty"))
  return {state,status,outcome};
}
