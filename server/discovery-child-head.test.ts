import assert from "node:assert/strict";
import test from "node:test";
import {PGlite} from "@electric-sql/pglite";
import type {Pool} from "pg";
import type {PaperRecord} from "../src/domain/paper-record";
import {publishAuthorizedCatalogChange} from "./controlled-paper-publication";
import {queryPaperCatalog} from "./discovery-material-operations";
import {paperResultKind,type PaperCurrentHead} from "./discovery-materials-contract";
import {paperCatalogAccess,PaperCatalogError} from "./paper-catalog-access";
import {postgresPaperCatalog,type PaperCatalogStorage} from "./postgres-paper-catalog";

const signal=new AbortController().signal;
const head={generation:"g1",revision:"r1"};
const id="earthnano:"+"a".repeat(64);
const dsKey="doi:10.1234/test";
const title="Unit paper";
const row={paperId:"P",datasetId:"U",rqId:"RQ",paperTitle:title,question:"Unit question"};
const record:PaperRecord={
  id,dsKey,papers:1,paperTitle:title,studyContext:"",points:[],researchQuestions:[row],
  evidenceLinks:[{paperId:"P",datasetId:"U",hasMore:false,totalBlocks:1,claims:[],blocks:[{blockId:"B1",supports:[]}]}],
  need:{datasetId:dsKey,name:"Unit",product:"Unit",type:"Unit",detail:"",status:"",source:"文献资料",
    profile:{role:"data",spatial:"nonspatial",coverage:"",access:"",limitation:""},
    tabs:[{kind:"table",label:"论文用法（本页）",rows:[[title,"","","","P","U"]]},
      {kind:"text",label:"原文 · "+title,before:title,after:"论文 P · U · "+dsKey,quote:"B1 · Method\nUnit excerpt"}]},
};
const questions={operation:"questions",id,cursor:""};
const evidence={operation:"evidence",id};
const children=[questions,evidence];
const noRead=async()=>assert.fail("child read may not use archive, scan or publish");
function store(getPublished:PaperCatalogStorage["getPublished"]):PaperCatalogStorage{
  return {getPublished,getMany:noRead,page:noRead,beginLookup:noRead,publishLookup:noRead};
}

test("direct paper children reject malformed or mismatched bindings before reading any child",async()=>{
  let probes=0,childCalls=0;
  const catalog=paperCatalogAccess(store(async()=>{probes++;return {...head,records:[record]};}),{
    assertion:()=>{childCalls++;return undefined;},
  });
  for(const input of children){
    for(const expectedHead of [null,[],{},true,{generation:"g1"},{revision:"r1"},{...head,alias:true},
      {...head,generation:" g1"},{...head,revision:"r1\n"},{...head,generation:"a".repeat(201)}])
      await assert.rejects(queryPaperCatalog(catalog,{...input,expectedHead},signal),{status:400});
    for(const extra of [{dsKey},{scope:"new-use"},{authorizationRevision:"grant"}])
      await assert.rejects(queryPaperCatalog(catalog,{...input,...extra,expectedHead:head},signal),{status:400});
  }
  assert.equal(probes,0);
  for(const input of children){
    for(const expectedHead of [{...head,generation:"old"},{...head,revision:"old"}])
      await assert.rejects(queryPaperCatalog(catalog,{...input,expectedHead},signal),{status:409});
  }
  assert.equal(probes,4);
  assert.equal(childCalls,0);
});

