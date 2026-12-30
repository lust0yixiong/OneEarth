import {grant,accessFixture} from "./fixtures/service-grants";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import type {PaperRecord} from "../src/domain/paper-record";
import {accessGuard} from "./access";
import {discoveryA2aRouter} from "./discovery-a2a-server";
import type {DiscoveryA2aStore} from "./discovery-a2a-store";
import {runSourceRead,type SourceReadJob} from "./discovery-material-operations";
import {paperQueryKind,sourceReadKind} from "./discovery-materials-contract";
import {paperCache} from "./earthnano";
import {publishedPaperLookup} from "./literature-topic-search";
import {paperCatalogAccess} from "./paper-catalog-access";

function example(tag:string):PaperRecord {
  const dsKey="doi:10.1234/"+tag,paperId="paper-"+tag,datasetId="dataset-"+tag;
  const q={paperId,datasetId,rqId:"RQ1",question:"Published question",paperTitle:"Published paper"};
  return {
    id:"earthnano:"+tag.repeat(64),dsKey,papers:1,paperTitle:q.paperTitle,studyContext:"",points:[],
    need:{name:"Dataset",product:"Published "+tag,type:"fixture",source:"文献资料",detail:"",status:"",
      profile:{role:"data",spatial:"nonspatial",coverage:"",access:"",limitation:""},
      tabs:[{kind:"table",label:"论文用法（本页）",rows:[[q.paperTitle,"","","",paperId,datasetId]]},
        {kind:"table",label:"论文中的数据组合",rows:[["foreign-member"]]}]},
    researchQuestions:[q,{...q,datasetId:"foreign-member"}],
    researchPaths:[{paperId,rqId:q.rqId,question:q.question,paperTitle:q.paperTitle,complete:true,steps:[],
      members:[{dsKey,datasetId,name:"Example",stepIds:[]},{dsKey:"foreign-member",datasetId,name:"Other",stepIds:[]}]}],
  };
}

