import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import assert from "node:assert/strict";
import {randomBytes,randomUUID,createHash} from "node:crypto";
import test from "node:test";
import {Pool} from "pg";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeMapOperations} from "./runtime-map-operation";
import {readMapApplicationInTransaction} from "./workspace-map-application";
import {emptyFilters} from "../src/domain/spatial";
import type {WorkspaceEffectCommand} from "../src/domain/workspace-action-effect";

const database=process.env.ONEEARTH_MAP_APPLICATION_TEST_DATABASE_URL;
test("application facts are independent, immutable and retained across cancellation and late rendering",{skip:!database,timeout:20000},async t=>{
 assert.ok(database);assertPgTestDsn(database);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 const tasks=await postgresTaskStore("runtime"),audit=new Pool({connectionString:database}),map=runtimeMapOperations(tasks.operations);
 await map.initialize();
 t.after(async()=>{await Promise.all([tasks.close(),audit.end()]);if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;});
 const conversationId=randomUUID(),operationId=randomUUID(),stepId=randomUUID(),turnId=randomUUID(),sourceRunId=randomUUID(),sourceTurnId=randomUUID(),batchId=randomUUID();
 const token=randomBytes(32).toString("hex"),owner=createHash("sha256").update(token).digest("hex"),startedAt=Date.now(),revision="a".repeat(64);
 const command:WorkspaceEffectCommand={kind:"catalogue-presentation",targetRevision:"b".repeat(64),target:{runId:operationId,turnId,conversationId,
  sourceRunId,sourceTurnId,batchId,coverageRevision:revision,items:[{datasetId:"haina:1",version:"original-1"}]},result:{message:"原目录"}};
 const body={query:"呈现原目录",conversationId,turnId,history:[],config:{executor:"codex",model:"fixture"},context:{caseId:null,filters:emptyFilters(),selection:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[105,25],zoom:2,reason:"fixture"}}};
 await tasks.operations.create({operationId,conversationId,kind:"workspace-map",input:{body,retained:{message:"原目录"},pageHash:owner,executionRunId:operationId,executionTurnId:turnId,executorAction:true},
  wait:{stepId,kind:"browser",owner,expiresAt:startedAt+45000,request:{command,startedAt}},checkpoint:{stepId},wakeAt:startedAt+45000});
 const priorStatus=(await tasks.operations.read(operationId))?.status;
 const fact={state:"applied" as const,observedAt:Date.now(),targetRevision:command.targetRevision!};
 assert.equal((await map.application(conversationId,operationId,stepId,randomBytes(32).toString("hex"),fact)).status,404);
 assert.equal((await map.application(conversationId,operationId,stepId,token,{...fact,observedAt:startedAt-11000})).status,409);
 assert.equal((await map.application(conversationId,operationId,stepId,token,{...fact,observedAt:Date.now()+11000})).status,409);
 assert.equal((await map.application(conversationId,operationId,stepId,token,{...fact,targetRevision:"c".repeat(64)})).status,409);
 const accepted=await map.application(conversationId,operationId,stepId,token,fact);assert.equal(accepted.status,200);
 assert.equal((await tasks.operations.readStep(operationId,stepId))?.state,"waiting","application is not a render receipt");
 assert.equal((await tasks.operations.read(operationId))?.status,priorStatus);
 assert.deepEqual(await map.application(conversationId,operationId,stepId,token,fact),accepted);
 assert.equal((await map.application(conversationId,operationId,stepId,token,{...fact,state:"not-applied"})).status,409);
 assert.equal(await tasks.operations.transaction(db=>tasks.operations.cancelInTransaction(db,operationId,{code:"cancelled",result:{message:"原资料保留"}})),true);
 const persisted=await tasks.operations.transaction(db=>readMapApplicationInTransaction(db,operationId,stepId));
 assert.equal(persisted?.state,"applied");assert.equal(persisted?.batchId,batchId);assert.deepEqual(persisted?.items,command.target.items);
 const receipt=await map.receipt(conversationId,operationId,stepId,token,{kind:"catalogue-presentation",presentation:{conversationId,turnId,batchId,coverageRevision:revision,items:[{datasetId:"haina:1",version:"original-1",state:"rendered",observedAt:Date.now()}]}});
 assert.equal(receipt?.status,200);assert.equal(receipt?.status===200&&receipt.effect.application?.state,"applied");
 assert.equal((await tasks.operations.readStep(operationId,stepId))?.receipt?.late,true);
 assert.equal((await tasks.operations.read(operationId))?.status,"cancelled","late facts never reopen a cancelled operation");
 assert.equal((await audit.query("SELECT count(*)::int n FROM runtime_chat_messages WHERE id=$1",[operationId])).rows[0].n,0);
});

