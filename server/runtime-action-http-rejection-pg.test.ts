import type {Payload} from "./task-store";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import http from "node:http";
import type https from "node:https";
import {setTimeout as pause} from "node:timers/promises";
import test from "node:test";
import express from "express";
import {Pool} from "pg";
import {emptyFilters} from "../src/domain/spatial";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {agUiWorkbench} from "./ag-ui-workbench";
import {modelHttpRejectionCode,modelResponsesTerminalCode,modelResponsesTerminalMessage,rejectedModelHttpStatus} from "./model-request-delivery";
import {postgresTaskStore} from "./postgres-task-store";
import type {RuntimeActionAdapter} from "./runtime-action-adapter-contract";
import {runtimeActionLoop} from "./runtime-action-loop";
import type {RuntimeActionPublicInput} from "./runtime-action-public-input";
import {createRuntimeActionRegistry,flashRuntimeActionAdapters} from "./runtime-action-registry";
import {closeRuntimeModelCapacity} from "./runtime-model-capacity";
import type {RuntimeServices} from "./runtime-turn";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {runtimeWorkerRunner} from "./runtime-worker-runner";
import {taskStatusRoutes,workTasks} from "./task-store";
import {workspaceResearchStateStore} from "./workspace-research-state";

const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
const errorBody="PRIVATE SUPPLIER ERROR BODY";
const outcomes={
 "provider failed":"provider-failed","provider incomplete":"provider-incomplete","empty completed":"completed-empty",
 "recover provider failed":"provider-failed","recover provider incomplete":"provider-incomplete","recover empty":"completed-empty",
} as const;
type FixedOutcome=typeof outcomes[keyof typeof outcomes];
const nativeAdapter:RuntimeActionAdapter={
 capabilities:{identity:{id:"rejection-control",revision:"test.native"},executor:"codex",transport:"codex-app-server",
  actions:[],inputs:["query"],tools:"native-mcp",continuation:"full-current-receipts",recovery:"application-checkpoint-only",
  stop:"local-process-group",usage:"cli-observed",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},
 accepts:config=>config.adapterId==="rejection-control",available:()=>({available:true}),
 async decide(){throw Error("Native CLI diagnostic: HTTP 503");},
};

test("only bounded final HTTP rejection headers qualify as a direct rejection",()=>{
 for(const status of [300,401,429,503,599])
  assert.equal(rejectedModelHttpStatus({state:"http-response",status,outcome:"rejected"}),status);
 for(const status of [199,200,204,600,"503",NaN])
  assert.equal(rejectedModelHttpStatus({state:"http-response",status,outcome:"rejected"}),undefined);
 assert.equal(rejectedModelHttpStatus({state:"http-response",status:503,outcome:"incomplete"}),undefined);
});

