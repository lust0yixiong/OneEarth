import {isDeepStrictEqual} from "node:util";
import type {Request,Response} from "express";
import {workspaceHeader} from "../src/domain/account-session";
import {samePaperHead,validCurrentInput,validEvidence,validQuestions} from "../src/domain/current-paper";
import {literatureDisplay} from "../src/domain/literature-label";
import {doiIdentifier,type PaperRecord} from "../src/domain/paper-record";
import {accountRequest,accountsEnabled,currentArchiveReader} from "./account-ownership";
import {AgUiInputError} from "./ag-ui-input";
import {DiscoveryA2AError,type queryPapers} from "./discovery-a2a-client";
import {currentPaperRecords} from "./runtime-paper-publication";

function reject(status:number):never{
 throw new AgUiInputError("当前资料暂时无法核验。",status);
}
function validateUsages(row:PaperRecord,items:readonly {paperId:string;datasetId:string}[]){
 if(!items.length)return;
 const usages=row.need.tabs.filter(t=>t.kind==="table"&&t.label==="论文用法（本页）");
 if(usages.length!==1||items.some(item=>!usages[0].rows?.some(r=>r[4]===item.paperId&&r[5]===item.datasetId)))reject(503);
}

/** Authority is the current non-spatial catalogue and request principal. No
 * map, browser selection, archive row or requested purpose establishes it. */
export function currentPaperHandler(query:typeof queryPapers){
 return async(req:Request,res:Response)=>{
  res.set("Cache-Control","no-store");
  const close=new AbortController(),stop=()=>close.abort();
  res.once("close",stop);req.once("aborted",stop);
  const signal=AbortSignal.any([close.signal,AbortSignal.timeout(28000)]);
  const authenticated=accountsEnabled(),initial=accountRequest.getStore();
  const account=initial?.principal.accountId,workspace=initial?.principal.workspaceId;
  async function verify(){
   signal.throwIfAborted();
   if(authenticated!==accountsEnabled())reject(403);
   if(authenticated){
    if(!initial?.chatHomeSession)reject(401);
    if(accountRequest.getStore()!==initial||initial.principal.accountId!==account||
       initial.principal.workspaceId!==workspace||workspace!==req.get(workspaceHeader)||!await currentArchiveReader())reject(403);
   }else if(req.get(workspaceHeader)!==undefined)reject(403);
   signal.throwIfAborted();
  }
  try{
   const request=req.body;
   if(!req.is("application/json")||Object.keys(req.query).length||!validCurrentInput(request))reject(400);
   await verify();
   const ids=request.operation==="current"?request.ids:[request.id];
   const first=await currentPaperRecords(ids,signal,request.expectedHead,query);
   const {head,records}=first;
   let reply:unknown=first;
   if(request.operation!=="current"){
    const {operation,id,dsKey}=request;
    const row=records[0];
    if(row.dsKey!==dsKey)reject(409);
    await verify();
    if(operation==="questions"){
     const value=await query({operation,id,cursor:request.cursor,expectedHead:head},signal);
     if(!validQuestions(value))reject(503);
     validateUsages(row,value.items);
     reply={id,dsKey,head,value};
    }else{
     const value=await query({operation,id,expectedHead:head},signal);
     if(!validEvidence(value)||value.datasetDoi!==undefined&&
       (!dsKey.startsWith("doi:")||doiIdentifier(dsKey)!==doiIdentifier(value.datasetDoi)))reject(503);
     validateUsages(row,value.papers);
     reply={id,dsKey,head,value};
    }
   }
   await verify();
   const last=await currentPaperRecords(ids,signal,head,query);
   if(!samePaperHead(head,last.head)||!isDeepStrictEqual(records,last.records))reject(409);
   await verify();
   // Only display fields are localized. Head and dataset identities stay opaque.
   if(request.operation==="current"){
    const display=literatureDisplay(records);
    if(display.some((row,i)=>row.id!==records[i].id||row.dsKey!==records[i].dsKey||row.need.datasetId!==records[i].need.datasetId))reject(503);
    res.json({head,records:display});
   }else res.json(reply);
  }catch(error){
   if(close.signal.aborted||res.destroyed||res.headersSent)return;
   const code=error instanceof AgUiInputError||error instanceof DiscoveryA2AError?error.status:undefined;
   const status=code&&[400,401,403,404,409,410].includes(code)?code:503;
   res.status(status).json({error:status===409||status===410?"资料发布已变化，请重新核验。":"当前资料不可读取或暂时无法核验。"});
  }finally{
   req.off("aborted",stop);res.off("close",stop);
  }
 };
}
