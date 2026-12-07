import {RuntimeOperationRecord} from "./RuntimeOperationRecord";
import {cancelRuntimeRunOperation,currentDiscoveryPreviews,loadRuntimeRunOperationInventory,runtimeOperationActive,type RuntimeRunOperationInventory} from "../domain/runtime-operation-client";
import {useCallback,useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {readChatArchiveAccessKey,chatOperationRunsChanged,savedChatOperationRuns,confirmChatOperationRunAccess,type ChatOperationRunHandle} from "../domain/session-storage";
import {cancelWorkspaceDiscovery} from "../domain/workspace-discovery-client";
import type {WorkspaceDiscoveryReference,WorkspaceDiscoveryView} from "../domain/workspace-discovery";
import {describeRemoteStops} from "../domain/task-lifecycle-client";
import {WorkspaceDiscoveryMaterials} from "./WorkspaceDiscoveryMaterials";

const active=(view:WorkspaceDiscoveryView)=>["queued","running","waiting-input"].includes(view.status);
const labels:Record<WorkspaceDiscoveryView["status"],string>={queued:"等待查找",running:"正在查找","waiting-input":"等待补充条件",complete:"查找完成",failed:"查找失败",cancelled:"查找已取消"};
type Props={conversationId:string;runIds:string[];activeRunIds:string[];liveDiscoverySlots:ReadonlyMap<string,HTMLDivElement>;inlineOnly?:boolean;onReference:(reference:WorkspaceDiscoveryReference,query:string)=>void;onPresent?:(sourceRunId:string,batchId:string,accessRunId:string)=>void;onOpenInterrupt?:(interruptId:string)=>void};

export function LiveDiscoverySlot({runId,onTarget}:{runId:string;onTarget:(runId:string,target:HTMLDivElement|null)=>void}){
  const bind=useCallback((target:HTMLDivElement|null)=>onTarget(runId,target),[runId,onTarget]);
  return <div ref={bind} className="live-discovery-slot"/>;
}

function RunOperations({handle,running,liveSlot,inlineOnly,onReference,onPresent,onOpenInterrupt}:{handle:ChatOperationRunHandle;running:boolean;liveSlot?:HTMLDivElement;inlineOnly:boolean;onReference:Props["onReference"];onPresent:Props["onPresent"];onOpenInterrupt:Props["onOpenInterrupt"]}){
  const [inventory,setInventory]=useState<RuntimeRunOperationInventory>(),[verifiedKey,setVerifiedKey]=useState<string>();
  const [notice,setNotice]=useState("");
  const [version,refresh]=useState(0),[cancelling,setCancelling]=useState<string>();
  useEffect(()=>{setInventory(undefined);setVerifiedKey(undefined);setNotice("");},[handle.runId,handle.conversationId,handle.accessKey]);
  useEffect(()=>{
    const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined,reads=0,failures=0;
    setNotice("");
    const poll=async()=>{
      try{
        const inventory=await loadRuntimeRunOperationInventory(handle.conversationId,handle.runId,handle.accessKey,controller.signal);
        if(controller.signal.aborted)return;
        if(!inventory){setVerifiedKey(undefined);if(running&&++reads<20)timer=setTimeout(poll,1200);return;}
        void confirmChatOperationRunAccess(handle.runId).catch(()=>{});
        failures=0;setNotice("");setInventory(inventory);setVerifiedKey(handle.accessKey);
        if(running||inventory.runtimeOperations.some(runtimeOperationActive)||inventory.operations.some(active)||inventory.operations.some(view=>view.remoteStops?.some(stop=>stop.state!=="confirmed"))&&++reads<20)
          timer=setTimeout(poll,1200);
      }catch{
        if(controller.signal.aborted)return;
        setVerifiedKey(undefined);
        if(++failures<3)timer=setTimeout(poll,1200);else setNotice("暂时无法读取原资料记录。");
      }
    };
    void poll();return()=>{controller.abort();if(timer)clearTimeout(timer);};
  },[handle.runId,handle.conversationId,handle.accessKey,running,version]);
  const previews=running&&liveSlot&&inventory&&verifiedKey===handle.accessKey?currentDiscoveryPreviews(inventory,handle):[];
  const inlinePreview=liveSlot&&previews.length>0?createPortal(<section className="workspace-discovery" aria-label="本轮已返回的候选资料">
    {previews.map(result=><details className="workspace-discovery-record" key={result.operationId} data-live-discovery={result.operationId} data-batch-id={result.batchId}>
      <summary>{result.complete?"候选资料已返回":"部分候选资料已返回"} · {result.items.length} 项</summary>
      <p className="workspace-discovery-query">{result.query}</p>
      <p>可先打开目录入口查看。原件适用性仍待核对。</p>
      <WorkspaceDiscoveryMaterials result={result} liveCandidates/>
    </details>)}
  </section>,liveSlot):null;
  if(inlineOnly)return inlinePreview;
  const views=inventory?.operations??[];
  const runtimeViews=inventory?.runtimeOperations.filter(op=>op.capability!=="find_materials")??[];
  const sourceRuns=new Map(inventory?.runtimeOperations.map(op=>[op.operationId,op.accessRunId]));
  const inlineOperations=new Set(previews.map(result=>result.operationId));
  if(!views.length&&!runtimeViews.length&&!notice)return <p data-run-id={handle.runId}>{running?"正在读取本轮操作记录…":"本轮没有可读的已受理操作记录。"}</p>;
  return <>
  {inlinePreview}
  <details data-run-id={handle.runId}>
    <summary>{handle.query||"本轮资料"} · {views.length+runtimeViews.length} 项操作</summary>
    <button className="activity-link" onClick={()=>refresh(x=>x+1)}>刷新原操作状态</button>
    {notice&&<p role="status">{notice} <button className="activity-link" onClick={()=>refresh(x=>x+1)}>重新读取</button></p>}
    {runtimeViews.map(view=><RuntimeOperationRecord key={view.operationId} view={view} handle={handle} onRefresh={()=>refresh(x=>x+1)} onPresent={onPresent} onOpenInterrupt={onOpenInterrupt}/>)}
    {views.map(view=>{
      const stop=describeRemoteStops(view.remoteStops);
      return <section key={view.operationId} data-operation-id={view.operationId}>
        <p className="workspace-discovery-query">{view.query}</p>
        <div className="workspace-discovery-controls"><span role="status">{view.status==="complete"&&view.result&&!view.result.complete?"查找部分完成":labels[view.status]}</span>
          {active(view)&&<button className="activity-link" disabled={cancelling===view.operationId} onClick={async()=>{
            setCancelling(view.operationId);
            try{
              if(sourceRuns.has(view.operationId))await cancelRuntimeRunOperation(handle.runId,view.operationId,handle.accessKey);
              else await cancelWorkspaceDiscovery(handle.conversationId,{actionId:view.actionId,operationId:view.operationId,accessKey:handle.accessKey});
            }
            catch{setNotice("取消结果待确认，可重新读取原记录。");}
            finally{setCancelling(undefined);refresh(x=>x+1);}
          }}>取消查找</button>}
        </div>
        {stop&&<p role="status" data-remote-stop={stop.state}>{stop.label}</p>}
        {view.result&&<>{inlineOperations.has(view.operationId)?<p>候选入口已在本轮问题下展示。</p>:<WorkspaceDiscoveryMaterials result={view.result}/>}
          {!!view.result.items.length&&!active(view)&&<button className="activity-link" onClick={async()=>{
            const accessRunId=sourceRuns.get(view.operationId)??handle.runId;
            const sourceKey=accessRunId===handle.runId?handle.accessKey:await readChatArchiveAccessKey(accessRunId);
            if(!sourceKey){setNotice("当前浏览器没有原资料来源的访问能力，请从原会话恢复。");return;}
            onReference({operationId:view.operationId,batchId:view.result!.batchId,accessKey:sourceKey},view.query);
          }}>引用到 Chat</button>}
        </>}
      </section>;
    })}
  </details></>;
}

export function ChatRunOperationsPanel({conversationId,runIds,activeRunIds,liveDiscoverySlots,inlineOnly=false,onReference,onPresent,onOpenInterrupt}:Props){
  const [runs,setRuns]=useState<ChatOperationRunHandle[]>([]),[revision,refresh]=useState(0),[expanded,setExpanded]=useState(false);
  const identities=JSON.stringify(runIds);
  useEffect(()=>{
    const changed=(event:Event)=>{if((event as CustomEvent).detail?.conversationId===conversationId)refresh(x=>x+1);};
    window.addEventListener(chatOperationRunsChanged,changed);return()=>window.removeEventListener(chatOperationRunsChanged,changed);
  },[conversationId]);
  useEffect(()=>{
    let disposed=false;
    void savedChatOperationRuns(conversationId,JSON.parse(identities)).then(rows=>{if(!disposed)setRuns(rows);},()=>{if(!disposed)setRuns([]);});
    return()=>{disposed=true;};
  },[conversationId,identities,revision]);
  const operations=(inlineOnly?runs.filter(handle=>activeRunIds.includes(handle.runId)&&liveDiscoverySlots.has(handle.runId)):runs)
    .map(handle=><RunOperations key={handle.runId} handle={handle} running={activeRunIds.includes(handle.runId)} inlineOnly={inlineOnly}
      liveSlot={liveDiscoverySlots.get(handle.runId)} onReference={onReference} onPresent={onPresent} onOpenInterrupt={onOpenInterrupt}/>);
  if(inlineOnly)return <>{operations}</>;
  if(!operations.length)return null;
  return <section className="workspace-discovery" aria-label="本会话操作与资料记录">
    <button className="activity-link" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>{expanded?"收起本会话操作记录":"查看本会话操作记录"}</button>
    <div className="workspace-discovery-record" hidden={!expanded}>
      {operations}
    </div>
  </section>;
}
