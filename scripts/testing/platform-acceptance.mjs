import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {closeSync, constants, fstatSync, globSync, lstatSync, openSync, readFileSync, realpathSync} from "node:fs";
import {join} from "node:path";
import {isDeepStrictEqual} from "node:util";

const data=readFileSync(new URL("./platform-cases.json",import.meta.url));
const manifestSha256=createHash("sha256").update(data).digest("hex");
const {files,mac,conditional,extensions,sources,pgGates}=JSON.parse(data);
const scenarios=["D01","F01","F02","F03","F04","F05","F06","P01","P02","P03","P04","P05","T01","T02","X01","X02"];

export function platformPlan(platform){
  assert.ok(["linux","mac-native"].includes(platform));
  const cases=[],outside=[];
  for(const [file,groups] of Object.entries(files)){
    for(const suite of ["boundary","default","pg","control"]){
      const counters=new Map();
      for(const name of groups[suite]??[]){
        const occurrence=(counters.get(name)??0)+1;
        counters.set(name,occurrence);
        const native=mac[file]?.includes(name)??false;
        const stage=native && suite==="control"?"mac-native":suite;
        const condition=suite==="pg"&&name==="offline replay of the original published V10 handoffs and rejected statement"
          ?"v10-replay":suite==="default"&&conditional[file]?.includes(name)?(native?"native-cli":"pg"):null;
        const row={id:[stage,file,name,occurrence].join("/"),suite:stage,file,name,occurrence,condition};
        (native===(platform==="mac-native")?cases:outside).push(row);
      }
    }
  }
  return {platform,manifestSha256,cases,outside,
    scenarios:platform==="linux"?scenarios.map(id=>({id,stage:id.startsWith("F")?"F":/^[TX]/u.test(id)?"TX":"publication"})):[],
    extensions:platform==="linux"?extensions.map(([phase,subject,variant])=>({
      id:["P03",phase,subject,variant].join("/"),stage:"publication",phase,subject,variant})):[]};
}

export const linuxStages = ["export","deps","check","boundary","build","default","pg","control","publication","F","TX"];
export const macStages = ["native-policy","mach","roles","native-cli","tcp","database","nested"];
const suites = ["cases","scenarios","extensions"];
const nonempty = value => typeof value === "string" && value.trim().length > 0;
const digest = file => createHash("sha256").update(readFileSync(file)).digest("hex");

// Inventory review is explicit. A change to a test, a glob, or the PG
// registry cannot silently drop an obligation on either platform.
export function verifyPlatformSources(root = process.cwd()) {
  assert.equal(digest(join(root,"scripts/testing/platform-cases.json")),manifestSha256,"Platform manifest changed");
  const globs = ["scripts/brand.test.mjs","src/domain/*.test.ts","server/*.test.ts","server/native-executors/*.test.ts","src/workbench/**/*.test.{ts,mjs,tsx}"];
  const list = patterns => globSync(patterns,{cwd:root}).sort();
  const expected = field => Object.keys(files).filter(file => files[file][field]).sort();
  assert.deepEqual(list(globs),expected("default"),"Default test file inventory changed");
  assert.deepEqual(list("scripts/testing/*.test.mjs"),expected("control"),"Control inventory changed");
  assert.deepEqual(Object.keys(pgGates).sort(),expected("pg"),"PG file inventory changed");
  for (const [file,expectedHash] of Object.entries({...sources,...Object.fromEntries(
    Object.entries(files).map(([key,value])=>[key,value.sha256]))})) {
    const path=join(root,file);
    assert.ok(lstatSync(path).isFile() && digest(path)===expectedHash,"Review source inventory: "+file);
  }
  const pkg=JSON.parse(readFileSync(join(root,"package.json"),"utf8"));
  assert.equal(pkg.scripts.test,"node --import ./scripts/test-legacy-executor.mjs --import @ag-ui/client --import tsx --test --test-concurrency=4 "+globs.map(p=>p.startsWith("src/workbench/")?"\x27"+p+"\x27":p).join(" "));
  assert.equal(pkg.scripts["test:pg"],"node scripts/test-postgres.mjs");
  assert.equal(pkg.scripts["test:linux"],"node scripts/test-linux.mjs");
  assert.equal(pkg.scripts["test:mac-native"],"node scripts/test-mac-native.mjs");
  const all=platformPlan("linux");
  const count=(suite,rows)=>rows.filter(row=>row.suite===suite).length;
  assert.equal(count("default",all.cases)+count("default",all.outside),2177);
  assert.equal(count("pg",all.cases),192);
  assert.equal(expected("pg").length,71);
  assert.equal(all.scenarios.length,16);
  assert.equal(all.extensions.length,174);
  for(const rows of [[...all.cases,...all.outside],all.scenarios,all.extensions]){
    assert.equal(new Set(rows.map(row=>row.id)).size,rows.length);
  }
  return manifestSha256;
}

