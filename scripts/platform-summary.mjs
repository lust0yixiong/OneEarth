// Reconcile each platform separately against a caller-supplied lock.
// Only read artifacts. Never execute the commands recorded in them.
import assert from "node:assert/strict";
import {lstatSync,readFileSync,realpathSync} from "node:fs";
import {basename,dirname,join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {linuxStages,macStages,platformPlan,validatePlatformReport,verifyPlatformSources} from "./testing/platform-acceptance.mjs";
import {verifyReceipt} from "./testing/linux-runner.mjs";
import {verifyNested} from "./testing/mac-denial.mjs";

const {values}=parseArgs({options:{sha:{type:"string"},tree:{type:"string"},
  linux:{type:"string"},"mac-native":{type:"string"},"linux-stage":{type:"string"},"mac-native-stage":{type:"string"}}});
const root=fileURLToPath(new URL("../",import.meta.url));
const identity={sha:values.sha,tree:values.tree};
for(const id of Object.values(identity))assert.match(id,/^[a-f0-9]{40}$/u);
const manifestSha256=verifyPlatformSources(root);
const result={identity,manifestSha256,platforms:{}};

function read(file){
  const stat=lstatSync(file);
  assert.ok(realpathSync(file)===file && stat.isFile() && stat.nlink===1 && stat.uid===process.getuid());
  return readFileSync(file,"utf8");
}

function reconcile(directory,report) {
  for(const step of report.stages){
    if(step.status==="unexecuted")continue;
    const dir=join(directory,step.id);
    const request=JSON.parse(read(join(dir,"request.json")));
    if(report.platform==="linux"){
      const receipt=verifyReceipt(dir,request,step.exit);
      assert.deepEqual(receipt.evidence,step.evidence);
      assert.deepEqual(receipt.problems,[]);
    }else{
      assert.equal(step.id,"nested","No independent verifier for this Mac stage");
      verifyNested(request,JSON.parse(read(join(dir,"nested.json"))),read(join(dir,"nested.tap")));
    }
  }
}

for(const platform of ["linux","mac-native"]){
  const path=values[platform],selectedStage=values[platform+"-stage"]??null;
  if(!path){assert.equal(selectedStage,null);continue;}
  const plan={...platformPlan(platform),schema:"oneearth."+platform+"/1",
    stages:(platform==="linux"?linuxStages:macStages).map(id=>({id}))};
  const record=result.platforms[platform]={passed:false,directedPassed:false,selectedStage,totals:{},exceptions:[],errors:[]};
  try{
    assert.ok(basename(path)==="report.json"&&resolve(path)===path);
    const report=JSON.parse(read(path)),evidenceRoot=dirname(path);
    const verdict=validatePlatformReport(plan,report,{...identity,evidenceRoot,selectedStage});
    record.errors=verdict.errors;
    for(const field of ["stages","cases","scenarios","extensions"]){
      const observed=new Map(report[field].map(item=>[item.id,item]));
      for(const row of plan[field]){
        const item=observed.get(row.id);
        const totals=record.totals[row.suite??field]??={passed:0,failed:0,skipped:0,unexecuted:0};
        const status=item?.status??"unexecuted";
        assert.ok(Object.hasOwn(totals,status));
        totals[status]++;
        if(status!=="passed")record.exceptions.push({id:row.id,status});
      }
    }
    if(!verdict.passed&&!verdict.directedPassed)continue;
    assert.deepEqual(report.validation,verdict);
    assert.equal(report.rawPassed,verdict.passed);
    assert.equal(report.rawDirectedPassed,verdict.directedPassed);
    reconcile(evidenceRoot,report);
    record.passed=verdict.passed;
    record.directedPassed=verdict.directedPassed;
  }catch{record.errors.push("Report or original stage evidence could not be verified");}
}
assert.ok(Object.keys(result.platforms).length,"Provide at least one platform report");
assert.equal(verifyPlatformSources(root),manifestSha256);
console.log(JSON.stringify(result,null,2));
// The summary exit is for whole platforms. Directed success is shown separately.
process.exitCode=Number(Object.values(result.platforms).some(record=>!record.passed));
