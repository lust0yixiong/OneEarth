import {hasAccount} from "./account-runtime";
import type {AccessQuery} from "./data-access";
import {readAccessPage} from "./data-access-client";
import {comparisonPath,type ComparisonErrorCode,type ComparisonRequest,type ComparisonView} from "./research-object";
import {comparisonHash,comparisonUUID,validComparisonRequest,validComparisonView} from "./comparison-wire";
import {sameOriginRequest} from "./same-origin-request";
import {workspaceDiscoveryAccessHeader} from "./workspace-discovery";

const errors:Record<number,ComparisonErrorCode>={
 400:"COMPARISON_INVALID",403:"COMPARISON_FORBIDDEN",404:"COMPARISON_NOT_FOUND",
 409:"COMPARISON_CHANGED",410:"COMPARISON_EXPIRED",503:"COMPARISON_UNAVAILABLE",
};
export class ComparisonError extends Error{
 readonly code:ComparisonErrorCode;
 constructor(readonly status:number){
  super(status===409||status===410?"对照范围已失效，请重新查找。":"无法核对本次对照范围。");
  this.code=errors[status]??"COMPARISON_UNAVAILABLE";
 }
}
export async function searchComparison(query:AccessQuery,operationKey:string,signal:AbortSignal,fetcher:typeof fetch=fetch){
 signal.throwIfAborted();
 if(!comparisonHash(operationKey)||!comparisonUUID(query.comparison?.conversationId)||query.highlight!==undefined)throw new ComparisonError(400);
 const page=await readAccessPage(query,signal,async(path,options)=>{
  const headers=new Headers(options?.headers);
  headers.set(workspaceDiscoveryAccessHeader,operationKey);
  return fetcher(path,{...options,headers});
 });
 signal.throwIfAborted();
 return page;
}
export async function readComparison(conversationId:string,input:ComparisonRequest,operationKey:string,signal:AbortSignal,fetcher:typeof fetch=fetch):Promise<ComparisonView>{
 signal.throwIfAborted();
 if(!comparisonUUID(conversationId)||!comparisonHash(operationKey)||!validComparisonRequest(input))throw new ComparisonError(400);
 if(hasAccount())throw new ComparisonError(403);
 try{
  const response=await sameOriginRequest(comparisonPath(conversationId),{method:"POST",cache:"no-store",signal,
   headers:{"Content-Type":"application/json",[workspaceDiscoveryAccessHeader]:operationKey},body:JSON.stringify(input)},fetcher);
  if(response.status!==200)throw new ComparisonError(errors[response.status]?response.status:503);
  const value:unknown=await response.json();
  signal.throwIfAborted();
  if(!validComparisonView(value,input))throw new ComparisonError(503);
  return value;
 }catch(error){
  signal.throwIfAborted();
  if(error instanceof ComparisonError)throw error;
  throw new ComparisonError(503);
 }
}
