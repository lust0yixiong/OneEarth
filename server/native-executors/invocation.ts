import {modelExecutionContext} from "../model-execution-context";
import {runtimeModelCapacity,runtimeLeaseMs} from "../runtime-model-capacity";
import {assertRuntimeModelRequestSize,type ModelRequestReservation} from "../runtime-model-budget";

/** The slot reserves native process capacity. Spawn-visible bytes have their
 * own native checkpoint; only actual upstream requests spend model-call budget.
 * A checkpoint read reserves neither capacity nor model requests. */
export async function nativeInvocation<T>(executionId:string,visible:unknown,signal:AbortSignal,dispatch:(signal:AbortSignal,hooks:{attachProcess:(pid:number)=>Promise<void>;reserve:(body:Buffer)=>Promise<ModelRequestReservation|undefined>})=>Promise<T>){
 const body=Buffer.from(JSON.stringify(visible));assertRuntimeModelRequestSize(body.length);
 const execution=modelExecutionContext.getStore();if(execution?.taskId&&execution.taskId!==executionId)throw Error("Native invocation changed original budget owner.");
 const capacity=runtimeModelCapacity(),resource=capacity?await(await capacity).acquire(execution?.role??"background",executionId):undefined;
 const ownership=new AbortController(),combined=AbortSignal.any([signal,ownership.signal]);let deadline:ReturnType<typeof setTimeout>|undefined,checking=false;
 const reset=()=>{clearTimeout(deadline);deadline=setTimeout(()=>ownership.abort(Error("Native capacity lease lost.")),runtimeLeaseMs-1000);deadline.unref();};
 const heartbeat=resource?setInterval(async()=>{if(checking)return;checking=true;try{if(await resource.renew())reset();else ownership.abort(Error("Native capacity lease lost."));}catch{ownership.abort(Error("Native capacity lease could not renew."));}finally{checking=false;}},5000):undefined;
 heartbeat?.unref();
 try{
  combined.throwIfAborted();if(resource)reset();combined.throwIfAborted();
  return await dispatch(combined,{async attachProcess(pid){combined.throwIfAborted();await resource?.attachProcess(pid);},async reserve(request){combined.throwIfAborted();assertRuntimeModelRequestSize(request.length);return resource?.reserveRequest(request,"responses-api");}});
 }finally{clearInterval(heartbeat);clearTimeout(deadline);await resource?.release();}
}
