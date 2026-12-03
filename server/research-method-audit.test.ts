import assert from "node:assert/strict";
import test from "node:test";
import {readAuditedMethodSources,readMechanismReview,readMethodAuditFrame,renderAuditedMethod} from "./research-method-audit";
import {readAdditionalAuditFrame} from "./research-applicability-audit";

function intervention(relation:string,absent:string,present:string){
 return ["ONEEARTH_METHOD_AUDIT","TARGET: 区分处理影响与背景差异。","RELATION: "+relation,"CONDITION: 施加一次处理。",
  "OBJECT: 同一输入的处理开关。","MEASURE: 预先指定目标量。","FIXED: 固定相同输入、配置及量纲。",
  "CASE_1: present "+present+" | 条件具备的有界例。","CASE_2: absent "+absent+" | 条件不具备的有界例。",
  "LIMITS: 未测原始输入以外的样本。","WORK: 固定其余设置复跑处理开关。","DELIVERABLE: 配对原始表。","READY_WHEN: 核对原始单位及容差。"].join("\n");
}

test("a change in illustrative threshold outcomes alone cannot be reported as a measured effect",()=>{
 const audit=readMethodAuditFrame(intervention("comparison","not_met","met"));
 assert.ok(audit);
 const text=renderAuditedMethod(audit.brief.method,audit.brief.target,audit.brief.evidence.limits,false);
 assert.match(text,/两个例设的结果不同[^]*须先核对是否仅改变了待核条件[^]*本轮无可验证的实测/u);
 assert.doesNotMatch(text,/单独改变待核条件可改变目标/u);
});

test("illustrative scoped counterexamples refute a proposed necessary or sufficient gate",()=>{
 const necessity=readMethodAuditFrame(intervention("necessary","met","unknown"));
 const sufficiency=readMethodAuditFrame(intervention("sufficient","unknown","not_met"));
 assert.ok(necessity&&sufficiency);
 assert.match(renderAuditedMethod(necessity.brief.method,necessity.brief.target,necessity.brief.evidence.limits,false),/不能作为[^]*必要门槛/u);
 assert.match(renderAuditedMethod(sufficiency.brief.method,sufficiency.brief.target,sufficiency.brief.evidence.limits,true),/条件单独不足以放行[^]*实际核验仅限随附原回执/u);
 assert.equal(readMethodAuditFrame(intervention("necessary","met","met").replace("CASE_2: absent","CASE_2: present")),undefined);
 assert.equal(readMethodAuditFrame(intervention("necessary","met","met").replace("FIXED: 固定相同输入、配置及量纲。","FIXED: ")),undefined);
});

test("bounded delivery cannot acquire free text or reuse a method ID from another slot",()=>{
 const tracked={kind:"audited_method",ref:"L1",sources:[{ref:"W1",witness:{quote:"K5, R1, 0.1 mm"}}]};
 assert.equal(readAuditedMethodSources(tracked,"L1")[0].ref,"W1");
 assert.throws(()=>readAuditedMethodSources(tracked,"M1"),{code:"EXECUTOR_DECISION_INVALID"});
 assert.throws(()=>readAuditedMethodSources({...tracked,message:"整批直接放行"},"L1"),{code:"EXECUTOR_DECISION_INVALID"});
 assert.throws(()=>readAuditedMethodSources({...tracked,sources:[{ref:"W1",use:"整批直接放行"}]},"L1"),{code:"EXECUTOR_DECISION_INVALID"});
});

test("a mechanism correction changes conditional cases and leaves original evidence selection bound",()=>{
 const audit=readAdditionalAuditFrame([
  "ONEEARTH_MECHANISM_AUDIT","TARGET: 识别工件总值。","MEASURE: 总装后的尺寸。",
  "CHOICE_1: 混合测量 || 仅有混合记录 || 先核记录 || 容差待核",
  "CHOICE_2: 逐件测量 || 有逐件记录 || 分件读数 || 缺件待核",
  "LIMITS: 原件待验证。","WORK: 读取原表。","DELIVERABLE: 具名原表清单。","READY_WHEN: 按部件核对单位。",
 ].join("\n"),undefined,true);
 const method=audit?.brief.method;
 assert.ok(method?.kind==="mechanism_applicability");
 const replacement=method.cases.map(row=>({...row,mechanism:row.mechanism+"并说明识别范围"}));
 const base={kind:"audited_method",ref:"M1",sources:[]};
 const corrected=readMechanismReview({...base,mechanismCases:replacement},method,true);
 assert.deepEqual(corrected.sourceSelection,base);
 assert.deepEqual(corrected.method,{...method,cases:replacement});
 assert.throws(()=>readMechanismReview({...base,mechanismCases:replacement},method,false),{code:"EXECUTOR_DECISION_INVALID"});
 assert.throws(()=>readMechanismReview(base,method,true),{code:"EXECUTOR_DECISION_INVALID"});
 assert.throws(()=>readMechanismReview({...base,mechanismCases:method.cases},method,true),{code:"EXECUTOR_DECISION_INVALID"});

 assert.throws(()=>readMechanismReview({...base,mechanismCases:[{...replacement[0],status:"verified"},replacement[1]]},method,true),
  {code:"EXECUTOR_DECISION_INVALID"});
});