test("loopback current Message binds a whole ordered selection to both head fields and never accepts browser grants",async t=>{
  const cache=paperCache(":memory:");
  t.after(()=>cache.close());
  const a=example("a"),b=example("b"),unknown=example("c");
  cache.save(Object.assign(a,{questionPublication:{sourceId:"private-source",spatial:[]}}));
  cache.save(b);
  const catalog=paperCatalogAccess(cache);
  const app=express();
  app.use(accessGuard());
  app.use(discoveryA2aRouter({} as DiscoveryA2aStore,async()=>assert.fail("no delegation"),{catalog}));
  const http=app.listen(0,"127.0.0.1");
  t.after(()=>{http.closeAllConnections();http.close();});
  await once(http,"listening");
  const address=http.address();
  assert.ok(address && typeof address!=="string");
  const origin="http://127.0.0.1:"+address.port;
  const send=async(input:object,headers:Record<string,string>={})=>{
    const reply=await fetch(origin+"/message:send",{method:"POST",
      headers:{"Content-Type":"application/a2a+json","A2A-Version":"1.0",...headers},
      body:JSON.stringify({message:{role:"ROLE_USER",messageId:randomUUID(),parts:[{data:{kind:paperQueryKind,input}}]}})});
    assert.equal(reply.headers.get("cache-control"),"no-store");
    const body=await reply.json();
    return {status:reply.status,data:body.message?.parts[0].data??body.error};
  };
  const current={operation:"current",ids:[b.id,a.id]};
  const first=await send(current);
  assert.equal(first.status,200);
  assert.equal(first.data.kind,"oneearth.paper.result.v1");
  assert.equal(first.data.operation,"current");
  const {head,records}=first.data.value;
  assert.ok(head.generation && head.revision);
  assert.deepEqual(records.map((r:PaperRecord)=>r.id),current.ids);
  assert.equal(records[1].researchPaths[0].complete,false);
  assert.doesNotMatch(JSON.stringify(first),/foreign-member|questionPublication|private-source/);
  assert.deepEqual(await send({...current,expectedHead:head}),first);
  for (const key of ["generation","revision"]) {
    const stale=await send({...current,expectedHead:{...head,[key]:randomUUID()}});
    assert.equal(stale.status,409);
    assert.equal(stale.data.status,"FAILED_PRECONDITION");
  }
  for (const ids of [[],[a.id,a.id],["bad"],Array.from({length:21},(_,n)=>"earthnano:"+n.toString(16).padStart(64,"0"))])
    assert.equal((await send({...current,ids})).status,400);
  for (const value of [{purpose:"public-map"},{visible:true},{expectedHead:{revision:head.revision}}])
    assert.equal((await send({...current,...value})).status,400);
  const mixed=await send({...current,ids:[a.id,unknown.id]});
  assert.equal(mixed.status,404);
  assert.doesNotMatch(JSON.stringify(mixed),/Published|earthnano:|private-source/);
  const index={operation:"list",view:"question-index",cursor:"",limit:2};
  const deniedHeaders:Record<string,string>[]=[{Origin:origin},{"Sec-Fetch-Site":"same-origin"},{"X-Forwarded-For":"127.0.0.1"},{Via:"proxy"}];
  for (const headers of deniedHeaders)
    for (const request of [index,current]) assert.equal((await send(request,headers)).status,403);
  const indexKey=grant("index",address.port,"workbench","discovery");
  accessFixture("discovery",indexKey);
  assert.equal((await send(index)).status,403);
  assert.match(JSON.stringify(await send(index,{authorization:"Bearer "+indexKey.token})),/private-source/);
  const normal=await send({...index,view:"catalog"},{Origin:origin});
  assert.equal(normal.status,200);
  assert.doesNotMatch(JSON.stringify(normal),/private-source|foreign-member/);
  const questions=await send({operation:"questions",id:a.id,cursor:""});
  assert.deepEqual(questions.data.value,{items:[a.researchQuestions![0]],nextCursor:null});
  assert.equal((await send({operation:"evidence",id:a.id})).status,503);
  cache.save({...b,dsKey:a.dsKey,id:unknown.id});
  assert.equal((await send({...current,expectedHead:head})).status,409);
  assert.equal((await send(current)).status,404);
  assert.equal((await send({operation:"questions",id:a.id,cursor:""})).status,404);
  assert.equal((await send({operation:"records",ids:[a.id]})).data.value[0].id,a.id);
});

test("questions bind page cursor to the record and revision and reject missing or conflicting uses", async t=>{
  const cache=paperCache(":memory:");t.after(()=>cache.close());
  const a=example("a"),b=example("b");
  const q=a.researchQuestions![0];
  a.researchQuestions=Array.from({length:51},(_,i)=>({...q,rqId:"RQ"+(i+1)}));
  cache.save(a);
  const catalog=paperCatalogAccess(cache);
  const first=await catalog.questions(a.id);
  assert.equal(first.items.length,50);
  assert.ok(first.nextCursor);
  assert.equal((await catalog.questions(a.id,first.nextCursor)).items[0].rqId,"RQ51");
  cache.save({...b,researchQuestions:[],researchPaths:[]});
  await assert.rejects(catalog.questions(a.id,first.nextCursor),{status:400});
  await assert.rejects(catalog.questions(b.id),{status:404});
  const unpublished=example("d");
  delete unpublished.researchQuestions;
  delete unpublished.researchPaths;
  cache.save(unpublished);
  await assert.rejects(catalog.questions(unpublished.id),{status:404});
  const foreignOnly=example("e");
  foreignOnly.researchQuestions=[{...foreignOnly.researchQuestions![0],datasetId:"foreign-member"}];
  delete foreignOnly.researchPaths;
  cache.save(foreignOnly);
  await assert.rejects(catalog.questions(foreignOnly.id),{status:503});
  const verifiedEmpty:PaperRecord={...example("f"),researchQuestions:[],researchPaths:undefined,questionSource:"postgres-readonly"};
  cache.save(verifiedEmpty);
  assert.deepEqual(await catalog.questions(verifiedEmpty.id),{items:[],nextCursor:null});
  await assert.rejects(catalog.questions(verifiedEmpty.id,"stale-cursor"),{status:400});
  const metaBase=example("1");
  const metadataOnly:PaperRecord={...metaBase,assertionCatalogKind:"metadata-only",papers:0,paperTitle:"",researchQuestions:[],researchPaths:undefined,
    need:{...metaBase.need,tabs:[{kind:"table",label:"数据集时空元数据",rows:[["数据集标识",metaBase.dsKey,""]]}]}};
  cache.save(metadataOnly);
  assert.deepEqual(await catalog.questions(metadataOnly.id),{items:[],nextCursor:null});
  await assert.rejects(catalog.questions(metadataOnly.id,"stale-cursor"),{status:400});
  const c=example("c");
  c.researchQuestions!.push({...c.researchQuestions![0],question:"Conflicting title"});
  cache.save(c);
  await assert.rejects(catalog.questions(c.id),{status:503});
});

