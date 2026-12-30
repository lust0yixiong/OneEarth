import assert from "node:assert/strict";
import test from "node:test";
import {pendingConflict} from "./advance-pending";

const first = "10000000-0000-4000-8000-000000000001";
const second = "10000000-0000-4000-8000-000000000002";
const consumed = "10000000-0000-4000-8000-000000000003";
const sibling = "10000000-0000-4000-8000-000000000004";
const chain = new Set([first, second, consumed]);

test("empty tool sets match even when the chain has other runs", () => {
  assert.equal(pendingConflict([], [], new Set<string>()), undefined);
  assert.equal(pendingConflict([], [], chain), undefined);
  assert.equal(pendingConflict([first], [first], chain), undefined);
});

test("an exact permutation matches without changing inputs", () => {
  const pending = Object.freeze([first, second]);
  const supplied = Object.freeze([second, first]);
  const allowed = new Set(chain);
  assert.equal(pendingConflict(pending, supplied, allowed), undefined);
  assert.equal(pendingConflict(pending, supplied, allowed), undefined);
  assert.deepEqual(pending, [first, second]);
  assert.deepEqual(supplied, [second, first]);
  assert.deepEqual([...allowed], [first, second, consumed]);
});

test("missing, extra and already consumed replies are rejected", () => {
  assert.equal(pendingConflict([first], [], chain), "ADVANCE_PENDING");
  assert.equal(pendingConflict([first, second], [second], chain), "ADVANCE_PENDING");
  assert.equal(pendingConflict([], [consumed], chain), "ADVANCE_PENDING");
  assert.equal(pendingConflict([first], [first, consumed], chain), "ADVANCE_PENDING");
  assert.equal(pendingConflict([first, second], [first, consumed], chain), "ADVANCE_PENDING");
});

test("neither pending nor supplied duplicates may collapse to a match", () => {
  assert.equal(pendingConflict([first, first], [first], chain), "ADVANCE_PENDING");
  assert.equal(pendingConflict([first], [first, first], chain), "ADVANCE_PENDING");
  assert.equal(pendingConflict([first, first], [first, first], chain), "ADVANCE_PENDING");
  assert.equal(pendingConflict([first, second], [first, first], chain), "ADVANCE_PENDING");
});

test("a sibling on either side blocks even an otherwise exact match", () => {
  assert.equal(pendingConflict([sibling], [], chain), "ADVANCE_READ_ONLY");
  assert.equal(pendingConflict([], [sibling], chain), "ADVANCE_READ_ONLY");
  assert.equal(pendingConflict([first, sibling], [sibling, first], chain), "ADVANCE_READ_ONLY");
  assert.equal(pendingConflict([first], [first], new Set<string>()), "ADVANCE_READ_ONLY");
});

test("chain membership takes precedence over count and duplicate conflicts", () => {
  assert.equal(pendingConflict([first, first], [sibling], chain), "ADVANCE_READ_ONLY");
  assert.equal(pendingConflict([sibling, first], [first, first], chain), "ADVANCE_READ_ONLY");
  assert.equal(pendingConflict([first], [first, first, sibling], chain), "ADVANCE_READ_ONLY");
});
