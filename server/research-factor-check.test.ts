import assert from "node:assert/strict";
import test from "node:test";
import {factorPlan,readFactorTransform,renderFactorResult,runFactorTransform} from "./research-factor-check";
import {readAdditionalAuditFrame,renderAdditionalMethod} from "./research-applicability-audit";

function check(value:unknown){
 const request=readFactorTransform(value);
 assert.ok(request);
 return runFactorTransform(request);
}
const base={kind:"check_factor_transform",factor:"X",transform:"weight",from:1,to:4};

test("weighted ranking uses a single weight, compares original and replacement, and flags true ties",()=>{
 const example={algorithm:"weighted_rank",factors:["X","Y"],rows:[[2,0],[1,3]],weights:[1,1]};
 const result=check({...base,example});
 assert.deepEqual([result.baseline,result.alternative,result.comparison],[[2,1],[1,2],"different"]);
 assert.equal(check({...base,to:3,example}).comparison,"ambiguous");
 const offset={...example,rows:example.rows.map(row=>row.map(value=>value+10000-3))};
 assert.deepEqual([check({...base,example:offset}).baseline,check({...base,example:offset}).alternative],[[2,1],[1,2]]);
 assert.equal(readFactorTransform({...base,example:{...example,weights:[2,1]}}),undefined);
 assert.equal(readFactorTransform({...base,changes:[{factor:"Y",to:0.1}],example}),undefined);
});

test("scaling one factor leaves the other contributions fixed and preserves numerical invariance",()=>{
 const result=check({...base,transform:"scale",to:0.5,example:{algorithm:"weighted_rank",factors:["X","Y","Z"],
  rows:[[4,8,0],[1,0,6]],weights:[1,1,1]}});
 assert.equal(result.comparison,"same");
 const rows=[[0,0],[0,1],[4,0],[4,1]];
 const sample={...base,transform:"scale",to:0.1,example:{algorithm:"two_clusters",factors:["X","Y"],rows,weights:[1,1]}};
 const a=check(sample),b=check({...sample,example:{...sample.example,rows:rows.map(row=>row.map(value=>value*1e-8))}});
 assert.deepEqual([a.baseline,a.alternative], [{left:[1,2],right:[3,4]},{left:[1,3],right:[2,4]}]);
 assert.deepEqual([a.baseline,a.alternative],[b.baseline,b.alternative]);
 assert.equal(check({...sample,example:{...sample.example,rows:rows.map(()=>[0,0])}}).comparison,"ambiguous");
});

test("no original decision function yields a separate executable protocol without a claimed effect",()=>{
 const result=check(base);
 assert.equal(result.status,"plan_only");
 assert.match(factorPlan(result).work,/只将「X」[^]*从 1 改为 4[^]*其余列的原值、尺度和权重/u);
 assert.match(renderFactorResult(result),/不能声称实际分类或排序会变化[^]*删项[^]*全局预处理/u);
 assert.equal(readAdditionalAuditFrame("ONEEARTH_FACTOR_AUDIT\nTARGET: 核查\nMEASURE: 次序\nLIMITS: 缺原件"),undefined);
});

const mechanism=["ONEEARTH_MECHANISM_AUDIT","TARGET: 比较适用条件。","MEASURE: 目标量。",
 "CHOICE_1: 甲类 || 前提甲 || 机制甲 || 失效甲","CHOICE_2: 乙类 || 前提乙 || 机制乙 || 失效乙",
 "LIMITS: 精度待核。","WORK: 取得原件。","DELIVERABLE: 核对表。","READY_WHEN: 确定适用范围。"];
test("two and three mechanism categories are accepted; missing, duplicate and extra labels are rejected",()=>{
 const two=readAdditionalAuditFrame(mechanism.join("\n"));
 const three=readAdditionalAuditFrame([...mechanism.slice(0,5),"CHOICE_3: 丙类 || 前提丙 || 机制丙 || 失效丙",...mechanism.slice(5)].join("\n"));
 assert.ok(two?.brief.method.kind==="mechanism_applicability");
 assert.ok(three?.brief.method.kind==="mechanism_applicability");
 assert.equal(two.brief.method.cases.length,2);
 assert.equal(three.brief.method.cases.length,3);
 assert.match(renderAdditionalMethod(two.brief.method,two.brief.target,two.brief.evidence.limits,"无实测"),/条件性机制判断[^]*失效或需另核[^]*实测精度/u);
 assert.equal(readAdditionalAuditFrame(mechanism.filter(row=>!row.startsWith("WORK")).join("\n")),undefined);
 assert.equal(readAdditionalAuditFrame(mechanism.map(row=>row.replace("CHOICE_2","CHOICE_1")).join("\n")),undefined);
 assert.equal(readAdditionalAuditFrame([...mechanism,"EXTRA: 字段"].join("\n")),undefined);
});