test("pinned and legacy paper children recheck local results, metadata and cancellation immediately before delivery",async()=>{
  const metadata:PaperRecord={...record,assertionCatalogKind:"metadata-only",papers:0,paperTitle:"",
    researchQuestions:[],evidenceLinks:[],need:{...record.need,tabs:[{kind:"table",label:"数据集时空元数据",rows:[]}]}};
  for(const input of children)for(const source of [record,metadata])for(const pinned of [true,false]){
    const request=pinned?{...input,expectedHead:head}:input;
    for(const mode of ["ok","missing","changed","unavailable","cancel"]){
      const controller=new AbortController();
      let reads=0;
      const catalog=paperCatalogAccess(store(async()=>{
        if(++reads===2){
          if(mode==="missing")return {...head,records:[]};
          if(mode==="changed")return {...head,generation:"g2",records:[source]};
          if(mode==="unavailable")throw Error("private diagnostic");
          if(mode==="cancel")controller.abort();
        }
        return {...head,records:[source]};
      }));
      const result=queryPaperCatalog(catalog,request,controller.signal);
      if(mode==="ok"){
        const data=await result;
        assert.equal(data.kind,paperResultKind);
        assert.equal(data.operation,input.operation);
        assert.deepEqual(Object.keys(data).sort(),["kind","operation","value"]);
        assert.doesNotMatch(JSON.stringify(data),/expectedHead|authorizationRevision/);
      }else if(mode==="cancel")await assert.rejects(result,{name:"AbortError"});
      else await assert.rejects(result,(error:unknown)=>error instanceof PaperCatalogError &&
        error.status===(mode==="missing"?404:mode==="changed"?409:503) &&
        !/private diagnostic|Unit excerpt|Unit question/.test(error.message));
      assert.equal(reads,2);
    }
  }
});

test("questions preserve the original publication error; a warm evidence cache cannot bridge generations or revocations",async()=>{
  let generation=head.generation,revoked=false,reads=0,dropAt=0,calls=0;
  const catalog=paperCatalogAccess(store(async()=>{
    if(++reads===dropAt)revoked=true;
    return {generation,revision:head.revision,records:revoked?[]:[record]};
  }),{assertion:()=>({
    async evidence(){calls++;return {dataset:null,papers:[]};},
    async questions(){generation="g2";return {items:[row],nextCursor:null};},
  })});
  const pinned={...evidence,expectedHead:head};
  await queryPaperCatalog(catalog,pinned,signal);
  await queryPaperCatalog(catalog,pinned,signal);
  assert.equal(calls,1);
  dropAt=reads+2;
  await assert.rejects(queryPaperCatalog(catalog,pinned,signal),{status:404});
  assert.equal(calls,1);
  revoked=false;
  await assert.rejects(queryPaperCatalog(catalog,{...questions,expectedHead:head},signal),{status:409});
  await assert.rejects(queryPaperCatalog(catalog,pinned,signal),{status:409});
  await queryPaperCatalog(catalog,{...evidence,expectedHead:{...head,generation}},signal);
  assert.equal(calls,2);
});

test("no archive fallback on absent or unrelated child evidence; cancellation retains its original reason",async()=>{
  for(const input of children){
    const request={...input,expectedHead:head};
    const missing=paperCatalogAccess(store(async()=>({...head,records:[{...record,researchQuestions:[],evidenceLinks:[]}]})));
    await assert.rejects(queryPaperCatalog(missing,request,signal),{status:input.operation==="questions"?404:503});
    const stripped=paperCatalogAccess(store(async()=>({...head,records:[{...record,
      researchQuestions:[{...row,datasetId:"foreign"}],evidenceLinks:[]}]})));
    await assert.rejects(queryPaperCatalog(stripped,request,signal),{status:503});
    const foreign=paperCatalogAccess(store(async()=>({...head,records:[record]})),{
      assertion:()=>({
        async questions(){return {items:[{...row,datasetId:"foreign"}],nextCursor:null};},
        async evidence(){return {dataset:null,papers:[{paperId:"foreign",datasetId:"U",title:"foreign",
          abstract:null,usage:null,variables:null,context:null,quotes:[]}]};},
      }),
    });
    await assert.rejects(queryPaperCatalog(foreign,request,signal),{status:503});
    for(const stopAt of [1,2]){
      const controller=new AbortController(),reason=Error("cancelled by caller");
      let reads=0;
      const cancelled=paperCatalogAccess(store(async()=>{
        if(++reads===stopAt){controller.abort(reason);throw Error("store failed");}
        return {...head,records:[record]};
      }));
      await assert.rejects(queryPaperCatalog(cancelled,request,controller.signal),error=>error===reason);
      assert.equal(reads,stopAt);
    }
  }
});

