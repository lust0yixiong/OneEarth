import {useEffect,useMemo,useState} from "react";
import {cellToLatLng,getResolution,isValidCell} from "h3-js";
import {geoDistance} from "d3-geo";
import {accountSignal,hasAccount} from "../domain/account-runtime";
import {sameOriginRequest} from "../domain/same-origin-request";
import {doiIdentifier,paperId} from "../domain/paper-record";
import type {CoverageHead} from "./coverage";
import type {StudyGroup} from "./ResearchExplorer";
import type {MapCamera} from "./GeoView";
import type {PublishedQuestionAnchor} from "../domain/chat-home";

export type StudyCell={cell:string;topic:string;count:number;dois:number;haina?:number};
type Mode="home"|"grid"|"question"|"match";
type Page={head:{generation:string;revision:string};coverageRevision:string;expiresAt:string;groups:StudyGroup[];total:number;locations?:StudyCell[];leads?:{name:string;version:string}[]};
const empty:StudyGroup[]=[];
const h3=(key:string)=>typeof key==="string"&&/^82[a-f0-9]{13}$/.test(key)&&isValidCell(key)&&getResolution(key)===2;
const count=(v:number)=>Number.isSafeInteger(v)&&v>=0;
const text=(v:string)=>typeof v==="string"&&v.length<=16000;
export function checkedPage(p:Page,head:CoverageHead,mode:Mode,key:string){
 if(!head.current||!head.doiHead||p.head.generation!==head.doiHead.generation||p.head.revision!==head.doiHead.revision||
  p.coverageRevision!==head.revision||!(Date.parse(p.expiresAt)>Date.now())||!count(p.total)||!Array.isArray(p.groups)||
  p.groups.length>Math.min(p.total,mode==="home"?60:mode==="grid"?10:mode==="match"?4:1)||new Set(p.groups.map(g=>g.key)).size!==p.groups.length)return false;
 if(p.leads!==undefined&&(mode!=="grid"||!Array.isArray(p.leads)||p.leads.length>500||
    !p.leads.every(l=>text(l.name)&&text(l.version)&&l.name.trim()&&l.version.trim())))return false;
 if(mode==="home"&&(!Array.isArray(p.locations)||p.locations.length>5882||new Set(p.locations.map(x=>x.cell)).size!==p.locations.length||
   p.locations.some(x=>!h3(x.cell)||!text(x.topic)||!count(x.count)||!count(x.dois)||x.haina!==undefined&&!count(x.haina))))return false;
 return p.groups.every(g=>/^[0-9a-f]{64}$/.test(g.key)&&(mode!=="question"||g.key===key)&&
   (g.fullZh===undefined||text(g.fullZh))&&(g.translationRevision===undefined||text(g.translationRevision))&&
   (g.translationStatus===undefined||["seed","machine","reviewed","pending","unavailable"].includes(g.translationStatus))&&
   (g.canTranslate===undefined||typeof g.canTranslate==="boolean")&&
   [g.title,g.original,g.topic].every(v=>text(v)&&v.trim())&&count(g.total)&&Array.isArray(g.uses)&&g.uses.length>0&&g.uses.length<=g.total&&
   g.uses.every(u=>paperId(u.id)&&h3(u.cell)&&(mode!=="grid"||u.cell===key)&&doiIdentifier(u.doi)===u.doi&&!!u.doi&&
     [u.titleZh,u.paperZh,u.usageZh].every(v=>v===undefined||text(v))&&[u.title,u.usage,u.variables,u.paper].every(text)&&(mode==="home"||u.title&&u.paper)));
}

