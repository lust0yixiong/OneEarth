import assert from "node:assert/strict";
import test from "node:test";
import { canBoxSelect, clearBoxFilter, completeBoxSelection, currentBoxFilter, type BrushFrame } from "./map-box-selection";

const frame: BrushFrame = { context: "research", scope: "scope", version: "receipt", projection: "frame",
  points: [{ id: "record-a", x: 6, y: 6, visible: true }, { id: "record-b", x: 1, y: 1, visible: false }] };

test("only the exact authorized research frame accepts a brush; 5px cancels and reverse 6px includes the boundary", () => {
  assert.equal(completeBoxSelection(frame, frame, { x: 1, y: 0 }, { x: 6, y: 6 }), undefined);
  assert.deepEqual([...completeBoxSelection(frame, frame, { x: 6, y: 6 }, { x: 0, y: 0 })!.ids], ["record-a"]);
  for (const context of ["catalog", "study32", "haina"] as const) {
    const unavailable = { ...frame, context };
    assert.equal(canBoxSelect(unavailable), false);
    assert.equal(completeBoxSelection(unavailable, unavailable, { x: 0, y: 0 }, { x: 6, y: 6 }), undefined);
  }
  assert.equal(canBoxSelect({ ...frame, points: undefined }), false);
});

test("verified zero clears previous hits, lost or changed capture is unknown, clear restores the entire group without changing checks", () => {
  const checked = new Set(["separately-checked"]);
  const old = completeBoxSelection(frame, frame, { x: 0, y: 0 }, { x: 6, y: 6 });
  const empty = completeBoxSelection(frame, frame, { x: 9, y: 11 }, { x: 16, y: 25 });
  assert.equal(currentBoxFilter(frame, empty)?.size, 0);
  for (const changed of [{ ...frame, version: "revoked" }, { ...frame, scope: "different" }, { ...frame, projection: "next" }]) {
    assert.equal(currentBoxFilter(changed, old), undefined);
    assert.equal(completeBoxSelection(frame, changed, { x: 0, y: 0 }, { x: 6, y: 6 }), undefined);
  }
  assert.equal(currentBoxFilter(frame, clearBoxFilter()), undefined);
  assert.deepEqual([...checked], ["separately-checked"]);
});
