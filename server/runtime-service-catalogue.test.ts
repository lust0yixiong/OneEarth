import assert from "node:assert/strict";
import test from "node:test";
import {DatabaseSync} from "node:sqlite";
import {once} from "node:events";
import {mkdtemp,rm,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID,createHash} from "node:crypto";
import express from "express";
import {runtimeRequest} from "./runtime-request";
import {runtimeWorkbenchQueries} from "./runtime-workbench-queries";
import {dataAccessIndex} from "./data-access";
import {assetById,registerPapers} from "../src/domain/datasets";
import {datasetScope} from "../src/domain/question-scope";
import {bindCurrentRuntimeDatasets,bindRuntimeDatasets} from "./runtime-dataset-input";
import {bindPaperUse} from "./runtime-paper-publication";
import {type PaperRecord} from "../src/domain/paper-record";
import {agUiWorkbench} from "./ag-ui-workbench";

const paper=(tag:string):PaperRecord=>({id:"earthnano:"+tag.repeat(64),dsKey:"doi:10.1234/service",papers:1,paperTitle:"unit",studyContext:"",points:[],
 need:{name:"unit",product:"service "+tag,type:"unit",detail:"published",source:"文献资料",status:"published",
  profile:{role:"data",spatial:"nonspatial",coverage:"none",access:"unit",limitation:"unit"},
  tabs:[{kind:"table",label:"论文用法（本页）",rows:[["","","","","p","d"]]}]}});
const unavailable=async()=>{throw Error("unit offline");};
const observations={router:express.Router(),version:()=>"none",latest:()=>({records:[]}),catalogRecords:()=>[],status:()=>({configured:0,sources:[]})} as unknown as Parameters<typeof runtimeWorkbenchQueries>[3];

test("legacy mixed storage and global registration cannot seed a cold service index, refresh, or a restart",async t=>{
 const state=await mkdtemp(join(tmpdir(),"oe-projection-")),file=join(state,"data-access-spatial.sqlite");
 const prior=dataAccessIndex(file),local=assetById.get("Q01-0")!;
 prior.replace([local],[],{paper:{state:"ready",revision:"old"},haina:{state:"unavailable"}});prior.close();
 const digest=async()=>createHash("sha256").update(await readFile(file)).digest("hex");
 const before=await digest();
 const first=paper("a"),foreign=paper("b");
 registerPapers([foreign],false);
 const real=async()=>({records:[first],total:1,nextCursor:null,cached:true,catalog:{revision:"service",complete:false,source:"unit",sourceTotal:null,updatedAt:null,filteredOut:0}});
 let release!:()=>void;
 const gate=new Promise<void>(done=>{release=done;});
 const delayed=async()=>{await gate;return unavailable();};
 let queries=runtimeWorkbenchQueries(state,delayed,unavailable,observations);
 function counts(){
  const db=new DatabaseSync(join(state,"data-access-service-v21.sqlite"),{readOnly:true});
  try{
   return [db.prepare("SELECT count(*) n FROM access_records").get()?.n,
    db.prepare("SELECT count(*) n FROM access_fts").get()?.n,
    db.prepare("SELECT count(*) n FROM access_records WHERE origins LIKE '%public%'").get()?.n];
  }finally{db.close();}
 }
 assert.deepEqual(counts(),[0,0,0],"no seed before refresh");
 release();
 const app=express();app.use(runtimeRequest,(req,res,next)=>queries.router(req,res,next));
 const http=app.listen(0,"127.0.0.1");await once(http,"listening");
 t.after(async()=>{http.closeAllConnections();http.close();queries.close();await rm(state,{recursive:true,force:true});});
 const addr=http.address();assert.ok(addr&&typeof addr!=="string");const base="http://127.0.0.1:"+addr.port;
 const requests=new Set<string>();
 async function read(url:string,init?:RequestInit){
  const supplied=randomUUID();
  const response=await fetch(url,{...init,headers:{"Content-Type":"application/json","X-OneEarth-Request-Id":supplied}});
  const id=response.headers.get("X-OneEarth-Request-Id");
  assert.ok(id&&id!==supplied&&!requests.has(id));requests.add(id);
  return response;
 }
 const search=(source:string,query="")=>read(base+"/api/data-access/search",{method:"POST",
  body:JSON.stringify({section:"clues",source,query,type:"",page:0,limit:24})});
 for(const source of ["","public","haina","paper"])assert.equal((await search(source)).status,503);
 assert.equal((await read(base+"/api/catalog")).status,503);
 assert.equal((await read(base+"/api/data-access/search",{method:"POST",body:"{"})).status,400);
 assert.equal((await read(base+"/api/data-access/search",{method:"POST",body:JSON.stringify({source:"public",section:"clues",page:0,query:"",type:"",limit:24,ids:[local.id]})})).status,503);
 assert.deepEqual(counts(),[0,0,0],"no seed after failed refresh");
 queries.close();queries=runtimeWorkbenchQueries(state,real,unavailable,observations);
 const current=await (await search("paper","service")).json();
 assert.deepEqual(current.rows.map((r:any)=>r.asset.id),[first.id]);
 assert.deepEqual(counts(),[1,1,0],"only the confirmed release and its search document");
 const catalog=await(await read(base+"/api/catalog")).json();
 assert.deepEqual(catalog.resources.map((r:any)=>r.id),[first.id]);
 assert.equal(catalog.caseCatalogue.state,"unavailable");assert.equal(catalog.caseCatalogue.total,null);
 assert.ok(!JSON.stringify(catalog).includes(foreign.id));
 assert.equal((await search("public")).status,503);
 queries.close();queries=runtimeWorkbenchQueries(state,unavailable,unavailable,observations);
 assert.equal((await search("paper","service")).status,503);
 assert.equal((await read(base+"/api/catalog")).status,503);
 const stale=await(await search("paper")).json();
 assert.equal(stale.catalogues.paper.state,"stale");assert.deepEqual(stale.rows.map((r:any)=>r.asset.id),[first.id]);
 assert.deepEqual(counts(),[1,1,0],"reopening the store does not import old mixed assets");
 assert.equal(await digest(),before);
});

