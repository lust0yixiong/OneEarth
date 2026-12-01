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
 assert.ok(database);const url=new URL(database);assert.equal(url.host,"127.0.0.1:56578");assert.match(url.pathname,/^\/oneearth_map_application_test_[a-f0-9]{12}$/);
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
