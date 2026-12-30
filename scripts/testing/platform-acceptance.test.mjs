// Synthetic receipts only. Never launch an executor, browser or product.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {mkdirSync,realpathSync,mkdtempSync,rmSync,writeFileSync,readFileSync,symlinkSync,linkSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {test,before,after} from "node:test";
import {executionErrors,linuxStages,macStages,macStageOf,platformPlan,validatePlatformReport} from "./platform-acceptance.mjs";

const identity={sha:"a".repeat(40),tree:"b".repeat(40)};
const roots=[];
const groups=["cases","scenarios","extensions"];
function save(path,data){
  const bytes=Buffer.from(JSON.stringify(data));
  writeFileSync(path,bytes);
  return {sha256:createHash("sha256").update(bytes).digest("hex"),bytes:bytes.length};
}
function fixture(platform="linux",selected=null,skip=false){
  const root=realpathSync(mkdtempSync(join(tmpdir(),"platform-unit-")));
  roots.push(root);
  const lock={...identity,evidenceRoot:root,selectedStage:selected};
  const linux=platform==="linux", ids=linux?linuxStages:macStages;
  const stageOf=linux?item=>item.suite??item.stage:macStageOf;
  const plan={...platformPlan(platform),schema:"oneearth."+platform+"/1",stages:ids.map(id=>({id}))};
  const report={...structuredClone(plan),identity:{...identity},identityAfter:{...identity},selectedStage:selected,
    cleanup:true,passed:!selected,directedPassed:!!selected,failures:[],skips:[],unexecuted:[]};
  const cases=groups.flatMap(group=>report[group]);
  for(const step of report.stages){
    const id=step.id,items=cases.filter(row=>stageOf(row)===id);
    if(selected&&selected!==id){
      for(const row of [step,...items]){
        Object.assign(row,{status:"unexecuted",reason:"Not selected",evidence:null});
        report.unexecuted.push(row.id);
      }
      continue;
    }
    const directory=join(root,id);
    mkdirSync(directory,{mode:0o700});
    const header={schema:plan.schema,identity,stage:id,manifestSha256:plan.manifestSha256,nonce:randomUUID()};
    save(join(directory,"request.json"),{...header,items,selected});
    const results=items.map(item=>({...item,status:"passed",artifact:"synthetic.json"}));
    const conditional=skip&&results.find(item=>item.condition==="pg");
    if(conditional){
      Object.assign(conditional,{status:"skipped",reason:"pg"});
      report.skips.push({id:conditional.id,reason:"pg"});
    }
    const artifacts=[{file:"synthetic.json",...save(join(directory,"synthetic.json"),{synthetic:true,id})}];
    const outcome={command:["fixture"],exit:0,cleanup:true};
    const evidence={file:id+"/result.json",...save(join(directory,"result.json"),{...header,...outcome,passed:true,artifacts,results})};
    Object.assign(step,{...outcome,status:"passed",evidence});
    for(const [i,row] of items.entries())Object.assign(row,{status:results[i].status,reason:results[i].reason??"",evidence});
  }
  return {plan,report,lock};
}

let baseline;
before(()=>{baseline=fixture();});
after(()=>{for(const root of roots)rmSync(root,{recursive:true,force:true});});
const check=({plan,report,lock})=>validatePlatformReport(plan,report,lock);
function rejected(edit,source=baseline){
  const {plan,report,lock}=structuredClone(source);
  edit(report,plan,lock);
  const result=validatePlatformReport(plan,report,lock);
  assert.ok(!result.passed&&!result.directedPassed&&result.errors.length,String(edit));
  return result.errors;
}
function revise(input,id,edit){
  const path=join(input.lock.evidenceRoot,id,"result.json");
  const raw=JSON.parse(readFileSync(path,"utf8"));
  edit(raw);
  const entry=input.report.stages.find(s=>s.id===id);
  Object.assign(entry.evidence,save(path,raw));
}
test("platform plans separate native cases and keep overlapping suites and duplicate names",()=>{
  const linux=platformPlan("linux"),mac=platformPlan("mac-native");
  assert.deepEqual(linux.outside,mac.cases);
  assert.equal(linux.cases.filter(c=>c.suite==="default").length,2704);
  assert.equal(mac.cases.filter(c=>c.suite==="default").length,5);
  assert.equal(mac.cases.filter(c=>c.suite==="mac-native").length,3);
  assert.equal(linux.cases.filter(c=>c.suite==="pg").length,194);
  assert.deepEqual(linux.cases.filter(c=>c.suite==="pg"&&c.name==="rendered").map(c=>c.occurrence),[1,2,3]);
  assert.equal(linux.scenarios.length,16);
  assert.equal(new Set(linux.extensions.map(e=>e.id)).size,174);
});

