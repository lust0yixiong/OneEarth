import {WorkspaceDiscoveryMaterials} from "./WorkspaceDiscoveryMaterials";
import {useEffect,useState} from "react";
import {cancelWorkspaceDiscovery,loadWorkspaceDiscovery,readWorkspaceDiscoveryAdmission,
  saveWorkspaceDiscovery,savedWorkspaceDiscoveries,workspaceDiscoveriesChanged} from "../domain/workspace-discovery-client";
import type {WorkspaceDiscoveryReference,WorkspaceDiscoveryView} from "../domain/workspace-discovery";
import {describeRemoteStops,mergeTaskLifecycle} from "../domain/task-lifecycle-client";

const statusText:Record<WorkspaceDiscoveryView["status"],string>={
  queued:"等待查找",running:"正在查找", "waiting-input":"等待补充条件",complete:"查找完成",failed:"查找失败",cancelled:"查找已取消",
};
const isActive=(view:WorkspaceDiscoveryView)=>view.status==="queued" || view.status==="running" || view.status==="waiting-input";

type Props={
  conversationId:string;
  onReference:(reference:WorkspaceDiscoveryReference,query:string)=>void;
};

export function WorkspaceDiscoveryPanel({conversationId,onReference}:Props){
  const [handles,setHandles]=useState(()=>savedWorkspaceDiscoveries(conversationId));
  useEffect(()=>{
    const refresh=(event:Event)=>{
      if((event as CustomEvent<string>).detail===conversationId)setHandles(savedWorkspaceDiscoveries(conversationId));
    };
    window.addEventListener(workspaceDiscoveriesChanged,refresh);
    return ()=>window.removeEventListener(workspaceDiscoveriesChanged,refresh);
  },[conversationId]);
  const [selected,setSelected]=useState<string>();
  const [view,setView]=useState<WorkspaceDiscoveryView>();
  const [expanded,setExpanded]=useState(true);
  const [cancelNotice,setCancelNotice]=useState("");
  const [readNotice,setReadNotice]=useState("");
  const [cancelling,setCancelling]=useState<string>();
  const [readVersion,requestRead]=useState(0);
  const handle=handles.find(item=>item.actionId===selected) ?? handles[0];
  const current=view?.actionId===handle?.actionId ? view : undefined;

  useEffect(()=>{
    setReadNotice("");
    if(!handle)return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>|undefined;
    let operationId=handle.operationId;
    let missing=0;
    let failures=0;
    let stopReads=0;
    async function poll(){
      if(!handle || controller.signal.aborted)return;
      try {
        const id=operationId ?? await readWorkspaceDiscoveryAdmission(conversationId,handle,controller.signal);
        if(controller.signal.aborted)return;
        if(!id){
          if(++missing<12)timer=setTimeout(poll,1200);
          else setReadNotice("暂时无法确认是否已受理。可以再次读取原操作。");
          return;
        }
        if(!operationId){
          operationId=id;
          // Retaining the original action ID and key is enough to reopen even if this update cannot be saved.
          try {saveWorkspaceDiscovery(conversationId,{...handle,operationId:id});} catch {}
        }
        const next=await loadWorkspaceDiscovery(conversationId,{...handle,operationId:id},controller.signal);
        if(controller.signal.aborted)return;
        failures=0;
        setReadNotice("");
        setView(previous=>{
          if(previous?.operationId!==next.operationId || isActive(previous))return next;
          if(previous.status!=="cancelled" || next.status!=="cancelled" || !next.remoteStops?.length)return previous;
          const facts=mergeTaskLifecycle(previous,{remoteStops:next.remoteStops});
          return facts===previous ? previous : {...previous,remoteStops:facts.remoteStops};
        });
        if(isActive(next))timer=setTimeout(poll,1200);
        else if(next.remoteStops?.some(stop=>stop.state!=="confirmed") && stopReads++<10)timer=setTimeout(poll,5_000);
      } catch {
        if(controller.signal.aborted)return;
        if(++failures<3)timer=setTimeout(poll,1200);
        else setReadNotice("暂时无法读取原查找操作。");
      }
    }
    void poll();
    return ()=>{controller.abort();if(timer!==undefined)clearTimeout(timer);};
  },[conversationId,handle,readVersion]);

  async function cancel(){
    if(!handle || !current || !isActive(current) || cancelling===handle.actionId)return;
    setCancelling(handle.actionId);
    setCancelNotice("");
    try {await cancelWorkspaceDiscovery(conversationId,{...handle,operationId:current.operationId});}
    catch {setCancelNotice("取消结果待确认，正在读取原操作。");}
    finally {setCancelling(undefined);requestRead(version=>version+1);}
  }

  if(!handle)return null;
  const index=handles.findIndex(item=>item.actionId===handle.actionId);
  const result=current?.result;
  const remote=describeRemoteStops(current?.remoteStops);
  return <section className="workspace-discovery" aria-label="查找记录">
    <div className="workspace-discovery-controls">
      <button type="button" className="activity-link" aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>
        {expanded?"收起查找记录":"查看查找记录"}
      </button>
    </div>
    {cancelNotice && <p role="alert">{cancelNotice}</p>}
    {expanded && <div className="workspace-discovery-record" data-operation-id={current?.operationId}>
      {handles.length>1 && <nav aria-label="近期查找记录" className="workspace-discovery-controls">
        <button type="button" className="activity-link" disabled={index>=handles.length-1} onClick={()=>setSelected(handles[index+1]?.actionId)}>较早</button>
        <button type="button" className="activity-link" disabled={index===0} onClick={()=>setSelected(handles[index-1]?.actionId)}>较新</button>
      </nav>}
      {current?.query && <p className="workspace-discovery-query">{current.query}</p>}
      <div className="workspace-discovery-controls">
        <p role="status">{current ? current.status==="complete" && result && !result.complete ? "查找部分完成" : statusText[current.status] :
          readNotice || "正在读取原查找操作…"}</p>
        {current && isActive(current) && <button type="button" className="activity-link" disabled={cancelling===handle.actionId}
          onClick={()=>void cancel()}>{cancelling===handle.actionId?"正在取消…":"取消查找"}</button>}
        {(readNotice || remote && remote.state!=="confirmed") && <button type="button" className="activity-link" onClick={()=>requestRead(version=>version+1)}>重新读取</button>}
      </div>
      {remote && <p role="status" data-remote-stop={remote.state}>{remote.label}</p>}
      {current && readNotice && <p role="alert">{readNotice}</p>}
      {result && <>
        <WorkspaceDiscoveryMaterials result={result}/>
        {!isActive(current) && result.items.length>0 && <button type="button" className="activity-link" onClick={()=>{
          onReference({operationId:current.operationId,batchId:result.batchId,accessKey:handle.accessKey},result.query);
          setExpanded(false);
        }}>引用到 Chat</button>}
      </>}
    </div>}
  </section>;
}
