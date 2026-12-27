import assert from "node:assert/strict";
import {basename} from "node:path";
import {executionErrors} from "./platform-acceptance.mjs";
import {parseNodeTap} from "./node-tap.mjs";

// Check the runner outcome separately from the expected error inside V12.
export function verifyNested(request, observation, tap) {
  const errors=executionErrors(observation,"nested");
  assert.equal(errors.length,0,errors.join(", "));
  assert.equal(request.stage,"nested");
  assert.equal(request.items.length,1);
  for(const key of Object.keys(request))assert.deepEqual(observation[key],request[key],"Unexpected observer "+key);
  const {name,denial,processes}=observation;
  assert.equal(name,request.items[0].name);
  assert.ok(observation.complete===true && observation.exit===0 && observation.passed===true && observation.cleanup===true);
  assert.deepEqual(observation.counts,{tests:"1",pass:"1",fail:"0",cancelled:"0",skipped:"0",todo:"0"});
  const parsed=parseNodeTap(tap);
  assert.deepEqual(parsed.errors,[]);
  assert.deepEqual(parsed.rows,[{name,failed:false,skip:null}]);
  assert.equal(tap.split("\n").filter(line=>line==="ok 1 - "+name).length,1);
  assert.deepEqual(denial.headFailure,{status:71,signal:null,stderr:"sandbox-exec: sandbox_apply: Operation not permitted"});
  assert.ok(denial.testOnly==="nested-denial" && denial.passed===false && denial.cleanup===true &&
    !denial.interrupted && !("owned" in denial) && !("identity" in denial));
  for(const field of ["stages","commands","cleanupErrors"])assert.deepEqual(denial[field],[]);
  assert.ok(processes.every(p=>Number.isSafeInteger(p.pid)&&p.pid>1&&p.outboundDenied===true));
  let parent=null;
  for(const program of ["node",null,"node","node","node","sandbox-exec"]){
    const matches=processes.filter(p=>p.parent===parent&&(!program||basename(p.executable)===program));
    assert.equal(matches.length,1,"Missing or ambiguous process ancestry");
    parent=matches[0].pid;
  }
}
