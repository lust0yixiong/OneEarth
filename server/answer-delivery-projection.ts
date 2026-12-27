import {projectAnswerPositions,type AnswerPosition} from "../src/domain/answer-projection";
import type {AnswerReference,DiscoveryResponse,WebHit} from "../src/domain/types";
import {readWorkspaceDiscoveryResult,type WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {modelSafeValue} from "./model-context-safety";
import {assertPublicAnswerSafe} from "./public-answer-stream";

/** This is a new public transport projection. The original research archive,
 * authorized source URLs and execution receipts remain unchanged. */
export function publicAgUiResponse(result:DiscoveryResponse):DiscoveryResponse{
 const {runTrace:_trace,conversationEvidence:_readings,conversationAssertionEvidence:_assertions,...response}=result;
 const projected=modelSafeValue(response);
 if(projected.answerNotes){
  const {searches:_tools,webSources:_rawSources,paperTrace:_diagnostic,...notes}=projected.answerNotes;
  const selectedSources=projected.answerReferenceFacts?.flatMap(fact=>fact.savedSource?[fact.savedSource]:[])??[];
  projected.answerNotes={...notes,...(selectedSources.length?{webSources:selectedSources}:{})};
 }
 assertPublicAnswerSafe(JSON.stringify(projected));return projected;
}

function discoveryDisplayText(value:string){
 return value.replace(/\s+/gu," ").replace(/〔(\d+)〕/gu,"［$1］");
}

/** These are saved catalogue/search materials. An excerpt here does not establish
 * that a source page or its original files were read. */
export function workspaceDiscoveryReply(operationId:string,result:WorkspaceDiscoveryResult,reused=false,owner?:{id:string;turnId:string;conversationId:string}){
 const publicResult=readWorkspaceDiscoveryResult(modelSafeValue(result));
 if(!publicResult)throw Error("发现操作缺少有效的原始结果批次。");
 assertPublicAnswerSafe(JSON.stringify(publicResult));
 const references:AnswerReference[]=[],webSources:WebHit[]=[],indexBySource=new Map<string,number>();
 const summary=reused?"以下为你选定的原批次资料。":"本轮已保存发现资料。";
 const positions:AnswerPosition[]=[];
 let offset=summary.length+2;
 const items=publicResult.items.map((item,index)=>{
  let citation="";
  if(item.url){
   const identity=item.catalogue?JSON.stringify([item.kind,item.id]):item.url;
   let referenceIndex=indexBySource.get(identity);
   if(referenceIndex===undefined){
    const referenceType=item.kind==="paper"?"paper":"data";
    references.push({kind:"web",title:item.title,url:item.url,referenceType,
     ...(item.catalogue?{catalogueOrigin:{operationId,batchId:publicResult.batchId,itemId:item.id}}:{})});
    webSources.push({title:item.title,url:item.url,snippet:item.excerpt??"",referenceType,
     ...(item.excerpt?{stage:"search-snippet"}:{})});
    referenceIndex=references.length;
    indexBySource.set(identity,referenceIndex);
   }
   citation="〔"+referenceIndex+"〕";
  }
  const line=(index+1)+". "+discoveryDisplayText(item.title)+"（"+discoveryDisplayText(item.source)+"）"+citation;
  if(citation&&item.catalogue)positions.push({start:offset+line.length-citation.length,end:offset+line.length,citationNumber:Number(citation.slice(1,-1))});
  const text=item.excerpt?line+"\n   "+discoveryDisplayText(item.excerpt):line;
  offset+=text.length+2;
  return text;
 });
 const limitation=publicResult.limitation??(publicResult.complete?"本批次列出发现操作保存的目录资料。原文件或网页的读取情况以对应操作回执为准。":"发现操作仅返回部分资料，未覆盖的内容不能据此判断。");
 const empty=publicResult.complete?"该批次没有返回符合条件的资料。":"该批次暂未返回资料。";
 const message=[summary,items.length?items.join("\n\n"):empty,discoveryDisplayText(limitation)].join("\n\n");
 const reply={message,workspaceDiscovery:{operationId,...publicResult},
  answerNotes:{references,webSources,sources:[],limitation,followUp:"",reviewed:publicResult.items.length,elapsedMs:0,executor:"已保存的发现资料"}};
 const answerProjection=owner&&!reused?projectAnswerPositions({...owner,result:reply},positions):undefined;
 return answerProjection?{...reply,answerProjection}:reply;
}
