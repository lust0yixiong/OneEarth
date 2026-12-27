// Pure ordering checks only. No candidate entry, process, listener or browser is launched.
import assert from "node:assert/strict";
import test from "node:test";
import {acceptPreflight, beforeTask, checkSpatialBinding, closeServers, enterCandidate, v12Options, withListeners} from "./candidate-gates.mjs";

const negative = v12Options(["--test-nested-denial","--output","nested"]);

test("the dedicated negative switch is a boolean, not an alias for a passing preflight", () => {
  assert.equal(negative["test-nested-denial"],true);
  assert.equal(negative.preflight,undefined);
  assert.throws(()=>v12Options(["--test-nested-denial=false"]));
  assert.throws(()=>v12Options(["--test-nested-denia"]));
  assert.deepEqual({...v12Options(["--output","out","--sha","commit","--tree","tree"])},
    {output:"out",sha:"commit",tree:"tree"});
});

test("a successful prefix explicitly fails the negative test before any continuation", async () => {
  const events = [], report = {passed:false};
  await assert.rejects(enterCandidate(negative, report, () => events.push("head"),
    () => events.push("continued")), /Unexpected success installing/);
  assert.deepEqual(events, ["head"]);
  assert.deepEqual(report, {passed:false, testOnly:"nested-denial"});
});

test("a prefix error is propagated unchanged and a tool failure is not a policy denial", async () => {
  const failure = Object.assign(Error("other failure"), {status:2, signal:null, stderr:"invalid input"});
  for (const values of [negative, {}, {preflight:true}]) {
    const report = {passed:false};
    await assert.rejects(enterCandidate(values, report, () => {throw failure;},
      () => assert.fail("continued")), error => error === failure);
    assert.equal(report.passed,false);
    if (values === negative) assert.deepEqual(report.headFailure,{status:2,signal:null,stderr:"invalid input"});
    else assert.equal(report.headFailure,undefined);
  }
});

test("negative mode cannot select a success mode; ordinary modes require the continuation", async () => {
  for (const mode of [{preflight:true},{"cleanup-self-test":true}]) {
    await assert.rejects(enterCandidate({...negative,...mode},{},assert.fail,assert.fail), /Conflicting/);
  }
  for (const values of [{},{preflight:true}]) {
    const events = [];
    await assert.rejects(enterCandidate(values,{},() => "head",sha => {
      events.push(sha);
      throw Error("downstream failed");
    }), /downstream failed/);
    assert.deepEqual(events,["head"]);
  }
});

function sequence(failAt) {
  const events = [], abort = new AbortController();
  const step = name => {
    events.push(name);
    if (name === failAt) throw Error(name);
    if (failAt === "abort-" + name) abort.abort();
  };
  const reservation = {plan:{workbench:50123}, release:key=>step(key ? "handoff" : "cleanup")};
  const options = {
    reserve:()=>{step("reserve");return reservation;},
    spatial:{policy:()=>{step("policy");return "spatial";},engines:()=>{step("engines");return "spatial";}},
    task:()=>{step("task");return "task";}, taskPolicy:"task",
    signal:abort.signal, cleanupErrors:[],
  };
  return {events, options, reservation};
}

test("both checks and release must complete before the task, then the same spatial endpoint is rechecked", async () => {
  const {events,options,reservation}=sequence();
  const proof=await beforeTask(options);
  assert.deepEqual(events,["reserve","policy","handoff","engines","task","cleanup"]);
  assert.deepEqual(proof,{port:50123,policy:"spatial"});
  assert.deepEqual(await checkSpatialBinding(reservation,options.spatial,options.signal,proof),proof);
  assert.deepEqual(events.slice(6),["policy","handoff","engines"]);
});

test("no failure or cancellation authorizes startup; reservation cleanup errors remain failures", async t => {
  for (const where of ["reserve","policy","handoff","engines","task","cleanup","abort-reserve","abort-policy","abort-handoff","abort-engines","abort-task"]) {
    const {events,options}=sequence(where);
    await assert.rejects(beforeTask(options), error =>
      where.startsWith("abort-") ? error.name==="AbortError" : error.message===where);
    assert.equal(events.at(-1),where==="reserve"?"reserve":"cleanup");
    if (!["task","abort-task","cleanup"].includes(where)) assert.ok(!events.includes("task"));
    if (["abort-policy","abort-handoff"].includes(where)) assert.ok(!events.includes("engines"));
    assert.deepEqual(options.cleanupErrors,where==="cleanup"?["cleanup"]:[]);
    t.diagnostic(JSON.stringify({stop:where,events,cleanupErrors:options.cleanupErrors}));
  }
});