test("an application racing a cancellation locks operation before step and preserves the late original fact",{skip:!database,timeout:20000},async t=>{
 assert.ok(database);const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 const tasks=await postgresTaskStore("runtime"),pool=new Pool({connectionString:database}),map=runtimeMapOperations(tasks.operations);await map.initialize();
 t.after(async()=>{await Promise.all([tasks.close(),pool.end()]);if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;});
 const operationId=randomUUID(),stepId=randomUUID(),conversationId=randomUUID(),turnId=randomUUID(),token=randomBytes(32).toString("hex"),owner=createHash("sha256").update(token).digest("hex"),startedAt=Date.now();
 const command={kind:"catalogue-presentation",targetRevision:"d".repeat(64),target:{runId:operationId,turnId,conversationId,batchId:randomUUID(),coverageRevision:"e".repeat(64),items:[{datasetId:"haina:2",version:"original-2"}]},result:{message:"原目录"}};
 await tasks.operations.create({operationId,conversationId,kind:"workspace-map",input:{body:{context:{}},retained:{message:"原目录"},pageHash:owner,executionRunId:operationId,executionTurnId:turnId,executorAction:true},
  wait:{stepId,kind:"browser",owner,expiresAt:startedAt+45000,request:{command,startedAt}},checkpoint:{stepId},wakeAt:startedAt+45000});
 const blocker=await pool.connect();await blocker.query("BEGIN");await blocker.query("SET LOCAL lock_timeout='3000ms'");
 await tasks.operations.readInTransaction(blocker,operationId,true);
 const pending=map.application(conversationId,operationId,stepId,token,{state:"applied",observedAt:Date.now(),targetRevision:command.targetRevision});
 await new Promise(resolve=>setTimeout(resolve,60));
 // The cancellation already owns the operation. The application must not hold
 // its step while waiting for that operation, which would reverse lock order.
 assert.equal(await tasks.operations.cancelInTransaction(blocker,operationId,{code:"cancelled",result:{message:"原资料保留"}}),true);
 await blocker.query("COMMIT");blocker.release();
 assert.equal((await pending).status,200);
 assert.equal((await tasks.operations.read(operationId))?.status,"cancelled");
 assert.equal((await tasks.operations.transaction(db=>readMapApplicationInTransaction(db,operationId,stepId)))?.state,"applied");
});


test("late delivery preserves an in-window application but rejects a new application beyond the original deadline",{skip:!database,timeout:20000},async t=>{
 assert.ok(database);const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 const tasks=await postgresTaskStore("runtime"),map=runtimeMapOperations(tasks.operations);await map.initialize();
 t.after(async()=>{await tasks.close();if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;});
 const operationId=randomUUID(),stepId=randomUUID(),conversationId=randomUUID(),turnId=randomUUID(),token=randomBytes(32).toString("hex"),owner=createHash("sha256").update(token).digest("hex"),startedAt=Date.now(),expiresAt=startedAt+600;
 const command={kind:"catalogue-presentation",targetRevision:"a".repeat(64),target:{runId:operationId,turnId,conversationId,batchId:randomUUID(),coverageRevision:"e".repeat(64),items:[{datasetId:"haina:3",version:"original-3"}]},result:{message:"原目录"}};
 await tasks.operations.create({operationId,conversationId,kind:"workspace-map",input:{body:{context:{}},retained:{message:"原目录"},pageHash:owner,executionRunId:operationId,executionTurnId:turnId,executorAction:true},
  wait:{stepId,kind:"browser",owner,expiresAt,request:{command,startedAt}},checkpoint:{stepId},wakeAt:expiresAt});
 assert.equal((await map.application(conversationId,operationId,stepId,token,{state:"applied",observedAt:expiresAt+1,targetRevision:command.targetRevision})).status,409);
 assert.equal(await tasks.operations.transaction(db=>readMapApplicationInTransaction(db,operationId,stepId)),undefined);
 await new Promise(resolve=>setTimeout(resolve,700));
 assert.equal((await map.application(conversationId,operationId,stepId,token,{state:"applied",observedAt:startedAt+1,targetRevision:command.targetRevision})).status,200);
 assert.equal((await tasks.operations.readStep(operationId,stepId))?.state,"waiting");
 assert.equal((await tasks.operations.transaction(db=>readMapApplicationInTransaction(db,operationId,stepId)))?.observedAt,startedAt+1);
});

