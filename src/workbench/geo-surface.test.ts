import test from "node:test";
import assert from "node:assert/strict";
import { globeRadius, productColor, surfaceColor } from "./geo-surface";
import { projectQuestion } from "./geo-overlay/question-frame";
import type { PublishedQuestionAnchor } from "../domain/chat-home";

test("the globe follows V2.1 dimensions and never clips a pole", () => {
  assert.ok(Math.abs(globeRadius(705, 824) - 339.105) < .001);
  assert.ok(Math.abs(globeRadius(362, 370) - 173.398) < .001);
  assert.ok(globeRadius(704, 260) < 130);
});

test("product colours have their own scale; heat cells and publication gaps cannot borrow it", () => {
  const cells = new Map([["zero", 0], ["measured", 32], ["notInFrame", 4]]);
  for (const bad of [-1, 0, .8, undefined, Infinity, NaN]) assert.equal(productColor(bad), undefined);
  assert.equal(new Set([1, 2, 4, 8, 16, 32].map(productColor)).size, 6);
  assert.equal(productColor(63), productColor(32));
  assert.equal(surfaceColor("zero", "frame", undefined, cells), undefined);
  assert.equal(surfaceColor("unknown", "frame", undefined, cells), undefined);
  assert.equal(surfaceColor("measured", "frame", undefined, cells), productColor(32));
  const intensity = { viewportKey: "frame", bands: new Map([["measured", -1], ["zero", 22]]) };
  assert.equal(surfaceColor("measured", "frame", intensity, cells), undefined);
  assert.equal(surfaceColor("notInFrame", "frame", intensity, cells), undefined);
  assert.equal(surfaceColor("zero", "frame", intensity, cells), "rgb(74,179,145)");
  assert.equal(surfaceColor("zero", "stale", intensity, cells), undefined);
});

test("a published question only links distinct front-visible groups; an off-screen first anchor yields to a visible peer", () => {
  const anchors: PublishedQuestionAnchor[] = [
    { point: [5, 2], kind: "point", group: 0 },
    { point: [45, 4], kind: "point", group: 1 },
    { point: [65, 27], kind: "coverage", group: 1 },
    { point: [110, 22], kind: "point", group: 2 },
  ];
  const project = ([x, y]: [number, number]) => ({ point: { x, y }, visible: x > 10 });
  const size = { width: 175, height: 100 };
  const q = { id: "q", title: "question", point: anchors[0].point, anchors, open() {} };
  const frame = projectQuestion(q, project, size, []);
  assert.equal(frame?.callout.anchor.point.x, 45);
  assert.equal(frame?.relations.length, 1);
  assert.equal(frame?.relations[0].role, "topic");
  assert.equal(projectQuestion({ ...q, anchors: anchors.slice(0, 3) }, project, size, [])?.relations.length, 0);
  assert.equal(projectQuestion(q, project, size, [{ x: 0, y: 0, ...size }]), undefined);
});
