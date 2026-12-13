import {sameOriginRequest} from "./same-origin-request";
import {readWorkspaceResearchOperationView,readWorkspaceResearchState,workspaceIdPattern,workspaceResearchPath,
 type WorkspaceResearchAction,type WorkspaceResearchOperationView} from "./workspace-research-state";
import {validWorkspaceDiscoveryKey,workspaceDiscoveryAccessHeader} from "./workspace-discovery";

// The handle is durable before POST. Same-tab observers must not poll it until
// that first request has settled. A reload still recovers by GET as before.
const pendingSubmissions=new Set<string>();
export const isRangeSubmitting=(actionId:string)=>pendingSubmissions.has(actionId);
export async function duringRangeSubmission<T>(actionId:string,send:()=>Promise<T>){
 pendingSubmissions.add(actionId);
 try{return await send();}finally{pendingSubmissions.delete(actionId);}
}

function request(conversationId:string,actionId:string,accessKey:string,signal:AbortSignal|undefined,submit?:WorkspaceResearchAction){
 if(!workspaceIdPattern.test(conversationId)||!workspaceIdPattern.test(actionId)||!validWorkspaceDiscoveryKey(accessKey))throw Error("研究范围操作身份无效。");
 return sameOriginRequest(workspaceResearchPath(conversationId)+"/actions"+(submit?"":"/"+encodeURIComponent(actionId)),{
  method:submit?"POST":"GET",headers:{[workspaceDiscoveryAccessHeader]:accessKey,...(submit?{"Content-Type":"application/json"}:{})},
  ...(submit?{body:JSON.stringify(submit)}:{}),cache:"no-store",redirect:"error",
  signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000),
 });
}
export class WorkspaceResearchOperationError extends Error {
 constructor(message:string,readonly code?:string,readonly state?:import("./workspace-research-state").WorkspaceResearchState){super(message);}
}
export async function submitWorkspaceResearchOperation(conversationId:string,action:WorkspaceResearchAction,accessKey:string,signal?:AbortSignal):Promise<WorkspaceResearchOperationView>{
 const response=await request(conversationId,action.actionId,accessKey,signal,action);
 const value=await response.json().catch(()=>undefined);
 const view=readWorkspaceResearchOperationView(value,conversationId,action.actionId);
 if(view&&(response.ok||view.status==="rejected"&&[409,503].includes(response.status))){
  if(view.status==="applied"&&(view.state.revision!==action.expectedRevision+1||
   (view.state.range!==null)!==(action.kind==="adopt-research-range")))throw Error("原研究范围业务回执与提交不一致。");
  return view;
 }
 // The compatible 200 form is a business state, never a pending old state.
 const state=response.status===200?readWorkspaceResearchState(value,conversationId):undefined;
 if(state?.actionId===action.actionId&&state.revision===action.expectedRevision+1)
  throw new WorkspaceResearchOperationError("服务端未返回原操作回看身份，请读取原动作。","WORKSPACE_OPERATION_IDENTITY_REQUIRED",state);
 if([400,401,403,404,409,415,422].includes(response.status))throw new WorkspaceResearchOperationError(
  typeof value?.error==="string"?value.error:"研究范围操作未获受理。",typeof value?.code==="string"?value.code:undefined,
  readWorkspaceResearchState(value?.state,conversationId));
 throw Error("暂时无法确认原研究范围动作，正在读取原动作记录。");
}
export async function readWorkspaceResearchOperation(conversationId:string,actionId:string,accessKey:string,signal?:AbortSignal):Promise<WorkspaceResearchOperationView|undefined>{
 const response=await request(conversationId,actionId,accessKey,signal);
 if(response.status===404)return;
 const view=response.ok&&readWorkspaceResearchOperationView(await response.json().catch(()=>undefined),conversationId,actionId);
 if(!view)throw Error("暂时无法读取原研究范围操作。");
 return view;
}

export async function cancelWorkspaceResearchOperation(conversationId:string,actionId:string,accessKey:string,signal?:AbortSignal):Promise<WorkspaceResearchOperationView>{
 if(!workspaceIdPattern.test(conversationId)||!workspaceIdPattern.test(actionId)||!validWorkspaceDiscoveryKey(accessKey))throw Error("原研究范围操作身份无效。");
 const response=await sameOriginRequest(workspaceResearchPath(conversationId)+"/actions/"+encodeURIComponent(actionId),{method:"DELETE",headers:{[workspaceDiscoveryAccessHeader]:accessKey},
  cache:"no-store",redirect:"error",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000)});
 const value=await response.json().catch(()=>undefined),view=readWorkspaceResearchOperationView(value,conversationId,actionId);
 if(response.ok&&view)return view;
 throw new WorkspaceResearchOperationError(typeof value?.error==="string"?value.error:"原操作取消结果暂时无法核对，请重新读取。",typeof value?.code==="string"?value.code:undefined);
}
