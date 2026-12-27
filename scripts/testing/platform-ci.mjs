// A CI inventory check, not a Linux executor receipt. Only read output of
// this workflow. Never look for private inputs or attempt to fetch them.
import assert from "node:assert/strict";
import {readFileSync, writeFileSync} from "node:fs";
import {basename, join} from "node:path";
import {isDeepStrictEqual} from "node:util";
import {executionErrors,platformPlan,verifyPlatformSources} from "./platform-acceptance.mjs";
import {approvedSkip,parseNodeTap,pgSkips,rejectedReason} from "./node-tap.mjs";

const directory=process.argv[2];
const plan=platformPlan("linux");
const ledger={scope:"core-ci",manifestSha256:plan.manifestSha256,errors:[],cases:[]};
const read=path=>readFileSync(join(directory,path),"utf8");
const manifest=JSON.parse(readFileSync(new URL("./platform-cases.json",import.meta.url)));
const outside=new Set(plan.outside.map(row=>row.id));

const context={outside,defaultSkips:manifest.defaultSkips,env:process.env};

function compare(path,expected){
  // Node does not attach filenames to successful result lines. Reject any
  // ambiguous cross-file key instead of selecting the first matching gate.
  const missing=new Map(expected.map(item=>[JSON.stringify([item.name,item.occurrence]),item]));
  assert.equal(missing.size,expected.length,"Ambiguous name and occurrence in "+path);
  const seen=new Map();
  let parsed;
  try {
    parsed=parseNodeTap(read(path));
    for(const error of parsed.errors)ledger.errors.push(path+": "+error);
    for(const {name,failed,skip} of parsed.rows){
      const n=(seen.get(name)??0)+1;
      seen.set(name,n);
      const key=JSON.stringify([name,n]),item=missing.get(key);
      if(!item){ ledger.errors.push("Unplanned or repeated test in "+path);continue; }
      missing.delete(key);
      const allowed=approvedSkip(item,skip,context);
      const status=failed||!allowed&&(skip!==null||outside.has(item.id))?"failed":allowed?"skipped":"passed";
      const row={id:item.id,status,reason:allowed};
      if(skip!==null)row.skip=allowed?skip:rejectedReason(skip);
      ledger.cases.push(row);
      if(status==="failed")ledger.errors.push(item.id);
    }
  }catch{ledger.errors.push("Missing or incomplete TAP: "+path);}
  for(const item of missing.values()){
    ledger.cases.push({id:item.id,status:"unexecuted",reason:"No matching TAP result"});
    ledger.errors.push(item.id);
  }
  return parsed;
}

const suite=name=>plan.cases.filter(item=>item.suite===name);
const controls=suite("control");
const pure=row=>row.file==="scripts/testing/candidate-seatbelt.test.mjs";
compare("boundary.tap",suite("boundary"));
compare("control.tap",controls.filter(row=>!pure(row)));
compare("profile-static.tap",controls.filter(pure));
compare("default.tap",[...suite("default"),...plan.outside.filter(item=>item.suite==="default")]);
const pg=Object.groupBy(suite("pg"),item=>item.file);
const observed=new Map();
for(const [file,items] of Object.entries(pg)){
  observed.set(file,compare("postgres/"+basename(file,".test.ts")+".tap",items));
}
try {
  const report=JSON.parse(read("postgres/report.json"));
  ledger.errors.push(...executionErrors(report,"postgres"));
  assert.ok(report.cleanup===true && !report.aborted && !report.errors.length && report.failedFiles===0);
  assert.equal(report.expectedFiles,observed.size);
  assert.deepEqual(report.files.map(row=>row.file).sort(),Object.keys(pg).sort());
  const totals={tests:0,pass:0,fail:0,cancelled:0,skipped:0,todo:0};
  for(const row of report.files){
    const entry=observed.get(row.file);
    ledger.errors.push(...executionErrors(row,row.file));
    if(row.result!=="passed"||row.exit!==0||row.signal||!Array.isArray(row.unexpectedSkips)||row.unexpectedSkips.length||
       !entry||!isDeepStrictEqual(row.counts,entry.counts)||!isDeepStrictEqual(row.skips,pgSkips(row.file,entry.rows).skips)){
      ledger.errors.push("PG receipt mismatch: "+row.file);
      continue;
    }
    for(const field in totals)totals[field]+=entry.counts[field];
  }
  assert.deepEqual(totals,report.totals);
  assert.equal(verifyPlatformSources(),read("manifest.sha256").trim());
}catch{ledger.errors.push("Invalid PostgreSQL or source receipt");}
writeFileSync(join(directory,"core-cases.json"),JSON.stringify(ledger,null,2)+"\n",{flag:"wx"});
process.exitCode=Number(ledger.errors.length>0);
