import assert from "node:assert/strict";
import test from "node:test";
import { cellToLatLng, gridDisk } from "h3-js";
import type { PublishedHomeQuestion } from "../domain/chat-home";
import { cellAt, gridSpec } from "../domain/grid-input";
import type { Coordinate } from "../domain/types";
import { gridPrompt, gridQuestions, gridUsages, pointLabel } from "./grid-questions";

const catalogue = { generation: "one", revision: "current" };
const head = { current: true, revision: "coverage", doiHead: catalogue, notice: "" };
function select(point: Coordinate, level = 2) {
  const grid = gridSpec("h3", level);
  return { grid, point, id: cellAt(point, grid) };
}
function question(questionKey: string, ...coords: Coordinate[]): PublishedHomeQuestion {
  return { questionKey, questionVersion: "v1", catalogue, title: "Shared title",
    source: { namespace: "earthnano", revision: null },
    anchors: coords.map((point, group) => ({ point, kind: "coverage", group })) };
}

test("one question per identity, local outranks adjacent, distant or unlocated entries stay out", () => {
  const here = select([117, 32]);
  const next = gridDisk(here.id, 1).find(id => id !== here.id)!;
  const [lat, lon] = cellToLatLng(next);
  const left = question("left", [lon, lat], here.point);
  const right = question("right", here.point, [lon, lat]);
  const adjacent = question("adjacent", [lon, lat]);
  const result = gridQuestions(here, [left, right, adjacent, question("far", [0, 0]), question("no data")], head);
  assert.deepEqual(result?.local.map(({ question, anchor }) => [question.questionKey, anchor.point]), [
    ["left", here.point], ["right", here.point],
  ]);
  assert.deepEqual(result?.adjacent.map(({question}) => question.questionKey), ["adjacent"]);
  assert.equal(result?.local[0].question, left);
});

test("a change in H3 resolution recomputes membership, never falls back to a coarse area", () => {
  const here = select([117, 32], 7);
  const anchor = question("test", [117.1, 32.1]);
  assert.equal(gridQuestions(select(here.point, 2), [anchor], head)?.local.length, 1);
  assert.equal(gridQuestions(here, [anchor], head)?.local.length, 0);
});

test("unavailable, incompatible, mixed, duplicate or malformed anchors never become data", () => {
  const here = select([15, -30]);
  const item = question("one", here.point);
  assert.equal(gridQuestions(here, [item]), undefined);
  assert.equal(gridQuestions(here, [item], { ...head, current: false }), undefined);
  assert.equal(gridQuestions(here, [], head), undefined);
  for (const change of [{ revision: "other" }, { generation: "other" }]) {
    assert.equal(gridQuestions(here, [item, { ...question("two", here.point), catalogue: { ...catalogue, ...change } }], head), undefined);
  }
  assert.equal(gridQuestions(here, [item, item], head), undefined);
  assert.equal(gridQuestions(here, [question("invalid", [200, 30])], head), undefined);
  assert.equal(gridQuestions({ ...here, point: [90, 80] }, [item], head), undefined);
});

test("a point-only draft never asserts an adopted scope, even in western or southern hemispheres", () => {
  const here = select([-80, -20]);
  assert.match(gridPrompt(here, false), /80\.000°W\s+20\.000°S 附近/);
  assert.doesNotMatch(gridPrompt(here, false), /采用|网格|时段/);
  assert.match(gridPrompt(here, true), /已采用的网格与时段/);
  assert.doesNotMatch(gridPrompt(here, true), /附近/);
  assert.match(pointLabel([10, 20]), /10\.000°E\s+20\.000°N/);
});

test("product use links require the exact paper and dataset pair, ambiguous tables are hidden", () => {
  const table = { kind: "table" as const, label: "论文用法（本页）", columns: ["论文", "角色与用途", "变量", "研究背景", "论文 ID", "文内数据集 ID", "论文 DOI"], rows: [
    ["Same title", "Study", "Variables", "", "a", "one", ""],
    ["Same title", "Study", "Variables", "", "b", "one", ""],
    [null, "Study", "Variables", "", "c", "one", ""],
  ] };
  const need = { name: "", type: "", product: "", status: "", source: "", detail: "", tabs: [table] };
  const match = { paperId: "a", datasetId: "one", paperTitle: "Same title", question: "A", rqId: "rq" };
  const researchQuestions = [match, { ...match, question: "B", datasetId: "two" }];
  assert.deepEqual(gridUsages({ need, researchQuestions }).map(row => row.questions), [["A"], []]);
  assert.deepEqual(gridUsages({ need: { ...need, tabs: [{...table, columns:[...table.columns].reverse()}] }, researchQuestions }), []);
  assert.deepEqual(gridUsages({ need: { ...need, tabs: [{...table, rows:[table.rows[0].slice(0,6)]}] }, researchQuestions }), []);
  assert.deepEqual(gridUsages({ need: { ...need, tabs: [table, table] }, researchQuestions }), []);
});
