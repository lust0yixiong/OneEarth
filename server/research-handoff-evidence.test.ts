import test from "node:test";
import assert from "node:assert/strict";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import {projectWebSearches} from "./research-receipt-projection";
import {projectResearchEvidence,readResearchEvidence,readResearchEvidenceSelections} from "./research-handoff-evidence";
import {renderEvidenceHandoff} from "./research-handoff-answer";
import {attachResearchEvidence,readCompactResearchHandoff,readResearchHandoffV10} from "./research-handoff-skill";
import {readAuditedMethodSources} from "./research-method-audit";
import type {RuntimeActionPublicInput} from "./runtime-action-public-input";

const invalid={code:"EXECUTOR_DECISION_INVALID",issue:"invalid-shape",shapeIssue:"answer-fields"};
const quote="Metrics use the same analysis interval and consistent identifiers.";
const check={kind:"table",value:"3"} as const;
const webHit={title:"原文件验证报告",url:"https://public.example/report.pdf",snippet:"搜索摘要不等同于读到的表格。",version:"5",
 stage:"pdf-excerpt" as const,pageExcerpt:"The release uses a controlled test window. See table 3.",
 locatorResults:[{...check,status:"found" as const,excerpt:quote},{kind:"table" as const,value:"4",status:"not_found" as const}]};
const webReceipt={operationId:"web-read",stepId:"read-step",capability:"research_web",status:"complete",
 result:{mode:"read",complete:true,searches:[{engine:"PDF 原文",query:"验证报告表 3",status:"done",hits:[webHit]}]}} satisfies RuntimeActionReceipt;
const other=structuredClone(webReceipt) as Extract<RuntimeActionReceipt,{capability:"research_web"}>;
other.operationId="search-only";
other.result!.mode="search";
const rawEvidence={artifactId:"fixture-a",version:"v6",variable:"reading",unit:"m",count:4,first:"2026-01-01",last:"2026-01-07"};
// This fixture represents the already projected model receipt, without private hashes.
const observationReceipt={operationId:"observed",stepId:"obs-step",capability:"read_observation",status:"complete",result:{evidence:rawEvidence}} as RuntimeActionReceipt;
const otherObservation={...observationReceipt,operationId:"unread-observation",status:"failed" as const};
const projected:RuntimeActionPublicInput={session:{originRunId:"current-run",originTurnId:"current-turn",sessionId:"session",conversationId:"conversation",adapter:{id:"flash-structured",revision:"flash-structured.v10"},model:"fixture"},
 phase:3,capabilities:["research_web","read_observation"],limits:{maxOperations:8,maxPresentCatalogue:1},
 catalogueFacts:{counts:{batches:1,occurrences:1,distinctEntries:1,unverifiedOccurrences:0,entriesWithMissingVersion:1,entriesWithVersionConflict:0,literatureOccurrences:0},omittedEntries:0,
  entries:[{ref:1,entryId:"haina:42",sourceSystem:"haina",title:"候选目录",versionStatus:"missing"}]},
 targets:{catalogueQueries:{},ranges:{},catalogues:{},observations:{one:{artifactId:rawEvidence.artifactId,version:rawEvidence.version,variable:rawEvidence.variable,title:"附件",allowedVariables:[rawEvidence.variable]}}},
 prior:[],receipts:[other,observationReceipt,otherObservation],requestedReceipts:[webReceipt,webReceipt]};
const original={ref:"W1",use:"核对报告的比较口径。",level:"observed",witness:{quote,locator:check}};
const field={ref:"O1",use:"核对字段单位。",level:"observed",witness:{field:"unit",value:"m"}};

test("repair categories distinguish unknown sources, false quotes, mismatched document identity and handoff fields",()=>{
 const {records}=projectResearchEvidence(projected);
 assert.throws(()=>readResearchEvidence([{...original,ref:"invalid"}],records),{...invalid,repair:"source-ref"});
 assert.throws(()=>readResearchEvidence([{...original,witness:{quote:"invented"}}],records),{...invalid,repair:"source-witness"});
 assert.throws(()=>readResearchEvidenceSelections([{ref:"W1",use:"核实",document:{title:"other",revision:null},witness:{quote}}],records,"",true),
  {...invalid,repair:"document-binding"});
 assert.throws(()=>readCompactResearchHandoff({kind:"handoff",message:"工作",firstAction:{}},records,new Set(),undefined,true),
  {...invalid,repair:"handoff-step"});
});