// Check this level only. A negative test's expected inner failure is evidence,
// not the exit status of its test runner. Do not copy private error payloads.
export function executionErrors(value,where="execution") {
  if(!value || typeof value!=="object" || Array.isArray(value))return [where+": malformed execution"];
  const errors=[];
  const conflict=key=>errors.push(where+": "+key);
  for(const key of ["interrupted","signal","error","aborted","cancelled","canceled","todo","filtered","filter",
    "cleanupError","timedOut","timeoutError","killed","failure"]){
    if(value[key])conflict(key);
  }
  for(const key of ["errors","failures","cleanupErrors","signalErrors","unexpectedSkips","unexecuted"]){
    if(Object.hasOwn(value,key) && (!Array.isArray(value[key])||value[key].length))conflict(key);
  }
  for(const key of ["exit","exitCode"]){
    if(Object.hasOwn(value,key)&&value[key]!==0)conflict(key);
  }
  if(Object.hasOwn(value,"cleanup") && value.cleanup!==true)conflict("cleanup");
  if(Object.hasOwn(value,"passed") && value.passed!==true)conflict("passed");
  if(Object.hasOwn(value,"status") && !["passed","skipped"].includes(value.status))conflict("status");
  if(value.reason==="input-not-authorized")conflict("input-not-authorized");
  for(const key of ["executor","execution","stageResult"]){
    if(Object.hasOwn(value,key))errors.push(...executionErrors(value[key],where+"."+key));
  }
  return errors;
}

export function macStageOf(row) {
  if(row.name.startsWith("native policy "))return "native-policy";
  if(row.name.startsWith("Mach lookup "))return "mach";
  if(row.name.startsWith("reinstalled application "))return "roles";
  if(row.condition==="native-cli")return "native-cli";
  if(row.name.startsWith("offline build "))return "tcp";
  if(row.name.startsWith("a database profile "))return "database";
  if(row.name.startsWith("nested Seatbelt "))return "nested";
  throw Error("Unmapped Mac test");
}

function directory(path) {
  const stat=lstatSync(path);
  return stat.isDirectory() && stat.uid===process.getuid() && !(stat.mode&0o022) && realpathSync(path)===path;
}

// All path components are fixed by the plan except a single artifact filename.
// Read the same regular inode we checked, rejecting links and changed files.
function checkedBytes(path,reference) {
  const before=lstatSync(path);
  assert.ok(before.isFile() && before.size>0 && before.nlink===1 && before.uid===process.getuid());
  assert.equal(realpathSync(path),path);
  const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  try {
    const same=stat=>stat.dev===before.dev && stat.ino===before.ino && stat.size===before.size &&
      stat.nlink===1 && stat.ctimeMs===before.ctimeMs;
    assert.ok(same(fstatSync(fd)));
    const bytes=readFileSync(fd);
    assert.ok(same(fstatSync(fd)) && same(lstatSync(path)) && realpathSync(path)===path);
    if(reference) {
      assert.equal(bytes.length,reference.bytes);
      assert.equal(createHash("sha256").update(bytes).digest("hex"),reference.sha256);
    }
    return bytes;
  }finally{closeSync(fd);}
}

function validSkip(row,reason) {
  if(!nonempty(reason))return false;
  switch(row.condition) {
    case "pg": return reason==="pg" || pgGates[row.file]?.includes(reason);
    case "native-cli": return reason==="ONEEARTH_TEST_NATIVE_CLIS";
    case "v10-replay": return reason==="ONEEARTH_WORK_PLAN_REPLAY_FILE";
    default: return false;
  }
}

