import assert from "node:assert/strict";
import {createHash, randomUUID} from "node:crypto";
import {spawnSync} from "node:child_process";
import {existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync} from "node:fs";
import {dirname, join, resolve, sep} from "node:path";

import * as platform from "./platform-acceptance.mjs";
import {linuxStages as stages} from "./platform-acceptance.mjs";
export {stages};
export const schema = "oneearth.linux/1";
export const digest = data => createHash("sha256").update(data).digest("hex");
const groups = ["cases","scenarios","extensions"];
const stageOf = row => row.suite ?? row.stage;

export function linuxPlan(plan) {
  assert.equal(plan.platform, "linux");
  assert.match(plan.manifestSha256, /^[a-f0-9]{64}$/);
  const ids = new Set();
  for (const key of groups) {
    assert.ok(Array.isArray(plan[key]));
    for (const item of plan[key]) {
      assert.ok(typeof item.id === "string" && item.id && !ids.has(item.id), "Missing or duplicate ID");
      assert.ok(stages.includes(stageOf(item)), "Unknown Linux stage");
      ids.add(item.id);
    }
  }
  for (const suite of ["boundary","default","pg","control"]) assert.ok(plan.cases.some(row => row.suite === suite), suite);
  assert.deepEqual(new Set(plan.scenarios.map(row => row.id)), new Set("D01 P01 P02 P03 P04 P05 F01 F02 F03 F04 F05 F06 T01 T02 X01 X02".split(" ")));
  for (const row of plan.scenarios) assert.equal(row.stage, /^P|^D/.test(row.id) ? "publication" : row.id.startsWith("F") ? "F" : "TX");
  assert.equal(plan.extensions.length, 174);
  for (const row of plan.extensions) {
    assert.equal(row.stage, "publication");
    assert.equal(row.id, ["P03",row.phase,row.subject,row.variant].join("/"));
  }
  return {...plan, schema, stages:stages.map(id=>({id}))};
}

// Preserve each independent cause. Never inspect expected negative-test payloads
// as if they were execution status flags.
export function conflicts(value, where, check = platform.executionErrors) {
  const reasons = new Set();
  for (const k of ["error","signal","interrupted","aborted","todo","cancelled","filtered","cleanupError"])
    if (value[k]) reasons.add(where+"."+k);
  for (const k of ["errors","cleanupErrors","unexecuted","failures"]) {
    if (!Object.hasOwn(value,k)) continue;
    if (!Array.isArray(value[k])) reasons.add(where+"."+k);
    else value[k].forEach((_,i)=>reasons.add(where+"."+k+"["+i+"]"));
  }
  if (Object.hasOwn(value,"exit") && value.exit!==0) reasons.add(where+".exit");
  if (Object.hasOwn(value,"cleanup") && value.cleanup!==true) reasons.add(where+".cleanup");
  if (Object.hasOwn(value,"passed") && value.passed!==true) reasons.add(where+".passed");
  if (value.status && !["passed","skipped"].includes(value.status)) reasons.add(where+".status");
  if (typeof check==="function") for (const error of check(value,where)) reasons.add(error);
  return [...reasons];
}

export function reconcile(items, results, check) {
  const pending = new Map(items.map(row => [row.id, row]));
  const failures = [];
  for (const result of results) {
    const problems = conflicts(result, result.id, check);
    failures.push(...problems);
    const row = pending.get(result.id);
    if (!row) { failures.push("Unexpected or duplicate ID: " + result.id); continue; }
    pending.delete(row.id);
    const fields = row.suite ? ["suite","file","name","occurrence"] : row.variant ? ["phase","subject","variant"] : ["stage"];
    for (const k of ["exit","exitCode"]) if (Object.hasOwn(result,k)) row[k]=result[k];
    const valid = fields.every(key => row[key] === result[key]) && ["passed","failed","skipped","unexecuted"].includes(result.status);
    row.status = valid ? result.status : "failed";
    row.reason = valid ? result.reason ?? "" : "Identity or status mismatch";
    if (problems.length && ["passed","skipped"].includes(row.status)) {
      row.status = "failed";
      row.reason = problems.join(", ");
    }
    if (row.status === "skipped" && !approved(row)) failures.push("Unapproved skip: " + row.id);
    if (row.status === "failed" || row.status === "unexecuted") failures.push(row.id);
  }
  for (const row of pending.values()) failures.push("Missing: " + row.id);
  return failures;
}

function approved(row) {
  return (row.suite==="default" && row.condition==="pg" && row.reason==="pg") ||
    (row.suite==="pg" && row.condition==="v10-replay" && row.reason==="ONEEARTH_WORK_PLAN_REPLAY_FILE");
}

