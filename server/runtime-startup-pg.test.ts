import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import assert from "node:assert/strict";
import {spawn,type ChildProcess} from "node:child_process";
import {randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import test from "node:test";
import {Pool} from "pg";
import {postgresTaskStore} from "./postgres-task-store";
import {createRuntimeActions} from "./runtime-action-factory";

const fixture=process.env.ONEEARTH_STARTUP_TEST_DATABASE_URL;
test("runtime startup serializes migrations across processes and leaves action assembly free of DDL",{skip:!fixture,timeout:60000},async t=>{
 assert.ok(fixture);assertPgTestDsn(fixture);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 const audit=new Pool({connectionString:fixture}),children=new Set<ChildProcess>();
 t.after(async()=>{
  for(const child of children)child.kill("SIGKILL");
  await audit.end();
  if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;
 });
 const oid=Number((await audit.query("SELECT oid FROM pg_database WHERE datname=current_database()")).rows[0].oid);
 const childCode=`
 import {postgresTaskStore} from ${JSON.stringify(new URL("./postgres-task-store.ts",import.meta.url).href)};
 import {createRuntimeActions} from ${JSON.stringify(new URL("./runtime-action-factory.ts",import.meta.url).href)};
 process.send({ready:true});
 process.once("message",async()=>{
  let tasks;
  try { tasks=await postgresTaskStore("runtime");await createRuntimeActions(tasks);await tasks.close();process.send({complete:true});process.disconnect(); }
  catch(error){console.error(error);if(tasks)await tasks.close();process.exit(1);}
 });`;
 async function until(check:()=>Promise<boolean>,label:string){
  const end=Date.now()+10000;
  while(!await check()){assert.ok(Date.now()<end,label);await delay(10);}
 }
 async function concurrentStartup(label:string){
  const gate=await audit.connect();
  const actors:{child:ChildProcess;ready:Promise<void>;finished:Promise<void>}[]=[];
  try{
   await gate.query("BEGIN");await gate.query("SELECT pg_advisory_xact_lock(7142511)");
   for(let i=0;i<3;i++){
    const child=spawn(process.execPath,["--import","tsx","--input-type=module","-e",childCode],{cwd:process.cwd(),env:{...process.env,ONEEARTH_RUNTIME_DATABASE_URL:fixture,TSX_DISABLE_CACHE:"1"},stdio:["ignore","pipe","pipe","ipc"]});
    children.add(child);let log="",complete=false;
    child.stdout!.on("data",v=>{log+=String(v);});child.stderr!.on("data",v=>{log+=String(v);});
    const ready=new Promise<void>((resolve,reject)=>{child.on("message",m=>{if((m as {ready?:boolean}).ready)resolve();});child.once("error",reject);child.once("exit",code=>{if(code!==0)reject(Error(label+" startup failed: "+log));});});
    const finished=new Promise<void>((resolve,reject)=>{child.on("message",m=>{if((m as {complete?:boolean}).complete)complete=true;});child.once("error",reject);child.once("exit",code=>{children.delete(child);if(code===0&&complete)resolve();else reject(Error(label+" startup exit "+code+": "+log));});});
    // Observe early failure immediately; Promise.all below remains the assertion.
    void finished.catch(()=>{});actors.push({child,ready,finished});
   }
   await Promise.all(actors.map(a=>a.ready));for(const actor of actors)actor.child.send({start:true});
   await until(async()=>Number((await audit.query("SELECT count(*) n FROM pg_locks WHERE database=$1 AND locktype='advisory' AND objid=7142511 AND NOT granted",[oid])).rows[0].n)===3,label+" did not overlap at the actual migration lock");
   await gate.query("COMMIT");
   await Promise.all(actors.map(a=>a.finished));
  }finally{await gate.query("ROLLBACK");gate.release();for(const actor of actors)if(children.has(actor.child))actor.child.kill("SIGKILL");}
 }
 await t.test("three processes initialize an empty database concurrently",()=>concurrentStartup("empty"));
 const tasks=await postgresTaskStore("runtime");t.after(()=>tasks.close());
 const operationId=randomUUID(),stepId=randomUUID();
 await tasks.operations.create({operationId,conversationId:randomUUID(),kind:"startup-preservation",input:{original:"retained"},checkpoint:{original:"checkpoint"},wait:{stepId,kind:"browser",owner:"original-page",request:{original:"request"}}});
 const original=await tasks.operations.read(operationId),steps=await tasks.operations.steps(operationId);
 await t.test("concurrent migrated restarts retain the original operation and step",async()=>{
  for(let round=0;round<4;round++)await concurrentStartup("existing-"+round);
  assert.deepEqual(await tasks.operations.read(operationId),original);assert.deepEqual(await tasks.operations.steps(operationId),steps);
 });
 await t.test("assembling an initialized loop never waits for parent table migration locks",async()=>{
  const migration=await audit.connect();let completed=false,pending:ReturnType<typeof createRuntimeActions>|undefined;
  try{
   await migration.query("BEGIN");await migration.query("SELECT pg_advisory_xact_lock(7142511)");
   await migration.query("LOCK TABLE runtime_agui_interrupts IN ACCESS EXCLUSIVE MODE");
   pending=createRuntimeActions(tasks);void pending.then(()=>{completed=true;},()=>{});
   await Promise.race([pending,delay(200)]);
   assert.equal(completed,true,"loop assembly attempted DDL outside the serialized task-store migration");
  }finally{await migration.query("ROLLBACK");migration.release();await pending;}
 });
});
