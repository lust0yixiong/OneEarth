import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,rm,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import {PGlite} from "@electric-sql/pglite";
import {requireRuntimeReleaseCompatibility,runtimeOperationRunKey} from "../scripts/runtime-release-schema-guard.mjs";

const release=fileURLToPath(new URL("../",import.meta.url));
const old={writeKey:["run_id","operation_id"]};
const policy="CREATE TABLE runtime_advance_policy(singleton boolean PRIMARY KEY CHECK(singleton), enforced boolean NOT NULL)";
const composite="CREATE TABLE runtime_operation_runs(run_id uuid,operation_id uuid,PRIMARY KEY(run_id,operation_id))";

// Only synthetic declarations and an in-memory engine. Do not start a service
// or inspect installed jobs. The production check must not mutate the DB.
test("an enforced database rejects a key-compatible release without proof-policy support",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"oe-compat-"));
  const db=new PGlite();
  t.after(async()=>{await db.close();await rm(dir,{recursive:true});});
  await mkdir(join(dir,"server"));
  const manifest=join(dir,"server","runtime-operation-run-key.json");
  await writeFile(manifest,JSON.stringify(old));
  await db.exec(composite);
  assert.equal(await runtimeOperationRunKey(db),"composite");
  await requireRuntimeReleaseCompatibility(db,dir);
  assert.equal((await db.query<{p:string|null}>("SELECT to_regclass('runtime_advance_policy') AS p")).rows[0].p,null);
  await db.exec(policy+"; INSERT INTO runtime_advance_policy VALUES(true,false)");
  await requireRuntimeReleaseCompatibility(db,dir);
  await db.exec("UPDATE runtime_advance_policy SET enforced=true");
  await assert.rejects(requireRuntimeReleaseCompatibility(db,dir),/策略|推进|证明/);
  await requireRuntimeReleaseCompatibility(db,release);
  for(const advancePolicy of [null,true,1,"runtime_advance_policy.v2"]){
    await writeFile(manifest,JSON.stringify({...old,advancePolicy}));
    await assert.rejects(requireRuntimeReleaseCompatibility(db,dir));
  }
  await writeFile(manifest,JSON.stringify({writeKey:["run_id"],advancePolicy:"runtime_advance_policy.v1"}));
  await assert.rejects(requireRuntimeReleaseCompatibility(db,dir),/主键/);
  await writeFile(manifest,"{");
  await assert.rejects(requireRuntimeReleaseCompatibility(db,dir));
  assert.deepEqual((await db.query("SELECT * FROM runtime_advance_policy")).rows,[{singleton:true,enforced:true}]);
});

test("proof-policy checks also apply before composite keys exist and do not silently repair missing state",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"oe-legacy-"));
  const db=new PGlite();
  t.after(async()=>{await db.close();await rm(dir,{recursive:true});});
  assert.equal(await runtimeOperationRunKey(db),"absent");
  await requireRuntimeReleaseCompatibility(db,dir);
  await db.exec(policy);
  await assert.rejects(requireRuntimeReleaseCompatibility(db,release));
  assert.deepEqual((await db.query("SELECT * FROM runtime_advance_policy")).rows,[]);
  await db.exec("INSERT INTO runtime_advance_policy VALUES(true,true)");
  await assert.rejects(requireRuntimeReleaseCompatibility(db,dir));
  await requireRuntimeReleaseCompatibility(db,release);
  await db.exec("CREATE TABLE runtime_operation_runs(run_id uuid PRIMARY KEY)");
  assert.equal(await runtimeOperationRunKey(db),"single");
  await assert.rejects(requireRuntimeReleaseCompatibility(db,dir));
  await requireRuntimeReleaseCompatibility(db,release);
  await db.exec("CREATE SCHEMA alternate;CREATE TABLE alternate.runtime_advance_policy(singleton boolean,enforced boolean)");
  await assert.rejects(requireRuntimeReleaseCompatibility(db,release),/推进策略/);
  await db.exec("DROP TABLE alternate.runtime_advance_policy;SET search_path TO alternate");
  await assert.rejects(requireRuntimeReleaseCompatibility(db,release),/推进策略/);
  await db.exec("RESET search_path;ALTER TABLE runtime_operation_runs RENAME COLUMN run_id TO unexpected_key");
  await assert.rejects(requireRuntimeReleaseCompatibility(db,release),/主键/);
  assert.deepEqual((await db.query("SELECT * FROM runtime_advance_policy")).rows,[{singleton:true,enforced:true}]);
});
