import {useCallback,useEffect,useLayoutEffect,useState} from "react";
import type {ResultTask,ResultEvent} from "../domain/result-task";

export type ResultControls={
  id:string; title:string; time:string; location:string;
  bindSlot:(slot:string)=>void; background:boolean;
  playing:boolean; table:boolean;
  chooseLocation:(id:string)=>void;
  play:(active:boolean)=>void;
  showTable:(visible:boolean)=>void;
  pending?:{label:string;options:readonly {id:string;label:string}[]};
  decide:(id:string|null)=>void;
};

function visibleReading(id:string){
  if(document.hidden)return false;
  return Array.from(document.querySelectorAll<HTMLElement>("[data-playback-for]")).some(node=>{
    if(node.dataset.playbackFor!==id || node.closest("[hidden],[inert],[data-covered=true]") || getComputedStyle(node).visibility!=="visible")return false;
    const box=node.getBoundingClientRect();
    const top=Math.max(0,box.top),bottom=Math.min(innerHeight,box.bottom);
    const left=Math.max(0,box.left),right=Math.min(innerWidth,box.right);
    return top<bottom && left<right && [.2,.5,.8].some(y=>
      node.contains(document.elementFromPoint((left+right)/2,top+y*(bottom-top))));
  });
}

export function useResultPlayback<T,L>(state:ResultTask<T>,dispatch:(event:ResultEvent<T,L>)=>void,
  labels:Pick<ResultControls,"id"|"title"|"time"|"location"|"chooseLocation">,activeSlot:string|null=""):ResultControls|undefined{
  const {id}=labels;
  const [slot,bindSlot]=useState("");
  const background=activeSlot===null || (activeSlot!=="" && activeSlot!==slot);
  useLayoutEffect(()=>{
    if(!background)return;
    if(state.playing)dispatch({type:"pause"});
    if(state.pending)dispatch({type:"decide",pending:state.pending,choice:null});
  },[background,state.playing,state.pending,dispatch]);
  const showTable=useCallback((visible:boolean)=>dispatch({type:"table",visible}),[dispatch]);
  const play=useCallback((active:boolean)=>dispatch({type:active?"play":"pause"}),[dispatch]);
  useEffect(()=>{
    if(!state.playing || background)return;
    const check=()=>{if(!visibleReading(id))play(false);};
    check();
    const timer=setInterval(()=>dispatch({type:visibleReading(id)?"tick":"pause"}),1150);
    document.addEventListener("visibilitychange",check);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",check);};
  },[state.playing,id,dispatch,play,background]);
  const {pending,playing,table}=state;
  if(state.selection===null)return;
  return {...labels,bindSlot,background,pending,playing,table,showTable,play,
    decide:choice=>{if(pending)dispatch({type:"decide",pending,choice});}};
}
