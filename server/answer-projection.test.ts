import {accountRequest,currentArchiveReader} from "./account-ownership";
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import test from "node:test";
import {PGlite} from "@electric-sql/pglite";
import type {Pool} from "pg";
import type {Router} from "express";
import {literatureDisplay} from "../src/domain/literature-label";
import {discoverySourceNames} from "../src/domain/discovery-source-policy";
import {projectAnswerPositions,readAnswerProjection,readAnswerSource} from "../src/domain/answer-projection";
import {workspaceCollectionRevision as digest} from "../src/domain/workspace-collection-action";
import type {AnswerReference,DiscoveryResponse,WebHit} from "../src/domain/types";
import {parseResearchRecord,type ResearchRecord} from "../src/domain/runtime-client";
import type {PaperRecord} from "../src/domain/paper-record";
import {postgresPaperCatalog} from "./postgres-paper-catalog";
import {publishPaperMatches} from "./paper-catalog-access";
import {workspaceDiscoveryReply,publicAgUiResponse} from "./answer-delivery-projection";
import {legacyCatalogueRead,captureDecision,carrySynthesis,checkedProjectionResult,finishDecision,finishSynthesis,restoreDecision} from "./synthesis-projection";
import {parseSynthesis} from "./scientific-answer";
import {discoveryResultBatch} from "./runtime-result-batch";
import type {DataSearchResult} from "./data-search";
import {taskStatusRoutes,type TaskStore} from "./task-store";

const question="请对比本轮引用资料各自关联的论文数";
const owner={taskId:randomUUID(),turnId:randomUUID(),conversationId:randomUUID(),batchId:randomUUID()};
const original={id:owner.taskId,turnId:owner.turnId,conversationId:owner.conversationId,question,created:1,updated:2};
function paper(tag:string,papers:number):PaperRecord{
 const dsKey="unit:"+tag;
 const data:Omit<PaperRecord,"id">={dsKey,papers,points:[],studyContext:"",paperTitle:"Shared title",
  need:{name:"dataset",detail:"",status:"",type:"dataset",datasetId:dsKey,product:"Source "+tag,source:"EarthNano 论文断言库",
   profile:{role:"data",spatial:"nonspatial",coverage:"",access:"",limitation:""},
   tabs:[{kind:"table",label:"论文用法（本页）",rows:[["Shared title","","","","unit-paper",tag]]}]}};
 return {...data,id:"earthnano:"+createHash("sha256").update(JSON.stringify(data)).digest("hex")};
}
function produce(papers=[paper("a",7),paper("b",3)],query:string|undefined=question,selection:unknown=["S1","S2"],truncated=false){
 const material={papers,sourceStatus:[{source:discoverySourceNames.paper,count:papers.length,status:"done",detail:"",...(truncated?{truncated:true}:{})}],
  plan:{},searches:[],haina:[],issues:[]} as unknown as DataSearchResult;
 const refs:AnswerReference[]=papers.map(p=>({kind:"asset",id:p.id,title:p.need.product,source:p.need.source,sourceChannel:"assertion"}));
 const answer=parseSynthesis(JSON.stringify({message:"🌐 [S2,S1,S2] / `[S1]` [S2](https://unit.invalid) 法〔2020〕1号",
  sections:[{heading:"Part",text:"[S1]"}],limitation:"[S2]",paperCountRefs:selection}),refs,[]);
 const reply=carrySynthesis(answer,{message:answer.message,answerNotes:{references:answer.references,webSources:[],sources:answer.sources,
  reviewed:papers.length,executor:"unit",elapsedMs:1,limitation:answer.limitation,followUp:""}});
 const result=literatureDisplay({...reply,paperRecords:papers,resultBatch:discoveryResultBatch(owner,query??"",material)});
 return {record:{...original,question:query,result:finishSynthesis(reply,result,owner,undefined,material,query)},reply,result,material};
}

