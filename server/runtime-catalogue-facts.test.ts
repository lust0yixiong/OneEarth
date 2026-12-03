import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import type {HainaRecord} from "../src/domain/haina-record";
import type {PaperRecord} from "../src/domain/paper-record";
import type {WorkspaceDiscoveryItem} from "../src/domain/workspace-discovery";
import type {RuntimeActionReceipt} from "../src/domain/runtime-action";
import {emptyFilters} from "../src/domain/spatial";
import {buildRuntimeActionPublicInput} from "./runtime-action-public-input";
import type {RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import {projectCatalogueFacts} from "./runtime-catalogue-facts";
import {gridCatalogueBatch} from "./runtime-result-batch";

type Discover=Extract<RuntimeActionReceipt,{capability:"find_materials"}>;
const portal=(id:number)=>"https://cn.zero2x.org/data-hub/portal/dataset?id="+id+"&lang=zh";
function adapterInput():RuntimeActionAdapterInput{
 const runId=randomUUID(),turnId=randomUUID(),conversationId=randomUUID();
 const config={executor:"codex",model:"deepseek-flash",provider:"deepseek"} as const;
 return {binding:{version:2,originRunId:runId,originTurnId:turnId,conversationId,sessionId:runId,budgetOwnerId:runId,
  adapter:{kind:"codex",id:"flash-structured",revision:"flash-structured.v8"},config,capabilities:["find_materials","query_catalogue"]},
  callId:"phase.2",phase:2,prior:[],receipts:[],context:{operationId:runId,stepId:runId,actionId:"session",conversationId,
   accessHash:"a".repeat(64),confirmed:false,frozen:{researchRevision:0},body:{conversationId,turnId,config,query:"核对原资料",history:[],
    context:{filters:emptyFilters(),selection:null,caseId:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"fixture"}},
    serverExecutorInput:{researchRevision:0,materials:[],materialContexts:[]}}}};
}
function item(id:number,title:string,version?:string):WorkspaceDiscoveryItem{
 return {kind:"dataset",id:"haina:"+id,title,source:"原发布机构",url:portal(id),
  catalogue:{level:"catalogue-metadata",version,description:"产品说明中的 v9.9 和 1999 并非条目字段。"}};
}
function find(items:WorkspaceDiscoveryItem[],batchId:string=randomUUID()):Discover&{result:NonNullable<Discover["result"]>}{
 return {operationId:randomUUID(),stepId:randomUUID(),capability:"find_materials",status:"complete",
  result:{batchId,query:"原资料检索",items,complete:true}};
}

