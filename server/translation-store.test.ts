import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import test,{type TestContext} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import type {Pool} from "pg";
import {migrateTranslations,saveTranslations,readTranslations,enqueueTranslations,
  claimTranslations,deferTranslations,finishTranslation,type Source,type Translation} from "./translation-store";

const digest=(s:string)=>createHash("sha256").update(s.trim()).digest("hex");
const item=(original:string,kind:Source["kind"]="question"):Source=>({kind,original,hash:digest(original)});
const translated=(s:Source,status:Translation["status"]="machine",shortZh="短题",fullZh="完整译文"):Translation=>
  ({...s,status,shortZh,fullZh,revision:status+"-v1"});

async function setup(t:TestContext) {
  const pg=new PGlite();
  t.after(()=>pg.close());
  const db=pg as unknown as Pick<Pool,"query">;
  await migrateTranslations(db);
  const read=(s:Source)=>readTranslations(db,s.kind,[s.hash]);
  const expire=()=>pg.query("UPDATE translation_jobs SET lease_until=now()-interval '1 second' WHERE status='leased'");
  const retry=()=>pg.query("UPDATE translation_jobs SET available_at=now()-interval '1 second' WHERE status='queued'");
  return {db,pg,read,expire,retry};
}

test("migration reruns, exact trimmed SHA-256 and kind isolation, terminology and batch rejection",async t=>{
  const {pg,db,read}=await setup(t);
  const a=item("  Snow Δ ❄\n"),b=item("Snow Δ ❄","dataset");
  await saveTranslations(db,[translated(a),translated(b,"reviewed","资料")]);
  await migrateTranslations(db);
  assert.deepEqual(await read(a),[translated(item(a.original.trim()))]);
  assert.deepEqual(await read(b),[translated(b,"reviewed","资料")]);
  assert.deepEqual(await readTranslations(db,"paper",[a.hash]),[]);
  assert.deepEqual(await readTranslations(db,a.kind,[a.hash.slice(0,16)]),[]);
  const c=item("unwritten");
  for(const bad of [{...a,hash:a.hash.slice(0,16)},{...a,hash:a.hash.slice(0,16)+"0".repeat(48)},
    {...a,original:"changed"},item("   ")]){
    await assert.rejects(saveTranslations(db,[translated(c),translated(bad)]));
    await assert.rejects(enqueueTranslations(db,[c,bad],1));
  }
  assert.deepEqual(await read(c),[]);
  assert.deepEqual(await claimTranslations(db,2,30),[]);
  await assert.rejects(pg.query("UPDATE content_translations SET original='altered'"));
  await assert.rejects(pg.query("UPDATE content_translations SET lang='en'"));
  await pg.query("INSERT INTO scientific_terminology(source_term,zh_term,version) VALUES ('snow','雪','1')");
  await assert.rejects(pg.query("INSERT INTO scientific_terminology(source_term,zh_term,version) VALUES ('snow','雪','1')"));
  assert.deepEqual(await readTranslations(db,"question",[]),[]);
});

test("seed short survives subsequent machine versions and batch ordering, reviewed wins",async t=>{
  const {db,read}=await setup(t);
  const q=item("why?");
  const seed=translated(q,"seed","人工短题","");
  const machine=translated(q);
  await saveTranslations(db,[seed]);
  assert.deepEqual(await read(q),[seed]);
  await saveTranslations(db,[machine]);
  assert.deepEqual(await read(q),[{...machine,shortZh:seed.shortZh}]);
  const newer={...machine,fullZh:"新版全文",revision:"v2"};
  await saveTranslations(db,[newer]);
  assert.deepEqual(await read(q),[{...newer,shortZh:seed.shortZh}]);
  const reviewed=translated(q,"reviewed","终审","终审全文");
  await saveTranslations(db,[reviewed]);
  await saveTranslations(db,[seed,machine]);
  assert.deepEqual(await read(q),[reviewed]);
  for(const [i,pair] of [[seed,machine],[machine,seed],[machine,seed,reviewed]].entries()){
    const s=item("batch"+i);
    await saveTranslations(db,pair.map(r=>({...r,...s})));
    assert.deepEqual(await read(s),[{...(i===2?reviewed:{...machine,shortZh:seed.shortZh}),...s}]);
  }
  const late=item("later seed");
  await saveTranslations(db,[{...machine,...late}]);
  await saveTranslations(db,[{...seed,...late}]);
  assert.deepEqual(await read(late),[{...machine,...late,shortZh:seed.shortZh}]);
});

test("one 20,000-hash read returns only translated entries, without duplicates",async t=>{
  const {db}=await setup(t);
  const rows=Array.from({length:20000},(_,i)=>translated(item("row-"+i,"usage")));
  await saveTranslations(db,rows);
  const result=await readTranslations(db,"usage",rows.map(r=>r.hash));
  assert.equal(result.length,20000);
  const index=new Map(result.map(r=>[r.hash,r.original]));
  for (const r of rows) assert.equal(index.get(r.hash),r.original);
  assert.deepEqual(await readTranslations(db,"usage",[rows[0].hash,rows[0].hash,digest("missing")]),[rows[0]]);
});

