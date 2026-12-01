import {cataloguePresentationTarget} from "../domain/catalogue-presentation";
import type {DiscoveryResponse} from "../domain/types";

type Source={operationId:string;accessRunId:string};
export function CatalogueResultCard({source,result,index=0,onPresent}:{source:Source;result:DiscoveryResponse;index?:number;
 onPresent?:(sourceRunId:string,batchId:string,accessRunId:string)=>void}){
 const batch=result.resultBatch,coverage=result.gridCoverage;
 const target=batch&&cataloguePresentationTarget(result,{runId:batch.taskId,conversationId:batch.conversationId,turnId:batch.turnId});
 const total=coverage?.status==="ready"?coverage.count:undefined;
 const listed=batch?.itemIds.length??0,partial=batch?.status==="partial";
 return <details data-catalogue-operation={source.operationId} data-catalogue-batch={batch?.batchId} data-catalogue-completeness={partial?"partial":batch?.status??"unavailable"}>
  <summary>原目录批次 {index+1} · 已列 {listed} 个条目{total!==undefined?" / 权威覆盖 "+total:""}{partial?" · 部分清单":""}</summary>
  <p>{batch?.query}</p>
  <p>{coverage?.status==="ready"?"已核对原权威覆盖范围；目录条目不代表实测观测。":"原覆盖尚未核准，不能请求绘制。"}</p>
  {partial&&<p role="status">这是部分条目清单，尚未展开的来源不代表零覆盖。</p>}
  {!!result.answerNotes?.limitation&&<p className="answer-location-note" style={{whiteSpace:"pre-line"}}>{result.answerNotes.limitation}</p>}
  <ul>{result.hainaRecords?.map(record=><li key={"haina:"+record.id}>{record.name} · 原版本 {record.version||"未取得"}</li>)}
    {result.paperRecords?.map(record=><li key={record.id}>{record.paperTitle||record.need.product} · 原目录记录</li>)}</ul>
  {target&&onPresent&&<button onClick={()=>onPresent(source.operationId,target.batchId,source.accessRunId)}>在球上呈现原批次</button>}
 </details>;
}
