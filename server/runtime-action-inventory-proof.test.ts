import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {Pool} from "pg";
import type {PoolClient} from "pg";
import {runtimeActionInventory} from "./runtime-action-inventory";
import {runtimeActionAdmission,runtimeActionDigest,runtimeActionRequestDigest,runtimeActionSchema,lockVerifiedActionInTransaction} from "./runtime-action-admission";
import {workspaceRangeActionDomain,workspaceResearchOperationReceipt,runWorkspaceResearchOperation} from "./workspace-research-operation";
import {workspaceResearchActionDigest} from "./workspace-research-state";
import {executorAccessHash} from "./executor-run-authority";
import {emptyFilters} from "../src/domain/spatial";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeTaskLease} from "./runtime-task-lease";
import type {RuntimeOperation,RuntimeOperationStep,RuntimeOperationsStore} from "./runtime-operations";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {ExecutorBinding,RuntimeActionContext} from "./runtime-action-domain";

function fixture(){
 const runId=randomUUID(),conversationId=randomUUID(),turnId=randomUUID(),operationId=randomUUID(),stepId=randomUUID(),actionId=randomUUID(),key="b".repeat(64);
 const body:RuntimeTurnInput={query:"清除当前研究范围",conversationId,turnId,history:[],config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},context:{filters:emptyFilters(),selection:null,caseId:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"fixture"}}};
 const binding:ExecutorBinding={version:2,originRunId:runId,originTurnId:turnId,sessionId:runId,conversationId,adapter:{kind:"codex",revision:"flash-structured.v2"},config:body.config,budgetOwnerId:runId,capabilities:["clear_research_range","present_catalogue"]};
 const sessionContext:RuntimeActionContext={operationId:runId,stepId:runId,actionId:"session",conversationId,accessHash:executorAccessHash(key),confirmed:true,body:structuredClone(body),executorBinding:binding,frozen:{researchRevision:0},rangeTargets:{"range:original":{capability:"clear_research_range",expectedRevision:0,targetActionId:null,explicitlyAuthorized:true}}};
 body.serverRuntimeAction={binding,context:sessionContext,phase:0};
 const context={...sessionContext,operationId,stepId,actionId,originRunId:runId,turnId};
 const action={capability:"clear_research_range" as const,targetRef:"range:original",expectedRevision:0},rangeAction={kind:"clear-research-range" as const,actionId,expectedRevision:0},beforeState={conversationId,revision:0,actionId:null,range:null};
 const preparation={kind:"workspace-research-range",input:{workspaceResearchAction:rangeAction,beforeState,stepId},checkpoint:{stepId},wait:{kind:"service" as const,stepId,request:{kind:"apply-workspace-research-range",actionId}}};
 const decision={status:200 as const,state:{conversationId,revision:1,actionId,range:null}},result={workspaceResearchDecision:decision,beforeRevision:0,beforeActionId:null,actionId,operationId,stepId};
 const ledger={operation_id:operationId,context,action,digest:runtimeActionDigest(action),request_digest:runtimeActionRequestDigest(context,action),preparation};
 const op:RuntimeOperation={type:"workspace-operation",operationId,conversationId,runId,turnId,kind:"workspace-research-range",status:"complete",input:{...structuredClone(preparation.input),runtimeAction:action,runtimeActionDigest:ledger.digest,accessHash:context.accessHash,executorCycle:0,executorCallOrder:0,executorSessionId:runId},result};
 const step:RuntimeOperationStep={...preparation.wait,operationId,ordinal:0,state:"received",receipt:{receiptId:randomUUID(),payload:structuredClone(result),receivedAt:Date.now(),late:false}};
 const saved={digest:workspaceResearchActionDigest(rangeAction),origin:{source:"operation",operationId,stepId},decision:structuredClone(decision)};
 const records={body:JSON.stringify(body),thread_id:conversationId,turn_id:turnId};
 const db={async query(sql:string){
  const rows=sql.includes("runtime_chat_messages m JOIN runtime_agui_runs")?[records]:sql.includes("runtime_executor_run_authority")?[{conversation_id:conversationId,turn_id:turnId,access_hash:sessionContext.accessHash}]:sql.includes("SELECT binding,context")?[{binding,context:sessionContext}]:sql.includes("runtime_model_budget_owners")?[{owner_id:runId}]:sql.includes("runtime_action_admissions")?[ledger]:sql.includes("runtime_workspace_research_actions")?[saved]:sql.includes("runtime_operation_steps")?[step]:[];
  return {rows,rowCount:rows.length};
 }} as unknown as PoolClient;
 const operations={transaction:async(fn:(db:PoolClient)=>unknown)=>fn(db),readInTransaction:async()=>op,stepsInTransaction:async()=>[step]} as unknown as RuntimeOperationsStore;
 const inventory=runtimeActionInventory(operations,{receipt:workspaceResearchOperationReceipt} as Parameters<typeof runtimeActionInventory>[1]);
 return {runId,conversationId,turnId,operationId,stepId,actionId,key,body,binding,context,sessionContext,ledger,op,step,saved,records,inventory};
}

