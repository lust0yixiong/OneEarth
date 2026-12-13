import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import {once} from "node:events";
import {dataAccessIndex} from "./data-access";
import {observationArtifactGrants,observationModelMaterials,readObservationArtifact} from "./observation-artifacts";
import {observationAsset,type Asset} from "../src/domain/datasets";
import type {Observation} from "../src/domain/push-observations";
import {createAccountAccess} from "./account-routes";
test("unowned observations are absent from search rows, totals, facets, related records and model/file grants",async()=>{
 const prior=process.env.ONEEARTH_ACCOUNTS_ENABLED;
 const index=dataAccessIndex(":memory:");
 try{
  delete process.env.ONEEARTH_ACCOUNTS_ENABLED;
  const observation:Observation={key:"synthetic-key",id:"synthetic-id",sourceId:"private-source",sourceName:"Private source",test:false,collection:"private",revision:1,
   title:"private-marker",satellite:"synthetic-satellite",observedAt:"2026-12-13T00:00:00Z",receivedAt:"2026-12-13T00:00:01Z",publishedAt:null,
   geometry:{type:"Point",coordinates:[105,25]},measurements:[{variable:"temperature",value:7,unit:"K"}],productUrl:"https://example.invalid/synthetic",file:null};
  const hidden=observationAsset(observation);
  const publicAsset:Asset={...hidden,id:"synthetic-public",origins:["public"],source:"Public",title:"Public dataset",holding:undefined,
   description:"public catalogue metadata",profile:{...hidden.profile!,role:"data",spatial:"coverage",access:"Public"},kind:"dataset",url:"https://example.invalid/public"};
  index.replace([publicAsset],[observation]);
  const query={section:"clues" as const,query:"",source:"",type:"",page:0,limit:30};
  assert.equal(index.search({...query,section:"timely"}).total,1);
  process.env.ONEEARTH_ACCOUNTS_ENABLED="1";
  const page=index.search(query),timely=index.search({...query,section:"timely"});
  assert.ok(page.rows.some(row=>row.asset.id===publicAsset.id));
  assert.equal(timely.total,0);assert.deepEqual(timely.channels,[]);
  assert.equal(index.search({...query,source:"constellation"}).total,0);
  assert.ok(!page.sources.some(source=>source.id==="constellation"));
  assert.ok(!JSON.stringify(page).includes("private-marker"));
  assert.ok(page.rows.every(row=>!row.observation&&row.relatedIds.every(id=>!id.startsWith("constellation:"))));
  const check={purpose:"describe" as const,skill:"oneearth.observation-check@1" as const,artifactId:"synthetic",version:"v1",variable:"temperature"};
  assert.deepEqual(await observationArtifactGrants([check],"/nonexistent-synthetic-registry"),[undefined]);
  assert.deepEqual(await observationModelMaterials(),[]);
  await assert.rejects(readObservationArtifact(check,"/nonexistent-synthetic-registry","a".repeat(64)),{reason:"authorization_changed"});
 }finally{index.close();if(prior===undefined)delete process.env.ONEEARTH_ACCOUNTS_ENABLED;else process.env.ONEEARTH_ACCOUNTS_ENABLED=prior;}
});
test("disabled account feature preserves legacy routing and streams without connecting PostgreSQL",async t=>{
 const access=await createAccountAccess({enabled:false}),app=express();app.use(access.router,access.privateApi);
 app.post("/api/coverage/echo",(req,res)=>{let body="";req.on("data",chunk=>{body+=chunk;});req.on("end",()=>res.send(body));});
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");
 t.after(async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await access.close();});
 const origin="http://127.0.0.1:"+address.port;
 assert.deepEqual(await (await fetch(origin+"/api/auth/session")).json(),{enabled:false,principal:null});
 const bytes=JSON.stringify({unchanged:"raw request"});
 assert.equal(await (await fetch(origin+"/api/coverage/echo",{method:"POST",headers:{"Content-Type":"application/json"},body:bytes})).text(),bytes);
});