test("normalized body offsets preserve UTF16, deduplication and repeated citations without scanning literal text",()=>{
 const {record,reply,result,material}=produce();
 const view=readAnswerProjection(record)!;
 assert.deepEqual(view.anchors.map(a=>[a.start,a.end,a.citationNumber]),[[3,6,1],[6,9,2],[result.message.length-3,result.message.length,2]]);
 assert.deepEqual(view.anchors[1].target,view.anchors[2].target);
 assert.equal(view.anchors[0].target.objectId,record.id+"/1");
 assert.equal(view.version,createHash("sha256").update(JSON.stringify([record.id,record.turnId,result.message])).digest("hex"));
 assert.equal(readAnswerProjection({...record,result}),undefined);
 assert.equal(finishSynthesis(reply,{...result,message:"changed "+result.message},owner).answerProjection,undefined);
 assert.equal(finishSynthesis(structuredClone(reply),result,owner).answerProjection,undefined);
 assert.throws(()=>finishSynthesis(reply,result,owner,AbortSignal.abort()),{name:"AbortError"});
 assert.deepEqual(finishSynthesis(reply,result,owner,undefined,material,question),record.result);
});

test("only a complete expressly selected comparison uses published record order and exact per-point identities",()=>{
 const {record,reply,result,material}=produce();
 const chart=readAnswerProjection(record)!.charts![0];
 assert.deepEqual(chart.points.map(p=>[p.label,p.value,p.citationNumber,p.sourceVersion]),[["Source a",7,2,result.paperRecords[0].id],["Source b",3,1,result.paperRecords[1].id]]);
 assert.equal(readAnswerSource(record,2)?.kind,"paper");
 assert.equal(readAnswerSource(record,2)?.sourceVersion,chart.points[0].sourceVersion);
 assert.equal(chart.unit,"篇");assert.equal(chart.points[0].target.version,record.result.answerProjection!.anchors[1].target.version);
 for(const query of ["检索资料","对照本轮引用资料共同使用的论文数","比较本轮引用资料各自关联的论文数合计","交集","关联论文数随时间变化",""]){
  assert.equal(produce(undefined,query).record.result.answerProjection?.charts,undefined);
 }
 for(const selection of [[],["S1"],["S1","S1"],["S2","S3"],[1,2],["S1","S2",9]]){
  assert.equal(produce(undefined,question,selection).record.result.answerProjection?.charts,undefined);
 }
 assert.equal(produce(undefined,question,["S1","S2"],true).record.result.answerProjection?.charts,undefined);
 assert.equal(finishSynthesis(reply,record.result,owner,undefined,material).answerProjection?.charts,undefined);
 assert.equal(projectAnswerPositions(record,record.result.answerProjection!.anchors,true),undefined);
 for(const q of [undefined,"换题","对照本轮引用资料各自关联的论文数"])assert.equal(readAnswerProjection({...record,question:q}),undefined);
 const a=paper("a",7),b=paper("b",3);
 for(const second of [{...b,papers:Number.MAX_SAFE_INTEGER+1},{...b,papers:-1},{...b,dsKey:a.dsKey},
  {...b,need:{...b.need,product:a.need.product}},{...b,need:{...b.need,source:"other"}},{...b,catalogSummary:true as const}]){
  assert.equal(produce([a,second]).record.result.answerProjection?.charts,undefined);
 }
});

test("published visibility strips companion members and JSONB keeps the original answer and exact source versions",async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 const query=async(sql:string,args?:unknown[])=>{
  if(!args&&sql.includes("CREATE TABLE")&&sql.includes(";")){await db.exec(sql);return {rows:[],rowCount:0};}
  const r=await db.query(sql,args);return {rows:r.rows,rowCount:r.affectedRows||r.rows.length};
 };
 const pool={query,connect:async()=>({query,release(){}})} as unknown as Pool;
 const store=await postgresPaperCatalog(pool);await store.initializeEmpty();
 const records=[paper("a",7),paper("b",3)];
 records[0].need.tabs.push({kind:"table",label:"论文中的数据组合",rows:[["hidden-member",991,23,"private-key"]]});
 const {id:_,...content}=records[0];records[0].id="earthnano:"+createHash("sha256").update(JSON.stringify(content)).digest("hex");
 const published=await publishPaperMatches(store,{records,tools:[],incomplete:[]},await store.beginLookup(),new AbortController().signal);
 assert.equal(published.length,2);assert.doesNotMatch(JSON.stringify(published),/hidden-member|private-key/);
 const {record}=produce(published);
 const response=publicAgUiResponse(record.result);
 const checked=checkedProjectionResult({...record,result:response},true);
 assert.equal(checked.answerProjection?.charts?.[0].points.length,2);
 const {rows:[{value}]}=await db.query<{value:ResearchRecord}>("SELECT $1::jsonb AS value",[JSON.stringify({...record,result:checked})]);
 const restored=await parseResearchRecord(Response.json(value),record.id);
 assert.deepEqual(restored.result.answerProjection,record.result.answerProjection);
 assert.deepEqual(restored.researchObjects?.filter(o=>o.ref.kind==="citation").map(o=>o.ref),record.result.answerProjection!.anchors.slice(0,2).map(a=>a.target));
 assert.doesNotMatch(JSON.stringify(restored),/hidden-member|private-key|论文中的数据组合/);
});

