import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import test,{type TestContext} from "node:test";
import express from "express";
import {workspaceDiscoveryAccessHeader} from "../src/domain/workspace-discovery";
import {createClarificationPrompt} from "../src/domain/clarification";
import {currentArchiveReader} from "./account-ownership";
import {request} from "./advance-request.fixture";
import {advanceSession} from "./advance-session.fixture";
import {readAgUiInput} from "./ag-ui-input";
import {agUiWorkbench} from "./ag-ui-workbench";
import {executorAccessHash} from "./executor-run-authority";
import {postgresChatMessages} from "./postgres-chat-messages";
import {researchAdvanceRoutes} from "./research-advance";
import {workspaceDiscoveryOperations} from "./workspace-discovery-operations";

const key=()=>randomBytes(32).toString("hex");
const refresh={code:"ADVANCE_REFRESH_REQUIRED",error:"请刷新当前会话后重新提交。"};
function wire(threadId:string,extra:Record<string,unknown>={},content="本轮问题"){
  const config={executor:"codex",provider:"deepseek",model:"deepseek-flash"};
  const context={filters:{need:-1,type:"",source:"",place:"",period:null,depth:null,maxDem:null},
    selection:null,citation:null,caseId:null,gridSystem:"h3",layer:"all",camera:{center:[0,0],zoom:1,reason:"test"}};
  return {threadId,runId:randomUUID(),protocolVersion:"1.0",messages:[{role:"user",id:randomUUID(),content}],
    state:{},context:[],tools:[],forwardedProps:{oneearth:{version:1,submission:{config,context,...extra}}}};
}
type Reply=Awaited<ReturnType<typeof request>>;
function refused(r:Reply,code=refresh.code){
  assert.equal(r.status,409);
  assert.equal(r.headers.location,undefined);
  assert.equal(JSON.parse(r.body).code,code);
  if(code===refresh.code)assert.deepEqual(JSON.parse(r.body),refresh);
}

async function setup(t:TestContext){
  const fixture=await advanceSession(t);
  const {pool,db,operations,asReader}=fixture;
  const make=(mode:"compat"|"enforce")=>postgresChatMessages(pool,operations.transaction,
    async()=>{throw Error("unexpected queue");},mode);
  const strict=make("enforce");
  const prepared:string[]=[],executed:string[]=[];
  async function mount(chat:typeof strict,protect=false){
    const app=express();
    app.use(express.json());
    const discovery=workspaceDiscoveryOperations(operations,undefined,undefined,chat);
    const tasks={chat,operations,get:chat.get,terminal:chat.terminal,finish:chat.finish} as unknown as Parameters<typeof agUiWorkbench>[1];
    researchAdvanceRoutes(app,pool,async(id,thread,req)=>{
      if(!await currentArchiveReader())return false;
      const archive=await chat.workspaceDiscoveryArchive(id);
      return !archive||discovery.authorizeArchive(archive,thread,req.get(workspaceDiscoveryAccessHeader));
    });
    const channel=await agUiWorkbench(app,tasks,async(id,_body,_case,_layer,access)=>{
      prepared.push(id);
      return {kind:"foreground",...(protect?{executorAuthority:{accessHash:executorAccessHash(access!),sources:[]}}:{}),
        async run(){executed.push(id);return {kind:"reply",payload:{result:{message:"固定答复"}}};}};
    },undefined,undefined,undefined,false,undefined,discovery,undefined,operations);
    return {
      post:(body:unknown,access=key())=>asReader(0,()=>request(app,"POST","/api/ag-ui",body,{[workspaceDiscoveryAccessHeader]:access})),
      async head(thread:string){
        const r=await asReader(0,()=>request(app,"GET","/api/workspaces/"+thread+"/advance"));
        assert.equal(r.status,200);
        const {advanceProof,effectiveParent}=JSON.parse(r.body);
        return {identityVersion:2,advanceProof,...(effectiveParent?{previousTaskId:effectiveParent}:{})};
      },
      async close(){await channel.close();chat.release();}
    };
  }
  async function unused(id:string){
    const result=await db.query(`SELECT 1 FROM account_resource_owners WHERE kind='task' AND id=$1
      UNION ALL SELECT 1 FROM runtime_tasks WHERE id=$1
      UNION ALL SELECT 1 FROM runtime_chat_messages WHERE id=$1
      UNION ALL SELECT 1 FROM runtime_agui_runs WHERE id=$1
      UNION ALL SELECT 1 FROM runtime_agui_events WHERE run_id=$1
      UNION ALL SELECT 1 FROM runtime_advance_acceptances WHERE run_id=$1
      UNION ALL SELECT 1 FROM runtime_clarification_answers WHERE answer_id=$1
      UNION ALL SELECT 1 FROM runtime_executor_run_authority WHERE run_id=$1
      UNION ALL SELECT 1 FROM runtime_operation_runs WHERE run_id=$1
      UNION ALL SELECT 1 FROM runtime_action_sessions WHERE active_run_id=$1
      UNION ALL SELECT 1 FROM runtime_model_budget_owners WHERE execution_task_id=$1
      UNION ALL SELECT 1 FROM runtime_model_request_receipts WHERE execution_task_id=$1`,[id]);
    assert.equal(result.rows.length,0);
  }
  function direct(packet:ReturnType<typeof wire>,limit=4,discovery?:Parameters<typeof strict.admit>[5]){
    const input=readAgUiInput(packet);
    return asReader(0,()=>strict.admit(input.id,input.body,limit,{
      threadId:packet.threadId,turnId:input.body.turnId,previousTaskId:input.body.previousTaskId,
      fingerprint:input.fingerprint,advanceProof:input.advanceProof,resume:input.resume
    },undefined,discovery));
  }
  return {...fixture,strict,make,mount,unused,direct,prepared,executed};
}

