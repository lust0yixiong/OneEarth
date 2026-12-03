import assert from "node:assert/strict";
import test from "node:test";
import {identifyLinearTarget} from "./observable-target-check";

test("mixed observations can identify a target without any pure observations",()=>{
 const rows=[[0.75,0.25],[0.25,0.75]];
 assert.deepEqual(identifyLinearTarget(rows,[6.5,11.5],[1,0]),{
  status:"identified",rank:2,value:"4",oneSolution:["4","14"],
 });
});

test("a coarser observation preserves its own target while finer components can vary",()=>{
 const rows=[[0.5,0.5],[0.5,0.5]];
 assert.deepEqual(identifyLinearTarget(rows,[9,9],[0.5,0.5]),{
  status:"identified",rank:1,value:"9",oneSolution:["18","0"],
 });
 assert.deepEqual(identifyLinearTarget(rows,[9,9],[1,0]),{
  status:"underdetermined",rank:1,oneSolution:["18","0"],alternateSolution:["17","1"],targetValues:["18","17"],
 });
 assert.deepEqual(identifyLinearTarget(rows,[9,10],[0.5,0.5]),{status:"inconsistent",rank:1});
});

test("the exact check rejects malformed dimensions and unsupported numeric precision",()=>{
 assert.throws(()=>identifyLinearTarget([[0.5]],[],[1]),/dimensions/u);
 assert.throws(()=>identifyLinearTarget([[0.00000001]],[1],[1]),/bounded-decimal/u);
 assert.throws(()=>identifyLinearTarget([[0.5]],[1],[0]),/nonzero-target/u);
});

test("bounded adapter decision and replay label the output as conditional mathematics",async()=>{
 const {readRuntimeActionDecision}=await import("./runtime-action-executor");
 const {runResearchCheck}=await import("./runtime-research-check");
 const proposal={kind:"check_linear_target",coefficients:[[1,1],[1,2]],observed:[3,5],target:[1,0]} as const;
 assert.throws(()=>readRuntimeActionDecision(JSON.stringify(proposal),true,true,{allowResearchChecks:true}));
 const parsed=readRuntimeActionDecision(JSON.stringify(proposal),true,true,{allowResearchChecks:true,allowLinearTarget:true});
 assert.equal(parsed.kind,"check_linear_target");
 if(parsed.kind!=="check_linear_target")assert.fail();
 assert.deepEqual(runResearchCheck(parsed,undefined),{
  ...proposal,scope:"declared-exact-equations",result:{status:"identified",rank:2,value:"1",oneSolution:["1","2"]},
 });
});
