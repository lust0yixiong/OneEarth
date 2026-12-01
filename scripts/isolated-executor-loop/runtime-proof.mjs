import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {dirname,join} from "node:path";
import {createServer} from "node:net";
import {fileURLToPath} from "node:url";
import {setTimeout as pause} from "node:timers/promises";
import express from "express";
import {Pool} from "pg";
import {emptyFilters} from "../../src/domain/spatial.ts";
import {workspaceDiscoveryAccessHeader} from "../../src/domain/workspace-discovery.ts";

const local=dirname(fileURLToPath(import.meta.url));
const output=process.env.ONEEARTH_LOOP_PROOF_DIR;
const mode=process.env.ONEEARTH_LOOP_PROOF_MODE;
assert.ok(["normal","early","recover","cancel","unknown","unknown-sent","early-answer","early-next-answer","accepted-next","partial-cancel"].includes(mode));
const operationCount=Number(process.env.ONEEARTH_MULTI_OPERATION_COUNT);
await mkdir(output,{recursive:true});
const denyProbe=createServer();
await assert.rejects(new Promise((resolve,reject)=>{
  denyProbe.once("error",reject);
  denyProbe.listen(11807,"127.0.0.1",()=>denyProbe.close(resolve));
}),error=>error.code==="EPERM"||error.code==="EACCES");
assert.match(new URL(process.env.ONEEARTH_RUNTIME_DATABASE_URL).pathname,/^\/oneearth_loop_proof_test_[a-f0-9]{12}$/u);
const db=new Pool({connectionString:process.env.ONEEARTH_RUNTIME_DATABASE_URL});
const replayOrigin="http://127.0.0.1:11804";
const discoveryOrigin="http://127.0.0.1:11805";
assert.equal(process.env.ONEEARTH_DISCOVERY_URL,discoveryOrigin);
const sourceUrl="https://example.test/oneearth/executor-loop";
const materials={id:"haina:17402",kind:"dataset",title:"固定隔离冰川目录条目",source:"隔离测试目录",url:sourceUrl};
const roles=[],submissions=[],directResolutions=[],remoteTasks=new Map(),remoteCancellations=[];
function clean(text){return text.replace(/postgres(?:ql)?:\/\/[^\s'"]+/gu,"[disposable database]");}
async function waitFor(run,label,ms=90000){
  const deadline=Date.now()+ms;
  for(;;){
    const value=await run();
    if(value)return value;
    if(Date.now()>=deadline)throw Error("Timed out waiting for "+label);
    await pause(35);
  }
}
async function begin(role){
  const child=spawn(process.execPath,["--import","tsx",join(local,"runtime-child.mjs"),role],
    {env:process.env,stdio:["ignore","pipe","pipe","ipc"]});
  const entry={child,role,pid:child.pid,ready:false,log:""};
  roles.push(entry);
  child.stderr.on("data",value=>{entry.log=clean((entry.log+value).slice(-3000));});
  child.on("message",value=>{entry.ready=value.role===role&&value.pid===child.pid;});
  entry.closed=new Promise(resolve=>{
    child.once("error",error=>resolve(entry.exit={error:error.message}));
    child.once("exit",(code,signal)=>resolve(entry.exit={code,signal}));
  });
  await waitFor(()=>{if(entry.exit)throw Error(role+" exited early. "+entry.log);return entry.ready;},role,15000);
  return entry;
}
async function stop(role,signal="SIGTERM"){
  if(!role.exit)role.child.kill(signal);
  const result=await Promise.race([role.closed,pause(3000,undefined,{ref:false})]);
  if(!result){role.child.kill("SIGKILL");return role.closed;}
  return result;
}
const journal=async(id,event)=>{
  const raw=await readFile(join(output,"adapter.ndjson"),"utf8").catch(error=>error.code==="ENOENT"?"":Promise.reject(error));
  return raw.trim().split("\n").filter(Boolean).map(line=>JSON.parse(line)).filter(row=>(!id||row.runId===id)&&(!event||row.event===event));
};

const api=(path,key,method="GET",body)=>fetch(replayOrigin+path,{method,
  headers:{...(key?{[workspaceDiscoveryAccessHeader]:key}:{}),
    ...(body?{"Content-Type":"application/json",Accept:"text/event-stream"}:{})},
  ...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(130000)});
const runPath=run=>"/api/tasks/"+run.id;
const opPath=(run,operationId)=>"/api/workspaces/"+run.conversationId+"/operations/"+operationId;
async function read(path,key,expected=200){
  const response=await api(path,key);
  assert.equal(response.status,expected);
  return response.json();
}
async function open(kind,query,{valid=true,holdBefore=false,holdAfter=false}={}){
  const run={id:randomUUID(),conversationId:randomUUID(),turnId:randomUUID(),key:randomBytes(32).toString("hex"),kind};
  if(holdBefore)await writeFile(join(output,"hold-before-"+run.id),"");
  if(holdAfter)await writeFile(join(output,"hold-after-"+run.id),"");
  run.input={protocolVersion:"1.0",runId:run.id,threadId:run.conversationId,state:{},
    messages:[{id:run.turnId,role:"user",content:query}],context:[],tools:[],
    forwardedProps:{oneearth:{version:1,submission:{
      context:{filters:emptyFilters(),selection:null,caseId:null,citation:null,gridSystem:"h3",layer:"all",
        camera:{center:[0,0],zoom:1,reason:"isolated"}},
      config:{provider:"native",executor:kind,model:kind==="codex"?"gpt-5.4":"claude-sonnet-4-6"},
    }}}};
  const response=await api("/api/ag-ui",valid?run.key:undefined,"POST",run.input);
  if(!valid){assert.equal(response.status,400);await response.json();return run;}
  if(response.status!==200)throw Error("AG-UI admission "+response.status+" "+await response.text());
  assert.match(response.headers.get("content-type"),/^text\/event-stream/u);
  run.stream=response.text().then(text=>({text}),error=>({streamClosed:error.name}));
  return run;
}
async function inspect(runId){
  return (await db.query(`
    SELECT m.status AS "chatStatus",a.terminal,m.handoff,m.body::jsonb->>'turnId' AS "turnId",
      b.operation_id AS "operationId",t.status AS "operationStatus",q.status AS "continuationStatus",
      s.request_id AS "requestId",s.receipt,c.checkpoint,
      (SELECT count(*)::int FROM runtime_operation_steps s2 WHERE s2.operation_id=b.operation_id) AS "steps"
    FROM runtime_chat_messages m JOIN runtime_agui_runs a ON a.id=m.id
    LEFT JOIN runtime_operation_runs b ON b.run_id=m.id LEFT JOIN runtime_tasks t ON t.id=b.operation_id
    LEFT JOIN runtime_tasks q ON q.id=m.id LEFT JOIN runtime_steps c ON c.id=m.id
    LEFT JOIN runtime_operation_steps s ON s.operation_id=b.operation_id AND s.ordinal=1 WHERE m.id=$1`,[runId])).rows[0];
}
const endings=async id=>(await db.query(`
  SELECT event FROM runtime_agui_events WHERE run_id=$1 AND event->>'type' IN ('RUN_FINISHED','RUN_ERROR') ORDER BY seq`,[id])).rows.map(row=>row.event);

const provider=express();
provider.use(express.json({type:["application/json","application/a2a+json"]}));
provider.post("/message:send",async(req,res)=>{
  const {messageId,parts}=req.body.message;
  const {kind,input}=parts[0].data;
  const catalogue=(name,value,more={})=>res.json({message:{role:"ROLE_AGENT",messageId:randomUUID(),contextId:randomUUID(),
    parts:[{data:{kind:name,value,...more}}]}});
  if(kind==="oneearth.paper.query.v1"&&input.operation==="list")
    return catalogue("oneearth.paper.result.v1",{records:[],nextCursor:null,total:0,cached:true,
      catalog:{complete:true,revision:"isolated-paper"}},{operation:"list"});
  if(kind==="oneearth.haina.catalog.query.v1")
    return catalogue("oneearth.haina.catalog.result.v1",{records:[],nextCursor:null,total:0,complete:true,
      synced:"2026-01-01T00:00:00.000Z",endpoint:discoveryOrigin,areaId:"isolated",warning:"",refreshing:false});
  assert.equal(kind,"oneearth.discovery.request.v1");
  const {rows:[persisted]}=await db.query(`
    SELECT s.operation_id AS "operationId",r.checkpoint,o.body->>'runId' AS "runId" FROM runtime_operation_steps s
    JOIN runtime_steps r ON r.id=s.operation_id JOIN runtime_operations o ON o.operation_id=s.operation_id WHERE s.request_id=$1`,[messageId]);
  assert.equal(persisted.checkpoint.delegation.messageId,messageId);
  assert.equal(persisted.checkpoint.delegation.submitted,true);
  assert.ok(!submissions.some(entry=>entry.operationId===persisted.operationId));
  const remoteId=randomUUID(),query=input.query;
  const ordinal=submissions.filter(x=>x.runId===persisted.runId).length+1;
  const submission={operationId:persisted.operationId,runId:persisted.runId,requestId:messageId,remoteId,query,ordinal,receivedAt:Date.now()};
  submissions.push(submission);
  if((mode==="early-answer"&&ordinal===1)||(mode==="early-next-answer"&&ordinal===2)){
    await waitFor(async()=>{
      if(res.destroyed)throw Error("Controlled discovery response was closed");
      return readFile(join(output,"release-discovery-"+persisted.runId)).then(()=>true,e=>e.code==="ENOENT"?false:Promise.reject(e));
    },"release discovery only after the early native answer exists");
  }
  const receiptNonce=randomBytes(12).toString("hex");
  Object.assign(submission,{receiptNonce,nonceGeneratedAt:Date.now()});
  const material={...materials,id:"dataset:"+persisted.operationId+":"+receiptNonce,url:sourceUrl+"/"+persisted.operationId};
  const remoteTask={id:remoteId,contextId:randomUUID(),status:{state:mode==="partial-cancel"?"TASK_STATE_WORKING":"TASK_STATE_COMPLETED"},
    artifacts:[{artifactId:"loop-fixed-materials",parts:[{data:{kind:"oneearth.discovery.event.v1",event:{seq:1,result:{
      plan:{dataQuestion:query,questionMode:"preserve",dataNeed:null,paper:{region:[],facets:[]},web:[],
        researchIntent:{purpose:query,task:query,region:null,time:null,months:[]},conversationContext:query,
        hainaQueries:[],paperQueries:[],webQueries:[]},
      papers:[],haina:[material],searches:[],sourceStatus:[{source:"海纳资料",status:"done",count:1}],issues:[],
    }}}}]}]};
  remoteTasks.set(remoteId,remoteTask);
  res.json({task:remoteTask});
});
provider.get("/tasks/:id",(req,res)=>{
  const task=remoteTasks.get(req.params.id);if(!task)return res.status(404).json({error:"Unknown isolated task"});
  res.json(task);
});
provider.post(/^\/tasks\/([^/]+):cancel$/,(req,res)=>{
  const task=remoteTasks.get(req.params[0]);if(!task)return res.status(404).json({error:"Unknown isolated task"});
  task.status.state="TASK_STATE_CANCELED";remoteCancellations.push({remoteId:task.id,at:Date.now()});res.json(task);
});
provider.use((error,req,res,next)=>{
  void writeFile(join(output,"fixture-error.txt"),clean(String(error.message)));
  res.status(500).json({error:"isolated fixture rejected request"});
});
const server=provider.listen(11805,"127.0.0.1");
await once(server,"listening");

const operationsFor=async runId=>(await db.query(`SELECT b.operation_id AS "operationId",t.status,o.body->'input' AS input,s.receipt,r.checkpoint,s.request_id AS "requestId"
  FROM runtime_operation_runs b JOIN runtime_operations o ON o.operation_id=b.operation_id
  JOIN runtime_tasks t ON t.id=b.operation_id LEFT JOIN runtime_steps r ON r.id=b.operation_id LEFT JOIN runtime_operation_steps s ON s.operation_id=b.operation_id AND s.ordinal=1
  WHERE b.run_id=$1 ORDER BY (o.body#>>'{input,executorCycle}')::int`,[runId])).rows;
const budgetFor=async(runId,expectedRequests=operationCount+1)=>{
  const budget=(await db.query("SELECT requests,input_bytes FROM runtime_model_budgets WHERE task_id=$1",[runId])).rows[0];
  const owners=(await db.query("SELECT execution_task_id,owner_id FROM runtime_model_budget_owners WHERE owner_id=$1 ORDER BY execution_task_id",[runId])).rows;
  const requests=(await db.query("SELECT ordinal,transport,input_bytes,input_sha256,reserved_at,execution_task_id,provider_input_tokens,provider_output_tokens FROM runtime_model_request_receipts WHERE task_id=$1 ORDER BY ordinal",[runId])).rows;
  assert.equal(budget.requests,expectedRequests,"Start and each new resume retain one cumulative owner ledger");
  assert.equal(requests.length,expectedRequests);
  assert.ok(requests.every(x=>x.transport==="cli-visible-input"&&x.execution_task_id===runId&&x.input_bytes>0&&x.provider_input_tokens===null&&x.provider_output_tokens===null));
  return {budget,owners,requests,scope:"CLI-visible invocation bytes and cumulative dispatch count; fixed model usage is not real supplier usage"};
};
async function waitJournal(run,event,filter=()=>true){return waitFor(async()=>{
  const error=(await journal(run.id,"executor-error"))[0];if(error)throw Error(error.reason);
  return (await journal(run.id,event)).find(filter);
},event+" "+run.kind);}
try{
  const api1=await begin("api");
  let workers=[await begin("worker"),await begin("worker")];
  const proof=[];
  const variants=mode==="partial-cancel"?[["codex","operation"],["codex","run"],["claude","operation"],["claude","run"]]:[["codex"],["claude"]];
  for(const [kind,cancelTarget] of variants){
    const run=await open(kind,"用已有资料判断这处冰川是否有观测记录",{
      holdBefore:mode==="unknown",holdAfter:mode==="recover"||mode==="cancel"});
    const authorized=await waitJournal(run,"authorized");
    let early;
    if(mode==="early-answer"||mode==="early-next-answer"){
      const premature=await waitJournal(run,"pre-receipt-answer");
      const pending=await operationsFor(run.id);
      const ordinal=mode==="early-answer"?1:2;
      assert.equal(pending.length,ordinal);
      assert.notEqual(pending[ordinal-1].status,"complete");
      assert.equal((await endings(run.id)).length,0);
      assert.equal((await journal(run.id,"resume-receipt")).length,ordinal-1);
      await writeFile(join(output,"release-discovery-"+run.id),"");
      early={phase:premature.phase,message:premature.message,preReceiptAnswerAt:premature.at,requiredOrdinal:ordinal};
    }
    if(mode==="accepted-next"){
      const held=await waitJournal(run,"accepted-next-held");
      const beforeOps=await operationsFor(run.id);assert.equal(beforeOps.length,2);
      const originalStep=(await db.query("SELECT checkpoint FROM runtime_steps WHERE id=$1",[run.id])).rows[0].checkpoint;
      assert.equal(originalStep.resumeId,held.resumeId);assert.match(originalStep.receiptFingerprint,/^[a-f0-9]{64}$/u);
      const oldBudget=await budgetFor(run.id,2);
      const directory=join(output,"native",run.id,"resume-1");
      const wireBefore=await readFile(join(directory,"provider.ndjson"),"utf8");
      const nativeBefore=await readFile(join(directory,"native.ndjson"),"utf8");
      for(const worker of workers)await stop(worker,"SIGKILL");
      workers=[await begin("worker"),await begin("worker")];
      await waitJournal(run,"resume-receipt",x=>x.resumeId!==held.resumeId);
      assert.equal(await readFile(join(directory,"provider.ndjson"),"utf8"),wireBefore,"Accepted next facts do not repeat the unknown original native continuation");
      assert.equal(await readFile(join(directory,"native.ndjson"),"utf8"),nativeBefore);
      early={acceptedNextRecovered:true,oldResumeId:held.resumeId,oldReadbackConfigured:"temporarily unknown",originalOperations:beforeOps.map(x=>x.operationId),
        oldCheckpointReceiptFingerprint:originalStep.receiptFingerprint,oldBudgetReservations:oldBudget.requests};
    }
    if(mode==="partial-cancel"){
      await waitJournal(run,"executor-parked");
      const partial=await waitFor(async()=>{
        const ops=await operationsFor(run.id);return ops[0]?.checkpoint?.validatedResult?.items.length===1&&ops[0];
      },"the actual partial service result to be validated and saved");
      assert.notEqual(partial.status,"complete");
      const before=partial.checkpoint.validatedResult;
      const cancelled=await api(cancelTarget==="run"?runPath(run):opPath(run,partial.operationId),run.key,"DELETE");
      assert.equal(cancelled.status,204);
      const status=await read(opPath(run,partial.operationId),run.key);
      const record=await read(opPath(run,partial.operationId)+"/record",run.key);
      assert.equal(status.status,"cancelled");assert.equal(record.status,"cancelled");
      assert.deepEqual(status.result.items,before.items);assert.deepEqual(record.result.items,before.items);
      assert.equal(status.result.complete,false);assert.equal(record.result.complete,false);
      await read(opPath(run,partial.operationId),undefined,404);await read(opPath(run,partial.operationId),randomBytes(32).toString("hex"),404);
      await read(opPath(run,partial.operationId)+"/record",randomBytes(32).toString("hex"),404);
      await waitFor(async()=>{const end=await endings(run.id);return end.length===1&&end;},"the original run's unique cancellation/dependency terminal");
      assert.equal((await journal(run.id,"resume-receipt")).length,0,"Partial data is retained without silently resuming a cancelled dependent turn");
      if(cancelTarget==="run")assert.equal((await endings(run.id))[0].outcome.type,"cancelled");
      const persisted=(await operationsFor(run.id))[0];assert.deepEqual(persisted.checkpoint.validatedResult.items,before.items);
      const remote=submissions.find(x=>x.operationId===partial.operationId);
      await waitFor(()=>remoteCancellations.some(x=>x.remoteId===remote.remoteId),"the original remote task cancellation");
      proof.push({kind,runId:run.id,cancelTarget,operationId:partial.operationId,partialItems:before.items,
        statusItems:status.result.items,recordItems:record.result.items,oneTerminal:true,budget:await budgetFor(run.id,1)});
      continue;
    }
    if(mode==="early"){
      early=await waitFor(async()=>{
        const ops=await operationsFor(run.id);
        const checks=await journal(run.id,"native-ready-check");
        return ops[0]?.status==="complete"&&checks.some(x=>!x.ready)&&{operationId:ops[0].operationId,receiptBeforeNativeReady:true};
      },"receipt before original native session ready");
    }
    if(mode==="recover"||mode==="cancel"){
      const held=await waitJournal(run,"native-result-ready",x=>x.outcome==="answer");
      if(mode==="recover"){
        const before=(await readFile(join(output,"native",run.id,"resume-"+operationCount,"provider.ndjson"),"utf8"));
        const nativeBefore=(await readFile(join(output,"native",run.id,"resume-"+operationCount,"native.ndjson"),"utf8"));
        for(const worker of workers)await stop(worker,"SIGKILL");
        workers=[await begin("worker"),await begin("worker")];
        const recovery=await waitJournal(run,"resume-recovery",x=>x.resumeId===held.resumeId&&x.outcome==="answer");
        assert.notEqual(recovery.pid,held.pid);
        assert.equal(await readFile(join(output,"native",run.id,"resume-"+operationCount,"provider.ndjson"),"utf8"),before);
        assert.equal(await readFile(join(output,"native",run.id,"resume-"+operationCount,"native.ndjson"),"utf8"),nativeBefore);
      }else{
        const cancelled=await api(runPath(run),run.key,"DELETE");assert.equal(cancelled.status,204);
        await run.stream;
        assert.equal((await journal(run.id,"resume-answer")).length,0);
        assert.equal((await endings(run.id)).length,1);
        assert.equal((await endings(run.id))[0].outcome.type,"cancelled");
        assert.equal((await operationsFor(run.id)).filter(x=>x.status==="complete").length,operationCount);
        proof.push({kind,runId:run.id,operations:operationCount,cancelledAfterResult:true,oneTerminal:true,budget:await budgetFor(run.id)});
        continue;
      }
    }
    if(mode==="unknown"||mode==="unknown-sent"){
      let held,driverToStop;
      if(mode==="unknown")held=await waitJournal(run,"native-resume-not-started");
      else{
        const marker=await waitFor(async()=>{
          const raw=await readFile(join(output,"native",run.id,"resume-"+operationCount,"model-response-held.json"),"utf8").catch(e=>e.code==="ENOENT"?undefined:Promise.reject(e));
          return raw&&JSON.parse(raw);
        },"final model request arrived before withheld response");
        assert.equal(marker.responseSent,false);
        held=(await journal(run.id,"resume-receipt")).at(-1);
        driverToStop=marker.driverPid;
      }
      for(const worker of workers)await stop(worker,"SIGKILL");
      // Stop the runtime first so it cannot consume the injected native transport failure.
      if(driverToStop)process.kill(-driverToStop,"SIGKILL");
      workers=[await begin("worker"),await begin("worker")];
      await waitJournal(run,"resume-recovery",x=>x.resumeId===held.resumeId&&x.outcome==="unknown");
      const fact=await waitFor(async()=>{const x=await read(runPath(run),run.key);return x.status==="failed"&&x;},"unknown continuation retained");
      assert.equal((await journal(run.id,"native-result-ready")).filter(x=>x.resumeId===held.resumeId).length,0);
      assert.equal((await endings(run.id)).length,1);
      proof.push({kind,runId:run.id,operations:operationCount,unknownSaved:true,status:fact.status,oneTerminal:true,budget:await budgetFor(run.id,mode==="unknown"?operationCount:operationCount+1),faultWindow:mode==="unknown"?"resumeStarted durably saved; interrupted before native dispatch":"fixed loopback provider received final native request; withheld response; terminated test native process group and worker before result"});
      continue;
    }
    const status=await waitFor(async()=>{
      const x=await read(runPath(run),run.key);
      if(x.status==="failed")throw Error("Run failed "+JSON.stringify(await endings(run.id)));
      return x.status==="complete"&&x;
    },"multi-operation answer");
    assert.equal(status.turnId,run.turnId);
    const ops=await operationsFor(run.id);
    assert.equal(ops.length,operationCount);
    assert.ok(ops.every(x=>x.status==="complete"));
    const calls=await journal(run.id,"authorized");
    assert.equal(calls.length,operationCount);
    for(let i=1;i<calls.length;i++)assert.ok(calls[i].query.includes(calls[i-1].operationId),"Decision follows the receipt of the previous batch");
    for(const op of ops){
      assert.equal(submissions.filter(x=>x.operationId===op.operationId).length,1);
      const record=await read(opPath(run,op.operationId)+"/record",run.key);
      assert.equal(record.result.items[0].url,sourceUrl+"/"+op.operationId);
      await read(opPath(run,op.operationId),randomBytes(32).toString("hex"),404);
    }
    const record=await read(runPath(run)+"/record",run.key);
    if(mode==="accepted-next"){
      const cycle=(await db.query("SELECT resume_recovery,outcome FROM runtime_executor_loop_cycles WHERE run_id=$1 AND cycle_id=0",[run.id])).rows[0];
      assert.equal(cycle.resume_recovery.state,"unconfirmed");assert.equal(cycle.resume_recovery.resumeId,early.oldResumeId);
      assert.equal(cycle.resume_recovery.receiptFingerprint,early.oldCheckpointReceiptFingerprint);
      assert.equal(cycle.resume_recovery.nextCycleId,1);assert.equal(cycle.outcome,null,"Recovery history does not overwrite the original native outcome");
      const currentBudget=await budgetFor(run.id);
      assert.deepEqual(currentBudget.requests.slice(0,early.oldBudgetReservations.length),early.oldBudgetReservations,"The old invocation reservations remain unchanged after advancing the accepted next cycle");
      early={...early,resumeRecovery:cycle.resume_recovery,oldBudgetReservationsUnchanged:true};
    }
    if(mode==="early-answer"||mode==="early-next-answer"){
      const source=submissions.find(x=>x.runId===run.id&&x.ordinal===early.requiredOrdinal);
      assert.ok(source.nonceGeneratedAt>=early.preReceiptAnswerAt,"The controlled receipt nonce is created only after the early answer");
      assert.ok(record.result.message.includes(source.receiptNonce),"The delivered answer must actually use the unpredictable original receipt value");
      assert.notEqual(record.result.message,early.message);
      assert.equal((await journal(run.id,"resume-receipt")).length,operationCount);
      early={...early,receiptNonce:source.receiptNonce,nonceGeneratedAt:source.nonceGeneratedAt};
    }
    for(let ordinal=1;ordinal<=operationCount;ordinal++){
      const directory=operationCount>1?"resume-"+ordinal:"resume";
      const consumed=JSON.parse(await readFile(join(output,"native",run.id,directory,"model-read-receipt.json"),"utf8"));
      assert.equal(consumed.operationId,ops[ordinal-1].operationId,"The original executor actually consumed the original receipt before final delivery");
    }
    for(const op of ops)assert.ok(JSON.stringify(record.result).includes(sourceUrl+"/"+op.operationId),"The final archive retains every accepted batch and its source");
    await read(runPath(run)+"/record",undefined,404);
    assert.equal((await endings(run.id)).length,1);
    assert.equal((await endings(run.id))[0].type,"RUN_FINISHED");
    assert.equal((await journal(run.id,"resume-answer")).length,mode==="recover"?0:1);
    proof.push({kind,runId:run.id,operations:ops.map(x=>({operationId:x.operationId,requestId:x.requestId})),calls,
      oneTerminal:true,early,budget:await budgetFor(run.id),sourceUrls:ops.map(x=>sourceUrl+"/"+x.operationId),final:record.result});
  }
  await writeFile(join(output,"multi-operation-proof.json"),JSON.stringify({passed:true,mode,operationCount,cases:proof,submissions,
    workers:roles.filter(x=>x.role==="worker").map(x=>x.pid),remoteCancellations,claims:(await journal(undefined,"worker-claim")),productionCalls:0},null,2)+"\n");
  console.log(JSON.stringify({passed:true,mode,operationCount,cases:proof.length,a2aSubmissions:submissions.length}));
}catch(error){
  for(const role of roles)if(role.log)console.error(role.role,role.pid,role.log);
  throw error;
}finally{
  for(const role of roles.toReversed())await stop(role);
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.end();
}
