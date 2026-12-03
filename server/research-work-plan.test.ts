import assert from "node:assert/strict";
import test from "node:test";
import {latestDeliveredExcerpt,matchDeliveredWorkPlan} from "./research-work-plan";
import {readResearchHandoffV10} from "./research-handoff-skill";
import {renderEvidenceHandoff} from "./research-handoff-answer";
import {readRuntimeActionDecision} from "./runtime-action-executor";

const original={version:"issued-version",sourceRunId:"original-run",sourceTurnId:"original-turn"};
const firstAction={purpose:"确认测量定义是否可以对齐。",work:"向 [[来源:1]] 的编目人员索取两代仪器的标定表。",
 deliverable:"包含单位和版次的字段清单。",readyWhen:"取得同一测量量的可比较标定读数。",gaps:["缺乏逐仪器标定记录。"],evidence:[]};
const plan={kind:"handoff",message:"先确认可比范围。",firstAction};
const catalogue={counts:{batches:1,occurrences:1,distinctEntries:1,entriesWithMissingVersion:0,entriesWithVersionConflict:0,unverifiedOccurrences:0,literatureOccurrences:0},
 entries:[{ref:1,sourceSystem:"haina" as const,entryId:"haina:311",title:"原仪器目录",catalogueVersion:"2",versionStatus:"recorded" as const}],omittedEntries:0};

test("the existing handoff already provides a working plan linked to the complete final section sequence",()=>{
 const v10=renderEvidenceHandoff(readResearchHandoffV10(plan,new Map()),catalogue);
 assert.equal(v10.researchWorkPlan,undefined);
 const v11=renderEvidenceHandoff(readResearchHandoffV10(plan,new Map(),true),catalogue);
 assert.equal(v11.message,v10.message);
 assert.ok(v11.researchWorkPlan?.work.includes("原仪器目录"));
 const delivered=matchDeliveredWorkPlan(v11.message,v11.message,original,v11.researchWorkPlan);
 assert.deepEqual(delivered,{...v11.researchWorkPlan,kind:"previous-work-plan",source:original});
 assert.deepEqual(matchDeliveredWorkPlan(v10.message,v11.message,original),delivered);
 assert.equal(matchDeliveredWorkPlan(v11.message,v11.message.replace(firstAction.readyWhen,"目前没有可比较读数。"),original,v11.researchWorkPlan),undefined);
 assert.equal(matchDeliveredWorkPlan(v11.message,v11.message.replace("- "+firstAction.gaps[0],"- 去掉原限制。"),original,v11.researchWorkPlan),undefined);
 assert.equal(matchDeliveredWorkPlan(v11.message,v11.message+"\n\n**先做什么**　替代方案",original),undefined);
 assert.deepEqual(matchDeliveredWorkPlan(v11.message,v11.message.replace("先确认可比范围。","口径有待确认。"),original,v11.researchWorkPlan),delivered);
});

test("ordinary answer updates accept one complete anchor in v11 and retain v10's frozen format",()=>{
 const message="只有版次相同的仪器可以进入本次比较。";
 const goalOnly={kind:"upsert",category:"finding",anchor:{from:"answer",quote:message}};
 const raw=JSON.stringify({kind:"answer",message,researchUpdate:{changes:[goalOnly]}});
 const v10=readRuntimeActionDecision(raw,true,true,{allowResearchUpdate:true});
 const v11=readRuntimeActionDecision(raw,true,true,{allowResearchUpdate:true,allowAnchorOnlyResearchUpdate:true});
 assert.equal(v10.kind,"answer");assert.equal(v11.kind,"answer");
 assert.deepEqual(v10.researchUpdate?.changes,[]);
 assert.deepEqual(v11.researchUpdate?.changes,[{...goalOnly,text:message}]);
 const mismatched=readRuntimeActionDecision(JSON.stringify({kind:"answer",message,
  researchUpdate:{changes:[{...goalOnly,text:"仪器可以直接比较。"}]}}),true,true,{allowResearchUpdate:true,allowAnchorOnlyResearchUpdate:true});
 assert.equal(mismatched.kind,"answer");assert.deepEqual(mismatched.researchUpdate?.changes,[]);
 assert.deepEqual(readRuntimeActionDecision(JSON.stringify({kind:"answer",message}),true,true,
  {allowResearchUpdate:true,allowAnchorOnlyResearchUpdate:true}),{kind:"answer",message});
 assert.equal(latestDeliveredExcerpt("原研究限制。\n\n"+"资料".repeat(2048)),"原研究限制。");
 assert.equal(latestDeliveredExcerpt("This cannot be confirmed "+"a".repeat(3000)),undefined);
});
