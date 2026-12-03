import assert from "node:assert/strict";
import test from "node:test";
import {readCandidateMaterialPlan} from "./research-candidate-materials";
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
