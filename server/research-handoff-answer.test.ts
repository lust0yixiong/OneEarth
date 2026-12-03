import {strict as assert} from "node:assert";
import {test} from "node:test";
import {renderResearchHandoff} from "./research-handoff-answer";
import type {CatalogueFacts} from "./runtime-catalogue-facts";

const facts:CatalogueFacts={
 counts:{batches:2,occurrences:30,distinctEntries:16,entriesWithMissingVersion:1,entriesWithVersionConflict:1,unverifiedOccurrences:1,literatureOccurrences:3},
 entries:[{ref:1,sourceSystem:"haina",entryId:"haina:1234",title:"测量 | 方法 [[目录去重数]]",sourceUrl:"https://example.com/item(1)",source:"原目录",catalogueVersion:"rev2",versionStatus:"recorded"},
  {ref:2,sourceSystem:"haina",entryId:"haina:1235",title:"配套方法",versionStatus:"conflict"}],omittedEntries:14};
test("handoff expands the selected row once and keeps provenance distinct from methodology",()=>{
 const summary={goal:"进行配对",constraints:[],findings:["复核 [[来源:2]]"],openQuestions:[]};
 const answer=renderResearchHandoff({kind:"answer",message:"[[目录统计]]。\n使用 [[来源:1]]。\n[[来源:2]]。",researchSummary:summary},facts);
 assert.equal(answer.message,"2 批目录记录，30 条次，按来源及条目 ID 去重后核定 16 项，其中 1 条次的身份待核，另有 3 条次文献索引。\n使用 [测量 ｜ 方法 ［［目录去重数］］](https://example.com/item%281%29)（haina:1234，原目录，目录版本 rev2）。\n配套方法（haina:1235，目录版本有冲突）。");
 assert.equal(answer.researchSummary?.findings[0],"复核 配套方法（haina:1235，目录版本有冲突）");
 assert.equal(renderResearchHandoff({kind:"answer",message:"[[目录批次数]]/[[目录条目数]]/[[目录去重数]]"},facts).message,"2/30/16");
});
test("unresolved public claims fail closed and optional notes cannot carry stale ref numbers",()=>{
 for(const text of ["[[来源:3]]","[[来源:0]]","[[来源:1","[[来源:1]","[[目录统计:0]]"]){
  assert.throws(()=>renderResearchHandoff({kind:"answer",message:text},facts),{shapeIssue:"answer-message"});
 }
 assert.throws(()=>renderResearchHandoff({kind:"answer",message:"[[目录统计]]"},undefined),{shapeIssue:"answer-message"});
 assert.throws(()=>renderResearchHandoff({kind:"answer",message:"[[来源:1]]".repeat(1200)},facts),{shapeIssue:"answer-message"});
 assert.deepEqual(renderResearchHandoff({kind:"answer",message:"先核原文件。",researchSummary:{goal:"[[来源:3]]",constraints:[],findings:[],openQuestions:[]}},facts),{kind:"answer",message:"先核原文件。"});
});
