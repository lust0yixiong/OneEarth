import assert from "node:assert/strict";
import test from "node:test";
import {unlinkSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, symlinkSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {digest, verifyReceipt, conflicts, invoke, newOutput, reconcile, runLinux, stages} from "./linux-runner.mjs";

const row = {id:"a",suite:"default",file:"one.test.ts",name:"same",occurrence:1,condition:null};
const other = {...row,id:"b",occurrence:2};
const success = item => ({...item,status:"passed"});
const identity = {sha:"a".repeat(40),tree:"b".repeat(40)};
function temporary(t) {
  const root = mkdtempSync(join(tmpdir(),"linux-entry-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
function simulate(t, options={}) {
  const root = realpathSync(temporary(t));
  const source = join(root,"source");
  mkdirSync(source);
  return runLinux({root:source,output:join(root,"result"),identity,verify:()=>identity,
    plan:{cases:[row,other],scenarios:[],extensions:[]},
    validate:()=>({passed:true,directedPassed:false,errors:[]}),
    execute:({request})=>({command:["fixture"],cleanup:true,exit:0,passed:true,evidence:"fixture",results:request.items.map(success)}),
    ...options});
}

test("Linux selection preserves file, name and occurrence",()=>{
  const expected = [{...row},{...other}];
  assert.deepEqual(reconcile(expected,[success(other),success(row)]),[]);
  for (const field of ["file","name","occurrence","suite"])
    assert.ok(reconcile([{...row}],[{...success(row),[field]:"wrong"}]).length);
});

test("Linux reconciliation rejects missing, duplicate and foreign results",()=>{
  for (const got of [[],[row,row],[other]]) assert.ok(reconcile([{...row}],got.map(success)).length);
});

test("Linux skip approval requires a declared condition and reason",()=>{
  for (const [condition,reason,allowed] of [[null,"pg",false],["pg","SKIP",false],["pg","pg",true]]) {
    const got = reconcile([{...row,condition}],[{...row,condition,status:"skipped",reason}]);
    assert.equal(got.length===0,allowed);
  }
});

test("Linux stage failure stops dependent execution",t=>{
  const seen = [];
  const r = simulate(t,{execute:({request})=>{
    seen.push(request.stage);
    return {exit:17,command:["fixture"],passed:false,results:[],cleanup:true,evidence:"fixture"};
  }});
  assert.deepEqual(seen,[stages[0]]);
  assert.equal(r.passed,false);
  assert.equal(r.stages[0].exit,17);
  assert.ok(r.unexecuted.includes("a"));
  assert.equal(simulate(t,{verify:()=>({...identity,tree:"0".repeat(40)})}).passed,false);
});

test("Linux directed success is never full acceptance",t=>{
  const r = simulate(t,{stage:"default",validate:()=>({passed:false,directedPassed:true,errors:[]})});
  assert.equal(r.passed,false);
  assert.equal(r.directedPassed,true);
  assert.ok(r.unexecuted.includes("pg"));
});

test("Linux rejects unknown cleanup and stale executor receipts",t=>{
  const r = simulate(t,{execute:()=>({exit:0,passed:true,results:[]})});
  assert.equal(r.cleanup,false);
  assert.equal(r.passed,false);
  const root = realpathSync(temporary(t));
  writeFileSync(join(root,"result.json"),JSON.stringify({nonce:"old",results:[]}));
  assert.throws(()=>invoke({directory:root,root,executor:"/usr/bin/true",request:{nonce:"new"}}),/nonce/);
});

test("Linux cannot accept missing or throwing platform validation",t=>{
  assert.equal(simulate(t).passed,true);
  for (const validate of [undefined,()=>{throw Error("invalid");},()=>({passed:false,errors:["wrong"]})]) {
    const r = simulate(t,{validate});
    assert.equal(r.rawPassed,true);
    assert.equal(r.passed,false);
  }
});

test("Linux output rejects aliases, existing evidence and paths inside the checkout",t=>{
  const base = realpathSync(temporary(t));
  const root = join(base,"source"), old = join(base,"sealed");
  mkdirSync(root); mkdirSync(old);
  writeFileSync(join(old,"report.json"),"preserved");
  symlinkSync(root,join(base,"alias"));
  symlinkSync(old,join(base,"alias-old"));
  for (const path of ["source/new","alias/new","alias-old/new","sealed","sealed/nested"])
    assert.throws(()=>newOutput(root,join(base,path)));
  assert.deepEqual(readdirSync(root),[]);
  assert.deepEqual(readdirSync(old),["report.json"]);
  assert.equal(newOutput(root,join(base,"fresh")),join(base,"fresh"));
});

test("Linux directed verification fails on source drift and abnormal result flags",t=>{
  let calls = 0;
  const r = simulate(t,{stage:"control",verify:()=>{
    if (++calls>1) throw Error("source drift");
    return identity;
  }});
  assert.ok(calls>=2 && !r.directedPassed && !r.passed);
  for (const flag of ["todo","signal","filtered","cancelled","error"])
    assert.ok(reconcile([{...row}],[{...success(row),[flag]:true}]).length);
});

test("Linux preserves conflicting executor, stage and item failures",t=>{
  const causes = {interrupted:true,errors:["first"],cleanupErrors:["second"],failures:["third"],exit:5,cleanup:false};
  for (const [key,value] of Object.entries(causes)) {
    const field = {[key]:value};
    assert.ok(conflicts(field,"executor").length);
    for (const status of ["passed","skipped"]) {
      const item = {...row,condition:"pg"};
      assert.ok(reconcile([item],[{...item,status,reason:"pg",...field}]).length);
      assert.equal(item.status,"failed");
    }
  }
  const bad = simulate(t,{execute:()=>({...causes,passed:true,results:[],command:["fixture"]})});
  assert.ok(!bad.passed && bad.failures.length>=6);
  assert.equal(bad.stages[1].status,"unexecuted");
  const rejected = simulate(t,{stage:"default"});
  assert.equal(rejected.directedPassed,false);
});

test("Linux binds each result to fresh evidence bytes and rejects aliases",t=>{
  const root=realpathSync(temporary(t));
  const request={stage:"default",identity,manifestSha256:"e".repeat(64),nonce:"test-only",schema:"oneearth.linux/1",selected:null,items:[row]};
  const raw={...request,command:["synthetic"],passed:true,exit:0,cleanup:true,
    results:[{...row,status:"passed",artifact:"raw.json"}]};
  const body=JSON.stringify(raw);
  const receipt={...raw,artifacts:[{file:"raw.json",sha256:digest(body),bytes:Buffer.byteLength(body)}]};
  const file=name=>join(root,name+".json");
  writeFileSync(file("request"),JSON.stringify(request));
  writeFileSync(file("raw"),body);
  writeFileSync(file("result"),JSON.stringify(receipt));
  const read=()=>verifyReceipt(root,request,0);
  assert.deepEqual(read().problems,[]);
  assert.ok(verifyReceipt(root,request,9).problems.length);
  assert.throws(()=>verifyReceipt(root,{...request,nonce:"stale"},0));
  writeFileSync(file("raw"),body+" ");
  assert.throws(read);
  writeFileSync(file("raw"),body);
  writeFileSync(file("result"),JSON.stringify({...receipt,results:[{...receipt.results[0],artifact:"missing.json"}]}));
  assert.throws(read);
  writeFileSync(file("result"),JSON.stringify(receipt));
  unlinkSync(file("raw"));writeFileSync(file("elsewhere"),body);symlinkSync(file("elsewhere"),file("raw"));
  assert.throws(read);
});
