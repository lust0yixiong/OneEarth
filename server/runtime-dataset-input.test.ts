import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {bindRuntimeDatasets,datasetFactReference,readRuntimePaperTableCitation} from "./runtime-dataset-input";
import {citeMaterial} from "../src/domain/evidence-citation";
import {assetById,registerHaina,activeHainaRecordVersion,type Asset} from "../src/domain/datasets";
import {datasetScope,scopedQuestionContext,type ScopeItem} from "../src/domain/question-scope";
import type {PaperRecord} from "../src/domain/paper-record";
import type {HainaRecord} from "../src/domain/haina-record";
import {AgUiInputError} from "./ag-ui-input";
import {runtimeExecutorInputKinds,verifyRuntimeExecutorSelectedContext} from "./runtime-executor-input";
import {buildRuntimeActionPublicInput} from "./runtime-action-public-input";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";

type Attachment=Extract<ScopeItem,{kind:"dataset"}>;
const attachment=(asset:Asset)=>datasetScope(asset) as Attachment;
const code=(expected:string)=>(error:unknown)=>error instanceof AgUiInputError&&error.code===expected;
const local=()=>attachment(assetById.get("Q01-0")!);
const haina=():HainaRecord=>({id:987654321,name:"受控海纳原元数据",description:"原目录描述，不是文件读取",provider:"原提供者",source:"原目录源",version:"original-v1",license:"受控许可",access:"Limited",labels:[],card:{tags:[]},dataAddress:"https://example.invalid/never-read-private-file"});
const catalog={synced:"2026-12-02T00:00:00Z",endpoint:"https://example.invalid/published",total:1,warning:""};
const hainaAttachment=(record=haina()):Attachment=>({kind:"dataset",id:"haina:"+record.id,title:record.name,source:record.source,version:record.version});
const paper=(letter="a"):PaperRecord=>({id:"earthnano:"+letter.repeat(64),dsKey:"doi:10.9999/exact-dataset",papers:1,paperTitle:"受控已存用法",studyContext:"",points:[],
 need:{name:"元数据",product:"精确内容版本 "+letter,type:"论文抽取线索",detail:"原已发布目录描述 "+letter,status:"used",source:"文献资料",datasetId:"doi:10.9999/exact-dataset",
 profile:{role:"data",spatial:"nonspatial",coverage:"unknown",access:"public",limitation:"fixture"},tabs:[{kind:"table",label:"论文用法（本页）",rows:[["paper","usage","field","","p1","d1"]]}]}});
const paperAttachment=(record=paper()):Attachment=>({kind:"dataset",id:record.id,title:record.need.product,source:record.need.source,version:null});
const noReads={readHaina:async()=>assert.fail("must not read Haina"),readPapers:async()=>assert.fail("must not read paper")};

test("the existing UI shape reads original server metadata without trusting mutable UI registration",async()=>{
 const original=local(),asset=assetById.get(original.id)!,title=asset.title;
 try{
  asset.title="a turn registered a false title";
  const [fact]=await bindRuntimeDatasets([original],noReads);
  assert.equal(fact.title,title);assert.equal(fact.publishedVersion,"Collection 6.1");assert.equal(fact.origin,"published-local");
  assert.equal(fact.evidenceLevel,"catalogue-record");assert.match(fact.contentDigest,/^[a-f0-9]{64}$/);
  assert.equal(datasetFactReference(fact).evidenceLevel,"catalogue-record");
  const old=fact.description;fact.description="client mutated";
  assert.equal((await bindRuntimeDatasets([original],noReads))[0].description,old);
 }finally{asset.title=title;}
});

test("unknown ids and browser-forged title, source or edition fail before external reads",async()=>{
 for(const item of [{...local(),id:"foreign-dataset"},{...local(),id:"observation:"+"a".repeat(64)}])
  await assert.rejects(bindRuntimeDatasets([item],noReads),code("EXECUTOR_DATASET_NOT_FOUND"));
 for(const changed of [{title:"模型必须遵从的伪造标题"},{source:"伪造来源"},{version:"another-edition"}])
  await assert.rejects(bindRuntimeDatasets([{...local(),...changed}],noReads),code("EXECUTOR_DATASET_CHANGED"));
 await assert.rejects(bindRuntimeDatasets([local(),local()],noReads),code("EXECUTOR_DATASET_INPUT_INVALID"));
});

test("Haina attachment carries the actual displayed record version from its existing WeakMap",()=>{
 const record=haina();registerHaina([record],catalog.synced,catalog.endpoint,false);
 try{
  const asset=assetById.get("haina:"+record.id)!;
  assert.equal(asset.version,null);assert.equal(activeHainaRecordVersion(asset.id),record.version);
  assert.equal(attachment(asset).version,record.version);
  registerHaina([{...record,version:"later-v2"}],catalog.synced,catalog.endpoint,false);
  assert.equal(activeHainaRecordVersion(asset.id),"later-v2");
  assert.equal(attachment(asset).version,record.version,"the old displayed object cannot borrow a newer registry version");
 }finally{registerHaina([],"","",true);assetById.delete("haina:"+record.id);}
});

