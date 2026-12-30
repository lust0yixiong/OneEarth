import assert from "node:assert/strict";
import test from "node:test";
import {inspectAdvanceHistory, type AdvanceHistoryRow} from "./research-advance-history";

const a = "ca000000-0000-4000-8000-000000000001";
const b = "cb000000-0000-4000-8000-000000000002";
const c = "cc000000-0000-4000-8000-000000000003";
const d = "cd000000-0000-4000-8000-000000000004";
const run = (id: string, parent: string | null, status = "complete"): AdvanceHistoryRow =>
  ({id, parent, status, owned: true, pending: false});
const empty = {blocked: false, active: false, pending: false, effectiveParent: null};
const blocked = {...empty, blocked: true};

test("empty and unsuccessful first attempts still permit the first completed root", () => {
  const attempts = [run(a, null, "failed"), run(b, null, "cancelled")];
  assert.deepEqual(inspectAdvanceHistory([]), empty);
  assert.deepEqual(inspectAdvanceHistory(attempts.slice(0, 1)), empty);
  assert.deepEqual(inspectAdvanceHistory(attempts), empty);
  assert.deepEqual(inspectAdvanceHistory([...attempts, run(c, null)]), {...empty, effectiveParent: c});
});

test("unsuccessful children retain the last completed parent for later attempts", () => {
  const attempts = [run(a, null), run(b, a, "cancelled"), run(c, a, "failed")];
  assert.deepEqual(inspectAdvanceHistory(attempts), {...empty, effectiveParent: a});
  assert.deepEqual(inspectAdvanceHistory([...attempts, run(d, a)]), {...empty, effectiveParent: d});
  assert.deepEqual(inspectAdvanceHistory([...attempts, run(d, c)]), blocked);
});

test("pending work is thread-wide, even when the current head has no pending item", () => {
  const history = Object.freeze([
    Object.freeze({...run(a, null), pending: true}),
    Object.freeze(run(b, a)),
    Object.freeze(run(c, b, "failed")),
  ]);
  assert.deepEqual(inspectAdvanceHistory(history), {...empty, pending: true, effectiveParent: b});
});

test("a single live attempt occupies the conversation without advancing it", () => {
  for (const status of ["planning", "queued", "running"]) {
    assert.deepEqual(inspectAdvanceHistory([run(a, null, status)]), {...empty, active: true});
    assert.deepEqual(inspectAdvanceHistory([run(a, null), run(b, a, status)]),
      {...empty, active: true, effectiveParent: a});
  }
});

test("several live attempts or a completed sibling of an active attempt require review", () => {
  const prior = [run(a, null), run(b, a, "running")];
  assert.deepEqual(inspectAdvanceHistory([...prior, run(c, a, "queued")]), {...blocked, active: true});
  assert.deepEqual(inspectAdvanceHistory([...prior, run(c, a)]), {...blocked, active: true});
  assert.deepEqual(inspectAdvanceHistory([run(a, null), run(b, a), run(c, a, "running")]),
    {...blocked, active: true});
});

test("two completed roots, siblings, missing parents, cycles and gaps never elect a winner", () => {
  for (const history of [
    [run(a, null), run(b, null)],
    [run(a, null), run(b, a), run(c, a), run(d, c)],
    [run(a, b)],
    [run(a, a)],
    [run(b, a), run(a, b)],
    [run(a, null), run(b, c), run(c, a)],
    [run(a, null), run(b, c, "failed")],
    [run(a, null, "cancelled"), run(b, a)],
    [run(a, null), run("", a)],
  ]) assert.deepEqual(inspectAdvanceHistory(history), blocked);
});

test("case variants of the same run cannot introduce a duplicate or hide a branch", () => {
  assert.deepEqual(inspectAdvanceHistory([run(a.toUpperCase(), null), run(b, a)]),
    {...empty, effectiveParent: b});
  assert.deepEqual(inspectAdvanceHistory([run(a, null), run(a.toUpperCase(), a)]), blocked);
  assert.deepEqual(inspectAdvanceHistory([run(a, null), run(b, a), run(c, a.toUpperCase())]), blocked);
});

test("unresolved handoffs, unknown states and ownership gaps cannot silently disappear", () => {
  for (const status of ["handed_off", "unknown", "", "completed"]) {
    assert.deepEqual(inspectAdvanceHistory([run(a, null), run(b, a, status)]), blocked);
  }
  assert.deepEqual(inspectAdvanceHistory([{...run(a, null, "failed"), owned: false}]), blocked);
  const history = [{...run(a, null), owned: false}, {...run(b, a, "queued"), pending: true}];
  assert.deepEqual(inspectAdvanceHistory(history), {...blocked, active: true, pending: true});
});
