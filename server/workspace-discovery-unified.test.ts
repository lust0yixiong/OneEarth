import assert from "node:assert/strict";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import {Pool} from "pg";
import {postgresTaskStore} from "./postgres-task-store";
import {workspaceRangeActionDomain} from "./workspace-research-operation";
import {workspaceResearchStateStore} from "./workspace-research-state";
import {workspaceDiscoveryOperations,WorkspaceDiscoveryConflict} from "./workspace-discovery-operations";
import {discoveryActionDomain} from "./workspace-discovery-action-domain";
import {discoveryActionDomain as registeredDiscoveryDomain} from "./runtime-action-loop";
import {lockVerifiedActionInTransaction,runtimeActionAdmission} from "./runtime-action-admission";
import {runWorkspaceDiscoveryOperation} from "./workspace-discovery-worker";
import {runtimeTaskLease} from "./runtime-task-lease";
const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
test("new discovery facade shares admission; failed transaction, legacy replay and worker fence retain original authority",{skip:!fixture,timeout:15000},async t=>{
 assert.ok(fixture);assert.equal(new URL(fixture).host,"127.0.0.1:56578");assert.match(new URL(fixture).pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const before=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 const tasks=await postgresTaskStore("runtime"),db=new Pool({connectionString:fixture}),research=await workspaceResearchStateStore(new Pool({connectionString:fixture}));
 t.after(async()=>{await Promise.all([tasks.close(),db.end(),research.close()]);if(before===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=before;});
 assert.equal(registeredDiscoveryDomain,discoveryActionDomain);
 const admission=runtimeActionAdmission(tasks.operations,[discoveryActionDomain,workspaceRangeActionDomain(tasks.operations)]),facade=workspaceDiscoveryOperations(tasks.operations,undefined,undefined,undefined,admission);
 const conversationId=randomUUID(),key=randomBytes(32).toString("hex"),action={kind:"discover-materials" as const,actionId:randomUUID(),expectedRevision:0,query:"原始公开资料"};
 await assert.rejects(tasks.operations.transaction(async tx=>{await facade.admitInTransaction(tx,conversationId,action,key);throw Error("forced before transaction commit");}),/forced/u);
 for(const table of ["runtime_operations","runtime_action_admissions","runtime_workspace_research_actions"])assert.equal((await db.query("SELECT count(*)::int n FROM "+table)).rows[0].n,0);
 const accepted=await facade.admit(conversationId,action,key),op=await tasks.operations.read(accepted.operationId);assert.ok(op);
 const atomic=(await db.query(`SELECT a.identity,a.confirmation,a.xmin::text=old.xmin::text AND a.xmin::text=o.admission_transaction::text AS same_transaction FROM runtime_action_admissions a JOIN runtime_operations o ON o.operation_id=a.operation_id JOIN runtime_workspace_research_actions old ON old.conversation_id=a.conversation_id AND old.action_id=$2 WHERE a.operation_id=$1`,[op.operationId,action.actionId])).rows[0];
 assert.equal(atomic.same_transaction,true);assert.equal(atomic.identity,"ui:"+conversationId+":"+action.actionId);assert.equal(atomic.confirmation.kind,"explicit-ui");
 await assert.rejects(facade.admit(conversationId,action,"c".repeat(64)),(e:unknown)=>e instanceof WorkspaceDiscoveryConflict&&e.status===404);
 await assert.rejects(facade.admit(conversationId,{...action,query:"另一份提交"},key),(e:unknown)=>e instanceof WorkspaceDiscoveryConflict&&e.status===409);
 // Common stable identity prevents cross-capability duplicate admission, too.
 await assert.rejects(tasks.operations.transaction(tx=>admission.admit(tx,atomic.identity,{operationId:randomUUID(),stepId:randomUUID(),conversationId,actionId:action.actionId,accessHash:digest(key),request:{kind:"clear-research-range",actionId:action.actionId,expectedRevision:0},confirmed:true,frozen:{researchRevision:0}},{capability:"clear_research_range",targetRef:"other",expectedRevision:0})),/另一份|不一致/u);
 const claimed=await tasks.claim();assert.equal(claimed?.id,op.operationId);assert.ok(claimed?.lease);
 await runtimeTaskLease.run(claimed!.lease,async()=>{
  assert.equal(await tasks.operations.transaction(tx=>lockVerifiedActionInTransaction(tx,op)),true);
  const tampered={...op,input:{...op.input,query:"tampered"}};
  assert.equal(await tasks.operations.transaction(tx=>lockVerifiedActionInTransaction(tx,tampered)),false);
  const guardedStore={...tasks.operations,prepareDispatch:async()=>assert.fail("new UI ledger guard must reject before dispatch")};
  await runWorkspaceDiscoveryOperation({tasks,coverage:async()=>assert.fail("unverified scope must not dispatch")},guardedStore,tampered,new AbortController().signal);
  assert.equal((await tasks.operations.read(op.operationId))?.status,"running");
  assert.equal(await runtimeTaskLease.run({...claimed!.lease!,fence:claimed!.lease!.fence+1},()=>tasks.operations.transaction(tx=>lockVerifiedActionInTransaction(tx,op))),false);
 });
 await facade.cancel(conversationId,op.operationId,key);assert.equal((await tasks.operations.read(op.operationId))?.status,"cancelled");
 assert.equal(await runtimeTaskLease.run(claimed!.lease,()=>tasks.operations.transaction(tx=>lockVerifiedActionInTransaction(tx,op))),false);
 assert.deepEqual(await facade.admit(conversationId,action,key),accepted);
 const pendingRangeActionId=randomUUID();
 const pendingRange=await tasks.operations.transaction(tx=>admission.admit(tx,"ui:"+conversationId+":"+pendingRangeActionId,{operationId:randomUUID(),stepId:randomUUID(),conversationId,actionId:pendingRangeActionId,accessHash:digest(key),request:{kind:"clear-research-range",actionId:pendingRangeActionId,expectedRevision:0},confirmed:true,frozen:{researchRevision:0}},{capability:"clear_research_range",targetRef:"ui:"+pendingRangeActionId,expectedRevision:0},{},"explicit-ui"));
 await assert.rejects(facade.admit(conversationId,{...action,actionId:pendingRangeActionId},key),(e:unknown)=>e instanceof WorkspaceDiscoveryConflict&&e.status===409,"pending other-capability common ledger conflicts even before its legacy business mapping exists");
 await tasks.operations.cancel(pendingRange.operationId);

 // A genuinely pre-existing operation has only its legacy mapping. Replaying
 // it preserves its original key/result and never invents a v2 grant ledger.
 const legacyAction={...action,actionId:randomUUID(),query:"原已受理旧发现"},legacyId=randomUUID(),stepId=randomUUID();
 const legacy={operationId:legacyId,conversationId,actionId:legacyAction.actionId,status:"queued"};
 await tasks.operations.transaction(async tx=>{await tasks.operations.createInTransaction(tx,{operationId:legacyId,conversationId,kind:"discover-materials",input:{actionId:legacyAction.actionId,query:legacyAction.query,researchRevision:0,accessHash:digest(key)},checkpoint:{stepId,phase:"discover"},wait:{stepId,kind:"service",request:{capability:"discover-materials"}},wakeAt:Date.now()});await tx.query("INSERT INTO runtime_workspace_research_actions(conversation_id,action_id,digest,origin,decision) VALUES($1,$2,$3,$4,$5)",[conversationId,legacyAction.actionId,digest(JSON.stringify(legacyAction)),{source:"workspace"},legacy]);});
 assert.deepEqual(await facade.admit(conversationId,legacyAction,key),legacy);
 await assert.rejects(facade.admit(conversationId,legacyAction,"d".repeat(64)),(e:unknown)=>e instanceof WorkspaceDiscoveryConflict&&e.status===404);
 assert.equal((await db.query("SELECT count(*)::int n FROM runtime_action_admissions WHERE operation_id=$1",[legacyId])).rows[0].n,0);
 assert.equal((await tasks.operations.read(legacyId))?.input.runtimeActionIdentity,undefined);
});