test("account Chat enforcement preserves authenticated legacy replay and rejects new unproved submissions",async t=>{
  const {chat,strict,make,mount,newThread,asReader,prepared,executed,unused,direct}=await setup(t);
  const original=wire(await newThread()),access=key();
  const legacy=await mount(chat,true);
  try{assert.equal((await legacy.post(original,access)).status,200);}finally{await legacy.close();}
  const api=await mount(strict,true);
  try{
    const changed={...original,messages:[{...original.messages[0],content:"不同问题"}]};
    for(const [body,code] of [[original,"RUN_ALREADY_ACCEPTED"],[changed,"RUN_ID_CONFLICT"]] as const){
      const denied=await api.post(body,key());
      assert.equal(denied.status,404);
      assert.equal(denied.headers.location,undefined);
      assert.equal(JSON.parse(denied.body).code,"DISCOVERY_OPERATION_NOT_FOUND");
      const r=await api.post(body,access);
      assert.equal(r.status,409);
      assert.equal(JSON.parse(r.body).code,code);
      assert.equal(r.headers.location,"/api/tasks/"+original.runId);
    }
    assert.equal((await direct(original))?.started,false);
    await assert.rejects(direct(changed),/该消息编号已经用于另一份提交/);
    const thread=await newThread();
    const missing=wire(thread);
    refused(await api.post({...missing,advanceMode:"compat"}));
    const discovery=wire(thread,{discoveryAction:{actionId:randomUUID(),expectedRevision:0,accessKey:key()}},"发现资料：合成主题");
    refused(await api.post(discovery));
    for(const packet of [missing,discovery])await unused(packet.runId);
    assert.deepEqual(prepared,[original.runId]);
    assert.deepEqual(executed,[original.runId]);
    for(const extra of [{identityVersion:2},{identityVersion:1},{advanceProof:{}},{identityVersion:2,advanceProof:{}}]){
      const malformed=wire(thread,extra);
      assert.equal((await api.post(malformed)).status,400);
      await unused(malformed.runId);
    }
    await assert.rejects(direct(missing,0),{status:409,code:refresh.code,message:refresh.error});
    let delegated=false;
    await assert.rejects(direct(discovery,4,{kind:"operation",async admit(){delegated=true;throw Error("unexpected handoff");}}),
      {status:409,code:refresh.code});
    assert.equal(delegated,false);
    await unused(missing.runId);await unused(discovery.runId);
    const compat=make("compat"),input=readAgUiInput(missing);
    const saved=await asReader(0,()=>compat.admit(input.id,input.body,4,
      {threadId:thread,turnId:input.body.turnId,fingerprint:input.fingerprint}));
    assert.equal(saved?.started,true);
    assert.equal(await compat.finish(input.id,"failed",{error:"合成中断"}),true);
    const afterLegacy=wire(thread);
    refused(await api.post(afterLegacy));await unused(afterLegacy.runId);
  }finally{await api.close();}
});