test("complete platform reports match the independent plan and lock",()=>{
  for(const platform of ["linux","mac-native"]){
    const {plan,report,lock}=fixture(platform);
    assert.deepEqual(validatePlatformReport(plan,report,lock),{passed:true,directedPassed:false,errors:[]});
    assert.equal(validatePlatformReport(plan,{},lock).passed,false);
    assert.equal(validatePlatformReport(plan,report,{}).passed,false);
  }
});

test("platform reports reject changed plans, missing, foreign or duplicate obligations",()=>{
  for(const field of ["cases","scenarios","extensions","stages"]){
    rejected(r=>r[field].pop());
    rejected(r=>{r[field][1]=r[field][0];});
    rejected(r=>{r[field][0].id="unplanned";});
    rejected(r=>{r[field][0].evidence={};});
    rejected((r,p)=>{p[field].pop();r[field].pop();});
  }
  rejected(r=>{r.cases[0].occurrence++;});
  rejected(r=>{r.cases[0].file="other";});
});

test("platform reports reject revision drift, filtering and directed success",()=>{
  for(const key of ["identity","identityAfter"])for(const field of ["sha","tree"])rejected(r=>{r[key][field]="e".repeat(40);});
  for(const key of ["manifestSha256","platform","schema","selectedStage","filtered","directedPassed"])rejected(r=>{r[key]="other";});
});

test("platform reports reject cancellation, failed execution and missing cleanup",()=>{
  for(const key of ["cleanup","passed"])rejected(r=>{delete r[key];});
  for(const key of ["failures","unexecuted","cleanupErrors"])rejected(r=>{r[key]=["unresolved"];});
  for(const key of ["signal","cancelled","aborted","error","todo"])rejected(r=>{r.stages[0][key]=true;});
  for(const key of ["command","exit","cleanup","status"])rejected(r=>{delete r.stages[0][key];});
  for(const key of ["cases","extensions","scenarios"])rejected(r=>{r[key][0].status="failed";});
});

test("conditional skips must match both the declared gate and the skip ledger",()=>{
  const input=fixture("linux",null,true);
  assert.equal(check(input).passed,true);
  for(const reason of ["","SKIP","not available","ONEEARTH_TEST_NATIVE_CLIS"]){
    rejected(r=>{r.cases.find(c=>c.status==="skipped").reason=r.skips[0].reason=reason;},input);
  }
  rejected(r=>{r.skips=[];},input);
  rejected(r=>{r.scenarios[0].status="skipped";r.scenarios[0].reason="pg";});
  rejected(r=>{r.cases.find(c=>c.status==="skipped").exit=2;},input);
});

test("outside obligations and trusted selection cannot be dropped, repeated or downgraded",()=>{
  rejected(r=>{delete r.outside;});
  rejected(r=>{r.outside.push(r.outside[0]);});
  rejected(r=>{r.outside[0].condition="other";});
  rejected((r,p)=>{r.outside.pop();p.outside.pop();});
  for(const [platform,id] of [["linux","control"],["mac-native","nested"]]){
    const input=fixture(platform,id);
    assert.deepEqual(check(input),{passed:false,directedPassed:true,errors:[]});
    rejected((r,p,l)=>{l.selectedStage=null;},input);
    rejected((r,p,l)=>{delete l.selectedStage;},input);
    rejected((r,p)=>{p.selectedStage=null;},input);
    rejected(r=>{r.unexecuted.pop();},input);
    rejected(r=>{r.cases.find(c=>c.status==="unexecuted").evidence={file:"other"};},input);
    rejected(r=>{r.stages.find(s=>s.id===id).signal="SIGTERM";},input);
    delete input.lock.selectedStage;
    input.plan.selectedStage=id;
    assert.equal(check(input).directedPassed,true);
  }
});

