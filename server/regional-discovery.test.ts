import assert from "node:assert/strict";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import type {Pool} from "pg";
import {postgresPaperCatalog} from "./postgres-paper-catalog";
import {publishAuthorizedCatalogChange} from "./controlled-paper-publication";
import {publishedPaperLookup} from "./literature-topic-search";
import {paperDocument,regionalPapers,commissionedRegionalTerms} from "./regional-discovery";
import {requiredDataSearch} from "./data-search";
import {searchHaina} from "./haina-search";
import type {Asset} from "../src/domain/datasets";
import type {PaperRecord} from "../src/domain/paper-record";

function entry(tag:string,product:string,context=""):PaperRecord{
 const dsKey="doi:10.1234/"+tag;
 return {id:"earthnano:"+tag.repeat(64),dsKey,papers:1,paperTitle:"Study "+tag,studyContext:context,points:[],
  need:{name:product,product,type:"dataset",detail:"Fixture",status:"",source:"文献资料",datasetId:dsKey,
    profile:{role:"index",spatial:"nonspatial",coverage:"unspecified",access:"unknown",limitation:""},
    tabs:[{kind:"table",label:"论文用法（本页）",rows:[["Study "+tag,"","","","paper-"+tag,"usage-"+tag]]}]}};
}
const plan={name:"",region:["southeastern Tibetan Plateau"],facets:[{need:"地表位移",queries:["GNSS velocity"]}]};
const a=entry("a","GPS velocities in SE Tibet");
const b=entry("b","Global GNSS velocities");
const c=entry("c","Global Positioning System velocities in northeastern Tibet");
const d=entry("d","GNSS velocity","Southeast Greenland. Surface observations in northern Tibet");
const e=entry("e","Temperature measurements in SE Tibet");
const f=entry("f","InSAR deformation rates in southeastern Tibet");

test("direction, instrument, fallback, identity and strict local topic",()=>{
 const docs=[b,c,d,e,f,a].map(v=>paperDocument(v)!);
 const ranked=regionalPapers(plan,docs,10);
 assert.deepEqual(ranked.ids,[a.id,b.id]);
 assert.ok(ranked.notices.some(n=>n.includes("全球产品")));
 assert.equal(regionalPapers(plan,docs,1).truncated,true);
 assert.deepEqual(regionalPapers({...plan,region:["SE Tibet","China"]},[
   paperDocument(entry("7","GNSS velocities in SE China"))!,paperDocument(a)!
 ],5).ids,[a.id]);
 assert.deepEqual(regionalPapers({...plan,facets:[{need:"形变速率",queries:["InSAR velocity"]}]},docs,5).ids,[f.id]);
 assert.deepEqual(regionalPapers({...plan,name:"10.1234/B"},docs,6).ids,[b.id]);
 assert.deepEqual(regionalPapers({...plan,name:"10.1234/b 10.1234/a"},docs,6).ids,[]);
 assert.equal(paperDocument({...a,need:{...a.need,holding:{channelId:"x",channelName:"x",access:"restricted"}}}),undefined);
 assert.equal(paperDocument({...a,catalogSummary:true}),undefined);
});
test("Haina keeps regional instrument hits ahead of global, unrelated place-only hits excluded",()=>{
 const items=[b,e,c,a,f].map(row=>({id:row.id,origins:["haina"],title:row.need.product,description:""}) as Asset);
 assert.deepEqual(searchHaina(["青藏高原东南缘GNSS形变速率"],items).map(item=>item.id),[a.id,b.id]);
 assert.deepEqual(searchHaina(["InSAR形变速率","青藏高原东南缘"],items).map(item=>item.id),[f.id]);
 assert.deepEqual(searchHaina(["temperature"],items).map(item=>item.id),[e.id]);
});
test("authorized regional searches recheck exact published IDs, never write, cancel or amplify revoked rows",async t=>{
 const name="ONEEARTH_DISCOVERY_PUBLISHED_ONLY",saved=process.env[name],pg=new PGlite();
 t.after(async()=>{if(saved===undefined)delete process.env[name];else process.env[name]=saved;await pg.close()});
 const query=async(text:string,args?:unknown[])=>{
  if(text.includes("CREATE TABLE")&&!args){await pg.exec(text);return {rows:[],rowCount:0}}
  const result=await pg.query(text,args);return {rows:result.rows,rowCount:result.affectedRows||result.rows.length};
 };
 const db={query,release(){}},pool={query,connect:async()=>db} as unknown as Pool;
 const catalog=await postgresPaperCatalog(pool);
 const start=await catalog.initializeEmpty();
 const {head}=await publishAuthorizedCatalogChange(pool,{expectedHead:{revision:start.revision,generation:start.generation},
   additions:[a,c],sourceVersion:"fixture",authorizationRevision:"initial"});
 process.env[name]="1";
 const signal=new AbortController().signal;
 const lookup=publishedPaperLookup(catalog,signal,()=>{},()=>{});
 const first=await lookup(plan);
 assert.deepEqual(first.records.map(r=>r.id),[a.id]);
 assert.equal(first.records[0].dsKey,a.dsKey);
 assert.equal(first.records[0].need.tabs[0].rows?.[0][5],"usage-a");
 assert.equal((await catalog.projectionHead()).revision,head.revision);
 await assert.rejects(lookup(plan,{deadline:AbortSignal.abort()}),{name:"AbortError"});
 await publishAuthorizedCatalogChange(pool,{expectedHead:{revision:head.revision,generation:head.generation},
   revocations:[{dsKey:a.dsKey,expectedId:a.id}],sourceVersion:"fixture",authorizationRevision:"withdraw"});
 const second=await lookup(plan);
 assert.deepEqual(second.records,[]);
 assert.ok(second.notices?.some(n=>n.includes("当前授权发布目录")));
 const changed=publishedPaperLookup({...catalog,searchPublished:async()=>({records:[a],truncated:false,notices:[]})},signal,()=>{},()=>{});
 const stale=await changed(plan);
 assert.deepEqual(stale.records,[]);assert.ok(stale.incomplete.length>0);
});

