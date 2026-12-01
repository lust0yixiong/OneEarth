import assert from "node:assert/strict";
import {once} from "node:events";
import {appendFile,access,mkdir,readFile} from "node:fs/promises";
import {join} from "node:path";
import {setTimeout as pause} from "node:timers/promises";
import express from "express";
import {createRuntimeApi} from "../../server/runtime-api-service.ts";
import {postgresTaskStore} from "../../server/postgres-task-store.ts";
import {runtimeServices} from "../../server/runtime-services.ts";
import {runtimeWorkerRunner} from "../../server/runtime-worker-runner.ts";
import {workTasks} from "../../server/task-store.ts";
import {createNativeExecutorAdapters} from "./native-adapters.ts";

const state=process.env.ONEEARTH_STATE_DIR;
const dir=process.env.ONEEARTH_LOOP_PROOF_DIR;
const mode=process.env.ONEEARTH_LOOP_PROOF_MODE;
const operationCount=Number(process.env.ONEEARTH_MULTI_OPERATION_COUNT);
assert.match(state,/^\/private\/tmp\/oe-loop-proof\.[a-zA-Z0-9]+\/state$/u);
assert.match(new URL(process.env.ONEEARTH_RUNTIME_DATABASE_URL).pathname,/^\/oneearth_loop_proof_test_[a-f0-9]{12}$/u);
assert.equal(process.env.ONEEARTH_DISCOVERY_URL,"http://127.0.0.1:11805");
const role=process.argv[2];
assert.ok(role==="api"||role==="worker");
const record=(event,detail={})=>appendFile(join(dir,"adapter.ndjson"),JSON.stringify({event,at:Date.now(),pid:process.pid,...detail})+"\n");
const exists=path=>access(path).then(()=>true,()=>false);
await mkdir(join(dir,"native"),{recursive:true,mode:0o700});
const base=createNativeExecutorAdapters(join(dir,"native"),11806,{operationCount,readyDelayMs:mode==="early"?2500:0,stallFinalResponse:mode==="unknown-sent"});
const adapters=Object.fromEntries(Object.entries(base).map(([kind,adapter])=>[kind,{
  ...adapter,
  async start(context,authorize,signal){
    await record("executor-start",{runId:context.runId,kind});
    try{
      const outcome=await adapter.start(context,async call=>{
        const pending=await authorize(call);
        await record("authorized",{runId:context.runId,kind,operationId:pending.operationId,callId:pending.callId,query:call.query,ordinal:call.continuation.ordinal});
        return pending;
      },signal);
      await record(outcome.kind==="handed-off"?"executor-parked":"direct-answer",{runId:context.runId,kind});
      if(mode==="early-answer"&&outcome.kind==="handed-off"){
        const native=JSON.parse(await readFile(join(dir,"native",context.runId,"start","result.json"),"utf8"));
        await record("pre-receipt-answer",{runId:context.runId,kind,phase:"start",message:native.text,nativePid:native.nativePid});
        return {kind:"answer",message:native.text};
      }
      return outcome;
    }catch(error){
      await record("executor-error",{runId:context.runId,kind,reason:String(error.message).slice(0,700)});
      throw error;
    }
  },
  async ready(context,continuation,signal){
    const ready=await adapter.ready(context,continuation,signal);
    await record("native-ready-check",{runId:context.runId,kind,callId:continuation.callId,ready});
    return ready;
  },
  async recover(context,receipt,signal){
    const suppressed=mode==="accepted-next"&&receipt.continuation.ordinal===1;
    const outcome=suppressed?undefined:await adapter.recover(context,receipt,signal);
    await record("resume-recovery",{runId:context.runId,kind,resumeId:receipt.resumeId,outcome:outcome?.kind??"unknown",suppressed});
    return outcome;
  },
  async resume(context,receipt,signal,authorize){
    await record("resume-receipt",{runId:context.runId,kind,operationId:receipt.operationId,callId:receipt.callId,resumeId:receipt.resumeId,
      datasetIds:receipt.result?.items.map(item=>item.id)??[]});
    if(receipt.continuation.ordinal===operationCount && await exists(join(dir,"hold-before-"+context.runId))){
      await record("native-resume-not-started",{runId:context.runId,kind,resumeId:receipt.resumeId});
      while(!await exists(join(dir,"release-before-"+context.runId)))await pause(40,undefined,{signal});
    }
    const outcome=await adapter.resume(context,receipt,signal,async call=>{
      const pending=await authorize(call);
      await record("authorized",{runId:context.runId,kind,operationId:pending.operationId,callId:pending.callId,query:call.query,ordinal:call.continuation.ordinal});
      return pending;
    });
    await record("native-result-ready",{runId:context.runId,kind,resumeId:receipt.resumeId,outcome:outcome.kind});
    if(mode==="accepted-next"&&receipt.continuation.ordinal===1&&outcome.kind==="handed-off"){
      await record("accepted-next-held",{runId:context.runId,kind,resumeId:receipt.resumeId});
      while(!await exists(join(dir,"release-next-"+context.runId)))await pause(40,undefined,{signal});
    }
    if(mode==="early-next-answer"&&receipt.continuation.ordinal===1&&outcome.kind==="handed-off"){
      const native=JSON.parse(await readFile(join(dir,"native",context.runId,"resume-1","result.json"),"utf8"));
      await record("pre-receipt-answer",{runId:context.runId,kind,phase:"resume",message:native.text,nativePid:native.nativePid});
      return {kind:"answer",message:native.text};
    }
    if(receipt.continuation.ordinal===operationCount && await exists(join(dir,"hold-after-"+context.runId))){
      while(!await exists(join(dir,"release-after-"+context.runId)))await pause(40,undefined,{signal});
    }
    await record(outcome.kind==="answer"?"resume-answer":"resume-parked",{runId:context.runId,kind,resumeId:receipt.resumeId,...(outcome.kind==="answer"?{message:outcome.message}:{})});
    return outcome;
  },
}]));
if(role==="api"){
  const api=await createRuntimeApi(state,{executorLoopAdapters:adapters});
  const app=express();app.use(api.business);
  const server=app.listen(11804,"127.0.0.1");await once(server,"listening");
  process.send({role,pid:process.pid});
  process.once("SIGTERM",()=>{server.closeAllConnections();server.close(()=>void api.close().finally(()=>process.exit(0)));});
}else{
  const tasks=await postgresTaskStore("runtime");const services=runtimeServices(state,tasks);
  const runner=runtimeWorkerRunner(services,undefined,{chatHandoff:tasks.chat.handoff,operations:tasks.operations,
    workspaceEffects:tasks.workspaceEffects,executorLoopChat:tasks.chat,executorLoopAdapters:adapters});
  const stop=await workTasks(tasks,async(task,signal,emit)=>{
    await record("worker-claim",{taskId:task.id,runId:task.body.runId??task.id,operation:task.body.type==="workspace-operation",cycle:task.checkpoint?.cycleId});
    return runner.run(task,signal,emit);
  },{maintenance:runner.maintenance});
  process.send({role,pid:process.pid});
  process.once("SIGTERM",()=>void stop().then(()=>services.push.close()).then(()=>tasks.close()).finally(()=>process.exit(0)));
}