test("projection rejects lost or replaced sources, altered offsets, stale owners and canceled results",async()=>{
 const {record}=produce();
 for(const mutate of [
  (r:ResearchRecord)=>{r.turnId=randomUUID();},(r:ResearchRecord)=>{r.conversationId=randomUUID();},
  (r:ResearchRecord)=>{r.result.message+=" ";},(r:ResearchRecord)=>{r.result.resultBatch!.batchId=randomUUID();},
  (r:ResearchRecord)=>{r.result.paperRecords!.pop();},(r:ResearchRecord)=>{r.result.paperRecords![0].papers++;},
  (r:ResearchRecord)=>{r.result.answerProjection!.anchors[0].end++;},(r:ResearchRecord)=>{r.result.answerProjection!.charts![0].points.reverse();},
  (r:ResearchRecord)=>{r.result.resultBatch!.itemIds.reverse();},(r:ResearchRecord)=>{r.result.answerNotes!.references!.reverse();},
  (r:ResearchRecord)=>{r.result.answerProjection!.anchors[2].target.version="b".repeat(64);}
 ]){
  const copy=structuredClone(record);mutate(copy);
  assert.equal(readAnswerProjection(copy),undefined);
  assert.equal((await parseResearchRecord(Response.json(copy),copy.id)).result.answerProjection,undefined);
 }
 assert.equal(checkedProjectionResult(record,false).answerProjection,undefined);
});

test("standalone catalogue citations pin the operation batch and item even with identical titles",()=>{
 const operationId=randomUUID(),batchId=randomUUID();
 const result=workspaceDiscoveryReply(operationId,{batchId,complete:true,query:"topic",
  items:["a","b"].map(id=>({kind:"dataset",id,title:"🌐 Same",source:"unit",url:"https://example.invalid/common",catalogue:{level:"catalogue-metadata",version:"v1"}}))},false,original);
 const record:ResearchRecord={...original,result};
 const projection=readAnswerProjection(record)!;
 assert.equal(projection.anchors.length,2);assert.notEqual(projection.anchors[0].target.version,projection.anchors[1].target.version);
 assert.equal(projection.charts,undefined);
 result.answerNotes.webSources.push({url:"https://example.invalid/common",title:"🌐 Same",pageExcerpt:"wrong",stage:"page-excerpt",snippet:""});
 const saved=readAnswerSource(record,1);
 assert.ok(saved?.kind==="catalogue"&&saved.item.id==="a"&&!("savedSource" in saved));
 const ref=result.answerNotes.references[0];assert.ok(ref.kind==="web"&&ref.catalogueOrigin);
 const old={...ref.catalogueOrigin};
 for(const change of [{operationId:randomUUID()},{batchId:randomUUID()},{itemId:"b"}]){
  ref.catalogueOrigin={...old,...change};assert.equal(readAnswerProjection(record),undefined);
 }
 delete ref.catalogueOrigin;assert.equal(readAnswerProjection(record),undefined);
});

