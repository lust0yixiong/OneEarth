import {LayerTimeHost} from "../shell/LayerTimeHost";
import {useEffect,useLayoutEffect,useRef,useState,type RefObject,type SetStateAction} from "react";
import {createPortal} from "react-dom";
import {Check,ChevronLeft,ChevronRight,Clock3,MapPin,Paperclip,Quote,X} from "lucide-react";
import {accountKey} from "../domain/account-runtime";
import {coordinates,type HourlySelection} from "../domain/hourly-selection";
import {ages,axisHint,axisOf,day,emptyDraft,grid,hourSelection,inlineText,periods,reading,sites,studyLabel,withText,
  type Axis,type Draft,type Item} from "./composer-state";
import "../styles/composer.css";

export function useComposer(session:string){
  const key=accountKey(session);
  const [drafts,set]=useState(()=>new Map<string,Draft>());
  const draft=drafts.get(key)??emptyDraft();
  function update(change:(value:Draft)=>Draft){
    set(prev=>new Map(prev).set(key,change(prev.get(key)??emptyDraft())));
  }
  function setText(value:SetStateAction<string>){
    update(d=>withText(d,typeof value==="string"?value:value(d.text)));
  }
  const [menu,open]=useState<string>();
  useLayoutEffect(()=>open(undefined),[key]);
  return {key,draft,update,setText,menu:menu===key,toggle:()=>open(v=>v===key?undefined:key),dismiss:()=>open(undefined)};
}
type Controller=ReturnType<typeof useComposer>;

export function ComposerRack({control}:{control:Controller}){
  const {draft:d,update}=control;
  const [expanded,expand]=useState(false);
  const items=d.items.filter(i=>i.ref.placement==="rack");
  if(!items.length&&!d.files.length)return null;
  return <div className="cp-rack" aria-label="本次提问引用">
    {items.slice(0,expanded?undefined:3).map(i=><button key={inlineText(i)} type="button" title={inlineText(i)}
      aria-label={"移除引用 "+i.label} onClick={()=>update(v=>({...v,items:v.items.filter(x=>x!==i)}))}>
      <Quote size={13}/><span>{i.label} {i.detail}</span><X size={13}/></button>)}
    {items.length>3&&<button type="button" onClick={()=>expand(!expanded)}>{expanded?"收起":"+"+(items.length-3)}</button>}
    {d.files.map(f=><details key={f.name}><summary><Paperclip size={13}/>{f.name} · 原文随问题发送</summary>
      <pre>{f.text}</pre><button type="button" onClick={()=>update(v=>({...v,files:[]}))}>移除附件</button></details>)}
  </div>;
}

function locationMatch(raw:string,axis:Axis){
  const value=raw.trim();
  const pair=value.match(/^(-?\d+(?:\.\d+)?)\s*[,， ]\s*(-?\d+(?:\.\d+)?)$/);
  if(axis==="geo"){
    const site=sites.find(([name,x,y])=>pair?x===Number(pair[1])&&y===Number(pair[2]):name===value.replace(/^今/,""));
    return site?{site:String(site[0])}:undefined;
  }
  const cell=pair?grid(Number(pair[1]),Number(pair[2])):value==="长三角框选区"?-1:value==="上海"?grid(121.47,31.23):undefined;
  return cell===undefined?undefined:{cell};
}

