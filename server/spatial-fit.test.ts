import assert from "node:assert/strict";
import {test,type TestContext} from "node:test";
import {once} from "node:events";
import express from "express";
import {accessFixture,grant} from "./fixtures/service-grants";
import {coveragePublication} from "./coverage-publication";
import {spatialAccessMappabilityRouter,mappabilityPath} from "./spatial-access-mappability";
import {createAccessSpatialMappabilityClient} from "./access-spatial-client";
import {dataAccessIndex,dataAccessRouter} from "./data-access";
import {loopbackGuard} from "./paper-internal";
import {matchRegisteredSpace} from "./spatial-fit";
import type {PaperMapEntry} from "./paper-projection-contract";
import type {PaperRecord} from "../src/domain/paper-record";
import type {AccessPage} from "../src/domain/data-access";
import type {UtcWindow} from "../src/domain/time-window";
import {paperAsset} from "../src/domain/datasets";
import {rectangle} from "../src/domain/geo-rectangle";
import {cellAt,gridSpec} from "../src/domain/grid-input";
import {assessTimeFit,formatSpaceFit,formatTimeFit,validFitRequest} from "../src/domain/spatial-fit";

const period=(a:number,b:number):UtcWindow=>[Date.UTC(a,0,1),Date.UTC(b,0,1)];
const requested=period(1984,1992);
const point:[number,number]=[92,30], grid=gridSpec("h3",2);
const selection={id:cellAt(point,grid),grid,point};
const fixture={title:"entry",source:"test",type:"point",dsKey:"doi:10.1234/test",
  id:"earthnano:"+"2".repeat(64),points:[point],published:true,publicMap:true as const,
  profile:{role:"data" as const,coverage:"station",spatial:"coverage" as const,years:[1986,1991] as const}};