test("V8 counts saved original batches and occurrences once across authorized, direct, and reread inputs",()=>{
 const input=adapterInput();
 const shared=item(10,"原目录条目","1");
 const missing=item(11,"原目录条目 v4");
 const versioned={...item(12,"另一条同来源目录","1"),url:portal(10)};
 const archived=find([shared,missing]),current=find([shared,versioned]);
 const requested=find([shared],archived.result.batchId);
 const durable=find([{...missing,catalogue:{...missing.catalogue!,version:"2",catalogueYears:[2001,null]}}]);
 const independent=find([item(13,"已结束的独立发现","1")]);
 input.context.body!.serverExecutorInput!.materials=[archived.result];
 input.context.body!.serverExecutorInput!.materialContexts=[{operationId:archived.operationId,batchId:archived.result.batchId,researchRevision:0}];
 input.receipts=[current,archived];
 input.requestedReceipts=[requested,current];
 const savedOnly=find([item(14,"原阶段登记的发现","1")]);
 const unrelated=find([item(15,"另一原绑定的发现","1")]);
 input.prior=[
  {phase:0,decision:null,input:{phase:0,binding:{...input.binding,conversationId:randomUUID()},receipts:[unrelated]}},
  {phase:1,decision:null,input:{phase:1,binding:input.binding,receipts:[current],requestedReceipts:[durable,requested],catalogueReceipts:[savedOnly]}},
 ];
 const expanded={...input,catalogueReceipts:[independent,current]};
 const projection=buildRuntimeActionPublicInput(expanded);
 const facts=projection.catalogueFacts!;
 assert.deepEqual(facts.counts,{batches:6,occurrences:8,distinctEntries:5,entriesWithMissingVersion:1,
  entriesWithVersionConflict:0,unverifiedOccurrences:0,literatureOccurrences:0});
 assert.deepEqual(facts.entries.map(e=>e.ref),[1,2,3,4,5]);
 assert.ok(!facts.entries.some(e=>e.entryId===unrelated.result.items[0].id));
 assert.equal(facts.entries.find(e=>e.entryId===shared.id)?.sourceUrl,portal(10));
 assert.equal(facts.entries.find(e=>e.entryId===versioned.id)?.sourceUrl,undefined);
 const missingVersion=facts.entries.find(e=>e.entryId===missing.id)!;
 assert.equal(missingVersion.versionStatus,"incomplete");
 assert.equal(missingVersion.catalogueVersion,undefined);
 assert.ok(missingVersion.variants?.some(v=>v.catalogueVersion==="2"&&v.catalogueYears?.[1]===null));
 assert.equal(projection.prior.length,1);
 assert.equal(projection.prior[0].receiptSummaries[0].originalReference?.phase,1);
 assert.doesNotMatch(JSON.stringify(facts),/v9\.9|1999|原资料检索|operationId|stepId/u);
 assert.equal(Object.hasOwn(projection,"catalogueReceipts"),false);
});

test("a same-name or same-URL neighbor cannot supply an identity, revision or dates",()=>{
 const input=adapterInput();
 const row=item(32,"同名目录 v8","1"),other={...item(33,row.title,"未提供"),url:row.url};
 const unknown={kind:"dataset",id:"unscoped:32",title:row.title,source:row.source,url:row.url} as const;
 const literature={kind:"paper",id:"earthnano:"+"f".repeat(64),title:"原文献",source:"论文索引"} as const;
 const second:WorkspaceDiscoveryItem={...row,title:"原条目的新版标题",catalogue:{level:"catalogue-metadata",version:"2",reportedYears:[2012,2020]}};
 const first:WorkspaceDiscoveryItem={...row,catalogue:{level:"catalogue-metadata",version:"1",catalogueYears:[1980,1990]}};
 input.receipts=[find([first,other,unknown,literature]),find([second])];
 const facts=projectCatalogueFacts(input)!;
 assert.equal(facts.counts.occurrences,4);
 assert.equal(facts.counts.literatureOccurrences,1);
 assert.equal(facts.counts.unverifiedOccurrences,1);
 assert.equal(facts.counts.distinctEntries,2);
 assert.equal(facts.counts.entriesWithVersionConflict,1);
 assert.equal(facts.counts.entriesWithMissingVersion,1);
 const conflict=facts.entries.find(e=>e.entryId===row.id)!;
 assert.equal(conflict.versionStatus,"conflict");
 for(const field of ["title","catalogueVersion","reportedYears","catalogueYears"] as const)assert.equal(conflict[field],undefined);
 assert.deepEqual(conflict.variants?.map(v=>[v.title,v.catalogueVersion,v.catalogueYears,v.reportedYears]),[
  [first.title,"1",[1980,1990],undefined],[second.title,"2",undefined,[2012,2020]],
 ]);
 const neighbor=facts.entries.find(e=>e.entryId===other.id)!;
 assert.deepEqual([neighbor.versionStatus,neighbor.catalogueVersion,neighbor.sourceUrl,neighbor.catalogueYears],["missing",undefined,undefined,undefined]);
});

