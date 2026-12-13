import { test } from "node:test";
import assert from "node:assert/strict";
import { validBrowserTurnFrame } from "./turn-context";
import { readAnswerSelection } from "./answer-selection";

const original = { taskId: "6038cb32-72aa-4699-b1ec-d740b645bf21", table: 0, rows: [0] };
test("answer selection does not accept inline data, duplicates, invalid or unbounded row identifiers", () => {
  const valid = (answerSelection: unknown) => validBrowserTurnFrame({ version: 1, answerSelection });
  assert.equal(valid(original), true);
  for (const change of [
    { taskId: "local" },
    { rows: [] },
    { rows: [0, 0] },
    { rows: [-1] },
    { data: [["1"]] },
    { column: 0 },
    { rows: Array.from({ length: 33 }, (_, i) => i) },
  ]) {
    assert.equal(valid({ ...original, ...change }), false);
  }
});
test("answer selection is bound to the exact table, skips fenced samples and refuses malformed rows", () => {
  const table = "|列 A|列 B|\n|---|---|\n|a|b|";
  assert.deepEqual(readAnswerSelection("```\n" + table + "\n```\n" + table, original), [
    ["列 A", "列 B"],
    ["a", "b"],
  ]);
  assert.equal(readAnswerSelection(table, { ...original, table: 1 }), undefined);
  assert.equal(readAnswerSelection(table, { ...original, column: 2 }), undefined);
  assert.equal(readAnswerSelection(table + "more|extra|", original), undefined);
});