test("enforced v2 rechecks both a failed empty head and same-parent contenders in the admission transaction",async t=>{
  const {strict,mount,newThread,direct,unused,executed,asReader}=await setup(t);
  const api=await mount(strict);
  try{
    const thread=await newThread(),initial=await api.head(thread);
    const bad=wire(thread,{...initial,advanceProof:{...initial.advanceProof,token:"0".repeat(64)}});
    refused(await api.post(bad),"ADVANCE_STALE");await unused(bad.runId);
    const failed=wire(thread,initial);
    assert.equal((await direct(failed))?.started,true);
    assert.equal(await strict.finish(failed.runId,"failed",{error:"合成中断",code:"interrupted"}),true);
    const next=await api.head(thread);
    assert.equal(next.previousTaskId,undefined);
    assert.notEqual(next.advanceProof.version,initial.advanceProof.version);
    const old=wire(thread,initial);
    refused(await api.post(old),"ADVANCE_STALE");
    await unused(old.runId);
    const unproved=wire(thread);
    refused(await api.post(unproved));await unused(unproved.runId);
    const first=wire(thread,next);
    assert.equal((await api.post(first)).status,200);
    const head=await api.head(thread);
    assert.equal(head.previousTaskId,first.runId);
    const second=wire(thread,head),late=wire(thread,head);
    for(const packet of [second,late]){
      const input=readAgUiInput(packet);
      await asReader(0,()=>strict.checkAdvance(thread,input.advanceProof!,first.runId));
    }
    assert.equal((await api.post(second)).status,200);
    await assert.rejects(direct(late),{status:409,code:"ADVANCE_STALE"});
    const downgrade=wire(thread,{previousTaskId:second.runId});
    refused(await api.post(downgrade));
    await assert.rejects(direct(downgrade),{status:409,code:refresh.code});
    await unused(downgrade.runId);
    await unused(late.runId);
    assert.deepEqual(executed,[first.runId,second.runId]);
    assert.equal((await api.head(thread)).previousTaskId,second.runId);
  }finally{await api.close();}
});

test("enforcement exempts only a persisted card claim and keeps a fabricated or consumed resume closed",async t=>{
  const {strict,mount,newThread,direct,unused}=await setup(t);
  const api=await mount(strict);
  try{
    const thread=await newThread(),parent=wire(thread,await api.head(thread));
    const reply=()=>({...wire(thread,{previousTaskId:parent.runId}),resume:[{interruptId:parent.runId,status:"cancelled"}]});
    const fake=reply();
    refused(await api.post(fake),"ADVANCE_READ_ONLY");
    await assert.rejects(direct(fake),{code:"ADVANCE_READ_ONLY"});
    await unused(fake.runId);
    assert.equal((await direct(parent))?.started,true);
    const question="确认本次选择？";
    assert.equal(await strict.finish(parent.runId,"complete",{result:{message:question,clarification:true,
      clarificationPrompt:createClarificationPrompt("confirmation",question)!}}),true);
    const valid=reply();
    assert.equal((await api.post(valid)).status,200);
    assert.equal((await strict.agUiInterrupt(parent.runId))?.resumedBy,valid.runId);
    const late=reply();
    refused(await api.post(late),"ADVANCE_READ_ONLY");await unused(late.runId);
  }finally{await api.close();}
});