test("controlled publication, history-only changes and same-ID regrant do not renew pinned child reads",async t=>{
  const db=new PGlite();t.after(()=>db.close());
  const query=async(sql:string,args?:unknown[])=>{
    if(!args && sql.includes("CREATE TABLE") && sql.includes(";")){
      await db.exec(sql);return {rows:[],rowCount:0};
    }
    const result=await db.query(sql,args);
    return {rows:result.rows,rowCount:result.affectedRows||result.rows.length};
  };
  const pool={query,connect:async()=>({query,release(){}})} as unknown as Pool;
  const papers=await postgresPaperCatalog(pool);
  const pin=({generation,revision}:PaperCurrentHead)=>({generation,revision});
  const edition={...record,researchQuestions:Array.from({length:51},(_,i)=>({...row,rqId:"RQ"+i}))};
  const added=await publishAuthorizedCatalogChange(pool,{expectedHead:pin(await papers.initializeEmpty()),
    sourceVersion:"s1",authorizationRevision:"a1",additions:[edition]});
  const catalog=paperCatalogAccess(papers);
  const initial=pin(added.head);
  const current=await queryPaperCatalog(catalog,{operation:"current",ids:[id],expectedHead:initial},signal);
  assert.equal(current.operation,"current");
  const first=await queryPaperCatalog(catalog,{...questions,expectedHead:initial},signal);
  const value=first.value as {items:unknown[];nextCursor:string};
  assert.equal(value.items.length,50);
  assert.ok(value.nextCursor);
  assert.deepEqual((await queryPaperCatalog(catalog,{...questions,cursor:value.nextCursor,expectedHead:initial},signal)).value,
    {items:[edition.researchQuestions[50]],nextCursor:null});
  assert.deepEqual((await queryPaperCatalog(catalog,{...evidence,expectedHead:initial},signal)).value,
    (await queryPaperCatalog(catalog,evidence,signal)).value);
  const oldCursor=(await catalog.questions(id)).nextCursor;
  assert.ok(oldCursor);
  assert.equal((await catalog.questions(id,oldCursor)).items.length,1);
  await papers.archiveRecords([{...edition,id:"earthnano:"+"b".repeat(64)}]);
  const changed=pin(await papers.status());
  assert.notEqual(initial.generation,changed.generation);
  assert.equal(initial.revision,changed.revision);
  for(const input of children)await assert.rejects(queryPaperCatalog(catalog,{...input,expectedHead:initial},signal),{status:409});
  await assert.rejects(queryPaperCatalog(catalog,{...questions,expectedHead:changed,cursor:value.nextCursor},signal),{status:400});
  const revoked=await publishAuthorizedCatalogChange(pool,{expectedHead:changed,sourceVersion:"s2",authorizationRevision:"a2",
    revocations:[{dsKey,expectedId:id}]});
  for(const input of children){
    await assert.rejects(queryPaperCatalog(catalog,{...input,expectedHead:changed},signal),{status:409});
    await assert.rejects(queryPaperCatalog(catalog,{...input,expectedHead:pin(revoked.head)},signal),{status:404});
    await assert.rejects(queryPaperCatalog(catalog,input,signal),{status:404});
  }
  const archived=await queryPaperCatalog(catalog,{operation:"records",ids:[id]},signal);
  assert.equal((archived.value as PaperRecord[])[0].id,id);
  await assert.rejects(queryPaperCatalog(catalog,{operation:"records",ids:[id],expectedHead:changed},signal),{status:400});
  const restored=await publishAuthorizedCatalogChange(pool,{expectedHead:pin(revoked.head),sourceVersion:"s3",authorizationRevision:"a3",
    restorations:[{dsKey,expectedRevokedId:id,record:edition}]});
  for(const input of children){
    await assert.rejects(queryPaperCatalog(catalog,{...input,expectedHead:changed},signal),{status:409});
    assert.equal((await queryPaperCatalog(catalog,{...input,expectedHead:pin(restored.head)},signal)).operation,input.operation);
  }
});