test("bound direct HTTP rejection and Responses terminal settle the original AG-UI phase without redispatch",{skip:!fixture,timeout:30_000},async t=>{
 assert.ok(fixture);
 const url=new URL(fixture);
 assert.equal(url.hostname,"127.0.0.1");assert.match(url.pathname,/^\/oneearth_action_loop_test_[a-f0-9]+$/u);
 const env=new Map<string,string|undefined>();
 const set=(key:string,value:string)=>{env.set(key,process.env[key]);process.env[key]=value;};
 set("ONEEARTH_RUNTIME_DATABASE_URL",fixture);
 set("ONEEARTH_EXECUTOR_LOOP_ENABLED","true");
 set("DEEPSEEK_API_KEY","FIXTURE_ONLY");
 const api=await postgresTaskStore("runtime"),worker=await postgresTaskStore("runtime"),replacement=await postgresTaskStore("runtime");
 const db=new Pool({connectionString:fixture}),research=await workspaceResearchStateStore();
 // Keep all deliberately interrupted phases available to the same replacement
 // API. The production foreground admission ceiling is separate from recovery.
 const admit=api.chat.admit;
 t.mock.method(api.chat,"admit",(...args:Parameters<typeof admit>)=>{args[2]=8;return admit(...args);});
 const app=express();app.use(express.json({type:["application/a2a+json","application/json"]}));
 const sends=new Map<string,number>();
 let releaseCancel=()=>{};
 const cancelGate=new Promise<void>(resolve=>{releaseCancel=resolve;});
 app.post("/responses",async(req,res)=>{
  const [,input]=req.body.input[1].content[0].text.split("ONEEARTH_EXECUTOR_INPUT\n");
  const visible=JSON.parse(input) as RuntimeActionPublicInput;
  const key=visible.query+":"+visible.phase;sends.set(key,(sends.get(key)??0)+1);
  if(visible.query==="unknown socket"){req.socket.destroy();return;}
  if(visible.query==="interrupted stream"){
   res.type("text/event-stream").end("data: "+JSON.stringify({type:"response.output_text.delta",sequence_number:0,item_id:"one",
    output_index:0,content_index:0,delta:"unfinished"})+"\n\n");return;
  }
  const outcome=outcomes[visible.query as keyof typeof outcomes];
  if(outcome||visible.query==="mismatched terminal"){
   const frame=(value:unknown)=>"data: "+JSON.stringify(value)+"\n\n";
   const id="resp_fixture_original",status=outcome==="provider-incomplete"?"incomplete":outcome==="completed-empty"?"completed":"failed";
   const first=frame({type:"response.created",sequence_number:0,response:{id,status:"in_progress"}});
   const last=frame({type:"response."+status,sequence_number:1,response:{id:visible.query==="mismatched terminal"?"resp_fixture_foreign":id,
    status,output:[],usage:{input_tokens:19,output_tokens:0,total_tokens:19},
    ...(status==="failed"?{error:{message:errorBody}}:status==="incomplete"?{incomplete_details:{reason:errorBody}}:{})}});
   res.type("text/event-stream").end(first+last);return;
  }
  if(visible.query==="cancel before response")await cancelGate;
  if(visible.query!=="parallel success"&&(!["later phase","clarify to reject"].includes(visible.query??"")||visible.phase===1)){
   if(!res.destroyed)res.status(visible.query==="parallel rejection"?429:503).json({error:errorBody});
   return;
  }
  const decision=visible.query==="later phase"
   ?{kind:"operations",operations:[{action:{capability:"find_materials",query:"Fixed directory query"}}]}
   :visible.query==="clarify to reject"?{kind:"clarify",message:"Which direction should I continue?",options:["First direction","Second direction"]}
   :{kind:"answer",message:"Controlled success."};
  res.type("text/event-stream").end("data: "+JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"one",
   output_index:0,content_index:0,text:JSON.stringify(decision)})+"\n\ndata: "+
   JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
 });
 app.post("/message:send",(req,res)=>{
  assert.equal(req.body.message.parts[0].data.input.query,"Fixed directory query");
  const taskId=randomUUID(),result={plan:{},papers:[],haina:[],searches:[],issues:[],
   sourceStatus:[{source:"固定目录",status:"done",count:0,detail:""}]};
  res.type("application/a2a+json").json({task:{id:taskId,contextId:taskId,status:{state:"TASK_STATE_COMPLETED"},
   artifacts:[{artifactId:taskId+":1",parts:[{data:{kind:"oneearth.discovery.event.v1",event:{seq:1,result}}}]}]}});
 });
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");
 const address=server.address();assert.ok(address&&typeof address!=="string");
 const origin="http://127.0.0.1:"+address.port;set("ONEEARTH_DISCOVERY_URL",origin);
 const transport=((options:http.RequestOptions,reply:(r:http.IncomingMessage)=>void)=>
  http.request({...options,protocol:"http:",hostname:"127.0.0.1",port:address.port,path:"/responses"},reply)) as typeof https.request;
 const registry=createRuntimeActionRegistry([...flashRuntimeActionAdapters(transport),nativeAdapter]);
 const createLoop=(tasks:typeof api)=>runtimeActionLoop(tasks,[],async()=>({}),undefined,transport,registry);
 const loop=await createLoop(api),workerLoop=await createLoop(worker),recoveryLoop=await createLoop(replacement);
 const chat=await agUiWorkbench(app,api,(id,input,_case,_layer,key,sources)=>loop.prepare(id,input as RuntimeTurnInput,key!,research,sources),
  undefined,undefined,research,false,undefined,undefined,loop.enabled,api.operations);
 taskStatusRoutes(app,"/api/tasks",api,{onCancelled:id=>chat.cancel(id)});
 const runner=runtimeWorkerRunner({tasks:worker,coverage:()=>assert.fail("Unscoped fixture")} as unknown as RuntimeServices,
  undefined,{operations:worker.operations,runtimeActions:workerLoop});
 const stop=await workTasks(worker,runner.run,{maintenance:runner.maintenance});
 t.after(async()=>{
  releaseCancel();await stop();await chat.close();
  server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
  await Promise.all([api.close(),worker.close(),replacement.close(),research.close(),db.end(),closeRuntimeModelCapacity()]);
  for(const [key,value] of env){if(value===undefined)delete process.env[key];else process.env[key]=value;}
 });
 // Fail the phase write after the real committed transport receipt, simulating
 // an API exiting in that window without fabricating request evidence.
 await db.query(`
  CREATE FUNCTION fixture_fail_phase_write() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
   IF NEW.error->>'code' IN ('EXECUTOR_HTTP_RESPONSE_REJECTED','EXECUTOR_RESPONSES_TERMINAL_FAILURE','EXECUTOR_DECISION_INVALID')
    AND OLD.input#>>'{context,body,query}' IN ('recover exact','legacy unbound','recover provider failed','recover provider incomplete','recover empty')
    THEN RAISE EXCEPTION 'fixture interrupted phase write'; END IF;
   RETURN NEW;
  END $$;
  CREATE TRIGGER fixture_phase_write BEFORE UPDATE ON runtime_action_calls
   FOR EACH ROW EXECUTE FUNCTION fixture_fail_phase_write();
 `);
 async function submit(query:string,native=false,parent?:{id:string;key:string;threadId:string}){
  const id=randomUUID(),threadId=parent?.threadId??randomUUID(),turnId=randomUUID(),key=randomBytes(32).toString("hex");
  const config=native?{executor:"codex",provider:"native",model:"fixture",adapterId:"rejection-control"}:
    {executor:"codex",provider:"deepseek",model:"deepseek-flash"};
  const response=await fetch(origin+"/api/ag-ui",{method:"POST",signal:AbortSignal.timeout(18_000),
   headers:{"Content-Type":"application/json",Accept:"text/event-stream",[workspaceDiscoveryAccessHeader]:key},
   body:JSON.stringify({runId:id,threadId,messages:[{id:turnId,role:"user",content:query}],tools:[],context:[],state:{},
    ...(parent?{resume:[{interruptId:parent.id,status:"resolved",payload:{text:query}}]}:{}),
    forwardedProps:{oneearth:{version:1,submission:{config,...(parent?{previousTaskId:parent.id,clarificationReference:{runId:parent.id,accessKey:parent.key}}:{}),
     context:{caseId:null,gridSystem:"h3",layer:"all",
     filters:emptyFilters(),camera:{center:[0,0],zoom:1,reason:"No area"},selection:null,citation:null}}}}})});
  assert.equal(response.status,200,response.status===200?"":await response.text());
  return {id,response,key,threadId};
 }
 const readLedger=async(id:string)=>(await db.query(
  "SELECT execution_task_id,task_id,action_session_id,action_phase,http_delivery FROM runtime_model_request_receipts WHERE execution_task_id=$1 ORDER BY ordinal",[id])).rows;
 const phase=async(id:string,n=0)=>(await db.query("SELECT state,error,decision FROM runtime_action_calls WHERE session_id=$1 AND phase=$2",[id,n])).rows[0];
 async function waitFor(check:()=>Promise<boolean>){
  for(let i=0;i<160;i++){if(await check())return;await pause(25);}
  assert.fail("Expected durable phase state");
 }
 const frames=(text:string)=>text.split("\n").filter(line=>line.startsWith("data: ")).map(line=>JSON.parse(line.slice(6)));
 async function rejected(run:Awaited<ReturnType<typeof submit>>,status:number,n=0,sessionId=run.id){
  const streamed=await run.response.text();
  assert.doesNotMatch(streamed,new RegExp(errorBody,"u"));
  const ending=frames(streamed).filter(frame=>frame.type==="RUN_ERROR"||frame.type==="RUN_FINISHED");
  assert.deepEqual(ending,[{type:"RUN_ERROR",message:`模型服务返回 HTTP ${status}，原请求已结束。`,code:modelHttpRejectionCode}]);
  assert.equal((await api.get(run.id))?.status,"failed");
  assert.deepEqual((await phase(sessionId,n))?.error?.modelDelivery,{state:"http-response",status,outcome:"rejected"});
  const rows=await readLedger(run.id);
  assert.equal(rows.length,sessionId===run.id?n+1:1);
  assert.deepEqual(rows.at(-1),{execution_task_id:run.id,task_id:sessionId,action_session_id:sessionId,action_phase:n,
   http_delivery:{state:"http-response",status,outcome:"rejected"}});
 }
 const rejected503=await submit("direct rejection");
 await rejected(rejected503,503);
 assert.equal((await db.query("SELECT count(*)::int AS total FROM runtime_chat_messages WHERE status='planning'")).rows[0].total,0);
 const [unrelated,limited]=await Promise.all([submit("parallel success"),submit("parallel rejection")]);
 assert.ok(frames(await unrelated.response.text()).some(frame=>frame.type==="RUN_FINISHED"));
 await rejected(limited,429);
 assert.equal((await readLedger(unrelated.id))[0].http_delivery.outcome,"completed");
 const later=await submit("later phase");await rejected(later,503,1);
 assert.equal((await readLedger(later.id))[0].http_delivery.outcome,"completed");
 assert.equal((await api.operations.listForRun(later.id)).length,1);
 assert.equal((await api.terminal(later.id))?.runtimeActionOperationHistory,"recorded");
 const original=await submit("clarify to reject");
 assert.ok(frames(await original.response.text()).some(frame=>frame.type==="RUN_FINISHED"));
 const child=await submit("Use the second surveyed direction.",false,original);
 await rejected(child,503,1,original.id);
 assert.equal((await api.get(original.id))?.status,"complete");
 assert.equal((await phase(original.id)).decision.kind,"clarify");

 const modelFailureCode=(outcome:FixedOutcome)=>outcome==="completed-empty"?"EXECUTOR_DECISION_INVALID":modelResponsesTerminalCode;
 const modelFailureMessage=(outcome:FixedOutcome)=>outcome==="completed-empty"?"执行器没有返回可读取的 JSON 决策。":modelResponsesTerminalMessage(outcome);
 const terminalDelivery=(outcome:FixedOutcome)=>({state:"http-response",status:200,outcome});
 async function checkModelTerminal(run:Awaited<ReturnType<typeof submit>>,outcome:FixedOutcome,readStream=true){
  if(readStream){
   const text=await run.response.text();assert.doesNotMatch(text,new RegExp(errorBody,"u"));
   assert.deepEqual(frames(text).filter(frame=>frame.type==="RUN_ERROR"||frame.type==="RUN_FINISHED"),
    [{type:"RUN_ERROR",message:modelFailureMessage(outcome),code:modelFailureCode(outcome)}]);
  }
  assert.equal((await api.get(run.id))?.status,"failed");
  const call=await phase(run.id);assert.equal(call.decision,null);
  assert.equal(call.error.code,modelFailureCode(outcome));
  assert.deepEqual(call.error.modelDelivery,terminalDelivery(outcome));
  assert.doesNotMatch(JSON.stringify(call.error),/PRIVATE SUPPLIER|resp_fixture_original/u);
  if(outcome==="completed-empty")assert.deepEqual(call.error.decisionDiagnostic,{stage:"structured-decision",phase:0,reason:"invalid-json"});
  const ledger=await readLedger(run.id);
  assert.equal(ledger.length,1);assert.deepEqual(ledger[0].http_delivery,terminalDelivery(outcome));
  assert.equal(await phase(run.id,1),undefined);
 }
 for(const query of ["provider failed","provider incomplete","empty completed"] as const)
  await checkModelTerminal(await submit(query),outcomes[query]);

 const cancelled=await submit("cancel before response");
 await waitFor(async()=>sends.get("cancel before response:0")===1);
 assert.equal((await fetch(origin+"/api/tasks/"+cancelled.id,{method:"DELETE"})).status,204);
 releaseCancel();
 assert.ok(frames(await cancelled.response.text()).some(frame=>frame.type==="RUN_FINISHED"&&frame.outcome?.type==="cancelled"));
 assert.equal((await phase(cancelled.id)).error,null);

 const native=await submit("native diagnostic",true);
 await waitFor(async()=>(await phase(native.id))?.state==="started");
 assert.deepEqual(await readLedger(native.id),[]);
 assert.equal((await phase(native.id)).error,null);
 assert.equal((await fetch(origin+"/api/tasks/"+native.id,{method:"DELETE"})).status,204);
 await native.response.text();

 // Preserve one legacy planning snapshot for each terminal receipt the old
 // API left behind. The disconnect case below uses the normal handoff.
 const originalPromote=api.chat.promote.bind(api.chat);
 const legacyHandoff=t.mock.method(api.chat,"promote",async(id:string,handoff?:Payload,checkpoint?:Payload)=>{
  const task=await api.chat.get(id),query=task&&JSON.parse(task.body).query;
  if(typeof query==="string"&&(query.startsWith("recover ")||query==="legacy unbound"))return false;
  return originalPromote(id,handoff,checkpoint);
 });
 const recovery=await submit("recover exact"),legacy=await submit("legacy unbound"),
  interrupted=await submit("interrupted stream"),unknown=await submit("unknown socket"),mismatched=await submit("mismatched terminal");
 const resumedTerminals=await Promise.all((["recover provider failed","recover provider incomplete","recover empty"] as const)
  .map(async query=>({run:await submit(query),outcome:outcomes[query]})));
 const unresolved=[legacy,interrupted,unknown,mismatched];
 for(const run of [recovery,...unresolved,...resumedTerminals.map(item=>item.run)]){
  await waitFor(async()=>!!(await readLedger(run.id))[0]?.http_delivery);
  await run.response.body?.cancel();
  assert.equal((await phase(run.id)).error,null);
 }
 assert.equal((await readLedger(interrupted.id))[0].http_delivery.outcome,"incomplete");
 assert.equal((await readLedger(mismatched.id))[0].http_delivery.outcome,"incomplete");
 assert.deepEqual((await readLedger(unknown.id))[0].http_delivery,{state:"unconfirmed"});
 await db.query("UPDATE runtime_model_request_receipts SET action_session_id=NULL,action_phase=NULL WHERE execution_task_id=$1",[legacy.id]);
 await db.query("DROP TRIGGER fixture_phase_write ON runtime_action_calls");
 await chat.close();legacyHandoff.mock.restore();api.chat.release();
 await db.query("SELECT pg_advisory_xact_lock(7142531)");
 const before=new Map(sends);
 await replacement.chat.acquire((id,body)=>recoveryLoop.recoverPlanning(id,body));
 await waitFor(async()=>(await api.get(recovery.id))?.status==="failed");
 assert.equal((await phase(recovery.id)).error.code,modelHttpRejectionCode);
 assert.equal((await readLedger(recovery.id)).length,1);
 for(const {run,outcome} of resumedTerminals){
  await waitFor(async()=>(await api.get(run.id))?.status==="failed");
  await checkModelTerminal(run,outcome,false);
 }
 for(const run of unresolved){
  assert.equal((await api.get(run.id))?.status,"running");
  assert.equal((await phase(run.id)).error,null);
 }
 replacement.chat.release();
 await db.query("SELECT pg_advisory_xact_lock(7142531)");
 await api.chat.acquire((id,body)=>loop.recoverPlanning(id,body));
 assert.deepEqual(sends,before);
 assert.ok([...sends.values()].every(count=>count===1),"each original direct phase sends exactly once");
 const firstWait=(await worker.step!(unknown.id))?.executorWaitStarted;
 assert.equal(typeof firstWait,"number");
 const waitEvents=async()=>(await db.query("SELECT 1 FROM runtime_events WHERE id=$1 AND payload ? 'executorRecovery'",[unknown.id])).rowCount;
 assert.equal(await waitEvents(),1);
 await db.query("UPDATE runtime_steps SET checkpoint=jsonb_set(checkpoint,'{executorWaitStarted}',$2::jsonb),wake_at=0 WHERE id=$1",
  [unknown.id,JSON.stringify(Date.now()-120001)]);
 await waitFor(async()=>(await api.terminal(unknown.id))?.code==="PRODUCT_EXECUTOR_OUTCOME_UNKNOWN");
 assert.equal(await waitEvents(),1);
 assert.equal(sends.get("unknown socket:0"),1);
 assert.equal((await readLedger(unknown.id)).length,1);
 assert.equal((await phase(unknown.id)).state,"started");
 assert.deepEqual((await api.chat.agUiEvents(unknown.id)).map(row=>row.event.type).filter(type=>type==="RUN_ERROR"||type==="RUN_FINISHED"),["RUN_ERROR"]);
 for(const run of unresolved.filter(run=>run.id!==unknown.id))assert.equal(await api.finish(run.id,"cancelled",{error:"Fixture cleanup",code:"cancelled"}),true);
});
