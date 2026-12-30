import {workspaceDiscoveryOperations} from "./workspace-discovery-operations";
import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import http from "node:http";
import type https from "node:https";
import test from "node:test";
import {setTimeout as pause} from "node:timers/promises";
import express from "express";
import {Pool} from "pg";
import {emptyFilters} from "../src/domain/spatial";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {agUiWorkbench} from "./ag-ui-workbench";
import {postgresTaskStore} from "./postgres-task-store";
import type {RuntimeActionAdapter,RuntimeActionAdapterInput} from "./runtime-action-adapter-contract";
import {deriveRuntimeActionPhaseContext} from "./runtime-action-factory";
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
const invalidOutput="PRIVATE_INVALID_PROVIDER_TEXT that does not parse";
const answer={kind:"answer",message:"Verified fixed fixture answer."} as const;
const completed={state:"http-response",status:200,outcome:"completed"};
const hold=()=>{let release=()=>{};const wait=new Promise<void>(resolve=>{release=resolve;});return {wait,release};};

test("Flash v7 and v8 preserve the one confirmed format correction and its original budget and inputs", {skip:!fixture,timeout:60000},async t=>{
  assert.ok(fixture);
  assertPgTestDsn(fixture);
  const env=new Map<string,string|undefined>();
  function set(name:string,value:string){env.set(name,process.env[name]);process.env[name]=value;}
  set("ONEEARTH_RUNTIME_DATABASE_URL",fixture);
  set("ONEEARTH_EXECUTOR_LOOP_ENABLED","true");
  set("DEEPSEEK_API_KEY","DECISION_REPAIR_FIXTURE_ONLY");

  const api=await postgresTaskStore("runtime"),worker=await postgresTaskStore("runtime");
  const db=new Pool({connectionString:fixture}),research=await workspaceResearchStateStore();
  const app=express();
  app.use(express.json({type:["application/a2a+json","application/json"]}));
  const requests=new Map<string,number[]>(),observed=new Map<string,RuntimeActionAdapterInput[]>();
  const cancellation=hold();
  let disconnectedCorrection=false;
  const independentCases=new Set(["independent catalogue correction","independent catalogue replay"]);
  const discoveryTasks=new Map<string,{query:string;complete:unknown;waiting:unknown}>();
  const discoverSubmissions=new Map<string,number>();
  const readyForLate=new Set<string>();
  const independentActions=(query:string)=>({kind:"operations",operations:[
    {action:{capability:"find_materials",query:query+" early"},completion:"independent",cancelScope:"independent"},
    {action:{capability:"find_materials",query:query+" late"},completion:"independent",cancelScope:"independent"},
    {action:{capability:"find_materials",query:query+" dependent"}},
  ]});
  app.post("/responses",async(req,res)=>{
    assert.equal(req.get("authorization"),"Bearer DECISION_REPAIR_FIXTURE_ONLY");
    assert.deepEqual(req.body.tools,[]);
    const prompt=req.body.input[1].content[0].text as string;
    assert.ok(!prompt.includes(invalidOutput),"original invalid output must never be forwarded");
    const input=JSON.parse(prompt.split("ONEEARTH_EXECUTOR_INPUT\n")[1]) as RuntimeActionPublicInput;
    const {phase}=input,query=input.query!;
    const phases=requests.get(query)??[];
    phases.push(phase);requests.set(query,phases);
    if(query==="unknown correction"&&phase===1){req.socket.destroy();return;}
    if(query==="incomplete original"){
      res.type("text/event-stream").end("data: "+JSON.stringify({type:"response.output_text.delta",sequence_number:0,
       item_id:"partial",output_index:0,content_index:0,delta:invalidOutput})+"\n\n");
      return;
    }
    if(query==="cancel while correcting"&&phase===1){
      res.once("close",()=>{disconnectedCorrection=true;});
      await cancellation.wait;
      if(res.destroyed)return;
    }
    let text=JSON.stringify(answer);
    if(independentCases.has(query)){
      if(phase===0)text=JSON.stringify(independentActions(query));
      if(phase>0){
        assert.deepEqual(input.catalogueFacts?.entries.map(entry=>entry.entryId).sort(),["haina:31","haina:33"]);
        assert.equal(input.catalogueFacts?.counts.batches,2);
      }
      if(phase===1){
        if(query==="independent catalogue replay"){req.socket.destroy();return;}
        text=invalidOutput;
      }
    }else if(query==="normal")text=JSON.stringify(answer);
    else if(query==="two bad shapes")text=JSON.stringify({kind:"answer",message:42});
    else if(query==="unsupported action")text=JSON.stringify({kind:"operations",operations:[{action:{capability:"fixture-unsupported"}}]});
    else if(query==="later format error")text=phase===1
      ?JSON.stringify({kind:"operations",operations:[{action:{capability:"find_materials",query:"Fixture source 0"}}]})
      :invalidOutput;
    else if(query==="worker receipts"){
      if(phase<2)text=JSON.stringify({kind:"operations",operations:[{action:{capability:"find_materials",query:"Fixture source "+phase}}]});
      if(phase===2){
        const reference=input.prior.find(call=>call.phase===1)?.receiptSummaries[0];
        assert.ok(reference);
        text=JSON.stringify({kind:"read_receipts",references:[{phase:1,operationIds:[reference.operationId]}]});
      }
      if(phase===3)text=invalidOutput;
    }else if(phase===0||query==="legacy v6")text=invalidOutput;
    res.type("text/event-stream").end("data: "+JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"fixed",
      output_index:0,content_index:0,text})+"\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,
      response:{status:"completed",usage:{input_tokens:31,output_tokens:7,total_tokens:38}}})+"\n\n");
  });
  app.post("/message:send",(req,res)=>{
    const query=req.body.message.parts[0].data.input.query as string;
    const independent=[...independentCases].find(name=>query.startsWith(name+" "));
    if(!independent)assert.match(query,/^Fixture source [01]$/u);
    discoverSubmissions.set(query,(discoverSubmissions.get(query)??0)+1);
    const taskId=randomUUID(),kind=query.split(" ").at(-1);
    const item=kind==="early"?31:kind==="late"?32:33;
    const haina=independent?[{id:"haina:"+item,kind:"dataset",title:query,source:"Catalogue fixture",version:"1"}]:[];
    const result={plan:{},papers:[],haina,searches:[],issues:[],sourceStatus:[{source:"固定目录",status:"done",count:haina.length,detail:""}]};
    const complete={id:taskId,contextId:taskId,status:{state:"TASK_STATE_COMPLETED"},
      artifacts:[{artifactId:taskId+":1",parts:[{data:{kind:"oneearth.discovery.event.v1",event:{seq:1,result}}}]}]};
    const waiting={id:taskId,contextId:taskId,status:{state:"TASK_STATE_WORKING"}};
    if(independent)discoveryTasks.set(taskId,{query,complete,waiting});
    res.type("application/a2a+json").json({task:independent&&kind!=="early"?waiting:complete});
  });
  app.get("/tasks/:id",async(req,res)=>{
    const saved=discoveryTasks.get(String(req.params.id));
    if(!saved){res.sendStatus(404);return;}
    const name=[...independentCases].find(query=>saved.query.startsWith(query+" "))!;
    const ready=saved.query.endsWith(" late")?readyForLate.has(name):
      !!(await db.query("SELECT 1 FROM runtime_operations o JOIN runtime_tasks t ON o.operation_id=t.id WHERE o.body#>>'{input,query}'=$1 AND t.status='complete'",[name+" early"])).rowCount;
    res.type("application/a2a+json").json(ready?saved.complete:saved.waiting);
  });

  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  const address=server.address();
  assert.ok(address&&typeof address!=="string");
  const origin="http://127.0.0.1:"+address.port;
  set("ONEEARTH_DISCOVERY_URL",origin);
  set("ONEEARTH_DISCOVERY_ROUTES",JSON.stringify({routes:[{providerId:"fixture",revision:"repair-test",ledgerId:"test",
    origin,serviceVersion:"1.0.0",protocolBinding:"HTTP+JSON",protocolVersion:"1.0",skills:{"oneearth.discovery":"v1"},
    expiresAt:Date.now()+120000,permissions:["read","submit","continue","subscribe","lookup","cancel"],streaming:true}]}));
  const transport=((options:http.RequestOptions,reply:(r:http.IncomingMessage)=>void)=>
    http.request({...options,protocol:"http:",hostname:"127.0.0.1",port:address.port,path:"/responses"},reply)) as typeof https.request;
  const adapters=flashRuntimeActionAdapters(transport);
  // Exercise the real Responses transport/parser and a V7 capability binding.
  // The registry integration has separate checks for the production V7 prompt.
  function pinned(revision:"flash-structured.v6"|"flash-structured.v7"|"flash-structured.v8",id:string):RuntimeActionAdapter{
    const adapter=adapters.find(value=>value.capabilities.identity.revision===revision);
    assert.ok(adapter);
    return {...adapter,capabilities:{...adapter.capabilities,identity:{id,revision}},accepts:config=>config.adapterId===id,
      async decide(input,signal){
        const query=input.context.body!.query,phaseInputs=observed.get(query)??[];
        phaseInputs.push(input);observed.set(query,phaseInputs);
        return adapter.decide(input,signal);
      }};
  }
  const registry=createRuntimeActionRegistry([pinned("flash-structured.v8","repair-fixture-v8"),pinned("flash-structured.v7","repair-fixture-v7"),pinned("flash-structured.v6","repair-fixture-v6")]);
  const makeLoop=(store:typeof api)=>runtimeActionLoop(store,[],async()=>({catalogueTargets:{}}),
    (context,operations,phase)=>deriveRuntimeActionPhaseContext(store.operations,context,operations,phase),transport,registry);
  const loop=await makeLoop(api),background=await makeLoop(worker);
  const chat=await agUiWorkbench(app,api,(id,input,_case,_layer,key,sources)=>loop.prepare(id,input as RuntimeTurnInput,key!,research,sources),
    undefined,undefined,research,false,undefined,workspaceDiscoveryOperations(api.operations,undefined,api.runtimeStatus,api.chat,loop.admission),loop.enabled,api.operations,(id,body)=>loop.recoverPlanning(id,body));
  taskStatusRoutes(app,"/api/tasks",api,{onCancelled:id=>chat.cancel(id)});
  const runner=runtimeWorkerRunner({tasks:worker,coverage:()=>assert.fail("unexpected coverage request")} as unknown as RuntimeServices,
    undefined,{operations:worker.operations,runtimeActions:background});
  let stop:(()=>Promise<void>)|undefined;
  async function startWorker(){stop=await workTasks(worker,runner.run,{maintenance:runner.maintenance});}
  async function stopWorker(){if(stop){await stop();stop=undefined;}}
  t.after(async()=>{
    cancellation.release();await stopWorker();await chat.close();
    server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));
    await Promise.all([api.close(),worker.close(),research.close(),db.end(),closeRuntimeModelCapacity()]);
    for(const [name,value] of env){if(value===undefined)delete process.env[name];else process.env[name]=value;}
  });
  function request(query:string,version=7){
    const id=randomUUID(),threadId=randomUUID(),turnId=randomUUID(),key=randomBytes(32).toString("hex");
    const headers={"Content-Type":"application/json",Accept:"text/event-stream",[workspaceDiscoveryAccessHeader]:key};
    const wire={runId:id,threadId,messages:[{id:turnId,role:"user",content:query}],tools:[],context:[],state:{},
      forwardedProps:{oneearth:{version:1,submission:{config:{executor:"codex",provider:"deepseek",model:"deepseek-flash",adapterId:"repair-fixture-v"+version},
        context:{caseId:null,gridSystem:"h3",layer:"all",filters:emptyFilters(),camera:{center:[0,0],zoom:1,reason:"Fixed sample"},selection:null,citation:null}}}}};
    return {id,key,query,send:()=>fetch(origin+"/api/ag-ui",{method:"POST",headers,body:JSON.stringify(wire),signal:AbortSignal.timeout(20000)})};
  }
  type Original=ReturnType<typeof request>;
  async function until(check:()=>Promise<boolean>){
    for(let attempt=0;attempt<240;attempt++){if(await check())return;await pause(20);}
    assert.fail("expected original durable state");
  }
  const call=async(id:string,phase:number)=>(await db.query("SELECT phase,state,error,decision,metadata,input FROM runtime_action_calls WHERE session_id=$1 AND phase=$2",[id,phase])).rows[0];
  const ledger=async(id:string)=>(await db.query(`SELECT execution_task_id,task_id,action_session_id,action_phase,ordinal,http_delivery,
    provider_input_tokens,provider_output_tokens FROM runtime_model_request_receipts WHERE action_session_id=$1 ORDER BY ordinal`,[id])).rows;
  async function ending(response:Response,expected:"RUN_FINISHED"|"RUN_ERROR"){
    assert.equal(response.status,200,response.status===200?"":await response.text());
    const wire=await response.text();
    assert.ok(!wire.includes(invalidOutput));
    const endings=wire.split("\n").filter(line=>line.startsWith("data: ")).map(line=>JSON.parse(line.slice(6)))
      .filter(event=>event.type==="RUN_FINISHED"||event.type==="RUN_ERROR");
    assert.equal(endings.length,1);
    assert.equal(endings[0].type,expected);
    return endings[0];
  }
  async function cancel(run:Original){
    assert.equal((await fetch(origin+"/api/tasks/"+run.id,{method:"DELETE",headers:{[workspaceDiscoveryAccessHeader]:run.key}})).status,204);
  }
  async function expectCompletedReceipts(run:Original,phases:number[]){
    assert.deepEqual(requests.get(run.query),phases);
    const receipts=await ledger(run.id);
    assert.deepEqual(receipts,phases.map((phase,index)=>({execution_task_id:run.id,task_id:run.id,action_session_id:run.id,
      action_phase:phase,ordinal:index+1,http_delivery:completed,provider_input_tokens:"31",provider_output_tokens:"7"})));
    assert.equal((await db.query("SELECT requests FROM runtime_model_budgets WHERE task_id=$1",[run.id])).rows[0].requests,phases.length);
  }

  const normal=request("normal");
  await ending(await normal.send(),"RUN_FINISHED");
  await expectCompletedReceipts(normal,[0]);

  const legacy=request("legacy v6",6);
  assert.equal((await ending(await legacy.send(),"RUN_ERROR")).code,"EXECUTOR_DECISION_INVALID");
  await expectCompletedReceipts(legacy,[0]);
  assert.equal((await call(legacy.id,0)).metadata?.decisionCorrection,undefined);

  const cancelled=request("cancel before correcting"),cancelledStream=await cancelled.send();
  await until(async()=>(await worker.step!(cancelled.id))?.phase===1);
  await cancel(cancelled);
  assert.equal((await ending(cancelledStream,"RUN_FINISHED")).outcome.type,"cancelled");
  await expectCompletedReceipts(cancelled,[0]);
  assert.equal(await call(cancelled.id,1),undefined);

  const fresh=request("fresh invalid json");
  const [first,duplicate]=await Promise.all([fresh.send(),fresh.send()]);
  const [accepted,conflict]=first.status===200?[first,duplicate]:[duplicate,first];
  assert.equal(conflict.status,409);
  assert.equal((await conflict.json()).code,"RUN_ALREADY_ACCEPTED");
  await until(async()=>(await worker.step!(fresh.id))?.phase===1);
  const initial=await call(fresh.id,0);
  assert.equal(initial.decision,null);
  assert.ok(!JSON.stringify(initial).includes(invalidOutput));
  assert.deepEqual(initial.metadata.decisionCorrection,{previousPhase:0,reason:"invalid-json"});
  assert.deepEqual(await api.operations.listForRun(fresh.id),[]);
  await startWorker();
  await ending(accepted,"RUN_FINISHED");
  await expectCompletedReceipts(fresh,[0,1]);
  assert.deepEqual(observed.get(fresh.query)?.map(input=>input.decisionCorrection),[undefined,{previousPhase:0,reason:"invalid-json"}]);
  assert.equal(await call(fresh.id,2),undefined);

  const twice=request("two bad shapes");
  assert.equal((await ending(await twice.send(),"RUN_ERROR")).code,"EXECUTOR_DECISION_INVALID");
  await expectCompletedReceipts(twice,[0,1]);
  assert.equal((await call(twice.id,0)).metadata.decisionCorrection.reason,"invalid-shape");
  assert.equal((await call(twice.id,1)).metadata?.decisionCorrection,undefined);
  assert.equal(await call(twice.id,2),undefined);

  const unsupported=request("unsupported action");
  assert.equal((await ending(await unsupported.send(),"RUN_ERROR")).code,"EXECUTOR_DECISION_INVALID");
  await expectCompletedReceipts(unsupported,[0]);
  assert.equal((await call(unsupported.id,0)).error.decisionDiagnostic.reason,"unsupported-capability");
  assert.equal((await call(unsupported.id,0)).metadata?.decisionCorrection,undefined);

  const later=request("later format error");
  assert.equal((await ending(await later.send(),"RUN_ERROR")).code,"EXECUTOR_DECISION_INVALID");
  await expectCompletedReceipts(later,[0,1,2]);
  assert.equal((await api.operations.listForRun(later.id)).length,1);
  assert.equal((await call(later.id,2)).metadata?.decisionCorrection,undefined);
  assert.equal(await call(later.id,3),undefined);

  const recovered=request("worker receipts");
  const ordinarySave=worker.saveStep!.bind(worker);
  let interruptedBeforeAdvance=false;
  worker.saveStep=async(id,checkpoint,event)=>{
    if(id===recovered.id&&checkpoint.phase===4&&!interruptedBeforeAdvance){
      assert.equal((await worker.step!(id))?.phase,3);
      interruptedBeforeAdvance=true;
      await db.query("UPDATE runtime_tasks SET lease_until=0 WHERE id=$1",[id]);
      return false;
    }
    return ordinarySave(id,checkpoint,event);
  };
  const waiting=await recovered.send();
  await until(async()=>{
    if(interruptedBeforeAdvance)return true;
    const task=await api.get(recovered.id);
    if(task?.status==="failed"||task?.status==="complete"){
      const steps=(await db.query("SELECT phase,state,error->>'code' AS code,decision->>'kind' AS kind FROM runtime_action_calls WHERE session_id=$1 ORDER BY phase",[recovered.id])).rows;
      assert.fail(JSON.stringify({status:task.status,steps,terminalCode:(await api.terminal(recovered.id))?.code,requests:requests.get(recovered.query)}));
    }
    return false;
  });
  await stopWorker();
  await startWorker();
  await ending(waiting,"RUN_FINISHED");
  await expectCompletedReceipts(recovered,[0,1,2,3,4]);
  const attempts=observed.get(recovered.query)!;
  assert.deepEqual(attempts[4].decisionCorrection,{previousPhase:3,reason:"invalid-json"});
  assert.equal(attempts[3].requestedReceipts?.length,1);
  assert.deepEqual(attempts[4].requestedReceipts,attempts[3].requestedReceipts);
  assert.deepEqual(attempts[4].receipts,attempts[3].receipts);
  assert.equal((await api.operations.listForRun(recovered.id)).length,2);

  const fixedCatalogue=request("independent catalogue correction",8);
  const lateCompleted=async(run:Original)=> (await api.operations.listForRun(run.id))
    .some(op=>op.input.query===run.query+" late"&&op.status==="complete");
  worker.saveStep=async(id,checkpoint,event)=>{
    if(id===fixedCatalogue.id&&checkpoint.phase===2&&!await lateCompleted(fixedCatalogue)){
      readyForLate.add(fixedCatalogue.query);
      await worker.park!(id,{...checkpoint,phase:1},Date.now()+100);
      return false;
    }
    return ordinarySave(id,checkpoint,event);
  };
  await ending(await fixedCatalogue.send(),"RUN_FINISHED");
  worker.saveStep=ordinarySave;
  await expectCompletedReceipts(fixedCatalogue,[0,1,2]);
  assert.equal(await lateCompleted(fixedCatalogue),true);
  const fixedOriginal=(await call(fixedCatalogue.id,1)).input;
  const fixedCorrected=(await call(fixedCatalogue.id,2)).input;
  assert.deepEqual(fixedCorrected.catalogueReceipts,fixedOriginal.catalogueReceipts);
  assert.equal(fixedOriginal.catalogueReceipts.length,1);
  assert.equal(fixedOriginal.catalogueReceipts[0].result.items[0].id,"haina:31");
  assert.equal(fixedOriginal.receipts[0].result.items[0].id,"haina:33");
  const fixedInputs=observed.get(fixedCatalogue.query)!;
  assert.deepEqual(fixedInputs[2].catalogueReceipts,fixedInputs[1].catalogueReceipts);
  assert.deepEqual(fixedInputs[2].decisionCorrection,{previousPhase:1,reason:"invalid-json"});
  for(const suffix of [" early"," late"," dependent"])assert.equal(discoverSubmissions.get(fixedCatalogue.query+suffix),1);

  const replay=request("independent catalogue replay",8),replayStream=await replay.send();
  await until(async()=>(await ledger(replay.id))[1]?.http_delivery?.state==="unconfirmed");
  const originalReplay=(await call(replay.id,1)).input;
  assert.equal(originalReplay.catalogueReceipts.length,1);
  assert.equal(originalReplay.catalogueReceipts[0].result.items[0].id,"haina:31");
  readyForLate.add(replay.query);
  await until(()=>lateCompleted(replay));
  const beforeRestart=(await db.query("SELECT lease_fence FROM runtime_tasks WHERE id=$1",[replay.id])).rows[0].lease_fence;
  await stopWorker();await startWorker();
  await until(async()=>{
    const {rows:[parked]}=await db.query(`SELECT t.lease_fence,t.lease_owner,t.status,s.checkpoint->>'phase' AS phase
      FROM runtime_tasks t JOIN runtime_steps s ON s.id=t.id WHERE t.id=$1`,[replay.id]);
    return Number(parked?.lease_fence)>Number(beforeRestart)&&parked.lease_owner===null&&parked.status==="running"&&parked.phase==="1";
  });
  assert.equal((await call(replay.id,1)).state,"started");
  assert.deepEqual((await call(replay.id,1)).input,originalReplay);
  assert.equal(await api.terminal(replay.id),undefined);
  assert.deepEqual(requests.get(replay.query),[0,1]);
  await cancel(replay);
  assert.equal((await ending(replayStream,"RUN_FINISHED")).outcome.type,"cancelled");
  for(const suffix of [" early"," late"," dependent"])assert.equal(discoverSubmissions.get(replay.query+suffix),1);

  const inFlight=request("cancel while correcting"),pending=await inFlight.send();
  await until(async()=>requests.get(inFlight.query)?.length===2);
  await cancel(inFlight);
  assert.equal((await ending(pending,"RUN_FINISHED")).outcome.type,"cancelled");
  await until(async()=>disconnectedCorrection);
  cancellation.release();
  assert.deepEqual(requests.get(inFlight.query),[0,1]);

  const unknown=request("unknown correction"),unknownStream=await unknown.send();
  await until(async()=>(await ledger(unknown.id))[1]?.http_delivery?.state==="unconfirmed");
  const waitCheckpoint=async()=>(await db.query("SELECT checkpoint,wake_at FROM runtime_steps WHERE id=$1",[unknown.id])).rows[0];
  await until(async()=>typeof (await waitCheckpoint())?.checkpoint?.executorWaitStarted==="number");
  const firstWait=await waitCheckpoint();
  assert.ok(Number(firstWait.wake_at)-firstWait.checkpoint.executorWaitStarted>=2000);
  const recoveryEvents=async()=>(await db.query("SELECT payload FROM runtime_events WHERE id=$1 AND payload ? 'executorRecovery'",[unknown.id])).rows;
  assert.equal((await recoveryEvents()).length,1);
  await stopWorker();await startWorker();
  await until(async()=>((await db.query("SELECT lease_fence FROM runtime_tasks WHERE id=$1",[unknown.id])).rows[0]?.lease_fence??0)>1);
  assert.equal((await waitCheckpoint()).checkpoint.executorWaitStarted,firstWait.checkpoint.executorWaitStarted);
  // Age the original checkpoint while this fixture's worker is stopped.
  await stopWorker();
  await db.query("UPDATE runtime_steps SET checkpoint=jsonb_set(checkpoint,'{executorWaitStarted}',$2::jsonb),wake_at=0 WHERE id=$1",
    [unknown.id,JSON.stringify(Date.now()-120_001)]);
  await startWorker();
  await ending(unknownStream,"RUN_ERROR");
  assert.equal((await api.terminal(unknown.id))?.code,"PRODUCT_EXECUTOR_OUTCOME_UNKNOWN");
  assert.equal((await recoveryEvents()).length,1);
  assert.deepEqual(requests.get(unknown.query),[0,1]);
  assert.equal(await call(unknown.id,2),undefined);

  const incomplete=request("incomplete original"),incompleteStream=await incomplete.send();
  await until(async()=>(await ledger(incomplete.id))[0]?.http_delivery?.outcome==="incomplete");
  assert.equal((await call(incomplete.id,0)).metadata?.decisionCorrection,undefined);
  await cancel(incomplete);
  assert.equal((await ending(incompleteStream,"RUN_FINISHED")).outcome.type,"cancelled");
  assert.deepEqual(requests.get(incomplete.query),[0]);
});
