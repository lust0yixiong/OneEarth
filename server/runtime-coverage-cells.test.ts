import assert from "node:assert/strict";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import test,{type TestContext} from "node:test";
import express from "express";
import {gridSpec,cellAt,emptyFilters} from "../src/domain/spatial";
import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {runtimeCoverageCells} from "./runtime-coverage-cells";
import {runtimeRequest} from "./runtime-request";

async function listen(t:TestContext,app:express.Express){
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 t.after(()=>{server.closeAllConnections();server.close();});
 const address=server.address();assert.ok(address&&typeof address!=="string");
 return "http://127.0.0.1:"+address.port;
}
const grid=gridSpec("h3",3),point:[number,number]=[25,15],cell=cellAt(point,grid);
const revision="a".repeat(64),head={generation:"g0",revision:"r0"},doi="10.9999/unit",id="earthnano:"+"e".repeat(64);
const product={id:randomUUID(),revision,grid,cells:[cell],includeProducts:true,includeReferences:true,requireSelection:true};
const request={...product,includeDatasetDois:true,doiHead:head};
const scope={selection:{id:cell,grid,point},caseId:null,filters:emptyFilters(),metric:"products",layer:"all",candidateCount:null,candidateIdentity:null};
const reply={revision,scope,watermark:coverageWatermarkFixture(revision),cells:[[cell,7]],ready:[cell],pending:0,
 members:[[cell,["product"]]],references:[[cell,[["product",["private-unit"]]]]],sourceIds:[[cell,["private-unit"]]],
 datasetDois:{head,cells:[[cell,1]],members:[[cell,[doi]]],references:[[cell,[[doi,[id]]]]]}};
async function setup(t:TestContext,configured=true){
 const token=randomBytes(32).toString("hex"),spatial=express(),workbench=express();
 const state={body:reply as unknown,status:200,count:0,trace:"",account:false};
 spatial.use(express.json());
 spatial.post("/api/coverage/cells",(req,res)=>{
  state.count++;state.trace=req.get("X-OneEarth-Request-Id")!;
  assert.ok(state.trace&&state.trace!=="external");
  for(const name of ["origin","cookie","x-forwarded-for","x-oneearth-workspace","sec-fetch-site"])assert.equal(req.get(name),undefined);
  if(req.body.includeDatasetDois||req.body.includeStudyIntensity){
   assert.equal(req.get("authorization")==="Bearer "+token,true);assert.equal(req.get("X-OneEarth-Map-Purpose"),req.body.includeStudyIntensity?"study-center-intensity":"public-map");
   if(req.body.includeDatasetDois)assert.deepEqual(req.body,request);
  }else assert.equal(req.get("authorization"),undefined);
  res.set({"X-OneEarth-Service":"spatial","Cache-Control":"no-store"}).status(state.status).json(state.body);
 });
 workbench.use(runtimeRequest,(_req,res,next)=>{if(state.account)res.locals.accountPrincipal={};next();});
 runtimeCoverageCells(workbench,await listen(t,spatial),configured?token:undefined);
 const origin=await listen(t,workbench);
 return {state,post:(data:unknown=request,extra:Record<string,string>={})=>fetch(origin+"/api/coverage/cells",{
  method:"POST",headers:{"Content-Type":"application/json","X-OneEarth-Request-Id":"external",cookie:"unit=value",...extra},body:JSON.stringify(data)})};
}

test("selected cell keeps product and DOI independent, reissues request identity and strips raw members",async t=>{
 const {state,post}=await setup(t);
 const response=await post();
 assert.equal(response.status,200);assert.equal(response.headers.get("x-oneearth-request-id"),state.trace);
 assert.equal(response.headers.get("cache-control"),"no-store");
 const value=await response.json();assert.deepEqual(value.datasetDois,reply.datasetDois);assert.deepEqual(value.cells,reply.cells);
 assert.equal(value.members,undefined);assert.equal(value.references,undefined);assert.equal(value.sourceIds,undefined);
 assert.ok(!JSON.stringify(value).includes("private-unit"));
 const first=state.trace;
 const {datasetDois,...legacy}=reply;
 state.body=legacy;assert.deepEqual(await(await post(product)).json(),legacy);assert.notEqual(first,state.trace);
 assert.equal((await post()).status,503);
 state.body={...reply,datasetDois:{head,cells:[],members:[[cell,[]]],references:[[cell,[]]]}};
 assert.equal((await post()).status,200);
 state.body={revision,scope,watermark:reply.watermark,cells:[],ready:[],pending:1,datasetDois:{head,cells:[]}};
 assert.equal((await(await post()).json()).pending,1);
});
test("invalid map authority never reaches spatial and account mode still allows the original product request",async t=>{
 const {state,post}=await setup(t);
 for(const extra of [{visible:[]},{visibility:true},{authorization:true},{doiHead:{...head,token:"unit"}},{includeReferences:false},{cells:[cell,cell]}])
  assert.equal((await post({...request,...extra})).status,400);
 for(const name of ["Authorization","X-OneEarth-Map-Purpose","X-OneEarth-Spatial-Map-Token"])
  assert.equal((await post(request,{[name]:"unit"})).status,400);
 state.account=true;assert.equal((await post()).status,503);assert.equal(state.count,0);
 state.body={cells:[]};assert.equal((await post(product)).status,200);
 const other=await setup(t,false);assert.equal((await other.post()).status,503);assert.equal(other.state.count,0);
});
test("old head, stale grid, invalid DOI, missing references or missing capability cannot yield a zero",async t=>{
 const {state,post}=await setup(t);
 for(const invalid of [
  {...reply,watermark:coverageWatermarkFixture(revision,"lagging_history")},{...reply,revision:"b".repeat(64)},
  {...reply,scope:{...scope,selection:{...scope.selection,id:"another"}}},{...reply,pending:1},
  ...[{head:{...head,revision:"r1"}},{members:[[cell,["doi:"+doi]]]},{references:[[cell,[[doi,["foreign"]]]]]},{references:undefined},{cells:[]}]
    .map(change=>({...reply,datasetDois:{...reply.datasetDois,...change}}))]){
   state.body=invalid;
   const res=await post();assert.equal(res.status,503);assert.ok(!JSON.stringify(await res.json()).includes(id));
 }
 for(const status of [409,410,503,403]){state.status=status;assert.equal((await post()).status,status);}
});