test("published questions accept only a proven prefix of one complete value per field",async t=>{
  const cache=paperCache(":memory:");t.after(()=>cache.close());
  const catalog=paperCatalogAccess(cache);
  const a=example("a"),q=a.researchQuestions![0],path=a.researchPaths![0];
  const short={question:"Published…",paperTitle:"Published p..."};
  let edition=0;
  function publish(left:Partial<typeof q>,right:Partial<typeof q>,extra:typeof q[]=[]){
    const id="earthnano:"+(++edition).toString(16).padStart(64,"0");
    cache.save({...a,id,researchQuestions:[{...q,...left},...extra],researchPaths:[{...path,...right}]});
    return catalog.questions(id);
  }
  for(const result of [await publish(short,{}),await publish({},short),
      await publish({question:short.question},{paperTitle:short.paperTitle}),
      await publish(short,{},[{...q,question:"Pub…"}])])
    assert.deepEqual(result,{items:[q],nextCursor:null});
  for(const bad of [
    {question:"Published"}, {question:"published…"}, {question:"Published question…"},
    {question:"…"}, {question:"..."}, {question:"Published… question"}, {question:"Different question"},
    {question:short.question,paperTitle:"Other paper"}, {paperTitle:"Different…"},
    {question:"Different question",paperTitle:short.paperTitle},
  ]) await assert.rejects(publish(bad,{}),{status:503});
  await assert.rejects(publish(short,{question:"Published ques…"}),{status:503});
  await assert.rejects(publish(short,{},[{...q,question:"Published alternative"}]),{status:503});
});

test("study tables and usage counts cannot certify an empty question snapshot",async t=>{
  const cache=paperCache(":memory:");t.after(()=>cache.close());
  const catalog=paperCatalogAccess(cache);
  const record=example("b");
  record.assertionCatalogKind="metadata-with-usage";
  record.need.tabs.push({kind:"table",label:"论文中的研究问题与步骤",rows:[["Paper","Study","Steps"]]});
  delete record.researchPaths;
  delete record.researchQuestions;
  cache.save(record);
  await assert.rejects(catalog.questions(record.id),{status:404});
  cache.save({...record,id:example("c").id,questionSource:"postgres-readonly"});
  await assert.rejects(catalog.questions(example("c").id),{status:404});
  cache.save({...record,id:example("d").id,researchQuestions:[]});
  await assert.rejects(catalog.questions(example("d").id),{status:404});
  const verified={...record,id:example("e").id,questionSource:"postgres-readonly" as const,researchQuestions:[]};
  cache.save(verified);
  assert.deepEqual(await catalog.questions(verified.id),{items:[],nextCursor:null});
  const failing=paperCatalogAccess(cache,{assertion:()=>({
    async questions(){throw Error("collection failed");},async evidence(){throw Error("unexpected");},
  })});
  await assert.rejects(failing.questions(verified.id),{status:503});
});