export function ComposerControls({control,input,host,hourly,setHourly}:{
  control:Controller;input:RefObject<HTMLTextAreaElement|null>;host:HTMLElement;hourly:HourlySelection|null;
  setHourly:(s:HourlySelection|null)=>void;
}){
  const {draft:d,update,menu,dismiss}=control;
  const [time,showTime]=useState(false),[space,showSpace]=useState(false);
  const [candidates,choose]=useState({geo:"",calendar:""});
  const [notice,tell]=useState("");
  useEffect(()=>{
    if(!notice)return;
    const timer=setTimeout(()=>tell(""),2800);
    return ()=>clearTimeout(timer);
  },[notice]);
  const [dock,anchor]=useState<{bottom:number;top:number;right?:number;width?:number;globe:boolean}>({bottom:0,top:12,globe:false});
  const file=useRef<HTMLInputElement>(null);
  const focusAfterInsert=useRef<{caret?:number} | null>(null);
  useLayoutEffect(()=>{
    const request=focusAfterInsert.current;
    if(!request)return;
    focusAfterInsert.current=null;
    input.current?.focus({preventScroll:true});
    if(request.caret!==undefined)input.current?.setSelectionRange(request.caret,request.caret);
  },[d.items,input]);
  const serial=useRef(0);
  const [preview,inspect]=useState<Draft["files"][number]>();
  useEffect(()=>{if(!menu){inspect(undefined);serial.current++;}},[menu]);
  const axis=axisOf(d),geo=axis==="geo",hint=axisHint(d.text);
  const study=geo?d.geo:d.rain, current=reading(d);
  const candidate=candidates[axis],match=locationMatch(candidate,axis);
  const position=studyLabel({site:study.site,cell:study.cell});
  const period=study.period??(study.day?"9 月 16 日":"");
  const set=(delta:Partial<Draft>)=>update(v=>({...v,...delta,active:true}));
  function closeSpace(){
    showSpace(false);choose({geo:"",calendar:""});
  }
  useLayoutEffect(()=>{
    if(!time&&!space&&!menu)return;
    const shell=host.parentElement!;
    const surface=shell.querySelector(".main-surface");
    const workspace=shell.querySelector(".main-workspace");
    const observer=new ResizeObserver(measure);
    let target:Element|null=null;
    function measure(){
      const map=surface?.querySelector(".earth-view,.hourly-map")??null;
      if(target!==map){
        if(target)observer.unobserve(target);
        target=map;
        if(map)observer.observe(map);
      }
      const box=map?.getBoundingClientRect();
      const visible=!!(map && box && box.width>0 && box.height>0 && getComputedStyle(map).visibility==="visible" &&
        !map.closest("[inert],[hidden]") && !shell.querySelector(":scope > #oe-stage:not([hidden]), :scope > .workbench-preview:not([hidden])"));
      const bottom=Math.max(0,innerHeight-host.getBoundingClientRect().top)+12;
      const globe=visible && !!map?.matches(".earth-view");
      if(visible && box && !menu && time && !space && innerWidth>820 && box.width>=340 && box.height>=150){
        const right=Math.max(12,innerWidth-box.right+12);
        anchor({bottom:Math.max(bottom,innerHeight-box.bottom+10),top:Math.max(12,box.top+8),
          right,width:Math.min(660,box.width-24,innerWidth-right-12),globe});
      }else anchor({bottom,top:12,globe});
    }
    observer.observe(host);
    if(surface)observer.observe(surface);
    const changes=new MutationObserver(measure);
    changes.observe(shell,{attributes:true,attributeFilter:["data-layout","data-overlay","data-paired","data-landing","data-view"],childList:true});
    if(surface)changes.observe(surface,{childList:true});
    if(workspace)changes.observe(workspace,{attributes:true,attributeFilter:["inert"]});
    for(const overlay of shell.querySelectorAll(":scope > #oe-stage,:scope > .workbench-preview"))
      changes.observe(overlay,{attributes:true,attributeFilter:["hidden"]});
    measure();
    window.addEventListener("resize",measure);
    return ()=>{observer.disconnect();changes.disconnect();window.removeEventListener("resize",measure);};
  },[host,time,space,menu]);
  useEffect(()=>()=>{serial.current++;},[]);
  useEffect(()=>{
    if(!time&&!space&&!menu)return;
    function key(e:KeyboardEvent){
      if(e.key!=="Escape"||e.isComposing||e.keyCode===229)return;
      e.preventDefault();e.stopPropagation();
      if(menu)dismiss();else if(space)closeSpace();else showTime(false);
      input.current?.focus({preventScroll:true});
    }
    document.addEventListener("keydown",key,true);
    return ()=>document.removeEventListener("keydown",key,true);
  },[time,space,menu,dismiss,input]);
  // Changes from the hourly chart update the live selection, never a saved reference.
  const previousHourly=useRef(hourly);
  useEffect(()=>{
    const previous=previousHourly.current;
    previousHourly.current=hourly;
    if(!hourly){
      if(previous)update(v=>v.rain.cell!==undefined&&v.rain.day ? {...v,rain:{}} : v);
      return;
    }
    update(v=>({...v,active:true,axis:"calendar",hour:hourly.hour,duration:Math.min(v.duration,24-hourly.hour),
      rain:{cell:hourly.cell,day}}));
  },[hourly?.cell,hourly?.hour]);
  function applyLocation(){
    if(!match)return;
    if(geo)set({geo:{...d.geo,...match}});
    else if(match.cell!==undefined){
      set({rain:{...d.rain,cell:match.cell,...(d.date===day?{day}:{})}});
      if(d.date===day)setHourly(hourSelection(match.cell,d.hour,d.duration));
    }
    closeSpace();
  }
  function seek(hour:number,duration=Math.min(d.duration,24-hour)){
    set({hour,duration});
    if(d.rain.cell!==undefined&&d.rain.day===day&&d.date===day)setHourly(hourSelection(d.rain.cell,hour,duration));
  }
  function cite(item:Item,inline=false){
    const entry:Item={...item,ref:{...item.ref,placement:inline?"inline":"rack"}};
    const token=inlineText(entry),el=input.current;
    if(d.items.length>=24){tell("每次最多引用 24 项。");return;}
    if(d.items.some(x=>x.ref.placement===entry.ref.placement&&inlineText(x)===token)){tell("已引用此项。");return;}
    const start=el?.selectionStart??d.text.length;
    const text=inline?d.text.slice(0,start)+token+d.text.slice(el?.selectionEnd??start):d.text;
    update(v=>{
      const next=withText(v,text);
      return {...next,active:true,items:[...next.items,entry]};
    });
    dismiss();tell("");
    focusAfterInsert.current=inline?{caret:start+token.length}:{};
  }
  async function readFile(f:File){
    const n=++serial.current;
    inspect(undefined);tell("");
    try{
      if(!/\.(txt|md|csv|json)$/i.test(f.name)||!f.size||f.size>3000)throw Error();
      const text=new TextDecoder("utf-8",{fatal:true}).decode(await f.arrayBuffer());
      if(!text.trim()||text.includes("\0"))throw Error();
      if(n===serial.current)inspect({name:f.name,text});
    }catch{if(n===serial.current)tell("请选择不超过 3000 字节的 UTF-8 文本文件。");}
  }
  const options:Item[]=[];
  if(current)options.push(current);
  if(studyLabel(study))options.push({ref:{type:"study",study:structuredClone(study),placement:"rack"},label:studyLabel(study),detail:""});
  const range=periods[d.window];
  const available=ages.filter(a=>a<=range[0]&&a>=range[1]);
  const older=available.filter(a=>a>d.age).at(-1),newer=available.find(a=>a<d.age);
  const placeChoices=geo?sites.map(s=>String(s[0])):["长三角框选区","上海"];
  return <>
    <div className="cp-switches">
      <button type="button" aria-expanded={time} aria-label={"时间 "+period} onClick={()=>{showTime(!time);dismiss();}}>
        <Clock3 size={15}/>{period||"时间"}</button>
      <button type="button" aria-expanded={space} aria-label={"位置 "+position} onClick={()=>{space?closeSpace():showSpace(true);dismiss();}}>
        <MapPin size={15}/>{position||"位置"}</button>
    </div>
    {(time||space||menu)&&createPortal(<div className="cp-float" style={{bottom:dock.bottom,maxHeight:Math.max(70,innerHeight-dock.bottom-dock.top),
      ...(dock.right===undefined?{}:{left:"auto",right:dock.right,width:dock.width,transform:"none"})}}>
      {menu?<section className="cp-menu" aria-label="添加到提问">
        <header>添加到提问<button aria-label="关闭添加" onClick={dismiss}><X size={16}/></button></header>
        <button onClick={()=>file.current?.click()}><Paperclip size={15}/>添加本地文件</button>
        <small>仅 UTF-8 文本，最多 3000 字节。确认后原文随问题发送。</small>
        <input hidden ref={file} type="file" accept=".txt,.md,.csv,.json" onChange={e=>{
          const f=e.target.files?.[0];if(f)void readFile(f);e.target.value="";
        }}/>
        {preview&&<><pre>{preview.text}</pre><button className="cp-apply" onClick={()=>{
          update(v=>({...v,files:[preview]}));inspect(undefined);dismiss();
        }}>{d.files.length?"替换附件":"确认添加"} · {preview.name}</button></>}
        {!options.length&&<small>请先在时间或位置面板应用范围，再引用读数。</small>}
        {options.map(i=><div key={i.label}><strong>{i.label} {i.detail}</strong>
          <div className="cp-row"><button onClick={()=>cite(i)}>引用到下一问</button><button onClick={()=>cite(i,true)}>插入句中</button></div></div>)}
      </section>:<>
      {time&&<section className="cp-time" aria-label="时间轴">
        <header><strong>{geo?"地质年代":"逐时降水 · 北京时间"}</strong>
          <select aria-label="时间体系" value={d.policy} onChange={e=>{
            const policy=e.target.value as Draft["policy"];set({policy,axis:policy==="auto"?(hourly?"calendar":axis):policy});
          }}><option value="auto">自动 · {geo?"地质年代":"年月日"}</option><option value="geo">地质年代</option><option value="calendar">年月日</option></select>
          <button aria-label="关闭时间轴" onClick={()=>showTime(false)}><X size={16}/></button></header>
        {(hint==="ambiguous"||hint&&hint!==axis)&&<small role="status">问题与当前时间体系可能冲突，请核对时间体系。</small>}
        {geo?<><div className="cp-row">
          <select aria-label="浏览年代" value={d.window} onChange={e=>{
            const window=e.target.value,[a,b]=periods[window];
            set({window,age:d.age<=a&&d.age>=b?d.age:ages.find(x=>x<=a&&x>=b)??a});
          }}>{Object.keys(periods).map(p=><option key={p}>{p}</option>)}</select>
          <input aria-label="精确年龄 Ma" type="number" min={0} max={4567} step="any" value={d.age}
            onChange={e=>{if(e.target.validity.valid&&e.target.value)set({age:Number(e.target.value)});}}/> Ma
          <button className="cp-apply" onClick={()=>set({geo:{...d.geo,period:d.window,rangeMa:[...range]}})}>设为研究时段</button>
        </div>
        <div className="cp-row"><button aria-label="更早一帧" disabled={older===undefined} onClick={()=>set({age:older})}><ChevronLeft size={17}/></button>
          <input type="range" aria-label="地质年代帧" min={0} max={available.length-1} value={Math.max(0,available.indexOf(d.age))}
            onChange={e=>set({age:available[+e.target.value]})}/>
          <button aria-label="更晚一帧" disabled={newer===undefined} onClick={()=>set({age:newer})}><ChevronRight size={17}/></button></div>
          {dock.globe&&<small role="status">当前球面为现代底图，未绘制古地理重建</small>}
          <small>{range.join(" – ")} Ma · ZAHIROVIC2022 · {!ages.includes(d.age)?"无重建帧":!d.geo.site?"请应用参考点":"现今地名仅标识参考点"}</small>
        </>:<>
          <div className="cp-row"><input type="date" aria-label="浏览日期" value={d.date} onChange={e=>{if(e.target.value)set({date:e.target.value});}}/>
            {d.date===day?<button className="cp-apply" onClick={()=>{set({rain:{...d.rain,day}});if(d.rain.cell!==undefined)setHourly(hourSelection(d.rain.cell,d.hour,d.duration));}}>设为研究时段</button>:
              <button onClick={()=>set({date:day})}>无覆盖，返回 9 月 16 日</button>}</div>
          {d.date===day&&<div className="cp-row"><button aria-label="上一小时" disabled={!d.hour} onClick={()=>seek(d.hour-1)}><ChevronLeft size={17}/></button>
            <input type="range" aria-label="起始小时" min={0} max={23} value={d.hour} onChange={e=>seek(+e.target.value)}/>
            <button aria-label="下一小时" disabled={d.hour===23} onClick={()=>seek(d.hour+1)}><ChevronRight size={17}/></button>
            <select aria-label="累计时长" value={d.duration} onChange={e=>seek(d.hour,+e.target.value)}>
              {Array.from({length:24-d.hour},(_,i)=><option key={i} value={i+1}>{i+1} 小时</option>)}</select>
          </div>}
          <small>ERA5 · {d.date===day?d.hour+":00–"+(d.hour+d.duration)+":00 · 地表降水，仅覆盖切片区域":"该日期暂无数据"}</small>
        </>}
        <footer>{current&&<button onClick={()=>cite(current)}><Quote size={13}/>{current.label} {current.detail}</button>}
          {period&&<button onClick={()=>{if(geo)set({geo:d.geo.site?{site:d.geo.site}:{}});else{set({rain:d.rain.cell===undefined?{}:{cell:d.rain.cell}});setHourly(null);}}}>移除时间</button>}</footer>
        <LayerTimeHost calendar={!geo} />
      </section>}
      {space&&<section className="cp-space" aria-label="研究位置">
        <header><MapPin size={15}/>研究位置<button aria-label="关闭位置" onClick={closeSpace}><X size={16}/></button></header>
        <input aria-label="地点或经纬度" placeholder="地点或经度，纬度" value={candidate} onChange={e=>choose({...candidates,[axis]:e.target.value})}/>
        <div className="cp-sites">{placeChoices.map(name=><button key={name} aria-pressed={candidate===name} onClick={()=>choose({...candidates,[axis]:name})}>
          {(geo?"今":"")+name}{candidate===name&&<Check size={14}/>}</button>)}</div>
        <small>{match?studyLabel(match):geo?"仅支持七个现今重建参考点":"匹配 0.25° 格点或长三角 99 格点加权均值"}</small>
        <footer>{position&&<><button onClick={()=>cite({ref:{type:"study",placement:"rack",study:geo?{site:study.site}:{cell:study.cell}},label:position,detail:""})}>引用当前位置</button>
          <button onClick={()=>{if(geo)set({geo:d.geo.period?{period:d.geo.period,rangeMa:d.geo.rangeMa}:{}});else{set({rain:d.rain.day?{day}:{}});setHourly(null);}closeSpace();}}>移除位置</button></>}
          <button className="cp-apply" disabled={!match} onClick={applyLocation}>应用位置</button></footer>
      </section>}
      </>}
      {notice&&<div className="cp-notice" role="status">{notice}</div>}
    </div>,host.parentElement??document.body)}
  </>;
}
