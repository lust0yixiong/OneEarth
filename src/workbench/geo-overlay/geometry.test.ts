import assert from "node:assert/strict";
import test from "node:test";
import { groupGeoEndpoints, hitGeoOverlay, placeEndpointLabel, placeGeoCallout, placeGeoFloatCard, visibleGeoRelations } from "./geometry";
import type { GeoEndpoint, GeoProjection, GeoRect, GeoRelation } from "./types";

const size = { width: 400, height: 320 };
const projected = (x: number, y: number, visible = true): GeoProjection => ({ point: { x, y }, visible });
const label = { size, box: { width: 100, height: 30 }, anchor: projected(200, 160) };
const a: GeoEndpoint = { id: "a", side: "A", cellKey: "one", label: "A", projection: projected(180, 160) };
const b: GeoEndpoint = { id: "b", side: "B", cellKey: "one", label: "B", projection: projected(181, 160) };
const relation: GeoRelation = {
  id: "shared", role: "shared-doi", label: "Shared",
  segments: [[{ x: -20, y: 120 }, { x: 420, y: 120 }]],
};

test("callout prefers the original north position, then the first clear weighted candidate", () => {
  assert.deepEqual(placeGeoCallout(label), { x: 150, y: 112, width: 100, height: 30, direction: "N" });
  const north: GeoRect = { x: 194, y: 80, width: 12, height: 62 };
  assert.equal(placeGeoCallout({ ...label, occluders: [north] })?.direction, "W");
  const west: GeoRect = { x: 70, y: 148, width: 120, height: 18 };
  const east: GeoRect = { x: 211, y: 149, width: 110, height: 20 };
  assert.equal(placeGeoCallout({ ...label, occluders: [north, west, east] })?.direction, "S");
  const centerNode = projected(200, 120);
  assert.equal(placeGeoCallout({ ...label, nodes: [centerNode] })?.direction, "W");
  assert.equal(placeGeoCallout({ ...label, nodes: [{ ...centerNode, visible: false }] })?.direction, "N");
});

test("callout can use a diagonal when four axis candidates collide with projected nodes", () => {
  const nodes = [projected(158, 124), projected(157, 199), projected(115, 161), projected(268, 153)];
  assert.match(placeGeoCallout({ ...label, nodes })?.direction ?? "", /^(NW|NE|SW|SE)$/);
});

test("narrow or extreme projections never put a callout outside the safe viewport", () => {
  const narrow = { width: 320, height: 220 };
  for (const x of [0, 1, 160, 319, 320]) {
    for (const y of [0, 1, 110, 219, 220]) {
      const placement = placeGeoCallout({ size: narrow, box: { width: 286, height: 44 }, anchor: projected(x, y) });
      assert.ok(placement);
      assert.ok(placement.x >= 10 && placement.x + placement.width <= 310);
      assert.ok(placement.y >= 12 && placement.y + placement.height <= 208);
    }
  }
  assert.equal(placeGeoCallout({ ...label, anchor: projected(-1, 160) }), undefined);
  assert.equal(placeGeoCallout({ ...label, anchor: projected(200, 160, false) }), undefined);
  assert.equal(placeGeoCallout({ ...label, anchor: projected(NaN, 160) }), undefined);
  assert.equal(placeGeoCallout({ ...label, box: { width: 390, height: 44 } }), undefined);
  assert.equal(placeGeoCallout({ ...label, occluders: [{ x: 0, y: 0, ...size }] }), undefined);
});

test("float card anchors to the actual callout box and flips above at the bottom edge", () => {
  const anchor = projected(150, 160);
  const box = { width: 120, height: 55 };
  const calloutBox = { x: 110, y: 128, width: 180, height: 44 };
  assert.deepEqual(placeGeoFloatCard({ size, box, anchor, calloutBox }), { ...box, x: 110, y: 180, direction: "S" });
  assert.equal(placeGeoFloatCard({ size, box, anchor, calloutBox: { ...calloutBox, y: 260 } })?.y, 197);
  assert.equal(placeGeoFloatCard({ size, box, anchor, role: "grid" })?.y, 140);
  assert.equal(placeGeoFloatCard({ size, box, anchor, role: "shared-doi" })?.y, 136);
  assert.equal(placeGeoFloatCard({ size, box, anchor, occluders: [{ x: 145, y: 155, width: 10, height: 10 }] }), undefined);
  assert.equal(placeGeoFloatCard({ size, box, anchor: projected(396, 160) })?.direction, "W");
});