function bytesAt(path) {
  const info=lstatSync(path);
  assert.ok(realpathSync(path)===path && info.isFile() && info.nlink===1 && info.size>0,"Invalid evidence path");
  return readFileSync(path);
}

export function verifyReceipt(directory, request, status) {
  const bytes = bytesAt(join(directory,"result.json"));
  const receipt = JSON.parse(bytes);
  const problems = conflicts(receipt,"result");
  for (const key of ["executor","execution","stageResult"])
    if (receipt[key]) problems.push(...conflicts(receipt[key],key));
  assert.ok(Array.isArray(receipt.results));
  for (const row of receipt.results) problems.push(...conflicts(row,row.id));
  for (const k of ["nonce","schema","stage","identity","manifestSha256"]) assert.deepEqual(receipt[k], request[k], "Invalid receipt: "+k);
  assert.deepEqual(JSON.parse(bytesAt(join(directory,"request.json"))), request,"Request changed");
  assert.ok(request.nonce && Array.isArray(receipt.command) && receipt.command.length && receipt.command.every(v=>typeof v==="string" && v.trim()));
  if (receipt.exit!==status) problems.push("Process exit does not match receipt");
  assert.ok(Array.isArray(receipt.artifacts) && receipt.artifacts.length);
  const files = new Map();
  for (const artifact of receipt.artifacts) {
    const name=artifact.file;
    assert.match(name,/^[a-zA-Z0-9_-]+\.(?:json|txt|tap|jsonl)$/);
    assert.ok(!["request.json","result.json"].includes(name) && !files.has(name));
    const data=bytesAt(join(directory,name));
    assert.ok(artifact.bytes===data.length && artifact.sha256===digest(data),"Artifact bytes changed");
    files.set(name,data);
  }
  // The executor attaches a redacted assertion record. The transport response
  // alone cannot supply a missing observation or change an observed outcome.
  const byId = new Map(request.items.map(row=>[row.id,row]));
  const seen = new Set();
  for (const [name,data] of files) {
    if (!receipt.results.some(row=>row.artifact===name) && name!=="raw.json") continue;
    const raw=JSON.parse(data);
    for (const k of ["schema","stage","nonce","identity","manifestSha256","exit","cleanup","passed","command"])
      assert.deepEqual(raw[k],receipt[k],"Raw assertion mismatch: "+k);
    problems.push(...conflicts(raw,name));
    assert.ok(Array.isArray(raw.results));
    for (const observation of raw.results) {
      problems.push(...conflicts(observation,name+"/"+observation.id));
      assert.ok(!seen.has(observation.id),"Repeated observation");
      seen.add(observation.id);
      const row=receipt.results.find(item=>item.id===observation.id);
      assert.ok(row && row.artifact===name && byId.has(row.id),"Unbound observation");
      for (const [k,v] of Object.entries(byId.get(row.id))) assert.equal(row[k],v,"Wrong identity: "+k);
      assert.deepEqual(observation,row,"Raw observation changed");
    }
  }
  assert.ok(files.has("raw.json") && seen.size===byId.size && receipt.results.length===seen.size,"Incomplete evidence");
  return {...receipt, exit:status, problems:[...new Set(problems)],
    evidence:{file:request.stage+"/result.json", sha256:digest(bytes), bytes:bytes.length}};
}

export function invoke({root, executor, directory, request}) {
  const file = join(directory, "request.json");
  writeFileSync(file, JSON.stringify(request), {flag:"wx", mode:0o600});
  const child = spawnSync(executor, [file], {cwd:root, env:{HOME:process.env.HOME, PATH:process.env.PATH, LANG:"C"},
    stdio:"ignore", timeout:7_200_000});
  if (child.error || child.signal) throw Error("Executor did not exit normally");
  return verifyReceipt(directory, request, child.status);
}

export function newOutput(root, destination) {
  const source = realpathSync(root);
  const output = resolve(destination);
  const parent = dirname(output);
  assert.equal(parent,realpathSync(parent),"Use the canonical parent directory");
  assert.ok(output!==source && !output.startsWith(source+sep),"Output inside the source tree");
  const owner = lstatSync(parent);
  assert.ok(owner.isDirectory() && owner.uid===process.getuid() && !(owner.mode & 0o022),"Use an owned, private parent");
  for (let dir=parent;;dir=dirname(dir)) {
    for (const name of ["report.json","SHA256SUMS",".git"]) assert.ok(!existsSync(join(dir,name)),"Protected parent");
    if (dirname(dir)===dir) break;
  }
  mkdirSync(output,{mode:0o700});
  const dir = lstatSync(output);
  const current = lstatSync(parent);
  assert.ok(dir.isDirectory() && dir.uid===owner.uid && !(dir.mode & 0o077) && realpathSync(output)===output
    && current.ino===owner.ino && current.dev===owner.dev,"Output ownership changed");
  return output;
}

