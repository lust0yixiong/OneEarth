import {accountSignal,workspaceHeaders} from "./account-runtime";
import {sameOriginRequest} from "./same-origin-request";
import {currentChild,currentPaperPath,samePaperHead,validCurrentInput,validCurrentPage,validPaperHead,validEvidence,validQuestions,
 type CurrentChild,type CurrentPaper,type CurrentPaperInput,type CurrentPaperPage,type CurrentQuestions,type PaperHead} from "./current-paper";
import type {PaperDatasetEvidence,PaperRecord} from "./paper-record";
export type {CurrentChild,CurrentPaper,CurrentPaperPage,CurrentQuestions,PaperHead} from "./current-paper";

export class CurrentPaperError extends Error{
 constructor(readonly status:number){
  super(status===409||status===410?"资料已换版，请重新选择。":status===503?"当前发布暂时无法核验。":"当前工作区无法读取该资料。");
 }
}

async function request(input:CurrentPaperInput,signal:AbortSignal):Promise<unknown>{
 signal.throwIfAborted();
 accountSignal.throwIfAborted();
 if(!validCurrentInput(input))throw new CurrentPaperError(400);
 const pending=AbortSignal.any([signal,accountSignal,AbortSignal.timeout(30000)]);
 try{
  const response=await sameOriginRequest(currentPaperPath,{method:"POST",cache:"no-store",credentials:"same-origin",
   headers:{"Content-Type":"application/json",...workspaceHeaders()},body:JSON.stringify(input),signal:pending});
  pending.throwIfAborted();
  if(response.status!==200)throw new CurrentPaperError([400,401,403,404,409,410].includes(response.status)?response.status:503);
  const value:unknown=await response.json();
  pending.throwIfAborted();
  return value;
 }catch(error){
  signal.throwIfAborted();accountSignal.throwIfAborted();
  if(error instanceof CurrentPaperError)throw error;
  throw new CurrentPaperError(503);
 }
}

/** New use is always a fresh operation. Do not cache, reuse archived arrays or silently switch heads. */
export async function readCurrentPapers(ids:readonly string[],signal:AbortSignal,expectedHead?:PaperHead):Promise<CurrentPaperPage>{
 signal.throwIfAborted();accountSignal.throwIfAborted();
 if(expectedHead!==undefined&&!validPaperHead(expectedHead))throw new CurrentPaperError(400);
 const all=[...ids];
 if(!all.length||new Set(all).size!==all.length)throw new CurrentPaperError(400);
 for(let i=0;i<all.length;i+=20)if(!validCurrentInput({operation:"current",ids:all.slice(i,i+20)}))throw new CurrentPaperError(400);
 const keys=new Set<string>(),records:PaperRecord[]=[];
 let head=expectedHead&&{...expectedHead};
 for(let i=0;i<all.length;i+=20){
  const batch=all.slice(i,i+20);
  const value=await request({operation:"current",ids:batch,...(head?{expectedHead:head}:{})},signal);
  if(!validCurrentPage(value,batch))throw new CurrentPaperError(503);
  if(head&&!samePaperHead(head,value.head))throw new CurrentPaperError(409);
  head??=value.head;
  for(const row of value.records){
   if(row.need.holding!==undefined&&row.need.holding?.access!=="public")throw new CurrentPaperError(403);
   if(keys.has(row.dsKey))throw new CurrentPaperError(409);
   keys.add(row.dsKey);records.push(row);
  }
 }
 signal.throwIfAborted();accountSignal.throwIfAborted();
 if(!head)throw new CurrentPaperError(503);
 return {head,records};
}

async function child<T>(input:Exclude<CurrentPaperInput,{operation:"current"}>,signal:AbortSignal,valid:(v:unknown)=>v is T):Promise<CurrentChild<T>>{
 const result=await request(input,signal);
 if(!currentChild(result)||!valid(result.value))throw new CurrentPaperError(503);
 if(result.id!==input.id||result.dsKey!==input.dsKey||!samePaperHead(result.head,input.expectedHead))throw new CurrentPaperError(409);
 signal.throwIfAborted();accountSignal.throwIfAborted();
 return {...result,value:result.value};
}
export function readCurrentQuestions(parent:CurrentPaper,cursor:string,signal:AbortSignal):Promise<CurrentChild<CurrentQuestions>>{
 return child({operation:"questions",id:parent.id,dsKey:parent.dsKey,expectedHead:{...parent.head},cursor},signal,validQuestions);
}
export function readCurrentEvidence(parent:CurrentPaper,signal:AbortSignal):Promise<CurrentChild<PaperDatasetEvidence>>{
 return child({operation:"evidence",id:parent.id,dsKey:parent.dsKey,expectedHead:{...parent.head}},signal,validEvidence);
}
