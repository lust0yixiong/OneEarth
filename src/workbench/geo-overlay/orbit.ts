import {geoInterpolate} from "d3-geo";
import type {Coordinate} from "../../domain/types";
import type {GeoPoint,GeoProjection,GeoRect,GeoSize} from "./types";
import {pointVisible} from "./geometry";

export function sampleRoute(from:Coordinate,to:Coordinate){
  const sample=geoInterpolate(from,to);
  return Array.from({length:25},(_,i)=>sample((i+1)/26) as Coordinate);
}

// Both layers use spherical interpolation, projected once per camera frame.
// V2.1 raises a route radially. Round the singularity at the optical axis
// and limit the rise of very short links so they cannot double back.
export function projectOrbit(a:GeoPoint,b:GeoPoint,samples:Coordinate[],project:(p:Coordinate)=>GeoProjection,
  size:GeoSize,radius:number,role:"topic"|"shared-doi",occluders:GeoRect[]){
  const chord=Math.hypot(b.x-a.x,b.y-a.y);
  const lift=Math.min(radius*(role==="topic" ? .088 : .068),chord*.38);
  const line:GeoPoint[]=[a];
  const cx=size.width/2,cy=size.height/2;
  for(let i=0;i<samples.length;i++){
    const sample=project(samples[i]);
    if(!sample.visible)return;
    const dx=sample.point.x-cx,dy=sample.point.y-cy;
    const distance=Math.hypot(dx,dy);
    const rise=lift*Math.sin(Math.PI*(i+1)/(samples.length+1));
    const scale=rise/Math.hypot(distance,radius*.10);
    const point={x:sample.point.x+dx*scale,y:sample.point.y+dy*scale};
    if(!pointVisible(size,point,occluders))return;
    line.push(point);
  }
  line.push(b);
  return line;
}
