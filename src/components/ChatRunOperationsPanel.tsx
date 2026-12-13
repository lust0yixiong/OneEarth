import {currentDiscoveryPreviews,loadRuntimeRunOperationInventory,type RuntimeRunOperationInventory} from "../domain/runtime-operation-client";
import {readWorkspaceDiscoveryResult} from "../domain/workspace-discovery";
import {useCallback,useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {chatOperationRunsChanged,savedChatOperationRuns,confirmChatOperationRunAccess,type ChatOperationRunHandle} from "../domain/session-storage";
import {WorkspaceDiscoveryMaterials} from "./WorkspaceDiscoveryMaterials";

type Props={
  conversationId:string;
  runIds:string[];
  activeRunIds:string[];
  liveDiscoverySlots:ReadonlyMap<string,HTMLDivElement>;
};

export function LiveDiscoverySlot({runId,onTarget}:{runId:string;onTarget:(runId:string,target:HTMLDivElement|null)=>void}){
  const bind=useCallback((target:HTMLDivElement|null)=>onTarget(runId,target),[runId,onTarget]);
  return <div ref={bind} className="live-discovery-slot"/>;
}

function materialRows(inventory:RuntimeRunOperationInventory,handle:ChatOperationRunHandle){
  const {runId,turnId,conversationId}=handle;
  if(inventory.runId!==runId||inventory.conversationId!==conversationId)return [];
  const views=new Map(inventory.operations.map(view=>[view.operationId,view]));
  return inventory.runtimeOperations.flatMap(op=>{
    if(op.kind!=="discover-materials"||op.capability!=="find_materials"||
      op.runId!==runId||op.accessRunId!==runId||op.turnId!==turnId||op.conversationId!==conversationId)return [];
    const view=views.get(op.operationId);
    if(!view||view.conversationId!==conversationId||view.status!==op.status||view.query!==op.query)return [];
    const result=view.result;
    if(result&&(result.batchId!==op.operationId||result.query!==view.query))return [];
    // A pending operation may have no result yet. Compare only supplied copies.
    const copies=[op.result?.result,op.receipt?.result];
    let expected=result;
    for(const raw of copies){
      if(raw===undefined)continue;
      const copy=readWorkspaceDiscoveryResult(raw);
      if(!copy||copy.batchId!==op.operationId||copy.query!==view.query)return [];
      if(expected&&(copy.complete!==expected.complete||
        JSON.stringify(copy.items)!==JSON.stringify(expected.items)))return [];
      expected=copy;
    }
    return [view];
  });
}

function materialStatus(view:RuntimeRunOperationInventory["operations"][number]){
  switch(view.status){
    case "queued":return "等待查找";
    case "running":return "正在查找";
    case "waiting-input":return "等待输入";
    case "cancelled":return "查找已取消";
    case "failed":return "查找失败";
    case "complete":return !view.result?"结果待核对":view.result.complete?"查找完成":"查找部分完成";
  }
}

function RunOperations({handle,liveSlot,expanded}:{
  handle:ChatOperationRunHandle;liveSlot?:HTMLDivElement;expanded:boolean;
}){
  const [verified,setVerified]=useState<{accessKey:string;inventory:RuntimeRunOperationInventory}>();
  const [open,setOpen]=useState(false);
  const [revision,refresh]=useState(0);
  const [failed,setFailed]=useState(false);
  const {conversationId,runId,accessKey,turnId}=handle;
  const reading=expanded&&open;
  const live=!!liveSlot;
  useEffect(()=>{
    if(!live&&!reading){setVerified(undefined);return;}
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>|undefined,missing=0,failures=0;
    setFailed(false);
    const poll=async()=>{
      try{
        const inventory=await loadRuntimeRunOperationInventory(conversationId,runId,accessKey,controller.signal);
        if(controller.signal.aborted)return;
        if(!inventory){
          setVerified(undefined);
          setFailed(true);
          if(live&&++missing<20)timer=setTimeout(poll,1200);
          return;
        }
        if(!handle.accessVerified)void confirmChatOperationRunAccess(runId).catch(()=>{});
        failures=0;
        setFailed(false);
        setVerified({accessKey,inventory});
        if(live||materialRows(inventory,handle).some(row=>row.status==="queued"||row.status==="running")){
          timer=setTimeout(poll,1200);
        }
      }catch{
        if(controller.signal.aborted)return;
        setVerified(undefined);
        setFailed(true);
        if(live&&++failures<3)timer=setTimeout(poll,1200);
      }
    };
    void poll();
    return()=>{controller.abort();if(timer)clearTimeout(timer);};
  },[conversationId,runId,accessKey,turnId,live,reading,revision]);
  const inventory=verified?.accessKey===accessKey?verified.inventory:undefined;
  const previews=inventory?currentDiscoveryPreviews(inventory,handle):[];
  const rows=inventory?materialRows(inventory,handle):[];
  return <>
  {liveSlot&&previews.length>0?createPortal(<section className="workspace-discovery" aria-label="本轮已返回的候选资料">
    {previews.map(result=><details className="workspace-discovery-record" key={result.operationId} data-live-discovery={result.operationId} data-batch-id={result.batchId}>
      <summary>{result.complete?"候选资料已返回":"部分候选资料已返回"} · {result.items.length} 项</summary>
      <p className="workspace-discovery-query">{result.query}</p>
      <p>可先打开目录入口查看。原件适用性仍待核对。</p>
      <WorkspaceDiscoveryMaterials result={result} liveCandidates/>
    </details>)}
  </section>,liveSlot):null}
  {expanded&&<details className="workspace-discovery-record" data-run-id={runId} open={open}
    onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary className="workspace-discovery-query">{handle.query}</summary>
    <button className="activity-link" type="button" onClick={()=>refresh(n=>n+1)}>刷新资料状态</button>
    {failed?<p role="status">暂时无法读取，请刷新重试。</p>:!inventory?<p>正在读取…</p>:
      !rows.length?<p>本轮暂无可核对的资料操作。</p>:rows.map(view=>
        <section key={view.operationId} data-operation-id={view.operationId}>
          <p className="workspace-discovery-query">{view.query}</p>
          <span role="status">{materialStatus(view)}</span>
          {view.result&&<WorkspaceDiscoveryMaterials result={view.result}/>}
        </section>)}
  </details>}
  </>;
}

export function ChatRunOperationsPanel({conversationId,runIds,activeRunIds,liveDiscoverySlots}:Props){
  const [runs,setRuns]=useState<ChatOperationRunHandle[]>([]),[revision,refresh]=useState(0);
  const [expanded,setExpanded]=useState(false);
  useEffect(()=>{
    const changed=(event:Event)=>{if((event as CustomEvent).detail?.conversationId===conversationId)refresh(x=>x+1);};
    window.addEventListener(chatOperationRunsChanged,changed);return()=>window.removeEventListener(chatOperationRunsChanged,changed);
  },[conversationId]);
  useEffect(()=>{
    let disposed=false;
    void savedChatOperationRuns(conversationId).then(rows=>{if(!disposed)setRuns(rows);},()=>{if(!disposed)setRuns([]);});
    return()=>{disposed=true;};
  },[conversationId,revision]);
  const visible=new Set(runIds);
  const current=runs.filter(run=>run.conversationId===conversationId&&visible.has(run.runId));
  if(!current.length)return null;
  return <section className="workspace-discovery" aria-label="本会话资料记录">
    <button type="button" className="activity-link" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>
      {expanded?"收起本会话资料记录":"查看本会话资料记录"}
    </button>
    {current.map(handle=><RunOperations key={handle.runId+":"+handle.turnId} handle={handle} expanded={expanded}
      liveSlot={activeRunIds.includes(handle.runId)?liveDiscoverySlots.get(handle.runId):undefined}/>)}
  </section>;
}