export function runLinux({root, executor, output, identity, plan, stage, verify, validate, execute = invoke}) {
  output = newOutput(root, output);
  const report = {...plan, identity:null, identityAfter:null, selectedStage:stage ?? null, passed:false, failures:[], cleanup:false,
    stages:stages.map(id => ({id,status:"unexecuted",reason:stage && stage!==id ? "Not selected" : "Dependency not reached",command:[],exit:null,evidence:null,cleanup:null}))};
  for (const group of groups) report[group] = plan[group].map(item =>
    ({...item,status:"unexecuted",reason:stage && stageOf(item)!==stage ? "Not selected" : "No result",evidence:null}));
  const all = groups.flatMap(k => report[k]);
  function save() {
    report.skips = all.filter(row => row.status==="skipped").map(({id,reason}) => ({id,reason}));
    report.unexecuted = [...report.stages,...all].filter(row => row.status==="unexecuted").map(row => row.id);
    const path = join(output,"report.tmp");
    writeFileSync(path, JSON.stringify(report,null,2)+"\n", {mode:0o600,flag:"wx"});
    renameSync(path,join(output,"report.json"));
  }
  save();
  try {
    report.identity = verify();
    if (Object.hasOwn(plan,"selectedStage")) assert.equal(plan.selectedStage,stage??null);
    assert.deepEqual(report.identity,identity,"Wrong revision before execution");
    for (const step of report.stages) {
      if (stage && step.id!==stage) continue;
      const directory = join(output, step.id);
      mkdirSync(directory,{mode:0o700});
      const items = all.filter(row => stageOf(row)===step.id);
      const request = {schema, stage:step.id, nonce:randomUUID(), identity, manifestSha256:plan.manifestSha256,
        selected:stage ?? null, items:groups.flatMap(g=>plan[g]).filter(r=>stageOf(r)===step.id)};
      step.status = "failed";
      step.reason = "Stage execution failed";
      const result = execute({root,executor,directory,request});
      for (const k of ["command","exit","cleanup","evidence"]) step[k]=result[k];
      for (const row of items) row.evidence = result.evidence;
      const errors = [...new Set([...conflicts(result,step.id), ...(result.problems??[]), ...reconcile(items,result.results)])];
      if (step.exit!==0 || step.cleanup!==true || result.passed!==true) errors.push("Stage failure or unknown cleanup");
      if (errors.length) {
        report.failures.push(...errors.map(reason => ({stage:step.id,reason})));
        break;
      } else { step.status = "passed"; step.reason = ""; }
      save();
      assert.deepEqual(verify(),identity,"Source changed");
    }
  } catch (error) {
    report.failures.push({stage:report.stages.find(x=>x.status==="failed")?.id ?? "identity",reason:error.message.split("\n")[0]});
  }
  try {
    report.identityAfter = verify();
    assert.deepEqual(report.identityAfter,identity,"Wrong revision after execution");
  } catch (error) { report.failures.push({stage:"identity",reason:error.message.split("\n")[0]}); }
  const attempted = report.stages.filter(s=>s.status!=="unexecuted");
  report.cleanup = attempted.length>0 && attempted.every(s=>s.cleanup===true);
  report.directedPassed = Boolean(stage && report.cleanup && !report.failures.length && attempted.length===1);
  report.passed = !stage && report.cleanup && !report.failures.length && report.stages.every(s=>s.status==="passed")
    && all.every(row=>row.status==="passed" || row.status==="skipped" && approved(row));
  report.rawPassed = report.passed;
  report.rawDirectedPassed = report.directedPassed;
  try {
    assert.equal(typeof validate,"function","Missing platform validator");
    const verdict = validate(plan,structuredClone(report),{...identity,evidenceRoot:output,selectedStage:stage??null});
    assert.ok(Array.isArray(verdict?.errors) && typeof verdict.passed==="boolean","Invalid validator result");
    report.validation = verdict;
    report.passed = report.rawPassed && verdict.passed && verdict.directedPassed===false && verdict.errors.length===0;
    report.directedPassed = report.directedPassed && verdict.directedPassed===true && !verdict.passed && verdict.errors.length===0;
  } catch (error) {
    report.validation = {passed:false,errors:[error.message]};
    report.failures.push({stage:"validation",reason:error.message});
    report.passed = report.directedPassed = false;
  }
  save();
  return report;
}
