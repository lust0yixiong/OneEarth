import assert from "node:assert/strict";
import {randomBytes,randomUUID} from "node:crypto";
import test from "node:test";
import express from "express";
import {advanceSession} from "./advance-session.fixture";
import {request} from "./advance-request.fixture";
import {agUiWorkbench} from "./ag-ui-workbench";
import {researchAdvanceRoutes} from "./research-advance";
import {currentArchiveReader} from "./account-ownership";
import {workspaceCollectionSnapshotRoutes,workspaceCollectionSnapshotsSchema,
  bindWorkspaceCollectionSnapshot} from "./workspace-collection-snapshots";
import {activateAccount} from "../src/domain/account-runtime";
import {nativeAgUiMaxBodyBytes} from "../src/domain/native-ag-ui";
import {readWorkspaceCollectionSnapshot,workspaceCollectionRevision,
  workspaceCollectionSnapshotPath} from "../src/domain/workspace-collection-action";
import {consumeDraft,snapshotDraft,type ComposerState} from "../src/workbench/composer";
import {emptyFilters} from "../src/domain/spatial";
import {memoryIDB} from "../src/domain/memory-idb.fixture";
import {loadAdvanceHead} from "../src/domain/advance-client";
import {isRejectedChatPost,submitNativeChat} from "../src/domain/native-chat-client";
import {submitPreparedTurn} from "../src/workbench/chat-submission";
import {observeAdvance,prepareAdvance} from "../src/workbench/advance-binding";
import {acceptPreparedChat,prepareChatDelivery,rejectPreparedChat,savedChatRecovery,savedChatOperationRuns} from "../src/domain/session-storage";
import type {RuntimeTurnInput} from "./runtime-turn-handoff";

const key=()=>randomBytes(32).toString("hex");