test("a port change, policy drift or mismatched engine proof cannot reuse an earlier result", async () => {
  const {options,reservation,events}=sequence();
  await assert.rejects(checkSpatialBinding(reservation,options.spatial,options.signal,{port:50124}), /port changed/);
  await assert.rejects(checkSpatialBinding(reservation,options.spatial,options.signal,{port:50123,policy:"other"}), /policy changed/);
  assert.deepEqual(events,["policy"]);
  options.spatial.engines=()=>"other";
  await assert.rejects(beforeTask(options), /proof mismatch/);
  assert.ok(!events.includes("task"));
  const next=sequence();
  next.options.task=()=>"other";
  await assert.rejects(beforeTask(next.options), /Task browser policy changed/);
  assert.equal(next.events.at(-1),"cleanup");
});

test("cancellation during final release cannot return a proof", async () => {
  const {events,options}=sequence("abort-cleanup");
  await assert.rejects(beforeTask(options), error => error === options.signal.reason);
  assert.deepEqual(events,["reserve","policy","handoff","engines","task","cleanup"]);
  assert.deepEqual(options.cleanupErrors,[]);
});

test("a failed check and a failed release retain both causes in order", async () => {
  const {events,options}=sequence("cleanup");
  const primary=Error("engines");
  options.spatial.engines=()=>{events.push("engines");throw primary;};
  await assert.rejects(beforeTask(options), error=>error===primary);
  assert.deepEqual(events,["reserve","policy","handoff","engines","cleanup"]);
  assert.deepEqual(options.cleanupErrors,["cleanup"]);
});

test("the caller rechecks cancellation before saving a proof, reporting success or continuing", async () => {
  for (const preflight of [true,false]) {
    const {options}=sequence();
    const proof=await beforeTask(options);
    const report={passed:false};
    const controller=new AbortController();
    controller.abort(Error("SIGINT"));
    assert.throws(()=>acceptPreflight(report,proof,controller.signal,preflight),/SIGINT/);
    assert.deepEqual(report,{passed:false});
    assert.equal(acceptPreflight(report,proof,options.signal,preflight),preflight);
    assert.deepEqual(report,{passed:preflight,spatialPreflight:proof});
  }
});

test("close callback failures are observed after every listener settles, even on a failed check", async () => {
  for (const failCheck of [false,true]) {
    const receipt={passed:false}, events=[];
    const primary=Error("engines"), cleanup=Error("close callback");
    const servers=[cleanup,undefined].map((error,index)=>({
      listening:true,
      close(done) { queueMicrotask(()=>{this.listening=false;events.push(index);done(error);}); },
    }));
    await assert.rejects(withListeners(servers,receipt,()=>{
      if (failCheck) throw primary;
      return "proof";
    },()=>events.push("saved")), error=>error===(failCheck ? primary : cleanup));
    assert.deepEqual(events,[0,1,"saved"]);
    assert.deepEqual(receipt,{passed:false,closed:true,error:failCheck?"engines":"close callback",
      cleanupErrors:["close callback"]});
  }
});

test("listener receipts require successful shutdown and retain multiple failures", async () => {
  const receipt={passed:false};
  const listener={listening:true,close(done){this.listening=false;done();}};
  assert.equal(await withListeners([listener],receipt,()=>"proof",()=>assert.equal(receipt.closed,true)),"proof");
  assert.deepEqual(receipt,{passed:true,closed:true,cleanupErrors:[]});
  await assert.rejects(closeServers([{listening:true,close(done){done();}}]),/still open/);
  const errors=[Error("first"),Error("second")];
  await assert.rejects(closeServers(errors.map(error=>({listening:true,close(done){done(error);}}))),
    error=>error instanceof AggregateError && error.errors.every((item,i)=>item===errors[i]) && error.errors.length===2);
});