test("legacy metadata remains readable but a local item cannot enter an explicit batch, AG-UI or a resumed executor",async t=>{
 const item=datasetScope(assetById.get("Q01-0")!);assert.equal(item.kind,"dataset");
 const [legacy]=await bindRuntimeDatasets([item]);assert.equal(legacy.origin,"published-local");
 const denied={code:"EXECUTOR_DATASET_AUTHORITY_UNCONFIRMED"};
 await assert.rejects(bindCurrentRuntimeDatasets([{...item,id:paper("a").id},item],{readPapers:async()=>assert.fail("mixed batch was dispatched")}),denied);
 await assert.rejects(bindPaperUse({researchRevision:0,materials:[],selectedContext:{datasets:[legacy]}},AbortSignal.timeout(1000)),denied);
 const app=express();app.use(express.json());
 const chat=await agUiWorkbench(app,{get:async()=>undefined,chat:{acquire:async()=>{},agUiPending:async()=>undefined,
  checkAgUiWorkspace:async()=>[]}} as any,async()=>assert.fail("must not enter executor preparation"));
 const http=app.listen(0,"127.0.0.1");await once(http,"listening");
 t.after(async()=>{http.closeAllConnections();http.close();await chat.close();});
 const addr=http.address();assert.ok(addr&&typeof addr!=="string");
 const reply=await fetch("http://127.0.0.1:"+addr.port+"/api/ag-ui",{method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},
  body:JSON.stringify({runId:randomUUID(),threadId:randomUUID(),protocolVersion:"1.0",messages:[{id:randomUUID(),role:"user",content:"unit"}],
   state:{},tools:[],context:[],forwardedProps:{oneearth:{version:1,submission:{context:{attachedScope:[item]},config:{executor:"codex",model:"unit"}}}}})});
 assert.equal(reply.status,422);assert.equal((await reply.json()).code,denied.code);
});
