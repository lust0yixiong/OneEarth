import {geoBounds} from "d3-geo";
import type {Geometry} from "geojson";
import type {Camera,Coordinate} from "./types";

export function geometryCamera(geometries:Geometry[],reason:string):Camera|null {
  if(!geometries.length)return null;
  const [[west,south],[east,north]]=geoBounds({type:"GeometryCollection",geometries});
  if(![west,south,east,north].every(Number.isFinite))return null;
  const span=east-west>=359.99?360:(east-west+360)%360;
  const center:Coordinate=[((west+span/2+540)%360)-180,(south+north)/2];
  const extent=Math.max(.18,north-south,span*Math.max(.1,Math.cos(center[1]*Math.PI/180)));
  return {center,zoom:Math.max(1,Math.min(300,55/extent)),reason};
}
