import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import {bindAgUiResume} from "./ag-ui-interrupt";
import {bindProductClarification,productClarificationHistory} from "./postgres-product-clarification";
import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import http from "node:http";
import type https from "node:https";
import test from "node:test";
import {Pool} from "pg";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import type {WorkspaceDiscoveryResult} from "../src/domain/workspace-discovery";
import {workspaceDiscoveryReply} from "./ag-ui-persistence";
import {prepareExecutorLoop,resumeExecutorLoop,workspaceDiscoveryExecutorProjection} from "./executor-loop";
import {productExecutorAdapters} from "./product-executor";
import {modelExecutionContext} from "./model-execution-context";
import {postgresTaskStore} from "./postgres-task-store";
import {runtimeTaskLease} from "./runtime-task-lease";
import {closeRuntimeModelCapacity} from "./runtime-model-capacity";
import {TaskParked} from "./task-store";
import {workspaceDiscoveryOperations} from "./workspace-discovery-operations";
import {workspaceResearchStateStore} from "./workspace-research-state";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {executorDiscoveryTool,ExecutorLoopAdmissionRejected,ExecutorLoopAdmissionInterrupted} from "./executor-loop-contract";
import type {WorkspaceDiscovery} from "./workspace-discovery-operations";
import {executorAccessHash} from "./executor-run-authority";
import type {ExecutorSourceRequest} from "./executor-run-authority";