test("handoff evidence resolves only actual web excerpts and confirmed observation fields",()=>{
 const index=projectResearchEvidence(projected);
 assert.deepEqual(index.prompt.map(row=>[row.ref,row.kind]),[["C1","catalogue"],["O1","observation"],["W1","web-excerpt"],["W2","web-lead"]]);
 assert.deepEqual(index.prompt.find(row=>row.ref==="W1")?.locators,[check]);
 assert.doesNotMatch(JSON.stringify(index.prompt),/原文件验证报告.*sha256|2026-01-07|Metrics use/u);
 const values=readResearchEvidence([original,field],index.records).map(row=>row.use);
 assert.deepEqual(values[0].witness,original.witness);
 assert.equal(values[0].origin.operationId,"web-read");
 assert.equal(values[0].origin.version,"5");
 assert.equal(values[0].origin.sourceTurnId,"current-turn");
 assert.match(values[0].origin.contentDigest!,/^[a-f0-9]{64}$/u);
 assert.deepEqual(values[1].witness,field.witness);
 assert.equal(values[1].origin.materialId,rawEvidence.artifactId);
 assert.equal(values[1].origin.version,rawEvidence.version);
 for(const bad of [
  {...original,ref:"W2"},{...original,ref:"C1"},{...original,ref:"W9"},{...original,witness:{quote}},
  {...original,witness:{quote:webHit.snippet,locator:check}},
  {...original,witness:{quote,locator:{kind:"table",value:"4"}}},
  {...original,witness:{quote,locator:{kind:"table",value:"3",href:"https://bad.example/fake"}}},
  {...original,level:"locator",witness:{quote:"Fabricated evidence",locator:check}},
  {...field,witness:{field:"unit",value:"mm"}},{...field,witness:{field:"count",value:"4"}},{...field,witness:{field:"artifactSource",value:"elsewhere"}},
 ])assert.throws(()=>readResearchEvidence([bad],index.records),invalid);
 assert.throws(()=>readResearchEvidence([{ref:"W2",use:"当原材料的适用性依据。",level:"context"}],index.records),invalid);
 assert.deepEqual(readResearchEvidence([],index.records),[]);
});

test("ordinary answers and typed handoffs share the same deterministic evidence checks",()=>{
 const {records}=projectResearchEvidence(projected);
 const draft={kind:"answer" as const,message:"该处理可以开始。"};
 const answer=attachResearchEvidence(draft,[original,field],records);
 assert.match(answer.message,/原文件验证报告[^]*版本 5[^]*表 3[^]*Metrics use[^]*附件[^]*unit = m/u);
 assert.equal(answer.researchEvidence?.length,2);
 assert.throws(()=>attachResearchEvidence(draft,[{...original,ref:"W3"}],records),invalid);
 const handoff={kind:"handoff",message:"先核对适用范围。",firstAction:{purpose:"核对比较口径。",work:"将范围与原件对齐。",gaps:["还缺字典"],evidence:[original,field],deliverable:"核验记录",readyWhen:"比较条件确认。"}};
 const handoffAnswer=renderEvidenceHandoff(readResearchHandoffV10(handoff,records),projected.catalogueFacts);
 assert.match(handoffAnswer.message,/先核对适用范围[^]*首步目的[^]*已读依据[^]*还缺字典[^]*继续条件/u);
 assert.equal(handoffAnswer.researchEvidence?.length,2);
 assert.throws(()=>readResearchHandoffV10({...handoff,firstAction:{...handoff.firstAction,evidence:[{...original,ref:"W2"}]}},records),invalid);
});