test("fresh workspace excerpts require the same sealed operation and step through checkpoint recovery",()=>{
 const hit:WebHit={url:"https://example.invalid/a",title:"Same",stage:"pdf-excerpt",pageExcerpt:"Public excerpt",snippet:""};
 const reference:AnswerReference={kind:"web",title:hit.title,url:hit.url,sourceChannel:"web"};
 const refs=[{number:1,reference}],operationId=randomUUID(),stepId=randomUUID();
 const decision={message:"🌐〔1〕 and `〔1〕`"};
 const checkpoint=captureDecision(decision,refs)!;
 const receipt={operationId,stepId,status:"complete" as const,capability:"research_web" as const};
 const result:DiscoveryResponse={message:decision.message,answerNotes:{references:[reference],sources:[],executor:"unit",elapsedMs:1,reviewed:1,limitation:"",followUp:""},
  answerReferenceFacts:[{sourceRunId:original.id,sourceTurnId:original.turnId,number:1,citationNumber:1,reference,workspaceWebReceipt:{operationId,stepId},savedSource:hit}],
  runtimeActionReceipts:[{...receipt,result:{mode:"read",complete:true,searches:[{kind:"source-read",status:"done",engine:"PDF 原文",query:hit.url,hits:[hit]}]}}]};
 const retry=structuredClone(decision);
 finishDecision(retry,refs,result,owner);assert.equal(result.answerProjection,undefined);
 restoreDecision(retry,structuredClone(checkpoint));finishDecision(retry,refs,result,owner);
 const record:ResearchRecord={...original,result,researchDelivery:{schema:1,version:digest([original.id,original.turnId,result.message]),receipts:[receipt]}};
 assert.equal(readAnswerProjection(record)?.anchors.length,1);
 assert.equal(readAnswerProjection({...record,result:publicAgUiResponse(result)})?.anchors.length,1);
 assert.equal(readAnswerProjection({...record,researchDelivery:undefined}),undefined);
 assert.doesNotMatch(JSON.stringify(result.answerProjection),/excerpt|https:|operationId|stepId/);
 const source=readAnswerSource(record,1);
 assert.ok(source?.kind==="web"&&source.savedSource.pageExcerpt===hit.pageExcerpt);
 const wrong=structuredClone(record);
 wrong.result.answerReferenceFacts![0].savedSource!.pageExcerpt="Changed";
 assert.equal(readAnswerSource(wrong,1),undefined);
 receipt.stepId=randomUUID();assert.equal(readAnswerProjection(record),undefined);assert.equal(readAnswerSource(record,1),undefined);
});

test("archive route rechecks owner after an asynchronous read and filters restricted terminals",async()=>{
 const {record}=produce();let readable=true,restricted=false,withdraw=false;
 const handlers=new Map<string,Function>();
 const router={param(){},delete(){},get(path:string,fn:Function){handlers.set(path,fn);}} as unknown as Router;
 const task={id:record.id,body:JSON.stringify({...original,query:question}),fingerprint:"unit",status:"complete",created:1,updated:2};
 const store={get:async()=>task,terminal:async()=>({result:record.result})} as unknown as TaskStore;
 taskStatusRoutes(router,"/api/tasks",store,{researchRecords:true,authorizeTask:async()=>readable,
  readResearchDelivery:async()=>{if(withdraw)readable=false;return undefined;},observationView:async()=>restricted?"restricted":undefined});
 async function read(){
  let status=200,body:ResearchRecord|undefined;
  const res={set(){return this;},status(n:number){status=n;return this;},json(value:ResearchRecord){body=value;}};
  await handlers.get("/api/tasks/:taskId/record")!({params:{taskId:record.id}},res);
  return {status,body:body!};
 }
 assert.ok((await read()).body.result.answerProjection);
 restricted=true;const denied=await read();assert.equal(denied.body.result.answerProjection,undefined);assert.equal(denied.body.result.paperRecords,undefined);
 restricted=false;withdraw=true;assert.equal((await read()).status,404);
 assert.equal((await read()).status,404);
});