test("authoritative query counts exact included rows and omits unrelated Haina records and scientific versions",()=>{
 const input=adapterInput(),operationId=randomUUID(),stepId=randomUUID(),paperId="earthnano:"+"d".repeat(64);
 const haina=(id:number,version:string):HainaRecord=>({id,version,name:"目录条目 "+id,source:"原渠道",provider:"海纳",
  description:"其他家族的时段不能归到本条目。",access:"Public",license:"",labels:[],card:{tags:[]}});
 const paper:PaperRecord={id:paperId,assertionCatalogKind:"metadata-only",dsKey:"doi:10.5072/fixture",papers:0,paperTitle:"",
  studyContext:"",points:[],need:{name:"真实目录元数据",product:"真实目录元数据",type:"数据集",status:"已收录",
   source:"EarthNano 论文断言库",detail:"正文不能升格为目录字段",url:"https://doi.org/10.5072/fixture",
   profile:{role:"data",spatial:"coverage",coverage:"原范围",years:[2005,2011],access:"目录公开",limitation:"仅元数据"},tabs:[{kind:"table",label:"数据集时空元数据",
    rows:[["数据集版次","released-v3"]]}]}};
 const resultBatch=gridCatalogueBatch({batchId:stepId,taskId:operationId,conversationId:input.binding.conversationId,
  turnId:input.binding.originTurnId},"原范围目录",["haina:20",paper.id,"haina:22"],"spatial-rev-other",false);
 const request:RuntimeActionReceipt={capability:"query_catalogue",operationId,stepId,status:"complete",result:{catalogue:{
  resultBatch:{...resultBatch,itemIds:[...resultBatch.itemIds,"haina:20"]},message:"页面称科学版本为v101，不是目录版次。",
  hainaRecords:[haina(20,"1"),haina(21,"neighbor-v9")],paperRecords:[paper],
 }}};
 input.receipts=[request,{...request,operationId:randomUUID()}];
 const facts=buildRuntimeActionPublicInput(input).catalogueFacts!;
 assert.deepEqual(facts.counts,{batches:1,occurrences:3,distinctEntries:2,entriesWithMissingVersion:0,entriesWithVersionConflict:0,
  unverifiedOccurrences:1,literatureOccurrences:0});
 assert.deepEqual(facts.entries.map(e=>[e.entryId,e.catalogueVersion,e.sourceUrl,e.reportedYears]),[
  ["haina:20","1",portal(20),undefined],[paperId,"released-v3","https://doi.org/10.5072/fixture",[2005,2011]],
 ]);
 assert.doesNotMatch(JSON.stringify(facts),/neighbor-v9|spatial-rev-other|v101/u);
});

test("an invalid discovery batch with duplicate original IDs does not inflate verified counts",()=>{
 const input=adapterInput();
 const duplicated=item(1,"原条目","1");
 input.receipts=[find([duplicated,{...duplicated,title:"伪重复条目"}]),find([])];
 const facts=projectCatalogueFacts(input)!;
 assert.equal(facts.counts.batches,1);
 assert.equal(facts.counts.occurrences,0);
 assert.deepEqual(facts.entries,[]);
});

test("large inventory keeps exact counts and bounded dense references without exporting raw bodies",()=>{
 const input=adapterInput();
 input.receipts=Array.from({length:8},(_,batch)=>find(Array.from({length:24},(_,index)=>item(100+batch*24+index,"长说明外的目录名称".repeat(20),"1"))));
 const facts=projectCatalogueFacts(input)!;
 assert.equal(facts.counts.distinctEntries,192);
 assert.equal(facts.counts.occurrences,192);
 assert.equal(facts.entries.length+facts.omittedEntries,192);
 assert.ok(facts.entries.length<64);
 assert.ok(Buffer.byteLength(JSON.stringify(facts.entries),"utf8")<=28_001);
 assert.deepEqual(facts.entries.map(e=>e.ref),facts.entries.map((_,index)=>index+1));
});