test("literal receipt markers cannot turn into catalogue references in a V10 answer",()=>{
 const raw="The exact appendix notation is [[来源:99]] and ［［来源:99］］.";
 const altered=structuredClone(webReceipt);
 altered.result!.searches[0].hits[0].pageExcerpt=raw;
 const {records}=projectResearchEvidence({...projected,requestedReceipts:[altered]});
 const answer=attachResearchEvidence({kind:"answer",message:"原文符号。"},[{...original,witness:{quote:raw}}],records);
 const rendered=renderEvidenceHandoff(answer,projected.catalogueFacts);
 assert.match(rendered.message,/appendix notation/u);
 assert.doesNotMatch(rendered.message,/候选目录/u);
 assert.deepEqual(rendered.researchEvidence?.[0].witness,{quote:raw});
});

test("only a platform-read historical source can support an observed quote",()=>{
 const priorFact={sourceRunId:"source",sourceTurnId:"turn",number:1,citationNumber:1,
  reference:{kind:"web" as const,title:webHit.title,url:webHit.url}};
 for(const readBy of [undefined,"user","platform"] as const){
  const index=projectResearchEvidence({...projected,receipts:[],requestedReceipts:[],authorized:{materials:[],researchRevision:0,researchState:{revision:0},
   selectedContext:{answerReferences:[{...priorFact,savedSource:{...webHit,readBy}}]}}});
  const entry=index.prompt.find(item=>item.ref==="W1");
  assert.equal(entry?.kind,readBy==="platform"?"web-excerpt":"web-lead");
 }
});

test("a partially read PDF retains its found table and original reader",()=>{
 const searches=projectWebSearches(webReceipt.result!.searches.map(run=>({...run,query:webHit.url}))).searches;
 assert.equal(searches[0].status,"partial");
 const receipt={...webReceipt,result:{...webReceipt.result!,searches}};
 const projection=projectResearchEvidence({...projected,receipts:[receipt],requestedReceipts:[]});
 assert.equal(readResearchEvidence([original],projection.records)[0].use.level,"observed");
 assert.throws(()=>readResearchEvidence([{...original,witness:{quote,locator:{kind:"table",value:"4"}}}],projection.records),invalid);
 searches[0].hits[0].readBy="user";
 const reprojection=projectWebSearches(searches).searches;
 assert.equal(reprojection[0].hits[0].readBy,"user");
 assert.equal(projectResearchEvidence({...projected,receipts:[{...receipt,result:{...receipt.result,searches:reprojection}}],requestedReceipts:[]}).prompt.find(row=>row.kind.startsWith("web"))?.kind,"web-lead");
});

test("compact evidence selections derive level and values from bound original receipts",()=>{
 const {records}=projectResearchEvidence(projected);
 const message="观测记录的单位是米。";
 const chosen=readResearchEvidenceSelections([
  {ref:"C1",use:"定位候选目录。"},
  {ref:"O1",use:"核对观测单位。",witness:{field:"unit"},claim:message},
  {ref:"W1",use:"核读原件表格。",witness:{quote,locator:check}},
 ],records,message).map(row=>row.use);
 assert.deepEqual(chosen.map(row=>row.level),["locator","observed","observed"]);
 assert.deepEqual(chosen[1].witness,{field:"unit",value:"m"});
 assert.equal(chosen[1].origin.operationId,"observed");
 assert.equal(chosen[2].origin.operationId,"web-read");
 for(const bad of [
  {ref:"C1",use:"冒充已读目录。",witness:{field:"unit"}},
  {ref:"W2",use:"将检索摘要当已读。",witness:{quote,locator:check}},
  {ref:"O1",use:"伪造字段值。",witness:{field:"unit",value:"km"}},
  {ref:"O1",use:"使用未给出的字段。",witness:{field:"constructor"}},
  {ref:"C1",use:"强制写成已读。",level:"observed"},
  {ref:"C1",use:"将入口绑定结论。",claim:message},
  {ref:"O1",use:"伪造裁剪后的判断。",witness:{field:"unit"},claim:"记录的单位是米。"},
  {ref:"C99",use:"选择授权范围外的条目。"},
 ])assert.throws(()=>readResearchEvidenceSelections([bad],records,message),invalid);
});

