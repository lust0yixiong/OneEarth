import assert from "node:assert/strict";
import {test} from "node:test";
import type {Pool} from "pg";
import {PGlite} from "@electric-sql/pglite";
import {postgresPaperCatalog} from "./postgres-paper-catalog";
import {publishAuthorizedCatalogChange} from "./controlled-paper-publication";
import {publishPaperMatches} from "./paper-catalog-access";
import type {PaperRecord} from "../src/domain/paper-record";

const entry=(name:string,tag:string):PaperRecord=>{
  const dsKey="doi:10.1234/"+name;
  return {id:"earthnano:"+tag.repeat(64),dsKey,papers:1,paperTitle:"Report "+name,studyContext:"",points:[[110,31]],
    need:{name,product:"Published "+tag,type:"Example",detail:"Public title "+name,status:"",source:"文献资料",datasetId:dsKey,
      profile:{role:"data",spatial:"coverage",coverage:"Test",access:"",limitation:""},
      tabs:[{kind:"table",label:"论文用法（本页）",rows:[["Paper","","","","paper-"+tag,"usage-"+tag]]}]}};
};

test("published-only lookup preserves the clock, current records, version and grants, and evicts on metadata changes",async t=>{
  const flag="ONEEARTH_DISCOVERY_PUBLISHED_ONLY", saved=process.env[flag];
  const pg=new PGlite();
  t.after(async()=>{if(saved===undefined)delete process.env[flag];else process.env[flag]=saved;await pg.close();});
  let transfers=0,simulatedFailure=false;
  const query=async(text:string,args?:unknown[])=>{
    if(text.includes("SELECT p.*,") && text.includes("FROM paper_catalog_head"))transfers++;
    if(text.includes("p.xmin::text")&&simulatedFailure)throw Error("Cannot confirm current DB tuple");
    if(text.includes("CREATE TABLE")&&!args){await pg.exec(text);return {rows:[],rowCount:0};}
    const result=await pg.query(text,args);
    return {rows:result.rows,rowCount:result.affectedRows||result.rows.length};
  };
  const db={query,release(){}};
  const pool={query,connect:async()=>db} as unknown as Pool;
  const catalog=await postgresPaperCatalog(pool);
  const start=await catalog.initializeEmpty();
  const a=entry("a","a"),b=entry("b","b"),unknown=entry("x","e"),other=entry("a","c");
  const {head}=await publishAuthorizedCatalogChange(pool,{expectedHead:{revision:start.revision,generation:start.generation},
    additions:[a,b],sourceVersion:"sample-source",authorizationRevision:"approval-1"});
  const state=async()=>(await pg.query("SELECT clock,generation_token,revision_token,version_count,published_count FROM paper_catalog_head")).rows;
  const initial=await state();
  process.env[flag]="1";
  const stamp=await catalog.beginLookup("10.1234/a");
  const signal=new AbortController().signal;
  assert.deepEqual(await catalog.matchPublishedKeys([b.dsKey,a.dsKey,a.dsKey,unknown.dsKey],signal),[b,a]);
  assert.deepEqual(await catalog.publishLookup([other,unknown],stamp,signal),[]);
  const results=await publishPaperMatches(catalog,{records:[other,unknown],incomplete:[],tools:[]},stamp,signal);
  assert.equal(results.length,1);
  assert.equal(results[0].id,a.id);
  assert.equal(results[0].need.product,a.need.product);
  assert.deepEqual((await catalog.getPublished([a.id])).records,[a]);
  assert.equal((await catalog.projectionHead()).revision,head.revision);
  assert.equal((await catalog.projectionPage(head.generation,"",1)).operation,"page");
  assert.equal((await catalog.page("",1)).records.length,1);
  assert.equal((await catalog.status()).total,2);
  assert.deepEqual(await state(),initial);
  assert.equal(transfers,1,"one full transfer across all readers");
  await assert.rejects(catalog.matchPublishedKeys([a.dsKey],AbortSignal.abort()),{name:"AbortError"});
  simulatedFailure=true;
  await assert.rejects(catalog.matchPublishedKeys([a.dsKey]),/Cannot confirm/);
  simulatedFailure=false;

  // Deliberately corrupt the authorization contents without changing either
  // application generation field. Reading from cache here would over-authorize.
  const before=(await pg.query<{catalog:unknown}>("SELECT catalog FROM paper_catalog_head")).rows[0].catalog;
  await pg.query("UPDATE paper_catalog_head SET catalog=jsonb_set(catalog,'{controlledPublication,records,0,id}',to_jsonb('bad-id'::text))");
  await assert.rejects(catalog.matchPublishedKeys([a.dsKey,b.dsKey]),/授权/);
  await pg.query("UPDATE paper_catalog_head SET catalog=$1::jsonb",[JSON.stringify(before)]);
  assert.deepEqual(await catalog.matchPublishedKeys([a.dsKey]),[a]);
  assert.equal(transfers,3);
  const {head:revoked}=await publishAuthorizedCatalogChange(pool,{
    expectedHead:{revision:head.revision,generation:head.generation},
    revocations:[{dsKey:a.dsKey,expectedId:a.id}],sourceVersion:"sample-source",authorizationRevision:"approval-2"});
  await assert.rejects(catalog.beginLookup("10.1234/a"),/许可/);
  assert.deepEqual(await catalog.matchPublishedKeys([a.dsKey,b.dsKey]),[b]);
  assert.deepEqual((await catalog.getPublished([a.id])).records,[]);
  assert.equal((await catalog.projectionHead()).revision,revoked.revision);
  const prior=await state();
  delete process.env[flag];
  const normal=await catalog.beginLookup();
  assert.deepEqual(await catalog.publishLookup([unknown],normal,signal),[unknown.id]);
  assert.notDeepEqual(await state(),prior);
});