test("execution conflicts survive receipt conversion and preserve first and cleanup causes",()=>{
  assert.deepEqual(executionErrors({errors:["primary"],cleanupErrors:["secondary"]},"probe"),
    ["probe: errors","probe: cleanupErrors"]);
  const conflicts={errors:["primary"],failures:["failed"],cleanupErrors:["secondary"],exit:2,cleanup:false,
    interrupted:"SIGINT",cancelled:true,signal:"SIGTERM",filtered:true};
  for(const [key,value] of Object.entries(conflicts)){
    const errors=rejected(r=>{
      for(const row of [r,r.stages[0],r.cases[0],r.scenarios[0],r.extensions[0]])row[key]=value;
    });
    for(const where of ["report","export","cases 0","scenarios 0","extensions 0"])
      assert.ok(errors.includes(where+": "+key),where+" "+key);
  }
  for(const selected of [null,"control"]){
    const input=fixture("linux",selected);
    revise(input,"control",raw=>{
      raw.interrupted="SIGINT";
      raw.executor={signal:"SIGTERM"};
      raw.unexecuted=["missing"];
      raw.results[0].unexecuted=["missing"];
      raw.results[0].errors=["first"];
      raw.results[0].cleanupErrors=["second"];
    });
    const result=check(input);
    assert.ok(!result.passed&&!result.directedPassed);
    for(const item of ["control receipt: interrupted","control receipt.executor: signal","control receipt: unexecuted",
      "control result 0: unexecuted","control result 0: errors","control result 0: cleanupErrors"])
      assert.ok(result.errors.includes(item));
  }
});

test("fresh evidence requires exact bytes, real paths, matching requests and unique nonces",()=>{
  const input=fixture();
  rejected((r,p,l)=>{delete l.evidenceRoot;},input);
  rejected(r=>{r.stages[0].evidence.file="../result.json";},input);
  rejected(r=>{r.stages[0].evidence.bytes++;},input);
  rejected(r=>{r.stages[0].evidence.sha256="0".repeat(64);},input);
  rejected(r=>{r.cases[0].exit=0;},input);
  const request=id=>join(input.lock.evidenceRoot,id,"request.json");
  const a=JSON.parse(readFileSync(request("export"))),b=JSON.parse(readFileSync(request("deps")));
  b.nonce=a.nonce;
  save(request("deps"),b);
  revise(input,"deps",r=>{r.nonce=a.nonce;});
  assert.ok(check(input).errors.includes("deps invalid nonce"));
  for(const edit of [
    r=>{r.identity.tree="f".repeat(40);},r=>{r.artifacts[0].bytes++;},
    r=>{r.artifacts[0].sha256="0".repeat(64);},r=>{r.artifacts.push(r.artifacts[0]);},
    r=>{r.artifacts[0].file="request.json";},r=>{r.results[0].artifact="other.tap";},
    r=>{r.results[0].exit=0;},r=>{r.results[0].status="skipped";},r=>{r.results.pop();},r=>{r.results[0].condition="pg";},
  ]){
    const directed=fixture("linux","control");
    revise(directed,"control",edit);
    assert.equal(check(directed).directedPassed,false,String(edit));
  }
  const directed=fixture("linux","control");
  const path=join(directed.lock.evidenceRoot,"control","synthetic.json");
  const alias=join(directed.lock.evidenceRoot,"alias.json");
  linkSync(path,alias);
  assert.equal(check(directed).directedPassed,false);
  rmSync(path);symlinkSync(alias,path);
  assert.equal(check(directed).directedPassed,false);
  rmSync(path);
  assert.equal(check(directed).directedPassed,false);
  writeFileSync(path,"tampered");
  assert.equal(check(directed).directedPassed,false);
});