test("priority promotion, skip full, concurrent claims and atomic completion of a seeded job",async t=>{
  const {db,pg,read}=await setup(t);
  const a=item("a"),b=item("b","dataset"),c=item("c","paper"),d=item("d","usage");
  await saveTranslations(db,[translated(a,"seed","保留",""),translated(d)]);
  assert.equal(await enqueueTranslations(db,[a,a,b,c,d],1),3);
  assert.equal(await enqueueTranslations(db,[a,b],0),0);
  assert.equal(await enqueueTranslations(db,[a],9),1);
  assert.equal(await enqueueTranslations(db,[b],5),1);
  const [first]=await claimTranslations(db,1,60);
  assert.equal(first.hash,a.hash);assert.equal(first.attempt,1);
  const results=(await Promise.all([claimTranslations(db,1,60),claimTranslations(db,2,60)])).flat();
  assert.deepEqual(new Set(results.map(r=>r.hash)),new Set([b.hash,c.hash]));
  assert.equal(new Set([first,...results].map(r=>r.lease)).size,3);
  assert.deepEqual(await claimTranslations(db,20,60),[]);
  for (const change of [{lease:"other"},{kind:"paper" as const},{original:"bad"},{attempt:2}]){
    assert.equal(await finishTranslation(db,{...first,...change},translated(a)),false);
  }
  assert.equal(await finishTranslation(db,first,translated(b)),false);
  assert.equal(await finishTranslation(db,first,{...translated(a),original:"changed"}),false);
  await pg.query("ALTER TABLE content_translations ADD CONSTRAINT reject_body CHECK (full_zh<>'reject')");
  await assert.rejects(finishTranslation(db,first,translated(a,"machine","改","reject")));
  assert.equal((await read(a))[0].fullZh,"");
  assert.equal(await finishTranslation(db,first,translated(a)),true);
  assert.equal(await finishTranslation(db,first,null),false);
  assert.deepEqual(await read(a),[translated(a,"machine","保留")]);
  assert.equal(await enqueueTranslations(db,[a],100),0);
  const later=results[0];
  const review=translated(item(later.original,later.kind),"reviewed");
  await saveTranslations(db,[review]);
  assert.equal(await finishTranslation(db,later,translated(item(later.original,later.kind))),false);
  assert.deepEqual(await read(later),[review]);
});

test("failure backoff cannot be bypassed by promotion, third failure is terminal",async t=>{
  const {db,pg,retry,read}=await setup(t);
  const s=item("backoff");
  await enqueueTranslations(db,[s],0);
  for(let i=1;i<=3;i++){
    const [job]=await claimTranslations(db,1,60);
    assert.equal(job.attempt,i);
    assert.equal(await finishTranslation(db,job,null),true);
    assert.equal(await enqueueTranslations(db,[s],i),i===3?0:1);
    assert.deepEqual(await claimTranslations(db,1,60),[]);
    await retry();
  }
  assert.deepEqual((await pg.query("SELECT status,attempt,lease,lease_until FROM translation_jobs")).rows,
    [{status:"failed",attempt:3,lease:null,lease_until:null}]);
  assert.deepEqual(await read(s),[]);
});

test("expired leases reject writes, recycle with a fresh token, and stop after three claims",async t=>{
  const {db,pg,expire,read}=await setup(t);
  const s=item("expires");
  await enqueueTranslations(db,[s],0);
  const leases=new Set<string>();
  for(let i=1;i<=3;i++){
    const [job]=await claimTranslations(db,1,60);
    assert.equal(job.attempt,i);leases.add(job.lease);
    await expire();
    assert.equal(await finishTranslation(db,job,translated(s)),false);
    assert.equal(await finishTranslation(db,job,null),false);
  }
  assert.equal(leases.size,3);
  assert.deepEqual(await claimTranslations(db,1,60),[]);
  assert.equal(await enqueueTranslations(db,[s],100),0);
  assert.deepEqual((await pg.query("SELECT status FROM translation_jobs")).rows,[{status:"failed"}]);
  assert.deepEqual(await read(s),[]);
});

test("provider outages back off without charging attempts or touching stale leases and reviewed translations",async t=>{
 const {db,pg,read,expire,retry}=await setup(t);
 const a=item("Earthquake deformation"),b=item("Regional rainfall");
 await enqueueTranslations(db,[a,b],100);
 const stale=await claimTranslations(db,2,120);
 await expire();
 const jobs=await claimTranslations(db,2,120);
 assert.equal(await deferTranslations(db,stale,300),0);
 const published=translated(b,"reviewed");
 await saveTranslations(db,[published]);
 assert.equal(await deferTranslations(db,jobs,300),1);
 assert.deepEqual(await read(b),[published]);
 assert.deepEqual(await claimTranslations(db,2,120),[]);
 assert.deepEqual((await pg.query("SELECT status,attempt,lease FROM translation_jobs WHERE status='queued'")).rows,
   [{status:"queued",attempt:1,lease:null}]);
 await retry();
 const [next]=await claimTranslations(db,2,120);
 assert.equal(next.attempt,2);
 assert.equal(await deferTranslations(db,jobs,300),0);
 assert.equal(await finishTranslation(db,next,translated(a)),true);
});