test("catalogue rendering deadline uses observation time while retaining immutable historical receipts",{skip:!database,timeout:30000},async t=>{
 assert.ok(database);assertPgTestDsn(database);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 let tasks=await postgresTaskStore("runtime"),map=runtimeMapOperations(tasks.operations);
 const audit=new Pool({connectionString:database});await map.initialize();
 t.after(async()=>{await Promise.all([tasks.close(),audit.end()]);if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;});
 async function fixture(expired=true,items=[{datasetId:"haina:201",version:"original-1"}]){
  const runId=randomUUID(),operationId=randomUUID(),stepId=randomUUID(),conversationId=randomUUID(),turnId=randomUUID();
  const token=randomBytes(32).toString("hex"),owner=createHash("sha256").update(token).digest("hex");
  const startedAt=Date.now()-2000,expiresAt=expired?startedAt+1000:Date.now()+45000;
  const command={kind:"catalogue-presentation" as const,targetRevision:"b".repeat(64),target:{runId,turnId,conversationId,
   sourceRunId:randomUUID(),sourceTurnId:randomUUID(),batchId:randomUUID(),coverageRevision:"a".repeat(64),items},result:{message:"Original catalogue"}};
  await tasks.operations.create({operationId,runId,turnId,conversationId,kind:"workspace-map",
   input:{body:{context:{}},retained:{message:"Original catalogue"},pageHash:owner,executorAction:true},
   wait:{stepId,kind:"browser",owner,expiresAt,request:{command,startedAt}},checkpoint:{stepId},wakeAt:expiresAt});
  return {runId,operationId,stepId,conversationId,turnId,token,command,startedAt,expiresAt};
 }
 type Fixture=Awaited<ReturnType<typeof fixture>>;
 function receipt(f:Fixture,observedAt=f.expiresAt){
  return {kind:"catalogue-presentation" as const,presentation:{conversationId:f.conversationId,turnId:f.turnId,
   batchId:f.command.target.batchId,coverageRevision:f.command.target.coverageRevision,
   items:f.command.target.items.map(item=>({...item,state:"rendered" as "rendered"|"failed"|"superseded",observedAt}))}};
 }
 const write=(f:Fixture,r:ReturnType<typeof receipt>,token=f.token)=>map.receipt(f.conversationId,f.operationId,f.stepId,token,r);
 async function snapshot(){
  const tables=(await audit.query<{tablename:string}>("SELECT tablename FROM pg_tables WHERE schemaname=current_schema() AND tablename LIKE 'runtime_%' ORDER BY tablename")).rows;
  const result:Record<string,{count:number;digest:string}>={};
  for(const {tablename} of tables){
   assert.match(tablename,/^runtime_[a-z_]+$/u);
   const rows=(await audit.query("SELECT to_jsonb(t) AS row FROM "+tablename+" t ORDER BY to_jsonb(t)::text")).rows;
   result[tablename]={count:rows.length,digest:createHash("sha256").update(JSON.stringify(rows)).digest("hex")};
  }
  return result;
 }
 async function rejected(f:Fixture,r:ReturnType<typeof receipt>,label:string,send=()=>write(f,r),status=409){
  const before=await snapshot(),result=await send(),after=await snapshot();
  console.log(JSON.stringify({boundary:label,status:result?.status??404,allRuntimeRowsUnchanged:JSON.stringify(before)===JSON.stringify(after)}));
  assert.equal(result?.status??404,status,label);
  assert.deepEqual(after,before,label+": receipt, terminal and all runtime side effects remain unchanged");
 }
 await t.test("observation exactly at deadline is accepted after expiry and exact replay is immutable",async t=>{
  for(const state of ["rendered","failed","superseded"] as const)await t.test(state,async()=>{
  const f=await fixture(),r=receipt(f);r.presentation.items[0].state=state;const accepted=await write(f,r);assert.equal(accepted?.status,200);
  const step=await tasks.operations.readStep(f.operationId,f.stepId);assert.equal(step?.state,"expired");assert.equal(step?.receipt?.late,true);
  assert.deepEqual(step?.receipt?.payload,r);
  const before=await snapshot();assert.deepEqual(await write(f,r),accepted);assert.deepEqual(await snapshot(),before);
  const conflict=structuredClone(r);conflict.presentation.items[0].observedAt--;
  await rejected(f,conflict,"conflicting replay");
  });
 });
 await t.test("deadline plus one rejects the whole first receipt without terminal or side effects",async t=>{
  for(const state of ["rendered","failed","superseded"] as const)await t.test(state,async()=>{
  const f=await fixture();await tasks.operations.transaction(db=>tasks.operations.cancelInTransaction(db,f.operationId,{code:"cancelled",result:{message:"Original terminal"}}));
  const r=receipt(f,f.expiresAt+1);r.presentation.items[0].state=state;
  await rejected(f,r,"deadline +1 on cancelled original: "+state);
  assert.equal((await tasks.operations.readStep(f.operationId,f.stepId))?.receipt,undefined);
  });
 });
 await t.test("any late item rejects a multi-item first receipt with zero partial saving",async t=>{
  for(const state of ["rendered","failed","superseded"] as const)await t.test(state,async()=>{
  const f=await fixture(true,[{datasetId:"haina:201",version:"original-1"},{datasetId:"haina:202",version:"original-2"}]);
  const r=receipt(f);r.presentation.items[1].observedAt++;r.presentation.items[1].state=state;
  await rejected(f,r,"mixed multi-item deadline +1");
  assert.equal((await tasks.operations.readStep(f.operationId,f.stepId))?.receipt,undefined);
  });
 });
 await t.test("in-window observations delivered after expiry or cancellation retain original terminal and survive reopen",async()=>{
  const originals=[];
  for(const cancelled of [false,true]){
   const f=await fixture(),r=receipt(f,f.startedAt+1);
   if(cancelled)await tasks.operations.transaction(db=>tasks.operations.cancelInTransaction(db,f.operationId,{code:"cancelled",result:{message:"Original terminal"}}));
   const opBefore=await tasks.operations.read(f.operationId);
   const terminal=(await audit.query("SELECT status FROM runtime_tasks WHERE id=$1",[f.operationId])).rows;
   const application={state:"applied" as const,targetRevision:f.command.targetRevision,observedAt:f.startedAt+1};
   assert.equal((await map.application(f.conversationId,f.operationId,f.stepId,f.token,application)).status,200);
   const accepted=await write(f,r);assert.equal(accepted?.status,200);
   const step=await tasks.operations.readStep(f.operationId,f.stepId);assert.equal(step?.receipt?.late,true);
   assert.equal(step?.state,cancelled?"cancelled":"expired");assert.deepEqual(step?.receipt?.payload,r);
   assert.deepEqual((await audit.query("SELECT status FROM runtime_tasks WHERE id=$1",[f.operationId])).rows,terminal);
   assert.deepEqual((await tasks.operations.read(f.operationId))?.result,opBefore?.result);
   const before=await snapshot();assert.deepEqual(await write(f,r),accepted);assert.deepEqual(await snapshot(),before);
   originals.push({f,r,accepted});
  }
  const before=await snapshot();await tasks.close();tasks=await postgresTaskStore("runtime");map=runtimeMapOperations(tasks.operations);
  for(const {f,r,accepted} of originals){
   const history=await map.history(f.runId);assert.ok(history);assert.equal(history.length,1);assert.equal(history[0].operationId,f.operationId);assert.equal(history[0].stepId,f.stepId);
   assert.equal(history[0].command,undefined);assert.deepEqual(history[0].receipt,r);assert.equal(history[0].application?.state,"applied");
   assert.deepEqual(await write(f,r),accepted);
  }
  assert.deepEqual(await snapshot(),before,"reopen, history and exact replays add or update no runtime rows");
 });
 await t.test("page, original identities and exact source version remain fenced",async()=>{
  const f=await fixture(),r=receipt(f);
  await rejected(f,r,"wrong page",()=>write(f,r,randomBytes(32).toString("hex")),404);
  await rejected(f,r,"wrong conversation",()=>map.receipt(randomUUID(),f.operationId,f.stepId,f.token,r),404);
  await rejected(f,r,"wrong operation",()=>map.receipt(f.conversationId,randomUUID(),f.stepId,f.token,r),404);
  await rejected(f,r,"wrong step",()=>map.receipt(f.conversationId,f.operationId,randomUUID(),f.token,r),404);
  for(const key of ["turnId","batchId","coverageRevision"] as const){
   const wrong=structuredClone(r);if(key==="coverageRevision")wrong.presentation.coverageRevision="c".repeat(64);else wrong.presentation[key]=randomUUID();
   await rejected(f,wrong,"wrong "+key);
  }
  const wrongVersion=structuredClone(r);wrongVersion.presentation.items[0].version="changed-2";await rejected(f,wrongVersion,"wrong version");
  const wrongDataset=structuredClone(r);wrongDataset.presentation.items[0].datasetId="haina:999";await rejected(f,wrongDataset,"wrong dataset");
 });
 await t.test("startedAt and future tolerance plus the independent application gate are preserved",async()=>{
  const f=await fixture(false);
  await rejected(f,receipt(f,f.startedAt-10001),"below startedAt tolerance");
  await rejected(f,receipt(f,Date.now()+11000),"above future tolerance");
  const fact={state:"applied" as const,observedAt:f.startedAt+1,targetRevision:f.command.targetRevision};
  const before=await snapshot();
  assert.equal((await map.application(f.conversationId,f.operationId,f.stepId,f.token,{...fact,targetRevision:"d".repeat(64)})).status,409);
  assert.equal((await map.application(f.conversationId,f.operationId,f.stepId,f.token,{...fact,observedAt:f.expiresAt+1})).status,409);
  assert.deepEqual(await snapshot(),before);
  assert.equal((await map.application(f.conversationId,f.operationId,f.stepId,f.token,fact)).status,200);
  assert.equal((await tasks.operations.readStep(f.operationId,f.stepId))?.state,"waiting");
  assert.equal((await write(f,receipt(f,f.startedAt-10000)))?.status,200);
  const future=await fixture(false);assert.equal((await write(future,receipt(future,Date.now()+9000)))?.status,200);
 });
 await t.test("already stored historical out-of-window fact reads and exact-replays without rewriting",async()=>{
  const f=await fixture(),r=receipt(f,f.expiresAt+1);
  await tasks.operations.transaction(db=>tasks.operations.cancelInTransaction(db,f.operationId,{code:"cancelled",result:{message:"Historical terminal"}}));
  // Seed the immutable row written by the previous implementation; the new gate
  // must fence first observations without invalidating a saved historical fact.
  await audit.query("UPDATE runtime_operation_steps SET receipt=$3::jsonb WHERE operation_id=$1 AND step_id=$2",
   [f.operationId,f.stepId,JSON.stringify({receiptId:f.stepId,payload:r,receivedAt:Date.now(),late:true})]);
  const before=await snapshot();
  const history=await map.history(f.runId);assert.deepEqual(history?.[0].receipt,r);
  assert.equal((await write(f,r))?.status,200);assert.deepEqual(await snapshot(),before);
  const conflict=structuredClone(r);conflict.presentation.items[0].observedAt++;
  await rejected(f,conflict,"historical receipt conflict");
  await tasks.close();tasks=await postgresTaskStore("runtime");map=runtimeMapOperations(tasks.operations);
  assert.deepEqual((await map.history(f.runId))?.[0].receipt,r);assert.equal((await write(f,r))?.status,200);
  assert.deepEqual(await snapshot(),before);
 });
});

