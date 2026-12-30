import test from "node:test";
import assert from "node:assert/strict";
import { focusStep, gridReading } from "./home-globe-motion";
import type { MapCamera } from "./GeoView";
import type { CoverageSelection } from "../domain/coverage-attachment";

test("focus takes the short arc across the date line and never stores an animation command", () => {
  const start: MapCamera = {center:[179,27],zoom:1};
  const end: MapCamera = {center:[-179,31],zoom:4,animate:true};
  assert.deepEqual(focusStep(start,end,0), start);
  assert.deepEqual(focusStep(start,end,310), {center:[-180,29],zoom:2});
  assert.deepEqual(focusStep(start,end,620), {center:[-179,31],zoom:4});
  assert.deepEqual(focusStep(end,start,630), start);
});

test("a heat band, product count and public DOI count are independent grid readings", () => {
  const cell: CoverageSelection = {grid:{system:"h3",n:2,label:"H3 R2",key:"h2"},point:[94.52,30.75],id:"823c47fffffffff"};
  const card = gridReading(cell, 71, 0, 0);
  assert.equal(card.title, "研究热度等级 72 / 72");
  assert.equal(card.coordinate, "94.52°E  30.75°N");
  assert.deepEqual(card.rows, ["格内产品 0", "公开地图 DOI 0"]);
  assert.equal(gridReading(cell, -1, 4, 2).title,"暂未收录研究区中心");
  assert.equal(gridReading(cell).title,"H3 R2 网格");
  assert.deepEqual(gridReading(cell).rows, ["格内产品 待核实", "公开地图 DOI 待核实"]);
});

test("R2 study metrics only use the supplied research release, preserving unknown and zero", () => {
  const cell:CoverageSelection = {grid:{system:"h3",n:2,label:"H3 R2",key:"h2"},id:"823c47fffffffff",point:[94.2,30.06]};
  const entry = {topic:"冰川变化",dois:11};
  const result = gridReading(cell,20,2,1,entry);
  assert.equal(result.title,entry.topic);
  assert.match(result.coordinate! ,/94.52°E.*30.75°N/);
  assert.deepEqual(result.rows,["研究 DOI 11 个","海纳线索待核实"]);
  assert.equal(gridReading(cell,20,2,1,{...entry,haina:0}).rows![1],"海纳线索 0 条");
  assert.equal(gridReading(cell,20,2,1,{...entry,haina:9}).rows![1],"海纳线索 9 条");
  assert.equal(gridReading(cell,20,2,1,{...entry,dois:-1}).rows![1],"公开地图 DOI 1");
});
