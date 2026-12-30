import { strict as assert } from "node:assert";
import test from "node:test";
import type { Coordinate } from "../../domain/types";
import { hitGeoOverlay, placeGeoCallout } from "./geometry";
import { projectQuestion, type MapQuestion } from "./question-frame";

const size = {width:600,height:480};
const project = ([x,y]:Coordinate) => ({point:{x:x*3,y:420-y*4},visible:true});
const points:Coordinate[] = [[40,40],[65,15],[100,45],[130,15]];
const q:MapQuestion = {
  id:"test", point:points[0], title:"冰川变化对下游径流有什么影响？", original:"How does glacier change affect runoff downstream?",
  anchors:points.map((point,group) => ({point,group,kind:"point"})), open() {},
};

test("golden foreground uses one visible hub and preserves both titles without introducing material relations", () => {
  const frame = projectQuestion(q,project,size,[])!;
  assert.equal(frame.relations.length,3);
  assert.equal(frame.callout.detail.title,q.title);
  assert.ok(frame.callout.detail.note?.includes(q.original!));
  for (const relation of frame.relations) {
    assert.equal(relation.role,"topic");
    assert.deepEqual(relation.segments[0][0],frame.callout.anchor.point);
    assert.deepEqual(relation.detail,frame.callout.detail);
  }
  const repeated = projectQuestion({...q,original:q.title,anchors:q.anchors!.map(item => ({...item,group:0}))},project,size,[])!;
  assert.equal(repeated.relations.length,0);
  assert.equal(repeated.callout.detail.note,undefined);
});

test("leader hits select only the current question, never an obstructed or previous label", () => {
  const {callout} = projectQuestion(q,project,size,[])!;
  const leaders = {id:q.id,lines:[[{x:120,y:260},{x:180,y:260}]]} as const;
  const frame = {size,callout,leaders};
  const point = {x:150,y:260};
  assert.deepEqual(hitGeoOverlay(frame,point),{kind:"callout",id:q.id});
  assert.equal(hitGeoOverlay({...frame,leaders:{...leaders,id:"old"}},point),undefined);
  assert.equal(hitGeoOverlay({...frame,occluders:[{x:145,y:255,width:20,height:20}]},point),undefined);
});

test("callout avoids the active golden curve while retaining a stable direction if still clear", () => {
  const anchor = {visible:true,point:{x:300,y:260}};
  const input = {size,anchor,box:{width:180,height:46}};
  assert.equal(placeGeoCallout(input)?.direction,"N");
  assert.equal(placeGeoCallout({...input,previous:"E"})?.direction,"E");
  const clear = placeGeoCallout({...input,paths:[{x:300,y:230}]});
  assert.notEqual(clear?.direction,"N");
});
