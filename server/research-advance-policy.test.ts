import assert from "node:assert/strict";
import test from "node:test";
import {advanceConflict, type AdvanceFacts} from "./research-advance-policy";

const initial: AdvanceFacts = Object.freeze({
  blocked: false, active: false, pending: false,
  effectiveParent: null, scopeRevision: 0, everAccepted: false,
});
const current: AdvanceFacts = Object.freeze({
  ...initial, effectiveParent: "parent-a", scopeRevision: 7, everAccepted: true,
});
const first = Object.freeze({seenScopeRevision: 0, proofMatches: true});
const next = Object.freeze({previousTaskId: "parent-a", seenScopeRevision: 7, proofMatches: true});

test("a first write requires current proof and an omitted parent", () => {
  assert.equal(advanceConflict(initial, first), undefined);
  assert.equal(advanceConflict(initial, {...first, proofMatches: false}), "ADVANCE_STALE");
  assert.equal(advanceConflict(initial, {...first, previousTaskId: ""}), "ADVANCE_PARENT_CONFLICT");
  assert.equal(advanceConflict({...initial, scopeRevision: 7}, {...first, seenScopeRevision: 7}), undefined);
  assert.equal(advanceConflict(initial, {...first, previousTaskId: "unexpected"}), "ADVANCE_PARENT_CONFLICT");
});

test("after the first run fails, only fresh proof permits another write without a parent", () => {
  const failed = {...initial, everAccepted: true};
  // The caller invalidates the initial proof even though parent and scope are unchanged.
  const oldProof = {...first, proofMatches: false};
  assert.equal(advanceConflict(failed, oldProof), "ADVANCE_STALE");
  assert.equal(advanceConflict(failed, {...first, proofMatches: true}), undefined);
  assert.equal(advanceConflict(failed, {...first, previousTaskId: "failed-run"}), "ADVANCE_PARENT_CONFLICT");
  assert.equal(advanceConflict(failed, {...first, previousTaskId: ""}), "ADVANCE_PARENT_CONFLICT");
});

test("each state gate rejects an otherwise current request", () => {
  assert.equal(advanceConflict({...current, blocked: true}, next), "ADVANCE_READ_ONLY");
  assert.equal(advanceConflict({...current, active: true}, next), "ADVANCE_ACTIVE");
  assert.equal(advanceConflict({...current, pending: true}, next), "ADVANCE_PENDING");
});

test("conflicts take precedence in state, proof, scope and parent order", () => {
  const stale = {previousTaskId: "parent-b", seenScopeRevision: 6, proofMatches: false};
  const pending = {...current, pending: true};
  const active = {...pending, active: true};
  assert.equal(advanceConflict({...active, blocked: true}, stale), "ADVANCE_READ_ONLY");
  assert.equal(advanceConflict(active, stale), "ADVANCE_ACTIVE");
  assert.equal(advanceConflict(pending, stale), "ADVANCE_PENDING");
  assert.equal(advanceConflict(current, stale), "ADVANCE_STALE");
  assert.equal(advanceConflict(current, {...stale, proofMatches: true}), "WORKSPACE_REVISION_CONFLICT");
});

test("the same parent cannot replace proof or an exact nonzero scope revision", () => {
  assert.equal(advanceConflict(current, {...next, proofMatches: false}), "ADVANCE_STALE");
  assert.equal(advanceConflict(current, {...next, proofMatches: 1 as unknown as boolean}), "ADVANCE_STALE");
  for (const seenScopeRevision of [0, 6, 8, "7" as unknown as number]) {
    assert.equal(advanceConflict(current, {...next, seenScopeRevision}), "WORKSPACE_REVISION_CONFLICT");
  }
});

test("only the exact effective parent matches and frozen inputs remain reusable", () => {
  assert.equal(advanceConflict(current, next), undefined);
  assert.equal(advanceConflict(current, {seenScopeRevision: 7, proofMatches: true}), "ADVANCE_PARENT_CONFLICT");
  for (const previousTaskId of ["parent-b", "", "parent-a "]) {
    const request = Object.freeze({...next, previousTaskId});
    assert.equal(advanceConflict(current, request), "ADVANCE_PARENT_CONFLICT");
  }
  assert.equal(advanceConflict(current, next), undefined);
});
