import assert from "node:assert/strict";
import test from "node:test";
import {readCandidateMaterialPlan,readReadinessPreparationPlan} from "./research-candidate-materials";
import {matchDeliveredWorkPlan,matchesDeliveredPlanEvidence} from "./research-work-plan";
import type {CatalogueFactEntry,CatalogueFacts} from "./runtime-catalogue-facts";

const invalid={code:"EXECUTOR_DECISION_INVALID",issue:"invalid-shape",shapeIssue:"answer-fields"};
const entry=(ref:number,overrides:Partial<CatalogueFactEntry>={}):CatalogueFactEntry=>({
 ref,sourceSystem:"assertion",entryId:`entry-${ref}`,title:`Inspection sheet ${ref}`,source:"Public Records Office",
 sourceUrl:`https://example.org/sheets/${ref}`,catalogueVersion:"R4",versionStatus:"recorded",
 sourceReceipt:{operationId:`operation-${ref}`,batchId:"verified-batch"},...overrides,
});
const facts=(entries:CatalogueFactEntry[]):CatalogueFacts=>({
 entries,omittedEntries:0,counts:{batches:1,occurrences:entries.length,distinctEntries:entries.length,
  entriesWithMissingVersion:0,entriesWithVersionConflict:0,unverifiedOccurrences:0,literatureOccurrences:0},
});
const item=(ref:number,role="original-input-candidate")=>({ref,role,checks:["coverage"]});
const replay={
 kind:"candidate_material_plan",items:[item(1),item(2,"derived-alternative")],
 firstAction:{kind:"verify-candidate",ref:1,check:"coverage"},
 analysis:{kind:"replay",prerequisites:["sample-and-boundary"]},
};
const documents=facts([entry(1,{reportedYears:[2020,2022],catalogueYears:[2019,null],
 reportedUtcWindow:[Date.UTC(2020,0,1),Date.UTC(2023,0,1)]}),
 entry(2,{title:"Surface wear estimates",resourceType:"Derived estimates",catalogueVersion:"Model R2"})]);
const contextual={contextualItems:true};
const wearAssessment={anchor:{field:"title",quote:"wear estimates"},
 use:"把材料磨损估算作为工位级观测的交叉核验候选",
 scope:"用北厂区同月记录核对工位温度与磨损口径，再汇总到同一生产线",
 excludeWhen:"候选只给季度厂级总量，无法验证与工位观测的对应"};
const inspectionAssessment={anchor:{field:"title",quote:"Inspection sheet"},
 use:"核对工位检查记录是否是旧分析实际采用的矩阵输入",
 scope:"同一北厂区、2022年、同一工位和检查批次",
 excludeWhen:"核不到原运行的输入清单或原表没有工位标识"};

test("candidate plans publish only catalogue values and preserve the original replay prerequisites",()=>{
 const result=readCandidateMaterialPlan(replay,documents);
 const {message,researchWorkPlan,researchEvidence}=result;
 assert.match(message,/\[Inspection sheet 1\]\(https:\/\/example\.org\/sheets\/1\).*原分析输入候选.*目录版本 R4/u);
 assert.match(message,/目录转录的报告时段 2020–2022 年；目录标注的年份 2019 年起，末年未载/u);
 assert.match(message,/2020-01-01T00:00:00\.000Z 至 2023-01-01T00:00:00\.000Z/u);
 assert.match(message,/Surface wear estimates[^\n]*估算替代候选[^\n]*目录版本 Model R2[^\n]*估算或派生方法/u);
 assert.doesNotMatch(message,/\bC[0-9]+\b|\b(?:recorded|observed|derived-alternative|original-input-candidate)\b/u);
 assert.deepEqual(researchEvidence?.map(use=>[use.level,use.origin.operationId,use.origin.version]),
  [["locator","operation-1","R4"],["locator","operation-2","Model R2"]]);
 assert.match(researchWorkPlan?.work??"",/Inspection sheet 1[^]*空间范围、时段、粒度/u);
 assert.deepEqual(researchWorkPlan?.gaps.map(gap=>gap.split("，")[0]),[
  "本次分析使用的样本 × 变量矩阵","本次分析的原始设置和运行记录","原始样本清单与分组或边界说明",
 ]);
 assert.match(researchWorkPlan?.readyWhen??"",/原矩阵和原设置[^]*才开始复算/u);
 const roundTrip=matchDeliveredWorkPlan(message,message,{sourceRunId:"run",sourceTurnId:"turn",version:"1"},researchWorkPlan);
 assert.equal(roundTrip?.work,researchWorkPlan?.work);
 assert.equal(matchesDeliveredPlanEvidence(message,message),true);
 assert.equal(matchesDeliveredPlanEvidence(message,message.replace("Surface wear estimates","Different worksheet")),false);
});

