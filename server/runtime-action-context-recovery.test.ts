import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import {waitForReleasedChatOwner} from "./fixtures/released-chat-owner";
import {Pool} from "pg";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import {catalogueActionDomain} from "./runtime-map-operation";
import {queryCatalogueActionDomain} from "./workspace-catalogue-query-operation";
import {workspaceRangeActionDomain,runWorkspaceResearchOperation} from "./workspace-research-operation";
import {createRuntimeActions,deriveRuntimeActionPhaseContext,buildCatalogueQueryTargets} from "./runtime-action-factory";
import {runtimeActionAdmission,resolveRuntimeAction,lockVerifiedActionInTransaction} from "./runtime-action-admission";
import {runtimeTaskLease} from "./runtime-task-lease";
import {executorAccessHash} from "./executor-run-authority";
import {postgresTaskStore} from "./postgres-task-store";
import {workspaceResearchStateStore} from "./workspace-research-state";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import type {RuntimeActionContext,ExecutorBinding} from "./runtime-action-domain";
const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
// Explicitly synthetic historical planning state. Current operation child
// admissions atomically queue handed_off; the separate normal API test proves
// that real boundary rather than fabricating this state as a product failure.
test("synthetic historical phase-1 planning recovery rederives original range/query targets and validates the exact saved call",{skip:!fixture,timeout:30000},async t=>{
 assert.ok(fixture);assertPgTestDsn(fixture);
 const before=process.env.ONEEARTH_RUNTIME_DATABASE_URL;process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
 const tasks=await postgresTaskStore("runtime"),db=new Pool({connectionString:fixture}),research=await workspaceResearchStateStore(new Pool({connectionString:fixture}));
 t.after(async()=>{await Promise.all([tasks.close(),db.end(),research.close()]);if(before===undefined)delete process.env.ONEEARTH_RUNTIME_DATABASE_URL;else process.env.ONEEARTH_RUNTIME_DATABASE_URL=before;});
 const loop=await createRuntimeActions(tasks),admission=runtimeActionAdmission(tasks.operations,[workspaceRangeActionDomain(tasks.operations),queryCatalogueActionDomain(),catalogueActionDomain()]);
 const grid=gridSpec("h3",2),point:[number,number]=[105,25],selection={id:cellAt(point,grid),grid,point};
 const summary={selection,filters:{...emptyFilters(),utcWindow:null},caseId:null,layer:"all" as const,metric:"products" as const,candidateCount:null,candidateIdentity:null};
 const scope={kind:"grid" as const,place:"原获准测试范围",selection,coverageScope:{id:randomUUID(),revision:"a".repeat(64),summary}};
 for(const [kind,already,mode]of [["range",0,"known"],["range",1,"known"],["query",0,"known"],["query",1,"known"],["range",0,"unknown"],["query",0,"wrong-input"]] as const){
  const id=randomUUID(),turnId=randomUUID(),conversationId=randomUUID(),key=randomBytes(32).toString("hex");
  const body:RuntimeTurnInput={query:kind==="range"?"采用当前选格":"读取原范围目录",turnId,conversationId,history:[],config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},
   context:{filters:emptyFilters(),caseId:null,citation:null,selection:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"synthetic-history"},attachedScope:[scope]},
   serverExecutorInput:{researchRevision:0,materials:[],materialContexts:[]},serverWorkspaceResearchAction:{actionId:randomUUID(),expectedRevision:0,range:{scope}}};
  const binding:ExecutorBinding={version:2,originRunId:id,originTurnId:turnId,sessionId:id,conversationId,adapter:{kind:"codex",revision:"flash-structured.v2"},config:body.config,budgetOwnerId:id,capabilities:["adopt_research_range","clear_research_range","query_catalogue","present_catalogue"]};
  const context:RuntimeActionContext={operationId:id,stepId:id,actionId:"session",conversationId,accessHash:executorAccessHash(key),confirmed:false,body:structuredClone(body),executorBinding:binding,pageHash:"c".repeat(64),frozen:{researchRevision:0},
   rangeTargets:{"range:original":{capability:"adopt_research_range",range:{scope},expectedRevision:0,targetActionId:null,explicitlyAuthorized:true}},catalogueQueryTargets:buildCatalogueQueryTargets({body,conversationId,frozen:{researchRevision:0}})};
  // Represents a legacy persisted body whose current planning phase is 1.
  body.serverRuntimeAction={binding,context,phase:1};
  await tasks.chat.admit(id,body,50,{threadId:conversationId,turnId,fingerprint:id},undefined,undefined,{accessHash:executorAccessHash(key),sources:[]});
  const sourceContext={...context,operationId:randomUUID(),stepId:randomUUID(),actionId:randomUUID(),originRunId:id,turnId,confirmed:true};
  const proposal=kind==="range"?{capability:"adopt_research_range" as const,targetRef:"range:original"}:{capability:"query_catalogue" as const,targetRef:Object.keys(context.catalogueQueryTargets!)[0]};
  const source=await tasks.operations.transaction(tx=>admission.admit(tx,"executor:"+id+":0:flash.0.0",{...sourceContext,request:proposal},resolveRuntimeAction(proposal,context),{executorSessionId:id,executorCycle:0,executorCallOrder:0,executorCompletion:"await-result",runtimeActionStepId:sourceContext.stepId}));
  const task=await tasks.claim();assert.equal(task?.id,source.operationId);assert.ok(task?.lease);
  await runtimeTaskLease.run(task!.lease,async()=>{
   if(kind==="range")await runWorkspaceResearchOperation(tasks.operations,source,new AbortController().signal,lockVerifiedActionInTransaction,async()=>({status:"ready",revision:scope.coverageScope.revision,watermark:coverageWatermarkFixture(scope.coverageScope.revision),scopeId:scope.coverageScope.id,summary,count:1,members:[],sourceIds:["haina:1"]}) as any);
   else{
    // Controlled service sample through the real fenced original receipt API.
    const dispatch=(await tasks.operations.prepareDispatch(source.operationId,source.currentStepId!))!;
    const catalogue={message:"原目录固定回执",resultBatch:{batchId:sourceContext.stepId,taskId:source.operationId,conversationId,turnId,kind:"catalogue",status:"complete",query:"冻结目录",conditions:["权威覆盖修订："+scope.coverageScope.revision],channels:[{source:"authoritative-grid-catalogue",status:"done"}],itemIds:["haina:1"]},
     gridCoverage:{status:"ready",cellId:selection.id,gridKey:grid.key,scopeId:scope.coverageScope.id,revision:scope.coverageScope.revision,count:1,members:[],sourceIds:["haina:1"],summary},
     hainaRecords:[{id:1,name:"固定原条目",description:"test",provider:"test",source:"test",version:"original-1",license:"Public",access:"Public",labels:[],card:{tags:[]}}]};
    const result={catalogue};await tasks.operations.transaction(async tx=>{await tasks.operations.receiptInTransaction(tx,{operationId:source.operationId,stepId:sourceContext.stepId,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:result},{requireLease:true});await tasks.operations.finishInTransaction(tx,source.operationId,"complete",result);});
   }
  });
  const original=(await tasks.operations.read(source.operationId))!;assert.equal(original.status,"complete");
  const derived=await deriveRuntimeActionPhaseContext(tasks.operations,context,[original],1);
  const targetRef=kind==="range"?Object.entries(derived.rangeTargets!).find(([,v])=>v.capability==="clear_research_range")![0]:Object.keys(derived.catalogueTargets!)[0];assert.ok(targetRef);
  const action={capability:kind==="range"?"clear_research_range" as const:"present_catalogue" as const,targetRef};
  const decision={kind:"operations",operations:[{action,completion:"await-result",cancelScope:"run"}]};
  const input={binding,phase:1,receipts:[admission.receipt(original)],humanAnswer:null,context:derived};
  if(mode==="wrong-input")input.context={...derived,frozen:{researchRevision:999}};
  await db.query("INSERT INTO runtime_action_calls(session_id,phase,input,state,decision) VALUES($1,1,$2,$3,$4)",[id,input,mode==="unknown"?"started":"complete",mode==="unknown"?null:decision]);
  if(already){
   // This partial historical acceptance has not yet sealed/queued the Chat.
   const c={...derived,operationId:randomUUID(),stepId:randomUUID(),actionId:randomUUID(),request:action,originRunId:id,turnId,confirmed:false};
   await tasks.operations.transaction(tx=>admission.admit(tx,"executor:"+id+":1:flash.1.0",c,resolveRuntimeAction(action,derived),{executorSessionId:id,executorCycle:1,executorCallOrder:0,executorCompletion:"await-result",runtimeActionStepId:c.stepId}));
  }
  tasks.chat.release();
  await waitForReleasedChatOwner(db);
  await tasks.chat.acquire((runId,input)=>loop.recoverPlanning(runId,input));
  const status=await tasks.chat.get(id),ops=await tasks.operations.listForRun(id),saved=(await db.query("SELECT ready,decision FROM runtime_action_calls WHERE session_id=$1 AND phase=1",[id])).rows[0];
  assert.deepEqual((await db.query("SELECT binding,context FROM runtime_action_sessions WHERE session_id=$1",[id])).rows[0],{binding:JSON.parse(JSON.stringify(binding)),context:JSON.parse(JSON.stringify(context))});
  if(mode==="unknown"){assert.equal(status?.status,"queued");assert.equal(typeof (await tasks.step!(id))?.executorWaitStarted,"number");assert.equal(ops.length,1);assert.equal(saved.decision,null);}
  else if(mode==="wrong-input"){assert.equal((await tasks.chat.terminal(id))?.code,"EXECUTOR_RESUME_BINDING_INVALID");assert.equal(ops.length,1);}
  else{assert.equal(status?.status,"queued");assert.equal((await db.query("SELECT status FROM runtime_chat_messages WHERE id=$1",[id])).rows[0].status,"handed_off");assert.equal(ops.length,2);assert.equal(saved.ready,true);assert.deepEqual(saved.decision,decision);const target=ops.find(op=>op.input.executorCycle===1)!;assert.equal((await tasks.operations.readStep(target.operationId,target.currentStepId!))?.kind,"human");}
  await tasks.finish(id,"cancelled",{error:"synthetic fixture complete",code:"cancelled"});
 }
});