test("terminal reader checks the active account and workspace and cannot outlive the original session",async()=>{
 const enabled=process.env.ONEEARTH_ACCOUNTS_ENABLED;
 process.env.ONEEARTH_ACCOUNTS_ENABLED="1";
 try{
  const principal={accountId:randomUUID(),workspaceId:randomUUID()};
  assert.equal(await currentArchiveReader(),false);
  let active=true,revoke=false,observed=principal;
  await accountRequest.run({principal,sessionHash:"unit",chatHomeSession:{sessionRef:"unit",isActive:()=>active,
   async verifyCurrentSession(){if(revoke)active=false;return observed;}}},async()=>{
   assert.equal(await currentArchiveReader(),true);
   observed={...principal,accountId:randomUUID()};assert.equal(await currentArchiveReader(),false);
   observed={...principal,workspaceId:randomUUID()};assert.equal(await currentArchiveReader(),false);
   observed=principal;revoke=true;assert.equal(await currentArchiveReader(),false);
  });
 }finally{
  if(enabled===undefined)delete process.env.ONEEARTH_ACCOUNTS_ENABLED;
  else process.env.ONEEARTH_ACCOUNTS_ENABLED=enabled;
 }
});

test("a single source read anchors only its own excerpt and disappears from the redacted public response",()=>{
 const hit:WebHit={url:"https://example.invalid/article",title:"Same",stage:"page-excerpt",pageExcerpt:"One original page",snippet:""};
 const reference:AnswerReference={kind:"web",title:hit.title,url:hit.url,sourceChannel:"web"};
 const parsed=parseSynthesis(JSON.stringify({message:"Page [S1]"}),[reference],[hit]);
 const reply=carrySynthesis<DiscoveryResponse>(parsed,{message:parsed.message,answerNotes:{references:parsed.references,webSources:parsed.webSources,
  searches:[{engine:"原站读取",kind:"source-read",status:"done",query:hit.url,hits:[hit]}],
  sources:[],reviewed:1,elapsedMs:1,limitation:"",followUp:"",executor:"unit"},
  resultBatch:{...owner,status:"complete",kind:"research",itemIds:["web:"+hit.url],channels:[{source:discoverySourceNames.web,status:"done",count:1}],query:"page"}});
 const result=finishSynthesis(reply,reply,owner),record={...original,result};
 assert.equal(readAnswerProjection(record)?.anchors.length,1);
 assert.equal(checkedProjectionResult({...record,result:publicAgUiResponse(result)},true).answerProjection,undefined);
 assert.equal(result.answerProjection?.charts,undefined);
 reply.answerNotes!.searches![0].hits[0]={...hit,url:"https://example.invalid/another"};
 assert.equal(readAnswerProjection(record),undefined);
 assert.equal(finishSynthesis(reply,reply,owner).answerProjection,undefined);
});

test("sealed discovery citations cannot inherit another operation or a changed catalogue edition",()=>{
 const stepId=randomUUID(),operationId=randomUUID();
 const item={id:"a",kind:"dataset" as const,title:"Saved",source:"unit",url:"https://example.invalid/a",catalogue:{level:"catalogue-metadata" as const,version:"v1"}};
 const batch={query:"term",batchId:randomUUID(),items:[item],complete:true};
 const receipt={operationId,stepId,capability:"find_materials" as const,status:"complete" as const};
 const reply=workspaceDiscoveryReply(operationId,batch);
 const result:DiscoveryResponse={...reply,workspaceDiscoveries:[reply.workspaceDiscovery],runtimeActionReceipts:[{...receipt,result:batch}]};
 const decision={message:"Evidence 〔1〕"},refs=[{reference:reply.answerNotes.references[0],number:1}];
 captureDecision(decision,refs);
 finishDecision(decision,refs,result,owner);
 assert.equal(result.answerProjection,undefined);
 result.message=decision.message;
 finishDecision(decision,refs,result,owner);
 const record:ResearchRecord={...original,result,researchDelivery:{schema:1,version:digest([original.id,original.turnId,result.message]),receipts:[receipt]}};
 assert.equal(readAnswerProjection(record)?.anchors.length,1);
 item.catalogue.version="v2";assert.equal(readAnswerProjection(record),undefined);
 item.catalogue.version="v1";receipt.operationId=randomUUID();assert.equal(readAnswerProjection(record),undefined);
});