test("source read rejects mixed, expired and mid-read revoked selections before other tools or delivery",async t=>{
  const cache=paperCache(":memory:");t.after(()=>cache.close());
  const a=example("a"),b=example("b");
  cache.save(a);
  let external=0,reads=0;
  const catalog=paperCatalogAccess(cache,{assertion:()=>({
    async evidence(){
      reads++;
      cache.save({...example("c"),dsKey:a.dsKey});
      return {dataset:null,papers:[]};
    },
    async questions(){assert.fail("unexpected question lookup");},
  })});
  const job:SourceReadJob={kind:sourceReadKind,paperHead:await catalog.publicationHead(),input:{question:"Read",targets:[
    {kind:"paper",id:a.id},{kind:"paper",id:b.id},{kind:"web",url:"https://example.test/item",title:"Example"},
  ]}};
  const run=async()=>{
    const events:unknown[]=[];
    const value=await runSourceRead(job,new AbortController().signal,e=>events.push(e),catalog,false,async()=>{
      external++;throw Error("denied");
    });
    assert.equal(value.code,"source_read_unavailable");
    assert.doesNotMatch(JSON.stringify([value,events]),/Published|sourceReadProgress|foreign-member/);
    assert.equal(external,0);
  };
  await run();
  cache.save(b);
  await run();
  assert.equal(reads,0);
  job.paperHead=await catalog.publicationHead();
  await run();
  assert.equal(reads,1);
});

test("MCP outage, unavailable normalization and cancellation never manufacture a current result",async t=>{
  const cache=paperCache(":memory:");t.after(()=>cache.close());
  const a=example("a");
  const controller=new AbortController();
  const {signal}=controller;
  const offline=paperCatalogAccess(cache,{lookup:async()=>{throw Error("offline");}});
  await assert.rejects(offline.search("example",signal),{status:503});
  const unavailable=paperCatalogAccess(cache,{lookup:async()=>({records:[a],tools:[],incomplete:[],spatialUnavailable:true})});
  const result=await unavailable.search("example",signal);
  assert.deepEqual(result.records,[]);
  assert.ok(result.incomplete.length);
  assert.equal(cache.get(a.id),undefined);
  let writes=0;
  const reports:unknown[]=[];
  const lookup=publishedPaperLookup({async beginLookup(){return "1";},async publishLookup(){writes++;return [];},
    async getPublished(){assert.fail("no lookup after abort");}},signal,()=>{},call=>reports.push(call),
    async (_plan,_signal,_stage,report)=>{
      report?.({id:"c",kind:"MCP",name:"get_evidence",status:"done",input:"foreign-member",output:"foreign-member"});
      controller.abort();
      return {records:[a],tools:[],incomplete:[]};
    });
  await assert.rejects(lookup({name:"example",facets:[],region:[]}),{name:"AbortError"});
  assert.equal(writes,0);
  assert.doesNotMatch(JSON.stringify(reports),/foreign-member/);
});

