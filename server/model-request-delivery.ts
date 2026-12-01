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