test("V20 still delivers an authorized observation's exact field and artifact version",()=>{
 const {records}=projectResearchEvidence(projected,true);
 const raw={kind:"audited_method",ref:"M1",sources:[{ref:"O1",witness:{field:"unit"}}]};
 const build=(decision:unknown)=>readAuditedMethodSources(decision,"M1",undefined,false,true);
 const [verified]=readResearchEvidenceSelections(build(raw),records,"核对观测的单位。",true);
 assert.deepEqual(verified.use.witness,{field:"unit",value:"m"});
 assert.equal(verified.use.origin.version,rawEvidence.version);
 assert.equal(verified.use.document,undefined);
 assert.throws(()=>build({...raw,sources:[{...raw.sources[0],product:{title:"附件",version:rawEvidence.version}}]}),invalid);
 assert.throws(()=>readResearchEvidenceSelections(build({...raw,sources:[{ref:"O1",witness:{field:"unit",value:"km"}}]}),
  records,"核对观测的单位。",true),invalid);
});

test("compact handoff renders verified links, levels, field values and catalogue counts",()=>{
 const {records}=projectResearchEvidence(projected);
 const message="观测记录的单位是米。";
 const step={purpose:"核对入组记录",work:"从候选入口取文件，用观测回执检查字段。",
  deliverable:"字段核对表",readyWhen:"核对表中的单位和筛选条件都能追溯到原件",sources:[
   {ref:"C1",use:"查找合适材料。"},
   {ref:"O1",use:"核对观测单位。",witness:{field:"unit"},claim:message},
  ]};
 const compile=(value:unknown,firstAction:unknown=step)=>renderEvidenceHandoff(
  readCompactResearchHandoff({kind:"handoff",message:value,firstAction},records,new Set(),projected.catalogueFacts),
  projected.catalogueFacts);
 const answer=compile(message);
 assert.match(answer.message,/取件线索[^]*候选目录[^]*目录版本未载/u);
 assert.match(answer.message,/已读依据[^]*附件[^]*unit = m/u);
 assert.match(answer.message,/1 批目录记录，1 条次，按来源及条目 ID 去重后核定 1 项/u);
 assert.deepEqual(answer.researchWorkPlan?.gaps,[]);
 assert.deepEqual(answer.researchEvidence?.map(use=>use.level),["locator","observed"]);
 assert.throws(()=>compile("请从 [[来源:1]] 领取。"),invalid);
 assert.throws(()=>compile(message,{...step,work:"请核对〔来源:999〕。"}),invalid);
 assert.throws(()=>compile(message,{...step,sources:[{ref:"C1",use:"记录 [[目录统计]]。"}]}),invalid);
 assert.throws(()=>compile(message,{...step,deliverable:undefined}),invalid);
 assert.throws(()=>compile(message,{...step,sources:[{ref:"C99",use:"伪造条目。"}]}),invalid);
});

test("deployed v12 can select a recorded platform sentence without copying the text or changing its source",()=>{
 const url="https://example.org/profile";
 const page:RuntimeActionReceipt={operationId:"read-1",stepId:"step",capability:"research_web",status:"complete",result:{mode:"read",receiptVersion:1,complete:true,searches:[
  {kind:"source-read",engine:"原站读取",status:"done",query:url,hits:[{url,title:"Profile",readBy:"platform",snippet:"Summary",stage:"page-excerpt",pageExcerpt:quote}]}]}};
 const input:RuntimeActionPublicInput={...projected,session:{...projected.session,adapter:{...projected.session.adapter,revision:"flash-structured.v12"}},receipts:[page],requestedReceipts:[]};
 const {records,prompt}=projectResearchEvidence(input);
 const sentence=prompt.find(r=>r.ref==="W1")?.sentences?.[0];
 assert.ok(sentence);assert.equal(sentence.text,quote);
 const ref={ref:"W1",level:"observed",witness:{sentenceId:sentence.sentenceId},use:"核对比较条件"};
 assert.deepEqual(readResearchEvidence([ref],records)[0].use.witness,{quote});
 assert.throws(()=>readResearchEvidence([{...ref,witness:{...ref.witness,quote}}],records),invalid);
 assert.throws(()=>readResearchEvidence([ref],projectResearchEvidence({...input,session:{...input.session,sessionId:"different"}}).records),invalid);
 assert.throws(()=>readResearchEvidence([ref],projectResearchEvidence({...input,receipts:[{...page,status:"cancelled"}]}).records),invalid);
});
