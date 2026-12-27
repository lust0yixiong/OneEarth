import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {approvedSkip,parseNodeTap,pgSkips,rejectedReason} from "./node-tap.mjs";
import {executionErrors,platformPlan} from "./platform-acceptance.mjs";
import {optionalPgTestCases,pgTestCases} from "./pg-test-cases.mjs";

const plan=platformPlan("linux");
const {defaultSkips}=JSON.parse(readFileSync(new URL("./platform-cases.json",import.meta.url)));
const context={outside:new Set(plan.outside.map(c=>c.id)),defaultSkips,env:{}};
const tap=["TAP version 13","    ok 1 - child","    1..1","ok 1 - parent","ok 2 - bare # SKIP",
  "ok 3 - named # SKIP exact reason","1..3","# tests 4","# suites 0","# pass 2","# fail 0",
  "# cancelled 0","# skipped 2","# todo 0","# duration_ms 1"].join("\n");

test("Node TAP distinguishes bare skips from exact reasons and nested plans",()=>{
  const parsed=parseNodeTap(tap);
  assert.deepEqual(parsed.errors,[]);
  assert.deepEqual(parsed.rows.map(row=>row.skip),[null,null,true,"exact reason"]);
  assert.equal(parseNodeTap(tap.replace("exact reason","extra ")).rows[3].skip,"extra ");
  assert.equal(parseNodeTap(tap.replace("bare # SKIP","bare # SKIP ")).rows[2].skip,"");
});

// The first group has not produced its result when its three children finish.
const nested=["TAP version 13","# Subtest: root","    # Subtest: first",
  "        ok 1 - rendered","        ok 2 - failed","        ok 3 - superseded",
  "        1..3","    ok 1 - first","    1..1","ok 1 - root","1..1",
  "# tests 5","# suites 0","# pass 5","# fail 0","# cancelled 0","# skipped 0","# todo 0"].join("\n");

test("Node TAP counts the first grandchildren before their parents exactly once",()=>{
  for(const input of [nested,nested.replace(/^ *# Subtest: .+\n/gmu,"")]){
    const {rows,counts,errors}=parseNodeTap(input);
    assert.deepEqual(errors,[]);
    assert.deepEqual(rows.map(r=>r.name),["rendered","failed","superseded","first","root"]);
    assert.deepEqual(counts,{tests:5,pass:5,fail:0,cancelled:0,skipped:0,todo:0});
  }
  const skipped=nested.replace("rendered","rendered # SKIP unknown").replace("pass 5","pass 4").replace("skipped 0","skipped 1");
  const parsed=parseNodeTap(skipped);
  assert.deepEqual(parsed.errors,[]);
  assert.equal(pgSkips("server/workspace-map-application.test.ts",parsed.rows).unexpectedSkips.length,1);
  assert.deepEqual(executionErrors({signal:"SIGTERM",exit:0},"runner"),["runner: signal"]);
});

test("Node TAP requires a matching result and plan at each unfinished depth",()=>{
  for(const invalid of [
    nested.split("    ok 1 - first")[0],
    nested.replace("        ok 2","      ok 2"),nested.replace("ok 2","ok 1"),
    nested.replace("ok 1 - first","ok 2 - first"),nested.replace("ok 1 - first","ok 1 - fake"),
    nested.replace("    ok 1 - first\n",""),nested.replace("    1..1\n",""),
    nested.replace("1..3","1..2"),nested.replace("1..3","1..3\n        1..3"),
    nested.replace("ok 1 - first","ok 1 - first # SKIP").replace("pass 5","pass 4").replace("skipped 0","skipped 1"),
    nested.replace("pass 5","pass 4").replace("skipped 0","skipped 1"),
    nested.replace("# pass 5","# pass 5\n# pass 5"),nested.replace("ok 2","not ok 2"),
  ])assert.ok(parseNodeTap(invalid).errors.length,invalid);
});

test("Node TAP reconciles every test number, plan, outcome and unique summary count",()=>{
  for(const line of tap.split("\n").filter(s=>s.startsWith("# ")&&!s.includes("duration")||s.includes("1.."))){
    assert.ok(parseNodeTap(tap.replace(line,"")).errors.length,line);
    assert.ok(parseNodeTap(tap.replace(line,line+"\n"+line)).errors.length,line);
  }
  for(const invalid of [
    tap.replace("ok 2","ok 1"),tap.replace("1..3","1..4"),tap.replace("ok 1","not ok 1"),
    tap.replace("pass 2","pass 3").replace("skipped 2","skipped 1"),
    tap.replace("SKIP exact reason","TODO"),tap.replace("cancelled 0","cancelled 1"),tap+"\nBail out!",
  ])assert.ok(parseNodeTap(invalid).errors.length);
});

test("default PG skips require the declared form and inactive file gates",()=>{
  const rows=plan.cases.filter(c=>c.suite==="default"&&c.condition==="pg");
  assert.equal(rows.length,90);
  for(const item of rows){
    const expected=defaultSkips[item.file][item.name];
    assert.ok(expected===true||typeof expected==="string"&&expected.length>0);
    assert.equal(approvedSkip(item,expected,context),"pg");
    for(const wrong of [expected===true?"other":true,"input-not-authorized","",expected+" "]){
      assert.equal(approvedSkip(item,wrong,context),null);
    }
    for(const key of pgTestCases[item.file]){
      assert.equal(approvedSkip(item,expected,{...context,env:{[key]:"enabled"}}),null);
    }
    assert.equal(approvedSkip({...item,suite:"pg"},expected,context),null);
    assert.equal(approvedSkip({...item,occurrence:2},expected,context),null);
  }
  const named=rows.filter(item=>defaultSkips[item.file][item.name]!==true);
  assert.equal(named.length,15);
  assert.equal(approvedSkip(named[0],defaultSkips[named[1].file][named[1].name],context),null);
});

test("Mac exclusions and optional V10 replay keep distinct skip contracts",()=>{
  for(const item of plan.outside){
    assert.equal(approvedSkip(item,true,context),item.suite==="default"?"mac-native":null);
    assert.equal(approvedSkip(item,"input-not-authorized",context),null);
  }
  const item=plan.cases.find(row=>row.condition==="v10-replay");
  const expected=optionalPgTestCases[item.file][item.name];
  assert.equal(approvedSkip(item,expected,context),"v10-replay");
  assert.equal(approvedSkip(item,expected,{...context,env:{ONEEARTH_WORK_PLAN_REPLAY_FILE:"present"}}),null);
  assert.equal(approvedSkip(item,true,context),null);
  const invalid="sensitive synthetic reason";
  const result=pgSkips(item.file,[{name:item.name,skip:invalid}]);
  assert.equal(result.unexpectedSkips.length,1);
  assert.ok(!JSON.stringify(result).includes(invalid));
  assert.equal(rejectedReason(invalid).bytes,Buffer.byteLength(invalid));
});
