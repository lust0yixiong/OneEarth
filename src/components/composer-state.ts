import {isImeKey} from "../domain/ime-key";
import type {ComposerContext,ComposerReference} from "../domain/composer-context";
import reconstruction from "../domain/slices/reconstruction.json" with {type:"json"};
import {clock,coordinates,initialSelection,place,type HourlySelection} from "../domain/hourly-selection";
import {hourlyResult} from "../domain/hourly-rain";

import {day,periods} from "../domain/composer-context";
export {day,periods};
export const sites=reconstruction.sites;
export const ages=reconstruction.frames.map(f=>f.age).sort((a,b)=>b-a);
export type Axis=ComposerContext["browse"]["axis"];
export type Study=NonNullable<ComposerContext["study"]>;
export type Item={ref:ComposerReference;label:string;detail:string};
export type Draft={
  text:string;policy:ComposerContext["browse"]["policy"];axis:Axis;active:boolean;
  age:number;window:string;date:string;hour:number;duration:number;
  hourlySelection?:HourlySelection;
  independent?:Omit<ComposerContext,"references">;
  geo:Study;calendar:Study;rain:Study;items:Item[];files:{name:string;text:string}[];
};
export function emptyDraft():Draft{
  return {text:"",policy:"auto",axis:"calendar",active:false,age:120,window:"白垩纪",date:"",
    hour:15,duration:1,geo:{},calendar:{},rain:{},items:[],files:[]};
}
export function axisHint(text:string){
  const geo=/\d\s*(?:Ma|Ga|ka)\b|万年前|亿年前|白垩纪|侏罗纪|地质年代|古地理/iu.test(text);
  const date=/\d{4}年|\d{1,2}月\d{1,2}日|\d{4}-\d\d-\d\d|逐时降水/u.test(text);
  return geo&&date?"ambiguous":geo?"geo":date?"calendar":undefined;
}
export function axisOf(d:Draft):Axis{
  const hint=axisHint(d.text);
  return d.policy!=="auto"?d.policy:hint && hint!=="ambiguous"?hint:d.axis;
}
export function grid(lon:number,lat:number){
  if(!(lon>=114&&lon<=126&&lat>=25&&lat<=36))return;
  return Math.round((36-lat)*4)*49+Math.round((lon-114)*4);
}
export function pointAt(site:string,age:number){
  return reconstruction.frames.find(f=>f.age===age)?.points[sites.findIndex(s=>s[0]===site)];
}
export function hourSelection(cell:number,hour:number,duration:number):HourlySelection{
  return {...initialSelection,cell,hour,method:"manual",hours:Array.from({length:duration},(_,i)=>hour+i)};
}
export function studyLabel(s:Study){
  return [s.location,s.date,s.site&&"今"+s.site,s.period,s.cell!==undefined&&(s.cell===-1?"长三角框选区":coordinates(s.cell)),s.day].filter(Boolean).join(" · ");
}
export function studyKey(d:Draft){
  if(axisOf(d)==="geo")return "geo";
  return d.hourlySelection || d.rain.cell!==undefined || d.rain.day ? "rain" : "calendar";
}
export function appliedConditions(d:Draft){
  const study=d[studyKey(d)];
  return {time:study.period??study.day??study.date,space:studyLabel({site:study.site,cell:study.cell,location:study.location})};
}

export function removeCondition(d:Draft,part:"time"|"space"):Draft{
  const key=studyKey(d);
  const study={...d[key]};
  if(part==="time"){
    delete study.period;
    delete study.rangeMa;
    delete study.day;
    delete study.date;
  }else{
    delete study.cell;
    delete study.location;
    delete study.site;
  }
  const next=changeContext(d,{[key]:study});
  if(key==="geo" && d.hourlySelection)return next;
  return {...next,active:Object.keys(study).length>0,hourlySelection:undefined,independent:undefined};
}