function auditStage(context,stage,items) {
  const {plan,root,lock,selected,nonces,rows,errors,need}=context;
  const id=stage.id,base=join(root,id);
  assert.ok(directory(base));
  assert.equal(stage.evidence.file,id+"/result.json");
  const request=JSON.parse(checkedBytes(join(base,"request.json")));
  const receipt=JSON.parse(checkedBytes(join(base,"result.json"),stage.evidence));
  errors.push(...executionErrors(receipt,id+" receipt"));
  for(const key of ["schema","stage","identity","manifestSha256"]){
    const expected=key==="stage"?id:key==="identity"?lock:plan[key];
    need(isDeepStrictEqual(request[key],expected)&&isDeepStrictEqual(receipt[key],expected),id+" wrong "+key);
  }
  need(request.selected===selected && isDeepStrictEqual(request.items,items),id+" wrong selection");
  need(nonempty(request.nonce)&&receipt.nonce===request.nonce&&!nonces.has(request.nonce),id+" invalid nonce");
  nonces.add(request.nonce);
  need(receipt.exit===stage.exit && receipt.cleanup===true && receipt.passed===true &&
    isDeepStrictEqual(stage.command,receipt.command),id+" inconsistent executor outcome");
  const artifacts=new Set();
  assert.ok(Array.isArray(receipt.artifacts)&&receipt.artifacts.length);
  for(const artifact of receipt.artifacts) {
    const file=artifact.file;
    assert.ok(nonempty(file) && /^[a-zA-Z0-9_-]+\.(?:json|txt|tap|jsonl)$/u.test(file));
    const normalized=file.toLowerCase();
    assert.ok(!["request.json","result.json"].includes(normalized) && !artifacts.has(normalized));
    artifacts.add(normalized);
    checkedBytes(join(base,file),artifact);
  }
  const pending=new Map(items.map(item=>[item.id,item]));
  assert.ok(Array.isArray(receipt.results));
  for(const [index,raw] of receipt.results.entries()) {
    const label=id+" result "+index;
    errors.push(...executionErrors(raw,label));
    const item=pending.get(raw.id), row=rows.get(raw.id);
    need(!!item&&!!row,label+" unexpected or repeated");
    if(!item||!row)continue;
    pending.delete(raw.id);
    need(Object.entries(item).every(([k,v])=>raw[k]===v),label+" identity");
    need(raw.status===row.status && (raw.reason??"")===(row.reason??""),label+" result mismatch");
    for(const field of ["exit","exitCode"])need(Object.hasOwn(raw,field)===Object.hasOwn(row,field)&&
      raw[field]===row[field],label+" "+field+" mismatch");
    need(receipt.artifacts.some(a=>a.file===raw.artifact),label+" missing artifact");
    need(isDeepStrictEqual(stage.evidence,row.evidence),label+" wrong receipt");
  }
  need(!pending.size,id+" missing receipt results");
}

