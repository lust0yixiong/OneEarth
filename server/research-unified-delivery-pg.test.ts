import {coverageWatermarkFixture} from "./fixtures/coverage-watermark";
import {assertPgTestDsn} from "../scripts/testing/pg-test-dsn.mjs";
import assert from "node:assert/strict";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {once} from "node:events";
import test from "node:test";
import {setTimeout as delay} from "node:timers/promises";
import express from "express";
import {Pool} from "pg";
import {readOneEarthAgUiEnding} from "../src/domain/native-ag-ui";
import {scopedQuestionContext} from "../src/domain/question-scope";
import type {DiscoveryResponse} from "../src/domain/types";
import {readResearchDelivery,type ResearchDelivery as Delivery} from "../src/domain/research-delivery";
import {cellAt,emptyFilters,gridSpec} from "../src/domain/spatial";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {equalExecutorKey,readExecutorAuthority} from "./executor-run-authority";
import {waitForReleasedChatOwner} from "./fixtures/released-chat-owner";
import {modelExecutionContext} from "./model-execution-context";
import {postgresTaskStore} from "./postgres-task-store";
import {readResearchHandoffV10} from "./research-handoff-skill";
import {evidenceContinuityRevision} from "./research-summary";
import type {RuntimeActionAdapter} from "./runtime-action-adapter-contract";
import type {RuntimeActionDecision} from "./runtime-action-executor";
import {lockVerifiedActionInTransaction} from "./runtime-action-admission";
import {runtimeActionLoop} from "./runtime-action-loop";
import {buildRuntimeActionPublicInput,type RuntimeActionPublicInput} from "./runtime-action-public-input";
import {createRuntimeActionRegistry} from "./runtime-action-registry";
import {researchDeliveryVersion} from "./runtime-research-context";
import {runtimeTaskLease} from "./runtime-task-lease";
import type {RuntimeServices} from "./runtime-turn";
import {spatialCoverageClient} from "./spatial-coverage-client";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";
import {taskStatusRoutes,type Payload} from "./task-store";
import {queryCatalogueActionDomain,runWorkspaceCatalogueQueryOperation} from "./workspace-catalogue-query-operation";
import {workspaceResearchStateStore} from "./workspace-research-state";
import {workspaceWebResearchDomain} from "./workspace-web-research";

const fixture=process.env.ONEEARTH_ACTION_LOOP_TEST_DATABASE_URL;
const flag="ONEEARTH_R2_UNIFIED_DELIVERY_ENABLED";
type Ref={id:string;key:string;turnId:string};
type Decide=(input:Parameters<RuntimeActionAdapter["decide"]>[0])=>RuntimeActionDecision;

const source="https://local-test.invalid/register";
const passage="The reference gauge uses millimetres.";
const finding="原说明确认基准量具的记录单位为毫米。";
const evidenceUse="读取原说明明确的单位";
const missing="清册不含任何逐件读数或量具校准记录，暂不能逐件比较。";
const startMessage="先确认是否有适用于逐件比较的原始记录。";
const handoff=readResearchHandoffV10({
  kind:"handoff",message:startMessage,firstAction:{
    purpose:"核对测量条件",work:"向记录保管方索取同批校准与逐件记录。",
    deliverable:"记录保管方、版本和缺项清单。",readyWhen:"校准与逐件记录齐备后才能逐件比较。",
    gaps:[missing],evidence:[],
  },
},new Map(),true);
const ordinary={kind:"answer",message:"沿用已经核对的交付记录。"} as const;

