import {strict as assert} from "node:assert";
import {test} from "node:test";
import {renderEvidenceHandoff,renderResearchHandoff} from "./research-handoff-answer";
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

test("v9 resolves labelled catalogue references with typed ref numbers and leaves original citations alone",()=>{
 const message="见〔来源:1〕、【来源：２】、[SOURCE: 1]、［［来源 ：１］］、（来源:2）、(source:2)。原引〔1〕、普通的〔来源〕和编号【2】。[[目录去重数]] 项。";
 const answer=renderEvidenceHandoff({kind:"answer",message},facts);
 const entry1="[测量 ｜ 方法 ［［目录去重数］］](https://example.com/item%281%29)（haina:1234，原目录，目录版本 rev2）";
 const entry2="配套方法（haina:1235，目录版本有冲突）";
 assert.equal(answer.message,"见"+[entry1,entry2,entry1,entry1,entry2,entry2].join("、")+"。原引〔1〕、普通的〔来源〕和编号【2】。16 项。");
 // The pinned V8 renderer intentionally preserves the original formatting rules.
 assert.equal(renderResearchHandoff({kind:"answer",message:"从〔来源:1〕取原件。"},facts).message,"从〔来源:1〕取原件。");
});

test("v9 does not interpret code, escaped tokens, existing links, or an ordinary number",()=>{
 const literal=[
  "题号〔10〕，对照【14】、［１］与（来源：统计年鉴）。",
  "行内 `〔来源:404〕`，字面 \\〔来源:404〕，链接 [来源:404](https://example.com/document)。",
  "图片 ![来源:404](https://example.com/plot.png) 与 <code>【来源:404】</code>。",
  "[[来源于初稿]]，未加括号的来源：404是普通讨论。",
  "",
  "    print('〔来源:404〕')",
  "",
  "~~~~text",
  "〔来源:404〕",
  "~~~~~",
  "> ```python",
  "> print('〔来源:404〕')",
  "> ```",
 ].join("\n");
 const shown=renderEvidenceHandoff({kind:"answer",message:literal+"\n\n另取〔来源:2〕。"},facts);
 assert.equal(shown.message,literal+"\n\n另取配套方法（haina:1235，目录版本有冲突）。");
});

test("v9 rejects out-of-scope or ambiguous catalogue tokens without borrowing original citations",()=>{
 for(const text of ["〔来源:3〕","〔来源:１，２〕","（来源：01）","〔来源:1】","【来源:1","[[来源:甲]]","〔来源:０〕","〔来源:9007199254740992〕"]){
  assert.throws(()=>renderEvidenceHandoff({kind:"answer",message:text},facts),{code:"EXECUTOR_DECISION_INVALID",shapeIssue:"answer-message"});
 }
 const ambiguous={...facts,entries:[...facts.entries,{...facts.entries[0],entryId:"haina:other"}]};
 assert.throws(()=>renderEvidenceHandoff({kind:"answer",message:"〔来源:1〕"},ambiguous),{shapeIssue:"answer-message"});
 assert.throws(()=>renderEvidenceHandoff({kind:"answer",message:"〔来源:1〕"},undefined),{shapeIssue:"answer-message"});
 assert.equal(renderEvidenceHandoff({kind:"answer",message:"仍按原证据〔1〕。"},undefined).message,"仍按原证据〔1〕。");
 assert.deepEqual(renderEvidenceHandoff({kind:"answer",message:"核对原件。",researchSummary:{goal:"〔来源:3〕",constraints:[],findings:[],openQuestions:[]}},facts),
  {kind:"answer",message:"核对原件。"});
});
