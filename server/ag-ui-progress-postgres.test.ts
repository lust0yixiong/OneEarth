import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {once} from "node:events";
import {randomUUID} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import {EventSchema} from "@ag-ui/core/schemas";
import {agUiWorkbench} from "./ag-ui-workbench";
import {postgresTaskStore} from "./postgres-task-store";
import {productDatabase} from "./product-database";
import {taskStatusRoutes,TaskParked,type Payload} from "./task-store";
import {createRuntimeStep} from "./runtime-step";
import {runtimeActionCheckpointKind} from "./runtime-action-session";
import {runtimeTaskLease} from "./runtime-task-lease";
import {projectAgUiOperationResearchProgress} from "./ag-ui-run-progress";
import {workspaceDelegatedResearchProgress,type ResearchProgressFact} from "./research-progress";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {readResearchProgressState} from "../src/domain/native-agui-research-progress";
import {nativeAgUiStepLabels} from "../src/domain/native-agui-progress";
import type {DiscoveryResponse} from "../src/domain/types";
import {emptyFilters} from "../src/domain/spatial";

const fixture=process.env.ONEEARTH_AGUI_TEST_DATABASE_URL;
const latch=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>resolve=r);return {promise,resolve};};
const result={message:"本轮只验证持久运行阶段，没有请求模型或外部来源。"};
type Control={ready:ReturnType<typeof latch>;release:ReturnType<typeof latch>;mode:"research"|"no-checkpoint"|"reply"|"held"};