test("unified delivery shares the accepted step and version across PostgreSQL, AG-UI, record and authorized branches",
 {skip:!fixture,timeout:25000},async t=>{
  assert.ok(fixture);
  assertPgTestDsn(fixture);
  const previous=new Map([flag,"ONEEARTH_RUNTIME_DATABASE_URL","ONEEARTH_DISCOVERY_URL"].map(key=>[key,process.env[key]]));
  process.env.ONEEARTH_RUNTIME_DATABASE_URL=fixture;
  delete process.env[flag];
  const tasks=await postgresTaskStore("runtime");
  const db=new Pool({connectionString:fixture});
  const router=express.Router();
  taskStatusRoutes(router,"/api/tasks",tasks,{researchRecords:true,chatIdentity:true,readResearchDelivery:tasks.chat.researchDelivery,
    authorizeTask:async(task,req)=>{
      const authority=await tasks.operations.transaction(tx=>readExecutorAuthority(tx,task.id));
      return !!authority&&equalExecutorKey(authority.access_hash,req.get(workspaceDiscoveryAccessHeader));
    }});
  const catalogueCases=[
    {query:"Check the adopted test range catalogue.",status:"complete",message:"本轮已核到一条已发布的目录记录。"},
    {query:"Check the unavailable test range catalogue.",status:"failed",message:"时空服务暂不可用，未取得目录结果，原范围仍待核对。"},
  ] as const;
  const grid=gridSpec("h3",2),point:[number,number]=[105,25],selection={id:cellAt(point,grid),grid,point};
  const summary={selection,filters:emptyFilters(),caseId:null,layer:"all" as const,metric:"products" as const,
    candidateCount:null,candidateIdentity:null};
  const scopes=catalogueCases.map(item=>({...item,scope:{kind:"grid" as const,place:item.query,selection,
    coverageScope:{id:randomUUID(),revision:"e".repeat(64),summary}}}));
  const row={id:90041,name:"Published reference inventory",description:"Directory description only.",
    provider:"Fixture publisher",source:"Fixture catalogue",version:"edition-2",license:"Public",access:"Public",labels:[],card:{tags:[]}};
  const assetId="haina:"+row.id;
  const coverageRequests:string[]=[];
  let directoryRequests=0;
  const app=express().use(router).use(express.json({type:["application/json","application/a2a+json"]}));
  app.post("/api/coverage/cells",(req,res)=>{
    const matched=scopes.find(item=>item.scope.coverageScope.id===req.body.id);
    assert.ok(matched);
    assert.equal(req.body.revision,matched.scope.coverageScope.revision);
    assert.deepEqual(req.body.cells,[selection.id]);
    coverageRequests.push(req.body.id);
    if(matched.status==="failed"){res.sendStatus(503);return;}
    res.json({revision:matched.scope.coverageScope.revision,watermark:coverageWatermarkFixture(matched.scope.coverageScope.revision),scope:summary,ready:[selection.id],
      cells:[[selection.id,1]],members:[[selection.id,[assetId]]],sourceIds:[[selection.id,[assetId]]]});
  });
  app.post("/message:send",(req,res)=>{
    directoryRequests++;
    assert.deepEqual(req.body.message.parts,[{data:{kind:"oneearth.haina.catalog.query.v1",input:{cursor:row.id-1,limit:1}}}]);
    const value={records:[row],total:1,areaId:"fixture",synced:"2026-11-20T00:00:00Z",endpoint:"https://local-test.invalid/catalogue",
      warning:"",complete:true,nextCursor:null,refreshing:false};
    res.json({message:{messageId:randomUUID(),contextId:"fixture",role:"ROLE_AGENT",
      parts:[{data:{kind:"oneearth.haina.catalog.result.v1",value}}]}});
  });
  const web=app.listen(0,"127.0.0.1");
  t.after(async()=>{
    web.closeAllConnections();
    await new Promise<void>((resolve,reject)=>web.close(error=>error?reject(error):resolve()));
    await Promise.all([tasks.close(),db.end(),research.close()]);
    for(const [key,value] of previous)if(value===undefined)delete process.env[key];else process.env[key]=value;
  });
  await once(web,"listening");
  const address=web.address();
  assert.ok(address&&typeof address!=="string");
  const recordOrigin="http://127.0.0.1:"+address.port;
  process.env.ONEEARTH_DISCOVERY_URL=recordOrigin;
  const coverage=spatialCoverageClient(recordOrigin);
  const research=await workspaceResearchStateStore(new Pool({connectionString:fixture}),coverage);

  const refs=new Map<string,Ref>(),inputs=new Map<string,RuntimeActionPublicInput>(),decisions=new Map<string,Decide>();
  const calls=new Map<string,number>(),thread=randomUUID(),signal=new AbortController().signal;
  const decisionAdapter:RuntimeActionAdapter={
    capabilities:{identity:{id:"flash-structured",revision:evidenceContinuityRevision},executor:"codex",transport:"flash-structured",
      actions:["research_web","query_catalogue"],inputs:["query","authorized-history"],tools:"structured-decision",continuation:"full-current-receipts",
      recovery:"application-checkpoint-only",stop:"abort-http",usage:"provider-response",maxOperationsPerPhase:8,maxPresentCataloguePerPhase:1},
    accepts:()=>true,available:()=>({available:true}),async decide(input){
      const id=input.binding.originRunId;
      calls.set(id,(calls.get(id)??0)+1);
      inputs.set(id,buildRuntimeActionPublicInput(input));
      const decide=decisions.get(id);
      assert.ok(decide,"every local adapter decision is explicitly scripted");
      return {decision:decide(input)};
    },
  };
  const loop=await runtimeActionLoop(tasks,[workspaceWebResearchDomain(),queryCatalogueActionDomain()],async(_db,body)=>{
    const selected=scopes.find(item=>item.query===body.query);
    return selected?{catalogueQueryTargets:{original:{capability:"query_catalogue",scope:selected.scope,expectedResearchRevision:0}}}:{};
  },undefined,undefined,createRuntimeActionRegistry([decisionAdapter]));
  await tasks.chat.acquire();

  async function start(query:string,decide:Decide,options:{enabled?:boolean;parent?:Ref;hold?:boolean}={}){
    if(options.enabled!==false)process.env[flag]="true";else delete process.env[flag];
    const ref={id:randomUUID(),key:randomBytes(32).toString("hex"),turnId:randomUUID()};
    const {id,key,turnId}=ref,parent=options.parent;
    refs.set(id,ref);decisions.set(id,decide);
    const body:RuntimeTurnInput={query,conversationId:thread,turnId,previousTaskId:parent?.id,
      config:{executor:"codex",provider:"deepseek",model:"deepseek-flash"},context:scopedQuestionContext([],null),history:[]};
    const prepared=await loop.prepare(id,body,key,research,parent?{discoveryRunReference:{runId:parent.id,accessKey:parent.key}}:undefined);
    assert.ok("kind" in prepared&&prepared.kind==="foreground");
    await tasks.chat.admit(id,body,20,{threadId:thread,turnId,fingerprint:id,previousTaskId:parent?.id},
      undefined,undefined,prepared.executorAuthority);
    const outcome=await modelExecutionContext.run({role:"foreground",taskId:id,tasks},()=>prepared.run(id,signal,()=>{}));
    if(outcome.kind==="reply"&&!options.hold){
      assert.equal(outcome.payload.error,undefined);
      assert.equal(await tasks.chat.finish(id,"complete",outcome.payload),true);
    }
    return {ref,outcome,binding:body.serverRuntimeAction?.binding};
  }

  const restartedWorker=await postgresTaskStore("runtime");
  t.after(()=>restartedWorker.close());
  async function drive(ref:Ref){
    let requestId:string|undefined;
    let firstDispatches=0,completedReceipts=0,catalogueRuns=0;
    let worker=tasks;
    for(let iteration=0;iteration<30&&!await tasks.terminal(ref.id);iteration++){
      const task=await worker.claim();
      if(!task){await delay(45);continue;}
      assert.ok(task.lease);
      await runtimeTaskLease.run(task.lease,async()=>{
        if(task.body.type==="workspace-operation"){
          const op=await tasks.operations.read(task.id),stepId=op?.currentStepId;
          assert.ok(op&&stepId);
          assert.equal(op.runId,ref.id);
          if(op.kind==="query-catalogue"){
            await runWorkspaceCatalogueQueryOperation({coverage} as RuntimeServices,tasks.operations,op,signal);
            catalogueRuns++;
            return;
          }
          assert.equal(op.kind,"research-web");
          assert.equal(await worker.operations.transaction(tx=>lockVerifiedActionInTransaction(tx,op,{expectedStepId:stepId,allowedStates:["waiting"]})),true);
          const dispatch=await worker.operations.prepareDispatch(op.operationId,stepId);
          assert.ok(dispatch);
          if(dispatch.first){
            requestId=dispatch.requestId;
            firstDispatches++;
            assert.ok(op.checkpoint);
            assert.ok(await worker.operations.reschedule(op.operationId,stepId,Date.now(),op.checkpoint));
            // The accepted downstream request lost its response. A different
            // store instance takes over the persisted step and original entity.
            worker=restartedWorker;
            await worker.recoverInterrupted();
            return;
          }
          assert.equal(dispatch.requestId,requestId);
          const webResearch={mode:"read",complete:true,receiptVersion:1,searches:[{
            engine:"原站读取",kind:"source-read",query:source,requestUrl:source,status:"done",hits:[{
              url:source,version:"2",title:"设备参考登记",snippet:passage,stage:"page-excerpt",pageExcerpt:passage,
              originalReadUrl:source,readBy:"platform",
            }],
          }]};
          const receipt={operationId:op.operationId,stepId,kind:"service" as const,
            requestId:dispatch.requestId,receiptId:dispatch.requestId,payload:{webResearch}};
          await worker.operations.transaction(async tx=>{
            assert.equal(await lockVerifiedActionInTransaction(tx,op,{expectedStepId:stepId,allowedStates:["waiting"]}),true);
            assert.equal((await worker.operations.receiptInTransaction(tx,receipt,{requireLease:true})).status,"accepted");
            assert.equal((await worker.operations.receiptInTransaction(tx,receipt,{requireLease:true})).status,"duplicate");
            assert.equal(await worker.operations.finishInTransaction(tx,op.operationId,"complete",{webResearch}),true);
          });
          completedReceipts++;
          return;
        }
        assert.equal(task.id,ref.id);
        const finished=await modelExecutionContext.run({role:"background",taskId:ref.id,tasks},
          ()=>loop.run(ref.id,task.body,Number(task.checkpoint?.phase),signal));
        if(finished.constructor.name==="TaskParked")return;
        assert.equal((finished as Payload).error,undefined);
        const payload=finished as Payload;
        const reply=payload.result as DiscoveryResponse;
        const terminalReceipts=reply.runtimeActionReceipts;
        if(terminalReceipts?.length){
          // The wrong step is a real step of the same operation, so checking
          // only that the step exists would accept this corrupted terminal.
          const receipt=terminalReceipts[0];
          const wrongStepId=randomUUID();
          await db.query(`INSERT INTO runtime_operation_steps(operation_id,step_id,ordinal,wait,state)
            VALUES($1,$2,2,'{"kind":"human"}'::jsonb,'received')`,[receipt.operationId,wrongStepId]);
          await assert.rejects(async()=>worker.finish(ref.id,"complete",{...payload,result:{...reply,
            runtimeActionReceipts:[{...receipt,stepId:wrongStepId}]}}),/原操作回执无法核对/u);
          assert.equal(await tasks.terminal(ref.id),undefined);
          assert.equal((await tasks.chat.agUiEvents(ref.id)).filter(entry=>entry.event.type==="RUN_FINISHED").length,0);
        }
        assert.equal(await worker.finish(ref.id,"complete",payload),true);
      });
    }
    assert.equal(firstDispatches,completedReceipts);
    assert.equal(catalogueRuns+completedReceipts,1);
    assert.ok(await tasks.terminal(ref.id));
  }

  async function readTask(ref:Ref,record:boolean){
    const response=await fetch(recordOrigin+"/api/tasks/"+ref.id+(record?"/record":""),
      {headers:{[workspaceDiscoveryAccessHeader]:ref.key}});
    assert.equal(response.status,200);
    return await response.json() as {result:DiscoveryResponse;id:string;turnId:string;researchDelivery?:Delivery};
  }

  async function checkDelivery(ref:Ref,expected:Omit<Delivery,"schema"|"version">){
    const terminal=await tasks.terminal(ref.id);
    const result=terminal?.result as DiscoveryResponse|undefined;
    assert.ok(result);
    const delivery=await tasks.chat.researchDelivery(ref.id);
    assert.deepEqual(delivery,{schema:1,version:researchDeliveryVersion(ref.id,ref.turnId,result.message).version,...expected});
    const events=(await tasks.chat.agUiEvents(ref.id)).map(entry=>entry.event);
    const endings=events.filter(event=>event.type==="RUN_FINISHED"||event.type==="RUN_ERROR");
    assert.equal(endings.length,1);
    assert.equal(endings[0].type,"RUN_FINISHED");
    const published=endings[0].result as {oneearth:{response:DiscoveryResponse;researchDelivery?:Delivery}};
    assert.deepEqual(published.oneearth.researchDelivery,delivery);
    assert.equal(published.oneearth.response.message,result.message);
    assert.deepEqual(readOneEarthAgUiEnding(endings[0].result,ref.id)?.researchDelivery,delivery);
    const [record,status]=await Promise.all([readTask(ref,true),readTask(ref,false)]);
    assert.equal(record.turnId,ref.turnId);
    assert.deepEqual(record.researchDelivery,delivery);
    assert.deepEqual(status.researchDelivery,delivery);
    assert.deepEqual(readResearchDelivery(record.researchDelivery),delivery);
    assert.equal(record.result.message,result.message);
    const {rows}=await db.query("SELECT version,receipt_refs,delivery_seal FROM runtime_research_deliveries WHERE run_id=$1",[ref.id]);
    assert.equal(rows.length,1);
    assert.equal(rows[0].version,delivery?.version);
    assert.deepEqual(rows[0].receipt_refs,delivery?.receipts);
    assert.match(rows[0].delivery_seal,/^[a-f0-9]{64}$/u);
    assert.ok(delivery);
    return {delivery,result};
  }

  const stopped=await start("准备核对尚未取得的逐件档案。",()=>handoff,{hold:true});
  assert.equal(stopped.binding?.researchDelivery,"unified-v1");
  assert.equal(stopped.outcome.kind,"reply");
  assert.equal(await tasks.terminal(stopped.ref.id),undefined);
  delete process.env[flag];
  tasks.chat.release();
  await waitForReleasedChatOwner(db);
  await tasks.chat.acquire((id,body)=>loop.recoverPlanning(id,body));
  const recovered=await checkDelivery(stopped.ref,{receipts:[]});
  assert.match(recovered.result.message,/尚待取得或核对/u);
  assert.ok(recovered.result.message.includes(missing));
  assert.equal(calls.get(stopped.ref.id),1,"recovering an already saved decision must not reinvoke the adapter");
  assert.equal(await tasks.chat.finish(stopped.ref.id,"complete",{result:ordinary}),false,"a resolved run cannot publish another ending");
  await checkDelivery(stopped.ref,{receipts:[]});

  const legacy=await start("查看较早的交付格式。",()=>ordinary,{enabled:false,parent:stopped.ref});
  assert.equal(legacy.binding?.researchDelivery,undefined);
  assert.equal(await tasks.chat.researchDelivery(legacy.ref.id),undefined);
  assert.equal((await readTask(legacy.ref,true)).researchDelivery,undefined);

  const read=await start("请读取原始公开说明 "+source,input=>{
    if(input.phase===0)return {kind:"operations",operations:[{
      action:{capability:"research_web",proposal:{mode:"read",sources:[{url:source}]}},completion:"await-result",cancelScope:"run",
    }]};
    assert.equal(input.receipts.length,1);
    const receipt=input.receipts[0];
    assert.equal(receipt.capability,"research_web");
    assert.equal(receipt.status,"complete");
    if(receipt.capability!=="research_web")throw Error("fake receipt capability mismatched");
    assert.equal(receipt.result?.searches[0].hits[0].pageExcerpt,passage);
    const message=handoff.message.replace("\n\n**尚待取得或核对**","\n\n**证据和用途**\n- 已读依据。"+evidenceUse+"。\n\n**尚待取得或核对**");
    return {...handoff,message:finding+"\n\n"+message,
      researchEvidence:[{level:"observed",use:evidenceUse,claim:finding,witness:{quote:passage},
        origin:{kind:"web",sourceRunId:input.binding.originRunId,sourceTurnId:input.binding.originTurnId,materialId:source,
          version:"2",operationId:receipt.operationId,stepId:receipt.stepId,
          contentDigest:createHash("sha256").update(JSON.stringify([passage,[]])).digest("hex")}}],
      researchUpdate:{changes:[{kind:"upsert",category:"finding",text:finding,anchor:{from:"answer",quote:finding}}]},
    };
  });
  assert.equal(read.outcome.kind,"handed-off");
  await drive(read.ref);
  const [material]=await tasks.operations.listForRun(read.ref.id);
  assert.ok(material);
  const {rows:[service]}=await db.query<{step_id:string;state:string;receipt:{late:boolean}}>(
    "SELECT step_id,state,receipt FROM runtime_operation_steps WHERE operation_id=$1",[material.operationId]);
  assert.equal(service?.state,"received");
  assert.equal(service?.receipt.late,false);
  const original=await checkDelivery(read.ref,{receipts:[{
    operationId:material.operationId,stepId:service.step_id,capability:"research_web",status:"complete",
  }]});

  const denied=await fetch(recordOrigin+"/api/tasks/"+read.ref.id+"/record",{
    headers:{[workspaceDiscoveryAccessHeader]:stopped.ref.key},
  });
  assert.equal(denied.status,404);
  await denied.body?.cancel();

  const view=(ref:Ref)=>inputs.get(ref.id)?.authorized?.researchContext;
  const review=await start("原说明的适用范围是什么？",()=>ordinary,{parent:read.ref});
  const originalContext=view(review.ref);
  assert.equal(originalContext?.version,original.delivery.version);
  assert.deepEqual(originalContext?.delivery,original.delivery);
  assert.ok(originalContext?.previousWorkPlan?.gaps.includes(missing));
  assert.deepEqual(originalContext?.previousWorkPlan?.evidenceUses?.map(use=>use.use),[evidenceUse]);
  const item=originalContext?.items.find(entry=>entry.text===finding);
  assert.equal(item?.status,"active");
  assert.ok(item);
  await checkDelivery(review.ref,{parent:{runId:read.ref.id,version:original.delivery.version},receipts:[]});

  const correction="撤回上轮关于基准量具的结论。";
  const withdrew=await start(correction,()=>({...ordinary,retainedFindings:[item.id],
    researchUpdate:{changes:[{kind:"retract",target:item.id,anchor:{from:"user",quote:correction}}]}}),{parent:read.ref});
  const amended=await start("把最新确认状态交给同事。",()=>ordinary,{parent:withdrew.ref});
  assert.equal(view(amended.ref)?.items.find(entry=>entry.id===item.id)?.status,"withdrawn");
  const sibling=await start("查看未采用更改的原分支。",()=>ordinary,{parent:read.ref});
  assert.equal(view(sibling.ref)?.items.find(entry=>entry.id===item.id)?.status,"active");

  // Deliberate fixture fault: the saved attachment points to a new version.
  // The accepted step and published version remain historical facts.
  await db.query("UPDATE runtime_operations SET result=jsonb_set(result,'{webResearch,searches,0,hits,0,version}','\"3\"') WHERE operation_id=$1",
    [material.operationId]);
  const stale=await start("目录版本变化后核对已经确认的条件。",()=>ordinary,{parent:read.ref});
  assert.equal(view(stale.ref)?.items.find(entry=>entry.id===item.id)?.status,"review");
  assert.equal(view(stale.ref)?.previousWorkPlan?.evidenceRequiresReview,true);
  assert.equal((await readTask(read.ref,true)).researchDelivery?.version,original.delivery.version);

  for(const expected of scopes){
    const run=await start(expected.query,input=>{
      if(input.phase===0)return {kind:"operations",operations:[{
        action:{capability:"query_catalogue",targetRef:"original"},completion:"await-result",cancelScope:"run",
      }]};
      assert.equal(input.receipts.length,1);
      const receipt=input.receipts[0];
      assert.equal(receipt.capability,"query_catalogue");
      assert.equal(receipt.status,expected.status);
      assert.equal(receipt.result?.catalogue?.gridCoverage?.status,expected.status==="complete"?"ready":"unknown");
      return {kind:"answer",message:expected.message};
    });
    assert.equal(run.outcome.kind,"handed-off");
    await drive(run.ref);
    const [op]=await tasks.operations.listForRun(run.ref.id);
    assert.ok(op);
    assert.equal(op.status,expected.status);
    assert.equal(typeof op.input.stepId,"string");
    const stepId=String(op.input.stepId);
    const step=await tasks.operations.readStep(op.operationId,stepId);
    assert.equal(step?.state,"received");
    assert.equal(step?.receipt?.late,false);
    assert.equal(step?.receipt?.receiptId,step?.requestId);
    assert.deepEqual(step?.receipt?.payload,op.result);
    const {delivery,result}=await checkDelivery(run.ref,{receipts:[{
      operationId:op.operationId,stepId,capability:"query_catalogue",status:expected.status,
    }]});
    assert.equal(result.message,expected.message);
    const catalogue=result.catalogueResults?.[0]?.result;
    assert.ok(catalogue);
    const evidence=catalogue.gridCoverage;
    assert.equal(catalogue.resultBatch?.taskId,op.operationId);
    if(expected.status==="complete"){
      assert.equal(evidence?.status,"ready");
      assert.deepEqual(catalogue.resultBatch?.itemIds,[assetId]);
      assert.equal(catalogue.hainaRecords?.[0]?.version,row.version);
    }else{
      assert.ok(evidence?.status==="unknown");
      assert.equal(evidence.reason,"unavailable");
      assert.deepEqual(catalogue.resultBatch?.itemIds,[]);
      assert.equal(catalogue.hainaRecords,undefined);
    }
    const continuation=await start("Review the authorized result of the previous catalogue query.",()=>ordinary,{parent:run.ref});
    assert.deepEqual(view(continuation.ref)?.delivery,delivery);
    assert.equal(view(continuation.ref)?.version,delivery.version);
    await checkDelivery(continuation.ref,{parent:{runId:run.ref.id,version:delivery.version},receipts:[]});
  }
  assert.deepEqual(coverageRequests,scopes.map(item=>item.scope.coverageScope.id));
  assert.equal(directoryRequests,1);

  // Editing the persisted receipt list without a corresponding delivery commit
  // must make it unusable in both public readers and the next authorized prompt.
  await db.query("UPDATE runtime_research_deliveries SET receipt_refs='[]'::jsonb WHERE run_id=$1",[read.ref.id]);
  const [corruptRecord,corruptStatus]=await Promise.all([readTask(read.ref,true),readTask(read.ref,false)]);
  assert.equal(corruptRecord.researchDelivery,undefined);
  assert.equal(corruptStatus.researchDelivery,undefined);
  const invalid=await start("检查交付原件的来源。",()=>ordinary,{parent:read.ref});
  assert.equal(view(invalid.ref),undefined);
  await checkDelivery(invalid.ref,{parent:{runId:read.ref.id,version:original.delivery.version},receipts:[]});

  await db.query("UPDATE runtime_research_deliveries SET receipt_refs=NULL,delivery_seal=NULL WHERE run_id=$1",[read.ref.id]);
  const missingSeal=await start("原交付仍可用吗？",()=>ordinary,{parent:read.ref});
  assert.equal(view(missingSeal.ref),undefined,"a frozen unified parent cannot be read through the legacy path");
  assert.equal((await readTask(read.ref,true)).researchDelivery,undefined);

  assert.equal((await db.query("SELECT count(*)::int AS total FROM runtime_model_request_receipts WHERE execution_task_id=ANY($1::uuid[])",
    [[...refs.keys()]])).rows[0].total,0);
});
