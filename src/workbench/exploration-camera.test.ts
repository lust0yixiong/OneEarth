import test from "node:test";
import assert from "node:assert/strict";
import { cellToLatLng, latLngToCell } from "h3-js";
import { cellCamera, questionCamera } from "./exploration-camera";
import { gridSpec } from "../domain/grid-input";
import type { PublishedHomeQuestion } from "../domain/chat-home";
import type { Coordinate } from "../domain/types";
import { resolution } from "../data/evidence/globe-navigation.mjs";

const entry = {center: [90,27] as Coordinate,zoom:1};
const question = (...points: Coordinate[]): PublishedHomeQuestion => ({
  questionKey:"test", title:"test",questionVersion:"v",source:{namespace:"paper",revision:null},
  anchors:points.map((point,i)=>({point,kind:"point",group:i})),
});

test("focus keeps the selected H3 grid and the click evidence separate",()=>{
  for(let n=2; n<=7; n++){
    const point:Coordinate=[94.2,30.067];
    const id=latLngToCell(point[1],point[0],n);
    const target=cellCamera({id,grid:gridSpec("h3",n),point},entry);
    assert.equal(resolution(target.zoom),n);
    assert.deepEqual(target.center,cellToLatLng(id).reverse());
    assert.deepEqual(point,[94.2,30.067]);
  }
  assert.deepEqual(entry.center,[90,27]);
});
test("question framing keeps the antimeridian and unlocated questions honest",()=>{
  assert.equal(questionCamera(question(),entry),undefined);
  const camera=questionCamera(question([179,0],[-179,0]),entry)!;
  assert.ok(Math.abs(camera.center[0])>179);
  assert.ok(camera.zoom>1 && camera.zoom<2.6);
  const wide=questionCamera(question([0,0],[180,0]),entry)!;
  assert.equal(wide.zoom,1);
  assert.ok(wide.center.every(Number.isFinite));
});