async function live(response:Response){
 assert.equal(response.status,200);assert.match(response.headers.get("content-type")||"",/text\/event-stream/);
 const frames:any[]=[],reader=response.body!.getReader(),decoder=new TextDecoder();let pending="";
 const done=(async()=>{for(;;){const {value,done}=await reader.read();if(done)break;pending+=decoder.decode(value,{stream:true});for(;;){const end=pending.indexOf("\n\n");if(end<0)break;const line=pending.slice(0,end);pending=pending.slice(end+2);if(line.startsWith("data: "))frames.push(EventSchema.parse(JSON.parse(line.slice(6))));}}assert.equal(pending,"");})();
 return {frames,done};
}
function assertBalanced(frames:any[]){
 let open:string|undefined;
 for(const frame of frames){
  if(frame.type==="STEP_STARTED"){assert.equal(open,undefined);assert.ok(Object.hasOwn(nativeAgUiStepLabels,frame.stepName));open=frame.stepName;}
  if(frame.type==="STEP_FINISHED"){assert.equal(frame.stepName,open);open=undefined;}
  if(frame.type==="RUN_FINISHED"||frame.type==="RUN_ERROR")assert.equal(open,undefined);
 }
 assert.equal(open,undefined);assert.equal(frames.filter(frame=>["RUN_FINISHED","RUN_ERROR"].includes(frame.type)).length,1);
 assert.doesNotMatch(JSON.stringify(frames),/PRIVATE_|Authorization|relay|secret|providerReasoning|https:\/\/|\/Users\//);
}

test("native HTTP streams only persisted lifecycle steps across park, recovery and one original ending",{skip:!fixture,timeout:20000},async t=>{
 assert.ok(fixture);assertPgTestDsn(fixture);
 const original=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 const tasks=await postgresTaskStore("runtime"),other=await postgresTaskStore("runtime"),db=productDatabase("RUNTIME"),controls=new Map<string,Control>();
 const app=express();app.use(express.json());
 const native=await agUiWorkbench(app,tasks,async id=>({kind:"foreground",async run(_id,signal,emit){
  const control=controls.get(id)!;control.ready.resolve();
  emit({stage:"PRIVATE_STAGE",call:{input:"PRIVATE_INPUT",output:"PRIVATE_OUTPUT"},providerReasoning:[{text:"PRIVATE_THOUGHT"}]});
  await Promise.race([control.release.promise,new Promise<never>((_resolve,reject)=>{if(signal.aborted)reject(signal.reason);else signal.addEventListener("abort",()=>reject(signal.reason),{once:true});})]);
  signal.throwIfAborted();
  if(control.mode==="reply")return {kind:"reply",payload:{result}};
  return {kind:"research",handoff:{kind:"controlled-no-model"},...(control.mode==="no-checkpoint"?{}:{checkpoint:{kind:"controlled-checkpoint"}})};
 }}));
 taskStatusRoutes(app,"/api/tasks",tasks,{researchRecords:true,chatIdentity:true,onCancelled:id=>native.cancel(id)});
 const server=app.listen(0,"127.0.0.1");await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");const origin="http://127.0.0.1:"+address.port;
 t.after(async()=>{for(const c of controls.values())c.release.resolve();await native.close();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await other.close();await tasks.close();await db.end();if(original===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=original;});
 async function until(check:()=>boolean|Promise<boolean>){for(let i=0;i<200;i++){if(await check())return;await delay(5);}assert.fail("controlled original lifecycle did not advance");}
 async function begin(mode:Control["mode"]="research"){
  const id=randomUUID(),threadId=randomUUID(),turnId=randomUUID(),control={mode,ready:latch(),release:latch()};controls.set(id,control);
  const input={protocolVersion:"1.0",runId:id,threadId,messages:[{id:turnId,role:"user",content:"核对原任务的阶段状态。"}],tools:[],context:[],state:{},forwardedProps:{oneearth:{version:1,submission:{context:{filters:emptyFilters(),caseId:null,selection:null,citation:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"controlled"}},config:{executor:"codex",model:"gpt-6-luna"}}}}};
  const stream=await live(await fetch(origin+"/api/ag-ui",{method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},body:JSON.stringify(input)}));await control.ready.promise;
  await until(()=>stream.frames.some(frame=>frame.type==="STEP_STARTED"&&frame.stepName==="foreground"));assert.equal((await tasks.get(id))?.status,"running");assert.equal(stream.frames[0].type,"RUN_STARTED");
  return {id,threadId,turnId,control,stream};
 }
 async function queued(run:Awaited<ReturnType<typeof begin>>){run.control.release.resolve();await until(()=>run.stream.frames.some(frame=>frame.type==="STEP_STARTED"&&frame.stepName==="research-queued"));assert.equal((await tasks.get(run.id))?.status,"queued");}
 async function claim(id:string){const claimed=await tasks.claim();assert.equal(claimed?.id,id);assert.ok(claimed.lease);return claimed as typeof claimed&{body:RuntimeTurnInput};}
 const first=await begin();await queued(first);let selected=await claim(first.id);await until(()=>first.stream.frames.some(frame=>frame.stepName==="research-executing"));
 // Persist both foreground and worker events through the normal Chat/worker append paths.
 const getProgress=async(id:string)=>await(await fetch(origin+"/api/tasks/"+id)).json();
 const publish=(event:Payload)=>runtimeTaskLease.run(selected.lease,()=>tasks.append(first.id,event));
 const firstAction={id:"network-first",area:"web",status:"running"};
 await publish({researchProgressFact:firstAction});
 await publish({researchProgressFact:firstAction});
 await publish({researchProgressFact:{...firstAction,status:"partial",count:4,output:"PRIVATE_OUTPUT"}});
 await publish({researchProgressFact:{id:"literature-first",area:"literature",status:"timeout",error:"PRIVATE_ERROR"}});
 await publish({researchProgressFact:{id:"network-repeat",area:"web",status:"running"}});
 await publish({researchProgressFact:{id:"invalid",area:"web",status:"running",count:8}});
 await until(()=>first.stream.frames.filter(frame=>frame.type==="STATE_SNAPSHOT").length===4);
 const research=(await getProgress(first.id)).researchProgress;
 assert.deepEqual(research,{version:1,runId:first.id,revision:4,actions:[
  {id:"network-first",order:1,area:"web",status:"partial",count:4},
  {id:"literature-first",order:2,area:"literature",status:"timeout"},
  {id:"network-repeat",order:3,area:"web",status:"running"},
 ]});
 assert.deepEqual(readResearchProgressState(first.stream.frames.filter(frame=>frame.type==="STATE_SNAPSHOT").at(-1)?.snapshot,first.id),research);
 // Each waiting state is persisted by RuntimeStep.park, which releases the
 // claimed lease; the standard STEP remains open while the task is parked.
 for(const operation of ["discover","read","discover"] as const){
  await runtimeTaskLease.run(selected.lease,async()=>{const step=await createRuntimeStep(tasks,first.id,selected.body,selected.checkpoint,new AbortController().signal,()=>{});await assert.rejects(step.park("waiting-discovery",operation),TaskParked);});
  const name=operation==="read"?"source-read-wait":"discovery-wait";await until(()=>first.stream.frames.at(-1)?.type==="STEP_STARTED"&&first.stream.frames.at(-1)?.stepName===name);
  const count=(await tasks.chat.agUiEvents(first.id)).length;await Promise.all([tasks.append(first.id,{runtimePhase:{phase:"waiting-discovery",operation},stage:"PRIVATE_WAIT"}),other.append(first.id,{runtimePhase:{phase:"waiting-discovery",operation}})]);assert.equal((await tasks.chat.agUiEvents(first.id)).length,count);
  const saved=await tasks.step!(first.id);await tasks.park!(first.id,saved!,Date.now(),{runtimePhase:{phase:"waiting-discovery",operation}});selected=await claim(first.id);await until(()=>first.stream.frames.at(-1)?.type==="STEP_STARTED"&&first.stream.frames.at(-1)?.stepName==="research-resuming");
 }
 // A genuinely expired checkpoint is recoverable; repeated maintenance and
 // the following claim do not duplicate the same already-open resuming STEP.
 await db.query("UPDATE runtime_tasks SET lease_until=0 WHERE id=$1",[first.id]);const before=(await tasks.chat.agUiEvents(first.id)).length;await other.recoverInterrupted();await other.recoverInterrupted();assert.equal((await tasks.chat.agUiEvents(first.id)).length,before);assert.equal(await runtimeTaskLease.run(selected.lease,()=>tasks.finish(first.id,"complete",{result})),false);
 selected=await claim(first.id);assert.equal(await runtimeTaskLease.run(selected.lease,()=>tasks.finish(first.id,"complete",{result})),true);await first.stream.done;assertBalanced(first.stream.frames);
 const starts=first.stream.frames.filter(frame=>frame.type==="STEP_STARTED").map(frame=>frame.stepName);assert.deepEqual(starts,["foreground","research-queued","research-executing","discovery-wait","research-resuming","source-read-wait","research-resuming","discovery-wait","research-resuming"]);
 assert.deepEqual((await tasks.terminal(first.id))?.result,result);assert.equal(await tasks.chat.latestCompleted(first.threadId),first.id);const archive=await(await fetch(origin+"/api/tasks/"+first.id+"/record")).json();assert.equal(archive.id,first.id);assert.equal(archive.turnId,first.turnId);assert.deepEqual(archive.result,result);assert.deepEqual(archive.researchProgress,research);
 assert.equal((await db.query("SELECT public_step FROM runtime_agui_runs WHERE id=$1",[first.id])).rows[0].public_step,null);const settled=(await tasks.chat.agUiEvents(first.id)).length;await tasks.append(first.id,{runtimePhase:{phase:"executing"},researchProgressFact:{id:"late",area:"synthesis",status:"done"}});await tasks.chat.append(first.id,{chatPhase:"foreground"});assert.equal(await tasks.finish(first.id,"failed",{error:"PRIVATE_LATE"}),false);assert.equal((await tasks.chat.agUiEvents(first.id)).length,settled);
 // An executor waiting for dependent discovery gives up its lease, while tailing
 // clients and GET keep one discovery step across routine claims and takeover.
 const discovery=await begin();await queued(discovery);let discoveryClaim=await claim(discovery.id);
 const executorStep={kind:runtimeActionCheckpointKind,phase:0,waitingOnDiscovery:true};
 const parkDiscovery=(checkpoint:Payload=executorStep)=>runtimeTaskLease.run(discoveryClaim.lease,()=>{
  return tasks.park!(discovery.id,checkpoint,Date.now());
 });
 const discoveryPhase={phase:"waiting-discovery",operation:"discover"};
 assert.equal(await parkDiscovery(),true);
 await until(()=>discovery.stream.frames.at(-1)?.stepName==="discovery-wait");
 for(let retry=0;retry<3;retry++){
  discoveryClaim=await claim(discovery.id);
  assert.deepEqual((await getProgress(discovery.id)).runtimePhase,discoveryPhase);
  assert.equal(await parkDiscovery(),true);
 }
 discoveryClaim=await claim(discovery.id);
 await db.query("UPDATE runtime_tasks SET lease_until=0 WHERE id=$1",[discovery.id]);
 await other.recoverInterrupted();
 assert.deepEqual((await getProgress(discovery.id)).runtimePhase,discoveryPhase);
 assert.equal(await parkDiscovery(),false);
 discoveryClaim=await claim(discovery.id);
 assert.deepEqual((await db.query(`SELECT payload#>>'{runtimePhase,phase}' AS phase FROM runtime_events
  WHERE id=$1 AND payload ? 'runtimePhase' ORDER BY seq`,[discovery.id])).rows.map(row=>row.phase),
 ["queued","executing","waiting-discovery"]);
 assert.equal(await parkDiscovery({kind:runtimeActionCheckpointKind,phase:0}),true);
 assert.deepEqual((await getProgress(discovery.id)).runtimePhase,{phase:"resuming"});
 discoveryClaim=await claim(discovery.id);
 assert.equal(await parkDiscovery({...executorStep,phase:1}),true);
 discoveryClaim=await claim(discovery.id);
 await runtimeTaskLease.run(discoveryClaim.lease,async()=>{
  assert.equal(await tasks.saveStep!(discovery.id,{kind:runtimeActionCheckpointKind,phase:2}),true);
  assert.deepEqual((await getProgress(discovery.id)).runtimePhase,{phase:"resuming"});
  assert.equal(await tasks.finish(discovery.id,"complete",{result}),true);
 });
 await discovery.stream.done;assertBalanced(discovery.stream.frames);
 assert.deepEqual(discovery.stream.frames.filter(frame=>frame.type==="STEP_STARTED").map(frame=>frame.stepName),
  ["foreground","research-queued","research-executing","discovery-wait","research-resuming","discovery-wait","research-resuming"]);
 // A synthesis timeout with one retained reference is a completed delivery
 // with a partial result; progress and the original archive agree with SSE.
 const partial=await begin();await queued(partial);const partialClaim=await claim(partial.id);
 const answerDelivery={status:"partial",reason:"timeout",materials:[
  {kind:"asset",id:"earthnano:"+"a".repeat(64),title:"实际已保存的论文资料",source:"文献资料",sourceChannel:"assertion"},
 ]} satisfies NonNullable<DiscoveryResponse["answerDelivery"]>;
 const partialResult={message:"回答整理未能完成。可打开本轮已保存的资料查看出处。",answerDelivery};
 await runtimeTaskLease.run(partialClaim.lease,async()=>{
  const fact={id:"answer-synthesis",area:"synthesis"};
  await tasks.append(partial.id,{researchProgressFact:{...fact,status:"running"}});
  await tasks.append(partial.id,{researchProgressFact:{...fact,status:"timeout"}});
  assert.equal(await tasks.finish(partial.id,"complete",{result:partialResult}),true);
 });
 await partial.stream.done;assertBalanced(partial.stream.frames);
 assert.deepEqual(partial.stream.frames.at(-1)?.result.oneearth.response,partialResult);
 assert.equal((await getProgress(partial.id)).researchProgress.actions.at(-1).status,"timeout");
 const partialRecord=await (await fetch(origin+"/api/tasks/"+partial.id+"/record")).json();
 assert.equal(partialRecord.id,partial.id);
 assert.equal(partialRecord.conversationId,partial.threadId);
 assert.equal(partialRecord.turnId,partial.turnId);
 assert.deepEqual(partialRecord.result,partialResult);
 // Business failure closes the source-read wait, but no private error/stage
 // or tool/model content is emitted as a standard progress field.
 const failed=await begin();await queued(failed);const failedClaim=await claim(failed.id);await runtimeTaskLease.run(failedClaim.lease,()=>tasks.park!(failed.id,{kind:"controlled-checkpoint"},Date.now()+10000,{runtimePhase:{phase:"waiting-discovery",operation:"read"},stage:"PRIVATE_READ"}));await until(()=>failed.stream.frames.at(-1)?.stepName==="source-read-wait");await tasks.finish(failed.id,"failed",{error:"PRIVATE_INTERNAL_FAILURE",code:"controlled_failure"});await failed.stream.done;assertBalanced(failed.stream.frames);assert.equal(failed.stream.frames.at(-1).type,"RUN_ERROR");assert.equal((await tasks.terminal(failed.id))?.code,"controlled_failure");
 // DELETE has one original ending. Late remote-stop rows never reopen STEP,
 // replace the business terminal or add another standard ending.
 const cancelled=await begin();await queued(cancelled);const cancelClaim=await claim(cancelled.id),remote=randomUUID();
 const doneTopic={id:"paper-done",area:"literature",topic:"海温"};
 const queuedTopic={id:"paper-queued",area:"literature",topic:"海平面"};
 const runningTopic={id:"paper-running",area:"literature",topic:"海浪"};
 const evidence=[{assetId:"earthnano:"+"a".repeat(64),title:"原已发表论文"}];
 await runtimeTaskLease.run(cancelClaim.lease,async()=>{
  await tasks.append(cancelled.id,{researchProgressFact:{id:"waiting-read",area:"reading",status:"running"}});
  for(const [fact,status] of [[doneTopic,"queued"],[runningTopic,"queued"],[queuedTopic,"queued"],[doneTopic,"running"]] as const)
   await tasks.append(cancelled.id,{researchProgressFact:{...fact,status}});
  await tasks.append(cancelled.id,{researchProgressFact:{...doneTopic,status:"done",count:1,evidence}});
  await tasks.append(cancelled.id,{researchProgressFact:{...runningTopic,status:"running"}});
  await tasks.append(cancelled.id,{discoveryBinding:{transport:"a2a",messageId:cancelled.id,discoveryId:remote,state:"TASK_STATE_WORKING"}});
  await tasks.park!(cancelled.id,{kind:"controlled-checkpoint"},Date.now()+10000,{runtimePhase:{phase:"waiting-discovery",operation:"discover"}});
 });
 await until(()=>cancelled.stream.frames.at(-1)?.stepName==="discovery-wait");
 assert.equal((await fetch(origin+"/api/tasks/"+cancelled.id,{method:"DELETE"})).status,204);
 await cancelled.stream.done;assertBalanced(cancelled.stream.frames);assert.deepEqual(cancelled.stream.frames.at(-1).outcome,{type:"cancelled"});
 const terminal=await tasks.terminal(cancelled.id),publicCount=(await tasks.chat.agUiEvents(cancelled.id)).length;
 assert.equal((await tasks.runtimeStatus!(cancelled.id)).remoteStop?.state,"pending");
 await tasks.recordRemoteStop!(cancelled.id,{discoveryTaskId:remote,state:"confirmed",remoteState:"TASK_STATE_CANCELED"});
 assert.deepEqual(await tasks.terminal(cancelled.id),terminal);
 assert.equal((await tasks.chat.agUiEvents(cancelled.id)).length,publicCount);
 assert.equal((await tasks.runtimeStatus!(first.id)).remoteStop,undefined);
 const cancelledProgress=(await getProgress(cancelled.id)).researchProgress;
 assert.deepEqual(cancelledProgress.actions,[
  {id:"waiting-read",order:1,area:"reading",status:"running"},
  {...doneTopic,order:2,status:"done",count:1,evidence},
  {...runningTopic,order:3,status:"failed"},
  {...queuedTopic,order:4,status:"not_started"},
 ]);
 const terminalSnapshot=cancelled.stream.frames.filter(frame=>frame.type==="STATE_SNAPSHOT").at(-1);
 assert.deepEqual(readResearchProgressState(terminalSnapshot?.snapshot,cancelled.id),cancelledProgress);
 // Cancelling one independent operation leaves the active run and the other
 // operations alone. Bulk cancellation lets an in-flight worker finish its
 // own projection before the parent acquires the AG-UI row.
 const oldSlots=process.env.ONEEARTH_RUNTIME_STEP_CONCURRENCY;
 process.env.ONEEARTH_RUNTIME_STEP_CONCURRENCY="4";
 t.after(()=>{
  if(oldSlots===undefined)delete process.env.ONEEARTH_RUNTIME_STEP_CONCURRENCY;
  else process.env.ONEEARTH_RUNTIME_STEP_CONCURRENCY=oldSlots;
 });
 const scoped=await begin();await queued(scoped);await claim(scoped.id);
 const [independentId,firstDependentId,lastDependentId]=[randomUUID(),randomUUID(),randomUUID()].sort();
 async function researchOperation(operationId:string,kind:string,independent=false){
  await tasks.operations.create({operationId,conversationId:scoped.threadId,runId:scoped.id,turnId:scoped.turnId,kind,
   input:independent?{executorCancelScope:"independent"}:{}});
  return claim(operationId);
 }
 const independent=await researchOperation(independentId,"discover-materials",true);
 const dependent=await researchOperation(firstDependentId,"research-web");
 const lastDependent=await researchOperation(lastDependentId,"research-web");
 const channel=(operationId:string,id:string,area:ResearchProgressFact["area"])=>workspaceDelegatedResearchProgress(
  operationId,"mock-original-delegate",{id,area,status:"running"},new Set([area]))!;
 const literature=channel(independentId,"literature","literature"),haina=channel(independentId,"haina","haina");
 const web=channel(firstDependentId,"web","web"),reading=channel(lastDependentId,"reading","reading");
 const saveFact=(operation:typeof independent,fact:ResearchProgressFact)=>runtimeTaskLease.run(operation.lease,
  ()=>tasks.saveStep!(operation.id,{fixture:true},{researchProgressFact:fact}));
 for(const [operation,fact] of [[independent,literature],[independent,haina],[dependent,web],[lastDependent,reading]] as const)
  assert.equal(await saveFact(operation,fact),true);
 assert.equal(await saveFact(independent,{...haina,status:"done",count:2}),true);
 assert.equal(await tasks.operations.cancel(independentId),true);
 assert.equal(await tasks.operations.cancel(independentId),false);
 assert.equal(await saveFact(independent,{...literature,status:"done",count:4}),false);
 const single=(await getProgress(scoped.id)).researchProgress;
 assert.equal(single.revision,6);
 assert.deepEqual(single.actions.map(({area,status,count}:ResearchProgressFact)=>[area,status,count]),[
  ["literature","failed",undefined],["haina","done",2],["web","running",undefined],["reading","running",undefined],
 ]);
 assert.equal((await tasks.get(scoped.id))?.status,"running");

 const workerLocked=latch(),releaseWorker=latch();
 let workerPid:number|undefined;
 const worker=tasks.operations.transaction(async tx=>{
  assert.equal((await tasks.operations.readInTransaction(tx,lastDependentId,true))?.status,"running");
  workerPid=(await tx.query<{pid:number}>("SELECT pg_backend_pid() AS pid")).rows[0].pid;
  workerLocked.resolve();
  await releaseWorker.promise;
  await projectAgUiOperationResearchProgress(tx,lastDependentId,{...reading,status:"done",count:1});
 });
 await workerLocked.promise;
 const wholeRun=tasks.finish(scoped.id,"cancelled",{code:"cancelled"});
 try{
  await until(async()=>(await db.query<{waiting:boolean}>(
   "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))) AS waiting",[workerPid])).rows[0].waiting);
 }finally{releaseWorker.resolve();}
 assert.deepEqual(await Promise.all([worker,wholeRun]),[undefined,true]);
 await scoped.stream.done;assertBalanced(scoped.stream.frames);
 assert.deepEqual(scoped.stream.frames.at(-1).outcome,{type:"cancelled"});
 const bulk=(await getProgress(scoped.id)).researchProgress;
 assert.equal(bulk.revision,8);
 assert.deepEqual(bulk.actions.map(({area,status,count}:ResearchProgressFact)=>[area,status,count]),[
  ["literature","failed",undefined],["haina","done",2],["web","failed",undefined],["reading","done",1],
 ]);
 assert.deepEqual((await tasks.operations.listForRun(scoped.id)).map(op=>op.status),["cancelled","cancelled","cancelled"]);
 assert.deepEqual(readResearchProgressState(scoped.stream.frames.filter(frame=>frame.type==="STATE_SNAPSHOT").at(-1)?.snapshot,scoped.id),bulk);
 // The old early-interruption branch has no checkpoint to resume. Its exact
 // failed business update must also close the native stream in that transaction.
 const interrupted=await begin("no-checkpoint");await queued(interrupted);await claim(interrupted.id);await until(()=>interrupted.stream.frames.at(-1)?.stepName==="research-executing");await db.query("UPDATE runtime_tasks SET lease_until=0 WHERE id=$1",[interrupted.id]);await other.recoverInterrupted();await Promise.race([interrupted.stream.done,delay(1500).then(()=>assert.fail("failed original native stream remained open"))]);assertBalanced(interrupted.stream.frames);assert.equal(interrupted.stream.frames.at(-1).type,"RUN_ERROR");assert.equal(interrupted.stream.frames.at(-1).code,"worker_interrupted");assert.equal((await tasks.get(interrupted.id))?.status,"failed");assert.equal((await tasks.terminal(interrupted.id))?.code,"worker_interrupted");const ended=(await tasks.chat.agUiEvents(interrupted.id)).length;await other.recoverInterrupted();assert.equal((await tasks.chat.agUiEvents(interrupted.id)).length,ended);
 // Foreground-only replies retain the same native message and one closed STEP.
 const ordinary=await begin("reply");ordinary.control.release.resolve();await ordinary.stream.done;assertBalanced(ordinary.stream.frames);assert.ok(!ordinary.stream.frames.some(frame=>frame.type==="STATE_SNAPSHOT"));assert.equal((await getProgress(ordinary.id)).researchProgress,undefined);assert.deepEqual(ordinary.stream.frames.filter(frame=>frame.type.startsWith("STEP_")).map(frame=>[frame.type,frame.stepName]),[["STEP_STARTED","foreground"],["STEP_FINISHED","foreground"]]);
 // New foreground stages are durable, survive status/replay, and close
 // before a terminal. Using a waiting stage also must not resurrect a run.
 const waiting=await begin("reply");
 await tasks.chat.append(waiting.id,{runtimePhase:{phase:"preparing-model"}});
 await tasks.chat.append(waiting.id,{runtimePhase:{phase:"preparing-model"},stage:"PRIVATE_WAIT"});
 await until(()=>waiting.stream.frames.at(-1)?.stepName==="preparing-model");
 assert.deepEqual((await getProgress(waiting.id)).runtimePhase,{phase:"preparing-model"});
 await tasks.chat.append(waiting.id,{runtimePhase:{phase:"finalizing-answer"}});
 await until(()=>waiting.stream.frames.at(-1)?.stepName==="finalizing-answer");
 assert.deepEqual((await getProgress(waiting.id)).runtimePhase,{phase:"finalizing-answer"});
 waiting.control.release.resolve();
 await waiting.stream.done;
 assertBalanced(waiting.stream.frames);
 assert.deepEqual(waiting.stream.frames.filter(frame=>frame.type==="STEP_STARTED").map(frame=>frame.stepName),
  ["foreground","preparing-model","finalizing-answer"]);
 assert.deepEqual((await getProgress(waiting.id)).runtimePhase,{phase:"complete"});
 const originalEnding=await tasks.chat.agUiEvents(waiting.id);
 await tasks.chat.append(waiting.id,{runtimePhase:{phase:"preparing-model"}});
 assert.deepEqual(await tasks.chat.agUiEvents(waiting.id),originalEnding);
 // Concurrent original runs retain independent phase slots and streams.
 const foreground=await begin("reply"),background=await begin();await queued(background);const parallel=await claim(background.id);await runtimeTaskLease.run(parallel.lease,()=>tasks.park!(background.id,{kind:"controlled-checkpoint"},Date.now()+10000,{runtimePhase:{phase:"waiting-discovery",operation:"read"}}));await until(()=>background.stream.frames.at(-1)?.stepName==="source-read-wait");assert.deepEqual(foreground.stream.frames.filter(frame=>frame.type.startsWith("STEP_")).map(frame=>[frame.type,frame.stepName]),[["STEP_STARTED","foreground"]]);foreground.control.release.resolve();await foreground.stream.done;await tasks.finish(background.id,"failed",{error:"PRIVATE_PARALLEL",code:"controlled_failure"});await background.stream.done;assertBalanced(foreground.stream.frames);assertBalanced(background.stream.frames);
 // Namespace compatibility: a legacy non-native task has no AG-UI run to
 // project into, and its original queue/terminal behavior stays unchanged.
 const legacy=randomUUID();await tasks.submit(legacy,{query:"legacy controlled",conversationId:randomUUID(),turnId:randomUUID()});await claim(legacy);await tasks.finish(legacy,"complete",{result});assert.deepEqual(await tasks.chat.agUiEvents(legacy),[]);
 // Foreground interruption takes the original Chat finish transaction too.
 const interruptedChat=await begin("held");await native.close();await interruptedChat.stream.done;assertBalanced(interruptedChat.stream.frames);assert.equal(interruptedChat.stream.frames.at(-1).type,"RUN_ERROR");assert.equal((await tasks.get(interruptedChat.id))?.status,"failed");
 console.log(JSON.stringify({fixedPublicNames:true,concurrentRunIsolation:true,foregroundInterruptionClosed:true,onlineParkedDiscoverAndRead:true,phaseDedupeAndReentry:true,sameRunAndTurn:true,expiredCheckpointResuming:true,staleFenceNoProgress:true,earlyInterruptionClosedStream:true,lateRemoteStopNoPublicFrames:true,businessLatestPreserved:true,models:0,externalRequests:0}));
});
