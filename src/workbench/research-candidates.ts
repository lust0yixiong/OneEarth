import {workspaceIdPattern} from "../domain/workspace-research-state";
import {workspaceCollectionRevision as digest} from "../domain/workspace-collection-action";
import {assessTimeFit,formatTimeFit} from "../domain/spatial-fit";
import {doiResolverUrl} from "../domain/paper-record";
import type {ResearchRecord} from "../domain/runtime-client";
import type {WorkspaceDiscoveryItem} from "../domain/workspace-discovery";
import {readWorkspaceDiscoveryResult} from "../domain/workspace-discovery";
import {accountSignal,canShowSource} from "../domain/account-runtime";
import {serviceEvidence,publicText} from "./evidence-check";
import {candidateResources,candidateTable,type CandidateRow} from "./candidate-table";
import type {ResearchObject} from "./objects/types";
import {sourceHref} from "./materials";

function destination(item:WorkspaceDiscoveryItem){
 const c=item.catalogue;
 const doi=c?.datasetTitle && c.datasetDoi ? doiResolverUrl(c.datasetDoi) : undefined;
 const url=sourceHref(doi || item.url);
 return url && canShowSource(url) ? url : undefined;
}

export function accessSummary(item:WorkspaceDiscoveryItem){
 const c=item.catalogue;
 if(c?.access==="restricted")return "访问受限，需核对申请条件";
 if(c?.datasetDoi)return "关联 DOI 入口，文件待核";
 if(c?.access==="public")return "公开目录，文件待核";
 if(item.kind==="paper")return "论文线索";
 return destination(item)?"发布入口，权限待核":"获取方式未核实";
}

// Preview metadata is deliberately short. A paper's title, publication
// year and source URL never stand in for a product, its period or its DOI.
function datasetObject(row:CandidateRow,item:WorkspaceDiscoveryItem,operationId:string):ResearchObject<"dataset"> {
 const c=item.catalogue!;
 const paper=item.kind==="paper" || c.level==="literature-index";
 const link=row.doi ? sourceHref(doiResolverUrl(row.doi)) : undefined;
 const metadata=[
   {label:"关联 DOI",value:row.doi || "本轮未提供"},
   ...(c.version?[{label:"版本",value:publicText(c.version)}]:[]),
   {label:"时段",value:row.period || "观测时段待核"},
   {label:"区域",value:row.region || "有效覆盖待核"},
   {label:"待核实",value:row.gap || "文件与样本质量"},
   ...(c.license?[{label:"登记许可",value:publicText(c.license)}]:[]),
   ...(c.fileSize?[{label:"登记大小",value:publicText(c.fileSize)}]:[]),
 ].filter(field=>field.value);
 const published=publicText(c.publisher) || publicText(item.source);
 const summary=[paper?"论文使用线索，适用性需结合原件判断。":"来源为目录登记。",
   c.access==="restricted"?"访问受限，需核对申请条件。":""].join("");
 return {
   ref:{kind:"dataset",objectId:row.id,version:row.version},
   origin:{operationId,batchId:row.batchId,itemId:item.id},
   title:row.name,
   source:published,
   content:{status:"ready",payload:{
    summary,metadata,access:accessSummary(item),
    ...(paper?{chapters:{research:[{
      id:"use",title:"论文使用记录",text:publicText(item.title),
      ...(publicText(c.studyVariables)?{fields:[{label:"使用变量",value:publicText(c.studyVariables)}]}:{})
    }]}}:{})
   }},
   ...(link && canShowSource(link)?{actions:[{id:"source",kind:"source",target:link,label:"打开 DOI 入口"}]}:{}),
 };
}