const fixture=process.env.ONEEARTH_PRODUCT_EXECUTOR_TEST_DATABASE_URL;
test("registered Flash text decisions preserve scoped receipts, source capabilities and stateless application sessions",{skip:!fixture,timeout:30_000},async t=>{
 assert.ok(fixture);assertPgTestDsn(fixture);
 const before=new Map(["ONEEARTH_RUNTIME_DATABASE_URL","ONEEARTH_EXECUTOR_LOOP_ENABLED","DEEPSEEK_API_KEY"].map(key=>[key,process.env[key]]));
 process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;process.env.ONEEARTH_EXECUTOR_LOOP_ENABLED="true";process.env.DEEPSEEK_API_KEY="FIXTURE_ONLY";
 const api=await postgresTaskStore("runtime"),worker=await postgresTaskStore("runtime"),pg=new Pool({connectionString:fixture});
 const grid=gridSpec("h3",2),point:[number,number]=[99,38],selection={id:cellAt(point,grid),point,grid};
 const coverageScope={id:randomUUID(),revision:"a".repeat(64),summary:{selection,filters:emptyFilters(),caseId:null,layer:"all" as const,metric:"products" as const,candidateCount:null,candidateIdentity:null}};
 const state=await workspaceResearchStateStore(new Pool({connectionString:fixture}),async()=>({status:"ready",scopeId:coverageScope.id,revision:coverageScope.revision,watermark:coverageWatermarkFixture(coverageScope.revision),summary:coverageScope.summary,cellId:selection.id,gridKey:grid.key,count:1,members:[],sourceIds:[]}));
 const discovery=workspaceDiscoveryOperations(api.operations,undefined,api.runtimeStatus,api.chat),projection=workspaceDiscoveryExecutorProjection(api.chat);
 const inputs:any[]=[],wires:Buffer[]=[];
 const server=http.createServer(async(req,res)=>{
  const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));const wire=Buffer.concat(chunks);wires.push(wire);
  const body=JSON.parse(wire.toString()),prompt=body.input[1].content[0].text;
  assert.deepEqual(body.tools,[]);assert.equal(body.tool_choice,"none");assert.equal(body.previous_response_id,undefined);
  const input=JSON.parse(prompt.split("ONEEARTH_EXECUTOR_INPUT\n")[1]);inputs.push(input);
  if(input.session.query==="模拟未知结果"){res.writeHead(429).end();return;}
  if(input.session.query==="首项范围竞态"){
   const snapshot=await state.read(input.session.conversationId);
   assert.equal((await state.apply(input.session.conversationId,{kind:"clear-research-range",actionId:randomUUID(),expectedRevision:snapshot.revision},{source:"workspace"})).status,200);
  }
  let output:unknown;
  if(input.session.query==="产品卡后新问题")output={kind:"answer",message:"新独立问题已按获准历史回答。"};
  else if(input.session.query==="产品澄清卡恢复路由")output={kind:"clarify",message:"选择哪个时段？",options:["2020年","2021年"]};
  else if(input.session.query==="仅独立资料确认")output={kind:"operations",operations:[{query:"独立资料甲",completion:"independent",cancelScope:"independent"},{query:"独立资料乙",completion:"independent",cancelScope:"independent"}]};
  else if(input.session.query==="混合独立与依赖")output=!input.receipt?{kind:"operations",operations:[{query:"无需等待的独立项",completion:"independent",cancelScope:"independent"},{query:"必须等待的依赖项",completion:"await-result",cancelScope:"run"}]}:{kind:"answer",message:"读到原依赖回执："+input.receipt.result.items[0].title};
  else if(input.session.query==="起始决策部分受理"||input.session.query==="策略拒绝保留首项"){
   output=input.receipt?{kind:"answer",message:"读到两项原回执："+input.receipt.receipts.map((r:any)=>r.result.items[0].title).join("；")}:
    {kind:"operations",operations:[{query:"同决策第一项",completion:"await-result",cancelScope:"run"},{query:"同决策第二项",completion:"await-result",cancelScope:input.session.query==="策略拒绝保留首项"?"independent":"run"}]};
  }else if(input.session.query==="续接决策部分受理"){
   output=!input.receipt?{kind:"operations",operations:[{query:"续接前置资料",completion:"await-result",cancelScope:"run"}]}:
    input.receipt.continuation.cycleId===0?{kind:"operations",operations:[{query:"续接决策第一项",completion:"await-result",cancelScope:"run"},{query:"续接决策第二项",completion:"await-result",cancelScope:"run"}]}:
    {kind:"answer",message:"读到续接的两项原回执："+input.receipt.receipts.map((r:any)=>r.result.items[0].title).join("；")};
  }else if(input.session.query==="在旧资料上继续发现"&&input.session.authorized.materials.length){
   output=!input.receipt?{kind:"operations",operations:[{query:"依据旧资料"+input.session.authorized.materials[0].items[0].title,completion:"await-result",cancelScope:"run"}]}:
    {kind:"answer",message:"结合旧批次与新回执："+input.receipt.result.items[0].title};
  }else if(input.session.authorized.materials.length){
   const second=input.session.authorized.materials.at(-1);output={kind:"answer",message:"依据获准旧批次："+second.items[0].title+" "+second.items[0].url};
  }else if(!input.receipt)output={kind:"operations",operations:[{query:"首批冰川资料",completion:"await-result",cancelScope:"run"}]};
  else if(input.receipt.continuation.cycleId===0)output={kind:"operations",operations:[{query:"依据"+input.receipt.result.items[0].title+"查第二批",completion:"await-result",cancelScope:"run"}]};
  else output={kind:"answer",message:"已核原回执："+input.receipt.result.items[0].title+" "+input.receipt.result.items[0].url};
  const text=JSON.stringify(output);res.writeHead(200,{"content-type":"text/event-stream"});res.end("data: "+JSON.stringify({type:"response.output_text.done",sequence_number:0,item_id:"one",output_index:0,content_index:0,text})+"\n\ndata: "+JSON.stringify({type:"response.completed",sequence_number:1,response:{status:"completed"}})+"\n\n");
 });server.listen(0,"127.0.0.1");await once(server,"listening");const address=server.address();assert.ok(address&&typeof address!=="string");
 const transport=((options:any,callback:any)=>{assert.equal(options.hostname,"api.deepseek.com");return http.request({...options,protocol:"http:",hostname:"127.0.0.1",port:address.port},callback);}) as typeof https.request;
 const [adapters]=await Promise.all([productExecutorAdapters(api.operations,transport),productExecutorAdapters(worker.operations,transport),productExecutorAdapters(api.operations,transport)]);assert.ok(adapters.codex);const adapter=adapters.codex;
 t.after(async()=>{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));await Promise.all([api.close(),worker.close(),pg.end(),state.close(),closeRuntimeModelCapacity()]);
  for(const [key,value] of before)if(value===undefined)delete process.env[key];else process.env[key]=value;});
 const conversationId=randomUUID(),actionId=randomUUID();
 const adopted=await state.apply(conversationId,{kind:"adopt-research-range",actionId,expectedRevision:0,range:{scope:{kind:"grid",selection,place:"祁连山",coverageScope}}},{source:"workspace"});assert.equal(adopted.status,200);
 async function begin(query:string,sources?:ExecutorSourceRequest,parentId?:string,selectedDiscovery:WorkspaceDiscovery=discovery,deferFinish=false){
  const runId=randomUUID(),turnId=randomUUID(),key=randomBytes(32).toString("hex"),observed=await state.read(conversationId),scope=observed.range?.scope;
  const body:RuntimeTurnInput={query,conversationId,turnId,history:[],config:{executor:"codex",model:"deepseek-flash",provider:"deepseek"},
   context:{filters:emptyFilters(),caseId:null,citation:null,selection:scope?.selection??null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"window-only"},...(scope?{attachedScope:[scope]}:{})},
   ...(scope?{serverWorkspaceResearch:{revision:observed.revision,actionId:observed.actionId!}}:{}),...(parentId?{previousTaskId:parentId}:{})};
  const prep=await prepareExecutorLoop(runId,body,key,adapter,api,selectedDiscovery,state,{operations:api.operations,sources});assert.ok("kind" in prep&&prep.kind==="foreground");
  if(!("kind" in prep)||prep.kind!=="foreground")throw Error("missing product foreground");
  await api.chat.admit(runId,body,4,{threadId:conversationId,turnId,fingerprint:"fixed-"+runId},body.serverWorkspaceResearch,undefined,prep.executorAuthority);
  const outcome=await modelExecutionContext.run({role:"foreground",taskId:runId,tasks:api},()=>prep.run(runId,new AbortController().signal,()=>{}));
  if(outcome.kind==="reply"&&!deferFinish)await api.chat.finish(runId,outcome.payload.error?"failed":"complete",outcome.payload);
  return {runId,key,body,outcome};
 }
 async function claim(id:string){
  await pg.query("UPDATE runtime_tasks SET updated=0 WHERE id=$1",[id]);await pg.query("UPDATE runtime_steps SET wake_at=0 WHERE id=$1",[id]);
  for(let tries=0;tries<10;tries++){const task=await worker.claim();assert.ok(task?.lease);if(task.id===id)return task;
   await runtimeTaskLease.run(task.lease,()=>worker.park!(task.id,task.checkpoint!,Date.now()+60_000));}
  throw Error("could not claim original identity");
 }
 async function receive(operationId:string){
  const task=await claim(operationId),op=await worker.operations.read(operationId);assert.ok(op?.currentStepId);
  const nonce=randomBytes(8).toString("hex");
  await runtimeTaskLease.run(task.lease!,()=>worker.operations.transaction(async db=>{
   const dispatch=await worker.operations.prepareDispatchInTransaction(db,operationId,op.currentStepId!);assert.ok(dispatch);
   const result:WorkspaceDiscoveryResult={batchId:operationId,query:String(op.input.query),complete:true,items:[{kind:"dataset",id:"haina:"+nonce,title:"实际资料 "+nonce,source:"回环目录",url:"https://example.test/"+nonce}]};
   assert.equal((await worker.operations.receiptInTransaction(db,{operationId,stepId:op.currentStepId!,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{batchId:operationId}},{requireLease:true})).status,"accepted");
   assert.equal(await worker.operations.completeInTransaction(db,operationId,{result},tx=>projection(tx,op.activeRunId!,"complete",result,operationId)),true);
  }));return nonce;
 }
 async function resume(original:Awaited<ReturnType<typeof begin>>,selectedDiscovery:WorkspaceDiscovery=discovery){
  const task=await claim(original.runId);
  return runtimeTaskLease.run(task.lease!,()=>modelExecutionContext.run({role:"background",taskId:original.runId,tasks:worker},async()=>{
   const result=await resumeExecutorLoop({id:original.runId,body:original.body,checkpoint:task.checkpoint!},new AbortController().signal,worker,worker.operations,adapters,await worker.chat.handoff(original.runId),selectedDiscovery);
   if(!(result instanceof TaskParked))await worker.finish(original.runId,"error" in result?"failed":"complete",result);return result;
  }));
 }
 const first=await begin("请找两批相关冰川资料");assert.equal(first.outcome.kind,"handed-off");
 let ops=await api.operations.listForRun(first.runId);assert.equal(ops.length,1);assert.deepEqual(ops[0].input.scope,(await state.read(conversationId)).range!.scope);
 const frozenScope=ops[0].input.scope;
 const nonce1=await receive(ops[0].operationId);
 assert.equal((await state.apply(conversationId,{kind:"clear-research-range",actionId:randomUUID(),expectedRevision:1},{source:"workspace"})).status,200);
 assert.ok(await resume(first) instanceof TaskParked);
 ops=await api.operations.listForRun(first.runId);assert.equal(ops.length,2);const second=ops.find(op=>op.input.executorCycle===1)!;assert.ok(String(second.input.query).includes(nonce1));assert.deepEqual(second.input.scope,frozenScope);assert.equal(second.input.researchRevision,1);
 const nonce2=await receive(second.operationId),final=await resume(first);assert.ok("result" in final);assert.equal("error" in final,false);assert.ok(JSON.stringify(final.result).includes(nonce2));assert.equal(inputs.length,3);
 assert.equal((await discovery.operationsForRun(first.runId,first.key))?.operations.length,2);assert.equal(await discovery.operationsForRun(first.runId,randomBytes(32).toString("hex")),undefined);
 const count=inputs.length;
 await assert.rejects(begin("第二批用了什么数据？",{discoveryRunReference:{runId:first.runId,accessKey:"b".repeat(64)}},first.runId));
 await assert.rejects(begin("第二批用了什么数据？",undefined,first.runId));assert.equal(inputs.length,count);
 const follow=await begin("第二批用了什么数据？",{discoveryRunReference:{runId:first.runId,accessKey:first.key}},first.runId);
 assert.equal(follow.outcome.kind,"reply");assert.equal((await api.operations.listForRun(follow.runId)).length,0);assert.equal(inputs.length,4);
 assert.equal(inputs.at(-1).session.authorized.materials.length,2);assert.equal(inputs.at(-1).session.authorized.materials[1].batchId,second.operationId);assert.ok(JSON.stringify(follow.outcome).includes(nonce2));assert.equal(inputs.at(-1).session.authorized.scope,undefined);assert.deepEqual(inputs.at(-1).session.authorized.materialContexts[1].scope,frozenScope);assert.ok(JSON.stringify(inputs.at(-1)).includes(nonce2));
 const protectedBinding=(await api.chat.workspaceDiscoveryArchive(follow.runId))!;assert.deepEqual(protectedBinding,{executorRunId:follow.runId});
 assert.equal(await discovery.authorizeArchive(protectedBinding,conversationId,follow.key),true);assert.equal(await discovery.authorizeArchive(protectedBinding,conversationId,first.key),false);
 assert.doesNotMatch((await api.get(follow.runId))!.body,new RegExp(first.key+"|"+follow.key));
 process.env.ONEEARTH_EXECUTOR_LOOP_ENABLED="false";assert.deepEqual(await productExecutorAdapters(api.operations,transport),{});
 assert.equal(await discovery.authorizeArchive(protectedBinding,conversationId,follow.key),true);assert.equal(await discovery.authorizeArchive(protectedBinding,conversationId,first.key),false);
 const oldOperationId=randomUUID(),oldBatchId=randomUUID(),oldStepId=randomUUID(),oldKey=randomBytes(32).toString("hex");
 const selectedResult:WorkspaceDiscoveryResult={batchId:oldBatchId,query:"历史独立批次",complete:true,items:[{kind:"dataset",id:"haina:legacy",title:"旧批次原资料",source:"原公开目录",url:"https://example.test/legacy"}]};
 await api.operations.create({operationId:oldOperationId,conversationId,kind:"discover-materials",input:{actionId:randomUUID(),accessHash:executorAccessHash(oldKey),query:selectedResult.query,researchRevision:2},
  checkpoint:{},wait:{stepId:oldStepId,kind:"service",request:{capability:"discover-materials"}},wakeAt:Date.now()});
 const oldJob=await claim(oldOperationId);
 await runtimeTaskLease.run(oldJob.lease!,()=>worker.operations.transaction(async db=>{
  const dispatch=await worker.operations.prepareDispatchInTransaction(db,oldOperationId,oldStepId);assert.ok(dispatch);
  assert.equal((await worker.operations.receiptInTransaction(db,{operationId:oldOperationId,stepId:oldStepId,kind:"service",requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{batchId:oldBatchId}},{requireLease:true})).status,"accepted");
  assert.equal(await worker.operations.completeInTransaction(db,oldOperationId,{result:selectedResult}),true);
 }));
 assert.notEqual(oldOperationId,oldBatchId);
 const legacyId=randomUUID(),legacyTurn=randomUUID(),legacyKey=randomBytes(32).toString("hex"),legacyBody={...follow.body,turnId:legacyTurn,query:"整理这一原批次"};
 delete legacyBody.serverExecutorInput;delete legacyBody.previousTaskId;
 const legacyAuthority=await discovery.authorityForReference(conversationId,{operationId:oldOperationId,batchId:oldBatchId,accessKey:oldKey},legacyKey);assert.ok(legacyAuthority);
 const beforeStatic=inputs.length;
 await api.chat.admit(legacyId,legacyBody,4,{threadId:conversationId,turnId:legacyTurn,fingerprint:"static-"+legacyId},undefined,{kind:"reference",result:workspaceDiscoveryReply(oldOperationId,selectedResult,true)},legacyAuthority);
 const legacyBinding=(await api.chat.workspaceDiscoveryArchive(legacyId))!;
 assert.equal(await discovery.authorizeArchive(legacyBinding,conversationId,legacyKey),true);assert.equal(await discovery.authorizeArchive(legacyBinding,conversationId,first.key),false);
 assert.equal((await discovery.operationsForRun(legacyId,legacyKey))?.operations.length,0);assert.equal((await api.operations.listForRun(legacyId)).length,0);
  assert.equal((await api.operations.read(oldOperationId))?.activeRunId,undefined);assert.equal(inputs.length,beforeStatic);
 process.env.ONEEARTH_EXECUTOR_LOOP_ENABLED="true";
 const oldReference={operationId:oldOperationId,batchId:oldBatchId,accessKey:oldKey};
 await assert.rejects(begin("不要把凭据送模型："+oldKey,{discoveryReference:oldReference}),error=>{
  const refusal=error as {status?:number;code?:string;message?:string};
  assert.equal(refusal.status,409);assert.equal(refusal.code,"DISCOVERY_QUERY_REQUIRES_REDACTION");
  assert.equal(refusal.message?.includes(oldKey),false);return true;
 });assert.equal(inputs.length,beforeStatic);
 await assert.rejects(begin("拒绝伪造旧批次",{discoveryReference:{...oldReference,batchId:randomUUID()}}));assert.equal(inputs.length,beforeStatic);
 const oldFollow=await begin("解释旧批次",{discoveryRunReference:{runId:legacyId,accessKey:legacyKey}},legacyId);
 assert.equal(oldFollow.outcome.kind,"reply");
 if(oldFollow.outcome.kind!=="reply")throw Error("old source should produce an authorized answer");
 assert.deepEqual((oldFollow.outcome.payload.result as {workspaceDiscoveries:unknown[]}).workspaceDiscoveries,[{operationId:oldOperationId,...selectedResult}]);
 assert.equal(inputs.at(-1).session.authorized.materials[0].batchId,oldBatchId);assert.equal(inputs.at(-1).session.authorized.materialContexts[0].operationId,oldOperationId);
 assert.equal(inputs.at(-1).session.authorized.materialContexts[0].batchId,oldBatchId);
 const mixed=await begin("在旧资料上继续发现",{discoveryReference:oldReference});assert.equal(mixed.outcome.kind,"handed-off");
 const [fresh]=(await api.operations.listForRun(mixed.runId));assert.ok(fresh);await receive(fresh.operationId);
 const mixedReply=await resume(mixed);assert.ok("result" in mixedReply);assert.equal("error" in mixedReply,false);
 const batches=(mixedReply.result as {workspaceDiscoveries:Array<{operationId:string;batchId:string}>}).workspaceDiscoveries;
 assert.deepEqual(batches.map(batch=>[batch.operationId,batch.batchId]),[[oldOperationId,oldBatchId],[fresh.operationId,fresh.operationId]]);
 assert.equal((await api.operations.read(oldOperationId))?.activeRunId,undefined);
 const budgets=await pg.query("SELECT requests FROM runtime_model_budgets WHERE task_id=$1",[first.runId]);assert.equal(budgets.rows[0].requests,3);
 const receipts=await pg.query("SELECT input_bytes,input_sha256 FROM runtime_model_request_receipts WHERE task_id=$1 ORDER BY ordinal",[first.runId]);
 assert.equal(receipts.rows.length,3);assert.deepEqual(receipts.rows.map(row=>row.input_bytes),wires.slice(0,3).map(wire=>wire.length));
 const cached=(await pg.query("SELECT input FROM runtime_product_executor_calls WHERE run_id=$1 AND invocation_id=':resume:1'",[first.runId])).rows[0].input;
 const context={runId:first.runId,conversationId,turnId:first.body.turnId,query:first.body.query,config:first.body.config,discoveryTool:executorDiscoveryTool,authorized:first.body.serverExecutorInput};
 const readCount=inputs.length;
 assert.equal((await adapter.recover!(context,cached.receipt,new AbortController().signal))?.kind,"answer");assert.equal(inputs.length,readCount);
 assert.equal(await adapter.recover!({...context,conversationId:randomUUID()},cached.receipt,new AbortController().signal),undefined);
 process.env.ONEEARTH_EXECUTOR_LOOP_ENABLED="true";
 assert.equal((await state.apply(conversationId,{kind:"adopt-research-range",actionId:randomUUID(),expectedRevision:2,range:{scope:{kind:"grid",selection,place:"原区域",coverageScope}}},{source:"workspace"})).status,200);
 const raced=await begin("首项范围竞态");assert.equal(raced.outcome.kind,"reply");
 if(raced.outcome.kind!=="reply")throw Error("scope conflict must be an explicit ending");
 assert.equal(raced.outcome.payload.code,"WORKSPACE_REVISION_CONFLICT");assert.equal((await api.operations.listForRun(raced.runId)).length,0);
 assert.equal((await api.get(raced.runId))?.status,"failed");assert.equal((await state.read(conversationId)).revision,4);
 assert.equal(inputs.at(-1).session.authorized.scope.conditionRevision,3);
 await assert.rejects(begin("模拟未知结果"));const unknown=inputs.at(-1).session;
 const unknownCount=inputs.length;
 const unknownBody=JSON.parse((await api.get(unknown.runId))!.body);
 await assert.rejects(adapter.start({runId:unknown.runId,conversationId,turnId:unknownBody.turnId,query:unknownBody.query,config:unknownBody.config,
  discoveryTool:executorDiscoveryTool,authorized:unknownBody.serverExecutorInput},async()=>{throw Error("unknown invocation must not propose tools");},new AbortController().signal),/UNKNOWN/u);
 assert.equal(inputs.length,unknownCount);
 assert.equal((await pg.query("SELECT requests FROM runtime_model_budgets WHERE task_id=$1",[unknown.runId])).rows[0].requests,1);
 assert.equal(await adapter.reconcile!({runId:unknown.runId,conversationId,turnId:unknownBody.turnId,query:unknownBody.query,config:unknownBody.config,discoveryTool:executorDiscoveryTool,authorized:unknownBody.serverExecutorInput},0,async()=>{throw Error("unknown model output cannot authorize");},new AbortController().signal),undefined);assert.equal(inputs.length,unknownCount);


 // The saved decision has the original v1 row shape; only the first admission
 // commits before the simulated process loss. Recovery must not replay the model.
 const interruptSecond=(cycleId:number):WorkspaceDiscovery=>{
  let calls=0;return {...discovery,admitExecutorCycleTool:async input=>{
   if((input.cycleId??0)===cycleId&&++calls===2)throw Error("SIMULATED_PROCESS_LOSS_BEFORE_SECOND_INSERT");
   return discovery.admitExecutorCycleTool(input);
  }};
 };
 const liveRevision=(await state.read(conversationId)).revision;
 assert.equal((await state.apply(conversationId,{kind:"adopt-research-range",actionId:randomUUID(),expectedRevision:liveRevision,range:{scope:{kind:"grid",selection,place:"恢复冻结范围",coverageScope}}},{source:"workspace"})).status,200);
 const interrupted=await begin("起始决策部分受理",undefined,undefined,interruptSecond(0));
 let partial=await api.operations.listForRun(interrupted.runId);assert.equal(partial.length,1);
 const originalOperation=partial[0],frozenRevision=originalOperation.input.researchRevision;
 const oldRow=(await pg.query("SELECT state,decision,outcome FROM runtime_product_executor_calls WHERE run_id=$1 AND invocation_id='start'",[interrupted.runId])).rows[0];
 assert.equal(oldRow.state,"complete");assert.equal(oldRow.decision.operations.length,2);assert.equal(oldRow.outcome,null);
 const firstNonce=await receive(originalOperation.operationId),beforeRecovery=inputs.length;
 assert.equal((await state.apply(conversationId,{kind:"clear-research-range",actionId:randomUUID(),expectedRevision:Number(frozenRevision)},{source:"workspace"})).status,200);
 let outage=true;
 const transient:WorkspaceDiscovery={...discovery,admitExecutorCycleTool:async input=>{
  if(input.callId==="flash.0.1"&&outage){outage=false;throw new (await import("./workspace-discovery-operations")).WorkspaceDiscoveryConflict(503,"DISCOVERY_OPERATION_UNAVAILABLE","暂不可用");}
  return discovery.admitExecutorCycleTool(input);
 }};
 assert.ok(await resume(interrupted,transient) instanceof TaskParked);
 assert.equal((await pg.query("SELECT outcome FROM runtime_product_executor_calls WHERE run_id=$1 AND invocation_id='start'",[interrupted.runId])).rows[0].outcome,null);
 assert.equal((await api.operations.listForRun(interrupted.runId)).length,1);assert.equal(inputs.length,beforeRecovery);
 assert.ok(await resume(interrupted) instanceof TaskParked);
 partial=await api.operations.listForRun(interrupted.runId);assert.equal(partial.length,2);assert.equal(inputs.length,beforeRecovery);
 const missing=partial.find(op=>op.operationId!==originalOperation.operationId)!;
 assert.equal(missing.input.executorCallId,"flash.0.1");assert.equal(missing.input.researchRevision,frozenRevision);assert.deepEqual(missing.input.scope,originalOperation.input.scope);assert.equal(missing.input.accessHash,originalOperation.input.accessHash);
 assert.deepEqual((await api.operations.steps(originalOperation.operationId)).map(step=>step.stepId),[originalOperation.currentStepId]);
 const identityBody=(await pg.query("SELECT body FROM runtime_operations WHERE operation_id=$1",[missing.operationId])).rows[0].body;
 const originalContext={runId:interrupted.runId,conversationId,turnId:interrupted.body.turnId,query:interrupted.body.query,config:interrupted.body.config,discoveryTool:executorDiscoveryTool,authorized:interrupted.body.serverExecutorInput};
 for(const [field,value] of [["accessHash","f".repeat(64)],["researchRevision",Number(frozenRevision)+1],["scope",{forged:true}]] as const){
  await pg.query("UPDATE runtime_operations SET body=$2 WHERE operation_id=$1",[missing.operationId,{...identityBody,input:{...identityBody.input,[field]:value}}]);
  assert.equal(await adapter.ready!(originalContext,(missing.input.executorLoop as {continuation:Record<string,unknown>}).continuation,new AbortController().signal),false);
  let verifiedCallbacks=0;
  await assert.rejects(adapter.reconcile!(originalContext,0,async()=>{verifiedCallbacks++;throw new ExecutorLoopAdmissionInterrupted("核对回调没有新受理权限");},new AbortController().signal),ExecutorLoopAdmissionInterrupted);
  assert.equal(verifiedCallbacks,1);assert.equal((await api.operations.listForRun(interrupted.runId)).length,2);assert.equal(inputs.length,beforeRecovery);
 }
 await pg.query("UPDATE runtime_operations SET body=$2 WHERE operation_id=$1",[missing.operationId,identityBody]);
 const secondNonce=await receive(missing.operationId),restored=await resume(interrupted);
 assert.ok("result" in restored);assert.ok(JSON.stringify(restored).includes(firstNonce));assert.ok(JSON.stringify(restored).includes(secondNonce));
 assert.equal((await pg.query("SELECT requests FROM runtime_model_budgets WHERE task_id=$1",[interrupted.runId])).rows[0].requests,2);

 // A stale worker may neither add the second call nor turn the known
 // decision into a durable rejection. A new fence can take it over unchanged.
 const fenced=await begin("起始决策部分受理",undefined,undefined,interruptSecond(0));
 const fencedTask=await claim(fenced.runId);assert.ok(fencedTask.lease);
 await pg.query("UPDATE runtime_tasks SET lease_fence=lease_fence+1 WHERE id=$1",[fenced.runId]);
 const fencedContext={runId:fenced.runId,conversationId,turnId:fenced.body.turnId,query:fenced.body.query,config:fenced.body.config,discoveryTool:executorDiscoveryTool,authorized:fenced.body.serverExecutorInput};
 const beforeFence=inputs.length;
 await assert.rejects(runtimeTaskLease.run(fencedTask.lease!,()=>modelExecutionContext.run({role:"background",taskId:fenced.runId,tasks:worker},()=>adapter.reconcile!(fencedContext,0,call=>discovery.admitExecutorCycleTool({
  runId:fenced.runId,conversationId,turnId:fenced.body.turnId,expectedRevision:Number(fenced.body.serverExecutorInput!.researchRevision),accessKey:"",cycleId:0,reconcile:true,
  query:call.query,callId:call.callId,continuation:call.continuation,adapter:{kind:adapter.kind,revision:adapter.revision},completion:call.completion,cancelScope:call.cancelScope,
 }),new AbortController().signal))),ExecutorLoopAdmissionInterrupted);
 assert.equal((await api.operations.listForRun(fenced.runId)).length,1);assert.equal(inputs.length,beforeFence);
 assert.equal((await pg.query("SELECT outcome FROM runtime_product_executor_calls WHERE run_id=$1 AND invocation_id='start'",[fenced.runId])).rows[0].outcome,null);
 await pg.query("UPDATE runtime_tasks SET lease_until=0 WHERE id=$1",[fenced.runId]);
 assert.ok(await resume(fenced) instanceof TaskParked);assert.equal((await api.operations.listForRun(fenced.runId)).length,2);assert.equal(inputs.length,beforeFence);

 const interruptedResume=await begin("续接决策部分受理");const [precondition]=await api.operations.listForRun(interruptedResume.runId);await receive(precondition.operationId);
 assert.ok(await resume(interruptedResume,interruptSecond(1)) instanceof TaskParked);
 let later=await api.operations.listForRun(interruptedResume.runId);assert.equal(later.length,2);
 const savedNext=(await pg.query("SELECT decision,outcome FROM runtime_product_executor_calls WHERE run_id=$1 AND invocation_id=':resume:0'",[interruptedResume.runId])).rows[0];
 assert.equal(savedNext.decision.operations.length,2);assert.equal(savedNext.outcome,null);
 const resumeCalls=inputs.length;
 const savedResumeInput=(await pg.query("SELECT input FROM runtime_product_executor_calls WHERE run_id=$1 AND invocation_id=':resume:0'",[interruptedResume.runId])).rows[0].input;
 const receiptContext={runId:interruptedResume.runId,conversationId,turnId:interruptedResume.body.turnId,query:interruptedResume.body.query,config:interruptedResume.body.config,discoveryTool:executorDiscoveryTool,authorized:interruptedResume.body.serverExecutorInput};
 let unauthorizedCalls=0;
 await assert.rejects(adapter.reconcile!(receiptContext,1,async()=>{unauthorizedCalls++;throw Error("altered receipt must not authorize");},new AbortController().signal,
  {...savedResumeInput.receipt,receipts:savedResumeInput.receipt.receipts.map((item:any,index:number)=>index===0?{...item,callId:"forged-original-call"}:item)}),error=>error instanceof ExecutorLoopAdmissionRejected&&error.code==="EXECUTOR_RESUME_BINDING_INVALID");
 assert.equal(unauthorizedCalls,0);assert.equal(inputs.length,resumeCalls);assert.equal((await api.operations.listForRun(interruptedResume.runId)).length,2);
 assert.ok(await resume(interruptedResume) instanceof TaskParked);later=await api.operations.listForRun(interruptedResume.runId);
 assert.equal(later.length,3);assert.equal(inputs.length,resumeCalls);
 const nextOps=later.filter(op=>op.input.executorCycle===1);assert.deepEqual(nextOps.map(op=>op.input.executorCallId).sort(),["flash.1.0","flash.1.1"]);
 const nextNonces:string[]=[];for(const op of nextOps)nextNonces.push(await receive(op.operationId));
 const nextAnswer=await resume(interruptedResume);assert.equal("error" in nextAnswer,false);for(const nonce of nextNonces)assert.ok(JSON.stringify(nextAnswer).includes(nonce));
 assert.equal((await pg.query("SELECT requests FROM runtime_model_budgets WHERE task_id=$1",[interruptedResume.runId])).rows[0].requests,3);

 const rejected=await begin("策略拒绝保留首项");assert.equal(rejected.outcome.kind,"handed-off");
 const [preserved]=await api.operations.listForRun(rejected.runId);assert.ok(preserved);const preservedNonce=await receive(preserved.operationId),refusalCalls=inputs.length;
 const refusalResult=await resume(rejected);assert.equal("code" in refusalResult&&refusalResult.code,"WORKSPACE_ACTION_ID_CONFLICT");
 assert.equal(inputs.length,refusalCalls);assert.equal((await api.operations.listForRun(rejected.runId)).length,1);
 assert.equal((await api.operations.read(preserved.operationId))?.status,"complete");assert.ok(JSON.stringify(refusalResult).includes(preservedNonce));
 const refusalStored=(await pg.query("SELECT outcome FROM runtime_product_executor_calls WHERE run_id=$1 AND invocation_id='start'",[rejected.runId])).rows[0].outcome;
 assert.equal(refusalStored.kind,"rejected");assert.equal((await api.get(rejected.runId))?.status,"failed");

 const mixedDependency=await begin("混合独立与依赖"),mixedOps=await api.operations.listForRun(mixedDependency.runId),mixedCalls=inputs.length;
 assert.ok(await resume(mixedDependency) instanceof TaskParked);assert.equal(inputs.length,mixedCalls);
 assert.notEqual((await api.get(mixedDependency.runId))?.status,"complete");
 const awaited=mixedOps.find(op=>op.input.executorCompletion==="await-result")!,detachedMixed=mixedOps.find(op=>op.input.executorCompletion==="independent")!;
 const dependencyNonce=await receive(awaited.operationId),mixedAnswer=await resume(mixedDependency);assert.ok(JSON.stringify(mixedAnswer).includes(dependencyNonce));assert.equal(inputs.length,mixedCalls+1);
 assert.ok(["queued","running"].includes((await api.operations.read(detachedMixed.operationId))!.status));
 const independent=await begin("仅独立资料确认");const detached=await api.operations.listForRun(independent.runId);assert.equal(detached.length,2);
 // Restore the exact old v1 interrupted shape without changing revision or
 // introducing new mandatory fields. Terminal old runs are never reopened.
 await pg.query("UPDATE runtime_product_executor_calls SET outcome=$2 WHERE run_id=$1 AND invocation_id='start'",[independent.runId,{kind:"handed-off"}]);
 await pg.query("UPDATE runtime_executor_loop_cycles SET ready=false,outcome=NULL WHERE run_id=$1",[independent.runId]);
 const independentCalls=inputs.length,ack=await resume(independent);assert.equal("error" in ack,false);assert.ok("result" in ack);assert.match(String((ack.result as {message:string}).message),/已受理2项独立资料查找.*本会话资料记录/u);
 assert.equal(detached.every(op=>["queued","running"].includes(op.status)),true);assert.equal((await api.get(independent.runId))?.status,"complete");
 const terminals=async()=>((await api.chat.agUiEvents(independent.runId)).map(item=>item.event)).filter(event=>event.type==="RUN_FINISHED"||event.type==="RUN_ERROR");
 assert.equal((await terminals()).length,1);for(const op of detached)await receive(op.operationId);assert.equal((await terminals()).length,1);assert.equal(inputs.length,independentCalls);
 const ackStored=(await pg.query("SELECT outcome FROM runtime_product_executor_calls WHERE run_id=$1 AND invocation_id='start'",[independent.runId])).rows[0].outcome;assert.equal(ackStored.kind,"answer");
 const sealedLegacy=await begin("仅独立资料确认");
 await pg.query("UPDATE runtime_product_executor_calls SET outcome=$2 WHERE run_id=$1 AND invocation_id='start'",[sealedLegacy.runId,{kind:"handed-off"}]);
 await pg.query("UPDATE runtime_executor_loop_cycles SET ready=true,outcome=NULL WHERE run_id=$1",[sealedLegacy.runId]);
 const sealedCalls=inputs.length,sealedAck=await resume(sealedLegacy);assert.ok("result" in sealedAck);assert.match(String((sealedAck.result as {message:string}).message),/已受理2项独立资料查找/u);assert.equal(inputs.length,sealedCalls);
 assert.equal((await api.operations.listForRun(sealedLegacy.runId)).length,2);
 const knownAck=await begin("仅独立资料确认"),knownText="已知的独立受理确认原文。";
 await pg.query("UPDATE runtime_product_executor_calls SET outcome=$2 WHERE run_id=$1 AND invocation_id='start'",[knownAck.runId,{kind:"answer",message:knownText}]);
 await pg.query("UPDATE runtime_executor_loop_cycles SET ready=false,outcome=NULL WHERE run_id=$1",[knownAck.runId]);
 const knownCalls=inputs.length,knownResult=await resume(knownAck);assert.ok("result" in knownResult);assert.equal((knownResult.result as {message:string}).message,knownText);assert.equal(inputs.length,knownCalls);

 // Consuming a product question ends only that card, not the conversation's
 // ability to accept ordinary new questions. A fresh store exercises cold reads.
 for(const status of ["resolved","cancelled"] as const){
  const parent=await begin("产品澄清卡恢复路由");assert.equal(parent.outcome.kind,"reply");
  assert.equal(await productClarificationHistory(api.operations,parent.runId,conversationId),false);
  const childId=randomUUID(),childKey=randomBytes(32).toString("hex"),childBody:RuntimeTurnInput={...parent.body,turnId:randomUUID(),previousTaskId:parent.runId,query:status==="resolved"?"2020年":"放弃回答原问题。"};
  delete childBody.serverExecutorInput;
  const beforeClaim:number=inputs.length;
  await assert.rejects(bindAgUiResume(api,childBody,undefined));assert.equal(inputs.length,beforeClaim);
  const resume={interruptId:parent.runId,status,...(status==="resolved"?{payload:{optionId:"option-1"}}:{})};
  const resumed=await bindProductClarification(api.operations,await bindAgUiResume(api,childBody,resume),resume,parent.key);
  await api.chat.admit(childId,resumed,4,{threadId:conversationId,turnId:resumed.turnId,fingerprint:"card-"+childId,resume},undefined,undefined,{accessHash:executorAccessHash(childKey),sources:[],parentRunId:parent.runId});
  if(status==="cancelled")await api.finish(childId,"cancelled",{error:"明确放弃",code:"cancelled"});
  else await api.chat.finish(childId,"complete",{result:{message:"已保存原补答"}});
  assert.equal(inputs.length,beforeClaim,"claim and abandonment do not replay the parent model");
  assert.equal(await productClarificationHistory(api.operations,parent.runId,conversationId),true);
  assert.equal(await productClarificationHistory(api.operations,parent.runId,randomUUID()),false);
  const cold=await postgresTaskStore("runtime");
  try{assert.equal(await productClarificationHistory(cold.operations,parent.runId,conversationId),true);}finally{await cold.close();}
  await assert.rejects(begin("产品卡后新问题",{discoveryRunReference:{runId:parent.runId,accessKey:childKey}},parent.runId));assert.equal(inputs.length,beforeClaim);
  const next=await begin("产品卡后新问题",{discoveryRunReference:{runId:parent.runId,accessKey:parent.key}},parent.runId);
  assert.equal(next.outcome.kind,"reply");assert.equal(inputs.length,beforeClaim+1);
  assert.equal((await api.chat.agUiInterrupt(parent.runId))?.status,status);
  assert.equal((await api.get(childId))?.status,status==="cancelled"?"cancelled":"complete");
 }

 {
 // Register two genuine product rounds before either ending, then finish in
 // reverse order. This creates an expired card using real AG-UI transactions.
 const earlier=await begin("产品澄清卡恢复路由",undefined,undefined,discovery,true);
 const later=await begin("产品澄清卡恢复路由",undefined,undefined,discovery,true);
 assert.equal(earlier.outcome.kind,"reply");assert.equal(later.outcome.kind,"reply");
 if(earlier.outcome.kind!=="reply"||later.outcome.kind!=="reply")throw Error("missing real product questions");
 await api.chat.finish(later.runId,"complete",later.outcome.payload);
 await api.chat.finish(earlier.runId,"complete",earlier.outcome.payload);
 assert.equal((await api.chat.agUiInterrupt(later.runId))?.status,"unavailable");
 assert.equal((await api.chat.agUiInterrupt(earlier.runId))?.status,"pending");
 assert.equal(await productClarificationHistory(api.operations,later.runId,conversationId),true);
 const ordinary:RuntimeTurnInput={...later.body,turnId:randomUUID(),previousTaskId:later.runId,query:"产品卡后新问题"};
 const beforeExpired=inputs.length;
 await assert.rejects(bindAgUiResume(api,ordinary,undefined));
 const blockedId=randomUUID();
 await assert.rejects(api.chat.admit(blockedId,ordinary,4,{threadId:conversationId,turnId:ordinary.turnId,fingerprint:"blocked-"+blockedId}));
 assert.equal(await api.get(blockedId),undefined);assert.equal(inputs.length,beforeExpired);
 await assert.rejects(bindAgUiResume(api,{...ordinary,query:"2020年"},{interruptId:later.runId,status:"resolved",payload:{optionId:"option-1"}}));
 const discardId=randomUUID(),discardKey=randomBytes(32).toString("hex"),discardResume={interruptId:earlier.runId,status:"cancelled" as const};
 const discarded=await bindProductClarification(api.operations,await bindAgUiResume(api,{...earlier.body,turnId:randomUUID(),previousTaskId:earlier.runId,query:"放弃当前卡"},discardResume),discardResume,earlier.key);
 await api.chat.admit(discardId,discarded,4,{threadId:conversationId,turnId:discarded.turnId,fingerprint:"discard-"+discardId,resume:discardResume},undefined,undefined,{accessHash:executorAccessHash(discardKey),sources:[],parentRunId:earlier.runId});
 await api.finish(discardId,"cancelled",{error:"明确放弃",code:"cancelled"});
 assert.equal(inputs.length,beforeExpired);
 await assert.rejects(bindAgUiResume(api,{...ordinary,query:"2020年"},{interruptId:later.runId,status:"resolved",payload:{optionId:"option-1"}}));
 const historyRead=await postgresTaskStore("runtime");
 try{assert.equal(await productClarificationHistory(historyRead.operations,later.runId,conversationId),true);assert.equal((await historyRead.chat.agUiInterrupt(later.runId))?.status,"unavailable");}finally{await historyRead.close();}
 await assert.rejects(begin("产品卡后新问题",{discoveryRunReference:{runId:later.runId,accessKey:discardKey}},later.runId));assert.equal(inputs.length,beforeExpired);
 const expiredFollow=await begin("产品卡后新问题",{discoveryRunReference:{runId:later.runId,accessKey:later.key}},later.runId);
 assert.equal(expiredFollow.outcome.kind,"reply");assert.equal(inputs.length,beforeExpired+1);
 assert.equal((await api.chat.agUiInterrupt(later.runId))?.status,"unavailable");
 assert.equal((await api.get(discardId))?.status,"cancelled");
 const legacyId=randomUUID(),legacyBody={...ordinary,turnId:randomUUID(),previousTaskId:undefined};
 await api.chat.admit(legacyId,legacyBody,4,{threadId:conversationId,turnId:legacyBody.turnId,fingerprint:"legacy-"+legacyId});
 await api.chat.finish(legacyId,"complete",{result:{message:"旧路径问题",clarification:true,clarificationPrompt:{kind:"chat",question:"旧路径问题"}}});
 assert.equal(await productClarificationHistory(api.operations,legacyId,conversationId),false,"a legacy question without the exact product decision is never exempted");

 }

});