test("declared UTC windows stay half-open; catalogue and open-ended dates never prove observations",()=>{
  assert.equal(assessTimeFit({catalogueYears:[1980,2000]},requested).status,"unknown");
  assert.equal(assessTimeFit({reportedYears:[1980,null]},requested).status,"unknown");
  assert.equal(assessTimeFit({reportedYears:[1980,1991]}).status,"unspecified");
  const t=assessTimeFit({reportedUtcWindow:period(1992,1993),reportedYears:[1980,1991]},requested);
  assert.deepEqual([t.status,t.gaps,t.intersection],["outside",[requested],[]]);
  assert.equal(assessTimeFit({years:[1984,1991]},requested).status,"inside");
  assert.deepEqual(assessTimeFit({reportedYears:[1980,1984]},requested).intersection,[period(1984,1985)]);
  const published={ranges:[[1990,1990],[1985,1985],[1990,2023]] as const,source:"release"};
  const v=assessTimeFit({publishedYears:published},requested);
  assert.equal(v.status,"partial");
  assert.deepEqual(v.intersection,[period(1985,1986),period(1990,1992)]);
  assert.deepEqual(v.gaps,[period(1984,1985),period(1986,1990)]);
  assert.match(formatTimeFit(v),/1986 至 1989/);
});
test("only explicit published geometries are checked against the selected cell",()=>{
  const item={assetId:fixture.id,datasetId:fixture.dsKey,key:fixture.id};
  const evaluate=(data:PaperMapEntry,allowed=true)=>matchRegisteredSpace(item,{selection,coverageRevision:"e".repeat(64)},
    new Map([[data.dsKey,data]]),allowed?new Map([[data.id,data.dsKey]]):null);
  assert.equal(evaluate(fixture,false).status,"unknown");
  assert.equal(evaluate({...fixture,published:false}).status,"unknown");
  assert.deepEqual(evaluate(fixture),{status:"intersects",basis:"point"});
  assert.deepEqual(evaluate({...fixture,points:[[0,0]]}),{status:"outside",basis:"point"});
  const polygon=rectangle(91.9,29.9,92.1,30.1);
  const box=evaluate({...fixture,points:[],profile:{...fixture.profile,area:polygon,areaBasis:"bounding-box"}});
  assert.deepEqual(box,{status:"intersects",basis:"bounding-box"});
  assert.match(formatSpaceFit(box),/外包框/);
  const global=evaluate({...fixture,profile:{...fixture.profile,extent:"world"}});
  assert.deepEqual(global,{status:"unknown",basis:"world"});
  assert.match(formatSpaceFit(global),/待核/);
  assert.equal(evaluate({...fixture,points:[],profile:{...fixture.profile,spatial:"restricted",area:polygon}}).status,"unknown");
});
async function listen(t:TestContext,app:ReturnType<typeof express>){
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  const address=server.address();assert.ok(address&&typeof address!=="string");
  t.after(()=>{server.closeAllConnections();server.close()});
  return address.port;
}
test("workbench and spatial validate caller, exact selection and revision; failures never masquerade as outside",async t=>{
  const pub=coveragePublication(),head={generation:"fixture",revision:"unit"};
  pub.activate({...head,publishedCount:1,versionCount:1,entries:[fixture]});
  pub.recordVerified(pub.head()!,true);
  const fit={coverageRevision:pub.revision()!,selection,utcWindow:requested};
  assert.ok(validFitRequest(fit));
  const spatial=express();
  spatial.use((_req,res,next)=>{res.set("X-OneEarth-Service","spatial");next()});
  spatial.use("/internal/spatial",loopbackGuard);
  spatial.use(spatialAccessMappabilityRouter(pub));
  const port=await listen(t,spatial),origin="http://127.0.0.1:"+port;
  const credential=grant("mappability",port),rotate=accessFixture("workbench",credential);
  const client=createAccessSpatialMappabilityClient({origin,negativeCache:false,fetchImpl:async(url,init)=>{
    process.env.ONEEARTH_ROLE="spatial";
    try{return await fetch(url,init)}finally{process.env.ONEEARTH_ROLE="workbench"}
  }});
  const post=(url:string,body:unknown)=>fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  assert.equal((await post(origin+mappabilityPath,{items:[],fit})).status,403);
  const record:PaperRecord={id:fixture.id,dsKey:fixture.dsKey,points:[point],paperTitle:"entry",papers:1,studyContext:"",
    need:{name:"entry",product:"entry",source:"文献资料",type:"data",status:"ready",detail:"verified",tabs:[],
      profile:{...fixture.profile,access:"public",limitation:"registered only"}}};
  const index=dataAccessIndex(":memory:",id=>id===record.id?record:undefined);
  t.after(()=>index.close());
  const status={paper:{state:"ready" as const,revision:head.revision},haina:{state:"unavailable" as const}};
  index.replace([paperAsset(record)],[],status);
  const api=express();
  api.use("/api/data-access",express.json(),dataAccessRouter(index,()=>{},undefined,()=>status,client));
  const endpoint="http://127.0.0.1:"+await listen(t,api)+"/api/data-access/search";
  const q={section:"clues",source:"paper",type:"",query:"entry",page:0,limit:1};
  async function row(condition?:unknown){
    const response=await post(endpoint,{...q,fit:condition});
    assert.equal(response.status,200);
    const page:AccessPage=await response.json();assert.equal(page.rows.length,1);return page.rows[0];
  }
  assert.equal((await row()).fit,undefined);
  const checked=await row(fit);
  assert.deepEqual(checked.fit?.space,{status:"intersects",basis:"point"});
  assert.deepEqual(checked.fit?.time.gaps,[period(1984,1986)]);
  assert.equal((await row({...fit,coverageRevision:"1".repeat(64)})).fit?.space.status,"expired");
  assert.equal((await post(endpoint,{...q,fit:{...fit,selection:{...selection,point:[0,0]}}})).status,400);
  assert.equal((await post(endpoint,{...q,fit:{...fit,geometry:{}}})).status,400);
  rotate([{...credential,resources:["other"]}]);
  assert.equal((await row(fit)).fit?.space.status,"unavailable");
});
