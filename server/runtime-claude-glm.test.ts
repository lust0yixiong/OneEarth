import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {readRuntimeExecutorCatalog} from "../src/domain/runtime-executor-client";
import {createRuntimeActionRegistry,flashRuntimeActionAdapters} from "./runtime-action-registry";
import {loadRuntimeModelCatalog,claudeGlmAdapterId,runtimeModelEndpoint} from "./runtime-model-catalog";
import {evidenceContinuityRevision} from "./research-summary";
import type {ExecutorBinding} from "./runtime-action-domain";
import {reserveRuntimeModelRequest,runtimeModelBudgetSchema} from "./runtime-model-budget";

const selection={executorId:"claude",modelServiceId:"zhipu",modelId:"glm-5.4"} as const;
const config={executor:"claude",model:"glm-5.4",modelServiceId:"zhipu",adapterId:claudeGlmAdapterId,provider:"native"} as const;
const deployment={ONEEARTH_CLAUDE_GLM_DEFAULT:"true",ZHIPU_API_KEY:"fixture-zhipu-only",DEEPSEEK_API_KEY:"fixture-other-only"};
function fixture(options:NodeJS.ProcessEnv){
 const catalog=loadRuntimeModelCatalog(options);
 // No CLI launch or real credentials in these selection tests. Exercise the
 // configured model credential check independently of the host's CLI install.
 const adapters=flashRuntimeActionAdapters(undefined,catalog).map(adapter=>adapter.capabilities.identity.id===claudeGlmAdapterId?
  {...adapter,available:()=>({available:true})}:adapter);
 return {catalog,adapters,registry:createRuntimeActionRegistry(adapters,catalog)};
}

test("opt-in Claude GLM uses a distinct CLI identity with the original v12 decision capabilities",()=>{
 const {catalog,registry,adapters}=fixture(deployment);
 const list={profiles:registry.profiles(),models:registry.models(),executors:registry.executors()};
 const [profile]=readRuntimeExecutorCatalog(list).profiles;
 assert.deepEqual(profile.selection,selection);
 assert.deepEqual(profile.config,config);
 assert.equal(profile.isDefault,true);
 assert.equal(profile.effort,"xhigh");
 assert.equal(profile.adapter.id,claudeGlmAdapterId);
 assert.equal(profile.adapter.revision,evidenceContinuityRevision);
 assert.equal(profile.usageSource,"cli-observed");
 assert.equal(profile.stopMode,"local-process-group");
 assert.equal(list.profiles.filter(p=>p.isDefault).length,1);
 assert.doesNotMatch(JSON.stringify(list),/fixture-|ZHIPU_API_KEY|bigmodel\.cn/);
 assert.equal(runtimeModelEndpoint(catalog.get("zhipu","glm-5.4")!).href,"https://open.bigmodel.cn/api/anthropic/v1/messages");
 assert.deepEqual(registry.configForSelection(selection),config);
 const glm=registry.select(config);
 const flash=adapters.find(item=>item.capabilities.identity.id==="flash-structured"&&item.capabilities.identity.revision===evidenceContinuityRevision)!;
 assert.deepEqual(glm.capabilities.actions,flash.capabilities.actions);
 assert.deepEqual(glm.capabilities.inputs,flash.capabilities.inputs);
 assert.equal(glm.capabilities.tools,"structured-decision");
 assert.equal(glm.capabilities.transport,"claude-stream-json");
 assert.equal(registry.configForSelection({executorId:"oneearth",modelServiceId:"deepseek",modelId:"deepseek-flash"}).executor,"codex");
 const metadata=glm.bindingMetadata!(config);
 const id=randomUUID();
 const binding:ExecutorBinding={version:2,originRunId:id,originTurnId:randomUUID(),sessionId:id,conversationId:randomUUID(),
  config,adapter:{kind:"claude",...profile.adapter,metadata},budgetOwnerId:id,capabilities:["find_materials"]};
 assert.equal(registry.resolve(binding),glm);
 registry.requireResume(binding);
 assert.throws(()=>registry.requireResume({...binding,adapter:{...binding.adapter,metadata:{...metadata,effort:"low"}}}),{code:"EXECUTOR_MODEL_BINDING_CHANGED"});
 assert.throws(()=>registry.requireResume({...binding,config:{...config,modelServiceId:"other"}}),{code:"EXECUTOR_MODEL_BINDING_CHANGED"});
 assert.throws(()=>registry.requireResume({...binding,adapter:{...binding.adapter,revision:"flash-structured.v13"}}),{code:"EXECUTOR_MODEL_BINDING_CHANGED"});
});

