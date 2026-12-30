import { strict as assert } from "node:assert";
import test from "node:test";
import { geoDistance, geoOrthographic } from "d3-geo";
import { latLngToCell } from "h3-js";
import type { Coordinate } from "../../domain/types";
import type { GeoRect, GeoRelation } from "./types";
import { hitGeoOverlay } from "./geometry";
import { openSharedArc, projectSharedArcs, type HomeArc } from "./shared-doi";

const size = {width:640,height:640};
const cell = (lon:number,lat:number) => latLngToCell(lat,lon,2);
const pair = (id:string, lat:number, open:()=>void = () => {}) : HomeArc =>
  ({id, cells:[cell(52,lat), cell(120,lat)], open});
const scene = (arcs:HomeArc[], center:Coordinate = [90,20], blocks:GeoRect[] = [], gold:Coordinate[] = []) => {
  const projection = geoOrthographic().translate([320,320]).scale(300).rotate([-center[0],-center[1]]);
  return projectSharedArcs(arcs,center,300,size,point => {
    const [x,y] = projection(point)!;
    return {point:{x,y},visible:geoDistance(center,point) < Math.PI / 2};
  },blocks,gold);
};

test("shared DOI paths rotate with the sphere and the full curve disappears beyond the limb", () => {
  const arcs = [pair("a",22)];
  const [first] = scene(arcs);
  assert.equal(first.role,"shared-doi");
  assert.equal(first.segments[0].length,27);
  assert.deepEqual(first.segments[0][0],first.nodes![0].point);
  assert.deepEqual(first.segments[0].at(-1),first.nodes![1].point);
  assert.notDeepEqual(scene(arcs,[110,20])[0].segments,first.segments);
  assert.equal(scene(arcs,[160,20]).length,0);
  assert.equal(scene(arcs,[-90,-20]).length,0);
  assert.equal(scene(arcs,undefined,[{...first.nodes![0].point,width:15,height:15}]).length,0);
  assert.equal(scene(arcs,undefined,[],[[52,22]]).length,0);
});

test("only distinct published H3 R2 pairs enter the five visible background links", () => {
  const one = pair("one",10);
  const bad = ["not-a-cell",latLngToCell(20,60,3),one.cells[0]];
  for (const cell of bad) assert.deepEqual(scene([{...one,cells:[one.cells[0],cell]}]),[]);
  const repeated = {...pair("other",30),cells:[one.cells[1],cell(72,45)] as const};
  assert.equal(scene([one,pair("one",50),repeated]).length,1);
  const many = [-20,-10,0,10,20,30,40].map(lat => pair(String(lat),lat));
  assert.equal(scene(many).length,5);
});

test("mouse, touch and keyboard share one relation id, gold wins overlaps, stale activations do nothing", () => {
  let opens = 0;
  const offer = pair("active",30,() => { opens++; });
  const relations = scene([offer]);
  const point = relations[0].segments[0][13];
  const id = relations[0].id;
  assert.match(relations[0].detail?.hint ?? "",/对照/);
  assert.match(relations[0].label,/DOI/);
  for (const pointer of ["mouse","touch"] as const)
    assert.deepEqual(hitGeoOverlay({size,relations},point,pointer),{kind:"relation",id});
  const gold:GeoRelation = {...relations[0],id:"question",role:"topic"};
  assert.deepEqual(hitGeoOverlay({size,relations:[...relations,gold]},point),{kind:"relation",id:"question"});
  openSharedArc(id,[],[offer]);
  openSharedArc(id,relations,undefined);
  openSharedArc(id,relations,[pair("active",5,offer.open)]);
  openSharedArc("question",[gold],[offer]);
  assert.equal(opens,0);
  openSharedArc(id,relations,[offer]);
  assert.equal(opens,1);
});

test("desktop data-globe centre remains open for grid exploration under a background DOI endpoint",()=>{
  const rain: HomeArc={id:"rain",cells:["823d5ffffffffff","8240cffffffffff"],open(){}};
  assert.equal(scene([rain],[90,27]).length,0);
  assert.equal(scene([rain],[65,25]).length,1);
});
