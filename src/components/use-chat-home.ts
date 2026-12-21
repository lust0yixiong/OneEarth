import {sameOriginRequest} from "../domain/same-origin-request";
import {useEffect,useSyncExternalStore} from "react";
import {parseChatHomeConfig,parseHomeQuestions,sameQuestionCatalogue,type ChatHomeConfig} from "../domain/chat-home";

let snapshot:{config:ChatHomeConfig|null;loading:boolean;error:string}={config:null,loading:true,error:""};
const listeners=new Set<()=>void>();
const subscribe=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};};
const getSnapshot=()=>snapshot;
const publish=(next:typeof snapshot)=>{snapshot=next;for(const listener of listeners)listener();};
let pending:{request:number;renew:boolean;controller:AbortController;result:Promise<void>}|null=null;
let generation=0,legacyWrites=0;
async function readResponse(response:Response){
  const value=await response.json();
  if(!response.ok)throw Error(value.error || "无法读取首页问题配置。");
  return parseChatHomeConfig(value);
}
function keepExistingRound(config:ChatHomeConfig):ChatHomeConfig {
  const rotation=snapshot.config?.rotation;
  const next=config.rotation;
  if(!rotation||!next||rotation.revision!==next.revision)return config;
  if(rotation.total!==next.total||!sameQuestionCatalogue(rotation.items[0],next.items[0]))
    return {questions:config.questions,revision:config.revision};
  return {...config,rotation};
}
function loadChatHome(renew:boolean){
  if(pending&&(!renew||pending.renew))return pending.result;
  const request=++generation;
  const writesAtStart=legacyWrites;
  pending?.controller.abort();
  const controller=new AbortController();
  const result=Promise.resolve().then(async()=>{
    try{
      if(controller.signal.aborted)return;
      const config=await readResponse(await sameOriginRequest("/api/settings/chat-home",{
        method:"GET",cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]),
      }));
      if(request!==generation)return;
      const current=snapshot.config;
      let next=renew?config:keepExistingRound(config);
      if(renew&&current&&writesAtStart!==legacyWrites){
        next={...next,questions:current.questions,revision:current.revision};
      }
      publish({config:next,loading:false,error:""});
    }catch(error){if(request===generation)publish({...snapshot,loading:false,error:error instanceof Error?error.message:"首页问题读取失败。"});}
    finally{if(pending?.request===request)pending=null;}
  });
  pending={request,renew,controller,result};
  publish({...snapshot,loading:true,error:""});
  return result;
}
export function reloadChatHome(){
  return loadChatHome(false);
}
export function renewChatHomeRotation(){
  return loadChatHome(true);
}
export async function saveChatHome(questions:string[],revision:string){
  const response=await sameOriginRequest("/api/settings/chat-home",{method:"PUT",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({questions:parseHomeQuestions(questions),revision}),signal:AbortSignal.timeout(10000)});
  if(response.status===409)void reloadChatHome();
  const saved=await readResponse(response);
  const rotation=snapshot.config?.rotation;
  // A legacy settings write does not advance the open rotation.
  const config=rotation?{questions:saved.questions,revision:saved.revision,rotation}:saved;
  const renewing=pending?.renew===true;
  legacyWrites++;
  if(!renewing)generation++;
  publish({config,loading:renewing,error:""});
  return config;
}
export function useChatHome(){
  const value=useSyncExternalStore(subscribe,getSnapshot,getSnapshot);
  useEffect(()=>{
    const refresh=()=>{
      // A settings read would start a new server round during focus/visibility changes.
      if(document.visibilityState==="visible"&&!snapshot.config?.rotation)void reloadChatHome();
    };
    refresh();
    window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);
    return ()=>{window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);};
  },[]);
  return value;
}
