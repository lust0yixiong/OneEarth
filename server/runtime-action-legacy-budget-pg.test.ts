import assert from "node:assert/strict";
import test from "node:test";
import {randomUUID} from "node:crypto";
import {Pool} from "pg";
import {postgresTaskStore} from "./postgres-task-store";
import {persistedLegacyExecutorContinuation} from "./runtime-action-legacy-continuation";
import {bindAgUiResume} from "./ag-ui-interrupt";
import {createClarificationPrompt} from "../src/domain/clarification";
import {emptyFilters} from "../src/domain/spatial";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
test("legacy original card claim, child registration and budget binding commit or roll back together",{skip:!fixture,timeout:30000},async t=>{
 assert.ok(fixture);assert.equal(new URL(fixture).hostname,"127.0.0.1");assert.match(new URL(fixture).pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const old=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;const tasks=await postgresTaskStore("runtime"),db=new Pool({connectionString:fixture});
 t.after(async()=>{await Promise.all([tasks.close(),db.end()]);if(old===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=old;});
 const conversationId=randomUUID();
 async function card(){const id=randomUUID(),body:RuntimeTurnInput={query:"原旧轮追问",conversationId,turnId:randomUUID(),history:[],config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},context:{filters:emptyFilters(),selection:null,caseId:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"fixture"}}};
  await tasks.chat.admit(id,body,20,{threadId:conversationId,turnId:body.turnId,fingerprint:id});
  const prompt=createClarificationPrompt("chat","请选择原方向",[{id:"original",label:"原方向"},{id:"other",label:"其他"}]);assert.ok(prompt);
  await tasks.chat.finish(id,"complete",{result:{message:prompt.question,clarification:true,clarificationPrompt:prompt}});
  const parent=await tasks.get(id),result=(await tasks.terminal(id))?.result as any;assert.ok(parent);const child={...body,turnId:randomUUID(),previousTaskId:id,query:"原方向"};
  const resume={interruptId:id,status:"resolved" as const,payload:{optionId:"original"}};const bound=await bindAgUiResume(tasks,child,resume);
  const binding=persistedLegacyExecutorContinuation(bound,parent,result);assert.ok(binding);return {id,body:bound,resume,budget:binding.budget};
 }
 const first=await card(),childId=randomUUID(),secondId=randomUUID(),secondBody={...first.body,turnId:randomUUID()};
 const contenders=await Promise.allSettled([
  tasks.chat.admit(childId,first.body,20,{threadId:conversationId,turnId:first.body.turnId,fingerprint:childId,resume:first.resume},undefined,undefined,undefined,first.budget),
  tasks.chat.admit(secondId,secondBody,20,{threadId:conversationId,turnId:secondBody.turnId,fingerprint:secondId,resume:first.resume},undefined,undefined,undefined,first.budget),
 ]);
 assert.equal(contenders.filter(result=>result.status==="fulfilled"&&result.value?.started).length,1);assert.equal(contenders.filter(result=>result.status==="rejected").length,1);
 const acceptedId=contenders[0].status==="fulfilled"?childId:secondId,deniedId=acceptedId===childId?secondId:childId;
 assert.equal((await db.query("SELECT owner_id FROM runtime_model_budget_owners WHERE execution_task_id=$1",[acceptedId])).rows[0]?.owner_id,first.id);
 assert.equal((await db.query("SELECT 1 FROM runtime_model_budget_owners WHERE execution_task_id=$1",[deniedId])).rowCount,0);assert.equal(await tasks.get(deniedId),undefined);
 await tasks.finish(acceptedId,"cancelled",{error:"fixture done",code:"cancelled"});
 const failed=await card(),badId=randomUUID(),turn=failed.body.turnId,changedId=randomUUID();
 await assert.rejects(tasks.chat.admit(changedId,{...failed.body,config:{executor:"claude",provider:"native",model:"new-profile"}},20,{threadId:conversationId,turnId:turn,fingerprint:changedId,resume:failed.resume},undefined,undefined,undefined,failed.budget),/原模型/);
 assert.equal(await tasks.get(changedId),undefined);assert.equal((await db.query("SELECT 1 FROM runtime_model_budget_owners WHERE execution_task_id=$1",[changedId])).rowCount,0);assert.equal((await tasks.chat.agUiInterrupt(failed.id))?.status,"pending");
 await assert.rejects(tasks.chat.admit(badId,failed.body,20,{threadId:conversationId,turnId:turn,fingerprint:badId,resume:failed.resume},undefined,undefined,undefined,{...failed.budget,parentBodyDigest:"wrong"}),/受理前已改变/);
 assert.equal(await tasks.get(badId),undefined);assert.equal((await db.query("SELECT 1 FROM runtime_model_budget_owners WHERE execution_task_id=$1",[badId])).rowCount,0);assert.equal((await tasks.chat.agUiInterrupt(failed.id))?.status,"pending");
 const limitedId=randomUUID();assert.equal(await tasks.chat.admit(limitedId,failed.body,0,{threadId:conversationId,turnId:turn,fingerprint:limitedId,resume:failed.resume},undefined,undefined,undefined,failed.budget),undefined);
 assert.equal((await db.query("SELECT 1 FROM runtime_model_budget_owners WHERE execution_task_id=$1",[limitedId])).rowCount,0);assert.equal((await tasks.chat.agUiInterrupt(failed.id))?.status,"pending");
 const retry=await tasks.chat.admit(badId,failed.body,20,{threadId:conversationId,turnId:turn,fingerprint:badId,resume:failed.resume},undefined,undefined,undefined,failed.budget);assert.equal(retry?.started,true);
 assert.equal((await db.query("SELECT owner_id FROM runtime_model_budget_owners WHERE execution_task_id=$1",[badId])).rows[0]?.owner_id,failed.id);await tasks.finish(badId,"cancelled",{error:"fixture done",code:"cancelled"});
});