test("inventory attests only the original completed range transaction and preserves its typed receipt",async()=>{
 const f=fixture(),value=await f.inventory.read(f.runId,f.operationId,f.key);
 assert.deepEqual(value?.researchTransition,{stepId:f.stepId,beforeRevision:0,beforeActionId:null,revision:1,actionId:f.actionId});
 assert.deepEqual(value?.receipt,workspaceResearchOperationReceipt(f.op));
 assert.equal((await f.inventory.list(f.runId,f.key))?.runtimeOperations[0].researchTransition?.actionId,f.actionId);
 for(const change of [
  (x:ReturnType<typeof fixture>)=>{x.op.status="failed";},
  (x:ReturnType<typeof fixture>)=>{x.op.status="cancelled";},
  (x:ReturnType<typeof fixture>)=>{x.step.receipt!.late=true;},
  (x:ReturnType<typeof fixture>)=>{x.step.kind="browser";},
  (x:ReturnType<typeof fixture>)=>{x.step.state="waiting";},
  (x:ReturnType<typeof fixture>)=>{x.step.receipt!.payload={...x.step.receipt!.payload,beforeActionId:randomUUID()};},
  (x:ReturnType<typeof fixture>)=>{x.saved.origin.operationId=randomUUID();},
  (x:ReturnType<typeof fixture>)=>{x.saved.digest="forged";},
  (x:ReturnType<typeof fixture>)=>{x.saved.decision.state.actionId=randomUUID();},
  (x:ReturnType<typeof fixture>)=>{x.op.result={...x.op.result,workspaceResearchDecision:{status:200}};},
  (x:ReturnType<typeof fixture>)=>{x.op.result={...x.op.result,beforeActionId:randomUUID()};},
  (x:ReturnType<typeof fixture>)=>{x.op.result={...x.op.result,stepId:randomUUID()};},
  (x:ReturnType<typeof fixture>)=>{x.op.input.beforeState={...x.op.input.beforeState as object,actionId:randomUUID()};},
  (x:ReturnType<typeof fixture>)=>{x.ledger.context={...x.context,frozen:{researchRevision:8}};},
  (x:ReturnType<typeof fixture>)=>{x.ledger.context={...x.context,rangeTargets:{"range:original":{capability:"clear_research_range",expectedRevision:0,targetActionId:randomUUID()}}};},
  (x:ReturnType<typeof fixture>)=>{x.ledger.context={...x.context,operationId:randomUUID()};},
  (x:ReturnType<typeof fixture>)=>{x.ledger.preparation.input.stepId=randomUUID();},
 ]){
  const bad=fixture();change(bad);assert.equal((await bad.inventory.read(bad.runId,bad.operationId,bad.key))?.researchTransition,undefined,change.toString());
 }
});
test("map freeze attests the original member admission, independent of the current range",async()=>{
 const f=fixture();f.op.kind="workspace-map";f.op.input.executorAction=true;f.ledger.preparation.kind="workspace-map";
 f.ledger.action={capability:"present_catalogue",targetRef:"catalogue:original",target:{}} as any;f.ledger.digest=runtimeActionDigest(f.ledger.action);f.op.input.runtimeAction=f.ledger.action;f.op.input.runtimeActionDigest=f.ledger.digest;f.ledger.context={...f.context,frozen:{researchRevision:7}};f.ledger.request_digest=runtimeActionRequestDigest(f.ledger.context,f.ledger.action);
 assert.equal((await f.inventory.read(f.runId,f.operationId,f.key))?.frozenResearchRevision,7);
 const mapAction=f.ledger.action;f.ledger.action={capability:"clear_research_range",targetRef:"range:original",expectedRevision:0};f.ledger.digest=runtimeActionDigest(f.ledger.action);f.op.input.runtimeAction=f.ledger.action;f.op.input.runtimeActionDigest=f.ledger.digest;f.ledger.request_digest=runtimeActionRequestDigest(f.ledger.context,f.ledger.action);
 assert.equal((await f.inventory.read(f.runId,f.operationId,f.key))?.frozenResearchRevision,undefined,"wrong capability cannot attest a map freeze");
 f.ledger.action=mapAction;f.ledger.digest=runtimeActionDigest(mapAction);f.op.input.runtimeAction=mapAction;f.op.input.runtimeActionDigest=f.ledger.digest;f.ledger.request_digest=runtimeActionRequestDigest(f.ledger.context,f.ledger.action);
 f.ledger.context={...f.ledger.context,frozen:{researchRevision:8}};assert.equal((await f.inventory.read(f.runId,f.operationId,f.key))?.frozenResearchRevision,undefined,"a changed ledger frozen context cannot reuse the sealed request digest");
 f.ledger.context={...f.context,frozen:{researchRevision:-1}};assert.equal((await f.inventory.read(f.runId,f.operationId,f.key))?.frozenResearchRevision,undefined);
 f.ledger.context={...f.context,originRunId:randomUUID()};assert.equal((await f.inventory.read(f.runId,f.operationId,f.key))?.frozenResearchRevision,undefined);
 assert.equal(await f.inventory.read(f.runId,f.operationId,"c".repeat(64)),undefined);
 assert.equal(await f.inventory.read(randomUUID(),f.operationId,f.key),undefined);
 f.ledger.action={...f.ledger.action,expectedRevision:9};assert.equal(await f.inventory.read(f.runId,f.operationId,f.key),undefined);
});

