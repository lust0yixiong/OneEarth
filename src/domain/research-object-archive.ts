import {readAnswerProjection,readAnswerSource} from "./answer-projection";
import type {ResearchObject} from "./research-object";
import type {ResearchRecord} from "./runtime-client";
import {workspaceCollectionRevision} from "./workspace-collection-action";
import {readWorkspaceDiscoveryView,type WorkspaceDiscoveryView} from "./workspace-discovery";
import {comparisonHash,comparisonUUID} from "./comparison-wire";
import {validPaperRecord} from "./paper-record";

/** Read-only index over an already authorized record. Never an input to admission. */
export function archivedResearchObjects(record:ResearchRecord):ResearchObject[]{
 const {id:runId,turnId,result,researchDelivery}=record;
 const projection=readAnswerProjection(record);
 if(!comparisonUUID(runId)||!comparisonUUID(turnId)||!comparisonUUID(record.conversationId)||
    !result?.message||!record.question||(!projection&&(researchDelivery?.schema!==1||!comparisonHash(researchDelivery.version))))return [];
 const origin={runId,turnId},version=projection?.version??researchDelivery!.version;
 const objects:ResearchObject[]=[{ref:{kind:"answer",objectId:runId,version},origin,title:record.question,source:"原研究回答",actions:["read"]}];
 const references=result.answerNotes?.references;
 if(!Array.isArray(references))return objects;
 for(const [citationNumber,target] of new Map(projection?.anchors.map(a=>[a.citationNumber,a.target] as const))){
  const reference=references[citationNumber-1];
  objects.push({origin:{...origin,citationNumber},ref:target,title:reference.title,
   source:reference.kind==="asset"?reference.source:reference.url,actions:["read"]});
 }
 const projected=new Set(projection?.anchors.map(a=>a.citationNumber));
 for(const [index,reference] of references.entries()){
  const citationNumber=index+1;
  if(projected.has(citationNumber))continue;
  if(reference?.kind==="web"&&(reference.catalogueOrigin!==undefined||result.answerReferenceFacts?.some(f=>f?.citationNumber===citationNumber&&f.workspaceWebReceipt))){
   const evidence=readAnswerSource(record,citationNumber);
   if(evidence)objects.push({origin:{...origin,citationNumber},ref:evidence.target,title:reference.title,source:reference.url,actions:["read"]});
   continue;
  }
  if(!Array.isArray(result.answerReferenceFacts))continue;
  const matches=result.answerReferenceFacts.filter(f=>f?.sourceRunId===runId&&f.sourceTurnId===turnId&&f.citationNumber===citationNumber);
  if(matches.length!==1||!reference?.title)continue;
  const fact=matches[0];
  if(!fact.reference||workspaceCollectionRevision(fact.reference)!==workspaceCollectionRevision(reference))continue;
  const source=reference.kind==="asset"?reference.source:reference.kind==="web"?reference.url:undefined;
  if(!source)continue;
  const cited={...origin,citationNumber};
  objects.push({origin:cited,ref:{kind:"citation",objectId:runId+"/"+citationNumber,version:workspaceCollectionRevision([version,cited,fact])},
   title:reference.title,source,actions:["read"]});
  if(reference.kind!=="asset")continue;
  const meta=fact.datasetMetadata;
  if(meta?.id===reference.id&&comparisonHash(meta.contentDigest)&&meta.title&&meta.source){
   objects.push({origin:cited,ref:{kind:"dataset",objectId:meta.id,version:meta.contentDigest},title:meta.title,source:meta.source,actions:["read"]});
  }
  const papers=result.paperRecords;
  if(!Array.isArray(papers))continue;
  const rows=papers.filter(p=>p?.id===reference.id);
  if(rows.length!==1||!validPaperRecord(rows[0])||rows[0].catalogSummary||rows[0].assertionCatalogKind==="metadata-only")continue;
  const paper=rows[0];
  objects.push({origin:cited,ref:{kind:"paper",objectId:paper.id,version:paper.id},title:paper.need.product,source:paper.need.source,actions:["read"]});
 }
 return objects;
}

export function archivedOperationObjects(raw:WorkspaceDiscoveryView):ResearchObject[]{
 const view=readWorkspaceDiscoveryView(raw);
 if(!view?.result||view.status!=="complete")return [];
 const {operationId,result}=view;
 return result.items.map(item=>{
  const origin={operationId,batchId:result.batchId,itemId:item.id};
  return {origin,ref:{kind:item.kind,objectId:item.id,version:workspaceCollectionRevision([origin,view.revision,item])},
   title:item.title,source:item.source,actions:["read"]};
 });
}
