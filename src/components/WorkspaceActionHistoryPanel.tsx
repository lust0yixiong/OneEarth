import {sameOriginRequest} from "../domain/same-origin-request";
import {workspaceDiscoveryAccessHeader} from "../domain/workspace-discovery";
import {useEffect,useState} from "react";
import {saveWorkspaceActionHandle,savedWorkspaceActionHandles,workspaceActionsChanged,type WorkspaceActionHandle} from "../domain/session-storage";
import {catalogueWorkspaceAction,type CatalogueActionView} from "../domain/workspace-action-effect-client";
import {isRangeSubmitting,readWorkspaceResearchOperation,cancelWorkspaceResearchOperation} from "../domain/workspace-research-client";

type ActionRow={handle:WorkspaceActionHandle;status:string;effects?:CatalogueActionView["effects"]};
const runningStatuses=new Set(["submitted","planning","accepted","queued","running","waiting"]);
const isPending=(row:ActionRow)=>runningStatuses.has(row.status) || !!row.effects?.some(effect=>effect.status==="waiting");

export function WorkspaceActionHistoryPanel({conversationId}:{conversationId:string}){
 const [rows,setRows]=useState<ActionRow[]>([]);
 const [cancelling,setCancelling]=useState<string>(),[notice,setNotice]=useState("");
 const [expanded,setExpanded]=useState(false),[revision,refresh]=useState(0);
 useEffect(()=>{
  const changed=(event:Event)=>{if((event as CustomEvent).detail?.conversationId===conversationId)refresh(x=>x+1);};
  window.addEventListener(workspaceActionsChanged,changed);return()=>window.removeEventListener(workspaceActionsChanged,changed);
 },[conversationId]);
 useEffect(()=>{
  let controller:AbortController|undefined;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let cache=new Map<string,ActionRow>();
  const stop=()=>{
   clearTimeout(timer);
   controller?.abort();
   controller=undefined;
  };
  const read=async(refreshAll=false)=>{
   if(document.visibilityState!=="visible" || controller)return;
   const request=new AbortController();
   controller=request;
   try{
    const handles=await savedWorkspaceActionHandles(conversationId).catch(()=>[]);
    if(request.signal.aborted)return;
    const next=await Promise.all(handles.map(async (handle):Promise<ActionRow>=>{
     const prior=cache.get(handle.actionId);
     if(isRangeSubmitting(handle.actionId))return {handle,status:handle.status};
     if(!refreshAll && prior && !isPending(prior))return prior;
     if(handle.capability==="present_catalogue"){
      const saved=await catalogueWorkspaceAction(conversationId,handle.actionId,handle.accessKey,undefined,request.signal).catch(()=>undefined);
      return saved ? {handle,status:saved.status==="unconfirmed"?"unconfirmed":saved.operationStatus,effects:saved.effects}
       : prior ?? {handle,status:handle.status};
     }
     const saved=await readWorkspaceResearchOperation(conversationId,handle.actionId,handle.accessKey,request.signal).catch(()=>undefined);
     return saved ? {handle,status:saved.status==="rejected"&&saved.code==="WORKSPACE_OPERATION_CANCELLED"?"cancelled":saved.status}
      : prior ?? {handle,status:handle.status};
    }));
    if(request.signal.aborted)return;
    cache=new Map(next.map(row=>[row.handle.actionId,row]));
    setRows(previous=>!previous.length && !next.length ? previous : next);
    if(next.some(isPending))timer=setTimeout(()=>void read(),1500);
   }finally{if(controller===request)controller=undefined;}
  };
  const onVisibility=()=>{
   if(document.visibilityState==="visible")void read(true);
   else stop();
  };
  document.addEventListener("visibilitychange",onVisibility);
  void read(true);
  return()=>{document.removeEventListener("visibilitychange",onVisibility);stop();};
 },[conversationId,revision,expanded]);
 if(!rows.length)return null;
 const label=(status:string)=>({unconfirmed:"操作已结束，应用事实尚未确认",submitted:"受理结果待核对",accepted:"已受理，等待执行",queued:"已受理，等待原页面",running:"正在处理",complete:"操作已完成",applied:"业务已生效",rejected:"未能生效",failed:"操作失败",cancelled:"已取消"}[status]??status);
 return <section className="workspace-discovery" aria-label="本会话工作台操作">
  <button className="activity-link" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?"收起工作台操作":"查看工作台操作"}</button>
  <div hidden={!expanded}>{rows.map(({handle,status,effects})=><details key={handle.actionId} data-workspace-action={handle.actionId}>
   <summary>{handle.capability==="present_catalogue"?"呈现原目录":handle.capability==="adopt_research_range"?"采用研究范围":"清除研究范围"} · {label(status)}</summary>
   {effects?.map(effect=><div key={effect.effectId} data-operation-id={effect.operationId} data-step-id={effect.stepId}>
    {effect.application&&<p data-application-state={effect.application.state}>已保存的独立应用事实：{effect.application.state==="applied"?"原目标已应用":"原目标未应用"}；实际呈现另行记录。</p>}
    {effect.receiptLate&&<p>迟到的实际呈现事实，仍归原步骤；原取消或终态不变。</p>}
    <p>{effect.receipt?.kind==="catalogue-presentation"?effect.receipt.presentation.items.map(item=>item.datasetId+"："+({rendered:"已呈现",failed:"绘制失败",superseded:"视图变化，未呈现"}[item.state])).join("；"):
      effect.status==="waiting"?"等待原页面实际绘制；重开记录只读，不会重新绘制。":effect.status==="expired"?"原页面绘制等待已过期。":"原步骤已保存。"}</p>
   </div>)}
   {["accepted","queued","running"].includes(status)&&<button disabled={cancelling===handle.actionId} onClick={async()=>{
    setCancelling(handle.actionId);setNotice("");
    try{
      if(handle.capability==="present_catalogue"){
        const response=await sameOriginRequest("/api/workspaces/"+encodeURIComponent(conversationId)+"/actions/"+encodeURIComponent(handle.actionId),{method:"DELETE",headers:{[workspaceDiscoveryAccessHeader]:handle.accessKey},cache:"no-store",redirect:"error"});
        if(!response.ok)throw Error("原目录操作取消结果待核对。");
      }else{
        const saved=await cancelWorkspaceResearchOperation(conversationId,handle.actionId,handle.accessKey);
        await saveWorkspaceActionHandle({...handle,status:saved.status,operationId:saved.operationId,stepId:saved.stepId});
      }
      refresh(x=>x+1);
    }catch(error){setNotice(error instanceof Error?error.message:"取消结果待核对，请重新读取原操作。");}
    finally{setCancelling(undefined);}
   }}>取消原操作</button>}
  </details>)}</div>
  {notice&&<p role="status">{notice}</p>}
 </section>;
}
