import {test} from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {once} from "node:events";
import type {AddressInfo} from "node:net";
import {dataAccessIndex,dataAccessRouter} from "./data-access";
import {paperAsset} from "../src/domain/datasets";
import type {AccessQuery,AccessPage} from "../src/domain/data-access";
import type {PaperRecord} from "../src/domain/paper-record";

const key="doi:10.1234/x1";
function record(tag:string,title:string,description:string,dsKey="doi:10.1234/"+tag):PaperRecord{
 return {id:"earthnano:"+tag.repeat(64),dsKey,papers:1,paperTitle:"Fixture",studyContext:"",points:[],
  need:{product:title,name:title,source:"文献资料",type:"Observation",datasetId:dsKey,status:"index",detail:description,
   tabs:[{kind:"table",label:"论文用法（本页）",rows:[["Fixture","","","","p","dataset"]]}],
   profile:{role:"index",spatial:"nonspatial",coverage:"unknown",access:"",limitation:""}}};
}
const exact=record("a","GPS velocities in SE Tibet","",key);
const synonym=record("b","A regional GNSS velocity field","Southeastern Tibetan Plateau");
const other=record("c","GNSS velocities in northeastern Tibet","Other areas");
const unrelated=record("d","InSAR deformation rates in southeast Tibet","Radar");
const global=record("e","Global GPS velocities","A global product");
const alias=record("f","A GPS velocities in SE Tibet companion","An atlas");
const records=[global,other,synonym,unrelated,alias,exact];
const assets=records.map(paperAsset);
const query:AccessQuery={section:"clues",source:"",type:"",page:0,limit:1,query:"青藏高原东南缘 GNSS 形变速率"};

test("regional access ranks a matching product first and retains literal identifier and title priorities",()=>{
 const index=dataAccessIndex(":memory:",id=>records.find(row=>row.id===id));
 try{
  index.replace(assets);
  for(const text of [query.query,"青藏高原东南缘GNSS形变速率","GNSS velocity southeastern Tibetan Plateau","SE Tibet GNSS","GPS velocities in SE Tibet"]){
    const page=index.search({...query,query:text,limit:10});
    assert.equal(page.total,4,text);
    assert.equal(page.counts.clues,4);
    assert.equal(page.rows.at(-1)?.asset.id,global.id);
    if(text===exact.need.product)assert.equal(page.rows[0].asset.id,exact.id);
    assert.ok([exact.id,alias.id].includes(page.rows[0].asset.id));
    assert.ok(page.rows.every(row=>row.asset.id!==other.id&&row.asset.id!==unrelated.id));
  }
  for(const text of [key,"10.1234/X1","https://doi.org/10.1234/x1"]){
    const page=index.search({...query,query:text});
    assert.equal(page.total,1);assert.equal(page.rows[0].asset.id,exact.id);
  }
  assert.equal(index.search({...query,query:query.query+" nonmatching-provider"}).total,0);
  assert.equal(index.search({...query,source:"haina"}).total,0);
  assert.equal(index.search({...query,type:"unknown"}).total,0);
  assert.equal(index.search({...query,query:"青藏高原东南缘 InSAR 形变速率"}).rows[0]?.asset.id,unrelated.id);
 }finally{index.close()}
});

test("HTTP pages, count, comparison/highlight domain and map eligibility use the same authorized rows and fresh revision",async t=>{
 const index=dataAccessIndex(":memory:",id=>records.find(row=>row.id===id));
 index.replace(assets);
 const app=express();app.use(express.json());app.use(dataAccessRouter(index,()=>{}));
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 t.after(()=>{server.closeAllConnections();server.close();index.close()});
 async function post(q:AccessQuery):Promise<AccessPage>{
   const res=await fetch("http://127.0.0.1:"+(server.address() as AddressInfo).port+"/search",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(q)});
   assert.equal(res.status,200);return res.json();
 }
 const first=await post(query);
 assert.equal(first.pages,4);
 const pages=await Promise.all(Array.from({length:first.pages},(_,i)=>post({...query,page:i})));
 const ids=pages.flatMap(page=>page.rows.flatMap(row=>row.ids)).sort();
 assert.equal(new Set(ids).size,4);
 assert.deepEqual(index.highlightDomain(query,"paper")?.map(row=>row.assetId).sort(),ids);
 assert.deepEqual(index.mappabilityCandidates(query).map(row=>row.assetId).sort(),ids);
 const scoped={...query,ids:[exact.id,other.id],savedIds:[exact.id]};
 assert.equal((await post(scoped)).total,1);
 assert.deepEqual(index.highlightDomain(scoped,"paper")?.map(r=>r.assetId),[exact.id]);
 const mapped={mappableIds:new Set([synonym.id])};
 assert.equal(index.search({...query,capability:"map"},mapped).total,1);
 assert.deepEqual(index.highlightDomain({...query,capability:"map"},"paper",mapped)?.map(r=>r.assetId),[synonym.id]);
 index.replace([paperAsset(other)]);
 assert.equal((await post(query)).total,0);
 assert.deepEqual(index.highlightDomain(query,"paper"),[]);
 assert.deepEqual(index.mappabilityCandidates(query),[]);
});
