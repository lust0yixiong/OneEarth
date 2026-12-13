import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import express from "express";
import {Pool} from "pg";
import {resultSnapshots} from "./result-snapshots";
import {emptyFilters} from "../src/domain/spatial";
import type {SearchState} from "../src/domain/results";
import {snapshotResult,validResultSnapshot} from "../src/domain/result-snapshot";

import { createAccountAccess } from "./account-routes";
import { accountRoutes, workspaceHeader, type AccountSession } from "../src/domain/account-session";

function fixture(){
 const scope={caseId:null,filters:emptyFilters(),selection:null,gridSystem:"h3" as const,layer:"all" as const,camera:{center:[0,0] as [number,number],zoom:1,reason:"fixture"}};
 const emptySearch:SearchState={query:"",type:"",source:"",savedOnly:false,kind:"all",capability:"",compare:[],result:null};
 const snapshot=snapshotResult("earth",{...scope,ids:[],title:"Fixture snapshot"},scope,emptySearch,[]);
 assert.ok(validResultSnapshot(snapshot));
 return snapshot;
}

const database=process.env.ONEEARTH_ENTRY_SECURITY_TEST_DATABASE_URL;
test("snapshot quota is atomic across concurrent writers and preserves existing share links",{skip:!database},async()=>{
 assert.ok(database);
 assertPgTestDsn(database);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 const pool=new Pool({connectionString:database,max:1});
 const store=await resultSnapshots(false);
 const app=express();app.use("/api/results",store.router);
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const origin="http://127.0.0.1:"+(server.address() as {port:number}).port;
 const snapshot=fixture();
 const put=(id:string,value:unknown=snapshot)=>fetch(origin+"/api/results/"+id,{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(value)});
 try{
  await pool.query("INSERT INTO result_snapshots SELECT gen_random_uuid(),'{}'::jsonb FROM generate_series(1,9999)");
  const ids=[randomUUID(),randomUUID()],responses=await Promise.all(ids.map(id=>put(id)));
  assert.deepEqual(responses.map(response=>response.status).sort(),[201,507]);
  const existing=ids[responses.findIndex(response=>response.status===201)];
  assert.equal((await put(existing)).status,200);
  const conflict=await put(existing,{...snapshot,batch:{...snapshot.batch,title:"Different snapshot"}});
  assert.equal(conflict.status,409);assert.match((await conflict.json()).error,/另一份/u);
  const read=await fetch(origin+"/api/results/"+existing);
  assert.equal(read.status,200);assert.deepEqual(await read.json(),snapshot);
  assert.equal(Number((await pool.query("SELECT count(*) AS count FROM result_snapshots")).rows[0].count),10000);
 }finally{
  server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
  await store.close();await pool.end();
  if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;
 }
});

test("account scope survives logout and device transfer without adopting unowned result links",{skip:!database},async t=>{
 assert.ok(database);
 assertPgTestDsn(database);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 t.after(()=>{
  if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;
 });
 const access=await createAccountAccess({enabled:true});
 t.after(access.close);
 const store=access.store!;
 const snapshots=await resultSnapshots(true);
 t.after(snapshots.close);
 const legacy=await resultSnapshots(false);
 t.after(legacy.close);
 const app=express();
 app.use("/legacy",legacy.router);
 app.use("/unbound",snapshots.router);
 app.use(access.router,access.privateApi);
 app.use("/api/results",snapshots.router);
 const server=app.listen(0,"127.0.0.1");
 t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
 await once(server,"listening");
 const origin="http://127.0.0.1:"+(server.address() as {port:number}).port;
 const activate=async(code:string)=>{
   const response=await fetch(origin+accountRoutes.redeem,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({code})});
   assert.equal(response.status,200);
   const session:AccountSession=await response.json();
   assert.ok(session.principal);
   return {cookie:response.headers.get("set-cookie")!.split(";")[0],[workspaceHeader]:session.principal.workspaceId};
 };
 const invite=()=>store.issueInvite({actorId:"fixture",expiresAt:Date.now()+60_000});
 const a=await activate((await invite()).code),b=await activate((await invite()).code);
 assert.notEqual(a[workspaceHeader],b[workspaceHeader]);
 const value=fixture(),id=randomUUID(),url=origin+"/api/results/"+id;
 const put=(headers:HeadersInit,target=url)=>fetch(target,{method:"PUT",headers:{"content-type":"application/json",...headers},body:JSON.stringify(value)});
 assert.equal((await put(a,origin+"/unbound/"+id)).status,401);
 assert.equal((await put({})).status,401);
 assert.equal((await put(a)).status,201);
 assert.equal((await put(a)).status,200);
 assert.equal((await put(b)).status,404);
 assert.equal((await fetch(url,{headers:b})).status,404);
 assert.equal((await fetch(url,{headers:{...a,cookie:b.cookie}})).status,403);
 assert.equal((await fetch(origin+"/legacy/"+id)).status,404);
 const old=randomUUID();
 await store.pool.query("INSERT INTO result_snapshots(id,snapshot) VALUES ($1,$2)",[old,value]);
 const link=origin+"/api/results/"+old;
 assert.equal((await fetch(link,{headers:a})).status,404);
 assert.equal((await put(a,link)).status,404);
 assert.deepEqual(await (await fetch(origin+"/legacy/"+old)).json(),value);
 await store.pool.query("DELETE FROM result_snapshots WHERE id=$1",[old]);
 assert.equal((await fetch(origin+accountRoutes.logout,{method:"POST",headers:{...a,cookie:b.cookie}})).status,403);
 assert.equal((await fetch(url,{headers:b})).status,404);
 const device=await fetch(origin+accountRoutes.deviceCode,{method:"POST",headers:a});
 assert.equal(device.status,200);
 assert.equal((await fetch(origin+accountRoutes.logout,{method:"POST",headers:a})).status,200);
 assert.equal((await fetch(url,{headers:a})).status,401);
 const next=await activate((await device.json()).code);
 assert.equal(next[workspaceHeader],a[workspaceHeader]);
 const restored=await fetch(url,{headers:next});
 assert.equal(restored.status,200);
 assert.deepEqual(await restored.json(),value);
 const race=origin+"/api/results/"+randomUUID();
 const writes=await Promise.all([put(next,race),put(b,race)]);
 assert.deepEqual(writes.map(r=>r.status).sort(),[201,404]);
});
