import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import express from "express";
import {Pool} from "pg";
import {scopedQuestionContext} from "../src/domain/question-scope";
import {agUiWorkbench} from "./ag-ui-workbench";
import {modelExecutionContext} from "./model-execution-context";
import {postgresTaskStore} from "./postgres-task-store";
import type {RuntimeActionAdapter} from "./runtime-action-adapter-contract";
import {runtimeActionLoop} from "./runtime-action-loop";
import {createRuntimeActionRegistry} from "./runtime-action-registry";
import {runtimeModelBudgetSchema} from "./runtime-model-budget";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {workspaceResearchStateStore} from "./workspace-research-state";

const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;

test("Runtime API upgrades the request ledger before restoring an old planning call",{skip:!fixture,timeout:15_000},async t=>{
 assert.ok(fixture);
 const url=new URL(fixture);
 assert.equal(url.hostname,"127.0.0.1");
 assert.match(url.pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const admin=new Pool({connectionString:fixture});
 t.after(()=>admin.end());
 for(const oldSchema of ["unbound receipt and missing phase columns","missing receipt table"]){
  await t.test(oldSchema,async t=>{
   const schema="rejection_upgrade_"+randomUUID().replaceAll("-","");
   await admin.query(`CREATE SCHEMA "${schema}"`);
   const isolated=new URL(fixture);isolated.searchParams.set("options","-c search_path="+schema);
   const old=process.env.ONEEARTH_RUNTIME_DATABASE_URL;
   process.env.ONEEARTH_RUNTIME_DATABASE_URL=isolated.href;
   const db=new Pool({connectionString:isolated.href}),research=await workspaceResearchStateStore();
   let api:Awaited<ReturnType<typeof startStore>>|undefined;
   let chat:Awaited<ReturnType<typeof agUiWorkbench>>|undefined;
   function startStore(){return postgresTaskStore("runtime");}
   t.after(async()=>{
    await chat?.close();
    await Promise.all([api?.close(),research.close(),db.end()]);
    if(old===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;
    else process.env.ONEEARTH_RUNTIME_DATABASE_URL=old;
    await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
   });
   let dispatches=0,recoveries=0;
   const adapter:RuntimeActionAdapter={
    capabilities:{identity:{id:"upgrade-fixture",revision:"test.v1"},executor:"codex",transport:"flash-structured",
     actions:[],inputs:["query"],tools:"structured-decision",continuation:"full-current-receipts",recovery:"application-checkpoint-only",
     stop:"abort-http",usage:"provider-response",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},
    accepts:()=>true,available:()=>({available:true}),
    async decide(){dispatches++;throw Error("The original fixture has an unresolved phase.");},
   };
   const registry=createRuntimeActionRegistry([adapter]);
   const createLoop=(store:Awaited<ReturnType<typeof startStore>>)=>runtimeActionLoop(store,[],async()=>({}),undefined,undefined,registry);
   api=await startStore();
   await api.chat.acquire();
   const original=await createLoop(api);
   const id=randomUUID(),body:RuntimeTurnInput={query:"Previous unresolved research request.",conversationId:randomUUID(),turnId:randomUUID(),
    history:[],context:scopedQuestionContext([],null),config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"}};
   const prepared=await original.prepare(id,body,randomBytes(32).toString("hex"),research);
   assert.ok("kind" in prepared&&prepared.kind==="foreground");
   await api.chat.admit(id,body,4,{threadId:body.conversationId,turnId:body.turnId,fingerprint:id},undefined,undefined,prepared.executorAuthority);
   // This old database has a planning message and a reserved call, but no worker handoff.
   const oldHandoff=t.mock.method(api.chat,"promote",async()=>false);
   const out=await modelExecutionContext.run({role:"foreground",taskId:id,tasks:api},()=>prepared.run(id,new AbortController().signal,()=>{}));
   oldHandoff.mock.restore();
   assert.equal(out.kind,"handed-off");assert.equal(dispatches,1);
   await api.close();api=undefined;
   // Seed an older schema without ever initializing the model capacity table.
   await db.query(runtimeModelBudgetSchema);
   if(oldSchema==="missing receipt table"){
    await db.query("DROP TABLE runtime_model_request_receipts");
   }else{
    await db.query("ALTER TABLE runtime_model_request_receipts DROP COLUMN action_session_id, DROP COLUMN action_phase");
    await db.query("INSERT INTO runtime_model_budgets(task_id,requests,input_bytes) VALUES($1,1,64)",[id]);
    await db.query(`INSERT INTO runtime_model_request_receipts(id,task_id,ordinal,transport,input_bytes,input_sha256,execution_task_id,http_delivery)
     VALUES($1,$2,1,'responses-api',64,$3,$2,$4)`,[randomUUID(),id,"b".repeat(64),{state:"http-response",status:503,outcome:"rejected"}]);
   }

   api=await startStore();
   const replacement=await createLoop(api);
   chat=await agUiWorkbench(express(),api,async()=>assert.fail("Upgrade recovery does not newly prepare a user request"),
    undefined,undefined,undefined,false,undefined,undefined,undefined,undefined,async(runId,input)=>{
     recoveries++;
     return replacement.recoverPlanning(runId,input);
    });
   assert.equal(recoveries,1);
   assert.equal(dispatches,1);
   assert.equal((await api.get(id))?.status,"running");
   assert.equal((await db.query("SELECT error FROM runtime_action_calls WHERE session_id=$1 AND phase=0",[id])).rows[0]?.error,null);
   assert.equal((await db.query("SELECT to_regclass('runtime_model_slots') AS slots")).rows[0]?.slots,null);
   const {rows}=await db.query("SELECT action_session_id,action_phase,http_delivery FROM runtime_model_request_receipts WHERE execution_task_id=$1",[id]);
   assert.deepEqual(rows,oldSchema==="missing receipt table"?[]:[{action_session_id:null,action_phase:null,
    http_delivery:{state:"http-response",status:503,outcome:"rejected"}}]);
   assert.equal(await api.finish(id,"cancelled",{error:"Fixture cancellation",code:"cancelled"}),true);
   assert.equal((await api.get(id))?.status,"cancelled");
  });
 }
});
