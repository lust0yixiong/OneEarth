import {validLocation} from "../domain/composer-context";
import {useSurface} from "../shell/context";
import {LocationDecision,ResultTimeline,sliderProgress} from "./ResultControls";
import {hourlyPlaces,hourlyAxis} from "../domain/hourly-task";
import {LayerTimeHost} from "../shell/LayerTimeHost";
import {useEffect,useLayoutEffect,useRef,useState,type RefObject,type SetStateAction} from "react";
import type {WorkbenchController} from "./WorkbenchShelf";
import {Check,ChevronLeft,ChevronRight,Clock3,ListChecks,MapPin,Paperclip,Quote,X} from "lucide-react";
import {accountKey} from "../domain/account-runtime";
import {coordinates,methodLabel,place,type HourlySelection} from "../domain/hourly-selection";
import {studyKey,appliedConditions,removeCondition,ages,axisHint,axisOf,changeContext,linkHourly,day,emptyDraft,grid,hourSelection,inlineText,periods,reading,sites,studyLabel,withText,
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
  return {key,draft,update,setText};
}
type Controller=ReturnType<typeof useComposer>;

export function HourlySelectionChip({control}:{control:Controller}){
  const shell=useSurface();
  const {hourly,selection,resultControls}=shell;
  if(!hourly || selection || resultControls?.background)return null;
  return <div className="oe-selection-ref">
    <button title={coordinates(hourly.cell)} onClick={()=>{
      shell.show("");shell.layoutTo("both");
      requestAnimationFrame(()=>document.querySelector(".oe-hour-chart")?.scrollIntoView({block:"center"}));
    }}><MapPin size={14}/>{place(hourly.cell)} · {methodLabel(hourly)}</button>
    <button aria-label="退出逐时降水研究" onClick={()=>{
      shell.show("");shell.setHourly(null);control.update(v=>({...v,rain:{}}));
    }}><X size={14}/></button>
  </div>;
}

export function ComposerRack({control,files=false}:{control:Controller;files?:boolean}){
  const {draft:d,update}=control;
  const [expanded,expand]=useState(false);
  const [readingFile,preview]=useState<Draft["files"][number]>();
  function focusAfterRemoval(button:HTMLButtonElement){
    const adjacent=[button.nextElementSibling,button.previousElementSibling]
      .find(el=>el?.matches(".cp-rack button[aria-label]"));
    const target=adjacent instanceof HTMLButtonElement ? adjacent :
      button.closest(".chat-composer-frame")?.querySelector<HTMLButtonElement>(".cp-plus");
    target?.focus({preventScroll:true});
  }
  if(files){
    const file=d.files[0];
    if(!file)return null;
    const open=readingFile===file;
    return <section className="cp-attachment" aria-label="本次提问附件">
      {!open&&<><Paperclip size={15}/><span>{file.name} · 原文随问题发送</span></>}
      <button type="button" aria-expanded={open} onClick={event=>{
        event.currentTarget.focus({preventScroll:true});
        preview(open?undefined:file);
      }}>{open?"‹ 返回附件":"预览"}</button>
      {open?<pre tabIndex={0} aria-label="附件原文">{file.text}</pre>:
        <button type="button" onClick={event=>{
          focusAfterRemoval(event.currentTarget);
          update(v=>({...v,files:v.files.filter(f=>f!==file)}));
        }}>移除附件</button>}
    </section>;
  }
  const items=d.items.filter(i=>i.ref.placement==="rack");
  if(!items.length)return null;
  return <div className="cp-rack" aria-label="本次提问引用">
    {items.slice(0,expanded?undefined:3).map(i=><button key={inlineText(i)} type="button" title={inlineText(i)}
      aria-label={"移除引用 "+i.label} onClick={e=>{focusAfterRemoval(e.currentTarget);update(v=>({...v,items:v.items.filter(x=>x!==i)}));}}>
      <Quote size={13}/><span>{i.label} {i.detail}</span><X size={13}/></button>)}
    {items.length>3&&<button type="button" onClick={()=>expand(!expanded)}>{expanded?"收起":"+"+(items.length-3)}</button>}
  </div>;
}