test("pre-V8 public input retains old protocol and wrong historical binding supplies no new facts",()=>{
 const input=adapterInput(),original=find([item(1,"原条目","1")]);
 input.context.body!.serverExecutorInput!.materials=[original.result];
 input.context.body!.serverExecutorInput!.materialContexts=[{operationId:original.operationId,batchId:randomUUID(),researchRevision:0}];
 assert.equal(buildRuntimeActionPublicInput(input).catalogueFacts,undefined);
 input.receipts=[original];
 const v8=buildRuntimeActionPublicInput(input);
 input.binding.adapter.revision="flash-structured.v7";
 const v7=buildRuntimeActionPublicInput(input);
 const {catalogueFacts,session,...samePublicInput}=v8;
 assert.equal(catalogueFacts?.counts.distinctEntries,1);
 assert.equal(Object.hasOwn(v7,"catalogueFacts"),false);
 assert.deepEqual(v7,{...samePublicInput,session:{...session,adapter:{...session.adapter,revision:"flash-structured.v7"}}});
});

test("V9 can read back an independently completed original through the exact frozen phase",async()=>{
 const {readOriginalRuntimeReceipts}=await import("./runtime-action-receipt-read");
 const input=adapterInput(),independent=find([item(42,"独立查找原件","2")]);
 input.binding.adapter.revision="flash-structured.v9";
 const row={phase:1,input:{phase:1,binding:input.binding,receipts:[],catalogueReceipts:[independent]},decision:null};
 input.prior=[row];
 const projection=buildRuntimeActionPublicInput(input);
 const reference=projection.prior[0].receiptSummaries[0].originalReference!;
 assert.equal(projection.catalogueFacts?.entries[0].entryId,"haina:42");
 assert.deepEqual(reference,{phase:1,operationId:independent.operationId,stepId:independent.stepId});
 const refs=[{phase:1,operationIds:[reference.operationId]}];
 assert.deepEqual(readOriginalRuntimeReceipts(input.binding,input.prior,refs,2),[independent]);
 assert.throws(()=>readOriginalRuntimeReceipts(input.binding,input.prior,refs,1));
 const wrong={...input.binding,sessionId:randomUUID()};
 assert.throws(()=>readOriginalRuntimeReceipts(wrong,input.prior,refs,2));
 assert.throws(()=>readOriginalRuntimeReceipts(input.binding,[{...row,input:{...row.input,phase:0}}],refs,2));
 const old={...input.binding,adapter:{...input.binding.adapter,revision:"flash-structured.v8"}};
 assert.throws(()=>readOriginalRuntimeReceipts(old,[{...row,input:{...row.input,binding:old}}],refs,2));
});

test("V10 binds a deduplicated catalogue entry to an actual source operation and batch",()=>{
 const input=adapterInput();
 input.binding.adapter.revision="flash-structured.v10";
 const repeated=item(21,"同版重复目录","2");
 const first=find([repeated]),second=find([repeated]);
 input.receipts=[first,second];
 const {catalogueFacts}=buildRuntimeActionPublicInput(input);
 assert.equal(catalogueFacts?.counts.batches,2);
 assert.equal(catalogueFacts?.counts.distinctEntries,1);
 assert.deepEqual(catalogueFacts?.entries[0].sourceReceipt,{operationId:first.operationId,batchId:first.result.batchId});
});

test("V10 points each conflicting catalogue version back to its own receipt",()=>{
 const input=adapterInput();input.binding.adapter.revision="flash-structured.v10";
 const a=find([item(33,"版本待选","1")]),b=find([item(33,"版本待选","2")]);
 input.receipts=[a,b];
 const fact=buildRuntimeActionPublicInput(input).catalogueFacts?.entries[0];
 assert.equal(fact?.versionStatus,"conflict");
 assert.equal(fact.sourceReceipt,undefined);
 assert.deepEqual(fact.variants?.map(v=>[v.catalogueVersion,v.sourceReceipt]),[
  ["1",{operationId:a.operationId,batchId:a.result.batchId}],["2",{operationId:b.operationId,batchId:b.result.batchId}]]);
});