// Exercise the large-collection protocol itself. The current ordinary
// workbench composer need not generate a collection this large.
test("a committed collection snapshot followed by actual Chat capacity refusal cannot spend or advance", {timeout:30000},async t=>{
  const {db,pool,operations,chat,principal,newThread,asReader}=await advanceSession(t);
  await db.exec(workspaceCollectionSnapshotsSchema);
  const app=express();
  app.use("/api/ag-ui",express.json({limit:nativeAgUiMaxBodyBytes}));
  workspaceCollectionSnapshotRoutes(app,operations);
  researchAdvanceRoutes(app,pool,async()=>currentArchiveReader());
  const threadId=await newThread(),runId=randomUUID(),turnId=randomUUID();
  const run={threadId,runId,turnId},page=key(),access=key(),query="保留这个问题";
  const items=Array.from({length:2200},(_,i)=>({id:"synthetic-item-"+i,identity:workspaceCollectionRevision([i]),version:null}));
  const content={version:1 as const,batch:{revision:workspaceCollectionRevision(items),items,visibleIds:[]},
    checkedIds:[],targets:[]};
  const snapshot={...content,revision:workspaceCollectionRevision(content)};
  assert.ok(readWorkspaceCollectionSnapshot(snapshot));
  assert.ok(Buffer.byteLength(JSON.stringify(snapshot))>nativeAgUiMaxBodyBytes);
  let binds=0,launches=0;
  const standby:string[]=[],bound=new Map<string,string>();
  const tasks={chat,operations,get:chat.get,terminal:chat.terminal} as unknown as Parameters<typeof agUiWorkbench>[1];
  const channel=await agUiWorkbench(app,tasks,async(id,raw,_obs,_layer,operationKey,_sources,pageHash)=>{
    const turn=raw as RuntimeTurnInput;
    await bindWorkspaceCollectionSnapshot(operations,id,turn,operationKey,pageHash);
    const revision=turn.context.workspaceCollection?.revision;
    if(revision){binds++;bound.set(id,revision);}
    return {kind:"foreground",async run(){
      launches++;
      return {kind:"reply",payload:{result:{message:"已确认本次资料集合。"}}};
    }};
  });
  t.after(()=>channel.close());
  for(let i=0;i<4;i++){
    const id=randomUUID(),conversationId=await newThread(),turnId=randomUUID();
    const admitted=await asReader(0,()=>chat.admit(id,{conversationId,turnId,query:"busy"},4,
      {threadId:conversationId,turnId,fingerprint:"synthetic"}));
    assert.equal(admitted?.started,true);standby.push(id);
  }

  const memory=memoryIDB(),origin="https://local.invalid";
  const sequence:[string,number][]=[];
  const path=workspaceCollectionSnapshotPath(threadId,runId);
  const call:typeof fetch=async(input,options={})=>{
    const url=new URL(String(input),origin);
    assert.equal(url.origin,origin);
    const reply=await asReader(1,()=>request(app,options.method==="POST"?"POST":"GET",url.pathname,
      options.body,Object.fromEntries(new Headers(options.headers))));
    sequence.push([url.pathname===path?"snapshot":url.pathname==="/api/ag-ui"?"chat":url.pathname.includes("workspace-collection-snapshots")?"new-snapshot":"head",reply.status]);
    return new Response(reply.body,{status:reply.status,headers:{"content-type":reply.headers["content-type"]}});
  };
  const cleanup=Object.entries({window:globalThis,dispatchEvent:()=>true,location:new URL(origin),fetch:call,
    indexedDB:memory.factory,IDBKeyRange:memory.range,localStorage:{getItem:()=>null,setItem(){throw Error("full");}}})
    .map(([name,value])=>{
      const old=Object.getOwnPropertyDescriptor(globalThis,name);
      Object.defineProperty(globalThis,name,{configurable:true,writable:true,value});
      return ()=>old?Object.defineProperty(globalThis,name,old):Reflect.deleteProperty(globalThis,name);
    });
  t.after(()=>{memory.reopen();for(const restore of cleanup.reverse())restore();});
  activateAccount(principal,()=>{},()=>undefined);
  const controller=new AbortController();
  const head=await loadAdvanceHead(threadId,controller.signal);
  let draft:ComposerState={conversation:threadId,text:query,revision:randomUUID(),attachments:[]};
  const initial=structuredClone(draft),original=snapshotDraft(draft,runId,true,[]);
  const editor={draft,view:{...principal,conversationId:threadId,viewId:randomUUID()},effectiveParent:null,
    scopeRevision:head.scopeRevision,now:Date.now()};
  const seen=observeAdvance(editor,head,Date.now()+30000);
  assert.ok(seen);
  const attempt=prepareAdvance(seen,()=>editor,run);
  const context:RuntimeTurnInput["context"]={filters:emptyFilters(),selection:null,citation:null,gridSystem:"h3",
    caseId:null,layer:"all",camera:{center:[0,0],zoom:1,reason:"fixture"},workspaceCollection:snapshot};
  const config={executor:"codex",provider:"deepseek",model:"deepseek-flash"};
  let accepted=0,denied=false,proof:ReturnType<typeof attempt.dispatch>|undefined;
  try{
    await submitPreparedTurn(()=>prepareChatDelivery(threadId,{id:runId,attempt:{workspaceKey:threadId,
      userMessageId:turnId,query,context}},access,attempt.record),controller.signal,attempt.check,
      ()=>submitNativeChat(run,query,{context,config,...proof},controller,{
        onAccepted(){accepted++;draft=consumeDraft(draft,original,runId);},onDraft(){},onStep(){},onResearchProgress(){},onSummary(){},onLifecycle(){},
      },access,undefined,[],page,attempt.check),()=>{proof=attempt.dispatch([]);});
  }catch(error){
    if(!isRejectedChatPost(error))throw error;
    denied=true;
    await rejectPreparedChat(threadId,runId);
  }
  assert.deepEqual(sequence,[["head",200],["snapshot",200],["chat",429]]);
  assert.deepEqual([denied,binds,launches,accepted],[true,1,0,0]);
  assert.deepEqual(draft,initial);
  memory.reopen();
  assert.deepEqual((await savedChatRecovery(threadId)).handles,[]);
  assert.deepEqual(await savedChatOperationRuns(threadId),[]);
  const after=await loadAdvanceHead(threadId,controller.signal);
  assert.equal(after.advanceProof.version,head.advanceProof.version);
  assert.equal(after.effectiveParent,null);
  const {rows:[state]}=await db.query(`SELECT
    (SELECT count(*)::int FROM runtime_workspace_collection_snapshots WHERE run_id=$1 AND conversation_id=$2 AND turn_id=$3 AND digest=$4) snapshots,
    (SELECT count(*)::int FROM account_resource_owners WHERE kind='task' AND id=$1) owners,
    (SELECT count(*)::int FROM runtime_chat_messages WHERE id=$1) messages,
    (SELECT count(*)::int FROM runtime_agui_runs WHERE id=$1) runs,
    (SELECT count(*)::int FROM runtime_advance_acceptances WHERE run_id=$1) admissions,
    (SELECT count(*)::int FROM runtime_model_budgets WHERE task_id=$1) budgets,
    (SELECT count(*)::int FROM runtime_model_request_receipts WHERE execution_task_id=$1) receipts`,
    [runId,threadId,turnId,snapshot.revision]);
  assert.deepEqual(state,{snapshots:1,owners:1,messages:0,runs:0,admissions:0,budgets:0,receipts:0});
  assert.equal(bound.get(runId),snapshot.revision);
  t.diagnostic(JSON.stringify({sequence,state,accepted,launches,draftPreserved:draft.revision===initial.revision}));

  // This is a separate explicit user action after the capacity refusal.
  // It must neither revive the rejected run nor reuse its previous snapshot.
  assert.equal(await chat.finish(standby[0],"failed",{error:"controlled release"}),true);
  const next={threadId,runId:randomUUID(),turnId:randomUUID()};
  const changed={...content,checkedIds:[items[0].id]};
  const nextSnapshot={...changed,revision:workspaceCollectionRevision(changed)};
  const nextContext={...context,workspaceCollection:nextSnapshot};
  assert.notEqual(nextSnapshot.revision,snapshot.revision);
  const nextSeen=observeAdvance(editor,after,Date.now()+30000);
  assert.ok(nextSeen);
  const nextAttempt=prepareAdvance(nextSeen,()=>editor,next),nextKey=key();
  const claim=snapshotDraft(draft,next.runId,true,[]);
  let promoted:Promise<boolean>|undefined;
  proof=undefined;
  const completed=await submitPreparedTurn(()=>prepareChatDelivery(threadId,{id:next.runId,attempt:{
    workspaceKey:threadId,userMessageId:next.turnId,query,context:nextContext}},nextKey,nextAttempt.record),
    controller.signal,nextAttempt.check,()=>submitNativeChat(next,query,{context:nextContext,config,...proof},controller,{
      onAccepted(){
        accepted++;
        const consume=nextAttempt.accepted("run-started");
        promoted=acceptPreparedChat(threadId,next.runId).then(ok=>{
          if(ok&&consume(draft))draft=consumeDraft(draft,claim,next.runId);
          return ok;
        });
      },onDraft(){},onStep(){},onSummary(){},onResearchProgress(){},onLifecycle(){},
    },nextKey,undefined,[],page,nextAttempt.check),()=>{proof=nextAttempt.dispatch([]);});
  assert.ok(completed&&"response" in completed);
  assert.equal(await promoted,true);
  assert.equal(draft.text,"");
  assert.deepEqual([accepted,launches,binds],[1,1,2]);
  assert.equal(bound.get(next.runId),nextSnapshot.revision);
  assert.deepEqual(sequence.slice(-2),[["new-snapshot",200],["chat",200]]);
  assert.deepEqual((await savedChatOperationRuns(threadId)).map(row=>row.runId),[next.runId]);
  assert.equal(await chat.get(runId),undefined);
  const records=await db.query("SELECT run_id,digest FROM runtime_workspace_collection_snapshots WHERE conversation_id=$1",[threadId]);
  assert.equal(records.rows.length,2);
  assert.ok(records.rows.some(r=>r.run_id===runId&&r.digest===snapshot.revision));
  assert.ok(records.rows.some(r=>r.run_id===next.runId&&r.digest===nextSnapshot.revision));
  const nextHead=await loadAdvanceHead(threadId,controller.signal);
  assert.equal(nextHead.effectiveParent,next.runId);
  assert.equal(nextHead.advanceProof.version,"2");
  t.diagnostic(JSON.stringify({explicitNewRequest:true,launches,accepted,distinctSnapshots:records.rows.length,
    oldRequestStillUnadmitted:true,headVersion:nextHead.advanceProof.version}));
});