const database=process.env.ONEEARTH_SCOPE_PROOF_TEST_DATABASE_URL;
test("real PG original range receipt yields inventory proof; corrupted/late/foreign facts never do",{skip:!database,timeout:30000},async t=>{
 assert.ok(database);const url=new URL(database);assert.equal(url.host,"127.0.0.1:56578");assert.match(url.pathname,/^\/oneearth_scope_proof_test_[a-f0-9]+$/u);
 const previous=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=database;
 const tasks=await postgresTaskStore("runtime"),audit=new Pool({connectionString:database});
 t.after(async()=>{await tasks.close();await audit.end();if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=previous;});
 await tasks.operations.transaction(db=>db.query(runtimeActionSchema));await tasks.chat.acquire();
 const f=fixture(),admission=runtimeActionAdmission(tasks.operations,[workspaceRangeActionDomain(tasks.operations)]),inventory=runtimeActionInventory(tasks.operations,admission);
 await tasks.chat.admit(f.runId,f.body,20,{threadId:f.conversationId,turnId:f.turnId,fingerprint:f.runId},undefined,undefined,{accessHash:f.context.accessHash,sources:[]});
 const op=await tasks.operations.transaction(db=>admission.admit(db,"executor:"+f.runId+":0:flash.0.0",f.context,f.ledger.action,{executorSessionId:f.runId,executorCycle:0,executorCallOrder:0}));
 const claimed=await tasks.claim();assert.equal(claimed?.id,op.operationId);assert.ok(claimed?.lease);
 await runtimeTaskLease.run(claimed!.lease,()=>runWorkspaceResearchOperation(tasks.operations,op,new AbortController().signal,lockVerifiedActionInTransaction));
 const read=()=>inventory.read(f.runId,op.operationId,f.key),value=await read();
 assert.equal(value?.status,"complete");assert.deepEqual(value?.researchTransition,{stepId:f.stepId,beforeRevision:0,beforeActionId:null,revision:1,actionId:f.actionId});
 await audit.query("UPDATE runtime_action_admissions SET context=jsonb_set(context,'{frozen,researchRevision}','9') WHERE operation_id=$1",[op.operationId]);assert.equal((await read())?.researchTransition,undefined);
 await audit.query("UPDATE runtime_action_admissions SET context=$2 WHERE operation_id=$1",[op.operationId,f.context]);assert.deepEqual((await read())?.receipt,value!.receipt);
 assert.equal(await inventory.read(f.runId,op.operationId,"c".repeat(64)),undefined);
 assert.equal(await inventory.read(randomUUID(),op.operationId,f.key),undefined);
 const originalStep=(await audit.query("SELECT receipt FROM runtime_operation_steps WHERE operation_id=$1 AND step_id=$2",[op.operationId,f.stepId])).rows[0].receipt;
 await audit.query("UPDATE runtime_operation_steps SET receipt=jsonb_set(receipt,'{late}','true') WHERE operation_id=$1 AND step_id=$2",[op.operationId,f.stepId]);assert.equal((await read())?.researchTransition,undefined);
 await audit.query("UPDATE runtime_operation_steps SET receipt=$3 WHERE operation_id=$1 AND step_id=$2",[op.operationId,f.stepId,originalStep]);
 await audit.query("UPDATE runtime_operations SET result=jsonb_set(result,'{beforeActionId}',to_jsonb($2::text)) WHERE operation_id=$1",[op.operationId,randomUUID()]);assert.equal((await read())?.researchTransition,undefined);
 await audit.query("UPDATE runtime_operations SET result=$2 WHERE operation_id=$1",[op.operationId,(await tasks.operations.steps(op.operationId))[0].receipt!.payload]);
 assert.deepEqual((await read())?.researchTransition,value!.researchTransition);
 const saved=(await audit.query("SELECT origin FROM runtime_workspace_research_actions WHERE conversation_id=$1 AND action_id=$2",[f.conversationId,f.actionId])).rows[0].origin;
 await audit.query("UPDATE runtime_workspace_research_actions SET origin=$3 WHERE conversation_id=$1 AND action_id=$2",[f.conversationId,f.actionId,{...saved,operationId:randomUUID()}]);assert.equal((await read())?.researchTransition,undefined);
 await audit.query("UPDATE runtime_workspace_research_actions SET origin=$3 WHERE conversation_id=$1 AND action_id=$2",[f.conversationId,f.actionId,saved]);assert.deepEqual((await read())?.receipt,value?.receipt);
 const nextContext:RuntimeActionContext={...f.context,operationId:randomUUID(),stepId:randomUUID(),actionId:randomUUID(),frozen:{researchRevision:1},rangeTargets:{"range:next":{capability:"clear_research_range",expectedRevision:1,targetActionId:f.actionId,explicitlyAuthorized:true}}};
 const next=await tasks.operations.transaction(db=>admission.admit(db,"executor:"+f.runId+":1:flash.1.0",nextContext,{capability:"clear_research_range",targetRef:"range:next",expectedRevision:1},{executorSessionId:f.runId,executorCycle:1,executorCallOrder:0}));
 const nextClaim=await tasks.claim();assert.equal(nextClaim?.id,next.operationId);assert.ok(nextClaim?.lease);
 await runtimeTaskLease.run(nextClaim!.lease,()=>runWorkspaceResearchOperation(tasks.operations,next,new AbortController().signal,lockVerifiedActionInTransaction));
 assert.deepEqual((await inventory.read(f.runId,next.operationId,f.key))?.researchTransition,{stepId:nextContext.stepId,beforeRevision:1,beforeActionId:f.actionId,revision:2,actionId:nextContext.actionId});
 assert.deepEqual((await read())?.researchTransition,value!.researchTransition,"later current range cannot rewrite the original proof");

});
