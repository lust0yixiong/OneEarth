import type {ExecutorLoopContext} from "./executor-loop-contract";
import {modelExecutionContext} from "./model-execution-context";
import {assertRuntimeModelRequestSize} from "./runtime-model-budget";
import {runtimeLeaseMs,runtimeModelCapacity} from "./runtime-model-capacity";

/** Guard exactly one new native invocation. Reserve the adapter-visible
 * serialized command, tools and constraints before it can spawn. The legacy
 * cli-visible-input transport label does not measure provider wire/token usage.
 * Readiness and result recovery must never call this dispatch helper. */
export async function withExecutorLoopInvocation<T>(context:ExecutorLoopContext,input:unknown,signal:AbortSignal,
  dispatch:(signal:AbortSignal,attachProcess:(pid:number)=>Promise<void>)=>Promise<T>):Promise<T>{
  const serialized=Buffer.from(JSON.stringify(input));
  assertRuntimeModelRequestSize(serialized.length);
  const execution=modelExecutionContext.getStore();
  if(execution?.taskId&&execution.taskId!==context.runId)throw Error("执行器调用不属于原轮预算。");
  const capacity=runtimeModelCapacity();
  const resource=capacity?await (await capacity).acquire(execution?.role??"background",context.runId):undefined;
  const ownership=new AbortController(),combined=AbortSignal.any([signal,ownership.signal]);
  let lost:ReturnType<typeof setTimeout>|undefined,checking=false;
  const reset=()=>{clearTimeout(lost);lost=setTimeout(()=>ownership.abort(Error("执行器模型名额租约失效。")),runtimeLeaseMs-1000);lost.unref();};
  const heartbeat=resource?setInterval(async()=>{
    if(checking)return;checking=true;
    try{if(await resource.renew())reset();else ownership.abort(Error("执行器模型名额租约失效。"));}
    catch{ownership.abort(Error("执行器模型名额无法续期。"));}finally{checking=false;}
  },5000):undefined;
  heartbeat?.unref();
  try{
    combined.throwIfAborted();
    if(resource){
      reset();
      const reservation=await resource.reserveRequest(serialized,"cli-visible-input");
      combined.throwIfAborted();
      if(reservation?.authorizeDispatch)await reservation.authorizeDispatch();
    }
    combined.throwIfAborted();
    return await dispatch(combined,async pid=>{combined.throwIfAborted();await resource?.attachProcess(pid);});
  }finally{
    clearInterval(heartbeat);clearTimeout(lost);await resource?.release();
  }
}
