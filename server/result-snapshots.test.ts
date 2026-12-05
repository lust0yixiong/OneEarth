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

const database=process.env.ONEEARTH_ENTRY_SECURITY_TEST_DATABASE_URL;
test("snapshot quota is atomic across concurrent writers and preserves existing share links",{skip:!database},async()=>{
 assert.ok(database);
 const url=new URL(database);
 assert.equal(url.hostname,"127.0.0.1");assert.match(url.pathname,/_test(?:_|$)/u);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 const pool=new Pool({connectionString:database,max:1});
 const store=await resultSnapshots();
 const app=express();app.use("/api/results",store.router);
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const origin="http://127.0.0.1:"+(server.address() as {port:number}).port;
 const scope={caseId:null,filters:emptyFilters(),selection:null,gridSystem:"h3" as const,layer:"all" as const,camera:{center:[0,0] as [number,number],zoom:1,reason:"fixture"}};
 const emptySearch:SearchState={query:"",type:"",source:"",savedOnly:false,kind:"all",capability:"",compare:[],result:null};
 const snapshot=snapshotResult("earth",{...scope,ids:[],title:"Fixture snapshot"},scope,emptySearch,[]);
 assert.ok(validResultSnapshot(snapshot));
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
