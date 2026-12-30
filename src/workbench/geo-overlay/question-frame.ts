import type { PublishedQuestionAnchor } from "../../domain/chat-home";
import type { Coordinate } from "../../domain/types";
import {projectOrbit,sampleRoute} from "./orbit";
import {geoDistance} from "d3-geo";
import type { GeoProjection, GeoRect, GeoRelation, GeoSize } from "./types";
import { pointVisible } from "./geometry";

export type MapQuestion = {
  id: string;
  title: string;
  original?: string;
  point: Coordinate;
  anchors?: readonly PublishedQuestionAnchor[];
  open: () => void;
};

type Route={from:number;to:number;distance:number;samples:Coordinate[]};
const arcCache=new WeakMap<readonly PublishedQuestionAnchor[],Route[]>();
function questionRoutes(nodes:readonly PublishedQuestionAnchor[]){
  const result:Route[]=[];
  for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
    const a=nodes[i],b=nodes[j];
    if(a.group===b.group)continue;
    const distance=geoDistance(a.point,b.point);
    if(distance<1e-8||distance>Math.PI-1e-8)continue;
    result.push({from:i,to:j,distance,samples:sampleRoute(a.point,b.point)});
  }
  return result.sort((a,b)=>Math.abs(a.distance-.86)-Math.abs(b.distance-.86));
}

export function projectQuestion(
  question: MapQuestion, project: (coordinate: Coordinate) => GeoProjection, size: GeoSize, occluders: GeoRect[], radius = Math.min(size.width,size.height)*.481,
) {
  const { id, title, anchors } = question;
  const nodes = anchors?.length
    ? anchors.map(({ point, kind }) => ({ ...project(point), kind }))
    : [project(question.point)];
  // Keep the hub in the readable part of the disc. Do not change it on
  // every small camera movement or turn near-coincident sites into a knot.
  const visible=nodes.filter(n=>n.visible && pointVisible(size,n.point,occluders));
  const anchor=visible.length<=5 ? visible[0] : visible.find(({point:p})=>Math.hypot(p.x-size.width/2,p.y-size.height/2)<.78*radius)??visible[0];
  if (!anchor) return;
  const count=visible.length;
  const markers=[anchor];
  for(const node of visible){
    if(node===anchor)continue;
    const near=markers.some(m=>Math.hypot(m.point.x-node.point.x,m.point.y-node.point.y)<13);
    if(!near)markers.push(node);
  }
  const original = question.original?.trim();
  const detail = {
    title,
    note: original && original !== title.trim() ? "原题  " + original : undefined,
    rows: [count + " 处可见定位" + (count < nodes.length ? " · 共 " + nodes.length + " 处" : "")],
    hint: "点击查看该问题的资料与地图 →",
  };

  // A question may have multiple location hints for the same source. Only
  // different, authorised material groups are connected on the visible side.
  const relations: GeoRelation[] = [];
  if (anchors && anchors.length > 1) {
    let arcs = arcCache.get(anchors);
    if (!arcs) { arcs = questionRoutes(anchors); arcCache.set(anchors, arcs); }
    const hub = nodes.indexOf(anchor);
    const components = anchors.map(item => item.group);
    const touchesHub = (arc:typeof arcs[number]) => arc.from === hub || arc.to === hub;
    // A star from the first visible location is preferred. Fall back to
    // another visible route only when a material could not reach the hub.
    for (const arc of [...arcs.filter(touchesHub), ...arcs.filter(item => !touchesHub(item))]) {
      const a = nodes[arc.from], b = nodes[arc.to];
      if (!markers.includes(a) || !markers.includes(b) || !pointVisible(size, a.point, occluders) ||
          !pointVisible(size, b.point, occluders) || Math.hypot(a.point.x - b.point.x, a.point.y - b.point.y) < 10) continue;
      const pair = [anchors[arc.from].group, anchors[arc.to].group].sort().join("/");
      const from = components[arc.from], to = components[arc.to];
      if (from === to) continue;
      const line=projectOrbit(a.point,b.point,arc.samples,project,size,radius,"topic",occluders);
      if(!line)continue;
      components.forEach((group,index) => { if (group === to) components[index] = from; });
      relations.push({role:"topic",id:id+"-"+pair,label:"同题资料 · "+title,detail,segments:[arc.to===hub?line.reverse():line]});
      if (relations.length === markers.length-1) break;
    }
  }
  return { callout: { id, title, anchor, nodes:markers, detail }, relations };
}