test("only a proved new Chat can hand off a discovery action under enforcement",async t=>{
  const {strict,mount,newThread,operations,direct,unused,db}=await setup(t);
  const api=await mount(strict);
  try{
    const thread=await newThread(),proof=await api.head(thread);
    const discoveryAction={actionId:randomUUID(),expectedRevision:0,accessKey:key()};
    const make=(extra:Record<string,unknown>)=>wire(thread,{...extra,discoveryAction},"发现资料：合成主题");
    const discovery=workspaceDiscoveryOperations(operations,undefined,undefined,strict);
    const admit=(packet:ReturnType<typeof wire>)=>{
      const input=readAgUiInput(packet),intent=input.discovery;
      assert.ok(intent?.kind==="action");
      return direct(packet,4,{kind:"operation",admit:db=>discovery.admitInTransaction(
        db,thread,intent.action,intent.accessKey,{runId:input.id,turnId:input.body.turnId})});
    };
    const old=make({});
    await assert.rejects(admit(old),{code:refresh.code});await unused(old.runId);
    assert.equal((await db.query("SELECT 1 FROM runtime_workspace_research_actions")).rows.length,0);
    const fresh=make(proof);
    assert.equal((await admit(fresh))?.started,true);
    const link=await db.query(`SELECT m.status,a.fingerprint_version,b.run_id
      FROM runtime_chat_messages m JOIN runtime_advance_acceptances a ON a.run_id=m.id
      JOIN runtime_operation_runs b ON b.run_id=m.id AND b.operation_id::text=m.handoff->>'operationId'
      WHERE m.id=$1`,[fresh.runId]);
    assert.deepEqual(link.rows,[{status:"handed_off",fingerprint_version:2,run_id:fresh.runId}]);
    assert.equal((await admit(fresh))?.started,false);
    assert.equal((await db.query("SELECT 1 FROM runtime_workspace_research_actions")).rows.length,1);
  }finally{await api.close();}
});

test("Chat enforcement keeps pause priority and leaves anonymous admission unchanged",async t=>{
  const {strict,mount,newThread,unused,executed,direct}=await setup(t);
  const api=await mount(strict);
  const previous=process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED;
  const original=process.env.ONEEARTH_ACCOUNTS_ENABLED;
  try{
    const input=wire(await newThread());
    process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED="false";
    const r=await api.post(input);
    assert.equal(r.status,503);
    assert.equal(JSON.parse(r.body).code,"RUNTIME_FRESH_ADMISSION_PAUSED");
    await assert.rejects(direct(input),{code:"RUNTIME_FRESH_ADMISSION_PAUSED"});
    await unused(input.runId);
    delete process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED;
    delete process.env.ONEEARTH_ACCOUNTS_ENABLED;
    const anon=wire(randomUUID());
    assert.equal((await api.post(anon)).status,200);
    assert.deepEqual(executed,[anon.runId]);
  }finally{
    if(previous===undefined)delete process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED;
    else process.env.ONEEARTH_RUNTIME_FRESH_ADMISSION_ENABLED=previous;
    if(original===undefined)delete process.env.ONEEARTH_ACCOUNTS_ENABLED;
    else process.env.ONEEARTH_ACCOUNTS_ENABLED=original;
    await api.close();
  }
});

