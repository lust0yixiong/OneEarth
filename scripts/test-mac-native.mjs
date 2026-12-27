// macOS security checks only. Unproven stages cannot fall through to an
// unrestricted runner, and a directed result never certifies the full plan.
import assert from "node:assert/strict";
import {execFileSync, spawn} from "node:child_process";
import {createHash,randomUUID} from "node:crypto";
import {existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync} from "node:fs";
import {basename, dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {executionErrors, macStages, macStageOf as stageOf, platformPlan, validatePlatformReport, verifyPlatformSources} from "./testing/platform-acceptance.mjs";
import {newOutput} from "./testing/linux-runner.mjs";
import {verifyNested} from "./testing/mac-denial.mjs";

const root = realpathSync(fileURLToPath(new URL("../",import.meta.url)));
const {values} = parseArgs({options:{plan:{type:"boolean"}, sha:{type:"string"}, tree:{type:"string"},
  output:{type:"string"}, stage:{type:"string"}, python:{type:"string"}}});
const plan = {...platformPlan("mac-native"), schema:"oneearth.mac-native/1",
  stages:macStages.map(id=>({id})), suspendedWebKit:["F04","F05","F06","T02","X02"]};
const requirements = {
  "native-policy":"Require confined listener parent and directly spawned phase policy with live TCP controls",
  mach:"Require both original direct spawns with independent parent confinement and no connection or bind to 59083",
  roles:"Require five ordered original roles and attributable administrative socket denials",
  "native-cli":"Require ONEEARTH_TEST_NATIVE_CLIS, original pinned binaries and separate authorization",
  tcp:"Require per-profile listener ownership, kernel denials and original TCP parent-child inheritance",
  database:"Require both real socket listeners and independent positive and negative controls",
  nested:"Require the original outer denial and the dedicated inner policy installation failure",
};
for (const stage of plan.stages) {
  stage.cases=plan.cases.filter(row=>stageOf(row)===stage.id).map(row=>row.id);
  assert.ok(stage.cases.length);
  stage.requires=requirements[stage.id];
}

function identity(lock) {
  const git=(...args)=>execFileSync("/usr/bin/git",
    ["--no-replace-objects","--no-optional-locks","-c","core.fsmonitor=false",...args],
    {cwd:root,env:{PATH:"/usr/bin:/bin"},encoding:"utf8"}).trim();
  const [sha,tree]=git("rev-parse","HEAD","HEAD^{tree}").split("\n");
  assert.deepEqual({sha,tree},lock,"Wrong Mac revision");
  assert.equal(git("status","--porcelain=v1","--untracked-files=all"),"","Use a clean checkout");
  assert.equal(verifyPlatformSources(root),plan.manifestSha256);
  return {sha,tree};
}

function reference(directory,file) {
  const bytes=readFileSync(join(directory,file));
  assert.ok(bytes.length);
  return {file,sha256:createHash("sha256").update(bytes).digest("hex"),bytes:bytes.length};
}

async function run() {
  const {sha,tree,output,stage,python="/usr/bin/python3"}=values;
  assert.equal(process.platform,"darwin");
  assert.equal(process.versions.node,readFileSync(join(root,".node-version"),"utf8").trim());
  assert.ok(!existsSync(join(root,".env")) && !process.env.NODE_OPTIONS);
  assert.ok(stage===undefined || macStages.includes(stage),"Unknown Mac stage");
  assert.ok(sha && tree && output && resolve(output)===output,"Supply --sha --tree --output NEW_ABSOLUTE_DIRECTORY");
  assert.ok(resolve(python)===python && basename(python).startsWith("python3"));
  assert.equal(newOutput(root,output),output);
  const lock={sha,tree};
  const report={...structuredClone(plan),identity:null,identityAfter:null,selectedStage:stage??null,
    failures:[],skips:[],unexecuted:[],cleanup:false,passed:false,directedPassed:false,interrupted:null};
  for(const row of [...report.stages,...report.cases]){
    const id=row.suite?stageOf(row):row.id;
    Object.assign(row,{status:"unexecuted",reason:stage&&stage!==id?"Not selected":requirements[id],evidence:null});
    if(!row.suite)Object.assign(row,{command:[],exit:null,cleanup:null});
  }
  function save(){
    report.unexecuted=[...report.stages,...report.cases].filter(row=>row.status==="unexecuted").map(row=>row.id);
    const path=join(output,"report.tmp");
    writeFileSync(path,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
    renameSync(path,join(output,"report.json"));
  }
  const stop=signal=>{report.interrupted=signal;};
  process.on("SIGINT",stop);
  process.on("SIGTERM",stop);
  save();
  const step=report.stages.find(s=>s.id==="nested");
  const test=report.cases.find(c=>stageOf(c)==="nested");
  try {
    report.identity=identity(lock);
    if (!stage || stage==="nested") {
      const directory=join(output,step.id);
      mkdirSync(directory,{mode:0o700});
      const request={schema:plan.schema,stage:step.id,identity:lock,manifestSha256:plan.manifestSha256,
        selected:stage??null,nonce:randomUUID(),items:plan.cases.filter(row=>stageOf(row)===step.id)};
      writeFileSync(join(directory,"request.json"),JSON.stringify(request),{flag:"wx",mode:0o600});
      step.command=[python,"-ISB","scripts/testing/mac-observer.py",process.execPath,directory];
      step.status=test.status="failed";
      step.reason=test.reason="Observer did not establish the dedicated denial";
      save();
      const child=spawn(python,step.command.slice(1),{cwd:root,stdio:"inherit",
        env:{PATH:dirname(process.execPath)+":/usr/bin:/bin",HOME:output,TMPDIR:output}});
      step.exit=await new Promise((resolve,reject)=>{
        child.once("error",reject);
        child.once("close",(code,signal)=>{step.signal=signal;resolve(code);});
      });
      report.failures.push(...executionErrors({exit:step.exit,signal:step.signal},"observer"));
      const result=JSON.parse(readFileSync(join(directory,"nested.json"),"utf8"));
      report.failures.push(...executionErrors(result,"nested test"));
      try {verifyNested(request,result,readFileSync(join(directory,"nested.tap"),"utf8"));}
      catch {report.failures.push("Unverified dedicated denial or process chain");}
      step.cleanup=result.cleanup===true;
      const passed=!report.failures.length && step.exit===0 && step.cleanup && result.exit===0 &&
        result.passed===true && result.complete===true && result.name===test.name && !report.interrupted;
      const receipt={...request,command:step.command,exit:step.exit,signal:step.signal,cleanup:step.cleanup,passed,
        results:[{...request.items[0],status:passed?"passed":"failed",artifact:"nested.json"}],
        artifacts:["nested.json","nested.tap"].map(file=>reference(directory,file))};
      writeFileSync(join(directory,"result.json"),JSON.stringify(receipt),{flag:"wx",mode:0o600});
      step.evidence=test.evidence=reference(output,"nested/result.json");
      assert.ok(passed,step.reason);
      step.status=test.status="passed";
      step.reason=test.reason="";
    }
  } catch (error) { report.failures.push(error.message.split("\n")[0]); }
  try { report.identityAfter=identity(lock); }
  catch (error) { report.failures.push(error.message.split("\n")[0]); }
  const attempted=report.stages.filter(s=>s.status!=="unexecuted");
  report.cleanup=attempted.length>0 && attempted.every(s=>s.cleanup===true);
  const ok=!report.interrupted && !report.failures.length && report.cleanup;
  report.directedPassed=Boolean(stage && ok && attempted.length===1 && attempted[0].id===stage && attempted[0].status==="passed");
  report.passed=!stage && ok && report.stages.every(s=>s.status==="passed");
  report.rawPassed=report.passed;
  report.rawDirectedPassed=report.directedPassed;
  save();
  try {
    report.validation=validatePlatformReport(plan,report,{...lock,evidenceRoot:output,selectedStage:stage??null});
    const verdict=report.validation;
    report.passed=report.passed && verdict.passed && !verdict.directedPassed && verdict.errors.length===0;
    report.directedPassed=report.directedPassed && verdict.directedPassed && !verdict.passed && verdict.errors.length===0;
  } catch(error){
    report.failures.push(error.message);
    report.passed=report.directedPassed=false;
  }
  save();
  console.log(JSON.stringify({output,passed:report.passed,directedPassed:report.directedPassed,unexecuted:report.unexecuted.length}));
  process.exitCode=Number(!(report.passed||report.directedPassed));
}

if(values.plan){
  assert.equal(Object.keys(values).length,1);
  console.log(JSON.stringify(plan));
}else await run();
