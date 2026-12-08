import {currentDiscoveryPreviews,loadRuntimeRunOperationInventory,type RuntimeRunOperationInventory} from "../domain/runtime-operation-client";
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

function RunOperations({handle,liveSlot}:{handle:ChatOperationRunHandle;liveSlot:HTMLDivElement}){
  const [verified,setVerified]=useState<{accessKey:string;inventory:RuntimeRunOperationInventory}>();
  const {conversationId,runId,accessKey}=handle;
  useEffect(()=>{
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>|undefined,missing=0,failures=0;
    const poll=async()=>{
      try{
        const inventory=await loadRuntimeRunOperationInventory(conversationId,runId,accessKey,controller.signal);
        if(controller.signal.aborted)return;
        if(!inventory){
          setVerified(undefined);
          if(++missing<20)timer=setTimeout(poll,1200);
          return;
        }
        void confirmChatOperationRunAccess(runId).catch(()=>{});
        failures=0;
        setVerified({accessKey,inventory});
        timer=setTimeout(poll,1200);
      }catch{
        if(controller.signal.aborted)return;
        setVerified(undefined);
        if(++failures<3)timer=setTimeout(poll,1200);
      }
    };
    void poll();
    return()=>{controller.abort();if(timer)clearTimeout(timer);};
  },[conversationId,runId,accessKey]);
  const previews=verified?.accessKey===accessKey?currentDiscoveryPreviews(verified.inventory,handle):[];
  return previews.length>0?createPortal(<section className="workspace-discovery" aria-label="本轮已返回的候选资料">
    {previews.map(result=><details className="workspace-discovery-record" key={result.operationId} data-live-discovery={result.operationId} data-batch-id={result.batchId}>
      <summary>{result.complete?"候选资料已返回":"部分候选资料已返回"} · {result.items.length} 项</summary>
      <p className="workspace-discovery-query">{result.query}</p>
      <p>可先打开目录入口查看。原件适用性仍待核对。</p>
      <WorkspaceDiscoveryMaterials result={result} liveCandidates/>
    </details>)}
  </section>,liveSlot):null;
}

export function ChatRunOperationsPanel({conversationId,runIds,activeRunIds,liveDiscoverySlots}:Props){
  const [runs,setRuns]=useState<ChatOperationRunHandle[]>([]),[revision,refresh]=useState(0);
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
  return <>{runs.map(handle=>{
    const slot=liveDiscoverySlots.get(handle.runId);
    return slot&&activeRunIds.includes(handle.runId)
      ? <RunOperations key={handle.runId} handle={handle} liveSlot={slot}/>
      : null;
  })}</>;
}