test("study intensity is H3 R2 only and no product or DOI response proves a study grant",async t=>{
 const {state,post}=await setup(t);
 const grid=gridSpec("h3",2),cells=[cellAt(point,grid)];
 const study={id:product.id,revision,grid,cells,doiHead:head,includeStudyIntensity:true,year:2026,singleYear:false};
 for(const extra of [{year:1999},{year:2027},{year:2020.5},{singleYear:"false"},{includeProducts:true},
  {includeDatasetDois:true},{visible:[]},{grid:product.grid},{cells:product.cells},{doiHead:null}])
  assert.equal((await post({...study,...extra})).status,400);
 assert.equal(state.count,0);
 for(const status of [200,400,403,410,503]){
  state.status=status;
  const reply=await post(study);
  assert.equal(reply.status,status===200?503:status);
  assert.equal((await reply.json()).studyIntensity,undefined);
 }
 assert.equal(state.count,5);
});
test("only exact fresh study grants with ordered complete rows reach the public response",async t=>{
 const {state,post}=await setup(t);
 const grid=gridSpec("h3",2),cells=[cellAt(point,grid),cellAt([0,0],grid)];
 const study={id:product.id,revision,grid,cells,doiHead:head,includeStudyIntensity:true,year:2026,singleYear:false};
 const grant={purpose:"study-center-intensity",sourceVersion:"release",authorizationRevision:"grant",scopeId:"full",
  complete:true,expiresAt:new Date(Date.now()+60000).toISOString(),relationCount:1,
  relationDigest:createHash("sha256").update("unit").digest("hex")};
 const rows=[[cells[0],0.42,10],[cells[1],0,-1]];
 const data={head,year:study.year,singleYear:false,cells:rows};
 const ok={revision,scope:{...scope,selection:null},watermark:reply.watermark,ready:cells,pending:0,studyIntensity:data};
 state.body={...ok,proof:grant};
 const valid=await post(study);
 assert.equal(valid.status,200);assert.deepEqual(await valid.json(),ok);
 const reject=async(change:object)=>{
  state.body={...ok,proof:grant,...change};
  const response=await post(study);
  assert.equal(response.status,503);assert.equal((await response.json()).proof,undefined);
 };
 for(const change of [{cells:[]},{extra:true},{ready:cells.slice().reverse()},{pending:1},{ready:[cells[0]]},{proof:undefined},
  {scope:{...ok.scope,candidateCount:0}},{scope:{...ok.scope,filters:{...scope.filters,source:"paper"}}},
  {watermark:{...ok.watermark,extra:true}},{watermark:coverageWatermarkFixture(revision,"lagging_history")}])await reject(change);
 for(const change of [{sourceVersion:""},{scopeId:" "},{authorizationRevision:null},{expiresAt:"2000-01-01T00:00:00Z"},
  {expiresAt:"2099-02-30T00:00:00Z"},{expiresAt:"2099-01-01"},{complete:false},{purpose:"public-map"},{relationCount:0},
  {relationCount:1.5},{relationDigest:"bad"},{relationDigest:createHash("sha256").digest("hex")},{evidence:[]}])
  await reject({proof:{...grant,...change}});
 for(const change of [{head:{...head,revision:"other"}},{year:2001},{singleYear:true},{members:[]},{cells:rows.slice().reverse()},
  {cells:rows.slice(0,1)},{cells:[rows[0],rows[0]]},...[[-1,0],[null,1],[0,0],[0.42,11],[0.42001,10],[0.42,10,1]]
   .map(row=>({cells:[[cells[0],...row],rows[1]]}))])await reject({studyIntensity:{...data,...change}});
 state.body={...ok,proof:{...grant,relationCount:0,relationDigest:createHash("sha256").digest("hex")},
  studyIntensity:{...data,cells:cells.map(id=>[id,0,-1])}};
 assert.equal((await post(study)).status,200);
 state.body={...ok,proof:grant,studyIntensity:{...data,year:2025,cells:[[cells[0],0.1+0.2,7],rows[1]]}};
 assert.equal((await post({...study,year:2025})).status,200);
});