test("search receipts and catalogue snippets cannot borrow a page from a different operation at the same URL",()=>{
 const hit:WebHit={url:"https://example.invalid/a",title:"Same",stage:"search-snippet",snippet:"Search only"};
 const reference:AnswerReference={kind:"web",title:hit.title,url:hit.url,sourceChannel:"web"};
 const operationId=randomUUID(),stepId=randomUUID();
 const receipt={operationId,stepId,status:"complete" as const,capability:"research_web" as const};
 const other={...receipt,operationId:randomUUID(),stepId:randomUUID()};
 const read={...hit,pageExcerpt:"not part of search",stage:"pdf-excerpt" as const};
 const result:DiscoveryResponse={message:"〔1〕",answerNotes:{references:[reference],webSources:[read],sources:[],executor:"unit",elapsedMs:1,reviewed:1,limitation:"",followUp:""},
  answerReferenceFacts:[{sourceRunId:original.id,sourceTurnId:original.turnId,number:1,citationNumber:1,reference,workspaceWebReceipt:{operationId,stepId}}],
  runtimeActionReceipts:[
   {...receipt,result:{mode:"search",complete:true,searches:[{kind:"search",status:"done",engine:"Bing",query:"unit",hits:[hit]}]}},
   {...other,result:{mode:"read",complete:true,searches:[{kind:"source-read",status:"done",engine:"PDF 原文",query:hit.url,hits:[read]}]}}
  ]};
 const record:ResearchRecord={...original,result,researchDelivery:{schema:1,version:digest([original.id,original.turnId,result.message]),receipts:[receipt,other]}};
 const source=readAnswerSource(record,1);assert.ok(source?.kind==="search"&&!("savedSource" in source));
 result.answerReferenceFacts![0].savedSource=read;
 assert.equal(readAnswerSource(record,1),undefined);
 delete result.answerReferenceFacts![0].savedSource;
 result.answerReferenceFacts!.push(structuredClone(result.answerReferenceFacts![0]));
 assert.equal(readAnswerSource(record,1),undefined);
});

test("legacy catalogue reads require the same authorized operation, version and unique source after JSONB",async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const operationId=randomUUID(),batchId=randomUUID(),actionId=randomUUID();
 const item={kind:"dataset" as const,id:"unit:A",source:"catalogue",title:"Original",url:"https://example.invalid/a",
  catalogue:{level:"catalogue-metadata" as const,access:"public" as const,version:"edition-A"}};
 const batch={batchId,query:"term",items:[item],complete:true};
 const view={version:1 as const,actionId,operationId,conversationId:original.conversationId,revision:3,query:"term",status:"complete" as const,result:batch};
 const reply=workspaceDiscoveryReply(operationId,batch);
 const ref=reply.answerNotes.references[0];assert.ok(ref.kind==="web");delete ref.catalogueOrigin;ref.url="https://EXAMPLE.invalid:443/a";
 const {rows:[{value}]}=await db.query<{value:DiscoveryResponse}>("SELECT $1::jsonb AS value",[JSON.stringify(reply)]);
 const task={id:original.id,body:JSON.stringify({...original,query:question}),fingerprint:"unit",status:"complete",created:1,updated:2};
 const store={get:async()=>task,terminal:async()=>({result:value})} as unknown as TaskStore;
 const handlers=new Map<string,Function>();
 const router={param(){},delete(){},get(path:string,fn:Function){handlers.set(path,fn);}} as unknown as Router;
 let readable=true,calls=0;
 taskStatusRoutes(router,"/api/tasks",store,{researchRecords:true,authorizeTask:async()=>readable,
  readCatalogueOperation:async(conversation,op)=>{calls++;assert.equal(conversation,original.conversationId);assert.equal(op,operationId);return view;}});
 let response:ResearchRecord|undefined;
 const res={set(){return this;},status(n:number){assert.equal(n,404);return this;},json(data:ResearchRecord){response=data;}};
 const get=()=>handlers.get("/api/tasks/:taskId/record")!({params:{taskId:task.id}},res);
 await get();assert.equal(calls,1);
 const record=await parseResearchRecord(Response.json(response),original.id);
 assert.equal(record.result.answerProjection,undefined);assert.equal(record.researchDelivery,undefined);
 const saved=readAnswerSource(record,1);
 assert.ok(saved?.kind==="catalogue"&&saved.item.id===item.id&&!("savedSource" in saved));
 assert.deepEqual([saved.operationId,saved.batchId],[operationId,batchId]);
 assert.equal(record.researchObjects,undefined);
 const old=record.catalogueRead!;
 view.revision++;await get();
 assert.notEqual(readAnswerSource(response!,1)?.sourceVersion,saved.sourceVersion);
 assert.equal(readAnswerSource({...record,conversationId:randomUUID()},1),undefined);
 assert.equal(readAnswerSource({...record,catalogueRead:undefined},1),undefined);
 assert.equal(readAnswerSource({...record,catalogueRead:{...old,batchId:randomUUID()}},1),undefined);
 readable=false;await get();assert.equal(calls,2);
 assert.equal(response?.result,undefined);
});

