import assert from "node:assert/strict";
import test from "node:test";
import {publicResearchLanguage} from "./public-research-language";
import {factorPlan,readFactorTransform,runFactorTransform} from "./research-factor-check";
import {readAdditionalAuditFrame,renderAdditionalMethod} from "./research-applicability-audit";

test("publishing translates schema identifiers and preserves ordinary technical vocabulary",()=>{
 const text=publicResearchLanguage("本轮仅依据 phase 2 输入判读；尚无 receiptSummaries、researchEvidence、materials/materialContexts、capabilities。"+
  "单因素核对仅为 plan_only。（已记录的单因素核对：factor=X，status=plan_only）。"+
  "保持 signal phase、receiver capabilities 和 phase 2 trial；变量 `phase` 表示相位，与 researchEvidence 无关。");
 assert.doesNotMatch(text,/phase 2 输入|receiptSummaries|researchEvidence|materialContexts|plan_only|factor=X/u);
 assert.match(text,/本轮仅依据已核记录[^]*获准工具[^]*尚未实测/u);
 assert.doesNotMatch(text,/本轮仅依据本轮|。。/u);
 assert.match(text,/signal phase、receiver capabilities 和 phase 2 trial；变量 `phase` 表示相位/u);
});

test("relative influence requires a matched metric and comparable controls across effects and repeats",()=>{
 const request=readFactorTransform({kind:"check_factor_transform",factor:"X",transform:"scale",from:1,to:0.1});
 assert.ok(request);
 const report=runFactorTransform(request);
 const partition=factorPlan(report,"partition"),ranking=factorPlan(report,"ranking");
 assert.match(partition.deliverable,/对象键[^]*交叉表[^]*ARI/u);
 assert.match(ranking.deliverable,/名次、换位对[^]*并列/u);
 assert.match(partition.work,/至少两个有依据且可比的改幅和方向[^]*双向[^]*一个合理改幅时只报告该点/u);
 assert.match(partition.work,/确定性算法[^]*随机过程[^]*配对重采样[^]*其它候选因素/u);
 assert.match(partition.readyWhen,/单次变或不变[^]*该改幅[^]*稳定超过基线波动[^]*其它候选的可比变化/u);
 const frame="ONEEARTH_FACTOR_AUDIT\nTARGET: 核查\nMEASURE: 对象分组\nLIMITS: 缺原件";
 assert.ok(readAdditionalAuditFrame(frame,report));
 assert.equal(readAdditionalAuditFrame(frame,report,true),undefined);
 assert.equal(readAdditionalAuditFrame(frame.replace("LIMITS:","COMPARE: partition\nLIMITS:"),report,true)?.brief.method.kind,"factor_attribution");
});

test("hypothetical mechanism text is labeled separately from any confirmed product facts",()=>{
 const lines=["ONEEARTH_MECHANISM_AUDIT","TARGET: 核对设备用途。","MEASURE: 目标量。",
  "CHOICE_1: 同名设备甲 || 若具备原始输入 || 理论上可做条件比较 || 不适用于换了介质",
  "CHOICE_2: 同名设备乙 || 若已有原始基线 || 可比较输入 || 基线缺失不能归因",
  "LIMITS: 产品版本及精度待查。","WORK: 核查产品原文。","DELIVERABLE: 适用范围表。","READY_WHEN: 核定版本和字段。"];
 const audit=readAdditionalAuditFrame(lines.join("\n"),undefined,true);
 assert.ok(audit);
 assert.match(renderAdditionalMethod(audit.brief.method,audit.brief.target,audit.brief.evidence.limits,"本轮无可验证的实测"),
  /待核机制假设[^]*阈值和偏差方向[^]*待核条件或假设[^]*同版本原文或字段/u);
});
