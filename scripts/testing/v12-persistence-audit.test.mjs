import assert from "node:assert/strict";
import {test} from "node:test";
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {comparePersistence, readAndComparePersistence} from "./v12-persistence-audit.mjs";

function fixture() {
  const rows = [], browsers = [];
  for (const engine of ["chromium", "webkit"]) for (const scenario of ["normal", "disconnect"]) {
    const id = engine + "-" + scenario;
    const ops = Array.from({length:scenario === "normal" ? 2 : 1}, (_, i) => ({id:id + "-" + i, status:"complete"}));
    rows.push({run_id:id, thread_id:id+"-thread", turn_id:id+"-turn", terminal:true, status:"complete",
      task_type:"run", started_events:1, finished_events:1, error_events:0, operations:ops, model_phases:[0,1]});
    browsers.push({engine, scenario, report:{scenario, passed:true,
      identity:{runId:id, threadId:id+"-thread", turnId:id+"-turn"}, batches:ops.map(op=>({operationId:op.id}))}});
  }
  return {rows, browsers};
}
test("matches exactly four original runs, six operations and eight phases", () => {
  const {rows,browsers}=fixture();
  assert.deepEqual({...comparePersistence(rows,browsers),matchedRunIds:undefined},
    {passed:true,runs:4,operations:6,modelPhases:8,matchedRunIds:undefined});
});
for (const [name, mutate] of [
  ["duplicate persisted run", f=>{f.rows[1].run_id=f.rows[0].run_id;}],
  ["wrong thread", f=>{f.rows[0].thread_id="wrong";}],
  ["wrong turn", f=>{f.rows[0].turn_id="wrong";}],
  ["nonterminal run", f=>{f.rows[0].terminal=false;}],
  ["duplicate phase", f=>{f.rows[0].model_phases=[0,0,1];}],
  ["wrong operation", f=>{f.rows[0].operations[0].id="foreign";}],
  ["incomplete operation", f=>{f.rows[0].operations[0].status="running";}],
  ["error event", f=>{f.rows[0].error_events=1;}],
  ["missing browser", f=>{f.browsers.pop();}],
  ["duplicate browser run", f=>{f.browsers[1].report.identity=f.browsers[0].report.identity;}],
]) test("rejects "+name, () => {
  const f=fixture();mutate(f);
  assert.throws(()=>comparePersistence(f.rows,f.browsers));
});
test("missing persisted or browser originals fail closed", () => {
  const root=mkdtempSync(join(tmpdir(),"v12-audit-negative-"));
  try {
    assert.throws(()=>readAndComparePersistence(root),{code:"ENOENT"});
    writeFileSync(join(root,"persisted-runs.json"),JSON.stringify(fixture().rows));
    mkdirSync(join(root,"browser"));
    assert.throws(()=>readAndComparePersistence(root),{code:"ENOENT"});
  } finally {rmSync(root,{recursive:true});}
});
