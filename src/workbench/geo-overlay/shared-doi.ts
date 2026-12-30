import {projectOrbit,sampleRoute} from "./orbit";
import { geoDistance } from "d3-geo";
import { cellToLatLng, getResolution, isValidCell, latLngToCell } from "h3-js";
import type { Coordinate } from "../../domain/types";
import { pointVisible } from "./geometry";
import type { GeoProjection, GeoRect, GeoRelation, GeoSize } from "./types";

/** The caller supplies only current service offers. Neither co-location nor
 * the heat layer is evidence that two papers use the same dataset. */
export type HomeArc = {
  id: string;
  cells: readonly [string, string];
  open: () => void;
};

type Path = { quality:number; a: Coordinate; b: Coordinate; samples: Coordinate[]; locations: string };
const paths = new WeakMap<HomeArc["cells"], Path>();
const centerOf = (cell: string): Coordinate => {
  const [lat, lon] = cellToLatLng(cell);
  return [lon, lat];
};
const format = ([lon,lat]:Coordinate) =>
  Math.abs(lat).toFixed(1) + (lat < 0 ? "°S" : "°N") + " " + Math.abs(lon).toFixed(1) + (lon < 0 ? "°W" : "°E");

function pathFor(cells: HomeArc["cells"]) {
  const saved = paths.get(cells);
  if (saved) return saved;
  if (cells[0] === cells[1] || !cells.every(cell => /^82[0-9a-f]{13}$/.test(cell) && isValidCell(cell) && getResolution(cell) === 2)) return;
  const a = centerOf(cells[0]), b = centerOf(cells[1]);
  const samples = sampleRoute(a,b);
  const cosine=Math.cos(geoDistance(a,b));
  // Prefer the mid-span, well separated arcs of the design reference.
  // The stable ranking is independent of server pagination and camera angle.
  const quality=(cosine>.15 && cosine<.96 ? 2 : 0) - Math.abs(cosine-.65);
  const path = {a,b,samples,quality,locations:format(a) + " ↔ " + format(b)};
  paths.set(cells,path);
  return path;
}

// Bind a hit to the displayed ordered pair, even during a catalogue update.
const arcKey = (arc: HomeArc) => JSON.stringify(["shared-doi", arc.id, ...arc.cells]);

export function openSharedArc(id: string, displayed: readonly GeoRelation[] | undefined, current: readonly HomeArc[] | undefined) {
  if (!displayed?.some(item => item.role === "shared-doi" && item.id === id)) return;
  current?.find(arc => arcKey(arc) === id)?.open();
}

export function projectSharedArcs(
  arcs: readonly HomeArc[], center: Coordinate, radius: number, size: GeoSize,
  project: (coordinate:Coordinate) => GeoProjection, occluders: GeoRect[], goldLocations: readonly Coordinate[],
): GeoRelation[] {
  const used = new Set(goldLocations.map(([lon,lat]) => latLngToCell(lat,lon,2)));
  const occupied: {x:number;y:number}[]=[];
  const results: GeoRelation[] = [];
  const facing = (pos:Coordinate) => Math.cos(geoDistance(center,pos)) >= .22;
  const usable = (p:GeoProjection) => p.visible && pointVisible(size,p.point,occluders);
  const reserved=new Set<string>();
  const ranked=arcs.flatMap(arc=>{
    if(reserved.has(arc.id))return [];
    reserved.add(arc.id);
    const path=pathFor(arc.cells);
    return path&&facing(path.a)&&facing(path.b)?[{arc,path}]:[];
  }).sort((a,b)=>b.path.quality-a.path.quality);
  for (const {arc,path} of ranked) {
    if (results.length === 5) break;
    if (!arc.id || arc.cells.some(cell => used.has(cell))) continue;
    const a = project(path.a), b = project(path.b);
    if (!usable(a) || !usable(b) || Math.hypot(a.point.x-b.point.x,a.point.y-b.point.y) < 10) continue;
    const spacing=Math.min(34,radius*.105);
    if(occupied.some(p=>Math.hypot(p.x-a.point.x,p.y-a.point.y)<spacing||Math.hypot(p.x-b.point.x,p.y-b.point.y)<spacing))continue;
    const line=projectOrbit(a.point,b.point,path.samples,project,size,radius,"shared-doi",occluders);
    if(!line)continue;
    // The foreground topic has priority. Keep background DOI handles away
    // from the central picking area even while the globe is rotating.
    const narrow=size.width<=470;
    const clearance=radius*(narrow ? .18 : .14);
    if((narrow && Math.hypot(a.point.x-b.point.x,a.point.y-b.point.y)<48) ||
       (narrow?line:[a.point,b.point]).some(pt=>Math.hypot(pt.x-size.width/2,pt.y-size.height/2)<clearance))continue;
    results.push({
      role:"shared-doi", id:arcKey(arc), label:"对照共用同一 DOI 的两地研究，" + path.locations,
      nodes:[a,b], segments:[line],
      detail:{ title:"两地共用同一 DOI", coordinate:path.locations, hint:"点击对照两地的研究用法 →" },
    });
    occupied.push(a.point,b.point);
    for (const cell of arc.cells) used.add(cell);
  }
  return results;
}
