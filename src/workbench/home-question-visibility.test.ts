import assert from "node:assert/strict";
import test from "node:test";
import type { PublishedHomeQuestion } from "../domain/chat-home";
import { questionInView, questionPriority } from "./home-question-visibility";
import { projectQuestion } from "./geo-overlay/question-frame";

const camera = { center: [0, 0] as [number, number], zoom: 1 };
const item: PublishedHomeQuestion = {
  title: "Which study sites share a sampling method?", questionKey: "item", questionVersion: "1",
  source: { namespace: "earthnano", revision: null },
  anchors: [{ kind: "point", point: [45, 20], group: 0 }],
};

test("keep clear of the limb, use current zoom, and prefer complete questions and distinct visible material groups", () => {
  const joint: PublishedHomeQuestion = { ...item,
    anchors: [...item.anchors!, { kind: "coverage", point: [15, 20], group: 1 }] };
  assert.equal(questionInView(item, camera), true);
  assert.equal(questionInView(item, { ...camera, zoom: 2 }), false);
  assert.equal(questionInView(item, { ...camera, center: [-45, 0] }), false);
  assert.equal(questionInView(joint, { ...camera, zoom: 2 }), true);
  assert.ok(questionPriority(joint, camera) > questionPriority(item, camera));
  assert.ok(questionPriority(item, camera) > questionPriority({ ...item, title: "Which …" }, camera));
});

test("occluded endpoints cannot emit a clickable arc or count as visible locations", () => {
  const frame = projectQuestion({
    id: "q", point: [45, 20], title: item.title, open() {},
    anchors: [...item.anchors!, { kind: "coverage", point: [15, 20], group: 1 }],
  }, ([x, y]) => ({ point: { x, y }, visible: true }), { width: 300, height: 320 },
    [{ x: 0, y: 0, width: 25, height: 30 }]);
  assert.equal(frame?.relations.length, 0);
  assert.deepEqual(frame?.callout.detail.rows, ["1 处可见定位 · 共 2 处"]);
});