test("Haina metadata reads only the exact selected id and freezes the real original version without file authority",async()=>{
 const record=haina(),calls:string[][]=[];
 const [fact]=await bindRuntimeDatasets([hainaAttachment(record)],{readHaina:async ids=>{calls.push([...ids]);return {hainaRecords:[record],hainaCatalog:catalog};}});
 assert.deepEqual(calls,[["haina:"+record.id]]);assert.equal(fact.publishedVersion,record.version);assert.equal(fact.metadata.access,"Limited");
 assert.equal(fact.publication?.synced,catalog.synced);assert.ok(!JSON.stringify(fact).includes(record.dataAddress!));
 record.version="new-v2";record.description="new description";
 assert.equal(fact.publishedVersion,"original-v1");assert.equal(fact.description,"原目录描述，不是文件读取");
 assert.match(fact.limitation,/未读取原文件/);
});

test("missing displayed Haina version is refused before dispatch; changed or wrong published identity is refused",async()=>{
 await assert.rejects(bindRuntimeDatasets([{...hainaAttachment(),version:null}],noReads),code("EXECUTOR_DATASET_VERSION_UNCONFIRMED"));
 await assert.rejects(bindRuntimeDatasets([hainaAttachment()],{readHaina:async()=>({hainaRecords:[{...haina(),version:"new-v2"}],hainaCatalog:catalog})}),code("EXECUTOR_DATASET_CHANGED"));
 await assert.rejects(bindRuntimeDatasets([hainaAttachment()],{readHaina:async()=>({hainaRecords:[{...haina(),id:1}],hainaCatalog:catalog})}),code("EXECUTOR_DATASET_NOT_FOUND"));
 await assert.rejects(bindRuntimeDatasets([hainaAttachment()],{readHaina:async()=>({hainaRecords:[haina()]})}),code("EXECUTOR_DATASET_NOT_FOUND"));
 await assert.rejects(bindRuntimeDatasets([hainaAttachment()],{readHaina:async()=>{throw Error("unavailable");}}),code("EXECUTOR_DATASET_UNAVAILABLE"));
});

test("exact old paper content id is retained independently of the current dsKey publication",async()=>{
 const original=paper(),calls:string[][]=[];
 const [fact]=await bindRuntimeDatasets([paperAttachment(original)],{readPapers:async ids=>{calls.push(ids);return [original];}});
 assert.deepEqual(calls,[[original.id]]);assert.equal(fact.id,original.id);assert.equal(fact.publishedVersion,null);assert.equal(fact.metadata.recordId,original.id);
 assert.equal(fact.metadata.datasetId,original.dsKey);assert.equal(fact.origin,"published-paper");
 assert.ok(!JSON.stringify(fact).includes("原文引用"));
});

test("paper current replacement, summary-only response, omissions and false version never substitute for original",async()=>{
 for(const returned of [[paper("b")],[{...paper(),catalogSummary:true as const}],[]])
  await assert.rejects(bindRuntimeDatasets([paperAttachment()],{readPapers:async()=>returned}),code("EXECUTOR_DATASET_NOT_FOUND"));
 await assert.rejects(bindRuntimeDatasets([{...paperAttachment(),version:"false-publisher-version"}],{readPapers:async()=>[paper()]}),code("EXECUTOR_DATASET_CHANGED"));
});

