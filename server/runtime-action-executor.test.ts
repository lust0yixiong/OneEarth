import assert from "node:assert/strict";
import test from "node:test";
import {readRuntimeActionDecision} from "./runtime-action-executor";
test("model proposals cannot supply write authority or independent writes",()=>{
 for(const action of [{capability:"adopt_research_range",range:{},expectedRevision:1},{capability:"present_catalogue",target:{items:[]}},{capability:"clear_research_range",targetRef:"range:valid",expectedRevision:1}])
  assert.throws(()=>readRuntimeActionDecision(JSON.stringify({kind:"operations",operations:[{action}]})));
 assert.throws(()=>readRuntimeActionDecision(JSON.stringify({kind:"operations",operations:[{action:{capability:"clear_research_range",targetRef:"range:valid"},completion:"independent"}]})));
 assert.deepEqual(readRuntimeActionDecision(JSON.stringify({kind:"operations",operations:[{action:{capability:"present_catalogue",targetRef:"catalogue:original"}}]})),{kind:"operations",operations:[{action:{capability:"present_catalogue",targetRef:"catalogue:original"},completion:"await-result",cancelScope:"run"}]});
});

test("the previous Flash revisions do not parse navigation or observation proposals",()=>{
 const actions=[{capability:"navigate_map",targetRef:"navigation:original",place:"杭州"},{capability:"read_observation",targetRef:"observation:original"}];
 for(const action of actions){
  const raw=JSON.stringify({kind:"operations",operations:[{action}]});
  assert.throws(()=>readRuntimeActionDecision(raw));
  assert.throws(()=>readRuntimeActionDecision(raw,true));
  assert.deepEqual(readRuntimeActionDecision(raw,true,true),{kind:"operations",operations:[{action,completion:"await-result",cancelScope:"run"}]});
 }
});

import {assertRuntimeActionPrivateInput} from "./runtime-action-privacy";
import {executorAccessHash} from "./executor-run-authority";
test("current and previously consumed source capabilities are refused in visible input without storing raw keys",()=>{
 const key="9e".repeat(32),hash=executorAccessHash(key);
 for(const input of [{query:key},{humanAnswer:{text:"不要 "+key}},{receipt:{title:"x"+key+"f"}},{targets:{title:key}}])assert.throws(()=>assertRuntimeActionPrivateInput(input,[hash]),/凭据/u);
 assert.doesNotThrow(()=>assertRuntimeActionPrivateInput({coverageRevision:hash},[hash]));
});

import {assertRuntimeActionPhase,RuntimeActionPhaseUnsupported,runtimeActionPhaseLimits} from "./runtime-action-executor";
test("phase capability limits allow mixed reads but refuse multiple presentations without rewriting the saved decision",()=>{
 assert.equal(runtimeActionPhaseLimits.maxPresentCatalogue,1);
 const raw=JSON.stringify({kind:"operations",operations:[{query:"第一项合法公开查找"},{action:{capability:"present_catalogue",targetRef:"catalogue:first"}},{action:{capability:"present_catalogue",targetRef:"catalogue:second"}}]});
 const decision=readRuntimeActionDecision(raw),before=structuredClone(decision);
 assert.throws(()=>assertRuntimeActionPhase(decision),(error:unknown)=>error instanceof RuntimeActionPhaseUnsupported&&error.code==="EXECUTOR_PHASE_CAPABILITY_UNSUPPORTED"&&error.message.includes("每阶段"));
 assert.deepEqual(decision,before);
 assert.doesNotThrow(()=>assertRuntimeActionPhase(readRuntimeActionDecision(JSON.stringify({kind:"operations",operations:[{query:"独立读一"},{query:"独立读二"},{action:{capability:"query_catalogue",targetRef:"scope:first"}},{action:{capability:"present_catalogue",targetRef:"catalogue:one"}}]}))));
});