test("published evidence joins the exact usage, original locator and block index without reading an upstream",async t=>{
  const cache=paperCache(":memory:");t.after(()=>cache.close());
  const catalog=paperCatalogAccess(cache,{lookup:async()=>assert.fail("no search during a read")});
  const source=example("a");
  const title=source.paperTitle;
  const {paperId,datasetId}=source.researchQuestions![0];
  source.need.tabs[0].rows![0][6]="10.1234/paper";
  source.need.tabs.push({kind:"text",label:"原文 · "+title,before:title,
    after:"论文 "+paperId+" · "+datasetId+" · "+source.dsKey,quote:"B1 · Methods\nOriginal excerpt.\n\nB2\nSecond excerpt."});
  const claim={kind:"method",ref:"1"};
  source.evidenceLinks=[{paperId,datasetId,totalBlocks:3,hasMore:true,
    blocks:[{blockId:"B1",supports:[claim]},{blockId:"B2",supports:[claim]}],
    claims:[{...claim,blockIds:["B1"]}]}];
  cache.save(source);
  const head=await catalog.publicationHead();
  const {data}=await catalog.evidence(source.id,{fresh:true,expectedHead:head});
  assert.equal(data.datasetDoi,"10.1234/a");
  assert.equal(data.papers.length,1);
  assert.deepEqual(data.papers[0],{paperId,datasetId,title,doi:"10.1234/paper",abstract:null,
    usage:null,variables:null,context:null,quotes:[
      {blockId:"B1",section:"Methods",quote:"Original excerpt.",claims:["method"]},
      {blockId:"B2",section:"",quote:"Second excerpt.",claims:[]},
    ]});
  const job:SourceReadJob={kind:sourceReadKind,paperHead:head,input:{question:"Check excerpt",targets:[{kind:"paper",id:source.id}]}};
  const result=await runSourceRead(job,new AbortController().signal,()=>{},catalog,false,async()=>assert.fail("no web read"));
  assert.ok(result.sourceReadResult);
  assert.match(JSON.stringify(result.sourceReadResult),/"paperEvidence"/);
  for (const [index,alter] of ([
    r=>{r.evidenceLinks=[];},
    r=>{r.evidenceLinks![0].datasetId="different-use";},
    r=>{r.evidenceLinks![0].blocks[1].blockId="unknown";},
    r=>{r.need.tabs[2].after="论文 "+paperId+" · "+datasetId+" · doi:10.1234/other";},
    r=>{r.need.tabs[2].quote="B1\nText\n\nB1\nConflicting text";},
    r=>{r.need.tabs[2].quote="";r.need.detail="Detail only";},
    r=>{r.need.tabs[0].rows!.push([...r.need.tabs[0].rows![0]]);},
    r=>{r.need.holding={access:"restricted",channelId:"test",channelName:"unit"};},
  ] as Array<(r:PaperRecord)=>void>).entries()) {
    const changed=structuredClone(source);
    changed.id="earthnano:"+index.toString().repeat(64);
    alter(changed);
    cache.save(changed);
    await assert.rejects(catalog.evidence(changed.id),{status:503});
    await assert.rejects(catalog.evidence(changed.id,{expectedHead:head}),{status:409});
    await assert.rejects(catalog.evidence(source.id),{status:404});
    assert.ok(!(await catalog.detail(changed.id)).need.tabs.some(tab=>tab.kind==="text"));
  }
});

test("only an explicit same-record preview may yield to its stored complete reading",async t=>{
  function setup() {
    const cache=paperCache(":memory:");t.after(()=>cache.close());
    return {cache,data:example("e"),catalog:paperCatalogAccess(cache)};
  }
  const title="A study across two watersheds";
  const question="Where does groundwater recharge occur?";
  for (const reverse of [false,true]) {
    const {cache,data,catalog}=setup();
    const preview={paperTitle:title.slice(0,19)+"…",question:question.slice(0,22)+"..."};
    const complete={paperTitle:title,question};
    data.researchQuestions=[{...data.researchQuestions![0],...(reverse?complete:preview)}];
    Object.assign(data.researchPaths![0],reverse?preview:complete);cache.save(data);
    const result=await catalog.questions(data.id);
    assert.equal(result.items.length,1);
    assert.equal(result.items[0].question,question);
    assert.equal(result.items[0].paperTitle,title);
  }
  for (const bad of ["Where does groundwater","Where does rainfall…","…","Where does groundwater originate?"]) {
    const {cache,data,catalog}=setup();
    data.researchQuestions![0].question=question;
    data.researchPaths![0].question=bad;cache.save(data);
    await assert.rejects(catalog.questions(data.id),{status:503});
  }
});