test("missing credentials, switch off, and mismatched model/adapter never select another executor",()=>{
 const disabled=fixture({...deployment,ONEEARTH_CLAUDE_GLM_DEFAULT:"false"});
 assert.equal(disabled.catalog.get("zhipu","glm-5.4"),undefined);
 assert.throws(()=>disabled.registry.configForSelection(selection),{code:"EXECUTOR_COMBINATION_UNSUPPORTED"});
 const missing=fixture({...deployment,ZHIPU_API_KEY:" "});
 assert.equal(missing.registry.profiles()[0].availability.state,"unavailable");
 assert.throws(()=>missing.registry.configForSelection(selection),{code:"EXECUTOR_ADAPTER_UNAVAILABLE"});
 const {registry}=fixture(deployment);
 for(const modified of [{executor:"codex" as const},{endpoint:"https://localhost"},{modelServiceId:"deepseek"},{provider:"custom" as const},{adapterId:"flash-structured"}])
  assert.throws(()=>registry.select({...config,...modified}),{code:"EXECUTOR_COMBINATION_UNSUPPORTED"});
 assert.throws(()=>registry.configForSelection({...selection,executorId:"oneearth"}),{code:"EXECUTOR_COMBINATION_UNSUPPORTED"});
});

test("a GLM relay receipt is counted once under the original phase and cannot use a Responses receipt",async()=>{
 const db=new PGlite();
 try{
  await db.exec(runtimeModelBudgetSchema+`
   CREATE TABLE runtime_model_slots(slot integer,owner uuid,task_id uuid,lease_until bigint);
   CREATE TABLE runtime_action_sessions(session_id uuid,active_run_id uuid,binding jsonb);
   CREATE TABLE runtime_action_calls(session_id uuid,phase integer,state text,decision jsonb,error jsonb);`);
  const pool={query:(sql:string,args:unknown[])=>db.query(sql,args).then(result=>({...result,rowCount:result.affectedRows}))} as unknown as Parameters<typeof reserveRuntimeModelRequest>[0];
  const runId=randomUUID(),owner=randomUUID(),sessionId=randomUUID(),lease={slot:1,owner:randomUUID()};
  const binding={budgetOwnerId:owner,config,adapter:{id:claudeGlmAdapterId,revision:evidenceContinuityRevision,kind:"claude"}};
  await db.query("INSERT INTO runtime_model_slots VALUES (1,$1,$2,9999999999999)",[lease.owner,runId]);
  await db.query("INSERT INTO runtime_model_budget_owners VALUES ($1,$2)",[runId,owner]);
  await db.query("INSERT INTO runtime_action_sessions VALUES ($1,$2,$3)",[sessionId,runId,binding]);
  await db.query("INSERT INTO runtime_action_calls VALUES ($1,1,'started',NULL,NULL)",[sessionId]);
  const phase={sessionId,phase:1,budgetOwnerId:owner};
  const data=Buffer.from('{"model":"glm-5.4"}');
  const reserve=(kind:"responses-api"|"claude-messages")=>reserveRuntimeModelRequest(pool,runId,data,kind,lease,phase);
  await assert.rejects(reserve("responses-api"),/预算/);
  const reservation=await reserve("claude-messages");
  await reservation.recordHttpDelivery!({state:"http-response",status:200,outcome:"completed"},{inputTokens:13,outputTokens:7});
  await assert.rejects(reserve("claude-messages"),/unique|duplicate/i);
  const {rows}=await db.query("SELECT task_id,execution_task_id,transport,action_phase,input_bytes,http_delivery->>'outcome' AS outcome FROM runtime_model_request_receipts");
  assert.deepEqual(rows,[{task_id:owner,execution_task_id:runId,transport:"claude-messages",action_phase:1,input_bytes:data.length,outcome:"completed"}]);
 }finally{await db.close();}
});
