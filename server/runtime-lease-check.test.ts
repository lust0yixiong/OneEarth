import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {PoolClient} from "pg";
import {PGlite} from "@electric-sql/pglite";
import {accountTaskEnabledSql} from "./account-ownership";
import {renewTaskLease,taskLeaseNowSql} from "./postgres-task-lease";
import {hasRunningLease,lockRunningLease} from "./runtime-lease-check";

// Isolated, in-memory SQL execution. No listener, external role, network or model.
// A single connection cannot prove cross-connection blocking or lock order.
test("runtime lease SQL rejects expired, replaced and disabled owners and rolls back renewals",async t=>{
 const db=new PGlite();
 t.after(()=>db.close());
 const prior=process.env.ONEEARTH_ACCOUNTS_ENABLED;
 process.env.ONEEARTH_ACCOUNTS_ENABLED="1";
 t.after(()=>{if(prior===undefined)delete process.env.ONEEARTH_ACCOUNTS_ENABLED;else process.env.ONEEARTH_ACCOUNTS_ENABLED=prior;});
 await db.exec(`CREATE TABLE runtime_tasks(id uuid PRIMARY KEY,task_type text,status text,lease_owner uuid,lease_fence bigint,lease_until bigint);
 CREATE TABLE account_accounts(id uuid PRIMARY KEY,enabled boolean);
 CREATE TABLE account_resource_owners(kind text,id uuid,account_id uuid);`);
 const lease={id:randomUUID(),owner:randomUUID(),fence:17};
 const account=randomUUID();
 await db.query("INSERT INTO account_accounts VALUES($1,true)",[account]);
 await db.query("INSERT INTO account_resource_owners VALUES('task',$1,$2)",[lease.id,account]);
 await db.query(`INSERT INTO runtime_tasks VALUES($1,'run','running',$2,$3,${taskLeaseNowSql}+60000)`,[lease.id,lease.owner,lease.fence]);
 const withClient=async (work:(client:PoolClient)=>Promise<void>)=>db.transaction(async tx=>{
   const query=async (sql:string,params:unknown[])=>{
     const r=await tx.query(sql,params);
     return {rows:r.rows,rowCount:r.affectedRows||r.rows.length};
   };
   await work({query} as unknown as PoolClient);
 });
 const until=async()=>Number((await db.query<{lease_until:string}>("SELECT lease_until FROM runtime_tasks")).rows[0].lease_until);
 const original=await until();
 const run=(client:PoolClient)=>renewTaskLease(client,lease,120000,accountTaskEnabledSql);
 await assert.rejects(withClient(async client=>{
   assert(await hasRunningLease(client,lease.id));
   assert(await lockRunningLease(client,lease.id,lease,"run"));
   assert(!await lockRunningLease(client,lease.id,{...lease,fence:16}));
   assert(!await lockRunningLease(client,lease.id,{...lease,owner:randomUUID()}));
   assert(await run(client));throw Error("synthetic rollback");
 }),/synthetic rollback/);
 assert.equal(await until(),original);
 await withClient(async client=>{assert(await run(client));});
 const extended=await until();assert(extended>original);
 await db.exec("UPDATE account_accounts SET enabled=false");
 await withClient(async client=>{assert(!await run(client));});
 assert.equal(await until(),extended);
 await db.exec("UPDATE account_accounts SET enabled=true;UPDATE runtime_tasks SET lease_fence=lease_fence+1");
 await withClient(async client=>{assert(!await run(client));});
 assert.equal(await until(),extended);
 await db.exec(`UPDATE runtime_tasks SET lease_fence=17,lease_until=${taskLeaseNowSql}`);
 const expired=await until();
 await withClient(async client=>{
   assert(!await hasRunningLease(client,lease.id));
   assert(!await lockRunningLease(client,lease.id,lease));
   assert(!await run(client));
 });
 assert.equal(await until(),expired);
});
