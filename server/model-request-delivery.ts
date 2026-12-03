import {ExecutorFailure,type ExecutorDiagnostic} from "./executor-failure";

/** A local witness, not an inference from provider error text. Callers may
 * construct this only before entering the provider transport factory. */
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
