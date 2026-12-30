import test from "node:test";
import assert from "node:assert/strict";
import {batchPrompt,parseBatch,runTranslationJobs,glmZhRevision,TranslationProviderUnavailable} from "./translation-engine";
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import type {Pool} from "pg";
import {migrateTranslations,enqueueTranslations,readTranslations} from "./translation-store";
import {sourceOf,publicCardSources} from "./translation-directory";
import {studyRequest} from "./discovery-materials-contract";

const row=sourceOf("question","How did GNSS velocities change during 2005–2019?");
const valid={index:0,shortZh:"GNSS 速度如何变化？",fullZh:"2005–2019 年间 GNSS 速度如何变化？"};
test("strict translation binding rejects dropped dates, shuffled rows and extra outputs",()=>{
 const reply=(...items:unknown[])=>JSON.stringify({items});
 const good=parseBatch(reply(valid),[row]);
 assert.deepEqual(good[0].issues,[]);assert.equal(good[0].row.status,"machine");
 assert.throws(()=>parseBatch(reply({...valid,index:1}),[row]));
 assert.throws(()=>parseBatch(reply(valid,valid),[row]));
 assert.ok(parseBatch(reply({...valid,fullZh:"GNSS 速度如何变化？"}),[row])[0].issues.some(x=>x.includes("2019")));
 assert.ok(!batchPrompt([row]).includes(row.hash));
});
test("public card queue includes only approved display fields and deduplicates them",()=>{
 const use={id:"internal",doi:"private",title:"ABC product",paper:"Dataset in use",usage:"Temperature from station",variables:"raw secret",cell:"protected"};
 const rows=publicCardSources([{key:"key",original:"question",title:"问题",topic:"主题",total:3,uses:[use,use,{...use,title:"https://private.example",usage:"a@local.site"}]}]);
 assert.deepEqual(rows.map(r=>r.kind),["dataset","paper","usage"]);
 assert.doesNotMatch(JSON.stringify(rows),/internal|private|raw secret|protected|local.site/);
});
test("translation requests contain a published key, never a browser supplied original",()=>{
 const query={mode:"translate",expectedHead:{revision:"v",generation:"g"},operation:"study-index",view:"question-index",key:row.hash,offset:0};
 assert.ok(studyRequest(query));
 assert.ok(!studyRequest({...query,original:row.original}));
 assert.ok(!studyRequest({...query,key:row.original}));
 assert.ok(!studyRequest({...query,mode:"match",key:"\nmessage"}));
});

test("GLM translates only validated public text, refunds interrupted requests and stores the actual model revision",async t=>{
 const pg=new PGlite();
 t.after(()=>pg.close());
 const pool=pg as unknown as Pool;
 await migrateTranslations(pool);
 const {head}=JSON.parse(readFileSync(new URL("./study-scope.json",import.meta.url),"utf8"));
 await pg.query("CREATE TABLE paper_catalog_head (generation_token text,revision_token text)");
 await pg.query("INSERT INTO paper_catalog_head VALUES ($1,$2)",[head.generation,head.revision]);
 await enqueueTranslations(pool,[row],1000);
 const env={ONEEARTH_CLAUDE_GLM_DEFAULT:"true",ONEEARTH_DISCOVERY_CHAT_MODEL:JSON.stringify({
   executor:"claude",provider:"native",model:"glm-5.4",modelServiceId:"zhipu"}),
   ZHIPU_API_KEY:"fixture-only-key",ONEEARTH_CLAUDE_BINARY:"fixture-only-path"};
 const reports:Record<string,unknown>[]=[];
 const signal=new AbortController().signal;
 const report=(event:Record<string,unknown>)=>{reports.push(event);};
 const run=(cb:NonNullable<Parameters<typeof runTranslationJobs>[6]>)=>runTranslationJobs(pool,1,signal,report,1000,env,cb);
 await assert.rejects(run(async()=>{throw new Error("fixture-private-response");}),TranslationProviderUnavailable);
 assert.deepEqual((await pg.query("SELECT status,attempt,available_at>now() AS paused FROM translation_jobs")).rows,
   [{status:"queued",attempt:0,paused:true}]);
 await pg.query("UPDATE translation_jobs SET available_at=now()-interval '1 second'");
 let invoked=0;
 const count=await run(async(prompt,abort,{schema})=>{
   invoked++;
   assert.equal(abort,signal);
   assert.match(prompt,/GNSS velocities/);
   assert.doesNotMatch(prompt,/fixture-only|ZHIPU_API_KEY|CLAUDE_BINARY/);
   assert.ok(!prompt.includes(row.hash));
   assert.deepEqual(schema.required,["items"]);
   return {text:JSON.stringify({items:[valid]}),usage:{inputTokens:280,outputTokens:42}};
 });
 assert.equal(invoked,1);
 assert.equal(count,1);
 const [result]=await readTranslations(pool,row.kind,[row.hash]);
 assert.equal(result.revision,glmZhRevision);
 assert.equal(result.fullZh,valid.fullZh);
 assert.equal(reports.at(-1)?.inputTokens,280);
 assert.equal(reports.at(-1)?.outputTokens,42);
 assert.equal(reports.at(-1)?.model,"glm-5.4");
 assert.doesNotMatch(JSON.stringify(reports),/fixture-private|fixture-only/);
});
