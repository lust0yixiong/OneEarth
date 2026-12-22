import {useLayoutEffect,useRef,useState,type RefObject} from "react";
import {geoDistance,geoInterpolate} from "d3-geo";
import {cellToLatLng} from "h3-js";
import {historicalCases,historyCells,historySequence,sharedHistorySequence,
  type HistoryId,type HistoryRoute,type HistoryRouteKind,type HistorySelection} from "../domain/desktop-historical-flight";
import type {Coordinate} from "../domain/types";
import type {QuestionAnchorFrame} from "../globe/desktop-question-anchors";

const titlePhrases:Record<HistoryId,readonly string[]>={
  envidat:["一份冠层结构资料，","覆盖瑞士和芬兰两地"],
  soil:["一份冻土土壤资料，","跨西伯利亚多个覆盖格"],
  ellice:["一份岩石化学资料，","跨埃利斯海盆覆盖格"],
  arctic:["同一北冰洋火山岩资料","在两格的记录"],
  "acclip-rq1":["东亚上空的臭氧和一氧化碳如何分布？"],
  "acclip-rq3":["2022 年 7 月 31 日与 8 月 6 日，","东亚低层臭氧和一氧化碳","有何不同？"],
  "tccon-rq2":["东亚柱平均二氧化碳的卫星反演","与地面观测是否一致？"],
  "ameriflux-rq3":["模型能否重现不同生态系统","二氧化碳通量的日变化？"],
  "fluxnet-rq2":["考虑垂直水分胁迫后，","模型能否更好估计森林通量？"],
};
type Node=keyof typeof historyCells;
const kinds:readonly HistoryRouteKind[]=["shared","related","topic"];
const names={shared:"同一资料跨覆盖格",related:"同题不同资料",topic:"当前历史案例"};
const nodes=Object.keys(historyCells) as Node[];
const locations=new Map(nodes.map(key=>{
  const [lat,lon]=cellToLatLng(historyCells[key].cell);
  return [key,[lon,lat] as Coordinate] as const;
}));
const radians=Math.PI/180;
function unit([lon,lat]:Coordinate):[number,number,number]{
  const x=lon*radians,y=lat*radians,c=Math.cos(y);
  return [c*Math.cos(x),c*Math.sin(x),Math.sin(y)];
}
const routeGeometries=new Map<string,Coordinate[]>();
function curve(route:HistoryRoute) {
  const key=route.kind+" "+route.from+" "+route.to;
  const cached=routeGeometries.get(key);
  if(cached)return cached;
  const a=locations.get(route.from)!,b=locations.get(route.to)!;
  const interpolate=geoInterpolate(a,b),[ax,ay,az]=unit(a),[bx,by,bz]=unit(b);
  const normal=[ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx];
  const geometry=Array.from({length:55},(_,i):Coordinate=>{
    if(i===0)return a;if(i===54)return b;
    const t=i/54,bow=(route.kind==="related"?-.23:.21)*4*t*(1-t);
    const [x,y,z]=unit(interpolate(t) as Coordinate);
    const u=x+bow*normal[0],v=y+bow*normal[1],q=z+bow*normal[2];
    return [Math.atan2(v,u)/radians,Math.atan2(q,Math.hypot(u,v))/radians];
  });
  routeGeometries.set(key,geometry);return geometry;
}
const ratio=(value:number)=>Math.max(0,Math.min(1,value));
function at(samples:Coordinate[],t:number):Coordinate {
  const i=ratio(t)*(samples.length-1),j=Math.floor(i);
  const a=samples[j],b=samples[Math.min(j+1,samples.length-1)];
  return [a[0]+(b[0]-a[0])*(i-j),a[1]+(b[1]-a[1])*(i-j)];
}
const px=(p:Coordinate)=>p.map(v=>v.toFixed(1)).join(" ");
function trace(samples:Coordinate[],start:number,end:number){
  if(end<=start)return "";
  const tail=samples.slice(Math.floor(start*(samples.length-1))+1,Math.ceil(end*(samples.length-1)));
  return "M"+[at(samples,start),...tail,at(samples,end)].map(px).join("L");
}

const edgeIdentity=(route:HistoryRoute)=>[historyCells[route.from].cell,historyCells[route.to].cell].sort().join("|");