function locationMatch(raw:string,axis:Axis,hourly:boolean):Draft["calendar"]|undefined{
  const value=raw.trim();
  const pair=value.match(/^(-?\d+(?:\.\d+)?)\s*[,， ]\s*(-?\d+(?:\.\d+)?)$/);
  if(axis==="geo"){
    const site=sites.find(([name,x,y])=>pair?x===Number(pair[1])&&y===Number(pair[2]):name===value.replace(/^今/,""));
    return site?{site:String(site[0])}:undefined;
  }
  if(!hourly)return validLocation(value)?{location:value}:undefined;
  const cell=pair?grid(Number(pair[1]),Number(pair[2])):hourlyPlaces.get(value);
  return cell===undefined?undefined:{cell};
}

export function ComposerControls({control,input,host,hourly,setHourly,panel}:{
  panel:WorkbenchController;
  control:Controller;input:RefObject<HTMLTextAreaElement|null>;host:HTMLElement;hourly:HourlySelection|null;
  setHourly:(s:HourlySelection|null)=>void;
}){
  const {draft:d,update}=control;
  const shell=useSurface();
  const result=shell?.resultControls;
  const pending=result?.pending;
  const defaultTime=panel.entries.time?.body==null;
  const time=panel.open==="time"&&defaultTime;
  const space=panel.open==="space"&&panel.entries.space?.body==null,menu=panel.open==="add";
  function dismiss(){
    panel.change("close");
    const trigger=panel.back!=="add" && panel.open!=="add"
      ?panel.root.current?.querySelector<HTMLButtonElement>('[data-tool="'+panel.open+'"]'):null;
    (trigger??input.current?.closest("form")?.querySelector<HTMLButtonElement>(".cp-plus"))?.focus({preventScroll:true});
  }
  const [candidates,choose]=useState({geo:"",calendar:""});
  const [notice,tell]=useState("");
  useEffect(()=>{
    if(!notice)return;
    const timer=setTimeout(()=>tell(""),2800);
    return ()=>clearTimeout(timer);
  },[notice]);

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
  const [choosingRef,showReferences]=useState(false);
  useLayoutEffect(()=>{
    if(!menu){inspect(undefined);serial.current++;tell("");}
    if(!menu || result?.background)showReferences(false);
  },[menu,result?.background]);
  const axis=axisOf(d),geo=axis==="geo",hint=axisHint(d.text);
  const study=d[studyKey(d)], current=reading(d);
  const candidate=candidates[axis],match=locationMatch(candidate,axis,!!hourly);
  const {space:position,time:period}=appliedConditions(d);
  function remove(part:"time"|"space"){
    update(v=>removeCondition(v,part));
    if(!geo && hourly)setHourly(null);
    if(part==="space")closeSpace();else dismiss();
    input.current?.closest("form")?.querySelector<HTMLButtonElement>(".cp-plus")?.focus({preventScroll:true});
  }
  const set=(delta:Partial<Draft>)=>update(v=>changeContext(v,delta));
  function closeSpace(){
    dismiss();choose({geo:"",calendar:""});
  }
  useEffect(()=>()=>{serial.current++;},[]);
  // Changes from the hourly chart update the live selection, never a saved reference.
  const previousHourly=useRef(hourly);
  useLayoutEffect(()=>{
    const previous=previousHourly.current;
    previousHourly.current=hourly;
    if(!hourly){
      if(previous)update(v=>{
        if(!v.hourlySelection)return v;
        const rain=v.rain.cell!==undefined&&v.rain.day?{}:v.rain;
        return {...v,hourlySelection:undefined,independent:undefined,rain,
          date:v.calendar.date??"",active:axisOf(v)==="geo" || !!Object.keys(rain).length || !!Object.keys(v.calendar).length};
      });
      return;
    }
    update(v=>linkHourly(v,hourly));
  },[hourly]);
  useLayoutEffect(()=>{
    if(result?.playing && ((defaultTime && (geo || d.date!==day)) || (panel.open && panel.open!=="time")))result.play(false);
  },[geo,d.date,defaultTime,panel.open,result?.playing]);
  function applyLocation(){
    if(!match)return;
    if(geo)set({geo:{...d.geo,...match}});
    else if(!hourly)set({calendar:{...d.calendar,...match}});
    else if(match.cell!==undefined){
      if(result){
        result.chooseLocation(String(match.cell));
        closeSpace();
        return;
      }
      if(d.date===day)setHourly(hourSelection(match.cell,d.hour,d.duration));
    }
    closeSpace();
  }
  function seek(hour:number,duration?:number){
    if(hourly && duration===undefined){
      setHourly({...hourly,hour});
      return;
    }
    duration??=Math.min(d.duration,hourlyAxis.count-hour);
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
  // The shelf precedes its opener in the DOM. Follow explicit menu transitions,
  // never a background result, a draft change or the automatic time panel.
  const step=menu?(preview?"file":choosingRef && options.length?"references":"add"):
    panel.back==="add"?panel.open:null;
  const previousStep=useRef<typeof step>(null);
  useLayoutEffect(()=>{
    const from=previousStep.current;
    previousStep.current=step;
    if(!step || from===step)return;
    const root=panel.root.current;
    if(!root)return;
    const target=step==="add"
      ?root.querySelector<HTMLButtonElement>('[data-add="'+from+'"]')??root.querySelector<HTMLButtonElement>("[data-add]")
      :root.querySelector<HTMLButtonElement>(".wb-back,.cp-review header button,.cp-options > button");
    target?.focus({preventScroll:true});
  },[step,panel.root]);
  const range=periods[d.window];
  const available=ages.filter(a=>a<=range[0]&&a>=range[1]);
  const ageIndex=Math.max(0,available.indexOf(d.age));
  const older=available.filter(a=>a>d.age).at(-1),newer=available.find(a=>a<d.age);
  const placeChoices=geo?sites.map(s=>String(s[0])):hourly?Array.from(hourlyPlaces.keys()):[];
  return <>
    {(time||space||menu)&&<div className="cp-float">
      {menu?<section className="cp-menu" aria-label="添加到提问">
        {preview?<div className="cp-review">
          <header><button type="button" onClick={()=>inspect(undefined)}>‹ 返回添加</button>
            <strong>{preview.name}</strong></header>
          <pre>{preview.text}</pre>
          <div className="cp-row"><small>确认后原文随问题发送</small>
            <button type="button" className="cp-apply" onClick={()=>{
              update(v=>({...v,files:[preview]}));dismiss();
            }}>{d.files.length?"替换附件":"确认添加"}</button>
          </div>
        </div>:choosingRef && !result?.background && options.length?<div className="cp-options">
          <button type="button" onClick={()=>showReferences(false)}>‹ 返回添加</button>
          {options.map(i=><div key={inlineText(i)}>
            <strong>{i.label} {i.detail}</strong>
            <div className="cp-row"><button type="button" onClick={()=>cite(i)}>引用到下一问</button>
              <button type="button" onClick={()=>cite(i,true)}>插入句中</button></div>
          </div>)}
        </div>:<>
          <header>添加到提问<button type="button" aria-label="关闭添加" onClick={dismiss}><X size={16}/></button></header>
          <div className="cp-row">
            {!result?.background&&<>
              <button type="button" data-add="time" onClick={()=>panel.select("time",true)}><Clock3 size={15}/>时间</button>
              <button type="button" data-add="space" onClick={()=>panel.select("space",true)}><MapPin size={15}/>位置</button>
              {panel.entries.stats&&<button type="button" data-add="stats" onClick={()=>panel.select("stats",true)}>统计</button>}
              {!!options.length&&<button type="button" data-add="references" onClick={()=>{serial.current++;tell("");showReferences(true);}}><Quote size={15}/>引用</button>}
            </>}
            <button type="button" data-add="file" onClick={()=>file.current?.click()}><Paperclip size={15}/>添加本地文件</button>
          </div>
          <small>仅 UTF-8 文本，最多 3000 字节。确认后原文随问题发送。</small>
          <input hidden ref={file} type="file" accept=".txt,.md,.csv,.json" onChange={e=>{
            const f=e.target.files?.[0];if(f)void readFile(f);e.target.value="";
          }}/>
        </>}
      </section>:<>
      {time&&<section className="cp-time" aria-label="时间轴">
        <header><strong>{geo?"地质年代":hourly?hourlyAxis.title:"研究日期"}</strong>
          <select aria-label="时间体系" value={d.policy} onChange={e=>{
            const policy=e.target.value as Draft["policy"];set({policy,axis:policy==="auto"?(hourly?"calendar":axis):policy});
          }}><option value="auto">自动 · {geo?"地质年代":"年月日"}</option><option value="geo">地质年代</option><option value="calendar">年月日</option></select>
          <button aria-label="关闭时间轴" onClick={dismiss}><X size={16}/></button></header>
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
          <input type="range" aria-label="地质年代帧" min={0} max={available.length-1} value={ageIndex} aria-valuetext={available.length?available[ageIndex]+" Ma":undefined} style={sliderProgress(ageIndex,available.length)}
            onChange={e=>set({age:available[+e.target.value]})}/>
          <button aria-label="更晚一帧" disabled={newer===undefined} onClick={()=>set({age:newer})}><ChevronRight size={17}/></button></div>
          {host.parentElement?.querySelector(".earth-view")&&<small role="status">当前球面为现代底图，未绘制古地理重建</small>}
          <small>{range.join(" – ")} Ma · ZAHIROVIC2022 · {!ages.includes(d.age)?"无重建帧":!d.geo.site?"请应用参考点":"现今地名仅标识参考点"}</small>
        </>:!hourly?<>
          <div className="cp-row"><input type="date" aria-label="研究日期" value={d.date} onChange={e=>{
            const date=e.target.value;update(v=>({...v,date}));
          }}/>
            <button className="cp-apply" disabled={!d.date} onClick={()=>set({calendar:{...d.calendar,date:d.date}})}>设为研究时段</button>
          </div>
          <small>日期仅作为检索条件，覆盖情况以返回的资料为准。</small>
        </>:<>
          <div className="cp-row"><input type="date" aria-label="浏览日期" value={d.date} onChange={e=>{if(e.target.value)set({date:e.target.value});}}/>
            {d.date===day?<button className="cp-apply" onClick={()=>{set({rain:{...d.rain,day}});}}>设为研究时段</button>:
              <button onClick={()=>set({date:day})}>无覆盖，返回 {hourlyAxis.dayLabel}</button>}</div>
          {d.date===day&&<ResultTimeline result={result} count={hourlyAxis.count} index={d.hour} seek={seek} unit={hourlyAxis.unit}>
            <select aria-label="累计时长" value={d.duration} onChange={e=>seek(d.hour,+e.target.value)}>
              {Array.from({length:hourlyAxis.count-d.hour},(_,i)=><option key={i} value={i+1}>{i+1} {hourlyAxis.unit}</option>)}</select>
          </ResultTimeline>}
          <small>{hourlyAxis.describe(d.date,d.hour,d.duration)}</small>
        </>}
        <footer>{current&&<button onClick={()=>cite(current)}><Quote size={13}/>{current.label} {current.detail}</button>}
          {period&&<button type="button" onClick={()=>remove("time")}>移除时间</button>}</footer>
        <LayerTimeHost calendar={!geo} />
      </section>}
      {space && pending && result && <LocationDecision result={result} close={closeSpace}/>}
      {space&&!pending&&<section className="cp-space" aria-label="研究位置">
        <header><MapPin size={15}/>研究位置<button aria-label="关闭位置" onClick={closeSpace}><X size={16}/></button></header>
        <input aria-label="地点或经纬度" placeholder="地点或经度，纬度" value={candidate} onChange={e=>choose({...candidates,[axis]:e.target.value})}/>
        <div className="cp-sites">{placeChoices.map(name=><button key={name} aria-pressed={candidate===name} onClick={()=>choose({...candidates,[axis]:name})}>
          {(geo?"今":"")+name}{candidate===name&&<Check size={14}/>}</button>)}</div>
        <small>{match?studyLabel(match):geo?"仅支持七个现今重建参考点":hourly?hourlyAxis.spatialHint:"输入地名或经度、纬度作为检索条件"}</small>
        <footer>{position&&<><button onClick={()=>cite({ref:{type:"study",placement:"rack",study:geo?{site:study.site}:study.location?{location:study.location}:{cell:study.cell}},label:position,detail:""})}>引用当前位置</button>
          <button type="button" onClick={()=>remove("space")}>移除位置</button></>}
          <button className="cp-apply" disabled={!match} onClick={applyLocation}>应用位置</button></footer>
      </section>}
      </>}
      {notice&&<div className="cp-notice" role="status">{notice}</div>}
    </div>}
  </>;
}

export function ComposerSources({source}:{source?:{question?:string;count:number;open:()=>void}}){
  return <div className="cp-switches">
    {source && <button type="button" className="composer-sources" title={source.question}
      aria-haspopup="dialog" onClick={event=>{
        event.currentTarget.focus({preventScroll:true});
        source.open();
      }}>
      <span className="composer-sources-icon" aria-hidden="true"><ListChecks size={14}/><Clock3 className="composer-sources-recent" size={8}/></span>
      本轮来源与依据 · <span>{source.count}</span><ChevronRight size={13} aria-hidden="true"/>
    </button>}
  </div>;
}