test("ordinary abandonment is already terminal on admission and survives a cold owner handoff",async t=>{
  const {strict,mount,newThread,direct,make,db}=await setup(t);
  const api=await mount(strict);
  const cases=[];
  // Exercise distinct admission and completion times even on a fast database.
  let tick=Date.now();
  t.mock.method(Date,"now",()=>++tick);
  try{
    for(const kind of ["question-check","clarification"] as const){
      const thread=await newThread(),parent=wire(thread,await api.head(thread));
      assert.equal((await direct(parent))?.started,true);
      const message="确认本轮问题？";
      const result=kind==="question-check"
        ?{message,questionCheck:{originalQuestion:"本轮问题",proposedQuestion:"确认后的问题"}}
        :{message,clarification:true,clarificationPrompt:createClarificationPrompt("confirmation",message)!};
      assert.equal(await strict.finish(parent.runId,"complete",{result}),true);
      const packet={...wire(thread,{previousTaskId:parent.runId}),resume:[{interruptId:parent.runId,status:"cancelled"}]};
      // Deliberately stop at the storage boundary. A separate finish cannot be relied upon.
      const admission=await direct(packet);
      assert.equal(admission?.started,true);
      const card=await strict.agUiInterrupt(parent.runId);
      assert.equal(card?.status,"cancelled");
      assert.equal(card?.resumedBy,packet.runId);
      const persisted=await strict.get(packet.runId);
      assert.ok(persisted);
      assert.deepEqual(admission.task,persisted);
      cases.push({kind,packet,admission:admission.task.status,saved:persisted.status,
        events:await strict.agUiEvents(packet.runId)});
    }
  }finally{await api.close();}
  const recovered:string[]=[],fresh=make("compat");
  await fresh.acquire(async id=>{recovered.push(id);return false;});
  try{
    for(const {kind,packet,admission,saved,events} of cases){
      const terminal=await fresh.terminal(packet.runId);
      const after=(await fresh.get(packet.runId))?.status;
      t.diagnostic(JSON.stringify({kind,admission,saved,after,code:terminal?.code,recoveries:recovered.length}));
      assert.equal(admission,"cancelled");
      assert.equal(saved,"cancelled");
      assert.equal(after,"cancelled");
      assert.equal(terminal?.code,"cancelled");
      assert.deepEqual(events.map(r=>r.event.type),["RUN_STARTED","RUN_FINISHED"]);
      assert.deepEqual(events[1].event.outcome,{type:"cancelled"});
      assert.equal((await direct(packet))?.started,false);
      assert.deepEqual(await fresh.agUiEvents(packet.runId),events);
    }
    assert.deepEqual(recovered,[]);
    assert.equal((await db.query("SELECT 1 FROM runtime_model_request_receipts")).rows.length,0);
    assert.equal((await db.query("SELECT 1 FROM runtime_tasks")).rows.length,0);
  }finally{fresh.release();}
});

test("a failed cancellation event rolls back the child and leaves the original question claimable",async t=>{
  const {strict,mount,newThread,direct,db,unused}=await setup(t);
  const api=await mount(strict);
  try{
    const thread=await newThread(),parent=wire(thread,await api.head(thread));
    assert.equal((await direct(parent))?.started,true);
    assert.equal(await strict.finish(parent.runId,"complete",{result:{message:"选择问题",
      questionCheck:{originalQuestion:"本轮问题",proposedQuestion:"新的表述"}}}),true);
    const packet={...wire(thread,{previousTaskId:parent.runId}),resume:[{interruptId:parent.runId,status:"cancelled"}]};
    // This disposable PGlite fixture rejects just the terminal event of the new child.
    await db.query("ALTER TABLE runtime_agui_events ADD CONSTRAINT reject_cancel_end CHECK (event->>'type'<>'RUN_FINISHED') NOT VALID");
    try{
      await assert.rejects(direct(packet),{code:"23514"});
    }finally{
      await db.query("ALTER TABLE runtime_agui_events DROP CONSTRAINT reject_cancel_end");
    }
    await unused(packet.runId);
    const card=await strict.agUiInterrupt(parent.runId);
    assert.equal(card?.status,"pending");
    assert.equal(card?.resumedBy,undefined);
    assert.equal((await strict.get(parent.runId))?.status,"complete");
    assert.equal((await api.post(packet)).status,200);
    assert.equal((await strict.get(packet.runId))?.status,"cancelled");
    assert.equal((await strict.agUiInterrupt(parent.runId))?.resumedBy,packet.runId);
    assert.equal((await db.query("SELECT 1 FROM runtime_clarification_answers")).rows.length,1);
  }finally{await api.close();}
});