function nearestStroke(surface:SVGSVGElement,x:number,y:number) {
  let result:SVGPathElement|undefined,nearest=7.5;
  for(const path of surface.querySelectorAll<SVGPathElement>('[data-history-hit][tabindex="0"]')){
    const matrix=path.getScreenCTM();
    if(!matrix)continue;
    const length=path.getTotalLength(), count=Math.max(12,Math.min(180,Math.ceil(length/2)));
    let last:DOMPoint|undefined;
    for(let i=0;i<=count;i++){
      const p=path.getPointAtLength(length*i/count);
      const pt=new DOMPoint(p.x,p.y).matrixTransform(matrix);
      if(last){
        const dx=pt.x-last.x,dy=pt.y-last.y;
        const t=ratio(((x-last.x)*dx+(y-last.y)*dy)/Math.max(.01,dx*dx+dy*dy));
        const gap=Math.hypot(x-last.x-dx*t,y-last.y-dy*t);
        if(gap<nearest){result=path;nearest=gap;}
      }
      last=pt;
    }
  }
  return result;
}
function placeCard(button:HTMLButtonElement, surface:SVGSVGElement,
  subjectPoints:readonly Coordinate[], pathPoints:readonly Coordinate[],width:number,height:number) {
  if(!subjectPoints.length||button.matches(":hover,:focus"))return;
  const frame=surface.getBoundingClientRect(), w=button.offsetWidth,h=button.offsetHeight;
  const minX=Math.min(...subjectPoints.map(p=>p[0])),maxX=Math.max(...subjectPoints.map(p=>p[0]));
  const minY=Math.min(...subjectPoints.map(p=>p[1])),maxY=Math.max(...subjectPoints.map(p=>p[1]));
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2,gap=26,margin=10;
  const obstacles=[...document.querySelectorAll(".desktop-hero,#oe-composer")]
    .map(node=>node.getBoundingClientRect()).filter(box=>box.width&&box.height);
  const options:Coordinate[]=[[cx-w/2,maxY+gap],[cx-w/2,minY-h-gap],[maxX+gap,cy-h/2],[minX-w-gap,cy-h/2],
    [width-w-margin,height-h-90],[width-w-margin,margin],[margin,height-h-55],[margin,margin]];
  const scaleX=frame.width/width,scaleY=frame.height/height;
  let best:Coordinate|undefined,score=Infinity;
  for(const [x,y] of options){
    const left=Math.max(margin,Math.min(x,width-w-margin)),top=Math.max(margin,Math.min(y,height-h-margin));
    const hits=pathPoints.filter(([u,v])=>u>=left-13&&u<=left+w+13&&v>=top-13&&v<=top+h+13).length;
    const screenLeft=frame.left+left*scaleX,screenTop=frame.top+top*scaleY;
    const overlap=obstacles.some(b=>screenLeft-8<b.right&&screenLeft+w*scaleX+8>b.left&&
      screenTop-8<b.bottom&&screenTop+h*scaleY+8>b.top);
    const cost=(hits?1e5+hits*100:0)+(overlap?2e5:0)+Math.hypot(x-left,y-top);
    if(cost<score){score=cost;best=[left,top];}
  }
  if(best){button.style.left=best[0].toFixed(1)+"px";button.style.top=best[1].toFixed(1)+"px";button.style.right="auto";}
}

