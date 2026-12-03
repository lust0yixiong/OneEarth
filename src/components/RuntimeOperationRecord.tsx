import {useState} from "react";
import type {ChatOperationRunHandle} from "../domain/session-storage";
import {cancelRuntimeRunOperation,readRuntimeRunOperation,runtimeOperationActive,type RuntimeOperationView} from "../domain/runtime-operation-client";
import {readCataloguePresentationWrite} from "../domain/catalogue-presentation";
import type {DiscoveryResponse} from "../domain/types";
import {CatalogueResultCard} from "./CatalogueResultCard";
import {ResearchReceiptFacts,researchDiagnosticText} from "./ResearchReceiptFacts";

const labels={navigate_map:"地图导航",set_map_control:"地图控件",workspace_collection:"工作台资料",research_web:"网页取证",read_observation:"读取原观测文件",find_materials:"查找资料",adopt_research_range:"采用研究范围",clear_research_range:"清除研究范围",query_catalogue:"读取原范围目录",present_catalogue:"呈现原目录"};
const states={queued:"已受理，等待执行",running:"正在处理",complete:"操作已完成",failed:"操作失败",cancelled:"操作已取消"};
const stepStates={waiting:"等待回执",received:"已保存回执",expired:"已过期",cancelled:"已取消",failed:"失败"};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const catalogue=(v:unknown):DiscoveryResponse|undefined=>object(v)&&typeof v.message==="string"?v as unknown as DiscoveryResponse:undefined;
const evidenceStages={"search-snippet":"搜索摘要",abstract:"文摘","page-excerpt":"网页节选","pdf-excerpt":"PDF 节选"};
const locatorStates={found:"已取得",partial:"部分取得",not_found:"未找到",unsupported:"无法读取"};
const runStates={running:"正在执行",done:"成功",partial:"部分返回",failed:"失败"};
export function RuntimeOperationRecord({view,handle,onRefresh,onPresent,onOpenInterrupt}:{view:RuntimeOperationView;handle:ChatOperationRunHandle;onRefresh:()=>void;
 onPresent?:(sourceRunId:string,batchId:string,accessRunId:string)=>void;onOpenInterrupt?:(interruptId:string)=>void}){
 const [notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 const receipt=view.receipt;
 const queryResult=receipt?.capability==="query_catalogue"?receipt.result?.catalogue:undefined;
 const retained=queryResult??catalogue(view.result?.catalogue)??view.steps.flatMap(step=>{const result=catalogue(step.receipt?.payload.catalogue);return result?[result]:[];}).at(-1);
 const business=view.result?.businessApplication;
 const navigation=receipt?.capability==="navigate_map"?receipt.result:undefined;
 const control=receipt?.capability==="set_map_control"?receipt.result:undefined;
 const range=receipt&&(receipt.capability==="adopt_research_range"||receipt.capability==="clear_research_range")?receipt.result:undefined;
 const web=receipt?.capability==="research_web"?receipt.result:undefined;
 const source={operationId:view.operationId,accessRunId:view.accessRunId};
 return <section className="workspace-discovery-record" data-runtime-operation={view.operationId} data-capability={view.capability} data-operation-status={view.status}>
  <p><strong>{labels[view.capability]}</strong> · {states[view.status]}</p>
  {view.query&&<p>{view.query}</p>}
  {navigation&&<p>原导航目标：{navigation.resolution?.place??"原请求"} · {navigation.status==="arrived"?"原页面已确认实际到达":navigation.status==="superseded"?"已被后续地图操作替代":navigation.status==="cancelled"?"已取消":navigation.status==="expired"?"原页面回执已过期":"未能确认实际到达"}{navigation.resolution?" · 定位来源："+navigation.resolution.source.name:""}</p>}
  {control?.rendering&&<p>原地图控件：{control.action.valueId} · {control.rendering.state==="rendered"?"已实际绘制":control.rendering.state==="superseded"?"原视图已变化":"未确认实际绘制"}</p>}
  {range&&<p>原业务修订：{range.revision} · {range.range?"原范围已保存":"原范围为空"}</p>}
  {object(business)&&<p>工作台应用：{business.state==="applied"?"已应用原目标":business.state==="not-applied"?"未应用原目标":"应用事实尚未确认"}；实际呈现以原步骤回执为准。</p>}
  {view.capability==="research_web"&&receipt&&<>
   <ResearchReceiptFacts channels={web?.channels} diagnostic={web?.diagnostic} truncated={web?.truncated} webRead={web?.mode==="read"}/>
   {web?.receiptVersion!==1&&<p>历史记录中的检索与读取次数未知。</p>}
   {!!web?.searches.length&&<details><summary>逐次检索与原文读取</summary>
    <ul>{web.searches.map((run,index)=><li key={index} data-web-stage={run.kind} data-web-status={run.status}>
     <strong>{run.engine}</strong> · {run.kind==="source-read"?"原文读取":run.kind==="search"?"搜索":""} {run.status==="running"&&!runtimeOperationActive(view)?"结果未知":runStates[run.status]}
     {run.status==="done"&&run.resultCount!==undefined?" · "+(run.resultCount===0&&run.kind==="search"?"零命中":run.resultCount+(run.kind==="source-read"?" 项已读":" 项线索")):""}
     {run.truncated?" · 已裁剪":""}
     {run.diagnostic&&<small>{researchDiagnosticText(run.diagnostic)}</small>}
     {run.hits.map((hit,item)=><div key={item}>
      <small>{hit.stage?evidenceStages[hit.stage]:"已保存的线索"} · {/^(?:https?):\/\//iu.test(hit.url)
        ?<a href={hit.url} target="_blank" rel="noopener noreferrer">{hit.title}</a>:hit.title}{hit.version?" · "+hit.version:""}</small>
      {hit.locatorResults?.map(locator=><small key={locator.kind+":"+locator.value}>{locator.label??locator.value} · {locatorStates[locator.status]}</small>)}
     </div>)}
    </li>)}</ul>
   </details>}
  </>}
  {retained&&<CatalogueResultCard source={source} result={retained} onPresent={view.status==="complete"?onPresent:undefined}/>}
  <ol>{view.steps.map(step=>{
   const presentation=readCataloguePresentationWrite(step.receipt?.payload.presentation);
   return <li key={step.stepId} data-operation-step={step.stepId} data-step-state={step.state}>
    <span>{step.kind==="human"?"确认目标":step.kind==="browser"?"原页面实际呈现":"原服务查询"} · {stepStates[step.state]}{step.receipt?.late?" · 迟到事实，仍归此原步骤":""}</span>
    {step.application&&<p data-application-state={step.application.state}>独立应用事实：{step.application.state==="applied"?"已应用原目录目标":"未应用原目录目标"}；实际呈现另由回执记录。</p>}
    {step.controlApplication&&<p data-application-state={step.controlApplication.state}>原控件应用：{step.controlApplication.state==="applied"?"已应用":"未应用"}</p>}
    {step.prompt&&<p>{step.prompt.question}</p>}
    {step.interruptId&&step.interruptStatus==="pending"&&onOpenInterrupt&&<button onClick={()=>onOpenInterrupt(step.interruptId!)}>打开原确认卡</button>}
    {presentation&&<ul>{presentation.items.map(item=><li key={item.datasetId} data-catalogue-item={item.datasetId} data-render-state={item.state}>
     {item.datasetId} · 原版本 {item.version} · {item.state==="rendered"?"原目录成员区域已呈现":item.state==="superseded"?"视图已变化，未呈现":"实际呈现失败"}
    </li>)}</ul>}
   </li>;
  })}</ol>
  <button className="activity-link" disabled={busy} onClick={async()=>{
   setBusy(true);try{await readRuntimeRunOperation(handle.conversationId,handle.runId,view.operationId,handle.accessKey);onRefresh();setNotice("");}
   catch{setNotice("暂时无法读取原操作，可稍后刷新。");}finally{setBusy(false);}
  }}>读取原操作事实</button>
  {runtimeOperationActive(view)&&<button className="activity-link" disabled={busy} onClick={async()=>{
   setBusy(true);try{await cancelRuntimeRunOperation(handle.runId,view.operationId,handle.accessKey);onRefresh();setNotice("");}
   catch{setNotice("取消结果待核对，请读取原操作。");}finally{setBusy(false);}
  }}>取消此操作</button>}
  {notice&&<p role="status">{notice}</p>}
 </section>;
}
