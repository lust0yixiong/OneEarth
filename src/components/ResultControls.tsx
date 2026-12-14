import {ChevronLeft,ChevronRight,Pause,Play} from "lucide-react";
import type {CSSProperties,ReactNode} from "react";
import type {ResultControls} from "../shell/useResultPlayback";

export function LocationDecision({result,close}:{result:ResultControls;close:()=>void}){
  const pending=result.pending;
  if(!pending)return null;
  function finish(choice:string|null){
    result.decide(choice);
    close();
  }
  return <section className="wb-location-decision" aria-label="确认切换地点">
    <span aria-live="polite">{pending.label}</span>
    {pending.options.map(option=><button type="button" key={option.id} onClick={()=>finish(option.id)}>{option.label}</button>)}
    <button type="button" onClick={()=>finish(null)}>取消</button>
  </section>;
}

export function sliderProgress(index:number,count:number):CSSProperties {
  const fraction=count>1?Math.min(1,Math.max(0,index/(count-1))):0;
  return {"--progress":fraction*100+"%"} as CSSProperties;
}

export function ResultTimeline({result,index,count,seek,unit,children}:{
  result?:ResultControls;index:number;count:number;seek:(index:number)=>void;unit:string;children?:ReactNode;
}){
  if(!count)return null;
  return <div className="cp-row wb-timeline">
    {result&&<button type="button" disabled={result.table||!!result.pending||count<2} aria-pressed={result.playing}
      aria-label={(result.playing?"暂停":"播放")+result.title} title={result.table?"切回图表后播放":result.title}
      onClick={()=>result.play(!result.playing)}>
      {result.playing?<Pause size={15}/>:<Play size={15}/>}
    </button>}
    <button type="button" aria-label={"上一"+unit} disabled={!index} onClick={()=>seek(index-1)}><ChevronLeft size={17}/></button>
    <input type="range" aria-label={"起始"+unit} aria-valuetext={result?.time} min={0} max={count-1}
      style={sliderProgress(index,count)} value={index} onChange={e=>seek(+e.target.value)}/>
    <button type="button" aria-label={"下一"+unit} disabled={index>=count-1} onClick={()=>seek(index+1)}><ChevronRight size={17}/></button>
    {children}
  </div>;
}