export function DesktopHistoricalFlight({demo,selected,frame,schedule,open}:{
  demo:boolean;selected?:HistorySelection;frame:RefObject<QuestionAnchorFrame|null>;
  schedule:()=>void;open?:(selection:HistorySelection)=>void;
}) {
  const layer=useRef<SVGSVGElement>(null),card=useRef<HTMLButtonElement>(null);
  const [shown,setShown]=useState<HistoryId>();
  const shared=useRef<{route:HistoryRoute;since:number}|undefined>(undefined);
  const previousNodes=useRef<readonly Node[]>([]);
  const gesture=useRef<{x:number;y:number;moved:boolean}|undefined>(undefined);
  const active=useRef<HistoryId|undefined>(undefined),last=useRef<HistoryId|undefined>(undefined);
  const clock=useRef({age:0,since:0,previous:0});
  const hits=useRef(new Map<HistoryRouteKind,HistoryRoute>());
  const nodeHits=useRef(new Map<Node,HistoryRoute>());
  const openRef=useRef(open);
  openRef.current=open;
  useLayoutEffect(()=>{
    const surface=layer.current;
    if(!surface||(!demo&&!selected))return;
    const timing=clock.current;
    timing.previous=0;
    const reduced=matchMedia("(prefers-reduced-motion: reduce)");
    frame.current=(project,width,height)=>{
      const visible=(point:Coordinate)=>{
        const p=project(point);
        return p&&p[0]>=5&&p[0]<=width-5&&p[1]>=5&&p[1]<=height-5?p:null;
      };
      const projected=new Map(nodes.map(key=>[key,visible(locations.get(key)!)]));
      const separated=(id:HistoryId)=>{
        const ids:Node[]=[];
        for(const key of historicalCases[id].nodes){
          const pt=projected.get(key);
          if(pt&&ids.every(other=>{
            const p=projected.get(other)!;
            return Math.hypot(pt[0]-p[0],pt[1]-p[1])>=8.5;
          }))ids.push(key);
        }
        return ids;
      };
      const now=performance.now();
      const held=demo&&(card.current?.matches(":hover,:focus")||surface.querySelector(':is([data-history-hit],[data-history-node-hit]):is(:hover,:focus)'));
      if(timing.previous&&!held&&!document.hidden)timing.age+=Math.min(100,now-timing.previous);
      timing.previous=now;
      if(demo&&(!active.current||(!reduced.matches&&timing.age-timing.since>=7600)||separated(active.current).length<2)){
        const previous=active.current??last.current;
        if(active.current)last.current=active.current;
        const start=previous?historySequence.indexOf(previous)+1:0;
        const order=[...historySequence.slice(start),...historySequence.slice(0,start)];
        const possible=order.map(id=>({id,nodes:separated(id)})).filter(candidate=>candidate.nodes.length>=2&&
          (!previous||historicalCases[candidate.id].paper!==historicalCases[previous].paper)&&
          candidate.nodes.filter(key=>previousNodes.current.some(old=>historyCells[old].cell===historyCells[key].cell)).length<3);
        const next=possible.sort((a,b)=>b.nodes.length-a.nodes.length)[0];
        if(active.current!==next?.id){
          active.current=next?.id;timing.since=timing.age;
          if(next)previousNodes.current=next.nodes;
          setShown(next?.id);
        }
      }
      const span=(from:Node,to:Node)=>{
        const a=projected.get(from),b=projected.get(to);
        return a&&b?Math.hypot(a[0]-b[0],a[1]-b[1]):0;
      };
      const candidates=(id:HistoryId)=>{
        const points=separated(id);
        return points.flatMap((from,i)=>points.slice(i+1).map(to=>({from,to,gap:span(from,to)})))
          .sort((a,b)=>b.gap-a.gap);
      };
      const seenCurve=(route:HistoryRoute)=>span(route.from,route.to)>=8.5&&curve(route).every(point=>!!visible(point));
      if(demo&&(!shared.current||!seenCurve(shared.current.route)||timing.age-shared.current.since>=8900&&!reduced.matches)){
        const lastShared=shared.current?.route.caseId;
        const start=lastShared?sharedHistorySequence.indexOf(lastShared)+1:0;
        const next=[...sharedHistorySequence.slice(start),...sharedHistorySequence.slice(0,start)]
          .flatMap(caseId=>candidates(caseId).map(({from,to}):HistoryRoute=>({caseId,from,to,kind:"shared"}))).find(seenCurve);
        shared.current=next?{route:next,since:timing.age}:undefined;
      }
      const subject=selected?.id??active.current;
      const routes:HistoryRoute[]=[];
      if(selected?.route)routes.push(selected.route);
      else if(subject){
        const oneSource=sharedHistorySequence.includes(subject);
        for(const {from,to} of candidates(subject)){
          const kind=oneSource?"shared":routes.some(r=>r.kind==="topic")?"related":"topic";
          const edge={kind,from,to,caseId:subject} as const;
          if(seenCurve(edge)&&!routes.some(r=>edgeIdentity(r)===edgeIdentity(edge)))routes.push(edge);
          if(routes.some(r=>r.kind==="related")||oneSource&&routes.length)break;
        }
      }
      if(demo&&shared.current&&!routes.some(r=>edgeIdentity(r)===edgeIdentity(shared.current!.route)))routes.push(shared.current.route);
      const displayed=new Set<Node>(subject?historicalCases[subject].nodes:[]);
      const colors=new Map<Node,HistoryRouteKind>();
      for(const kind of kinds)for(const r of routes){
        if(r.kind!==kind)continue;
        displayed.add(r.from);displayed.add(r.to);colors.set(r.from,kind);colors.set(r.to,kind);
      }
      for(const node of surface.querySelectorAll<SVGCircleElement>("[data-history-node]")){
        const key=node.dataset.historyNode as Node,p=displayed.has(key)?projected.get(key):null;
        node.setAttribute("visibility",p?"visible":"hidden");
        node.dataset.historyColor=colors.get(key)??"topic";
        node.toggleAttribute("data-history-current",!!subject&&!sharedHistorySequence.includes(subject)&&historicalCases[subject].nodes.includes(key));
        if(p){node.setAttribute("cx",String(p[0]));node.setAttribute("cy",String(p[1]));}
      }
      surface.dataset.historyQuestion=subject?historicalCases[subject].key:"";
      surface.dataset.historyVisibleNodes=String([...displayed].filter(key=>projected.get(key)).length);
      hits.current.clear();
      nodeHits.current.clear();
      const avoid:Coordinate[]=[];
      for(const key of displayed){const p=projected.get(key);if(p)avoid.push(p);}
      for(const kind of kinds){
        const route=routes.find(edge=>edge.kind===kind);
        const hit=surface.querySelector<SVGPathElement>('[data-history-hit="'+kind+'"]');
        const stroke=surface.querySelector<SVGPathElement>('[data-history-stroke="'+kind+'"]');
        const focus=surface.querySelector<SVGPathElement>('[data-history-focus="'+kind+'"]');
        const glow=surface.querySelector<SVGPathElement>('[data-history-tail="'+kind+'"]');
        const head=surface.querySelector<SVGCircleElement>('[data-history-head="'+kind+'"]');
        const a=route&&projected.get(route.from),b=route&&projected.get(route.to);
        const points=route&&a&&b&&Math.hypot(a[0]-b[0],a[1]-b[1])>=8.5?curve(route).map(visible):[];
        const delay=kind==="shared"?90:kind==="related"?590:980;
        const age=timing.age-(kind==="shared"?(shared.current?.since??0):timing.since)-delay;
        const duration=kind==="shared"?1320:kind==="related"?1000:1760;
        const progress=selected||reduced.matches?1:1-Math.pow(1-ratio(age/duration),1.48);
        const samples=points.length&&points.every((p):p is Coordinate=>p!==null)?points:undefined;
        if(samples)avoid.push(...samples);
        const d=samples?trace(samples,0,progress):"";
        stroke?.setAttribute("d",d);hit?.setAttribute("d",d);focus?.setAttribute("d",d);
        if(hit){
          hit.setAttribute("tabindex",d&&demo&&openRef.current?"0":"-1");
          if(d&&route&&demo&&openRef.current){
            hits.current.set(kind,route);
            nodeHits.current.set(route.from,route);
            nodeHits.current.set(route.to,route);
            hit.setAttribute("aria-label",names[kind]+" · "+historyCells[route.from].label+"与"+historyCells[route.to].label);
            hit.removeAttribute("aria-hidden");
          }else hit.setAttribute("aria-hidden","true");
        }
        const echo=(Math.max(0,age-duration-900)%3900)/1560;
        const live=samples&&!reduced.matches&&(progress>0&&progress<1||age>duration+900&&echo>0&&echo<1);
        const tip=progress<1?progress:echo;
        glow?.setAttribute("d",live?trace(samples,Math.max(0,tip-.19),tip):"");
        head?.setAttribute("visibility",live?"visible":"hidden");
        if(live&&head){const [x,y]=at(samples,tip);head.setAttribute("cx",String(x));head.setAttribute("cy",String(y));}
      }
      for(const target of surface.querySelectorAll<SVGCircleElement>("[data-history-node-hit]")){
        const key=target.dataset.historyNodeHit as Node, route=nodeHits.current.get(key),p=projected.get(key);
        if(route&&p){
          target.setAttribute("cx",String(p[0]));target.setAttribute("cy",String(p[1]));
          target.setAttribute("visibility","visible");target.setAttribute("tabindex","0");
          target.setAttribute("aria-label",historyCells[key].label+" · "+names[route.kind]);
          target.removeAttribute("aria-hidden");
        }else{
          target.setAttribute("visibility","hidden");target.setAttribute("tabindex","-1");target.setAttribute("aria-hidden","true");
        }
      }
      if(demo&&card.current&&subject){
        const points=historicalCases[subject].nodes.map(key=>projected.get(key)).filter((p):p is Coordinate=>!!p);
        placeCard(card.current,surface,points,avoid,width,height);
      }
      return !document.hidden&&(demo||!reduced.matches);
    };
    function watchGesture(event:PointerEvent){
      const down=gesture.current;
      if(down&&event.buttons&&Math.hypot(event.clientX-down.x,event.clientY-down.y)>6)down.moved=true;
    }
    document.addEventListener("pointermove",watchGesture,true);
    schedule();
    return ()=>{
      frame.current=null;hits.current.clear();nodeHits.current.clear();
      document.removeEventListener("pointermove",watchGesture,true);
    };
  },[demo,selected,frame,schedule]);

  if(!demo&&!selected)return null;
  const study=shown&&historicalCases[shown];
  const activate=(kind:HistoryRouteKind)=>{
    const route=hits.current.get(kind);
    if(route)open?.({id:route.caseId,route});
  };
  return <>
    <svg ref={layer} className="desktop-question-line desktop-history-routes" aria-label="历史覆盖格关系"
      onPointerDown={event=>{gesture.current={x:event.clientX,y:event.clientY,moved:false};}}
      onPointerMove={event=>{
        const svg=event.currentTarget;
        const next=nearestStroke(svg,event.clientX,event.clientY);
        svg.querySelector("[data-nearest-hover]")?.removeAttribute("data-nearest-hover");
        next?.setAttribute("data-nearest-hover","");
      }}
      onPointerLeave={event=>event.currentTarget.querySelector("[data-nearest-hover]")?.removeAttribute("data-nearest-hover")}
      onClick={event=>{
        const moved=gesture.current?.moved;
        gesture.current=undefined;
        if(!demo||moved&&event.detail)return;
        const node=event.target instanceof SVGCircleElement?event.target.dataset.historyNodeHit as Node|undefined:undefined;
        if(node){
          const route=nodeHits.current.get(node);
          if(route)open?.({id:route.caseId,route});
          return;
        }
        const line=nearestStroke(event.currentTarget,event.clientX,event.clientY);
        const kind=line?.dataset.historyHit as HistoryRouteKind|undefined;
        if(kind)activate(kind);
      }}>
      {kinds.map(kind=><g key={kind} data-theme={kind}>
        <path data-history-focus={kind} aria-hidden="true"/>
        <path data-history-stroke={kind}/>
        <path data-history-tail={kind}/>
        <circle data-history-head={kind} r="2.4" visibility="hidden"/>
        <path data-history-hit={kind} tabIndex={-1} role="button" aria-hidden="true"
          onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();activate(kind);}}}/>
      </g>)}
      {nodes.map(key=><g key={key}>
        <circle data-history-node={key} data-history-pulse="" r="6" visibility="hidden"/>
        <circle data-history-node={key} r="4.1" visibility="hidden"/>
        <circle data-history-node-hit={key} r="9" visibility="hidden" aria-hidden="true" role="button" tabIndex={-1}
          onKeyDown={event=>{
            if(event.key!=="Enter"&&event.key!==" ")return;
            event.preventDefault();
            const route=nodeHits.current.get(key);if(route)open?.({id:route.caseId,route});
          }}/>
      </g>)}
    </svg>
    {demo&&study&&shown&&<button type="button" ref={card} className="desktop-history-card" data-history-card={study.key} aria-label={study.title}
       onClick={()=>open?.({id:shown})}>
      <span className="desktop-history-title">
        <span className="desktop-history-title-text">{titlePhrases[shown].map((phrase,i)=><span key={i}>{phrase}</span>)}</span>
        <span className="desktop-history-arrow" aria-hidden="true">↗</span>
      </span>
      <small className="desktop-history-summary">{study.total} 份数据 · {study.located} 份可定位 · {study.nodes.length} 个网格</small>
    </button>}
  </>;
}