export function useStudyPage(head:CoverageHead|undefined,mode:Mode,key:string|undefined){
 const [demand,setDemand]=useState(0);
 const [revision,reload]=useState(0);
 const [limit,setLimit]=useState({id:"",offset:0});
 const id=head?.current&&head.doiHead&&!hasAccount()&&!accountSignal.aborted&&key!==undefined?
   JSON.stringify([mode,key,head.revision,head.doiHead.generation,head.doiHead.revision,revision]):"";
 const offset=id===limit.id?limit.offset:0;
 const [snapshot,setSnapshot]=useState<{id:string;offset:number;page?:Page;failed?:boolean}>();
 useEffect(()=>{
  if(!id||!head?.doiHead||key===undefined){setSnapshot(undefined);return;}
  const ctrl=new AbortController(),signal=AbortSignal.any([accountSignal,ctrl.signal,AbortSignal.timeout(42000)]);
  const params=new URLSearchParams({mode,key,offset:String(offset),generation:head.doiHead.generation,revision:head.doiHead.revision,coverageRevision:head.revision});
  let timer:ReturnType<typeof setTimeout>|undefined;
  const clear=()=>{if(!ctrl.signal.aborted)setSnapshot({id,offset,failed:true});};
  accountSignal.addEventListener("abort",clear,{once:true});
  void (async()=>{
   try{
    const post=(action:"match"|"translate")=>sameOriginRequest("/api/research/directory/"+action,{
     method:"POST",signal,cache:"no-store",headers:{"Content-Type":"application/json"},
     body:JSON.stringify({...Object.fromEntries(params),mode:action}),
    });
    const read=()=>sameOriginRequest("/api/research/directory?"+params,{signal,cache:"no-store"});
    if(mode==="match"){await new Promise(resolve=>setTimeout(resolve,240));if(signal.aborted)return;}
    const res=await (mode==="match"?post("match"):read());
    if(!res.ok)throw Error();
    const page:Page=await res.json();
    if(!checkedPage(page,head,mode,key)||signal.aborted||hasAccount())throw Error();
    setSnapshot(old=>{
     if(!offset)return {id,offset,page};
     if(!old?.page||old.id!==id||old.page.total!==page.total||old.page.expiresAt!==page.expiresAt||old.page.groups.length!==offset||
       old.page.groups.some(g=>page.groups.some(x=>x.key===g.key)))return {id,offset,failed:true};
     return {id,offset,page:{...page,groups:[...old.page.groups,...page.groups]}};
    });
    const expire=()=>{const left=Date.parse(page.expiresAt)-Date.now();if(left<=0)clear();else timer=setTimeout(expire,Math.min(left,2147483647));};
    expire();
    if(mode!=="question"||!page.groups[0]||(!page.groups[0].cardPending&&(page.groups[0].fullZh||!page.groups[0].canTranslate)))return;
    const original=page.groups[0];
    const publish=(g:StudyGroup)=>{
     if(ctrl.signal.aborted||hasAccount()||accountSignal.aborted||Date.parse(page.expiresAt)<=Date.now())return;
     setSnapshot(old=>old?.id===id&&old.page?{...old,page:{...old.page,groups:[g]}}:old);
    };
    try{
     if(original.translationStatus!=="pending"){
      await new Promise(resolve=>setTimeout(resolve,demand?50:400));
      if(signal.aborted)return;
      const accepted=await post("translate");
      if(!accepted.ok||(await accepted.json()).key!==key)throw Error();
     }
     if(!original.fullZh&&original.canTranslate)publish({...original,translationStatus:"pending"});
     for(const delay of [1600,2300,3200,4500,5500,6500,7500]){
      await new Promise(resolve=>setTimeout(resolve,delay));
      if(signal.aborted)break;
      const fresh=await read();
      if(!fresh.ok){if([403,404,409,410].includes(fresh.status)){clear();return;}continue;}
      const body:Page=await fresh.json();
      if(!checkedPage(body,head,mode,key)||body.groups[0]?.original!==original.original||body.expiresAt!==page.expiresAt){clear();return;}
      const g=body.groups[0];
      publish(g);
      if((g.fullZh||!g.canTranslate)&&!g.cardPending)return;
     }
     if(!original.fullZh)setSnapshot(old=>old?.id===id&&old.page&&!old.page.groups[0]?.fullZh?
      {...old,page:{...old.page,groups:[{...original,translationStatus:"unavailable"}]}}:old);
    }catch{if(!original.fullZh)publish({...original,translationStatus:"unavailable"});}
   }catch{clear();}
  })();
  return ()=>{ctrl.abort();clearTimeout(timer);accountSignal.removeEventListener("abort",clear);};
 },[id,offset,demand]);
 const result=id&&snapshot?.id===id?snapshot:undefined;
 const page=result?.page;
 const locations=useMemo(()=>page?.locations&&new Map(page.locations.map(x=>[x.cell,x])),[page?.locations]);
 return {translate:()=>setDemand(v=>v+1),leads:page?.leads,groups:page?.groups??empty,locations,total:page?.total??0,failed:!!result?.failed,
   loading:!!id&&(!result||offset!==result.offset),retry:()=>reload(n=>n+1),
   more:page&&mode==="grid"&&page.groups.length<page.total&&offset===result?.offset?()=>setLimit({id,offset:page.groups.length}):undefined};
}

