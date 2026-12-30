import { strict as assert } from "node:assert";
import test from "node:test";
import {geoOrthographic} from "d3-geo";
import {latLngToCell} from "h3-js";
import {projectOrbit,sampleRoute} from "./orbit";
import {projectSharedArcs} from "./shared-doi";
import type {Coordinate} from "../../domain/types";

const size={width:670,height:670},radius=300;
const p=geoOrthographic().translate([335,335]).scale(radius).rotate([-90,-27]);
function project(c:Coordinate){
  const [x,y]=p(c)!;
  return {point:{x,y},visible:true};
}
test("gold and shared DOI orbits have fixed endpoints, different elevations and finite centre crossings",()=>{
 for(const [a,b] of [[[72,13],[110,9]],[[90,5],[90,49]]] as [Coordinate,Coordinate][]){
  const from=project(a).point,to=project(b).point,route=sampleRoute(a,b);
  const gold=projectOrbit(from,to,route,project,size,radius,"topic",[])!;
  const shared=projectOrbit(from,to,route,project,size,radius,"shared-doi",[])!;
  for(const arc of [gold,shared]){
   assert.equal(arc.length,27);assert.deepEqual(arc[0],from);assert.deepEqual(arc.at(-1),to);
   assert.ok(arc.every(({x,y})=>Number.isFinite(x)&&Number.isFinite(y)));
  }
  assert.notDeepEqual(gold[6],shared[6]);
 }
});
test("a mid-span pair is preferred to clusters of short links even when listed last",()=>{
 const pair=(id:string,x:number,y:number,z:number,w:number)=>({id,cells:[latLngToCell(y,x,2),latLngToCell(w,z,2)] as const,open(){}});
 const links=[pair('short',43,30,49,32),pair('mid',51,36,118,32)];
 const [first]=projectSharedArcs(links,[90,27],radius,size,project,[],[]);
 assert.ok(first.id.includes('mid'));
});

import {inGlobeDisc,unitVector,type ViewportCell} from "../../globe/viewport-pool";
import {cellShape,gridSpec} from "../../data/evidence/research-grid.mjs";
test("magnifying the disc excludes invisible corners and retains the centre",()=>{
 const normal=unitVector([90,27]);
 const at=(lon:number)=>cellShape(latLngToCell(27,lon,2),gridSpec("h3",2)) as ViewportCell;
 assert.ok(inGlobeDisc(at(90),normal,2));
 assert.ok(inGlobeDisc(at(121),normal,2));
 assert.ok(!inGlobeDisc(at(144),normal,2));
});
