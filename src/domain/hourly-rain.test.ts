import { test } from "node:test";
import assert from "node:assert/strict";
import { frames, hourlyResult } from "./hourly-rain";
import { initialSelection, shanghai, validHourlySelection, requestedRank, changeMethod, methodLabel } from "./hourly-selection";
test("ERA5 tile, method and location are independent and never rounded before summing", () => {
  assert.equal(frames.length, 24);
  assert.ok(
    frames.every((frame) => frame.length === 49 * 45 && frame.every((v) => Number.isFinite(v) && v >= 0)),
  );
  for (const [method, result] of [
    ["top", "14.47"],
    ["threshold", "5.60"],
    ["manual", "11.81"],
  ] as const) {
    const region = { ...initialSelection, method, hours: method === "manual" ? [14, 15, 16] : [] };
    assert.equal(hourlyResult(region).sum, "17.10");
    assert.equal(hourlyResult({ ...region, cell: shanghai }).sum, result);
  }
  assert.equal(hourlyResult({ ...initialSelection, method: "manual" }).sum, null);
});
test("only identifiers and checked selection parameters can cross the browser boundary", () => {
  for (const invalid of [
    { dataset: "unknown" },
    { cell: 2205 },
    { hour: 24 },
    { values: [12] },
    { method: "manual", hours: [1, 1] },
    { hours: [9] },
  ])
    assert.equal(validHourlySelection({ ...initialSelection, ...invalid }), false);
});

test("rank edits recompute from original values and preserve the prior turn", () => {
  const next=requestedRank(initialSelection,"把三个小时改为五个小时");
  assert.equal(methodLabel(next),"雨量最大的 5 小时");
  assert.equal(hourlyResult(next).selected.length,5);
  assert.equal(hourlyResult(initialSelection).selected.length,3);
  assert.equal(hourlyResult(next).sum,[...hourlyResult(next).values].sort((a,b)=>b-a).slice(0,5).reduce((a,b)=>a+b,0).toFixed(2));
  assert.equal(requestedRank(next,"计算降水量最大的 4 个小时的累计降水量").count,4);
  for(const q of ["过去五小时","前5小时","比较最强3小时和5小时","不要改成五小时","改为25小时","改为上海附近的五小时"])assert.equal(requestedRank(next,q),next);
  for(const count of [0,25,1.1,"3",null])assert.equal(validHourlySelection({...next,count}),false);
  assert.equal(validHourlySelection({...next,method:"day"}),false);
  assert.equal(validHourlySelection(changeMethod(next,"manual")),true);
});