test("invalidated projections and conflicted or unversioned sources never fall through to a legacy catalogue",async()=>{
 const operationId=randomUUID(),batchId=randomUUID(),actionId=randomUUID();
 const item={kind:"dataset" as const,id:"unit",source:"catalogue",title:"Original",url:"https://example.invalid/a",
   catalogue:{level:"catalogue-metadata" as const,access:"public" as const,version:"v1"}};
 const batch={batchId,query:"term",items:[item],complete:true};
 const view={version:1 as const,actionId,operationId,conversationId:original.conversationId,revision:3,query:"term",status:"complete" as const,result:batch};
 const result=workspaceDiscoveryReply(operationId,batch),ref=result.answerNotes.references[0];
 assert.ok(ref.kind==="web");delete ref.catalogueOrigin;
 const legacy:ResearchRecord={...original,result};
 const catalogueRead=await legacyCatalogueRead(legacy,async()=>view);assert.ok(catalogueRead);
 const raw={...legacy,catalogueRead,result:{...result,answerProjection:produce().record.result.answerProjection}};
 const parsed=await parseResearchRecord(Response.json(raw),original.id);
 assert.equal(parsed.result.answerProjectionInvalid,true);assert.equal(parsed.catalogueRead,undefined);
 assert.equal(readAnswerSource({...parsed,catalogueRead},1),undefined);
 assert.equal(checkedProjectionResult(raw,true).answerProjectionInvalid,true);
 assert.equal(await legacyCatalogueRead(raw,async()=>view),undefined);
 for(const altered of [{...view,status:"cancelled" as const},{...view,conversationId:randomUUID()},{...view,operationId:randomUUID()},undefined])
  assert.equal(await legacyCatalogueRead(legacy,async()=>altered),undefined);
 const hit={url:item.url,title:"another title",snippet:"unrelated"};
 for(const change of [
  {...result,answerNotes:{...result.answerNotes,searches:[{engine:"Bing" as const,status:"done" as const,query:"unit",hits:[hit]}]}},
  {...result,answerNotes:{...result.answerNotes,webSources:[{...hit,pageExcerpt:"read"}]}},
  {...result,answerNotes:{...result.answerNotes,references:[{...ref,sourceChannel:"web" as const}]}},
  {...result,answerNotes:{...result.answerNotes,references:[{...ref,catalogueOrigin:{operationId,batchId,itemId:"bad"}}]}},
  {...result,runtimeActionReceipts:[]},{...result,answerReferenceFacts:[]},
 ])assert.equal(await legacyCatalogueRead({...legacy,result:change},async()=>view),undefined);
 for(const items of [[item,{...item,id:"other"}],[{...item,catalogue:{...item.catalogue,version:undefined}}],
    [{...item,catalogue:{...item.catalogue,version:"unknown"}}],[{...item,catalogue:{...item.catalogue,access:"restricted" as const}}]]){
  const changed={...batch,items};
  assert.equal(await legacyCatalogueRead({...legacy,result:{...result,workspaceDiscovery:{operationId,...changed}}},async()=>({...view,result:changed})),undefined);
 }
});
