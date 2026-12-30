import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {accountSignal,currentAccount} from "../domain/account-runtime";
import {readChatArchiveAccessKey} from "../domain/session-storage";
import {loadAdvanceHead} from "../domain/advance-client";
import type {AdvanceEditor,AdvanceHead} from "../domain/advance-draft";
import {randomId} from "../domain/id";
import type {ComposerState} from "./composer";
import {observeAdvance,prepareAdvance,type PrepareAdvance} from "./advance-binding";

type Snapshot={identity:symbol;head?:AdvanceHead;until?:number;problem?:string};
export function useVisibleAdvance(conversation:string,draft:ComposerState,parent:string|null,
    scope:number|undefined,active:boolean,visible:boolean,settled:string|undefined){
  const [generation,refresh]=useState(0);
  const [loaded,setLoaded]=useState<Snapshot>();
  const view=useMemo(()=>{
    const owner=currentAccount();
    return owner?{...owner,conversationId:conversation,viewId:randomId()}:undefined;
  },[conversation]);
  const previous=useRef<{viewId:string;version:bigint;scope:number} | undefined>(undefined);
  // A reload can clear the scope and then restore the same values. Old
  // callbacks and loaded heads must stay retired after that transition.
  const identity=useMemo(()=>Symbol(),[view,parent,scope,settled,generation]);
  useEffect(()=>{
    if(!view||!active||scope===undefined||loaded?.identity===identity)return;
    const controller=new AbortController(),signal=AbortSignal.any([accountSignal,controller.signal]);
    // Start the local lifetime before the GET. Server validation is authoritative.
    const until=Date.now()+295000;
    void (async()=>{
      const access=parent?await readChatArchiveAccessKey(parent):undefined;
      signal.throwIfAborted();
      const head=await loadAdvanceHead(conversation,signal,access,parent??undefined);
      signal.throwIfAborted();
      if(head.effectiveParent!==parent||head.scopeRevision!==scope)
        throw Error("其他页面已更新本次研究。请重新打开原研究，核对后再提交。");
      const version=BigInt(head.advanceProof.version),last=previous.current;
      if(last?.viewId===view.viewId && (last.version>version || last.scope>scope))
        throw Error("读取的研究进度早于当前记录，请重新核对。");
      previous.current={viewId:view.viewId,version,scope};
      setLoaded({identity,head,until});
    })().catch(error=>{
      if(!signal.aborted)setLoaded({identity,problem:error instanceof Error?error.message:"无法读取当前研究进度。"});
    });
    return ()=>controller.abort();
  },[view,active,identity,scope,parent,conversation,loaded?.identity]);
  const snapshot=loaded?.identity===identity?loaded:undefined;
  const live=useRef<{editor:AdvanceEditor;identity:symbol}|undefined>(undefined);
  const seen=useRef<ReturnType<typeof observeAdvance>>(undefined);
  const [expired,setExpired]=useState<symbol>();
  useEffect(()=>{
    if(!snapshot?.until)return;
    const timer=setTimeout(()=>setExpired(identity),Math.max(0,snapshot.until-Date.now()));
    const check=()=>{if(snapshot.until!==undefined&&Date.now()>=snapshot.until)setExpired(identity);};
    window.addEventListener?.("focus",check);
    document.addEventListener("visibilitychange",check);
    return ()=>{
      clearTimeout(timer);
      window.removeEventListener?.("focus",check);
      document.removeEventListener("visibilitychange",check);
    };
  },[snapshot,identity]);
  useLayoutEffect(()=>{
    if(!view||scope===undefined||!snapshot?.head){live.current=undefined;seen.current=undefined;return;}
    const editor={view,draft,effectiveParent:parent,scopeRevision:scope,
      pendingWorkspaceToolCallIds:snapshot.head.pendingWorkspaceToolCallIds,now:Date.now()};
    live.current={editor,identity};
    seen.current=visible&&snapshot.until?observeAdvance(editor,snapshot.head,snapshot.until):undefined;
    return ()=>{live.current=undefined;seen.current=undefined;};
  },[visible,view,draft,parent,scope,identity,snapshot]);
  const prepare:PrepareAdvance=run=>{
    const read=()=>{
      accountSignal.throwIfAborted();
      if(!live.current||live.current.identity!==identity)throw Error("研究已切换，请重新核对。");
      return {...live.current.editor,now:Date.now()};
    };
    if(snapshot?.until!==undefined&&Date.now()>=snapshot.until){
      setExpired(identity);
      throw Error("研究进度已过期，请重新读取。");
    }
    if(!seen.current||expired===identity)throw Error("请先读取并核对当前研究进度。");
    return prepareAdvance(seen.current,read,run);
  };
  const error=snapshot?.problem||(snapshot&&expired===identity?"研究进度已过期，请重新读取。":undefined);
  const editor=()=>!accountSignal.aborted&&live.current?.identity===identity&&snapshot?.head&&snapshot.until&&Date.now()<snapshot.until
    ? live.current.editor:undefined;
  return {editor,prepare:view?prepare:undefined,ready:!view||!!(snapshot?.head&&!error),
    problem:view?error:undefined,version:snapshot?.head?.advanceProof.version,
    refresh:()=>{setExpired(undefined);refresh(n=>n+1);},
    invalidate:(problem:string)=>setLoaded(prev=>prev?.identity===identity?{identity,problem}:prev)};
}
