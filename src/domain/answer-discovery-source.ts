import {readWorkspaceDiscoveryBatches,readWorkspaceDiscoveryCitation,type WorkspaceDiscoveryBatch,type WorkspaceDiscoveryCatalogue,type WorkspaceDiscoveryItem} from "./workspace-discovery";
import type {AnswerReference,CitationType,EvidenceDocument,Message} from "./types";
import {hasReadWebExcerpt,numberedAnswerReference,webUrl} from "./web-preview";
import {webMaterial} from "./web-material";
import {literatureText} from "./literature-label";
import type {ResearchRecord} from "./runtime-client";
import {workspaceIdPattern} from "./workspace-research-state";

type CatalogueItem=WorkspaceDiscoveryItem&{catalogue:WorkspaceDiscoveryCatalogue};
export type SavedCatalogueSource={batch:WorkspaceDiscoveryBatch;item:CatalogueItem};

const independentlyFound=(message:Message,number?:number)=>{
  const fact=numberedAnswerReference(message,number);
  return !!(fact?.workspaceWebReceipt||fact?.savedSource);
};

/** New citations name their exact batch and item. Older archives can show the
 * saved item when the title and URL identify a single unambiguous record. */
export function savedDiscoveryCatalogue(
  reference:AnswerReference,message:Message,number?:number,
):SavedCatalogueSource|undefined {
  if(reference.kind!=="web"||independentlyFound(message,number))return;
  const url=webUrl(reference.url);
  if(!url)return;
  const original=number===undefined?undefined:message.answerNotes?.references?.[number-1];
  // The drawer may display a public label in place of an internal source name.
  const selected=original?.kind==="web"&&webUrl(original.url)?.href===url.href&&
    (original.title===reference.title||literatureText(original.title)===reference.title)?original:reference;
  const origin=readWorkspaceDiscoveryCitation(selected.catalogueOrigin);
  if(selected.catalogueOrigin!==undefined&&!origin)return;
  const matches=(candidate:{title:string;url?:string})=>candidate.title===selected.title&&webUrl(candidate.url)?.href===url.href;
  if(!origin){
    if(selected.sourceChannel==="web"||message.answerNotes?.searches?.some(run=>run.hits.some(matches)))return;
    if(!message.answerReferenceFacts?.length&&message.answerNotes?.webSources?.some(hit=>matches(hit)&&hasReadWebExcerpt(hit)))return;
    const citations=message.answerNotes?.references??[];
    const matchingCitations=citations.filter(candidate=>candidate.kind==="web"&&matches(candidate));
    if(number===undefined&&matchingCitations.length!==1)return;
    if(citations.filter((candidate,index)=>candidate.kind==="web"&&matches(candidate)&&
      candidate.sourceChannel!=="web"&&!independentlyFound(message,index+1)).length>1)return;
  }
  const entries=(message.workspaceDiscoveries??[]).flatMap(batch=>{
    if(origin&&(batch.operationId!==origin.operationId||batch.batchId!==origin.batchId))return [];
    return batch.items.flatMap(item=>
      item.catalogue&&item.url&&matches(item)&&(!origin||origin.itemId===item.id)?
        [{batch,item:{...item,url:item.url,catalogue:item.catalogue}}]:[]);
  });
  const [first]=entries;
  return first&&entries.every(({batch,item})=>batch.operationId===first.batch.operationId&&
    batch.batchId===first.batch.batchId&&JSON.stringify(item)===JSON.stringify(first.item))?first:undefined;
}

export function discoveryCatalogueType(item:CatalogueItem):CitationType {
  if(/^earthnano:[a-f0-9]{64}$/u.test(item.id))return "paper";
  const url=webUrl(item.url);
  if(item.kind==="dataset"&&item.url&&item.catalogue.level==="catalogue-metadata"&&webMaterial(item.url)?.label==="海纳数据目录"&&
    item.id==="haina:"+url?.searchParams.get("id"))return "data";
  return "web";
}

export function savedDiscoveryCatalogueDocument({batch,item}:SavedCatalogueSource):EvidenceDocument {
  const type=discoveryCatalogueType(item),catalogue=item.catalogue;
  const label=catalogue.level==="literature-index"?"文献索引":"目录元数据";
  const fields=[
    ["条目编号",item.id],
    ["发现操作",batch.operationId],
    ["资料批次",batch.batchId],
    ["目录版次",catalogue.version??"原回执未记录"],
    ["来源",item.source],
    ...(catalogue.resourceType?[["数据类型",catalogue.resourceType]]:[]),
    ...(catalogue.studyVariables?[["索引记录的变量",catalogue.studyVariables]]:[]),
    ...(catalogue.reportedCoverage?[["目录所报覆盖",catalogue.reportedCoverage]]:[]),
    ...(catalogue.catalogueYears?[["目录登记年份",catalogue.catalogueYears[0]+"—"+(catalogue.catalogueYears[1]??"末年未载")]]:[]),
    ...(type==="data"?[["目录访问标记",catalogue.access==="public"?"公开":catalogue.access==="restricted"?"受限":"原回执未记录"]]:[]),
    ["本轮依据",label+(type==="paper"?" · 未保存论文原文摘录":" · 未读取原数据文件")],
  ];
  const body=catalogue.description??item.excerpt;
  return {id:"saved-discovery-catalogue:"+batch.operationId+":"+batch.batchId+":"+item.id,title:item.title,
    scope:type==="data"?"数据速览 · 本轮海纳目录记录":"本轮"+label,source:item.source,url:item.url,version:catalogue.version,
    tabs:[{kind:"table",label:"原目录记录",columns:["字段","记录值"],rows:fields},
      ...(body?[{kind:"text" as const,label:catalogue.descriptionExcerpt?"目录说明节选":"目录说明",body}]:[])]};
}

/** A catalogue-looking URL can prompt an authorized archive read only. */
export function needsDiscoveryArchive(message:Message|undefined) {
  return !!message&&message.role==="assistant"&&!message.failed&&workspaceIdPattern.test(message.id)&&
    typeof message.replyTo==="string"&&workspaceIdPattern.test(message.replyTo)&&!message.workspaceDiscoveries?.length&&
    message.answerNotes?.references?.some(ref=>ref.kind==="web"&&ref.sourceChannel!=="web"&&
      webMaterial(ref.url)?.label==="海纳数据目录")===true;
}

export function recoverDiscoveryArchive(message:Message,record:ResearchRecord,conversationId:string):Message {
  if(record.id!==message.id||record.conversationId!==conversationId||record.turnId!==message.replyTo||
    record.result.message!==message.text)return message;
  const before=message.answerNotes?.references,after=record.result.answerNotes?.references;
  if(!before||!after||before.length!==after.length||!before.every((ref,index)=>{
    const saved=after[index];
    return ref.title===saved?.title&&(ref.kind==="web"?saved.kind==="web"&&ref.url===saved.url:saved.kind==="asset"&&ref.id===saved.id);
  }))return message;
  const workspaceDiscoveries=readWorkspaceDiscoveryBatches(record.result);
  if(!workspaceDiscoveries.length)return message;
  // The server version supplies the acquisition facts for the exact same cited
  // positions; a browser cache may have dropped them alongside the batches.
  return {...message,workspaceDiscoveries,answerReferenceFacts:record.result.answerReferenceFacts,
    answerNotes:{...message.answerNotes!,references:after,searches:record.result.answerNotes?.searches??message.answerNotes?.searches}};
}
