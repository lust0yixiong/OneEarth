import assert from "node:assert/strict";
import test from "node:test";
import {requestsCandidateMaterialPlan,validateCandidatePlanRequest} from "./research-candidate-route";

test("the catalogue-only workflow starts on source choices, comparisons and handoffs",()=>{
 for(const question of [
  "从现有仓库目录里请挑哪些材料值得第一步调取？",
  "给团队一份资料清单，分别列版本和最先要补的字段。",
  "能否找另一来源作对比，或按留出区域设计一个核查？",
  "Which datasets should I obtain first?",
  "Give my colleague a source handoff with version and entry for each file.",
 ])assert.equal(requestsCandidateMaterialPlan(question),true,question);
});
test("a real calculation or exact public source remains on the evidence workflow",()=>{
 for(const question of [
  "我已拿到原表，请列数据清单，然后现在计算实际误差。",
  "找另一来源，再直接算出原预测误差。",
  "给一个数据清单，先读取 https://example.org/source.pdf 的原文件。",
  "Which datasets should I obtain before you compute the result using the attached files?",
  "把最后一次模型的编号和原始分组结果直接给我。",
  "先列候选资料清单，再读取厂家年鉴原表并逐字引用有关段落。",
  "Give me a source shortlist and use the two provided arrays to compute the measured error.",
  "列出可比来源，并重跑模型。",
  "上一轮查地表温度，这次请找地下水监测的替代来源。",
  "先给一份材料清单，说明实验组与对照组之间差异是否显著。",
  "列出资料清单并判断两种方案哪种更准。",
  "请给目录来源清单并核实底层测量是否被校准。",
  "Which datasets should I obtain and is the model calibrated?",
  "如何判断改变温度的单位是否影响排序？再给一份资料清单。",
  "Give me a source shortlist. What did the official instrument manual actually say?",
  "Give me a source shortlist absent from every saved batch.",
 ])assert.equal(requestsCandidateMaterialPlan(question),false,question);
});

test("an explicit holdout stays in the plan with the originally requested unit and criterion",()=>{
 const question="给出材料清单和时间留出检验计划，报告预测误差的验收标准。";
 assert.throws(()=>validateCandidatePlanRequest(question,{}));
 assert.throws(()=>validateCandidatePlanRequest(question,{holdout:{unit:"spatial-block",criterion:"prediction-error"}}));
 assert.throws(()=>validateCandidatePlanRequest(question,{holdout:{unit:"time-window",criterion:"rank-stability"}}));
 assert.doesNotThrow(()=>validateCandidatePlanRequest(question,{holdout:{unit:"time-window",criterion:"prediction-error"}}));
 assert.doesNotThrow(()=>validateCandidatePlanRequest("请给材料清单，暂不用设计留出检验。",{}));
});
