import {useEffect,useMemo,useRef,useState,type RefObject} from "react";
import {parseQuestionRotation,sameQuestionCatalogue,type PublishedHomeQuestion,type QuestionRotationPage} from "../domain/chat-home";
import {sameOriginRequest} from "../domain/same-origin-request";
import {renewChatHomeRotation} from "./use-chat-home";

type Round={
  waiting:PublishedHomeQuestion[];
  versions:Map<string,string>;
  cursors:Set<string>;
  cursor:string|null;
  shown?:PublishedHomeQuestion;
  stopped:boolean;
};

export function useHomeQuestionRotation(first:QuestionRotationPage|undefined,enabled:boolean,card:RefObject<HTMLButtonElement|null>) {
  const round=useMemo<Round|undefined>(()=>first&&{
    waiting:[...first.items],versions:new Map(first.items.map(item=>[item.questionKey,item.questionVersion])),
    cursors:new Set(),cursor:first.nextCursor,stopped:false,
  },[first]);
  const [display,setDisplay]=useState<{round:Round;item:PublishedHomeQuestion}>();
  const lastSeen=useRef<string|undefined>(undefined);
  const recovered=useRef(false);

  useEffect(()=>{
    if(!first||!round||!enabled||!first.total)return;
    const current:Round=round;
    const {revision,total}=first;
    const firstQuestion=first.items[0];
    let active=true;
    let shownAt:number|undefined;
    let request:AbortController|undefined;

    function renew() {
      current.stopped=true;
      void renewChatHomeRotation();
    }
    function fetchNext() {
      const cursor=current.cursor;
      if(cursor===null||request||current.stopped)return;
      const controller=new AbortController();
      request=controller;
      void (async()=>{
        try{
          const response=await sameOriginRequest("/api/chat-home/rotation?"+new URLSearchParams({cursor}),{
            method:"GET",cache:"no-store",credentials:"same-origin",
            signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]),
          });
          if(!active)return;
          if(!response.ok){
            current.stopped=true;
            if((response.status===400||response.status===409)&&!recovered.current){
              recovered.current=true;
              renew();
            }
            return;
          }
          const page=parseQuestionRotation(await response.json());
          if(!active)return;
          const additions=page?.items.filter(item=>!current.versions.has(item.questionKey))??[];
          const received=current.versions.size+additions.length;
          if(!page||page.revision!==revision||page.total!==total||!additions.length||
            !sameQuestionCatalogue(firstQuestion,page.items[0])||
            page.items.some(item=>current.versions.has(item.questionKey)&&current.versions.get(item.questionKey)!==item.questionVersion)||
            received>page.total||(received===page.total)!==(page.nextCursor===null)||
            page.nextCursor===cursor||(page.nextCursor!==null&&current.cursors.has(page.nextCursor))){
            current.stopped=true;
            return;
          }
          current.cursors.add(cursor);
          for(const item of additions)current.versions.set(item.questionKey,item.questionVersion);
          current.waiting.push(...additions);
          current.cursor=page.nextCursor;
          recovered.current=false;
        }catch{
          if(!controller.signal.aborted)current.stopped=true;
        }finally{
          if(request===controller)request=undefined;
        }
      })();
    }

    function showNext() {
      const item=current.waiting.shift();
      if(!item)return;
      current.shown=item;
      shownAt=undefined;
      setDisplay({round:current,item});
    }
    function tick() {
      if(document.visibilityState!=="visible"){shownAt=undefined;return;}
      if(!current.shown){
        // Avoid repeating the prior round's last card, keeping both choices in the queue.
        if(current.waiting[0]?.questionKey===lastSeen.current&&total>1){
          if(current.waiting.length===1&&!current.stopped){
            fetchNext();
            return;
          }
          if(current.waiting.length>1)
            [current.waiting[0],current.waiting[1]]=[current.waiting[1],current.waiting[0]];
        }
        showNext();
        return;
      }
      const button=card.current;
      if(!button||button.dataset.questionKey!==current.shown.questionKey){
        shownAt=undefined;
        return;
      }
      const bounds=button.getBoundingClientRect();
      if(bounds.width<=0||bounds.height<=0||bounds.right<=0||bounds.bottom<=0||
        bounds.left>=innerWidth||bounds.top>=innerHeight||getComputedStyle(button).visibility!=="visible"){
        shownAt=undefined;
        return;
      }
      lastSeen.current=current.shown.questionKey;
      if(button.matches(":hover,:focus")){
        shownAt=undefined;
        return;
      }
      if(total===1||current.stopped){
        window.clearInterval(timer);
        return;
      }
      shownAt??=performance.now();
      if(current.waiting.length<=1)fetchNext();
      if(performance.now()-shownAt<5500)return;
      if(current.waiting.length)showNext();
      else if(!current.stopped&&current.cursor===null&&current.versions.size===total)renew();
    }
    const timer=window.setInterval(tick,250);
    tick();
    return ()=>{
      active=false;
      window.clearInterval(timer);
      request?.abort();
    };
  },[first,round,enabled,card]);

  return display?.round===round?display?.item:undefined;
}