test("endpoint capsule can route around an existing label without covering its own marker", () => {
  const northBox = { x: 184, y: 113, width: 24, height: 39 };
  const placement = placeEndpointLabel({ ...label, occluders: [northBox] });
  assert.equal(placement?.direction, "NE");
  assert.ok(placement.x > label.anchor.point.x);
  assert.equal(placeEndpointLabel({ ...label, occluders: [{ x: 0, y: 0, ...size }] }), undefined);
});

test("same cell has one drawing position and keeps two independently selectable endpoints", () => {
  const grouped = groupGeoEndpoints([b, a], size);
  assert.equal(grouped.length, 1);
  assert.deepEqual(grouped[0].point, a.projection.point);
  assert.deepEqual(grouped[0].endpoints, [a, b]);
  assert.deepEqual(hitGeoOverlay({ size, endpoints: [a, b] }, a.projection.point), {
    kind: "endpoints", endpoints: [{ kind: "endpoint", id: "a", side: "A" }, { kind: "endpoint", id: "b", side: "B" }],
  });
  assert.equal(groupGeoEndpoints([a, { ...b, cellKey: "two", projection: a.projection }], size).length, 2);
  assert.deepEqual(hitGeoOverlay({ size, endpoints: [a, { ...b, projection: projected(181, 160, false) }] }, a.projection.point),
    { kind: "endpoint", id: "a", side: "A" });
});

test("projected relation clips at map edges and each chrome obstacle with no synthetic join", () => {
  const occluders = [{ x: 140, y: 100, width: 55, height: 35 }, { x: 180, y: 105, width: 87, height: 35 }];
  const [visible] = visibleGeoRelations(size, [relation], occluders);
  assert.deepEqual(visible.runs, [
    [{ x: 0, y: 120 }, { x: 140, y: 120 }],
    [{ x: 267, y: 120 }, { x: 400, y: 120 }],
  ]);
  assert.equal(hitGeoOverlay({ size, relations: [relation], occluders }, { x: 160, y: 120 }), undefined);
  assert.equal(hitGeoOverlay({ size, relations: [relation], occluders }, { x: 210, y: 145 }), undefined);
  assert.deepEqual(hitGeoOverlay({ size, relations: [relation], occluders }, { x: 280, y: 120 }), { kind: "relation", id: "shared" });
});

test("gaps, zero-length pieces and nonfinite points never create a drawable or hittable edge", () => {
  const broken: GeoRelation = {
    ...relation,
    segments: [[{ x: 10, y: 120 }, { x: 20, y: 120 }, { x: NaN, y: 120 }, { x: 120, y: 120 }],
      [{ x: 120, y: 120 }, { x: 120, y: 120 }], [{ x: 290, y: 120 }, { x: 350, y: 120 }]],
  };
  assert.equal(visibleGeoRelations(size, [broken])[0].runs.length, 2);
  assert.equal(hitGeoOverlay({ size, relations: [broken] }, { x: 150, y: 120 }), undefined);
  assert.equal(visibleGeoRelations(size, [{ ...broken, segments: [broken.segments[1]] }]).length, 0);
});

test("gold is in front of teal, with touch tolerance applied only to visible input", () => {
  const topic: GeoRelation = { ...relation, id: "gold", role: "topic" };
  const frame = { size, relations: [relation, topic] };
  assert.deepEqual(hitGeoOverlay(frame, { x: 150, y: 120 }), { kind: "relation", id: "gold" });
  assert.equal(hitGeoOverlay(frame, { x: 150, y: 143 }), undefined);
  assert.deepEqual(hitGeoOverlay(frame, { x: 150, y: 143 }, "touch"), { kind: "relation", id: "gold" });
  assert.equal(hitGeoOverlay(frame, { x: -1, y: 120 }, "touch"), undefined);
});

test("points alone do not supply a relationship and the background cap does not suppress gold", () => {
  const other = { ...b, cellKey: "two", projection: projected(280, 160) };
  assert.equal(hitGeoOverlay({ size, endpoints: [a, other] }, { x: 230, y: 160 }), undefined);
  const shared = Array.from({ length: 7 }, (_, i) => ({ ...relation, id: String(i) }));
  const topic: GeoRelation = { ...relation, id: "gold", role: "topic" };
  assert.deepEqual(visibleGeoRelations(size, [...shared, topic]).map(({ relation }) => relation.id),
    ["0", "1", "2", "3", "4", "gold"]);
});

test("comparison label avoids the translucent reader and divider without moving the real point",()=>{
  const point=projected(128,316);
  const divider={x:0,y:0,width:139,height:900};
  const label=placeEndpointLabel({size:{width:850,height:900},anchor:point,box:{width:68,height:24},occluders:[divider]});
  assert.ok(label && label.x>divider.width);
  assert.equal(point.point.x,128);
});