const delegatedRadar="青藏高原东南缘 震间与同震 InSAR 形变观测 断层滑动 离断层弥散变形 数据集";
const delegatedGnss="青藏高原东南缘 现今地壳形变 GNSS 速度场 应变率 公开数据集";
const broad={name:"",region:["Himalaya"],facets:["GPS","LiDAR","Hydrothermal"].map(need=>({need,queries:[need]}))};
async function delegatedRun(query:string,limited=false,down=false) {
 const records=[a,c,e,f,entry("8","LiDAR deformation in SE Tibet","GNSS and InSAR deformation comparisons")];
 const docs=records.map(row=>paperDocument(row)!);
 const entities=records.map(row=>({id:row.id,origins:["haina"],title:row.need.product,description:row.studyContext}) as Asset);
 const result=await requiredDataSearch(query,new AbortController().signal,{
   searchScope:"catalogue",commissionedTerms:commissionedRegionalTerms,
   lockedSourcePolicy:limited?{mode:"restricted",sources:["paper"]}:null,
   stage(){},report(){},
   plan:async()=>JSON.stringify({questionMode:"preserve",dataQuestion:query,dataNeed:null,paper:broad,
     hainaQueries:["GPS","LiDAR","Hydrothermal"],web:[{web:"other",dataset:"other"}]}),
   paper:async draft=>{
     if(down)throw new DOMException("timeout","TimeoutError");
     const selected=regionalPapers(draft,docs,8);
     return {records:selected.ids.map(id=>records.find(row=>row.id===id)!),tools:[],incomplete:[],notices:selected.notices};
   },
   haina:async terms=>{
     assert.equal(limited,false);
     return {assets:searchHaina(terms,entities),total:entities.length,warning:"",endpoint:"",synced:""};
   },
   web:async()=>assert.fail("a catalogue-only task must not run external search"),
 });
 return result;
}
test("commissioned geographic instrument beats model subqueries but retains correct channel state and original identity",async()=>{
 for(const [question,want] of [[delegatedRadar,f],[delegatedGnss,a]] as const){
   const result=await delegatedRun(question);
   assert.deepEqual(result.papers.map(p=>p.id),[want.id]);
   assert.deepEqual(result.haina.map(p=>p.id),[want.id]);
   assert.equal(result.plan.dataQuestion,question);
   assert.equal(result.plan.paper.facets.length,1);
   assert.equal(result.sourceStatus.find(row=>row.source==="网络检索")?.status,"not_requested");
   assert.equal(result.issues.length,0);
 }
 const limited=await delegatedRun(delegatedRadar,true);
 assert.deepEqual(limited.haina,[]);assert.equal(limited.papers.length,1);
 assert.equal(limited.sourceStatus.find(row=>row.source==="海纳专区检索")?.status,"not_requested");
 const partial=await delegatedRun(delegatedGnss,false,true);
 assert.ok(partial.issues.length>0);
 assert.equal(partial.sourceStatus.find(row=>row.source==="文献资料检索")?.status,"failed");
 assert.deepEqual(partial.haina.map(row=>row.id),[a.id]);
});
test("instrument alternatives stay alternatives, unscoped, negated and named DOI questions are preserved",async()=>{
 const both=await delegatedRun("青藏高原东南缘 GNSS 与 InSAR 联合研究形变");
 assert.deepEqual(new Set(both.papers.map(r=>r.id)),new Set([a.id,f.id]));
 assert.deepEqual(new Set(both.haina.map(r=>r.id)),new Set([a.id,f.id]));
 for(const query of ["GPS velocity","青藏高原气象站","青藏高原排除 InSAR","青藏高原 GNSS 10.1234/test","青藏高原 GNSS 与水准联合研究"])
   assert.equal(commissionedRegionalTerms(query),undefined);
});
