import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import http from "node:http";
import type https from "node:https";
import test from "node:test";
import {Pool} from "pg";
import {emptyFilters} from "../src/domain/spatial";
import {prepareExecutorLoop} from "./executor-loop";
import {ExecutorLoopAdmissionInterrupted} from "./executor-loop-contract";
import {modelExecutionContext} from "./model-execution-context";
import {postgresTaskStore} from "./postgres-task-store";
import {productExecutorAdapters} from "./product-executor";
import {recoverProductPlanning} from "./product-planning-recovery";
import {closeRuntimeModelCapacity} from "./runtime-model-capacity";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {workspaceDiscoveryOperations} from "./workspace-discovery-operations";
import {workspaceResearchStateStore} from "./workspace-research-state";

const fixture=process.env.ONEEARTH_PRODUCT_PLANNING_TEST_DATABASE_URL;
test("startup reconciles a saved zero-operation decision with its original authority and never resends unknown model work",{skip:!fixture,timeout:30_000},async t=>{
 assert.ok(fixture);assert.equal(new URL(fixture).hostname,"127.0.0.1");
 assert.match(new URL(fixture).pathname,/^\/oneearth_product_planning_test_[a-f0-9]+$/u);
 const before=new Map(["ONEEARTH_RUNTIME_DATABASE_URL","ONEEARTH_EXECUTOR_LOOP_ENABLED","DEEPSEEK_API_KEY"].map(key=>[key,process.env[key]]));
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;process.env.ONEEARTH_EXECUTOR_LOOP_ENABLED="true";process.env.DEEPSEEK_API_KEY="FIXTURE_ONLY";
 const tasks=await postgresTaskStore("runtime"),db=new Pool({connectionString:fixture}),state=await workspaceResearchStateStore(new Pool({connectionString:fixture}));
 const discovery=workspaceDiscoveryOperations(tasks.operations,undefined,tasks.runtimeStatus,tasks.chat),calls:Array<{runId:string;query:string}>=[];
 const server=http.createServer(async(req,res)=>{
  const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
  const wire=JSON.parse(Buffer.concat(chunks).toString()),input=JSON.parse(wire.input[1].content[0].text.split("ONEEARTH_EXECUTOR_INPUT\n")[1]);calls.push(input.session);
  if(input.session.query==="unknown"){res.writeHead(429).end();return;}
  const text=JSON.stringify({kind:"operations",operations:[{query:"原决策首项"},{query:"原决策第二项"}]});
  res.writeHead(200,{"content-type":"text/event-stream"}).end("data: "+JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"one",output_index:0,content_index:0,text})+"\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
 });server.listen(0,"127.0.0.1");await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");
 const transport=((options:any,callback:any)=>http.request({...options,protocol:"http:",hostname:"127.0.0.1",port:address.port},callback)) as typeof https.request;
 const adapters=await productExecutorAdapters(tasks.operations,transport);assert.ok(adapters.codex);
 t.after(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await Promise.all([tasks.close(),db.end(),state.close(),closeRuntimeModelCapacity()]);
  for(const [key,value] of before)if(value===undefined)delete process.env[key];else process.env[key]=value;});
 await tasks.chat.acquire();
 async function pending(query:string){
  const id=randomUUID(),conversationId=randomUUID(),turnId=randomUUID(),key=randomBytes(32).toString("hex");
  const body:RuntimeTurnInput={query,conversationId,turnId,history:[],config:{executor:"codex",model:"deepseek-flash",provider:"deepseek"},
   context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"window-only"}}};
  const prep=await prepareExecutorLoop(id,body,key,adapters.codex!,tasks,{...discovery,admitExecutorCycleTool:async()=>{throw new ExecutorLoopAdmissionInterrupted("simulated API exit before first INSERT");}},state,{operations:tasks.operations});
  assert.ok("kind" in prep&&prep.kind==="foreground");if(!("kind" in prep)||prep.kind!=="foreground")throw Error("missing preparation");
  await tasks.chat.admit(id,body,20,{threadId:conversationId,turnId,fingerprint:"fixed-"+id},undefined,undefined,prep.executorAuthority);
  await assert.rejects(modelExecutionContext.run({role:"foreground",taskId:id,tasks},()=>prep.run(id,new AbortController().signal,()=>{})));
  assert.equal((await tasks.operations.listForRun(id)).length,0);assert.equal(calls.filter(x=>x.runId===id).length,1);return {id,body,key};
 }
 const zero=await pending("zero"),conflict=await pending("scope-conflict"),unknown=await pending("unknown"),cancelled=await pending("cancelled"),mismatch=await pending("identity-mismatch");
 await db.query("UPDATE runtime_product_executor_sessions SET identity=jsonb_set(identity,'{config,model}','\"changed\"') WHERE run_id=$1",[mismatch.id]);
 await state.apply(conflict.body.conversationId,{kind:"clear-research-range",actionId:randomUUID(),expectedRevision:0},{source:"workspace"});
 await tasks.operations.transaction(db=>tasks.chat.cancel(db,cancelled.id,{error:"cancelled",code:"cancelled"}));
 const count=calls.length;tasks.chat.release();await tasks.chat.acquire((id,body)=>recoverProductPlanning(tasks,discovery,adapters,id,body));
 assert.equal(calls.length,count,"startup must not issue any model request");
 const ops=await tasks.operations.listForRun(zero.id);assert.equal(ops.length,2);assert.deepEqual(ops.map(op=>op.input.executorCallId).sort(),["flash.0.0","flash.0.1"]);
 assert.equal(ops[0].input.researchRevision,0);assert.equal(ops[0].input.scope,undefined);assert.equal(ops[0].input.accessHash,ops[1].input.accessHash);
 assert.equal((await tasks.chat.get(zero.id))?.status,"queued");assert.equal((await tasks.operations.executorCycle(zero.id,0))?.ready,true);
 assert.equal((await db.query("SELECT count(*)::int AS count FROM runtime_tasks WHERE id=$1",[zero.id])).rows[0].count,1);
 assert.equal((await tasks.chat.terminal(conflict.id))?.code,"WORKSPACE_REVISION_CONFLICT");assert.equal((await tasks.operations.listForRun(conflict.id)).length,0);
 assert.equal((await tasks.chat.get(unknown.id))?.status,"running");assert.equal(await tasks.chat.terminal(unknown.id),undefined);
 assert.equal((await tasks.runtimeStatus!(unknown.id))?.runtimePhase?.phase,"waiting-executor");
 assert.equal((await tasks.chat.terminal(mismatch.id))?.code,"EXECUTOR_RESUME_BINDING_INVALID");assert.equal((await tasks.operations.listForRun(mismatch.id)).length,0);
 assert.equal((await tasks.operations.listForRun(unknown.id)).length,0);assert.equal((await db.query("SELECT state FROM runtime_product_executor_calls WHERE run_id=$1",[unknown.id])).rows[0].state,"started");
 assert.equal((await tasks.chat.get(cancelled.id))?.status,"cancelled");assert.equal((await tasks.operations.listForRun(cancelled.id)).length,0);
 for(const run of [zero,conflict,unknown,cancelled,mismatch])assert.doesNotMatch(JSON.stringify((await tasks.chat.get(run.id))!.body),new RegExp(run.key));
 tasks.chat.release();await tasks.chat.acquire((id,body)=>recoverProductPlanning(tasks,discovery,adapters,id,body));assert.equal(calls.length,count);
 assert.equal((await tasks.operations.listForRun(zero.id)).length,2);assert.equal((await tasks.chat.get(unknown.id))?.status,"running");
 assert.equal(await tasks.finish(unknown.id,"cancelled",{error:"researcher cancelled unknown",code:"cancelled"}),true);
 assert.equal((await tasks.runtimeStatus!(unknown.id))?.runtimePhase?.phase,"cancelled");
 tasks.chat.release();await tasks.chat.acquire((id,body)=>recoverProductPlanning(tasks,discovery,adapters,id,body));
 assert.equal(calls.length,count);assert.equal((await tasks.operations.listForRun(unknown.id)).length,0);
 assert.equal((await db.query("SELECT count(*)::int AS count FROM runtime_agui_events WHERE run_id=$1 AND event->>'type' IN ('RUN_FINISHED','RUN_ERROR')",[unknown.id])).rows[0].count,1);
 assert.equal((await db.query("SELECT count(*)::int AS count FROM runtime_agui_events WHERE run_id=$1 AND event->>'type' IN ('RUN_FINISHED','RUN_ERROR')",[conflict.id])).rows[0].count,1);
});
