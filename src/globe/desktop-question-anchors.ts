import {geoDistance,geoInterpolate} from "d3-geo";
import type {PublishedQuestionAnchor} from "../domain/chat-home";
import type {Coordinate} from "../domain/types";

export const questionAnchorRadius={point:3.5,coverage:5};
const markerStrokeWidth=1.5;
const radians=Math.PI/180;
export type QuestionAnchorFrame=(project:(point:Coordinate)=>Coordinate|null,width:number,height:number)=>boolean;

function unitPoint([lon,lat]:Coordinate):[number,number,number] {
  const x=lon*radians, y=lat*radians, c=Math.cos(y);
  return [c*Math.cos(x),c*Math.sin(x),Math.sin(y)];
}
export function questionAnchorArcs(anchors:readonly PublishedQuestionAnchor[]) {
  const arcs:{from:number;to:number;distance:number;curves:Coordinate[][]}[]=[];
  for(let from=0;from<anchors.length;from++){
    for(let to=from+1;to<anchors.length;to++){
      const a=anchors[from],b=anchors[to];
      if(a.group===b.group)continue;
      const distance=geoDistance(a.point,b.point);
      if(distance<=1e-8||distance>=Math.PI-1e-8)continue;
      const interpolate=geoInterpolate(a.point,b.point);
      const [ax,ay,az]=unitPoint(a.point),[bx,by,bz]=unitPoint(b.point);
      const [nx,ny,nz]=[ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx];
      const steps=Math.max(12,Math.ceil(distance/(Math.PI/90)));
      // Bow on the sphere, with a second side and the geodesic as visibility fallbacks.
      const curves=[.18,-.18,0].map(bend=>Array.from({length:steps-1},(_,i):Coordinate=>{
        const t=(i+1)/steps, bow=4*t*(1-t)*bend;
        const [x,y,z]=unitPoint(interpolate(t) as Coordinate);
        const u=x+nx*bow,v=y+ny*bow,q=z+nz*bow;
        return [Math.atan2(v,u)/radians,Math.atan2(q,Math.hypot(u,v))/radians];
      }));
      arcs.push({from,to,distance,curves});
    }
  }
  return arcs.sort((a,b)=>a.distance-b.distance);
}

const pixel=([x,y]:Coordinate)=>x.toFixed(1)+" "+y.toFixed(1);
const clamp=(value:number)=>Math.max(0,Math.min(value,1));
const ease=(value:number)=>{
  const t=clamp(value);
  return t*t*(3-2*t);
};
function curvePoint(points:Coordinate[],fraction:number):Coordinate {
  const index=clamp(fraction)*(points.length-1), left=Math.floor(index);
  const a=points[left],b=points[Math.min(left+1,points.length-1)],t=index-left;
  return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
}
function pathBetween(points:Coordinate[],from:number,to:number) {
  if(to<=from)return "";
  const last=points.length-1;
  const middle=points.slice(Math.floor(last*from)+1,Math.ceil(last*to));
  return "M"+[curvePoint(points,from),...middle,curvePoint(points,to)].map(pixel).join("L");
}

function placeQuestionCard(card:HTMLButtonElement,points:readonly Coordinate[],width:number,height:number) {
  if(card.matches(":hover,:focus"))return;
  const primary=points[0];
  if(!primary){
    card.style.left="auto";card.style.right="18px";card.style.top="24%";
    return;
  }
  const [x,y]=primary, w=card.offsetWidth,h=card.offsetHeight,margin=8,gap=22;
  const limit=(value:number,end:number)=>Math.max(margin,Math.min(value,end-margin));
  const choices:Coordinate[]=[[x-w/2,y+gap],[x-w/2,y-h-gap],[x+gap,y-h/2],[x-w-gap,y-h/2]];
  let best:Coordinate|undefined,score=Infinity;
  for(const [left,top] of choices){
    const a=limit(left,width-w),b=limit(top,height-h);
    const overlap=points.filter(([u,v])=>u>=a-8&&u<=a+w+8&&v>=b-8&&v<=b+h+8).length;
    const cost=overlap*(width+height)+Math.hypot(left-a,top-b);
    if(cost<score){best=[a,b];score=cost;}
  }
  if(best){
    card.style.left=best[0].toFixed(1)+"px";card.style.right="auto";card.style.top=best[1].toFixed(1)+"px";
  }
}