test("no catalogue is sufficient for a concrete request for the first missing original",()=>{
 const result=readCandidateMaterialPlan({...replay,items:[],firstAction:{kind:"request-original",artifact:"original-settings"},
  analysis:{kind:"replay",prerequisites:[]}},undefined);
 assert.equal(result.researchEvidence,undefined);
 assert.match(result.message,/尚未定位[^]*向原分析维护人或原发布方索取「本次分析的原始设置和运行记录」/u);
 assert.match(result.message,/预处理顺序、缺测规则、尺度、权重、算法及参数/u);
 assert.equal(result.researchWorkPlan?.gaps.length,2);
 assert.match(result.researchWorkPlan?.gaps[0]??"",/^本次分析的原始设置/u);
 assert.match(result.researchWorkPlan?.gaps[1]??"",/^本次分析使用的样本 × 变量矩阵/u);
});

test("unavailable and conflicting metadata stay explicit and each variant keeps its own link, version and coverage",()=>{
 const result=readCandidateMaterialPlan({...replay,items:[item(1),item(2,"background")]},
  facts([entry(1,{versionStatus:"conflict",title:undefined,catalogueVersion:undefined,sourceUrl:undefined,sourceReceipt:undefined,variants:[
   {title:"Run [A]",sourceUrl:"https://example.org/old",catalogueVersion:"R1",reportedYears:[2011,2012]},
   {title:"Run B",sourceUrl:"https://example.org/new",catalogueVersion:"R2",reportedYears:[2017,2021]},
  ]}),entry(2,{versionStatus:"incomplete",sourceUrl:undefined,catalogueVersion:undefined})]));
 assert.match(result.message,/目录版本互有冲突/u);
 assert.match(result.message,/\[Run &#91;A&#93;\]\(https:\/\/example\.org\/old\)\.?.*目录版本 R1.*2011–2012 年/u);
 assert.match(result.message,/\[Run B\]\(https:\/\/example\.org\/new\)\.?.*目录版本 R2.*2017–2021 年/u);
 assert.match(result.message,/部分目录记录未载版本。目录未提供时段。目录未载入口/u);
 assert.equal(result.researchEvidence?.[0].origin.version,undefined);
 assert.equal(result.researchEvidence?.[0].origin.operationId,undefined);
 assert.match(result.researchWorkPlan?.work??"",/按目录条目「entry-1」定位发布方/u);
});

test("exact catalogue refs and bounded check fields reject forged roles and free-form evidence",()=>{
 for(const decision of [
  {...replay,items:[item(1),item(99)]},
  {...replay,items:[item(1),item(1)]},
  {...replay,items:[item(1),item(2)]},
  {...replay,items:[{...item(1),title:"Faked document"}]},
  {...replay,items:[{...item(1),checks:["coverage","coverage"]}]},
  {...replay,items:[{...item(1),checks:["ready"]}]},
  {...replay,firstAction:{kind:"verify-candidate",ref:2,check:"matching-keys"}},
  {...replay,analysis:{kind:"replay",prerequisites:[],ready:true}},
  {...replay,message:"C999 proves the original analysis used it."},
 ])assert.throws(()=>readCandidateMaterialPlan(decision,documents),invalid);
 assert.throws(()=>readCandidateMaterialPlan(replay,undefined),invalid);
 assert.throws(()=>readCandidateMaterialPlan(replay,facts([entry(1),entry(1),entry(2)])),invalid);
});

test("a source-optional grouped holdout freezes training and uses same-source held-out inputs and a defined criterion",()=>{
 const holdout={unit:"spatial-block",criterion:"group-agreement",checks:["missing-inputs"]};
 const selection={...replay,items:[item(1)],holdout,analysis:{kind:"comparison",prerequisites:[]}};
 const noExtraSource=readCandidateMaterialPlan(selection,documents);
 assert.match(noExtraSource.message,/按空间块切分并冻结留出范围[^]*只用训练样本拟合预处理[^]*固定后的规则应用到留出样本/u);
 assert.match(noExtraSource.message,/预先写明评价口径[^]*交叉表和一致率[^]*无法归属的比例[^]*同一测量来源/u);
 assert.doesNotMatch(noExtraSource.message,/辅助的跨来源核对/u);
 assert.match(noExtraSource.researchWorkPlan?.gaps[0]??"",/可沿用本任务的原测量/u);
 assert.match(noExtraSource.researchWorkPlan?.readyWhen??"",/如需复算原分析[^]*原矩阵和原设置/u);
 const external=readCandidateMaterialPlan({...selection,items:[item(1),item(2,"independent-comparison")],holdout:{...holdout,ref:2}},documents);
 assert.match(external.message,/Surface wear estimates[^]*辅助的跨来源核对[^]*原测量来源中的留出样本/u);
 assert.throws(()=>readCandidateMaterialPlan({...selection,holdout:{...holdout,ref:1}},documents),invalid);
 assert.throws(()=>readCandidateMaterialPlan({...selection,holdout:{...holdout,criterion:"unknown"}},documents),invalid);
});

test("twelve separately named entries retain their individual links and identity",()=>{
 const entries=Array.from({length:13},(_,index)=>entry(index+1));
 const items=entries.map(row=>item(row.ref));
 const result=readCandidateMaterialPlan({...replay,items:items.slice(0,12)},facts(entries));
 assert.equal(result.researchEvidence?.length,12);
 for(const row of entries.slice(0,12))assert.ok(result.message.includes(`[${row.title}](${row.sourceUrl})`));
 assert.ok(!result.message.includes("Inspection sheet 13"));
 assert.throws(()=>readCandidateMaterialPlan({...replay,items},facts(entries)),invalid);
});

test("an empty or negative receipt supports a missing-input plan and cannot authorize pairing",()=>{
 const draft={kind:"candidate_material_plan",items:[],firstAction:{kind:"request-original",artifact:"comparison-records"},
  analysis:{kind:"comparison",prerequisites:[]}};
 const result=readReadinessPreparationPlan(draft,undefined);
 assert.match(result.message,/当前可做[^]*登记缺件[^]*实证开工条件仍待逐项核实/u);
 assert.match(result.researchWorkPlan?.gaps[0]??"",/分别取得两侧原始记录[^]*标识、时间、位置、相关层位/u);
 assert.match(result.researchWorkPlan?.gaps[1]??"",/对齐规则及实际核对结果[^]*时空或层位容差/u);
 assert.match(result.researchWorkPlan?.readyWhen??"",/逐项核实所有所需原始记录及对齐规则/u);
 for(const injection of [
  {...draft,readyWhen:"No field definition is enough to start the pair."},
  {...draft,analysis:{...draft.analysis,ready:true}},
  {...draft,firstAction:{...draft.firstAction,work:"Pair the records anyway"}},
 ])assert.throws(()=>readReadinessPreparationPlan(injection,undefined),invalid);
});

test("a verified catalogue candidate gives an actionable entrance without satisfying the replay gate",()=>{
 const readyCheck=readReadinessPreparationPlan({...replay,items:[item(1)]},documents);
 assert.match(readyCheck.message,/\[Inspection sheet 1\]\(https:\/\/example\.org\/sheets\/1\)/u);
 assert.match(readyCheck.message,/实证开工条件仍待逐项核实/u);
 assert.match(readyCheck.researchWorkPlan?.readyWhen??"",/原矩阵和原设置[^]*才开始复算/u);
 assert.equal(readyCheck.researchEvidence?.[0].level,"locator");
 const legacy=readCandidateMaterialPlan({...replay,items:[item(1)]},documents);
 assert.doesNotMatch(legacy.message,/实证开工条件仍待逐项核实/u);
});

test("contextual handoff visibly separates exact directory text, per-item applicability and both deliverables",()=>{
 const draft={...replay,items:[
  {...item(1),assessment:inspectionAssessment},
  {...item(2,"derived-alternative"),assessment:wearAssessment},
 ]};
 const answer=readCandidateMaterialPlan(draft,documents,contextual);
 assert.match(answer.message,/\[Inspection sheet 1\][^]*目录摘录　题名「Inspection sheet」[^]*候选用途与核验（待验证）[^]*北厂区、2022年、同一工位/u);
 assert.match(answer.message,/\[Surface wear estimates\][^]*目录摘录　题名「wear estimates」[^]*候选用途与核验（待验证）[^]*同一生产线[^]*季度厂级总量/u);
 assert.match(answer.researchWorkPlan?.deliverable??"",/逐项来源台账[^]*所选 2 项候选[^]*可比范围[^]*样本 × 变量矩阵、原始设置和运行记录/u);
 assert.deepEqual(answer.researchEvidence?.map(evidence=>evidence.level),["locator","locator"]);
 assert.equal(matchesDeliveredPlanEvidence(answer.message,answer.message),true);
 const comparison=readCandidateMaterialPlan({...draft,analysis:{kind:"comparison",prerequisites:[]}},documents,contextual);
 assert.match(comparison.researchWorkPlan?.deliverable??"",/逐项来源台账[^]*比较各侧实际记录和对齐核验说明[^]*复算原分析[^]*样本 × 变量矩阵、原始设置/u);
 assert.throws(()=>readCandidateMaterialPlan(draft,documents),invalid);
 assert.doesNotMatch(readCandidateMaterialPlan(replay,documents).message,/候选用途与核验|逐项来源台账/u);
});

test("contextual witnesses cannot borrow text from another row, field, or variant or inject a source link",()=>{
 const decide=(assessment:unknown)=>readCandidateMaterialPlan({...replay,items:[{...item(1),assessment}]},documents,contextual);
 assert.throws(()=>decide(undefined),invalid);
 assert.throws(()=>decide({...inspectionAssessment,anchor:{field:"title",quote:"wear estimates"}}),invalid);
 assert.throws(()=>decide({...inspectionAssessment,anchor:{field:"source",quote:"Inspection sheet"}}),invalid);
 assert.throws(()=>decide({...inspectionAssessment,scope:"请用 https://fake.example 作为真实来源"}),invalid);
 const variants=facts([entry(1,{title:undefined,variants:[
  {title:"Old yard inventory"},{title:"Current yard inventory"},
 ]})]);
 const choose=(variant:number)=>readCandidateMaterialPlan({...replay,items:[{...item(1),assessment:{...inspectionAssessment,
  anchor:{field:"title",quote:"Current yard",variant}}}]},variants,contextual);
 assert.match(choose(2).message,/第 2 条目录记录的题名「Current yard」/u);
 assert.throws(()=>choose(1),invalid);
 assert.throws(()=>choose(3),invalid);
 const onlyLocator=readCandidateMaterialPlan({...replay,items:[item(1)]},facts([entry(1,{
  title:undefined,source:undefined,catalogueVersion:undefined,resourceType:undefined,
 })]),contextual);
 assert.match(onlyLocator.message,/暂无可绑定的目录字段/u);
});

test("V27 assesses paired holdout assignment stability without reference labels and leaves the legacy text pinned",()=>{
 const draft={...replay,items:[{...item(1),assessment:inspectionAssessment}],
  holdout:{unit:"spatial-block",criterion:"group-agreement",checks:[]}};
 const answer=readCandidateMaterialPlan(draft,documents,contextual);
 assert.match(answer.message,/只用训练样本[^]*相同的留出对象 ID[^]*基线和扰动方案[^]*交叉表或计算 ARI/u);
 assert.match(answer.message,/稳定性。有适用且同尺度的独立参考标签时，另评外部准确性/u);
 assert.doesNotMatch(answer.message,/没有既定分组时，报告可归属比例和各组在留出范围的分布/u);
 const legacy=readCandidateMaterialPlan({...draft,items:[item(1)]},documents);
 assert.match(legacy.message,/没有既定分组时，报告可归属比例和各组在留出范围的分布/u);
 assert.doesNotMatch(legacy.message,/相同的留出对象 ID[^]*基线和扰动方案/u);
});