export function validatePlatformReport(plan,report,options={}) {
  const errors=[];
  const need=(ok,message)=>{if(!ok)errors.push(message);};
  let directed=false;
  try {
    const {sha,tree,evidenceRoot:root}=options;
    const lock={sha,tree};
    const trusted=platformPlan(plan.platform);
    const linux=plan.platform==="linux";
    const ids=linux?linuxStages:macStages;
    const stageOf=linux?row=>row.suite??row.stage:macStageOf;
    const selected=Object.hasOwn(options,"selectedStage")?options.selectedStage:
      Object.hasOwn(plan,"selectedStage")?plan.selectedStage:null;
    directed=selected!==null;
    need(!directed||ids.includes(selected),"Unknown selection");
    need(!Object.hasOwn(plan,"selectedStage")||plan.selectedStage===selected,"Conflicting trusted selection");
    need(report.selectedStage===selected,"Wrong reported selection");
    need(plan.schema===(linux?"oneearth.linux/1":"oneearth.mac-native/1"),"Wrong schema");
    need(isDeepStrictEqual(plan.stages.map(s=>s.id),ids),"Invalid stage plan");
    for(const key of ["platform","manifestSha256","outside",...suites]){
      need(isDeepStrictEqual(trusted[key],plan[key]),"Unexpected plan "+key);
    }
    for(const key of ["schema","platform","manifestSha256","outside"]){
      need(isDeepStrictEqual(report[key],plan[key]),"Wrong "+key);
    }
    need(Object.values(lock).every(v=>typeof v==="string"&&/^[a-f0-9]{40}$/u.test(v))&&
      isDeepStrictEqual(report.identity,lock)&&isDeepStrictEqual(report.identityAfter,lock),"Wrong or changed identity");
    // A directed run has a separate verdict and an exact unselected ledger.
    const {passed,unexecuted:ledger,...execution}=report;
    errors.push(...executionErrors(execution,"report"));
    need(report.passed===!directed && report.directedPassed===directed && report.cleanup===true &&
      Array.isArray(report.failures) && (!Object.hasOwn(report,"rawPassed")||report.rawPassed===!directed)&&
      (!Object.hasOwn(report,"rawDirectedPassed")||report.rawDirectedPassed===directed),"Execution did not pass");
    need(isDeepStrictEqual(report.stages.map(s=>s.id),ids),"Stage sequence mismatch");
    const rows=new Map(), skips=new Map(), unexecuted=[];
    const checkOutside=(row,label)=>{
      const {exit,exitCode,cleanup,status,...rest}=row;
      errors.push(...executionErrors(rest,label));
      need(row.status==="unexecuted"&&nonempty(row.reason)&&row.evidence==null&&row.exit==null&&
        row.exitCode==null&&row.cleanup==null&&row.artifact==null&&row.passed==null&&
        (row.command===undefined||isDeepStrictEqual(row.command,[])),label+" claimed unselected work");
      unexecuted.push(row.id);
    };
    for(const stage of report.stages){
      if(directed&&stage.id!==selected){checkOutside(stage,stage.id);continue;}
      errors.push(...executionErrors(stage,stage.id));
      const command=Array.isArray(stage.command)&&stage.command.length&&stage.command.every(nonempty);
      need(stage.status==="passed"&&stage.exit===0&&stage.cleanup===true&&command&&stage.evidence,stage.id+" invalid stage");
    }
    for(const field of suites) {
      const remaining=new Map(plan[field].map(item=>[item.id,item]));
      need(Array.isArray(report[field])&&report[field].length===remaining.size,"Wrong count in "+field);
      for(const [index,actual] of report[field].entries()){
        const item=remaining.get(actual.id),label=field+" "+index;
        need(!!item,label+" unexpected or repeated");
        if(!item)continue;
        remaining.delete(item.id);
        need(Object.entries(item).every(([k,v])=>actual[k]===v),label+" changed identity");
        if(directed&&stageOf(item)!==selected){checkOutside(actual,label);continue;}
        rows.set(item.id,actual);
        errors.push(...executionErrors(actual,label));
        if(actual.status==="skipped"&&validSkip(item,actual.reason))skips.set(item.id,actual.reason);
        else need(actual.status==="passed",label+" not passed");
      }
      need(!remaining.size,"Missing "+field);
    }
    need(Array.isArray(ledger)&&isDeepStrictEqual([...unexecuted].sort(),[...ledger].sort()),"Unexecuted ledger mismatch");
    need(Array.isArray(report.skips)&&report.skips.length===skips.size,"Skip count mismatch");
    for(const {id,reason} of report.skips)need(skips.get(id)===reason&&skips.delete(id),"Unmatched skip");
    need(!skips.size,"Unreported skip");
    // Never resolve a directory from reported IDs or evidence references.
    if(!nonempty(root)||!directory(root))throw Error("Invalid evidence directory");
    const context={plan,root,lock,selected,nonces:new Set(),rows,errors,need};
    for(const id of ids) {
      if(directed&&id!==selected)continue;
      const stage=report.stages.find(s=>s.id===id);
      const items=suites.flatMap(field=>trusted[field]).filter(row=>stageOf(row)===id);
      try { auditStage(context,stage,items); }
      catch { errors.push(id+" invalid, missing or changed evidence"); }
    }
  }catch{errors.push("Invalid report, plan or evidence root");}
  return {passed:!directed&&!errors.length,directedPassed:directed&&!errors.length,errors};
}