type Arc=ReturnType<typeof questionAnchorArcs>[number];
interface AnchorAnimation {
  visibleSince?:number;
  arcStarts:WeakMap<Arc,number>;
}
export function paintQuestionAnchors(
  layer:SVGSVGElement,card:HTMLButtonElement|null,
  anchors:readonly PublishedQuestionAnchor[],arcs:readonly Arc[],
  project:(point:Coordinate)=>Coordinate|null,width:number,height:number,
  animation:AnchorAnimation,now:number,reduceMotion:boolean,
) {
  const visible=(point:Coordinate)=>{
    const p=project(point);
    return p&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&p[0]>=0&&p[0]<=width&&p[1]>=0&&p[1]<=height?p:null;
  };
  const positions=anchors.map(anchor=>visible(anchor.point));
  const foreground=positions.filter((point):point is Coordinate=>point!==null);
  if(card)placeQuestionCard(card,foreground,width,height);
  if(foreground.length)animation.visibleSince??=now;
  const age=now-(animation.visibleSince??now);
  const nodes=layer.querySelectorAll("circle[data-kind]");
  const pulses=layer.querySelectorAll("circle[data-question-pulse]");
  const visibleGroups=new Set<number>();
  let visibleAnchors=0;
  let leaderStart:Coordinate|undefined,leaderEnd:Coordinate|undefined,nearest=Infinity;
  const left=card?.offsetLeft??0,top=card?.offsetTop??0,cardWidth=card?.offsetWidth??0,cardHeight=card?.offsetHeight??0;
  const markerSpan=(a:number,b:number)=>questionAnchorRadius[anchors[a].kind]+questionAnchorRadius[anchors[b].kind]+markerStrokeWidth;
  const overlaps=(a:Coordinate,b:Coordinate,from:number,to:number)=>
    Math.hypot(a[0]-b[0],a[1]-b[1])<=markerSpan(from,to);
  positions.forEach((point,index)=>{
    const node=nodes[index],pulse=pulses[index];
    node?.setAttribute("visibility",point?"visible":"hidden");
    pulse?.setAttribute("visibility","hidden");
    if(!point)return;
    visibleAnchors++;
    visibleGroups.add(anchors[index].group);
    const [x,y]=point;
    node?.setAttribute("cx",x.toFixed(1));
    node?.setAttribute("cy",y.toFixed(1));
    if(!reduceMotion&&anchors[index].kind==="point"&&!positions.slice(0,index).some((other,i)=>other&&overlaps(point,other,index,i))){
      pulse?.setAttribute("cx",x.toFixed(1));
      pulse?.setAttribute("cy",y.toFixed(1));
      pulse?.setAttribute("visibility","visible");
    }
    const end:Coordinate=[Math.max(left,Math.min(x,left+cardWidth)),Math.max(top,Math.min(y,top+cardHeight))];
    const gap=Math.hypot(x-end[0],y-end[1]);
    if(card&&gap>1&&gap<=46&&gap<nearest){leaderStart=point;leaderEnd=end;nearest=gap;}
  });

  const components=positions.map((_,i)=>i);
  const paths:string[]=[], heads:string[]=[],trails:string[][]=[[],[],[]];
  let overlappingPairs=0,liveTrace=false;
  for(const arc of arcs){
    const {from,to,curves,distance}=arc;
    const a=positions[from],b=positions[to];
    if(!a||!b)continue;
    if(overlaps(a,b,from,to)){
      overlappingPairs++;
      continue;
    }
    if(components[from]===components[to])continue;
    let points:Coordinate[]|undefined;
    for(const samples of curves){
      const middle:Coordinate[]=[];
      for(const sample of samples){
        const point=visible(sample);
        if(!point)break;
        middle.push(point);
      }
      if(middle.length===samples.length){points=[a,...middle,b];break;}
    }
    if(!points)continue;
    const duration=Math.max(650,Math.min(2350,650+distance*1000));
    const start=animation.arcStarts.get(arc)??now;
    animation.arcStarts.set(arc,start);
    const progress=reduceMotion?1:1-Math.pow(1-clamp((now-start)/duration),1.4);
    paths.push(pathBetween(points,0,progress));
    if(!reduceMotion){
      liveTrace=true;
      const echo=((now-start-duration)%3900-1000)/1650;
      const head=progress<1?progress:echo>0&&echo<1?echo:undefined;
      if(head!==undefined){
        const tail=Math.max(0,head-(progress<1?.23:.12));
        for(let i=0;i<trails.length;i++){
          trails[i].push(pathBetween(points,tail+(head-tail)*i/3,tail+(head-tail)*(i+1)/3));
        }
        heads.push("M"+pixel(curvePoint(points,head))+"l.1 0");
      }
    }
    const previous=components[to];
    components.forEach((component,i)=>{if(component===previous)components[i]=components[from];});
  }
  const path=paths.join("");
  layer.querySelector("[data-question-arcs]")?.setAttribute("d",path);
  layer.querySelector("[data-question-underlay]")?.setAttribute("d",path);
  trails.forEach((parts,i)=>layer.querySelector('[data-question-trail="'+i+'"]')?.setAttribute("d",parts.join("")));
  const headPath=heads.join("");
  layer.querySelector("[data-question-head-halo]")?.setAttribute("d",headPath);
  layer.querySelector("[data-question-head]")?.setAttribute("d",headPath);
  const leader=layer.querySelector("[data-question-leader]");
  if(leaderStart&&leaderEnd&&anchors.every(anchor=>anchor.group===anchors[0].group)){
    const [x,y]=leaderStart,[u,v]=leaderEnd;
    const control:Coordinate=[x+(u-x)*.24-(v-y)*.17,y+(v-y)*.70+(u-x)*.17];
    leader?.setAttribute("d","M"+pixel(leaderStart)+"Q"+pixel(control)+" "+pixel(leaderEnd));
  }else leader?.setAttribute("d","");
  leader?.setAttribute("stroke-dasharray",reduceMotion?"none":String(ease(age/650))+" 1");
  layer.dataset.visibleAnchors=String(visibleAnchors);
  layer.dataset.visibleGroups=String(visibleGroups.size);
  layer.dataset.visibleArcs=String(paths.length);
  layer.dataset.overlappingPairs=String(overlappingPairs);
  const state=!visibleAnchors?"front-hidden":paths.length?"cross-group":overlappingPairs?"overlapping":"nodes-only";
  if(card)card.dataset.anchorState=state;
  layer.dataset.anchorState=state;
  layer.setAttribute("opacity",visibleAnchors?String(reduceMotion?1:ease(age/305)):"0");
  return !reduceMotion&&(liveTrace||(visibleAnchors>0&&age<650));
}
