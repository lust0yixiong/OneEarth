import assert from "node:assert/strict";
import { test } from "node:test";
import { bindAnswerSelection } from "./runtime-answer-selection";
const taskId = "6038cb32-72aa-4699-b1ec-d740b645bf21";
const ref = { taskId, table: 0, rows: [1, 0], column: 1 };
const text = "|时长|雨量|备注|\n|---|---|---|\n|3|6|a|\n|12|24|b|";
const history = [{ role: "assistant", text }];
const authorized = { protectedObservationParent: false, history };
test("executor uses authorized question parent or sealed projected delivery, never unrelated history", () => {
  const expected = [
    ["时长", "雨量"],
    ["12", "24"],
    ["3", "6"],
  ];
  assert.deepEqual(bindAnswerSelection(ref, authorized, taskId)?.data, expected);
  const researchContext = {
    sourceRunId: taskId,
    sourceTurnId: "turn",
    version: "published",
    items: [],
    latestDelivery: text,
  };
  assert.deepEqual(
    bindAnswerSelection(ref, { ...authorized, history: [], researchContext }, taskId, taskId)?.data,
    expected,
  );
  assert.equal(bindAnswerSelection(ref, authorized, "unrelated"), undefined);
  assert.equal(bindAnswerSelection(ref, authorized, taskId, "unrelated"), undefined);
  assert.equal(
    bindAnswerSelection(ref, { ...authorized, protectedObservationParent: true }, taskId),
    undefined,
  );
  assert.equal(bindAnswerSelection(ref, { ...authorized, history: [] }, taskId), undefined);
});
