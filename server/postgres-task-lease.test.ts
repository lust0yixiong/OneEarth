import assert from "node:assert/strict";
import test from "node:test";
import {forgetTaskLease, renewTaskLease} from "./postgres-task-lease";

const lease = {id: "task", owner: "worker", fence: 7};
const duration = 15_000;
const original = {status: "running", lease_owner: lease.owner, lease_fence: "7"};

// A query double, not a SQL engine. Hold the first call open while the test
// changes the visible task, account or clock. Only the second call may sample it.
function pendingRenewal(accountMode = true) {
  const state = {
    row: {...original} as typeof original | undefined,
    now: 1_000, until: 2_000, enabled: true,
    calls: [] as string[],
  };
  let unlock!: () => void;
  const waiting = new Promise<void>(resolve => { unlock = resolve; });
  const result = renewTaskLease({
    async query(sql, values) {
      const statement = sql.replace(/\s+/g, " ").trim();
      if (!state.calls.length) {
        state.calls.push("lock");
        assert.deepEqual(values, [lease.id]);
        assert.match(statement, /^SELECT status,lease_owner,lease_fence::text FROM runtime_tasks WHERE id=\$1 FOR UPDATE$/);
        await waiting;
        return {rows: state.row ? [state.row] : [], rowCount: state.row ? 1 : 0};
      }
      state.calls.push("update");
      assert.deepEqual(values, [lease.id, lease.owner, lease.fence, duration]);
      assert.equal(statement.match(/clock_timestamp\(\)/g)?.length, 1);
      assert.match(statement, /^WITH tick AS MATERIALIZED \( SELECT floor\(extract\(epoch FROM clock_timestamp\(\)\) \* 1000\)::bigint AS ms \)/);
      assert.match(statement, /UPDATE runtime_tasks SET lease_until=tick\.ms\+\$4::bigint FROM tick WHERE id=\$1 AND lease_owner=\$2 AND lease_fence=\$3 AND status='running' AND lease_until>tick\.ms AND (true|enabled)$/);
      assert.ok(statement.endsWith(accountMode ? " AND enabled" : " AND true"));
      const changed = state.until > state.now && (!accountMode || state.enabled);
      if (changed) state.until = state.now + Number(values[3]);
      return {rows: [], rowCount: changed ? 1 : 0};
    },
  }, lease, duration, alias => {
    assert.equal(alias, "runtime_tasks");
    state.calls.push("policy");
    return accountMode ? "enabled" : "true";
  });
  assert.deepEqual(state.calls, ["lock"]);
  return {state, unlock, result};
}

test("a short wait renews from the post-lock millisecond", async () => {
  const {state, unlock, result} = pendingRenewal();
  state.now = 1_999;
  unlock();
  assert.equal(await result, true);
  assert.equal(state.until, 16_999);
  assert.deepEqual(state.calls, ["lock", "policy", "update"]);
});

test("a wait ending at or beyond the deadline cannot revive the lease", async () => {
  for (const now of [2_000, 2_001, 30_000]) {
    const {state, unlock, result} = pendingRenewal();
    state.now = now;
    unlock();
    assert.equal(await result, false);
    assert.equal(state.until, 2_000);
    assert.deepEqual(state.calls, ["lock", "policy", "update"]);
  }
});

test("replacement, cancellation or disappearance during the wait stops before update", async () => {
  for (const row of [undefined, {...original, lease_owner: "other"},
    {...original, lease_fence: "8"}, {...original, status: "cancelled"}]) {
    const {state, unlock, result} = pendingRenewal();
    state.row = row;
    unlock();
    assert.equal(await result, false);
    assert.deepEqual(state.calls, ["lock"]);
  }
});

test("disablement during a wait is visible to the account guard only", async () => {
  for (const accountMode of [true, false]) {
    const {state, unlock, result} = pendingRenewal(accountMode);
    state.enabled = false;
    unlock();
    assert.equal(await result, !accountMode);
    assert.equal(state.until, accountMode ? 2_000 : 16_000);
  }
  const {state, unlock, result} = pendingRenewal(false);
  state.now = state.until;
  unlock();
  assert.equal(await result, false);
});

test("query failures propagate to the transaction owner without retry", async () => {
  for (const failureAt of [1, 2]) {
    const error = new Error("synthetic query failure");
    let calls = 0;
    await assert.rejects(renewTaskLease({
      async query() {
        if (++calls === failureAt) throw error;
        return {rows: [original], rowCount: 1};
      },
    }, lease, duration, () => "true"), reason => reason === error);
    assert.equal(calls, failureAt);
  }
});

test("only a locked cancellation of this generation carries a cancellation reason",async()=>{
  for(const [status,owner,fence,expected] of [
    ["cancelled",lease.owner,"7",true], ["cancelled",null,"7",true],
    ["cancelled","other","7",false], ["cancelled",lease.owner,"8",false],
    ["complete",lease.owner,"7",false], ["failed",lease.owner,"7",false],
  ] as const){
    let noticed=0,queries=0;
    const ok=await renewTaskLease({async query(){
      queries++;
      return {rows:[{status,lease_owner:owner,lease_fence:fence}],rowCount:1};
    }},lease,duration,()=>"true",()=>noticed++);
    assert.equal(ok,false);assert.equal(queries,1);
    assert.equal(noticed,Number(expected));
  }
});

test("a delayed release or close cannot remove a replacement lease", () => {
  for (const replacement of [{...lease, owner: "other"}, {...lease, fence: 8}]) {
    const owned = new Map([[lease.id, lease]]);
    const closing = [...owned.values()];
    owned.set(lease.id, replacement);
    forgetTaskLease(owned, lease);
    assert.equal(owned.get(lease.id), replacement);
    for (const stale of closing) forgetTaskLease(owned, stale);
    assert.equal(owned.get(lease.id), replacement);
    forgetTaskLease(owned, {...replacement});
    assert.equal(owned.size, 0);
  }
});
