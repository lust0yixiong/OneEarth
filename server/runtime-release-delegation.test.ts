import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {mkdtemp,mkdir,rm,writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {PGlite} from "@electric-sql/pglite";
import {requireRuntimeReleaseCompatibility} from "../scripts/runtime-release-schema-guard.mjs";

const candidate=fileURLToPath(new URL("../",import.meta.url));
const prior={writeKey:["run_id","operation_id"],advancePolicy:"runtime_advance_policy.v1"};
const runtime="runtime-turn-step.v1";
const attempted={operation:"discover",protocol:"v1",reserved:true,v1Attempted:true,messageId:randomUUID(),inputHash:"test",events:[]};
const legacy={operation:"discover",reserved:true,messageId:randomUUID(),inputHash:"test",events:[]};
const submitted={...legacy,protocol:"a2a",submitted:true,submissionAttempts:1};
const checkpoint=(entry:unknown)=>({kind:runtime,delegations:[entry]});

test("runtime restart checks the actual discovery obligations independently of advance policy",async t=>{
  const old=await mkdtemp(join(tmpdir(),"oe-release-checkpoint-"));
  const db=new PGlite();
  t.after(async()=>{await db.close();await rm(old,{recursive:true});});
  await mkdir(join(old,"server"));
  const manifest=join(old,"server","runtime-operation-run-key.json");
  await writeFile(manifest,JSON.stringify(prior));
  await db.exec(`
    CREATE TABLE runtime_tasks(id uuid PRIMARY KEY,task_type text DEFAULT 'run',status text NOT NULL);
    CREATE TABLE runtime_steps(id uuid PRIMARY KEY REFERENCES runtime_tasks(id),checkpoint jsonb NOT NULL,wake_at bigint);
    CREATE TABLE runtime_remote_stops(task_id uuid,discovery_id text,state text,remote_state text,updated bigint,PRIMARY KEY(task_id,discovery_id));
    CREATE TABLE runtime_operation_runs(run_id uuid,operation_id uuid,PRIMARY KEY(run_id,operation_id));
    CREATE TABLE runtime_advance_policy(singleton boolean PRIMARY KEY CHECK(singleton),enforced boolean NOT NULL);
    INSERT INTO runtime_advance_policy VALUES(true,false)`);
  const id=randomUUID();
  const read=async()=>(await db.query("SELECT t.status,s.checkpoint,p.enforced FROM runtime_tasks t JOIN runtime_steps s USING(id) CROSS JOIN runtime_advance_policy p")).rows;
  const verify=(dir:string)=>requireRuntimeReleaseCompatibility(db,dir);
  await verify(old);
  await db.query("INSERT INTO runtime_tasks(id,status) VALUES($1,'running')",[id]);
  await verify(old); // An unrelated task can legally have no checkpoint.
  await db.query("INSERT INTO runtime_steps(id,checkpoint) VALUES ($1,$2)",[id,{}]);
  let denials=0,allowed=0;
  for(const [label,status,record,unsafe] of [
    ["unrelated","running",{kind:"other"},false],
    ["finished","complete",checkpoint(attempted),false],
    ["stopped after a result","cancelled",checkpoint({...attempted,v1Completed:true}),false],
    ["waiting for recovery","queued",checkpoint(attempted),true],
    ["ordinary discovery","running",checkpoint(submitted),true],
    ["manual cancellation","cancelled",{...checkpoint(attempted),cancellation:{reconciled:false,manualOnly:true,pendingV1:[{messageId:attempted.messageId,inputHash:attempted.inputHash}]}},true],
    ["legacy reservation","cancelled",{...checkpoint(legacy),cancellation:{reconciled:true}},true],
    ["original log survives","running",{kind:runtime,discoveryLog:{runId:id,messages:[attempted.messageId]},delegations:[attempted]},true],
  ] as const){
    await db.query("UPDATE runtime_tasks SET status=$2 WHERE id=$1",[id,status]);
    await db.query("UPDATE runtime_steps SET checkpoint=$2 WHERE id=$1",[id,record]);
    const before=await read();
    if(unsafe){await assert.rejects(verify(old),label);denials++;}
    else{await verify(old);allowed++;}
    await verify(candidate);
    assert.deepEqual(await read(),before);
  }
  await db.exec("UPDATE runtime_advance_policy SET enforced=true");
  await assert.rejects(verify(old));await verify(candidate);
  await db.exec("UPDATE runtime_tasks SET status='complete'");
  await verify(old);
  // The preflight must not decide that unreadable or ambiguous state is a clean store.
  await db.exec("ALTER TABLE runtime_steps RENAME COLUMN checkpoint TO unavailable");
  await assert.rejects(verify(old));
  await db.exec("ALTER TABLE runtime_steps RENAME COLUMN unavailable TO checkpoint");
  await db.exec("CREATE SCHEMA hidden;CREATE TABLE hidden.runtime_steps(id uuid,checkpoint jsonb)");
  await assert.rejects(verify(old));
  await db.exec("DROP TABLE hidden.runtime_steps;DROP SCHEMA hidden");
  await verify(candidate);
  t.diagnostic(JSON.stringify({denials,allowed,strict:true,missingColumnBlocked:true,duplicateTableBlocked:true}));
});