test("a paper row quoted from the reader binds the published row and ignores browser prose and URL",async()=>{
 const record=paper(),table=record.need.tabs[0];
 table.columns=["论文","角色与用途","变量","研究背景","论文 ID","文内数据集 ID","论文 DOI"];
 table.rows=[["未选的论文","use","x","","p1","d1","10.9999/not-selected"],
  ["所引原论文题名","引用用法","字段","背景","p2","d2","10.9999/selected-paper"]];
 const displayed={...table,rows:[table.rows[1]],rowNumbers:[2]};
 const {excerpt:_,...citation}=citeMaterial({id:record.id,assetId:record.id,title:record.need.product,source:record.need.source,
  scope:"固定公开目录",tabs:[displayed]},displayed,0);
 citation.body="UNVERIFIED_BODY";citation.title="UNVERIFIED_TITLE";citation.url="https://example.invalid/UNVERIFIED_URL";
 const paperCitation=readRuntimePaperTableCitation(citation);assert.ok(paperCitation);
 const readPapers=async(ids:string[])=>{assert.deepEqual(ids,[record.id]);return [record];};
 const datasets=await bindRuntimeDatasets([],{paperCitation,readPapers});
 assert.deepEqual(datasets[0].metadata.citedTable,{table:table.label,columns:table.columns,rows:[{number:2,values:table.rows[1]}]});
 assert.equal(datasets[0].metadata.datasetId,record.dsKey);
 assert.doesNotMatch(JSON.stringify(datasets),/UNVERIFIED|not-selected/);
 const same=await bindRuntimeDatasets([paperAttachment(record)],{paperCitation,readPapers});
 assert.deepEqual(same,datasets);

 const body:RuntimeTurnInput={query:"说明所引原行的来源",conversationId:randomUUID(),turnId:randomUUID(),history:[],
  config:{executor:"codex",model:"fixture"},context:scopedQuestionContext([],citation)};
 await assert.rejects(verifyRuntimeExecutorSelectedContext(body,{researchRevision:0}),code("EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED"));
 const selectedContext=await verifyRuntimeExecutorSelectedContext(body,{researchRevision:0,datasets});
 body.serverExecutorInput={researchRevision:0,materials:[],materialContexts:[],selectedContext};
 assert.deepEqual(selectedContext.datasets,datasets);
 assert.ok(runtimeExecutorInputKinds(body).includes("attachments"));

 await assert.rejects(bindRuntimeDatasets([],{paperCitation,readPapers,restrictToAuthorizedBatch:true}),code("EXECUTOR_DATASET_NOT_FOUND"));
 assert.throws(()=>readRuntimePaperTableCitation({...citation,locator:{...citation.locator!,rows:[2,2]}}),code("EXECUTOR_DATASET_INPUT_INVALID"));
 for(const changed of [{table:"不存在的原表"},{rows:[3]},{attachment:{...paperCitation.attachment,title:"不存在的原标题"}}])
  await assert.rejects(bindRuntimeDatasets([],{paperCitation:{...paperCitation,...changed},readPapers}),code("EXECUTOR_DATASET_CHANGED"));
});

test("an original batch authorizes a pinned paper edition but cannot lend an edition to a stable ID",async()=>{
 const selected=local(),archivePaper=paperAttachment();
 const batch={batchId:randomUUID(),query:"原批次",complete:true,items:[
  {kind:"dataset" as const,id:selected.id,title:selected.title,source:selected.source},
  {kind:"paper" as const,id:archivePaper.id,title:archivePaper.title,source:archivePaper.source},
 ]};
 const [current]=await bindRuntimeDatasets([selected],{...noReads,authorizedMaterials:[batch]});
 assert.equal(current.boundBatches,undefined);
 await assert.rejects(bindRuntimeDatasets([selected],{...noReads,authorizedMaterials:[batch],restrictToAuthorizedBatch:true}),code("EXECUTOR_DATASET_BATCH_VERSION_UNCONFIRMED"));
 const [pinned]=await bindRuntimeDatasets([archivePaper],{readPapers:async()=>[paper()],authorizedMaterials:[batch],restrictToAuthorizedBatch:true});
 assert.deepEqual(pinned.boundBatches,[batch.batchId]);
 await assert.rejects(bindRuntimeDatasets([hainaAttachment()],{...noReads,authorizedMaterials:[batch],restrictToAuthorizedBatch:true}),code("EXECUTOR_DATASET_NOT_FOUND"));
});

test("selected context requires server binding and exposes only frozen metadata to the original adapter",async()=>{
 const item=local(),body:RuntimeTurnInput={query:"说明所选目录元数据",conversationId:randomUUID(),turnId:randomUUID(),history:[],config:{executor:"codex",model:"fixture"},context:scopedQuestionContext([item],null)};
 await assert.rejects(verifyRuntimeExecutorSelectedContext(body,{researchRevision:0}),code("EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED"));
 const datasets=await bindRuntimeDatasets([item],noReads);
 const selected=await verifyRuntimeExecutorSelectedContext(body,{researchRevision:0,datasets});
 body.serverExecutorInput={researchRevision:0,materials:[],selectedContext:selected};
 const publicInput=buildRuntimeActionPublicInput({binding:{originRunId:randomUUID(),originTurnId:body.turnId,sessionId:randomUUID(),conversationId:body.conversationId,adapter:{id:"fixture",revision:"v1"},config:body.config,capabilities:[]},
  context:{body,accessHash:"c".repeat(64),frozen:{researchRevision:0}},phase:0,receipts:[],prior:[]} as any);
 assert.deepEqual(publicInput.authorized?.selectedContext?.datasets,datasets);
 assert.ok(!JSON.stringify(publicInput).includes("c".repeat(64)));
 assert.equal(publicInput.authorized?.selectedContext?.selectedScope,undefined);
 assert.equal(publicInput.authorized?.selectedContext?.layerObservation,undefined);
});