export function studyAnchors(group:StudyGroup){
 const ids=new Map<string,number>(),seen=new Set<string>(),anchors:PublishedQuestionAnchor[]=[];
 for(const row of group.uses){
  if(!ids.has(row.id))ids.set(row.id,ids.size);
  if(seen.has(row.cell))continue;
  const [lat,lon]=cellToLatLng(row.cell);
  anchors.push({point:[lon,lat],kind:"point",group:ids.get(row.id)!});
  seen.add(row.cell);
 }
 return anchors;
}
export function bestNetwork(groups:StudyGroup[],camera:MapCamera,skip:ReadonlySet<string>){
 let best:StudyGroup|undefined,score=0;
 for(const g of groups){
  if(skip.has(g.key))continue;
  const nodes=studyAnchors(g).filter(a=>{const d=geoDistance(camera.center,a.point);return Math.cos(d)>.24&&Math.sin(d)*camera.zoom<.97;});
  for(let i=0;i<nodes.length;i++)for(const b of nodes.slice(i+1)){
   const a=nodes[i];if(a.group===b.group)continue;
   const d=geoDistance(a.point,b.point);if(d<.065||d>2.2)continue;
   const value=Math.min(4,nodes.length)+1-Math.abs(d-.9)+Math.cos(geoDistance(camera.center,a.point));
   if(value>score){best=g;score=value;}
  }
 }
 return best;
}
export function useNetwork(groups:StudyGroup[],enabled:boolean,camera:{current:MapCamera}){
 const [active,setActive]=useState<StudyGroup>();
 useEffect(()=>{
  if(!enabled||!groups.length){setActive(undefined);return;}
  let last=performance.now(),age=0;
  const seen=new Set<string>(),reduce=matchMedia("(prefers-reduced-motion: reduce)");
  let item:StudyGroup|undefined;
  const choose=()=>{
   let next=bestNetwork(groups,camera.current,seen);
   if(!next){seen.clear();next=bestNetwork(groups,camera.current,seen);}
   if(!next)next=groups.find(g=>studyAnchors(g).some(a=>geoDistance(camera.current.center,a.point)<1.26));
   if(next)seen.add(next.key);
   item=next;setActive(next);age=0;
  };
  choose();
  const timer=setInterval(()=>{
   const now=performance.now(),delta=now-last;last=now;
   if(document.hidden||document.querySelector("[data-geo-callout]:is(:focus,:hover),.oe-go-relation[data-hot=true]"))return;
   const visible=document.querySelector("[data-geo-callout]")?.getBoundingClientRect().width;
   if(!visible||!item){if(!item||!studyAnchors(item).some(a=>geoDistance(camera.current.center,a.point)<1.4))choose();return;}
   if(reduce.matches)return;
   age+=Math.min(delta,500);
   if(age>=7500)choose();
  },250);
  return ()=>clearInterval(timer);
 },[groups,enabled,camera]);
 return enabled&&active&&groups.includes(active)?active:undefined;
}