export function reading(d:Draft):Item|undefined{
  if(axisOf(d)==="geo"){
    const {site}=d.geo;
    if(!site)return;
    const point=pointAt(site,d.age);
    if(!point)return;
    const [x,y]=point;
    return {ref:{type:"paleo",site,age:d.age,placement:"rack"},label:"今"+site+" · "+d.age+" Ma",
      detail:Math.abs(x).toFixed(4)+"°"+(x<0?"W":"E")+" "+Math.abs(y).toFixed(4)+"°"+(y<0?"S":"N")};
  }
  const {hour,duration,date,rain:{cell}}=d;
  if(cell===undefined || (date && date!==day) || d.rain.day!==day)return;
  const result=hourlyResult(hourSelection(cell,hour,duration));
  return {ref:{type:"hour",cell,hour,duration,placement:"rack"},
    label:(cell===-1?"长三角框选区":place(cell)+" "+coordinates(cell))+" · "+clock(hour)+"–"+clock(hour+duration),
    detail:result.sum+" mm"};
}
export function inlineText(item:Item){
  return "【"+[item.label,item.detail].filter(Boolean).join(" · ")+"】";
}
export function withText(d:Draft,text:string):Draft{
  return {...d,text,items:d.items.filter(i=>i.ref.placement==="rack"||text.includes(inlineText(i)))};
}
function currentContext(d:Draft):Omit<ComposerContext,"references">{
  const axis=axisOf(d),geo=axis==="geo";
  const key=studyKey(d),study=d[key];
  const cursor=geo?d.age:key==="rain"?d.date||day:study.date??"";
  const focus=geo?{ageMa:d.age}:key==="rain" && cursor===day && study.day && study.cell!==undefined?{hour:d.hour,duration:d.duration}:undefined;
  return {browse:{axis,policy:d.policy,window:geo?d.window:String(cursor),cursor},
    ...(Object.keys(study).length?{study}:{}),...(focus?{focus}:{})};
}

// Keep independent choices separate from the cursor that the linked view updates.
export function linkHourly(d:Draft,hourly:HourlySelection):Draft{
  const independent=d.hourlySelection?d.independent:d.active?currentContext(d):undefined;
  return {...d,independent,active:true,hourlySelection:hourly,axis:"calendar",date:d.hourlySelection?d.date:day,hour:hourly.hour,
    duration:hourly.method==="manual" && hourly.hours.length && hourly.hours.every((h,i)=>h===hourly.hour+i)
      ? hourly.hours.length : 1,
    rain:{cell:hourly.cell,day}};
}

export function changeContext(d:Draft,delta:Partial<Draft>):Draft{
  const next={...d,...delta,active:true};
  if(!d.hourlySelection)return next;
  if(axisOf(next)==="geo")return {...next,independent:currentContext(next)};
  if(delta.date!==undefined || delta.policy!==undefined){
    const {browse}=currentContext(next);
    return {...next,independent:{browse}};
  }
  return next;
}

// The wire format requires a browse axis even when only explicit references are sent.
function referenceBrowse(ref:ComposerReference):ComposerContext["browse"]{
  if(ref.type==="paleo")return {axis:"geo",policy:"auto",window:"地球全史",cursor:ref.age};
  if(ref.type==="study" && (ref.study.site || ref.study.period)){
    const window=ref.study.period??"地球全史";
    return {axis:"geo",policy:"auto",window,cursor:periods[window][1]};
  }
  const cursor=ref.type==="study" && (ref.study.location || ref.study.date) ? ref.study.date??"" : day;
  return {axis:"calendar",policy:"auto",window:cursor,cursor};
}

export function snapshot(d:Draft,background=false):ComposerContext|undefined{
  if(!d.active&&!d.items.length)return;
  const references=d.items.map(i=>i.ref);
  let context=!d.active?undefined:background && d.hourlySelection?d.independent:currentContext(d);
  if(context?.browse.cursor==="" && !context.study)context=undefined;
  if(!context){
    if(!references.length)return;
    context={browse:referenceBrowse(references[0])};
  }
  return structuredClone({...context,references});
}
export function question(d:Draft){
  return [d.text,...d.files.map(f=>"附件《"+f.name+"》\n"+f.text)].join("\n\n");
}
export function clearSubmitted(current:Draft,sent:Draft){
  if(current.text!==sent.text)return current;
  return {...current,text:"",items:current.items.filter(i=>!sent.items.includes(i)),files:current.files.filter(f=>!sent.files.includes(f))};
}

export function referenceLabel(ref:ComposerReference){
  if(ref.type==="study")return studyLabel(ref.study);
  const d=emptyDraft();
  const item=ref.type==="paleo"
    ? reading({...d,axis:"geo",geo:{site:ref.site},age:ref.age})
    : reading({...d,rain:{cell:ref.cell,day},hour:ref.hour,duration:ref.duration});
  return item?[item.label,item.detail].join(" · "):"无覆盖";
}

export function plainEnter(event:KeyboardEvent,touch:boolean,composing:boolean){
  return event.key==="Enter"&&!event.shiftKey&&!touch&&!composing&&!isImeKey(event);
}
