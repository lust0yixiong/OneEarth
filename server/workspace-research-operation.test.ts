import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import {once} from "node:events";
import {randomUUID} from "node:crypto";
import {Pool} from "pg";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeTaskLease} from "./runtime-task-lease";
import {runtimeActionAdmission,runtimeActionSchema,lockVerifiedActionInTransaction,resolveRuntimeAction} from "./runtime-action-admission";
import {workspaceResearchStateStore} from "./workspace-research-state";
import {workspaceRangeActionDomain,workspaceResearchActionHandlers,runWorkspaceResearchOperation,workspaceResearchStateFromOperation,buildWorkspaceRangeTargets} from "./workspace-research-operation";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import type {WorkspaceResearchAction} from "../src/domain/workspace-research-state";
import {spatialCoverageClient} from "./spatial-coverage-client";
import type {CoverageAttachment} from "../src/domain/coverage-attachment";

const database=process.env.ONEEARTH_WORKSPACE_RESEARCH_OPERATION_TEST_DATABASE_URL;
test("range operations fence business writes and preserve the original action and receipt",{skip:!database,timeout:30000},async t=>{
 assert.ok(database);assertPgTestDsn(database);
 const original=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 const a=await postgresTaskStore("runtime"),b=await postgresTaskStore("runtime"),audit=new Pool({connectionString:database});
 let stale=false,calls=0,gate:Promise<void>|undefined;
 let entered:(()=>void)|undefined;
 const scopes=new Map<string,CoverageAttachment>();
 const app=express();app.use(express.json());
 app.post("/api/coverage/cells",async(req,res)=>{
  calls++;entered?.();await gate;
  const scope=scopes.get(req.body.id);
  if(stale||!scope||scope.revision!==req.body.revision){res.sendStatus(410);return;}
  assert.deepEqual(req.body.cells,[scope.summary.selection.id]);
  res.json({revision:scope.revision,watermark:coverageWatermarkFixture(scope.revision),ready:req.body.cells,scope:scope.summary,cells:[[req.body.cells[0],0]],members:[[req.body.cells[0],[]]]});
 });
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");
 const coverage=spatialCoverageClient("http://127.0.0.1:"+address.port);
 const state=await workspaceResearchStateStore(new Pool({connectionString:database}),coverage);
 const operations=a.operations!;
 await operations.transaction(db=>db.query(runtimeActionSchema).then(()=>{}));
 const admission=runtimeActionAdmission(operations,[workspaceRangeActionDomain(operations,coverage)]);
 const handlers=workspaceResearchActionHandlers(operations,admission,0,coverage);
 t.after(async()=>{server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));await Promise.all([a.close(),b.close(),state.close(),audit.end()]);if(original===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=original;});
 const access="a".repeat(64);
 const make=(expectedRevision=0):WorkspaceResearchAction=>{
  const grid=gridSpec("h3",2),point:[number,number]=[105,25],selection={id:cellAt(point,grid),point,grid};
  const scope:CoverageAttachment={id:randomUUID(),revision:"b".repeat(64),summary:{selection,filters:emptyFilters(),caseId:null,layer:"all",metric:"products",candidateCount:null,candidateIdentity:null}};
  scopes.set(scope.id,scope);
  return {kind:"adopt-research-range",actionId:randomUUID(),expectedRevision,range:{scope:{kind:"grid",selection,place:"原选格",coverageScope:scope}}};
 };
 async function execute(store=a){
  const task=await store.claim();assert.ok(task?.lease);
  const op=await store.operations!.read(task.id);assert.ok(op);
  await runtimeTaskLease.run(task.lease,()=>runWorkspaceResearchOperation(store.operations!,op,new AbortController().signal,lockVerifiedActionInTransaction,coverage));
  return task;
 }
 await t.test("same explicit UI action returns its original operation after apply and coverage expiry",async()=>{
  const conversationId=randomUUID(),action=make();
  const first=await handlers.submit(conversationId,action,access);assert.equal(first.status,202);
  assert.equal((await state.read(conversationId)).revision,0);
  await execute();
  const applied=await handlers.read(conversationId,action.actionId,access);assert.equal(applied?.status,"applied");
  stale=true;const before=calls;
  const replay=await handlers.submit(conversationId,action,access);
  assert.equal(replay.status,200);assert.deepEqual(replay.view,applied);assert.equal(calls,before);
  await assert.rejects(handlers.submit(conversationId,{...action,expectedRevision:1},access),error=>(error as {status?:number}).status===409);
  assert.equal(await handlers.read(conversationId,action.actionId,"c".repeat(64)),undefined);
  const op=await operations.read(first.view.operationId);assert.ok(op);
  assert.deepEqual(await operations.transaction(db=>workspaceResearchStateFromOperation(db,op)),(applied as {state:unknown}).state);
  assert.equal((await audit.query("SELECT count(*) n FROM runtime_workspace_research_actions WHERE conversation_id=$1",[conversationId])).rows[0].n,"1");
  stale=false;
 });
 await t.test("changed research revision rejects the frozen action without a second business write",async()=>{
  const conversationId=randomUUID(),action=make();
  const accepted=await handlers.submit(conversationId,action,access);
  const replacement=await state.apply(conversationId,{kind:"clear-research-range",actionId:randomUUID(),expectedRevision:0},{source:"workspace"});assert.equal(replacement.status,200);
  await execute();
  const result=await handlers.read(conversationId,action.actionId,access);
  assert.equal(result?.status,"rejected");assert.equal((result as {code:string}).code,"WORKSPACE_REVISION_CONFLICT");
  assert.equal((await state.read(conversationId)).revision,1);
  assert.equal((await operations.read(accepted.view.operationId))?.status,"failed");
 });
 await t.test("fixed coverage validation becoming stale prevents the business write",async()=>{
  const conversationId=randomUUID(),action=make();await handlers.submit(conversationId,action,access);stale=true;
  await execute();
  const result=await handlers.read(conversationId,action.actionId,access);
  assert.equal(result?.status,"rejected");assert.equal((result as {code:string}).code,"WORKSPACE_COVERAGE_STALE");
  assert.equal((await state.read(conversationId)).revision,0);stale=false;
 });
 await t.test("adopt authorization cannot be borrowed by a clear proposal",async()=>{
  const conversationId=randomUUID(),selected=make();assert.equal(selected.kind,"adopt-research-range");
  const initial=await handlers.submit(conversationId,selected,access);await execute();
  const next=make(1);assert.equal(next.kind,"adopt-research-range");
  const body={conversationId,turnId:randomUUID(),query:"请把当前选中的这一格作为接下来研究的范围。",
   serverWorkspaceResearchAction:{actionId:next.actionId,expectedRevision:1,range:next.kind==="adopt-research-range"?next.range:undefined}} as import("./runtime-turn-handoff").RuntimeTurnInput;
  const targets=await operations.transaction(db=>buildWorkspaceRangeTargets(db,body));
  const [ref,target]=Object.entries(targets).find(([,v])=>v.capability==="adopt_research_range")!;
  assert.equal(target.explicitlyAuthorized,true);
  assert.equal(Object.values(targets).find(v=>v.capability==="clear_research_range")?.explicitlyAuthorized,false);
  assert.throws(()=>resolveRuntimeAction({capability:"clear_research_range",targetRef:ref},{operationId:randomUUID(),stepId:randomUUID(),conversationId,
   actionId:randomUUID(),accessHash:access,confirmed:true,body,frozen:{researchRevision:1},rangeTargets:targets}),/未获本轮授权/u);
  assert.equal((await state.read(conversationId)).actionId,selected.actionId);
  assert.equal((await operations.read(initial.view.operationId))?.status,"complete");
 });
 await t.test("a receipt failure rolls back business state and the action ledger together",async()=>{
  const conversationId=randomUUID(),action=make();const accepted=await handlers.submit(conversationId,action,access);
  const task=await a.claim();assert.ok(task?.lease);const op=await operations.read(task.id);assert.ok(op);
  const failing={...operations,receiptInTransaction:async()=>({status:"conflict" as const})};
  await assert.rejects(runtimeTaskLease.run(task.lease,()=>runWorkspaceResearchOperation(failing,op,new AbortController().signal,lockVerifiedActionInTransaction,coverage)),/回滚写入/u);
  assert.equal((await state.read(conversationId)).revision,0);
  assert.equal((await audit.query("SELECT count(*) n FROM runtime_workspace_research_actions WHERE conversation_id=$1",[conversationId])).rows[0].n,"0");
  await operations.cancel(accepted.view.operationId);
 });
 await t.test("unconfirmed admission facts cannot authorize a worker write",async()=>{
  const conversationId=randomUUID(),action=make();const accepted=await handlers.submit(conversationId,action,access);
  await audit.query("UPDATE runtime_action_admissions SET confirmation=$2 WHERE operation_id=$1",[accepted.view.operationId,{kind:"pending"}]);
  await execute();assert.equal((await state.read(conversationId)).revision,0);
  await operations.cancel(accepted.view.operationId);
 });
 await t.test("cancel before coverage returns forbids a late write; completed facts are retained",async()=>{
  const conversationId=randomUUID(),action=make();const accepted=await handlers.submit(conversationId,action,access);
  let release:()=>void=()=>{};gate=new Promise(done=>{release=done;});const started=new Promise<void>(done=>{entered=done;});
  const pending=execute();await started;await operations.cancel(accepted.view.operationId);release();await pending;gate=undefined;entered=undefined;
  assert.equal((await state.read(conversationId)).revision,0);
  const next=make(),nextAccepted=await handlers.submit(conversationId,next,access);await execute();
  assert.equal(await operations.cancel(nextAccepted.view.operationId),false);
  assert.equal((await state.read(conversationId)).actionId,next.actionId);
 });
 await t.test("a second worker takes the original lease and a stale first worker cannot duplicate effects",async()=>{
  const conversationId=randomUUID(),action=make();const accepted=await handlers.submit(conversationId,action,access);
  let release:()=>void=()=>{};gate=new Promise(done=>{release=done;});const started=new Promise<void>(done=>{entered=done;});
  const pending=execute(a);await started;gate=undefined;entered=undefined;
  await audit.query("UPDATE runtime_tasks SET lease_until=0 WHERE id=$1",[accepted.view.operationId]);
  await audit.query("UPDATE runtime_steps SET wake_at=0 WHERE id=$1",[accepted.view.operationId]);
  await execute(b);release();await pending;
  assert.equal((await state.read(conversationId)).revision,1);
  assert.equal((await audit.query("SELECT count(*) n FROM runtime_workspace_research_actions WHERE conversation_id=$1",[conversationId])).rows[0].n,"1");
  assert.equal((await operations.steps(accepted.view.operationId)).filter(s=>s.state==="received").length,1);
 });
 await t.test("standalone original-cap cancellation prevents pending writes and preserves applied facts",async()=>{
  const conversationId=randomUUID(),action=make(),accepted=await handlers.submit(conversationId,action,access);
  assert.equal(await handlers.cancel!(conversationId,action.actionId,"c".repeat(64)),undefined);
  assert.equal(await handlers.cancel!(randomUUID(),action.actionId,access),undefined);
  const stopped=await handlers.cancel!(conversationId,action.actionId,access);assert.equal(stopped?.status,"rejected");assert.equal((stopped as {code:string}).code,"WORKSPACE_OPERATION_CANCELLED");
  assert.equal((await state.read(conversationId)).revision,0);assert.equal((await operations.read(accepted.view.operationId))?.status,"cancelled");
  assert.equal((await handlers.submit(conversationId,action,access)).view.operationId,accepted.view.operationId);
  const next=make(),nextAccepted=await handlers.submit(conversationId,next,access);await execute();
  const facts=await handlers.read(conversationId,next.actionId,access),late=await handlers.cancel!(conversationId,next.actionId,access);
  assert.deepEqual(late,facts);assert.equal(late?.status,"applied");assert.equal((await state.read(conversationId)).revision,1);
  assert.equal((await operations.read(nextAccepted.view.operationId))?.status,"complete");
 });
});
