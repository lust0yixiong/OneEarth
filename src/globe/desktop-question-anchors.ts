import {geoDistance,geoInterpolate} from "d3-geo";
import type {PublishedQuestionAnchor} from "../domain/chat-home";
import type {Coordinate} from "../domain/types";

export const questionAnchorRadius={point:3.5,coverage:5};
const markerStrokeWidth=1.5;
export type QuestionAnchorFrame=(project:(point:Coordinate)=>Coordinate|null,width:number,height:number)=>void;

export function questionAnchorArcs(anchors:readonly PublishedQuestionAnchor[]) {
  const arcs:{from:number;to:number;distance:number;samples:Coordinate[]}[]=[];
  for(let from=0;from<anchors.length;from++){
    for(let to=from+1;to<anchors.length;to++){
      const a=anchors[from],b=anchors[to];
      if(a.group===b.group)continue;
      const distance=geoDistance(a.point,b.point);
      if(distance<=1e-8||distance>=Math.PI-1e-8)continue;
      const interpolate=geoInterpolate(a.point,b.point);
      const steps=Math.ceil(distance/(Math.PI/90));
      const samples=Array.from({length:steps-1},(_,i)=>interpolate((i+1)/steps) as Coordinate);
      arcs.push({from,to,distance,samples});
    }
  }
  return arcs.sort((a,b)=>a.distance-b.distance);
}

const pixel=([x,y]:Coordinate)=>x.toFixed(1)+" "+y.toFixed(1);

export function paintQuestionAnchors(
  layer:SVGSVGElement,card:HTMLButtonElement,
  anchors:readonly PublishedQuestionAnchor[],arcs:ReturnType<typeof questionAnchorArcs>,
  project:(point:Coordinate)=>Coordinate|null,width:number,height:number,
) {
  const visible=(point:Coordinate)=>{
    const p=project(point);
    return p&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&p[0]>=0&&p[0]<=width&&p[1]>=0&&p[1]<=height?p:null;
  };
  const positions=anchors.map(anchor=>visible(anchor.point));
  const nodes=layer.querySelectorAll("circle");
  const visibleGroups=new Set<number>();
  let visibleAnchors=0;
  let leaderStart:Coordinate|undefined,leaderEnd:Coordinate|undefined,nearest=Infinity;
  const {offsetLeft:left,offsetTop:top,offsetWidth:cardWidth,offsetHeight:cardHeight}=card;
  positions.forEach((point,index)=>{
    const node=nodes[index];
    node?.setAttribute("visibility",point?"visible":"hidden");
    if(!point)return;
    visibleAnchors++;
    visibleGroups.add(anchors[index].group);
    const [x,y]=point;
    node?.setAttribute("cx",x.toFixed(1));
    node?.setAttribute("cy",y.toFixed(1));
    const end:Coordinate=[Math.max(left,Math.min(x,left+cardWidth)),Math.max(top,Math.min(y,top+cardHeight))];
    const gap=Math.hypot(x-end[0],y-end[1]);
    if(gap>1&&gap<nearest){leaderStart=point;leaderEnd=end;nearest=gap;}
  });

  // A shortest-first forest highlights connections without drawing a web of duplicate paths.
  const components=positions.map((_,i)=>i);
  const paths:string[]=[];
  let overlappingPairs=0;
  for(const {from,to,samples} of arcs){
    const a=positions[from],b=positions[to];
    if(!a||!b)continue;
    const markerSpan=questionAnchorRadius[anchors[from].kind]+questionAnchorRadius[anchors[to].kind]+markerStrokeWidth;
    if(Math.hypot(a[0]-b[0],a[1]-b[1])<=markerSpan){
      overlappingPairs++;
      continue;
    }
    if(components[from]===components[to])continue;
    const middle:Coordinate[]=[];
    for(const sample of samples){
      const point=visible(sample);
      if(!point)break;
      middle.push(point);
    }
    if(middle.length!==samples.length)continue;
    paths.push("M"+[a,...middle,b].map(pixel).join("L"));
    const previous=components[to];
    components.forEach((component,i)=>{if(component===previous)components[i]=components[from];});
  }
  layer.querySelector("[data-question-arcs]")?.setAttribute("d",paths.join(""));
  layer.querySelector("[data-question-leader]")?.setAttribute("d",leaderStart&&leaderEnd?"M"+pixel(leaderStart)+"L"+pixel(leaderEnd):"");
  layer.dataset.visibleAnchors=String(visibleAnchors);
  layer.dataset.visibleGroups=String(visibleGroups.size);
  layer.dataset.visibleArcs=String(paths.length);
  layer.dataset.overlappingPairs=String(overlappingPairs);
  const state=!visibleAnchors?"front-hidden":paths.length?"cross-group":overlappingPairs?"overlapping":"nodes-only";
  card.dataset.anchorState=state;
  layer.dataset.anchorState=state;
  layer.setAttribute("opacity",visibleAnchors?"1":"0");
}