// Do not infer coverage, ownership or usability from a mention in a paper.
// Only archived, attributable result members can become comparison rows.
export function researchCandidates(record?:ResearchRecord) {
 if(!record || !workspaceIdPattern.test(record.conversationId) || accountSignal.aborted || record.result.answerProjectionInvalid || record.result.observationView==="restricted")return [];
 const {batches}=serviceEvidence(record);
 const requested=record.researchRange?.coverageScope?.summary?.filters.utcWindow??undefined;
 return batches.flatMap(batch=>{
   if(!batch.current || batch.receiptVersion!==1 || !batch.items.length)return [];
   const actions=record.result.runtimeActionReceipts?.filter(op=>op.operationId===batch.operationId);
   const action=actions?.[0];
   if(actions?.length!==1 || action?.capability!=="find_materials" || action.status!=="complete" || action.humanResponse)return [];
   const receipt=readWorkspaceDiscoveryResult(action.result);
   if(!receipt || digest(receipt.items)!==digest(batch.items) || receipt.batchId!==batch.batchId || batch.query!==receipt.query)return [];
   const version=digest([record.conversationId,record.id,record.turnId,batch.operationId,action.stepId,receipt]);
   const entries=new Map<string,string>();
   const labels=new Map<string,string>();
   const datasets=new Map<string,ResearchObject<"dataset">>();
   // Preserve only visible identities at their verified receipt offsets.
   // A filtered entry leaves a gap; no provider-wide rank is implied.
   const receiptIds:(string|null)[]=Array(receipt.items.length).fill(null);
   const rows:CandidateRow[]=batch.items.flatMap((item,offset)=>{
     const c=item.catalogue;
     if(!c || (item.kind==="paper" && !c.datasetTitle))return [];
     const id=item.kind+":"+item.id;
     const name=publicText(c.datasetTitle || item.title).replace(/<\/?(?:b|i|em|strong|sub|sup)>/gi,"");
     if(!name)return [];
     const link=destination(item);
     if(link)entries.set(id,link);
     const doi=c.datasetDoi;
     const productVersion=publicText(c.version);
     labels.set(id,[name,doi?"DOI "+doi:undefined,productVersion?"版本 "+productVersion:undefined].filter(Boolean).join(" · "));
     const period=assessTimeFit(c,requested);
     const gaps=[period.status==="outside"?"不符合要求时段":period.status==="partial"?"时段有缺口":!period.windows.length?"观测时段":undefined,
       !c.reportedCoverage || c.level==="literature-index"?"有效覆盖":undefined,!c.license?"许可":undefined,"样本质量"].filter(Boolean);
     const use=c.studyVariables?"论文使用变量 · "+c.studyVariables:c.level==="literature-index"?"有论文使用记录，未验证本任务适用性":c.description?.slice(0,96);
     const coverage=publicText(c.reportedCoverage);
     const registered=coverage && !coverage.includes("未核定")?"登记 · "+coverage:coverage;
     const source=[c.publisher || item.source,c.datasetDoi?"DOI "+c.datasetDoi:null,c.version?"版本 "+c.version:null].filter(Boolean).join(" · ");
     const row:CandidateRow={id,batchId:batch.batchId,version,name,source,doi,type:c.resourceType || (item.kind==="paper"?"论文关联数据":"数据目录"),
       region:registered,period:formatTimeFit(period),reason:use,gap:gaps.join("、"),
       access:[accessSummary(item),c.license,c.fileSize].filter(Boolean).join(" · ")};
     const original=receipt.items[offset];
     if(receipt.receiptVersion===1 && original?.kind===item.kind && original.id===item.id)receiptIds[offset]=id;
     datasets.set(id,datasetObject(row,item,batch.operationId));
     return [row];
   });
   if(!rows.length)return [];
   const input={runId:record.id,turnId:record.turnId,batchId:batch.batchId,version,rows};
   const baseTable=candidateTable(input);
   const resources=candidateResources(input,rows.flatMap(row=>entries.has(row.id)?
     [{id:"source:"+row.id,kind:"source" as const,target:row.id,label:"打开来源"}]:[]));
   // Derive the complete table without mutating the generic projection or its references.
   const table:typeof baseTable=baseTable?.content.status!=="ready"?baseTable:{
     ...baseTable,content:{...baseTable.content,payload:{...baseTable.content.payload,
       rows:baseTable.content.payload.rows.map(item=>{
         const offset=receiptIds.indexOf(item.id);
         return offset>=0&&receiptIds.lastIndexOf(item.id)===offset?{...item,number:offset+1}:item;
       })}},
   };
   const receiptOrder=Object.freeze({version,batchId:batch.batchId,ids:Object.freeze(receiptIds)});
   return table && resources?[{table,resources,entries,labels,rows,datasets,receiptOrder,limitation:batch.limitation,query:batch.query,count:rows.length}]:[];
 });
}

// A draft names the selection without claiming to have downloaded any files.
// IDs remain bound to the immutable source batch, including after sorting.
export function selectedCandidateDraft(labels:ReadonlyMap<string,string>,ids?:readonly string[]) {
  if(!ids?.length || new Set(ids).size!==ids.length || ids.some(id=>!labels.has(id)))return;
  const names=ids.map(id=>labels.get(id)!);
  const prompt="请逐项核对下列候选资料的适用条件、获取方式和仍缺少的依据。\n"+names.map((name,i)=>(i+1)+". "+JSON.stringify(name)).join("\n");
  return prompt.length<=4000?prompt:undefined;
}
